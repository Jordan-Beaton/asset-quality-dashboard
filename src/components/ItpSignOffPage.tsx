"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import type { ChangeEvent, CSSProperties, ReactNode } from "react";
import { ImsButton, ImsPanel, ImsTopMetaRow } from "./ImsPrimitives";
import { QualityKpiCard } from "./QualityKpiCard";
import { QualityPageHero } from "./QualityPageHero";
import { supabase } from "../lib/supabase";
import { openFileUrl } from "../lib/fileOpen";
import { IMS_DOCUMENT_ACCEPT, uploadContentType } from "../lib/fileTypes";

type PhaseItem = { taskNumber?: string; activityDescription?: string };
type Phase = { phaseNumber: string; phaseTitle: string; items: PhaseItem[] };
type SignOff = { id: string; document_name: string; document_path: string; phase_number: string; phase_title: string; phase_items: PhaseItem[]; recipient_email: string; status: string; decision_name: string | null; decision_email: string | null; decision_note: string | null; decided_at: string | null; sent_at: string; certificate_path: string | null; certificate_sha256: string | null };
type ItpRevision = { id: string; revision: string; file_name: string; file_path: string; is_current: boolean; uploaded_at: string };
type TrackedItp = { id: string; document_number: string; title: string; supplier: string | null; project_itp_revisions?: ItpRevision[] };

export interface ItpSignOffConfig {
  projectKey: string;
  projectLabel: string;
  nav: ReactNode;
}

const STORAGE_BUCKET = "project-documents";

function currentItpRevision(itp: TrackedItp) {
  return (itp.project_itp_revisions || []).find((revision) => revision.is_current)
    || [...(itp.project_itp_revisions || [])].sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0];
}

function decisionDate(value: string | null) {
  return value ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(value)) : "-";
}

function decisionTime(value: string | null) {
  return value ? new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date(value)) : "-";
}

function decisionStatusStyle(status: string): CSSProperties {
  if (status === "Approved") return { color: "green", fontWeight: 900 };
  if (status === "Rejected") return { color: "#F93822", fontWeight: 900 };
  return {};
}

export function ItpSignOffPage({ projectKey, projectLabel, nav }: ItpSignOffConfig) {
  const [message, setMessage] = useState("Loading ITP sign-off register...");
  const [records, setRecords] = useState<SignOff[]>([]);
  const [expandedRecordIds, setExpandedRecordIds] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [phases, setPhases] = useState<Phase[]>([]);
  const [selectedIndexes, setSelectedIndexes] = useState<number[]>([]);
  const [selectedTasks, setSelectedTasks] = useState<Record<number, number[]>>({});
  const [recipientEmail, setRecipientEmail] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [sending, setSending] = useState(false);
  const [sourceMode, setSourceMode] = useState<"tracked" | "upload">("tracked");
  const [trackedItps, setTrackedItps] = useState<TrackedItp[]>([]);
  const [selectedItpId, setSelectedItpId] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("project_itp_sign_off_requests").select("*").eq("project_key", projectKey).order("created_at", { ascending: false });
    if (error) { setMessage(error.message.includes("project_itp_sign_off_requests") ? "ITP sign-off database setup is required before requests can be issued." : error.message); return; }
    setRecords((data || []) as SignOff[]);
    setMessage(`Loaded ${data?.length || 0} sign-off request${data?.length === 1 ? "" : "s"}.`);
  }, [projectKey]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase
        .from("project_itps")
        .select("id,document_number,title,supplier,project_itp_revisions(id,revision,file_name,file_path,is_current,uploaded_at)")
        .eq("project_key", projectKey)
        .order("document_number");
      if (!error) setTrackedItps((data || []) as TrackedItp[]);
    })();
  }, [projectKey]);

  function resetSelection() {
    setFile(null); setPhases([]); setSelectedIndexes([]); setSelectedTasks({});
  }

  function switchSourceMode(mode: "tracked" | "upload") {
    if (mode === sourceMode) return;
    setSourceMode(mode);
    setSelectedItpId("");
    resetSelection();
  }

  const selectedPhases = selectedIndexes.map((phaseIndex) => {
    const phase = phases[phaseIndex];
    if (!phase) return null;
    const taskIndexes = selectedTasks[phaseIndex] || [];
    return { ...phase, items: phase.items.filter((_, itemIndex) => taskIndexes.includes(itemIndex)) };
  }).filter((phase): phase is Phase => Boolean(phase));
  const selectedTaskCount = selectedPhases.reduce((total, phase) => total + phase.items.length, 0);
  const pending = records.filter((row) => row.status === "Pending").length;
  const approved = records.filter((row) => row.status === "Approved").length;
  const rejected = records.filter((row) => row.status === "Rejected").length;

  async function runExtraction(selectedFile: File, storedPath?: string) {
    setFile(selectedFile); setPhases([]); setSelectedIndexes([]); setSelectedTasks({});
    setExtracting(true); setMessage("Detecting numbered phase headings and extracting their activity rows...");
    try {
      // A tracked ITP is read from storage by the server, so large files are not limited by the upload size.
      const form = new FormData();
      if (storedPath) form.append("filePath", storedPath); else form.append("file", selectedFile);
      const response = await fetch("/api/projects/itp-phase-extract", { method: "POST", body: form });
      const raw = await response.text();
      let payload: { error?: string; phases?: Phase[] } = {};
      try { payload = JSON.parse(raw); } catch { /* non-JSON error page */ }
      if (!response.ok) throw new Error(payload.error || `The ITP could not be extracted (HTTP ${response.status}). Files over about 4 MB cannot be uploaded here; choose it from the ITP Tracker instead.`);
      const found = (payload.phases || []) as Phase[];
      setPhases(found);
      setMessage(found.length ? `Detected ${found.length} phase heading${found.length === 1 ? "" : "s"}. Select the phases appropriate for this sign-off.` : "No phase headings were identified. Check the file and try again.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to extract the ITP."); }
    finally { setExtracting(false); }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] || null;
    if (!selected) { resetSelection(); return; }
    await runExtraction(selected);
  }

  async function loadTrackedRevision(itpId: string) {
    setSelectedItpId(itpId);
    resetSelection();
    if (!itpId) return;
    const itp = trackedItps.find((candidate) => candidate.id === itpId);
    const revision = itp ? currentItpRevision(itp) : undefined;
    if (!itp || !revision) { setMessage("This ITP has no current revision on file."); return; }
    setExtracting(true);
    setMessage(`Fetching ${revision.file_name} from the ITP Tracker...`);
    try {
      const signed = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(revision.file_path, 60 * 60 * 24 * 180);
      if (signed.error || !signed.data?.signedUrl) throw new Error(signed.error?.message || "Could not access the tracked ITP file.");
      const fileResponse = await fetch(signed.data.signedUrl);
      if (!fileResponse.ok) throw new Error("The tracked ITP could not be downloaded.");
      const blob = await fileResponse.blob();
      const trackedFile = new File([blob], revision.file_name, { type: blob.type || "application/octet-stream" });
      await runExtraction(trackedFile, revision.file_path);
    } catch (error) {
      setExtracting(false);
      setMessage(error instanceof Error ? error.message : "Unable to load the tracked ITP.");
    }
  }

  function togglePhase(index: number) {
    const isSelected = selectedIndexes.includes(index);
    setSelectedIndexes((current) => isSelected ? current.filter((value) => value !== index) : [...current, index]);
    if (isSelected) {
      setSelectedTasks((current) => Object.fromEntries(Object.entries(current).filter(([key]) => Number(key) !== index)));
    } else {
      setSelectedTasks((current) => ({ ...current, [index]: [] }));
    }
  }

  function toggleTask(phaseIndex: number, taskIndex: number) {
    setSelectedTasks((current) => {
      const selected = current[phaseIndex] || [];
      return { ...current, [phaseIndex]: selected.includes(taskIndex) ? selected.filter((value) => value !== taskIndex) : [...selected, taskIndex] };
    });
  }

  function setAllTasks(phaseIndex: number, count: number, selected: boolean) {
    setSelectedTasks((current) => ({ ...current, [phaseIndex]: selected ? Array.from({ length: count }, (_, index) => index) : [] }));
  }

  function toggleRecordItems(id: string) {
    setExpandedRecordIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  async function send() {
    if (!file || !selectedIndexes.length || !recipientEmail.trim()) { setMessage("Choose an ITP, select at least one phase heading, and enter the recipient email."); return; }
    const emptyPhaseIndex = selectedIndexes.find((phaseIndex) => !(selectedTasks[phaseIndex] || []).length);
    if (emptyPhaseIndex !== undefined) { setMessage(`Select at least one task within Phase ${phases[emptyPhaseIndex]?.phaseNumber || "-"}.`); return; }
    setSending(true); setMessage(`Sending ${selectedPhases.length} phase sign-off request${selectedPhases.length === 1 ? "" : "s"}...`);
    let path = "";
    const requestIds: string[] = [];
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("You must be signed in to issue a sign-off request.");
      path = `${projectKey}/itp-sign-offs/${crypto.randomUUID()}/${file.name.replace(/[^a-zA-Z0-9._-]+/g, "-")}`;
      const { error: uploadError } = await supabase.storage.from(STORAGE_BUCKET).upload(path, file, { contentType: uploadContentType(file) });
      if (uploadError) throw uploadError;
      const rows = selectedPhases.map((phase) => ({ project_key: projectKey, document_name: file.name, document_path: path, phase_number: phase.phaseNumber, phase_title: phase.phaseTitle, phase_items: phase.items, recipient_email: recipientEmail.trim().toLowerCase(), sender_name: auth.user.user_metadata?.full_name || auth.user.user_metadata?.name || null, sender_email: auth.user.email || null, created_by: auth.user.id }));
      const { data, error } = await supabase.from("project_itp_sign_off_requests").insert(rows).select("id");
      if (error) throw error;
      requestIds.push(...(data || []).map((row) => row.id));
      for (const requestId of requestIds) {
        const response = await fetch("/api/projects/itp-sign-off", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId }) });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload?.error || "An email could not be sent.");
      }
      const count = selectedPhases.length;
      setFile(null); setPhases([]); setSelectedIndexes([]); setSelectedTasks({}); setRecipientEmail("");
      await load();
      setMessage(`${count} phase sign-off request${count === 1 ? "" : "s"} sent to ${recipientEmail.trim()}.`);
    } catch (error) {
      if (requestIds.length) await supabase.from("project_itp_sign_off_requests").delete().in("id", requestIds);
      if (path) await supabase.storage.from(STORAGE_BUCKET).remove([path]);
      setMessage(error instanceof Error ? error.message : "Unable to send the sign-off request.");
    } finally { setSending(false); }
  }

  async function openSource(path: string) {
    const { data, error } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(path, 60 * 60 * 24 * 180);
    if (error || !data?.signedUrl) { setMessage(error?.message || "Unable to open the source ITP."); return; }
    openFileUrl(data.signedUrl);
  }

  async function openCertificate(path: string | null) {
    if (!path) { setMessage("No sign-off certificate is available for this record."); return; }
    const { data, error } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(path, 60 * 60 * 24 * 180);
    if (error || !data?.signedUrl) { setMessage(error?.message || "Unable to open the sign-off certificate."); return; }
    openFileUrl(data.signedUrl);
  }

  return <main style={page}>
    <QualityPageHero label={`${projectLabel} · Documented evidence`} title="ITP Sign-Off" description="Select complete ITP phases for external approval or rejection without collecting a drawn signature." />
    <ImsTopMetaRow backHref="/home" backLabel="Back to IMS Home" status={<><strong>Status:</strong> {message}</>} />
    {nav}
    <section style={metrics}>
      <QualityKpiCard title="Requests" value={records.length} accent="#005670" /><QualityKpiCard title="Pending" value={pending} accent="#FFAD00" /><QualityKpiCard title="Approved" value={approved} accent="#63B1BC" /><QualityKpiCard title="Rejected" value={rejected} accent="#F93822" />
    </section>
    <ImsPanel style={containedPanel} title="Create sign-off request" subtitle="Pick an ITP already tracked for this project, or upload a document directly, then select the numbered phase headings appropriate for this sign-off.">
      <div style={sourceToggleRow}>
        <button type="button" style={sourceMode === "tracked" ? sourceToggleActive : sourceToggleButton} onClick={() => switchSourceMode("tracked")} disabled={extracting || sending}>Use a tracked ITP</button>
        <button type="button" style={sourceMode === "upload" ? sourceToggleActive : sourceToggleButton} onClick={() => switchSourceMode("upload")} disabled={extracting || sending}>Upload a document</button>
      </div>
      <div style={formGrid}>
        {sourceMode === "tracked" ? (
          <label style={field}>
            <span>Tracked ITP</span>
            <select value={selectedItpId} onChange={(event) => void loadTrackedRevision(event.target.value)} disabled={extracting || sending}>
              <option value="">Select an ITP...</option>
              {trackedItps.map((itp) => {
                const revision = currentItpRevision(itp);
                return <option key={itp.id} value={itp.id}>{itp.document_number} · Rev {revision?.revision || "—"} · {itp.supplier || "No supplier"}</option>;
              })}
            </select>
            {!trackedItps.length ? <span style={muted}>No ITPs are tracked for this project yet — use &quot;Upload a document&quot; instead.</span> : null}
          </label>
        ) : (
          <label style={field}><span>Internal ITP</span><input type="file" accept={IMS_DOCUMENT_ACCEPT} onChange={(event) => void handleFileChange(event)} disabled={extracting || sending} /></label>
        )}
        <label style={field}><span>Recipient email</span><input type="email" value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} placeholder="recipient@example.com" /></label>
      </div>
      {file && !extracting ? <p style={muted}>Using <strong>{file.name}</strong>{sourceMode === "tracked" ? " — current tracked revision" : ""}.</p> : null}
      {extracting ? <p style={notice}>{sourceMode === "tracked" ? "Fetching the tracked ITP and locating its numbered heading structure..." : "Reading the complete ITP and locating its numbered heading structure..."}</p> : null}
      {phases.length ? <div style={phaseChoices}>
        <div style={choiceHeader}><strong>Detected phase headings</strong><span style={muted}>Select only what is appropriate. Each selected phase receives its own auditable decision.</span></div>
        {phases.map((phase, index) => {
          const checked = selectedIndexes.includes(index);
          const selectedCount = (selectedTasks[index] || []).length;
          return <div key={`${phase.phaseNumber}-${index}`} style={phaseChoice}>
            <label style={phaseCheck}><input type="checkbox" checked={checked} onChange={() => togglePhase(index)} /><span><strong>Phase {phase.phaseNumber}</strong><br/>{phase.phaseTitle}</span><span style={itemCount}>{checked ? `${selectedCount} of ${phase.items.length} selected` : `${phase.items.length} items`}</span></label>
            {checked ? <PhaseTable phase={phase} selectedTaskIndexes={selectedTasks[index] || []} onToggleTask={(taskIndex) => toggleTask(index, taskIndex)} onSelectAll={() => setAllTasks(index, phase.items.length, true)} onClear={() => setAllTasks(index, phase.items.length, false)} /> : null}
          </div>;
        })}
      </div> : null}
      <div style={actions}><ImsButton onClick={() => void send()} disabled={sending || extracting || !selectedIndexes.length || !selectedTaskCount}>{sending ? "Sending..." : selectedTaskCount ? `Send ${selectedTaskCount} task${selectedTaskCount === 1 ? "" : "s"} in ${selectedPhases.length} phase${selectedPhases.length === 1 ? "" : "s"}` : "Send for approval"}</ImsButton></div>
    </ImsPanel>
    <ImsPanel style={containedPanel} title="Sign-off evidence register" subtitle="The decision record stores the recipient email, confirmed name, decision, and exact date/time.">
      <div style={tableWrap}><table className="ims-data-table" style={table}><colgroup><col style={{ width: "23%" }} /><col style={{ width: "14%" }} /><col style={{ width: "4%" }} /><col style={{ width: "12%" }} /><col style={{ width: "7%" }} /><col style={{ width: "12%" }} /><col style={{ width: "8%" }} /><col style={{ width: "8%" }} /><col style={{ width: "12%" }} /></colgroup><thead><tr><th>ITP title</th><th>Phase</th><th>Items</th><th>Recipient</th><th>Status</th><th>Decision evidence</th><th>Decision date</th><th>Decision time</th><th style={sourceColumn}>Documents</th></tr></thead><tbody>{records.map((row) => {
        const expanded = expandedRecordIds.includes(row.id);
        const rowItemCount = row.phase_items?.length || 0;
        return <Fragment key={row.id}><tr><td><strong>{row.document_name}</strong></td><td><strong>Phase {row.phase_number}</strong><br/>{row.phase_title}</td><td><button type="button" style={itemCountButton} onClick={() => toggleRecordItems(row.id)} aria-expanded={expanded} aria-controls={`sign-off-items-${row.id}`} disabled={!rowItemCount} title={rowItemCount ? `${expanded ? "Hide" : "Show"} signed-off items` : "No items recorded"}>{rowItemCount}<span aria-hidden="true" style={itemChevron}>{expanded ? "▴" : "▾"}</span></button></td><td>{row.recipient_email}<br/><span style={muted}>Sent {new Date(row.sent_at).toLocaleString()}</span></td><td><span data-status={row.status} style={decisionStatusStyle(row.status)}>{row.status}</span></td><td>{row.decided_at ? <>{row.decision_name}<br/>{row.decision_email}{row.decision_note ? <><br/>{row.decision_note}</> : null}{row.certificate_sha256 ? <><br/><span style={hashText}>SHA-256: {row.certificate_sha256}</span></> : null}</> : "Awaiting response"}</td><td>{decisionDate(row.decided_at)}</td><td>{decisionTime(row.decided_at)}</td><td style={sourceColumn}><div style={documentLinks}><button style={linkButton} onClick={() => void openSource(row.document_path)}>Open ITP</button>{row.certificate_path ? <button style={linkButton} onClick={() => void openCertificate(row.certificate_path)}>Certificate PDF</button> : null}</div></td></tr>{expanded ? <tr id={`sign-off-items-${row.id}`}><td colSpan={9} style={expandedItemsCell}><div style={expandedItems}><strong>Tasks included in this sign-off</strong><div style={tableWrap}><table style={itemDetailTable}><colgroup><col style={{ width: "120px" }} /><col /></colgroup><thead><tr><th style={itemDetailHeader}>Task ID</th><th style={itemDetailHeader}>Activity description</th></tr></thead><tbody>{row.phase_items.map((item, index) => <tr key={`${item.taskNumber}-${index}`}><td style={itemDetailCell}><strong>{item.taskNumber || "-"}</strong></td><td style={itemDetailCell}>{item.activityDescription || "-"}</td></tr>)}</tbody></table></div></div></td></tr> : null}</Fragment>;
      })}</tbody></table>{!records.length ? <div style={empty}>No sign-off requests have been issued.</div> : null}</div>
    </ImsPanel>
  </main>;
}

function PhaseTable({ phase, selectedTaskIndexes, onToggleTask, onSelectAll, onClear }: { phase: Phase; selectedTaskIndexes: number[]; onToggleTask: (index: number) => void; onSelectAll: () => void; onClear: () => void }) {
  return <div style={preview}><div style={taskActions}><span style={muted}>Choose the individual tasks to include in this sign-off.</span><div style={taskActionButtons}><button type="button" style={taskActionButton} onClick={onSelectAll}>Select all</button><button type="button" style={taskActionButton} onClick={onClear}>Clear</button></div></div><div style={tableWrap}><table className="ims-data-table" style={table}><colgroup><col style={{ width: "58px" }} /><col style={{ width: "120px" }} /><col /></colgroup><thead><tr><th>Select</th><th>Task ID</th><th>Activity description</th></tr></thead><tbody>{phase.items.map((item, index) => <tr key={`${item.taskNumber}-${index}`}><td><input type="checkbox" checked={selectedTaskIndexes.includes(index)} onChange={() => onToggleTask(index)} aria-label={`Select task ${item.taskNumber || index + 1}`} /></td><td>{item.taskNumber || "-"}</td><td>{item.activityDescription || "-"}</td></tr>)}</tbody></table></div></div>;
}

const page: CSSProperties = { display: "grid", gap: 18, width: "100%", maxWidth: "100%", minWidth: 0 };
const metrics: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: 16, minWidth: 0 };
const containedPanel: CSSProperties = { width: "100%", maxWidth: "100%", minWidth: 0, overflow: "hidden", boxSizing: "border-box" };
const formGrid: CSSProperties = { display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: 12, alignItems: "start" };
const sourceToggleRow: CSSProperties = { display: "flex", gap: 8, marginBottom: 14 };
const sourceToggleButton: CSSProperties = { minHeight: 40, border: "1px solid #D0D0CE", borderRadius: 10, padding: "8px 14px", background: "#fff", color: "#53565A", fontWeight: 800, cursor: "pointer" };
const sourceToggleActive: CSSProperties = { ...sourceToggleButton, background: "#005670", color: "#fff", borderColor: "#005670" };
const field: CSSProperties = { display: "grid", gap: 6, color: "#53565A", fontSize: 13, fontWeight: 800 };
const notice: CSSProperties = { padding: 12, borderRadius: 10, background: "#ECECE7", color: "#005670" };
const phaseChoices: CSSProperties = { display: "grid", gap: 10, marginTop: 16, minWidth: 0 };
const choiceHeader: CSSProperties = { display: "grid", gap: 3 };
const phaseChoice: CSSProperties = { border: "1px solid #D0D0CE", borderRadius: 12, padding: 12, background: "#fff", minWidth: 0, overflow: "hidden" };
const phaseCheck: CSSProperties = { display: "grid", gridTemplateColumns: "auto minmax(0,1fr) auto", alignItems: "center", gap: 12, color: "#53565A", cursor: "pointer" };
const itemCount: CSSProperties = { padding: "5px 9px", borderRadius: 999, background: "#ECECE7", color: "#005670", fontSize: 11, fontWeight: 900, whiteSpace: "nowrap" };
const preview: CSSProperties = { display: "grid", gap: 12, marginTop: 12, minWidth: 0 };
const taskActions: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" };
const taskActionButtons: CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap" };
const taskActionButton: CSSProperties = { minHeight: 42, border: "1px solid #D0D0CE", borderRadius: 10, padding: "8px 12px", background: "#EEF7F8", color: "#005670", fontWeight: 800, cursor: "pointer" };
const tableWrap: CSSProperties = { width: "100%", maxWidth: "100%", minWidth: 0, overflowX: "auto", boxSizing: "border-box" };
const table: CSSProperties = { width: "100%", maxWidth: "100%", tableLayout: "fixed", borderCollapse: "collapse", fontSize: 12, overflowWrap: "anywhere", wordBreak: "break-word" };
const muted: CSSProperties = { color: "#53565A", fontSize: 11 };
const actions: CSSProperties = { display: "flex", justifyContent: "flex-end", marginTop: 16 };
const linkButton: CSSProperties = { border: 0, background: "transparent", color: "#005670", fontWeight: 900, cursor: "pointer", whiteSpace: "nowrap", padding: 0 };
const sourceColumn: CSSProperties = { borderLeft: "1px solid #D0D0CE", paddingLeft: 14 };
const documentLinks: CSSProperties = { display: "grid", justifyItems: "start", gap: 8 };
const itemCountButton: CSSProperties = { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4, width: "100%", minWidth: 0, minHeight: 42, padding: 0, border: 0, background: "transparent", color: "#005670", fontWeight: 900, cursor: "pointer" };
const itemChevron: CSSProperties = { fontSize: 10 };
const expandedItemsCell: CSSProperties = { padding: "0 12px 14px", background: "#ECECE7" };
const expandedItems: CSSProperties = { display: "grid", gap: 10, padding: 14, border: "1px solid #D0D0CE", borderRadius: 10, background: "#fff" };
const itemDetailTable: CSSProperties = { width: "100%", borderCollapse: "collapse", tableLayout: "fixed", fontSize: 12 };
const itemDetailHeader: CSSProperties = { padding: "8px 10px", textAlign: "left", background: "#EEF7F8", color: "#005670", borderBottom: "1px solid #D0D0CE" };
const itemDetailCell: CSSProperties = { padding: "9px 10px", textAlign: "left", verticalAlign: "top", borderBottom: "1px solid #D0D0CE", overflowWrap: "anywhere" };
const hashText: CSSProperties = { ...muted, display: "block", marginTop: 4, fontFamily: "monospace" };
const empty: CSSProperties = { padding: 28, textAlign: "center", color: "#53565A" };
