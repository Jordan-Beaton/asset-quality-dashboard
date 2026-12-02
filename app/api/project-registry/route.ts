import { NextResponse } from "next/server";
import { getServiceClient, getSignedInEmail, requireAdmin } from "../../../src/lib/requireAdmin";
import { FALLBACK_PROJECTS, RESERVED_PROJECT_KEYS, cleanParts, slugifyProjectName, type RegistryProject } from "../../../src/lib/projectList";

// The shared project list. GET lists projects for any signed-in person; POST (admins only) adds a project and its
// MOC numbering series in one step, so the project is immediately available everywhere.

export const dynamic = "force-dynamic";

async function loadProjects(): Promise<{ projects: RegistryProject[]; fallback: boolean }> {
  const service = getServiceClient();
  const projectRes = await service
    .from("ims_reference_projects")
    .select("name,type,active,project_key")
    .not("project_key", "is", null)
    .eq("type", "Project")
    .order("name", { ascending: true });
  if (projectRes.error) return { projects: FALLBACK_PROJECTS, fallback: true };

  const seriesRes = await service.from("moc_series").select("series_key,prefix,project_key,last_number,parts");
  const series = seriesRes.error ? [] : seriesRes.data || [];
  const byKey = new Map(series.filter((row) => row.project_key).map((row) => [String(row.project_key), row]));

  const projects = (projectRes.data || [])
    .filter((row) => row.active !== false)
    .map((row) => {
      const key = String(row.project_key);
      const match = byKey.get(key);
      return {
        key,
        name: String(row.name),
        type: String(row.type || "Project"),
        active: row.active !== false,
        mocPrefix: match?.prefix ? String(match.prefix) : null,
        parts: Array.isArray(match?.parts) ? (match?.parts as string[]) : [],
        mocCount: Number(match?.last_number || 0),
      } satisfies RegistryProject;
    });
  return { projects, fallback: false };
}

export async function GET() {
  try {
    if (!(await getSignedInEmail())) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    const result = await loadProjects();
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ projects: FALLBACK_PROJECTS, fallback: true, error: error instanceof Error ? error.message : "Unable to load projects." });
  }
}

export async function POST(request: Request) {
  try {
    const access = await requireAdmin();
    if (access.error) return NextResponse.json({ error: access.error }, { status: access.status });

    const body = (await request.json()) as { name?: string; prefix?: string; parts?: unknown };
    const name = String(body.name ?? "").replace(/\s+/g, " ").trim();
    const prefix = String(body.prefix ?? "").trim().toUpperCase();
    const parts = cleanParts(body.parts);
    const key = slugifyProjectName(name);

    if (name.length < 2 || name.length > 60) return NextResponse.json({ error: "Enter the project name (2 to 60 characters)." }, { status: 400 });
    if (!key || RESERVED_PROJECT_KEYS.has(key)) return NextResponse.json({ error: "That project name cannot be used. Choose a different name." }, { status: 400 });
    if (!/^[A-Z]{3,4}$/.test(prefix)) return NextResponse.json({ error: "The MOC prefix must be 3 or 4 letters." }, { status: 400 });

    const service = getServiceClient();

    const escapeLike = (value: string) => value.replace(/[\\%_]/g, (match) => `\\${match}`);
    const nameClash = await service.from("ims_reference_projects").select("name").ilike("name", escapeLike(name)).limit(1);
    if (nameClash.error) return NextResponse.json({ error: "The project list is not set up yet. Run scripts/sql/project_registry.sql in Supabase first." }, { status: 500 });
    if ((nameClash.data || []).length) return NextResponse.json({ error: `A project called ${nameClash.data![0].name} already exists.` }, { status: 409 });
    const keyClash = await service.from("ims_reference_projects").select("name").eq("project_key", key).limit(1);
    if (!keyClash.error && (keyClash.data || []).length) return NextResponse.json({ error: `The name is too similar to ${keyClash.data![0].name}. Choose a different name.` }, { status: 409 });

    const prefixClash = await service.from("moc_series").select("label").eq("prefix", prefix).limit(1);
    if (prefixClash.error) return NextResponse.json({ error: "The MOC numbering table is not set up yet. Run scripts/sql/project_registry.sql in Supabase first." }, { status: 500 });
    if ((prefixClash.data || []).length) return NextResponse.json({ error: `The prefix ${prefix} is already used by ${prefixClash.data![0].label}.` }, { status: 409 });

    const inserted = await service.from("ims_reference_projects").insert({ name, type: "Project", active: true, project_key: key }).select("id").single();
    if (inserted.error || !inserted.data) return NextResponse.json({ error: inserted.error?.message || "Could not add the project." }, { status: 400 });

    const series = await service.from("moc_series").insert({ series_key: key, label: name, prefix, project_key: key, last_number: 0, parts });
    if (series.error) {
      await service.from("ims_reference_projects").delete().eq("id", inserted.data.id);
      return NextResponse.json({ error: series.error.message }, { status: 400 });
    }

    try {
      await service.from("ims_audit_log").insert({
        actor_email: access.email,
        action_type: "Add Project",
        target_type: "Project",
        target_reference: name,
        summary: `Added project ${name} (MOC prefix ${prefix}${parts.length ? `, parts ${parts.join(", ")}` : ""}).`,
      });
    } catch {
      /* the audit log is best effort */
    }

    return NextResponse.json({ ok: true, project: { key, name, type: "Project", active: true, mocPrefix: prefix, parts, mocCount: 0 } satisfies RegistryProject });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to add the project." }, { status: 500 });
  }
}

// Tables that hold a project's working records. A project can only be removed while all of these are empty for it.
const PROJECT_DATA_TABLES = [
  "project_itps",
  "project_noi_points",
  "project_manual_inspections",
  "inspection_records",
  "project_itp_sign_off_requests",
  "project_review_points",
  "project_open_points",
];
const PERMANENT_PROJECT_KEYS = new Set(FALLBACK_PROJECTS.map((project) => project.key));

// DELETE (admins only): removes a project that was added by mistake or for a trial. It refuses while the project has any
// ITPs, NOIs, inspections, sign-offs, review points or MOCs, so real work can never be lost this way.
export async function DELETE(request: Request) {
  try {
    const access = await requireAdmin();
    if (access.error) return NextResponse.json({ error: access.error }, { status: access.status });

    const body = (await request.json()) as { key?: string };
    const key = String(body.key ?? "").trim();
    if (!key) return NextResponse.json({ error: "Choose the project to remove." }, { status: 400 });
    if (PERMANENT_PROJECT_KEYS.has(key)) return NextResponse.json({ error: "That project cannot be removed." }, { status: 400 });

    const service = getServiceClient();
    const project = await service.from("ims_reference_projects").select("id,name").eq("project_key", key).eq("type", "Project").maybeSingle();
    if (project.error || !project.data) return NextResponse.json({ error: "That project was not found." }, { status: 404 });

    for (const table of PROJECT_DATA_TABLES) {
      const used = await service.from(table).select("id", { count: "exact", head: true }).eq("project_key", key);
      if (used.error) return NextResponse.json({ error: `Could not check ${table} before removing the project, so nothing was removed.` }, { status: 500 });
      if ((used.count || 0) > 0) return NextResponse.json({ error: `${project.data.name} already has records (${table.replace(/^project_/, "").replace(/_/g, " ")}), so it cannot be removed.` }, { status: 409 });
    }
    const series = await service.from("moc_series").select("last_number").eq("project_key", key).maybeSingle();
    if (Number(series.data?.last_number || 0) > 0) return NextResponse.json({ error: `${project.data.name} already has MOCs, so it cannot be removed.` }, { status: 409 });

    const seriesDelete = await service.from("moc_series").delete().eq("project_key", key);
    if (seriesDelete.error) return NextResponse.json({ error: seriesDelete.error.message }, { status: 400 });
    const projectDelete = await service.from("ims_reference_projects").delete().eq("id", project.data.id);
    if (projectDelete.error) return NextResponse.json({ error: projectDelete.error.message }, { status: 400 });

    try {
      await service.from("ims_audit_log").insert({
        actor_email: access.email,
        action_type: "Remove Project",
        target_type: "Project",
        target_reference: project.data.name,
        summary: `Removed the empty project ${project.data.name}.`,
      });
    } catch {
      /* the audit log is best effort */
    }
    return NextResponse.json({ ok: true, name: project.data.name });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to remove the project." }, { status: 500 });
  }
}
