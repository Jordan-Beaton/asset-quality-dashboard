// Server side of the project names: emails, PDFs and server pages should say "MOG 2", not a name worked out from the key.
// Call warmProjectNames(service) before building anything that shows a project name; it keeps the list for a minute.

import type { SupabaseClient } from "@supabase/supabase-js";
import { setRegisteredProjects } from "./projectRegistry";

let loadedAt = 0;

export async function warmProjectNames(service: SupabaseClient) {
  if (Date.now() - loadedAt < 60_000) return;
  try {
    const projectRes = await service.from("ims_reference_projects").select("name,project_key,active").not("project_key", "is", null).eq("type", "Project");
    if (projectRes.error) return;
    const seriesRes = await service.from("moc_series").select("project_key,prefix");
    const prefixByKey = new Map((seriesRes.error ? [] : seriesRes.data || []).filter((row) => row.project_key).map((row) => [String(row.project_key), row.prefix ? String(row.prefix) : null]));
    setRegisteredProjects((projectRes.data || []).map((row) => ({ key: String(row.project_key), name: String(row.name), mocPrefix: prefixByKey.get(String(row.project_key)) || null })));
    loadedAt = Date.now();
  } catch {
    /* names fall back to the key-based version */
  }
}
