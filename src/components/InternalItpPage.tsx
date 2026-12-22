"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { ImsButton, ImsPanel, ImsTopMetaRow } from "./ImsPrimitives";
import { QualityPageHero } from "./QualityPageHero";
import { useImsPermissions } from "./ImsPermissions";
import { imsColours, imsInputStyle, imsTableCellStyle, imsTableHeadStyle, imsTableStyle } from "./imsTheme";
import { supabase } from "../lib/supabase";
import { useUrlState } from "../lib/useUrlState";
import { useProjectRegistry } from "../lib/useProjectRegistry";
import { safeEvidenceName } from "../lib/observationEdits";
import {
  ITP_POINT_KINDS,
  buildRunSteps,
  compareRevisions,
  guessOwnParty,
  guessPointKind,
  needsReconfirm,
  readItpTables,
  tableFromSheet,
  tablesFromHtml,
  type ItpPointKind,
  type ItpReadResult,
  type ItpStep,
} from "../lib/internalItp";

const BUCKET = "project-documents";
const INTERNAL = "internal";

type Itp = { id: string; project_key: string | null; title: string; doc_number: string | null; revision: string | null; file_name: string | null; file_path: string | null; own_party: string | null; created_by_name: string | null; created_at: string; code_kinds?: Record<string, ItpPointKind> | null; supersedes_id?: string | null; superseded_at?: string | null };
type Previous = { itp: Itp; runLabels: string[]; steps: RunStep[] };
type Run = { id: string; itp_id: string; label: string; position: number };
type RunStep = { id: string; run_id: string; position: number; stage: string | null; step_number: string | null; activity: string; acceptance: string | null; record_required: string | null; timing: string | null; role: string | null; party_codes: Record<string, string> | null; point_kind: ItpPointKind; assigned_to: string | null; reconfirm: boolean; state: string; signed_by_name?: string | null; signed_at?: string | null; sign_note?: string | null; no_evidence?: boolean | null; past_hold?: boolean | null };
type StepFile = { id: string; step_id: string; file_name: string; file_path: string };

const kindStyle: Record<ItpPointKind, CSSProperties> = {
  hold: { background: "#FDE3DF", color: "#B3200F" },
  witness: { background: "#FFF1CC", color: "#8A5A00" },
  review: { background: "#EEF7F8", color: "#005670" },
  monitor: { background: "#E6E6E1", color: "#53565A" },
  notify: { background: "#E6E6E1", color: "#53565A" },
  none: { background: "#E6E6E1", color: "#53565A" },
};
const kindLabel = (kind: ItpPointKind) => ITP_POINT_KINDS.find((item) => item.value === kind)?.label || kind;

const grid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "12px 18px" };
const label: CSSProperties = { display: "grid", gap: 5, fontSize: 12, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.06em", color: imsColours.muted };
const muted: CSSProperties = { color: imsColours.muted, fontSize: 13 };

// Both ITP tables share the screen's width instead of scrolling sideways.
const fitTable: CSSProperties = { ...imsTableStyle, width: "100%", minWidth: 0, tableLayout: "fixed" };
const fitHead: CSSProperties = { ...imsTableHeadStyle, whiteSpace: "normal" };
const fitCell: CSSProperties = { ...imsTableCellStyle, whiteSpace: "normal", overflowWrap: "anywhere", verticalAlign: "top" };

function Chip({ kind }: { kind: ItpPointKind }) {
  return <span style={{ ...kindStyle[kind], display: "inline-block", borderRadius: 999, padding: "2px 9px", fontSize: 12, fontWeight: 800, whiteSpace: "nowrap" }}>{kindLabel(kind)}</span>;
}

async function readFile(file: File): Promise<ItpReadResult> {
  const buffer = await file.arrayBuffer();
  if (/\.docx$/i.test(file.name)) {
    const mammoth = (await import("mammoth")).default;
    const { value } = await mammoth.convertToHtml({ arrayBuffer: buffer });
    return readItpTables(tablesFromHtml(value));
  }
  if (/\.(xlsx|xlsm|xls)$/i.test(file.name)) {
    const XLSX = await import("xlsx");
    const workbook = XLSX.read(buffer, { type: "array" });
    return readItpTables(
      workbook.SheetNames.map((name) => {
        const sheet = workbook.Sheets[name];
        const cells = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false, blankrows: true });
        return tableFromSheet(name, cells, sheet["!merges"]);
      }),
    );
  }
  throw new Error("Use a Word (.docx) or Excel (.xlsx) ITP.");
}

export function InternalItpPage() {
  const permissions = useImsPermissions();
  const canCreate = permissions.loaded && (permissions.isMasterAdmin || permissions.fullAccess || permissions.canCreate);
  const canEdit = permissions.loaded && (permissions.isMasterAdmin || permissions.fullAccess || permissions.canEdit);
  const { projects } = useProjectRegistry();
  const [projectFilter, setProjectFilter] = useUrlState("project", "");
  const [view, setView] = useUrlState<"list" | "new">("view", "list", ["list", "new"]);
  const [runId, setRunId] = useUrlState("run", "");
  // Set while uploading a new revision of an existing ITP.
  const [previous, setPrevious] = useState<Previous | null>(null);
  const [itps, setItps] = useState<Itp[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [steps, setSteps] = useState<RunStep[]>([]);
  const [people, setPeople] = useState<string[]>([]);
  const [stepFiles, setStepFiles] = useState<StepFile[]>([]);
  // False until scripts/sql/internal_itp_signoff.sql has been run.
  const [signOffReady, setSignOffReady] = useState(false);
  const [ready, setReady] = useState<boolean | null>(null);
  const [message, setMessage] = useState("Loading internal ITPs...");

  const projectName = useCallback((key: string | null) => (key ? projects.find((project) => project.key === key)?.name || key : "No project"), [projects]);

  const load = useCallback(async () => {
    const [itpRes, runRes, peopleRes] = await Promise.all([
      supabase.from("internal_itps").select("*").order("created_at", { ascending: false }),
      supabase.from("internal_itp_runs").select("*").order("position", { ascending: true }),
      supabase.from("people").select("name").eq("active", true).order("name", { ascending: true }),
    ]);
    if (itpRes.error || runRes.error) {
      setReady(false);
      setMessage("Internal ITPs are not set up yet. Run scripts/sql/internal_itp.sql in Supabase, then refresh.");
      return;
    }
    setReady(true);
    setItps((itpRes.data || []) as Itp[]);
    setRuns((runRes.data || []) as Run[]);
    setPeople(((peopleRes.data || []) as Array<{ name: string | null }>).map((row) => row.name || "").filter(Boolean));
    setMessage("Internal ITPs ready.");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const loadSteps = useCallback(async (id: string) => {
    if (!id) return setSteps([]);
    const { data, error } = await supabase.from("internal_itp_run_steps").select("*").eq("run_id", id).order("position", { ascending: true });
    if (error) return setMessage(`Steps could not be loaded: ${error.message}`);
    setSteps((data || []) as RunStep[]);
    const ids = (data || []).map((row) => row.id as string);
    const files = ids.length ? await supabase.from("internal_itp_step_files").select("id,step_id,file_name,file_path").in("step_id", ids) : { data: [], error: null };
    setSignOffReady(!files.error);
    setStepFiles(files.error ? [] : ((files.data || []) as StepFile[]));
  }, []);

  useEffect(() => {
    void loadSteps(runId);
  }, [runId, loadSteps]);

  const shown = itps.filter((itp) => !itp.superseded_at && (!projectFilter || (projectFilter === INTERNAL ? !itp.project_key : itp.project_key === projectFilter)));

  // Every earlier revision of an ITP, newest first.
  const earlierRevisions = (itp: Itp) => {
    const found: Itp[] = [];
    let id = itp.supersedes_id;
    while (id && found.length < 50) {
      const next = itps.find((item) => item.id === id);
      if (!next) break;
      found.push(next);
      id = next.supersedes_id;
    }
    return found;
  };

  async function startRevision(itp: Itp) {
    if (!canCreate) return;
    const itpRuns = runs.filter((item) => item.itp_id === itp.id);
    const { data, error } = itpRuns.length
      ? await supabase.from("internal_itp_run_steps").select("*").eq("run_id", itpRuns[0].id).order("position", { ascending: true })
      : { data: [], error: null };
    if (error) return setMessage(`The current revision could not be read: ${error.message}`);
    setPrevious({ itp, runLabels: itpRuns.map((item) => item.label), steps: (data || []) as RunStep[] });
    setView("new");
    setMessage(`Choose the new revision of ${itp.title}.`);
  }
  const run = runs.find((item) => item.id === runId) || null;
  const runItp = run ? itps.find((itp) => itp.id === run.itp_id) || null : null;

  async function assign(step: RunStep, name: string) {
    const { error } = await supabase.from("internal_itp_run_steps").update({ assigned_to: name || null, updated_at: new Date().toISOString() }).eq("id", step.id);
    if (error) return setMessage(`Could not save the name: ${error.message}`);
    setSteps((current) => current.map((item) => (item.id === step.id ? { ...item, assigned_to: name || null } : item)));
    setMessage(`Step ${step.step_number} assigned.`);
  }

  async function removeItp(itp: Itp) {
    if (!canEdit) return;
    const runIds = runs.filter((item) => item.itp_id === itp.id).map((item) => item.id);
    const signedCount = runIds.length ? (await supabase.from("internal_itp_run_steps").select("id", { count: "exact", head: true }).in("run_id", runIds).neq("state", "Not started")).count || 0 : 0;
    // Signed records are evidence, so only an Admin can remove an ITP once anything on it has been signed.
    if (signedCount && !permissions.isAdmin) return setMessage(`${itp.title} has ${signedCount} signed step${signedCount === 1 ? "" : "s"}. Only an Admin can delete it. Upload a new revision instead if the plan has changed.`);
    if (!window.confirm(`Delete "${itp.title}" and all of its checklists${signedCount ? `, including ${signedCount} signed step${signedCount === 1 ? "" : "s"}` : ""}? This cannot be undone.`)) return;
    const { error } = await supabase.from("internal_itps").delete().eq("id", itp.id);
    if (error) return setMessage(`Delete failed: ${error.message}`);
    if (itp.file_path) await supabase.storage.from(BUCKET).remove([itp.file_path]);
    // Removing the newest revision makes the one before it current again.
    if (itp.supersedes_id) await supabase.from("internal_itps").update({ superseded_at: null }).eq("id", itp.supersedes_id);
    setMessage(`${itp.title} deleted.`);
    await load();
  }

  async function openFile(path: string) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
    if (error || !data?.signedUrl) return setMessage(`The file could not be opened: ${error?.message || "no link returned"}`);
    window.open(data.signedUrl, "_blank", "noopener");
  }

  return (
    <main>
      <QualityPageHero label="Project Management" title="Internal ITP" description="Turn an inspection and test plan into checklists with hold, witness and review points, ready to be signed off with evidence." />
      <ImsTopMetaRow status={<><strong>Status:</strong> {message}</>} />

      {ready === false ? null : run && runItp ? (
        <ImsPanel title={`${runItp.title} · ${run.label}`} subtitle={`${projectName(runItp.project_key)}${runItp.doc_number ? ` · ${runItp.doc_number}` : ""}${runItp.revision ? ` · Rev ${runItp.revision}` : ""}`}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
            <ImsButton variant="secondary" onClick={() => setRunId("")}>Back to all ITPs</ImsButton>
            {runItp.file_path ? <ImsButton variant="secondary" onClick={() => void openFile(runItp.file_path!)}>Open the uploaded ITP</ImsButton> : null}
          </div>
          {signOffReady ? (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
              <ImsButton onClick={() => window.location.assign(`/projects/internal-itp/sign?run=${run.id}`)}>Sign off</ImsButton>
              <ImsButton variant="secondary" onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}/projects/internal-itp/sign?run=${run.id}`); setMessage("Sign-off link copied. Send it to the people on this checklist."); }}>Copy sign-off link</ImsButton>
              <span style={muted}>{steps.filter((step) => step.state === "Passed" || step.state === "N/A").length} of {steps.length} signed off{steps.some((step) => step.state === "Problem") ? `, ${steps.filter((step) => step.state === "Problem").length} with a problem` : ""}.</span>
            </div>
          ) : (
            <p style={muted}>To switch on sign-off, run scripts/sql/internal_itp_signoff.sql in Supabase. Steps and names can be set now.</p>
          )}
          <datalist id="itp-people">{people.map((person) => <option key={person} value={person} />)}</datalist>
          <div style={{ overflowX: "auto" }}>
            <table style={fitTable}>
              <colgroup><col style={{ width: "12%" }} /><col style={{ width: "46%" }} /><col style={{ width: "21%" }} /><col style={{ width: "21%" }} /></colgroup>
              <thead>
                <tr>{["Step", "Activity", "Assigned to", "Sign-off"].map((heading) => <th key={heading} style={fitHead}>{heading}</th>)}</tr>
              </thead>
              <tbody>
                {steps.map((step, index) => (
                  <RunStepRow key={step.id} step={step} showStage={index === 0 || steps[index - 1].stage !== step.stage} people={people} canEdit={canEdit} onAssign={assign} files={stepFiles.filter((file) => file.step_id === step.id)} onOpenFile={openFile} signHref={signOffReady ? `/projects/internal-itp/sign?run=${run.id}&step=${step.id}` : ""} />
                ))}
              </tbody>
            </table>
          </div>
        </ImsPanel>
      ) : view === "new" ? (
        <NewItp
          previous={previous}
          projects={projects}
          people={people}
          startProject={projectFilter}
          canCreate={canCreate}
          onMessage={setMessage}
          onCancel={() => { setPrevious(null); setView("list"); }}
          onCreated={async (project) => {
            setPrevious(null);
            setProjectFilter(project || INTERNAL);
            setView("list");
            await load();
          }}
        />
      ) : (
        <ImsPanel title="Internal ITPs" subtitle="One checklist per run. Open a run to see its steps.">
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end", marginBottom: 14 }}>
            <label style={label}>
              Project
              <select style={{ ...imsInputStyle, minWidth: 240 }} value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)}>
                <option value="">All projects</option>
                {projects.map((project) => <option key={project.key} value={project.key}>{project.name}</option>)}
              </select>
            </label>
            <ImsButton onClick={() => { setPrevious(null); setView("new"); }} disabled={!canCreate}>Upload an ITP</ImsButton>
          </div>
          {shown.length ? (
            <div style={{ display: "grid", gap: 12 }}>
              {shown.map((itp) => (
                <div key={itp.id} style={{ border: "1px solid #D0D0CE", borderRadius: 12, padding: 14, background: "#FFFFFF" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <div>
                      <strong style={{ fontSize: 16 }}>{itp.title}</strong>
                      <div style={muted}>{projectName(itp.project_key)}{itp.doc_number ? ` · ${itp.doc_number}` : ""}{itp.revision ? ` · Rev ${itp.revision}` : ""}{itp.created_by_name ? ` · added by ${itp.created_by_name}` : ""}</div>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {"superseded_at" in itp ? <ImsButton variant="secondary" onClick={() => void startRevision(itp)} disabled={!canCreate}>Upload new revision</ImsButton> : null}
                      <ImsButton variant="secondary" onClick={() => void removeItp(itp)} disabled={!canEdit}>Delete</ImsButton>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                    {runs.filter((item) => item.itp_id === itp.id).map((item) => <ImsButton key={item.id} variant="secondary" onClick={() => setRunId(item.id)}>{item.label}</ImsButton>)}
                  </div>
                  {earlierRevisions(itp).length ? (
                    <details style={{ marginTop: 10 }}>
                      <summary style={{ cursor: "pointer", fontWeight: 700, color: imsColours.brand }}>Earlier revisions ({earlierRevisions(itp).length})</summary>
                      <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
                        {earlierRevisions(itp).map((old) => (
                          <div key={old.id} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", ...muted }}>
                            <span>{old.revision ? `Rev ${old.revision}` : old.title} (superseded)</span>
                            {runs.filter((item) => item.itp_id === old.id).map((item) => <ImsButton key={item.id} variant="secondary" onClick={() => setRunId(item.id)}>{item.label}</ImsButton>)}
                          </div>
                        ))}
                      </div>
                    </details>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p style={muted}>{ready === null ? "Loading..." : "No internal ITPs here yet. Press Upload an ITP to add one."}</p>
          )}
        </ImsPanel>
      )}
    </main>
  );
}

function RunStepRow({ step, showStage, people, canEdit, onAssign, files, onOpenFile, signHref }: { signHref: string; step: RunStep; showStage: boolean; people: string[]; canEdit: boolean; onAssign: (step: RunStep, name: string) => void; files: StepFile[]; onOpenFile: (path: string) => void }) {
  return (
    <>
      {showStage && step.stage ? (
        <tr><td colSpan={4} style={{ ...imsTableCellStyle, fontWeight: 800, background: "#ECECE7" }}>{step.stage}</td></tr>
      ) : null}
      <tr>
        <td style={fitCell}>
          <div style={{ fontWeight: 800, marginBottom: 4 }}>{step.step_number}</div>
          <Chip kind={step.point_kind} />
        </td>
        <td style={fitCell}>
          <strong>{step.activity}</strong>
          {step.acceptance ? <div style={muted}>{step.acceptance}</div> : null}
          {step.record_required ? <div style={{ ...muted, marginTop: 4 }}><strong>Record:</strong> {step.record_required}</div> : null}
          {step.reconfirm ? <div style={{ ...muted, color: imsColours.brand, fontWeight: 700 }}>Re-confirm of the first run</div> : null}
        </td>
        <td style={fitCell}>
          <select aria-label={`Person for step ${step.step_number}`} style={{ ...imsInputStyle, width: "100%", minWidth: 0 }} value={step.assigned_to || ""} disabled={!canEdit} onChange={(event) => onAssign(step, event.target.value)}>
            <option value="">{step.role ? `Unassigned (${step.role.slice(0, 40)})` : "Unassigned"}</option>
            {step.assigned_to && !people.includes(step.assigned_to) ? <option value={step.assigned_to}>{step.assigned_to}</option> : null}
            {people.map((person) => <option key={person} value={person}>{person}</option>)}
          </select>
        </td>
        <td style={fitCell}>
          {step.state === "Not started" ? <div style={{ ...muted, marginBottom: 6 }}>Not signed</div> : (
            <>
              <strong style={{ color: step.state === "Problem" ? "#B3200F" : step.state === "Passed" ? "#1E6B3A" : "#53565A" }}>{step.state}</strong>
              <div style={muted}>{step.signed_by_name || "Name not recorded"}{step.signed_at ? `, ${new Date(step.signed_at).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}` : ", date not recorded"}</div>
              {step.sign_note ? <div style={muted}>{step.sign_note}</div> : null}
              {step.no_evidence ? <div style={{ ...muted, color: "#8A5A00", fontWeight: 700 }}>No evidence</div> : null}
              {step.past_hold ? <div style={{ ...muted, color: "#B3200F", fontWeight: 700 }}>Signed past a hold</div> : null}
            </>
          )}
          {signHref ? (
            <div style={{ margin: "6px 0" }}>
              <ImsButton variant={step.state === "Not started" || step.state === "Problem" ? "primary" : "secondary"} onClick={() => window.location.assign(signHref)}>{step.state === "Not started" || step.state === "Problem" ? "Sign off" : "View"}</ImsButton>
            </div>
          ) : null}
          {files.map((file) => <div key={file.id}><button type="button" onClick={() => onOpenFile(file.file_path)} style={{ background: "none", border: "none", padding: 0, color: imsColours.brand, fontWeight: 700, cursor: "pointer", fontSize: 13 }}>View {file.file_name}</button></div>)}
        </td>
      </tr>
    </>
  );
}

function NewItp({
  previous,
  projects,
  people,
  startProject,
  canCreate,
  onMessage,
  onCancel,
  onCreated,
}: {
  previous: Previous | null;
  projects: Array<{ key: string; name: string }>;
  people: string[];
  startProject: string;
  canCreate: boolean;
  onMessage: (message: string) => void;
  onCancel: () => void;
  onCreated: (projectKey: string | null) => void | Promise<void>;
}) {
  const [project, setProject] = useState(previous ? previous.itp.project_key || INTERNAL : startProject);
  const [file, setFile] = useState<File | null>(null);
  const [read, setRead] = useState<ItpReadResult | null>(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState("");
  const [docNumber, setDocNumber] = useState("");
  const [revision, setRevision] = useState("");
  const [ownParty, setOwnParty] = useState("");
  const [kinds, setKinds] = useState<Record<string, ItpPointKind>>({});
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [edits, setEdits] = useState<Record<number, Partial<ItpStep>>>({});
  const [runLabels, setRunLabels] = useState<string[]>(["Run 1"]);
  const [assignees, setAssignees] = useState<Record<string, string>>({});

  const steps = useMemo(
    () => (read ? read.steps.map((step, index) => ({ ...step, ...(edits[index] || {}) })).filter((_, index) => !excluded.has(index)) : []),
    [read, edits, excluded],
  );
  const roles = useMemo(() => [...new Set(steps.map((step) => step.role).filter(Boolean))], [steps]);
  const ownCodes = useMemo(() => [...new Set(steps.map((step) => step.codes[ownParty] || "").filter(Boolean))], [steps, ownParty]);
  const reconfirmCount = steps.filter(needsReconfirm).length;
  const changes = useMemo(() => {
    if (!previous || !read) return null;
    return compareRevisions(
      previous.steps.map((step) => ({ number: step.step_number || "", activity: step.activity, acceptance: step.acceptance || "", code: step.party_codes?.[previous.itp.own_party || ""] || "" })),
      steps.map((step) => ({ number: step.number, activity: step.activity, acceptance: step.acceptance, code: step.codes[ownParty] || "" })),
    );
  }, [previous, read, steps, ownParty]);

  async function choose(next: File) {
    setFile(next);
    setRead(null);
    setReading(true);
    onMessage(`Reading ${next.name}...`);
    try {
      const result = await readFile(next);
      if (!result.steps.length) throw new Error("No numbered activities with control codes were found. The ITP needs activity numbers such as 1.1 and at least one party column of codes such as H, W or R.");
      const base = next.name.replace(/\.[^.]+$/, "");
      setRead(result);
      setTitle(previous ? previous.itp.title : base);
      setDocNumber(previous?.itp.doc_number || /^[A-Z0-9]+(-[A-Z0-9]+){2,}/i.exec(base)?.[0] || "");
      setRevision(/\bRev\.?\s*([0-9A-Z.]+)/i.exec(base)?.[1] || "");
      setOwnParty((previous?.itp.own_party && result.parties.includes(previous.itp.own_party) ? previous.itp.own_party : "") || guessOwnParty(result.parties) || result.parties[0] || "");
      // Codes keep the meaning confirmed last time; new ones are guessed.
      setKinds(Object.fromEntries(result.codes.map((code) => [code, previous?.itp.code_kinds?.[code] || guessPointKind(code)])));
      setExcluded(new Set());
      setEdits({});
      setAssignees(Object.fromEntries((previous?.steps || []).filter((step) => step.role && step.assigned_to).map((step) => [step.role as string, step.assigned_to as string])));
      if (previous?.runLabels.length) setRunLabels(previous.runLabels);
      onMessage(`${result.steps.length} steps read. Check them below, then create the checklists.`);
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "The file could not be read.");
    } finally {
      setReading(false);
    }
  }

  async function create() {
    if (!canCreate || !file || !read) return;
    if (!project) return onMessage("Choose the project.");
    if (!title.trim()) return onMessage("Give the ITP a title.");
    if (!ownParty) return onMessage("Choose which column is Enshore's.");
    if (!steps.length) return onMessage("Keep at least one step.");
    const labels = runLabels.map((item, index) => item.trim() || `Run ${index + 1}`);
    setSaving(true);
    onMessage("Creating the checklists...");
    const projectKey = project === INTERNAL ? null : project;
    let path = "";
    let itpId = "";
    try {
      const { data: userData } = await supabase.auth.getUser();
      const email = userData.user?.email || "";
      const { data: me } = email ? await supabase.from("people").select("name").ilike("email", email).maybeSingle() : { data: null };

      path = `internal-itp/${projectKey || INTERNAL}/${Date.now()}-${safeEvidenceName(file.name)}`;
      const upload = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
      if (upload.error) throw new Error(`The file could not be stored: ${upload.error.message}`);

      const { data: itp, error: itpError } = await supabase
        .from("internal_itps")
        .insert({ project_key: projectKey, title: title.trim(), doc_number: docNumber.trim() || null, revision: revision.trim() || null, file_name: file.name, file_path: path, own_party: ownParty, parties: read.parties, code_kinds: kinds, created_by_email: email || null, created_by_name: (me?.name as string | undefined) || email || null, ...(previous ? { supersedes_id: previous.itp.id } : {}) })
        .select("id")
        .single();
      if (itpError || !itp) throw new Error(itpError?.message || "The ITP could not be saved.");
      itpId = String(itp.id);

      for (const [runIndex, runLabel] of labels.entries()) {
        const { data: newRun, error: runError } = await supabase.from("internal_itp_runs").insert({ itp_id: itpId, label: runLabel, position: runIndex + 1 }).select("id").single();
        if (runError || !newRun) throw new Error(runError?.message || "A checklist could not be saved.");
        const rows = buildRunSteps({ steps, ownParty, kinds, assignees, runIndex }).map((row) => {
          // A name set on a particular step last time stays with that step.
          const before = previous?.steps.find((step) => step.step_number === row.step_number);
          return { ...row, assigned_to: before?.assigned_to || row.assigned_to, run_id: newRun.id };
        });
        const { error: stepError } = await supabase.from("internal_itp_run_steps").insert(rows);
        if (stepError) throw new Error(stepError.message);
      }
      if (previous) {
        const { error: supersedeError } = await supabase.from("internal_itps").update({ superseded_at: new Date().toISOString() }).eq("id", previous.itp.id);
        if (supersedeError) throw new Error(supersedeError.message);
      }
      onMessage(`${title.trim()} created with ${labels.length} checklist${labels.length === 1 ? "" : "s"} of ${steps.length} steps.`);
      await onCreated(projectKey);
    } catch (error) {
      // Nothing half made is left behind: deleting the ITP removes its checklists and steps with it.
      if (itpId) await supabase.from("internal_itps").delete().eq("id", itpId);
      if (path) await supabase.storage.from(BUCKET).remove([path]);
      onMessage(`Nothing was created: ${error instanceof Error ? error.message : "unknown error"}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ImsPanel title={previous ? `New revision of ${previous.itp.title}` : "Upload an ITP"} subtitle={previous ? "The current revision is kept, with its checklists, under Earlier revisions." : "Word or Excel. Nothing is saved until you press Create, after checking what was read."}>
      <div style={grid}>
        <label style={label}>
          Project
          <select style={imsInputStyle} value={project} disabled={Boolean(previous)} onChange={(event) => setProject(event.target.value)}>
            <option value="">Choose...</option>
            {projects.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}
          </select>
        </label>
        <label style={label}>
          ITP file
          <input type="file" accept=".docx,.xlsx,.xlsm,.xls" disabled={reading || saving} onChange={(event) => { const next = event.target.files?.[0]; if (next) void choose(next); }} />
        </label>
      </div>

      {read ? (
        <div style={{ display: "grid", gap: 18, marginTop: 18 }}>
          <div style={grid}>
            <label style={label}>Title<input style={imsInputStyle} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
            <label style={label}>Document number<input style={imsInputStyle} value={docNumber} onChange={(event) => setDocNumber(event.target.value)} /></label>
            <label style={label}>Revision<input style={imsInputStyle} value={revision} onChange={(event) => setRevision(event.target.value)} /></label>
            <label style={label}>
              Which column is Enshore?
              <select style={imsInputStyle} value={ownParty} onChange={(event) => setOwnParty(event.target.value)}>
                {read.parties.map((party) => <option key={party} value={party}>{party}</option>)}
              </select>
            </label>
          </div>

          {changes && previous ? (
            <div style={{ background: "#EEF7F8", borderRadius: 10, padding: "10px 12px", fontSize: 14 }}>
              <strong>Compared with {previous.itp.revision ? `Rev ${previous.itp.revision}` : "the current revision"}:</strong>{" "}
              {changes.changed.length} changed, {changes.added.length} added, {changes.removed.length} removed, {changes.unchanged} the same.
              {previous.steps.some((step) => step.state !== "Not started") ? <div style={{ color: "#8A5A00", fontWeight: 700 }}>Sign-offs already made stay on the current revision. The new revision starts unsigned.</div> : null}
              {changes.changed.length ? <div style={muted}>Changed: {changes.changed.join(", ")}</div> : null}
              {changes.added.length ? <div style={muted}>Added: {changes.added.join(", ")}</div> : null}
              {changes.removed.length ? <div style={muted}>Removed: {changes.removed.join(", ")}</div> : null}
              {revision.trim() && revision.trim() === (previous.itp.revision || "") ? <div style={{ color: "#8A5A00", fontWeight: 700 }}>The revision number is the same as the current one.</div> : null}
            </div>
          ) : null}

          <div>
            <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>What Enshore&apos;s codes mean</h3>
            <div style={grid}>
              {ownCodes.map((code) => (
                <label key={code} style={label}>
                  {code}
                  <select style={imsInputStyle} value={kinds[code] || guessPointKind(code)} onChange={(event) => setKinds((current) => ({ ...current, [code]: event.target.value as ItpPointKind }))}>
                    {ITP_POINT_KINDS.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>

          <div>
            <h3 style={{ margin: "0 0 4px", fontSize: 15 }}>How many times is this ITP run?</h3>
            <p style={{ ...muted, margin: "0 0 8px" }}>Each run gets its own checklist, for example one per cable.{reconfirmCount ? ` ${reconfirmCount} step${reconfirmCount === 1 ? " is" : "s are"} marked in the plan to re-confirm on later runs.` : ""}</p>
            <label style={{ ...label, maxWidth: 160 }}>
              Number of runs
              <input type="number" min={1} max={20} style={imsInputStyle} value={runLabels.length} onChange={(event) => { const count = Math.max(1, Math.min(20, Number(event.target.value) || 1)); setRunLabels((current) => Array.from({ length: count }, (_, index) => current[index] ?? `Run ${index + 1}`)); }} />
            </label>
            <div style={{ ...grid, marginTop: 8 }}>
              {runLabels.map((value, index) => (
                <input key={index} aria-label={`Name of run ${index + 1}`} style={imsInputStyle} value={value} onChange={(event) => setRunLabels((current) => current.map((item, position) => (position === index ? event.target.value : item)))} />
              ))}
            </div>
          </div>

          {roles.length ? (
            <div>
              <h3 style={{ margin: "0 0 4px", fontSize: 15 }}>Who does each role?</h3>
              <p style={{ ...muted, margin: "0 0 8px" }}>Optional now. You can set or change names step by step afterwards.</p>
              <div style={grid}>
                {roles.map((role) => (
                  <label key={role} style={label}>
                    <span style={{ textTransform: "none", letterSpacing: 0 }}>{role}</span>
                    <select style={imsInputStyle} value={assignees[role] || ""} onChange={(event) => setAssignees((current) => ({ ...current, [role]: event.target.value }))}>
                      <option value="">Leave unassigned</option>
                      {people.map((person) => <option key={person} value={person}>{person}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          <div>
            <h3 style={{ margin: "0 0 4px", fontSize: 15 }}>Steps read ({steps.length} of {read.steps.length})</h3>
            <p style={{ ...muted, margin: "0 0 8px" }}>Untick anything that should not be on the checklist, and correct wording where the reader got it wrong.</p>
            <div style={{ overflowX: "auto", maxHeight: 520, overflowY: "auto" }}>
              <table style={fitTable}>
                <colgroup><col style={{ width: "8%" }} /><col style={{ width: "10%" }} /><col style={{ width: "66%" }} /><col style={{ width: "16%" }} /></colgroup>
                <thead>
                  <tr>{["Keep", "No.", "Activity and acceptance", "Point"].map((heading) => <th key={heading} style={fitHead}>{heading}</th>)}</tr>
                </thead>
                <tbody>
                  {read.steps.map((original, index) => {
                    const step = { ...original, ...(edits[index] || {}) };
                    const code = step.codes[ownParty] || "";
                    return (
                      <tr key={index} style={excluded.has(index) ? { opacity: 0.45 } : undefined}>
                        <td style={imsTableCellStyle}>
                          <input type="checkbox" aria-label={`Keep step ${step.number}`} checked={!excluded.has(index)} onChange={() => setExcluded((current) => { const next = new Set(current); if (next.has(index)) next.delete(index); else next.add(index); return next; })} />
                        </td>
                        <td style={{ ...imsTableCellStyle, fontWeight: 800, whiteSpace: "nowrap" }}>{step.number}</td>
                        <td style={fitCell}>
                          <textarea aria-label={`Activity ${step.number}`} style={{ ...imsInputStyle, width: "100%", minWidth: 0, minHeight: 44, resize: "vertical", fontWeight: 700 }} value={step.activity} onChange={(event) => setEdits((current) => ({ ...current, [index]: { ...current[index], activity: event.target.value } }))} />
                          <textarea aria-label={`Acceptance ${step.number}`} placeholder="Acceptance criteria" style={{ ...imsInputStyle, width: "100%", minWidth: 0, minHeight: 44, resize: "vertical", marginTop: 6 }} value={step.acceptance} onChange={(event) => setEdits((current) => ({ ...current, [index]: { ...current[index], acceptance: event.target.value } }))} />
                        </td>
                        <td style={imsTableCellStyle}><Chip kind={kinds[code] || guessPointKind(code)} />{code ? <div style={muted}>{code}</div> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
        <ImsButton onClick={() => void create()} disabled={!read || saving || !canCreate}>{saving ? "Creating..." : `Create ${runLabels.length} checklist${runLabels.length === 1 ? "" : "s"}`}</ImsButton>
        <ImsButton variant="secondary" onClick={onCancel} disabled={saving}>Cancel</ImsButton>
      </div>
    </ImsPanel>
  );
}
