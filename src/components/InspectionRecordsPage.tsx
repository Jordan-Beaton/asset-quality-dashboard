"use client";

import { Fragment, useState, useEffect, useCallback, useRef } from "react";
import { formatNoiRefs, joinNoiList, splitNoiList } from "../lib/inspectionNoi";
import type { CSSProperties, ChangeEvent } from "react";
import { QualityPageHero } from "./QualityPageHero";
import { ImsTopMetaRow } from "./ImsPrimitives";
import { ProjectWorkspaceNav } from "./ProjectWorkspaceNav";
import { QualityKpiCard } from "./QualityKpiCard";
import { supabase } from "../lib/supabase";
import { useUrlState } from "../lib/useUrlState";
import {
  imsColours, imsPanelStyle, imsTableStyle,
  imsTableHeadStyle, imsTableCellStyle, imsPrimaryButtonStyle,
  imsSecondaryButtonStyle, imsGhostButtonStyle,
  imsInputStyle, imsTextareaStyle, imsLabelStyle, imsFieldStyle,
} from "./imsTheme";
import { uploadContentType } from "../lib/fileTypes";
import { getProject } from "../lib/projectRegistry";
import { useProjectRegistry } from "../lib/useProjectRegistry";
import { buildMrb, type MrbResult } from "../lib/mrbBuilder";
import { convertImageToPng, loadMrbContext } from "../lib/mrbContext";

const STORAGE_BUCKET = "project-documents";

// ── Types ─────────────────────────────────────────────────────────────────────

type Recipient = { name: string; email: string };

type NoiPoint = {
  id: string;
  section_number: string;
  activity_description: string;
  intervention_type: string;
  noi_number: string;
  status: string;
};

type RecordFile = {
  id: string;
  record_id: string;
  file_name: string;
  file_path: string;
  file_size: number | null;
  uploaded_at: string;
  noi_numbers?: string | null; // NOIs this file belongs to; empty = all NOIs on the record
};

type Notification = {
  id: string;
  sent_at: string;
  sent_to: Recipient[];
};

type InspectionRecord = {
  id: string;
  project_key: string;
  noi_number: string;
  noi_description: string | null;
  point_snapshots: NoiPoint[];
  recipients: Recipient[];
  notes: string | null;
  last_notified_at: string | null;
  last_notified_to: string | null;
  uploaded_by_name: string | null;
  created_at: string;
  inspection_record_files: RecordFile[];
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function chunked(values: string[], size = 80) {
  const out: string[][] = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

// Manual inspections have no ITP section number.
const sectionLabel = (section: string | null | undefined) => (section ? `§${section}` : "Manual");

function fmtDate(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtSize(bytes: number | null | undefined) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function Pill({ status }: { status: "complete" | "pending" }) {
  const s: CSSProperties = {
    display: "inline-block", fontSize: "10px", fontWeight: 800,
    padding: "2px 9px", borderRadius: "999px",
    background: status === "complete" ? imsColours.brand : imsColours.warning,
    color: "#ffffff",
  };
  return <span style={s}>{status === "complete" ? "Complete" : "Pending records"}</span>;
}

// ── Styles matching the rest of the platform ──────────────────────────────────

const page: CSSProperties = { display: "grid", gap: 16 };

const metricsGrid: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: 16,
  marginBottom: 4,
};

const surface: CSSProperties = {
  ...imsPanelStyle,
  padding: 0,
  overflow: "hidden",
};

const toolbar: CSSProperties = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "12px 16px", borderBottom: `1px solid ${imsColours.border}`, flexWrap: "wrap",
};

// NOI reference beside its own description, one row per NOI; the header uses the same grid so the columns line up.
const noiGrid: CSSProperties = { display: "grid", gridTemplateColumns: "104px minmax(200px, 1fr)", columnGap: 14, alignItems: "start" };

const mrbLinkButton: CSSProperties = { background: "none", border: 0, padding: 0, color: imsColours.brand, fontWeight: 800, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit", fontSize: 12 };

const filterSel: CSSProperties = {
  ...imsInputStyle, width: "auto", minHeight: 38, fontSize: 13, padding: "6px 10px",
};

const tagStyle = (type: string): CSSProperties => ({
  display: "inline-block", fontSize: 10, fontWeight: 800,
  padding: "2px 6px", borderRadius: 4, marginRight: 3, marginBottom: 2,
  background: imsColours.brandSoft,
  color: type.includes("H") ? imsColours.danger : imsColours.brand,
});

const recipChip: CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11,
  background: imsColours.page, border: `1px solid ${imsColours.border}`,
  borderRadius: 999, padding: "2px 9px", marginRight: 3,
};

const emptyState: CSSProperties = {
  padding: "48px 20px", textAlign: "center", color: imsColours.muted,
};

// Modal
const overlay: CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)",
  display: "flex", alignItems: "center", justifyContent: "center",
  zIndex: 200, padding: 20,
};
const modal = (maxW = 680): CSSProperties => ({
  background: imsColours.panel, borderRadius: 14, width: "100%", maxWidth: maxW,
  maxHeight: "90vh", display: "flex", flexDirection: "column",
  boxShadow: "0 20px 60px rgba(0,0,0,0.25)",
});
const modalHeader: CSSProperties = {
  background: imsColours.brand, color: "#fff", padding: "14px 18px",
  borderRadius: "14px 14px 0 0",
  display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0,
};
const modalBody: CSSProperties = {
  overflow: "auto", padding: 18, display: "flex", flexDirection: "column", gap: 14, flex: 1,
};
const modalFooter: CSSProperties = {
  padding: "12px 18px", borderTop: `1px solid ${imsColours.border}`,
  display: "flex", gap: 8, justifyContent: "flex-end", flexShrink: 0,
};
const sectionTitle: CSSProperties = {
  fontSize: 11, fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase" as const,
  color: imsColours.muted, paddingBottom: 6, borderBottom: `1px solid ${imsColours.border}`, marginBottom: 4,
};
const pointRow = (checked: boolean): CSSProperties => ({
  display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 12px",
  border: `1px solid ${checked ? imsColours.brandAccent : imsColours.border}`,
  borderRadius: 8, background: checked ? imsColours.brandSoft : imsColours.page,
  cursor: "pointer",
});
const uploadZone: CSSProperties = {
  border: `2px dashed ${imsColours.border}`, borderRadius: 8,
  padding: 20, textAlign: "center" as const, color: imsColours.muted, fontSize: 13, cursor: "pointer",
};
const evMetaBox: CSSProperties = {
  background: imsColours.page, border: `1px solid ${imsColours.border}`,
  borderRadius: 8, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6,
};
const evRow: CSSProperties = { display: "flex", gap: 10, fontSize: 12 };
const evLbl: CSSProperties = { color: imsColours.muted, minWidth: 120, flexShrink: 0 };
const evVal: CSSProperties = { fontWeight: 600, color: imsColours.ink };
const fileRow: CSSProperties = {
  display: "flex", alignItems: "center", gap: 10, padding: "9px 12px",
  border: `1px solid ${imsColours.border}`, borderRadius: 8, background: imsColours.page,
};
const fileIcon: CSSProperties = {
  width: 32, height: 32, background: imsColours.brandSoft, borderRadius: 6,
  display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, flexShrink: 0,
};
const notifBanner: CSSProperties = {
  display: "flex", alignItems: "center", gap: 8, padding: "8px 12px",
  background: imsColours.brandSoft, border: `1px solid ${imsColours.brandAccent}`, borderRadius: 8,
  fontSize: 12, color: imsColours.brand, fontWeight: 600,
};
const msgStyle = (type: "ok" | "err"): CSSProperties => ({
  position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)",
  background: type === "err" ? imsColours.danger : imsColours.brand,
  color: "#fff", padding: "10px 20px", borderRadius: 10, fontWeight: 700,
  fontSize: 13, zIndex: 300, boxShadow: "0 4px 16px rgba(0,0,0,0.2)", pointerEvents: "none",
});

// ── Component ─────────────────────────────────────────────────────────────────

export function InspectionRecordsPage({ projectKey }: { projectKey: string }) {
  const [records, setRecords] = useState<InspectionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [packBusyId, setPackBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"ok" | "err">("ok");

  const [noiNumbers, setNoiNumbers] = useState<string[]>([]);
  const [noiPoints, setNoiPoints] = useState<NoiPoint[]>([]);
  const [loadingPoints, setLoadingPoints] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  useProjectRegistry();
  // Generate MRB
  const [showMrb, setShowMrb] = useState(false);
  const [mrbPicked, setMrbPicked] = useState<string[]>([]);
  const [mrbRangeFrom, setMrbRangeFrom] = useState("");
  const [mrbRangeTo, setMrbRangeTo] = useState("");
  const [mrbIncludeEmpty, setMrbIncludeEmpty] = useState(false);
  const [mrbBusy, setMrbBusy] = useState(false);
  const [mrbProgress, setMrbProgress] = useState("");
  const [mrbError, setMrbError] = useState("");
  const [mrbDone, setMrbDone] = useState<MrbResult | null>(null);
  const [addNois, setAddNois] = useState<string[]>([]);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [fileNois, setFileNois] = useState<Record<string, string[]>>({});
  const [addRecipients, setAddRecipients] = useState<Recipient[]>([]);
  const [addRecipName, setAddRecipName] = useState("");
  const [addRecipEmail, setAddRecipEmail] = useState("");
  const [addNotes, setAddNotes] = useState("");
  const [addFiles, setAddFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [evidenceRecord, setEvidenceRecord] = useState<InspectionRecord | null>(null);
  const [evidenceNotifs, setEvidenceNotifs] = useState<Notification[]>([]);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [uploadingMore, setUploadingMore] = useState(false);
  const moreFileRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const moreFolderRef = useRef<HTMLInputElement>(null);

  const [supplierByRecord, setSupplierByRecord] = useState<Record<string, string>>({});
  const [expandedNois, setExpandedNois] = useState<Set<string>>(new Set());
  const [openMore, setOpenMore] = useState<Set<string>>(new Set());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [filterSupplier, setFilterSupplier] = useUrlState<string>("supplier", "all");
  const [filterStatus, setFilterStatus] = useUrlState<"all" | "complete" | "pending">("status", "all", ["all", "complete", "pending"]);

  async function deleteRecord(record: InspectionRecord) {
    const files = record.inspection_record_files.length;
    const label = formatNoiRefs(record.noi_number);
    const ok = window.confirm(`Delete the inspection record for ${label}?\n\n${files ? `This also permanently deletes its ${files} file${files === 1 ? "" : "s"}. ` : ""}It cannot be undone.`);
    if (!ok) return;
    setDeletingId(record.id);
    try {
      const response = await fetch("/api/projects/inspection-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", recordId: record.id }),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(result.error || "The record could not be deleted.");
      setRecords(prev => prev.filter(r => r.id !== record.id));
      showMsg(`Deleted the record for ${label}.`, "ok");
    } catch (err) {
      showMsg(err instanceof Error ? err.message : "The record could not be deleted.", "err");
    } finally {
      setDeletingId(null);
    }
  }

  // ── Data loading ──────────────────────────────────────────────────────────

  // The supplier of a record comes from the ITP behind its points (or the supplier on a manual inspection).
  const loadSuppliers = useCallback(async (list: InspectionRecord[]) => {
    const ids = new Set<string>();
    list.forEach(r => (Array.isArray(r.point_snapshots) ? r.point_snapshots : []).forEach(p => { if (p?.id) ids.add(String(p.id)); }));
    const pointIds = Array.from(ids).filter(id => !id.startsWith("manual-"));
    const manualIds = Array.from(ids).filter(id => id.startsWith("manual-")).map(id => id.slice(7));
    const { data: itps } = await supabase.from("project_itps").select("id,document_number,supplier").eq("project_key", projectKey);
    const supplierByItpId = new Map((itps || []).map((i: { id: string; supplier: string | null }) => [String(i.id), String(i.supplier || "").trim()]));
    const supplierByItpNumber = new Map((itps || []).map((i: { document_number: string | null; supplier: string | null }) => [String(i.document_number || "").trim().toLowerCase(), String(i.supplier || "").trim()]));
    const supplierByPoint = new Map<string, string>();
    for (const part of chunked(pointIds)) {
      const { data } = await supabase.from("project_noi_points").select("id,itp_id").in("id", part);
      (data || []).forEach((row: { id: string; itp_id: string | null }) => supplierByPoint.set(String(row.id), supplierByItpId.get(String(row.itp_id)) || ""));
    }
    for (const part of chunked(manualIds)) {
      const { data } = await supabase.from("project_manual_inspections").select("id,itp_reference,supplier").in("id", part);
      (data || []).forEach((row: { id: string; itp_reference: string | null; supplier: string | null }) =>
        supplierByPoint.set(`manual-${row.id}`, supplierByItpNumber.get(String(row.itp_reference || "").trim().toLowerCase()) || String(row.supplier || "").trim()));
    }
    const result: Record<string, string> = {};
    list.forEach(r => {
      const names = new Set<string>();
      (Array.isArray(r.point_snapshots) ? r.point_snapshots : []).forEach(p => { const name = supplierByPoint.get(String(p?.id)); if (name) names.add(name); });
      result[r.id] = Array.from(names).join(", ");
    });
    setSupplierByRecord(result);
  }, [projectKey]);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("inspection_records")
      .select("*, inspection_record_files(*)")
      .eq("project_key", projectKey)
      .order("created_at", { ascending: false });
    if (!error && data) {
      setRecords(data as InspectionRecord[]);
      void loadSuppliers(data as InspectionRecord[]);
    }
    setLoading(false);
  }, [projectKey, loadSuppliers]);

  const loadNoiNumbers = useCallback(async () => {
    const { data } = await supabase
      .from("project_noi_points")
      .select("noi_number")
      .eq("project_key", projectKey)
      .not("noi_number", "is", null)
      .order("noi_number", { ascending: false });
    // NOIs raised from a manual inspection on Overall Inspections count too.
    const { data: manual } = await supabase
      .from("project_manual_inspections")
      .select("noi_number")
      .eq("project_key", projectKey)
      .not("noi_number", "is", null);
    const all = [
      ...(data || []).map((r: { noi_number: string }) => r.noi_number),
      ...(manual || []).map((r: { noi_number: string | null }) => r.noi_number || ""),
    ].map(n => String(n || "").trim()).filter(Boolean);
    setNoiNumbers(Array.from(new Set(all)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })));
  }, [projectKey]);

  useEffect(() => { loadRecords(); loadNoiNumbers(); }, [loadRecords, loadNoiNumbers]);

  useEffect(() => {
    if (addNois.length === 0) { setNoiPoints([]); return; }
    setLoadingPoints(true);
    supabase
      .from("project_noi_points")
      .select("id, section_number, activity_description, intervention_type, noi_number, status")
      .eq("project_key", projectKey)
      .in("noi_number", addNois)
      .order("noi_number")
      .order("section_number")
      .then(async ({ data }) => {
        const fromItps = (data || []) as NoiPoint[];
        const { data: manual } = await supabase
          .from("project_manual_inspections")
          .select("id, title, intervention_type, noi_number, status")
          .eq("project_key", projectKey)
          .in("noi_number", addNois);
        const fromManual: NoiPoint[] = (manual || []).map((m: { id: string; title: string; intervention_type: string | null; noi_number: string; status: string }) => ({
          id: `manual-${m.id}`, section_number: "", activity_description: m.title, intervention_type: m.intervention_type || "", noi_number: m.noi_number, status: m.status,
        }));
        setNoiPoints([...fromItps, ...fromManual]);
        setLoadingPoints(false);
      });
  }, [addNois, projectKey]);

  // ── Helpers ───────────────────────────────────────────────────────────────

  function showMsg(text: string, type: "ok" | "err" = "ok") {
    setMessage(text); setMessageType(type);
    setTimeout(() => setMessage(""), 5000);
  }

  // ── Evidence modal ────────────────────────────────────────────────────────

  async function openEvidence(record: InspectionRecord) {
    setEvidenceRecord(record); setEvidenceNotifs([]); setSignedUrls({});
    const { data: notifs } = await supabase
      .from("inspection_record_notifications")
      .select("id, sent_at, sent_to")
      .eq("record_id", record.id)
      .order("sent_at", { ascending: false });
    if (notifs) setEvidenceNotifs(notifs as Notification[]);
    const urls: Record<string, string> = {};
    for (const f of record.inspection_record_files) {
      const { data: signed } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(f.file_path, 60 * 60 * 24 * 180);
      if (signed?.signedUrl) urls[f.id] = signed.signedUrl;
    }
    setSignedUrls(urls);
  }

  // The same ZIP the recipients are emailed: every file on the record, one download.
  async function downloadPack(record: InspectionRecord) {
    setPackBusyId(record.id);
    try {
      const response = await fetch("/api/projects/inspection-records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pack-link", recordId: record.id }),
      });
      const result = await response.json().catch(() => ({})) as { url?: string; error?: string };
      if (!response.ok || !result.url) throw new Error(result.error || "The document pack could not be prepared.");
      window.location.assign(result.url);
      showMsg(`Downloading the document pack for ${formatNoiRefs(record.noi_number)}.`);
    } catch (err) {
      showMsg(err instanceof Error ? err.message : "The document pack could not be prepared.", "err");
    } finally {
      setPackBusyId(null);
    }
  }

  function closeEvidence() { setEvidenceRecord(null); setEvidenceNotifs([]); setSignedUrls({}); }

  // ── Add modal ─────────────────────────────────────────────────────────────

  function openAdd(prefillNoi?: string) {
    setAddNois(splitNoiList(prefillNoi)); setUnticked(new Set()); setFileNois({}); setAddRecipients([]);
    setAddRecipName(""); setAddRecipEmail(""); setAddNotes(""); setAddFiles([]); setShowAdd(true);
  }

  function togglePoint(id: string) {
    setUnticked(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  function toggleNoi(n: string) {
    setAddNois(prev => (prev.includes(n) ? prev.filter(x => x !== n) : [...prev, n]));
  }

  function toggleGroup(noi: string, on: boolean) {
    setUnticked(prev => {
      const next = new Set(prev);
      noiPoints.filter(p => p.noi_number === noi).forEach(p => (on ? next.delete(p.id) : next.add(p.id)));
      return next;
    });
  }

  function fileKey(f: File) { return `${f.name}|${f.size}|${f.lastModified}`; }

  // Files picked from a folder keep their folder path in the name ("Folder - Sub - file.pdf"), so nothing collides and the
  // structure is still visible. System junk files are skipped.
  function folderFiles(list: FileList | null): File[] {
    return Array.from(list || [])
      .filter(file => !/^(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(file.name) && !file.name.startsWith("~$"))
      .map(file => {
        const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || "";
        return rel && rel !== file.name ? new File([file], rel.split("/").join(" - "), { type: file.type, lastModified: file.lastModified }) : file;
      });
  }

  function toggleFileNoi(f: File, noi: string) {
    setFileNois(prev => {
      const key = fileKey(f);
      const current = prev[key] && prev[key].length ? prev[key] : [...addNois];
      const next = current.includes(noi) ? current.filter(x => x !== noi) : [...current, noi];
      return { ...prev, [key]: next };
    });
  }

  function addRecipient() {
    const name = addRecipName.trim(); const email = addRecipEmail.trim();
    if (!email.includes("@")) return;
    setAddRecipients(prev => [...prev, { name, email }]);
    setAddRecipName(""); setAddRecipEmail("");
  }

  async function saveRecord() {
    if (addNois.length === 0) { showMsg("Select at least one NOI reference.", "err"); return; }
    const chosenPoints = noiPoints.filter(p => !unticked.has(p.id) && addNois.includes(p.noi_number));
    if (chosenPoints.length === 0) { showMsg("Select at least one ITP point.", "err"); return; }
    setSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const userName = user?.user_metadata?.full_name || user?.email || "Unknown";
      const selectedPoints = chosenPoints;
      const pointSnapshots = selectedPoints.map(p => ({
        id: p.id, section_number: p.section_number, noi_number: p.noi_number,
        activity_description: p.activity_description, intervention_type: p.intervention_type,
      }));
      // Only the NOIs that still have a ticked point belong on the record.
      const coveredNois = addNois.filter(n => selectedPoints.some(p => p.noi_number === n)).sort();
      const noiDesc = selectedPoints.map(p => p.activity_description).join("; ").slice(0, 200) || null;

      const { data: newRecord, error: insertErr } = await supabase
        .from("inspection_records")
        .insert({
          project_key: projectKey, noi_number: joinNoiList(coveredNois), noi_description: noiDesc,
          point_snapshots: pointSnapshots, recipients: addRecipients,
          notes: addNotes.trim() || null, uploaded_by_name: userName,
        })
        .select().single();
      if (insertErr || !newRecord) throw insertErr || new Error("Insert failed.");

      for (const file of addFiles) {
        const path = `${projectKey}/inspection-records/${newRecord.id}/${Date.now()}-${file.name}`;
        const { error: upErr } = await supabase.storage.from(STORAGE_BUCKET).upload(path, file, { contentType: uploadContentType(file) });
        if (upErr) throw upErr;
        const picked = (fileNois[fileKey(file)] || []).filter(n => coveredNois.includes(n));
        const tagged = picked.length > 0 && picked.length < coveredNois.length ? joinNoiList([...picked].sort()) : null;
        const baseRow = { record_id: newRecord.id, file_name: file.name, file_path: path, file_size: file.size };
        let { error: rowErr } = await supabase.from("inspection_record_files").insert(tagged ? { ...baseRow, noi_numbers: tagged } : baseRow);
        // If the noi_numbers column has not been added yet, keep the file (it then applies to every NOI).
        if (rowErr && tagged) ({ error: rowErr } = await supabase.from("inspection_record_files").insert(baseRow));
        if (rowErr) throw rowErr;
      }

      if (addRecipients.length > 0 && addFiles.length > 0) {
        await fetch("/api/projects/inspection-records", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "notify", recordId: newRecord.id }),
        });
      }
      showMsg(`Record saved${addRecipients.length > 0 && addFiles.length > 0 ? " and notification sent." : "."}`);
      setShowAdd(false); loadRecords();
    } catch (err) {
      showMsg(err instanceof Error ? err.message : "Save failed.", "err");
    } finally {
      setSaving(false);
    }
  }

  async function sendNotification() {
    if (!evidenceRecord) return;
    setSending(true);
    try {
      const res = await fetch("/api/projects/inspection-records", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "notify", recordId: evidenceRecord.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Send failed.");
      showMsg("Notification sent.");
      await loadRecords();
      const { data: refreshed } = await supabase.from("inspection_records").select("*, inspection_record_files(*)").eq("id", evidenceRecord.id).single();
      if (refreshed) setEvidenceRecord(refreshed as InspectionRecord);
      const { data: notifs } = await supabase.from("inspection_record_notifications").select("id, sent_at, sent_to").eq("record_id", evidenceRecord.id).order("sent_at", { ascending: false });
      if (notifs) setEvidenceNotifs(notifs as Notification[]);
    } catch (err) {
      showMsg(err instanceof Error ? err.message : "Send failed.", "err");
    } finally { setSending(false); }
  }

  async function uploadMoreFiles(e: ChangeEvent<HTMLInputElement>) {
    if (!evidenceRecord || !e.target.files?.length) return;
    const chosen = e.target === moreFolderRef.current ? folderFiles(e.target.files) : Array.from(e.target.files);
    setUploadingMore(true);
    try {
      for (const file of chosen) {
        const path = `${projectKey}/inspection-records/${evidenceRecord.id}/${Date.now()}-${file.name}`;
        const { error: upErr } = await supabase.storage.from(STORAGE_BUCKET).upload(path, file, { contentType: uploadContentType(file) });
        if (upErr) throw upErr;
        await supabase.from("inspection_record_files").insert({ record_id: evidenceRecord.id, file_name: file.name, file_path: path, file_size: file.size });
      }
      showMsg("Files uploaded.");
      const { data: refreshed } = await supabase.from("inspection_records").select("*, inspection_record_files(*)").eq("id", evidenceRecord.id).single();
      if (refreshed) {
        setEvidenceRecord(refreshed as InspectionRecord);
        const urls = { ...signedUrls };
        for (const f of (refreshed as InspectionRecord).inspection_record_files) {
          if (!urls[f.id]) {
            const { data: signed } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(f.file_path, 60 * 60 * 24 * 180);
            if (signed?.signedUrl) urls[f.id] = signed.signedUrl;
          }
        }
        setSignedUrls(urls);
      }
      loadRecords();
    } catch (err) {
      showMsg(err instanceof Error ? err.message : "Upload failed.", "err");
    } finally { setUploadingMore(false); if (moreFileRef.current) moreFileRef.current.value = ""; if (moreFolderRef.current) moreFolderRef.current.value = ""; }
  }

  // ── MRB ───────────────────────────────────────────────────────────────────

  function saveBytes(bytes: Uint8Array, name: string, type: string) {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
    const link = document.createElement("a");
    link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // Builds the MRB in this browser from the records and their files, then downloads it as one PDF.
  async function generateMrb() {
    setMrbBusy(true); setMrbError(""); setMrbDone(null); setMrbProgress("Starting...");
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const issuedBy = String(user?.user_metadata?.full_name || user?.email || "");
      setMrbProgress("Finding each inspection's ITP and supplier...");
      const context = await loadMrbContext(supabase, projectKey, records);
      const result = await buildMrb({
        projectLabel: getProject(projectKey).label,
        records, context, issuedBy, only: mrbPicked, includeEmpty: mrbIncludeEmpty,
        loadFile: async (path) => {
          const { data, error } = await supabase.storage.from(STORAGE_BUCKET).download(path);
          if (error || !data) throw new Error(error?.message || "download failed");
          return new Uint8Array(await data.arrayBuffer());
        },
        convertImage: convertImageToPng,
        onProgress: setMrbProgress,
      });
      saveBytes(result.bytes, result.fileName, "application/pdf");
      // The attached files again, in NOI folders, for viewers that cannot open PDF attachments.
      if (result.attachmentsZip) setTimeout(() => saveBytes(result.attachmentsZip as Uint8Array, result.attachmentsZipName, "application/zip"), 900);
      setMrbDone(result); setMrbProgress("");
    } catch (err) {
      setMrbError(err instanceof Error ? err.message : "The MRB could not be built.");
      setMrbProgress("");
    } finally {
      setMrbBusy(false);
    }
  }

  // ── Derived values ────────────────────────────────────────────────────────

  const allNois = Array.from(new Set(records.flatMap(r => splitNoiList(r.noi_number)))).sort((a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || a.localeCompare(b));
  const filesForNoi = (noi: string) => records.reduce((sum, record) => {
    const nois = splitNoiList(record.noi_number);
    if (!nois.includes(noi)) return sum;
    return sum + record.inspection_record_files.filter(file => { const tagged = splitNoiList(file.noi_numbers); return tagged.length === 0 || tagged.includes(noi); }).length;
  }, 0);
  const totalComplete = records.filter(r => r.inspection_record_files.length > 0).length;
  const totalPending = records.length - totalComplete;
  // A record can list more than one supplier ("A, B"), so it matches any of them.
  const supplierOptions = Array.from(new Set(Object.values(supplierByRecord).flatMap(value => value.split(", ")).map(name => name.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const filtered = records.filter(r => {
    if (filterSupplier !== "all" && !(supplierByRecord[r.id] || "").split(", ").map(name => name.trim()).includes(filterSupplier)) return false;
    if (filterStatus === "all") return true;
    const hasFiles = r.inspection_record_files.length > 0;
    return filterStatus === "complete" ? hasFiles : !hasFiles;
  });

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <main style={page}>
      <QualityPageHero label="Project Management · Inspection Records" title="Inspection Records" description="Link completed inspection documentation to NOIs and notify recipients." />
      <ImsTopMetaRow status={<><strong>Status:</strong> {message || "Link completed inspection documentation to NOIs and notify recipients."}</>} />
      <ProjectWorkspaceNav projectKey={projectKey} active="inspection-records" />

      <section style={metricsGrid}>
        <QualityKpiCard title="Total Records" value={records.length} accent={imsColours.brand} />
        <QualityKpiCard title="Complete" value={totalComplete} accent={imsColours.brandAccent} />
        <QualityKpiCard title="Pending Records" value={totalPending} accent={imsColours.warning} />
      </section>

      <section style={surface}>
        <div style={toolbar}>
          <button style={imsPrimaryButtonStyle} onClick={() => openAdd()}>＋ Add Inspection Record</button>
          <button style={{ ...imsSecondaryButtonStyle, minHeight: 0 }} disabled={records.length === 0} title="Pull every NOI's records and documents into one PDF" onClick={() => { setMrbDone(null); setMrbError(""); setMrbPicked(allNois); setShowMrb(true); }}>Generate MRB</button>
          <select style={filterSel} value={filterStatus} onChange={e => setFilterStatus(e.target.value as "all" | "complete" | "pending")}>
            <option value="all">Status: All</option>
            <option value="complete">Complete</option>
            <option value="pending">Pending records</option>
          </select>
          <select style={filterSel} value={filterSupplier} onChange={e => setFilterSupplier(e.target.value)} aria-label="Filter by supplier">
            <option value="all">Supplier: All</option>
            {supplierOptions.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          {filterSupplier !== "all" && (
            <button type="button" style={{ ...imsGhostButtonStyle, fontSize: 12, padding: "6px 12px", minHeight: 0 }} onClick={() => setFilterSupplier("all")}>Clear filter</button>
          )}
        </div>

        {loading ? (
          <div style={emptyState}>Loading…</div>
        ) : filtered.length === 0 ? (
          <div style={emptyState}>
            <div style={{ fontSize: 32, marginBottom: 8 }}>📋</div>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>No inspection records yet</div>
            <div style={{ fontSize: 13 }}>Click "＋ Add Inspection Record" to link completed documentation to an NOI.</div>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={imsTableStyle}>
              <thead>
                <tr>
                  <th style={imsTableHeadStyle} colSpan={2}>
                    <div style={noiGrid}><span>NOI Ref</span><span>Description</span></div>
                  </th>
                  {["Supplier", "ITP Points", "Files", "Status", "Evidence", "More"].map((h, i) => (
                    <th key={i} style={imsTableHeadStyle}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(record => {
                  const hasFiles = record.inspection_record_files.length > 0;
                  const points: NoiPoint[] = Array.isArray(record.point_snapshots) ? record.point_snapshots : [];
                  const recipients: Recipient[] = Array.isArray(record.recipients) ? record.recipients : [];
                  const nois = splitNoiList(record.noi_number);
                  // Each NOI's own description, from the points saved on the record.
                  const descByNoi = new Map<string, string[]>();
                  points.forEach(p => {
                    const n = String(p.noi_number || "").replace(/^NOI-?/i, "").trim();
                    const d = String(p.activity_description || "").trim();
                    if (!n || !d) return;
                    const list = descByNoi.get(n) || [];
                    if (!list.includes(d)) list.push(d);
                    descByNoi.set(n, list);
                  });
                  // Older records saved before points carried their NOI number: split the joined description by position when the counts agree.
                  const joinedParts = String(record.noi_description || "").split(/;\s*/).map(part => part.trim()).filter(Boolean);
                  const byPosition = descByNoi.size === 0 && nois.length > 1 && joinedParts.length === nois.length;
                  const describe = (n: string) =>
                    (descByNoi.get(n) || []).join("; ")
                    || (nois.length === 1 ? record.noi_description || "" : "")
                    || (byPosition ? joinedParts[nois.indexOf(n)] || "" : "");
                  const moreOpen = openMore.has(record.id);
                  const ghostSmall: CSSProperties = { ...imsGhostButtonStyle, fontSize: 11, padding: "5px 10px", minHeight: 0 };
                  return (
                    <Fragment key={record.id}>
                      <tr>
                        <td colSpan={2} className="ims-weight-normal" style={{ ...imsTableCellStyle, verticalAlign: "top" }}>
                          <div style={{ ...noiGrid, rowGap: 6, alignItems: "center" }}>
                            {(expandedNois.has(record.id) ? nois : nois.slice(0, 3)).map(n => (
                              <Fragment key={n}>
                                <span style={{ ...recipChip, marginRight: 0, whiteSpace: "nowrap", fontWeight: 400, color: imsColours.brand, justifySelf: "start" }}>NOI-{n}</span>
                                <span style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", fontSize: 13, fontWeight: 400 }}>{describe(n) || "—"}</span>
                              </Fragment>
                            ))}
                          </div>
                          {nois.length > 3 && (
                            <button
                              type="button"
                              aria-expanded={expandedNois.has(record.id)}
                              onClick={() => setExpandedNois(prev => { const next = new Set(prev); if (next.has(record.id)) next.delete(record.id); else next.add(record.id); return next; })}
                              style={{ marginTop: 6, fontSize: 11, fontWeight: 800, color: imsColours.brand, background: "none", border: 0, padding: 0, cursor: "pointer", textDecoration: "underline", fontFamily: "inherit" }}
                            >
                              {expandedNois.has(record.id) ? "Show less" : `+${nois.length - 3} more`}
                            </button>
                          )}
                          {nois.length > 1 && <div style={{ fontSize: 11, fontWeight: 600, color: imsColours.muted, marginTop: 3 }}>{nois.length} NOIs</div>}
                        </td>
                        <td style={{ ...imsTableCellStyle, fontWeight: 400 }}>{supplierByRecord[record.id] || <span style={{ color: imsColours.muted }}>—</span>}</td>
                        <td style={imsTableCellStyle}>
                          {points.slice(0, 4).map((p, i) => (
                            <span key={i} style={tagStyle(p.intervention_type)}>{sectionLabel(p.section_number)} {p.intervention_type}</span>
                          ))}
                          {points.length > 4 && <span style={{ fontSize: 10, color: imsColours.muted }}>+{points.length - 4} more</span>}
                        </td>
                        <td style={{ ...imsTableCellStyle, textAlign: "center" }}>
                          {hasFiles ? record.inspection_record_files.length : "—"}
                        </td>
                        <td style={imsTableCellStyle}><Pill status={hasFiles ? "complete" : "pending"} /></td>
                        <td style={{ ...imsTableCellStyle, whiteSpace: "nowrap" }}>
                          {hasFiles ? (
                            <button style={ghostSmall} onClick={() => openEvidence(record)}>
                              📎 Open Evidence
                            </button>
                          ) : (
                            <button style={{ ...imsSecondaryButtonStyle, fontSize: 11, padding: "5px 10px", minHeight: 0 }} onClick={() => openAdd(record.noi_number)}>
                              ＋ Add Records
                            </button>
                          )}
                        </td>
                        <td style={{ ...imsTableCellStyle, whiteSpace: "nowrap" }}>
                          <button
                            type="button"
                            aria-expanded={moreOpen}
                            style={ghostSmall}
                            onClick={() => setOpenMore(prev => { const next = new Set(prev); if (next.has(record.id)) next.delete(record.id); else next.add(record.id); return next; })}
                          >
                            {moreOpen ? "Less ▴" : "More ▾"}
                          </button>
                        </td>
                      </tr>
                      {moreOpen && (
                        <tr>
                          <td colSpan={8} style={{ ...imsTableCellStyle, background: imsColours.page }}>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 28px", alignItems: "center" }}>
                              <div style={{ fontSize: 12 }}>
                                <strong>Uploaded</strong> {fmtDate(record.created_at)}{record.uploaded_by_name ? ` by ${record.uploaded_by_name}` : ""}
                              </div>
                              <div style={{ fontSize: 12, display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                                <strong style={{ marginRight: 4 }}>Recipients</strong>
                                {recipients.length === 0 ? <span style={{ color: imsColours.muted }}>None</span> : recipients.map((r, i) => (
                                  <span key={i} style={recipChip} title={r.email}>{r.name || r.email}</span>
                                ))}
                              </div>
                              <div style={{ display: "flex", gap: 8, marginLeft: "auto" }}>
                                {hasFiles && (
                                  <button
                                    style={{ ...ghostSmall, opacity: packBusyId === record.id ? 0.6 : 1 }}
                                    disabled={packBusyId === record.id}
                                    title={`Download all ${record.inspection_record_files.length} file${record.inspection_record_files.length === 1 ? "" : "s"} as one ZIP`}
                                    onClick={() => void downloadPack(record)}
                                  >
                                    {packBusyId === record.id ? "Preparing..." : "Download ZIP"}
                                  </button>
                                )}
                                <button
                                  style={{ ...ghostSmall, color: imsColours.danger, opacity: deletingId === record.id ? 0.6 : 1 }}
                                  disabled={deletingId === record.id}
                                  onClick={() => void deleteRecord(record)}
                                >
                                  {deletingId === record.id ? "Removing..." : "Delete record"}
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ── GENERATE MRB MODAL ── */}
      {showMrb && (
        <div style={overlay} onClick={e => e.target === e.currentTarget && !mrbBusy && setShowMrb(false)}>
          <div style={modal(560)}>
            <div style={modalHeader}>
              <span style={{ fontWeight: 800, fontSize: 14 }}>Generate MRB</span>
              <button disabled={mrbBusy} onClick={() => setShowMrb(false)} style={{ background: "none", border: "none", color: "#fff", fontSize: 20, cursor: "pointer", lineHeight: 1 }}>✕</button>
            </div>
            <div style={modalBody}>
              <div style={{ fontSize: 13, color: imsColours.muted, lineHeight: 1.5 }}>
                One PDF for the project: a cover, a clickable index, a front sheet for each NOI (in number order) and then everything filed for that NOI, each page stamped with its MRB page number. It is built here in your browser from the files attached to the records.
              </div>
              <div style={imsFieldStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <span style={imsLabelStyle}>Tick the NOIs to include ({mrbPicked.length} of {allNois.length})</span>
                  <span style={{ display: "flex", gap: 8 }}>
                    <button type="button" style={mrbLinkButton} disabled={mrbBusy} onClick={() => setMrbPicked(allNois)}>Select all</button>
                    <button type="button" style={mrbLinkButton} disabled={mrbBusy} onClick={() => setMrbPicked([])}>Clear</button>
                  </span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 6, maxHeight: 230, overflowY: "auto", border: `1px solid ${imsColours.border}`, borderRadius: 10, padding: 8 }}>
                  {allNois.map(n => {
                    const files = filesForNoi(n);
                    const on = mrbPicked.includes(n);
                    return (
                      <label key={n} style={{ display: "flex", gap: 7, alignItems: "center", fontSize: 12.5, cursor: "pointer", padding: "4px 6px", borderRadius: 7, background: on ? imsColours.brandSoft : "transparent" }}>
                        <input type="checkbox" checked={on} disabled={mrbBusy} onChange={() => setMrbPicked(prev => prev.includes(n) ? prev.filter(x => x !== n) : [...prev, n])} style={{ accentColor: imsColours.brand }} />
                        <span style={{ fontWeight: 700 }}>NOI-{n}</span>
                        <span style={{ color: imsColours.muted, fontSize: 11 }}>{files === 0 ? "no files" : `${files} file${files === 1 ? "" : "s"}`}</span>
                      </label>
                    );
                  })}
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 12, color: imsColours.muted }}>
                  <span>Tick a run in one go:</span>
                  <select aria-label="Range from" style={filterSel} value={mrbRangeFrom} disabled={mrbBusy} onChange={e => setMrbRangeFrom(e.target.value)}>
                    <option value="">from</option>
                    {allNois.map(n => <option key={n} value={n}>NOI-{n}</option>)}
                  </select>
                  <select aria-label="Range to" style={filterSel} value={mrbRangeTo} disabled={mrbBusy} onChange={e => setMrbRangeTo(e.target.value)}>
                    <option value="">to</option>
                    {allNois.map(n => <option key={n} value={n}>NOI-{n}</option>)}
                  </select>
                  <button type="button" style={mrbLinkButton} disabled={mrbBusy || !mrbRangeFrom || !mrbRangeTo} onClick={() => {
                    const lo = Math.min(parseInt(mrbRangeFrom, 10) || 0, parseInt(mrbRangeTo, 10) || 0);
                    const hi = Math.max(parseInt(mrbRangeFrom, 10) || 0, parseInt(mrbRangeTo, 10) || 0);
                    const inside = allNois.filter(n => { const v = parseInt(n, 10) || 0; return v >= lo && v <= hi; });
                    setMrbPicked(prev => Array.from(new Set([...prev, ...inside])));
                  }}>Add to selection</button>
                </div>
              </div>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, cursor: "pointer" }}>
                <input type="checkbox" checked={mrbIncludeEmpty} disabled={mrbBusy} onChange={e => setMrbIncludeEmpty(e.target.checked)} style={{ accentColor: imsColours.brand, marginTop: 2 }} />
                <span>Give NOIs with no files yet a front sheet too. Otherwise they are left out and listed on the last page.</span>
              </label>
              <div style={{ fontSize: 12, color: imsColours.muted, lineHeight: 1.5 }}>
                Nothing is left out. ZIP files are opened and what is inside is filed under the NOI. PDFs and pictures become pages. Word, Excel and other formats get a slip page in their place and the file is embedded in the PDF as an attachment, and also saved in a second download, a ZIP of those files. A large set can take a minute or two.
              </div>
              {mrbBusy && <div role="status" style={{ fontSize: 13, fontWeight: 700, color: imsColours.brand }}>{mrbProgress || "Working..."}</div>}
              {mrbError && <div role="alert" style={{ fontSize: 13, fontWeight: 700, color: imsColours.danger }}>{mrbError}</div>}
              {mrbDone && (
                <div role="status" style={{ fontSize: 13, lineHeight: 1.6, background: imsColours.brandSoft, border: `1px solid ${imsColours.brandAccent}`, borderRadius: 10, padding: "10px 12px" }}>
                  <strong>{mrbDone.fileName}</strong> has been downloaded: {mrbDone.pages} pages, {mrbDone.nois} NOI{mrbDone.nois === 1 ? "" : "s"}.
                  <div>{mrbDone.documents} document{mrbDone.documents === 1 ? "" : "s"} shown as pages{mrbDone.fromZips > 0 ? `, including ${mrbDone.fromZips} file${mrbDone.fromZips === 1 ? "" : "s"} taken out of ZIP files` : ""}.</div>
                  {mrbDone.attached > 0 && (
                    <div>
                      {mrbDone.attached} file{mrbDone.attached === 1 ? "" : "s"} (Word, Excel or similar) embedded as attachments, each with a slip page. They are also in <strong>{mrbDone.attachmentsZipName}</strong>, which downloads with the PDF.{" "}
                      <button type="button" style={{ background: "none", border: 0, padding: 0, color: imsColours.brand, fontWeight: 800, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit", fontSize: 13 }} onClick={() => mrbDone.attachmentsZip && saveBytes(mrbDone.attachmentsZip, mrbDone.attachmentsZipName, "application/zip")}>Download the ZIP again</button>
                    </div>
                  )}
                  {mrbDone.missing.length > 0 && <div style={{ color: imsColours.danger, fontWeight: 700 }}>{mrbDone.missing.length} file{mrbDone.missing.length === 1 ? "" : "s"} could not be retrieved from storage and {mrbDone.missing.length === 1 ? "is" : "are"} listed on the last page.</div>}
                  {mrbDone.empty.length > 0 && <div>{mrbDone.empty.length} NOI{mrbDone.empty.length === 1 ? " has" : "s have"} no files yet and {mrbDone.empty.length === 1 ? "is" : "are"} listed on the last page.</div>}
                </div>
              )}
            </div>
            <div style={modalFooter}>
              <button style={imsGhostButtonStyle} disabled={mrbBusy} onClick={() => setShowMrb(false)}>Close</button>
              <button style={imsPrimaryButtonStyle} disabled={mrbBusy || mrbPicked.length === 0} onClick={() => void generateMrb()}>{mrbBusy ? "Building..." : mrbDone ? "Generate again" : `Generate PDF (${mrbPicked.length} NOI${mrbPicked.length === 1 ? "" : "s"})`}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── ADD RECORD MODAL ── */}
      {showAdd && (
        <div style={overlay} onClick={e => e.target === e.currentTarget && setShowAdd(false)}>
          <div style={modal(700)}>
            <div style={modalHeader}>
              <span style={{ fontWeight: 800, fontSize: 14 }}>Add Inspection Record</span>
              <button onClick={() => setShowAdd(false)} style={{ background: "none", border: "none", color: "#fff", fontSize: 20, cursor: "pointer", lineHeight: 1 }}>✕</button>
            </div>
            <div style={modalBody}>
              <div style={imsFieldStyle}>
                <label style={{ ...imsLabelStyle, fontSize: 11, textTransform: "uppercase" as const, letterSpacing: "0.05em" }}>NOI references: tick every NOI this record covers</label>
                {noiNumbers.length === 0 ? (
                  <p style={{ color: imsColours.muted, fontSize: 13 }}>No NOIs have been issued for this project yet.</p>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: 6 }}>
                    {noiNumbers.map(n => {
                      const on = addNois.includes(n);
                      return (
                        <label key={n} style={{ display: "flex", alignItems: "center", gap: 8, border: `1px solid ${on ? imsColours.brand : imsColours.border}`, background: on ? "#ECECE7" : "#fff", borderRadius: 8, padding: "7px 10px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
                          <input type="checkbox" checked={on} onChange={() => toggleNoi(n)} style={{ accentColor: imsColours.brand }} />
                          NOI-{n}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {addNois.length > 0 && (
                <div>
                  <div style={sectionTitle}>ITP Points Called Up: tick which this record covers ({noiPoints.filter(p => !unticked.has(p.id) && addNois.includes(p.noi_number)).length} selected across {addNois.length} NOI{addNois.length === 1 ? "" : "s"})</div>
                  {loadingPoints ? (
                    <p style={{ color: imsColours.muted, fontSize: 13 }}>Loading points…</p>
                  ) : noiPoints.length === 0 ? (
                    <p style={{ color: imsColours.muted, fontSize: 13 }}>No W/H points found for the selected NOIs.</p>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {[...addNois].sort().map(noi => {
                        const group = noiPoints.filter(p => p.noi_number === noi);
                        const allOn = group.length > 0 && group.every(p => !unticked.has(p.id));
                        return (
                          <div key={noi} style={{ border: `1px solid ${imsColours.border}`, borderRadius: 8, padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontWeight: 800, fontSize: 13, color: imsColours.brand }}>
                              <span>NOI-{noi}</span>
                              <button type="button" style={{ background: "none", border: "none", color: imsColours.brand, fontWeight: 700, fontSize: 12, cursor: "pointer" }} onClick={() => toggleGroup(noi, !allOn)}>
                                {allOn ? "Clear all" : "Select all"}
                              </button>
                            </div>
                            {group.length === 0 && <p style={{ color: imsColours.muted, fontSize: 12, margin: 0 }}>No W/H points found for this NOI.</p>}
                            {group.map(point => {
                              const checked = !unticked.has(point.id);
                              return (
                                <div key={point.id} style={pointRow(checked)} onClick={() => togglePoint(point.id)}>
                                  <input type="checkbox" checked={checked} onChange={() => togglePoint(point.id)}
                                    style={{ marginTop: 2, accentColor: imsColours.brand, width: 14, height: 14, flexShrink: 0, cursor: "pointer" }}
                                    onClick={e => e.stopPropagation()} />
                                  <div style={{ flex: 1 }}>
                                    <div style={{ fontSize: 10, fontWeight: 800, color: imsColours.muted, marginBottom: 2 }}>
                                      {sectionLabel(point.section_number)} <span style={tagStyle(point.intervention_type)}>{point.intervention_type}</span>
                                    </div>
                                    <div style={{ fontSize: 12 }}>{point.activity_description}</div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div>
                <div style={sectionTitle}>Recipients</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8, minHeight: 24 }}>
                  {addRecipients.map((r, i) => (
                    <span key={i} style={recipChip}>
                      {r.name ? `${r.name} <${r.email}>` : r.email}
                      <button onClick={() => setAddRecipients(prev => prev.filter((_, j) => j !== i))}
                        style={{ background: "none", border: "none", cursor: "pointer", color: imsColours.muted, fontSize: 13, padding: "0 0 0 3px", lineHeight: 1 }}>✕</button>
                    </span>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <input style={{ ...imsInputStyle, flex: "0 1 160px", minHeight: 38, fontSize: 12 }} placeholder="Name"
                    value={addRecipName} onChange={e => setAddRecipName(e.target.value)} />
                  <input style={{ ...imsInputStyle, flex: "1 1 200px", minHeight: 38, fontSize: 12 }} type="email" placeholder="Email address"
                    value={addRecipEmail} onChange={e => setAddRecipEmail(e.target.value)} onKeyDown={e => e.key === "Enter" && addRecipient()} />
                  <button style={{ ...imsGhostButtonStyle, minHeight: 38, fontSize: 12, padding: "6px 12px" }} onClick={addRecipient}>Add</button>
                </div>
              </div>

              <div style={imsFieldStyle}>
                <label style={{ ...imsLabelStyle, fontSize: 11, textTransform: "uppercase" as const, letterSpacing: "0.05em" }}>Attach Records</label>
                <div style={uploadZone} onClick={() => fileInputRef.current?.click()}>
                  📁 Click to add files (you can add more than once)
                </div>
                <button type="button" style={{ ...imsGhostButtonStyle, marginTop: 6, fontSize: 12, padding: "6px 12px", minHeight: 0 }} onClick={() => folderInputRef.current?.click()}>＋ Add a whole folder</button>
                <input ref={folderInputRef} type="file" multiple style={{ display: "none" }} {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                  onChange={e => { const picked = folderFiles(e.target.files); setAddFiles(prev => [...prev, ...picked.filter(p => !prev.some(x => fileKey(x) === fileKey(p)))]); e.target.value = ""; }} />
                <input ref={fileInputRef} type="file" multiple style={{ display: "none" }}
                  onChange={e => { const picked = e.target.files ? Array.from(e.target.files) : []; setAddFiles(prev => [...prev, ...picked.filter(p => !prev.some(x => fileKey(x) === fileKey(p)))]); e.target.value = ""; }} />
                {addFiles.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                    {addFiles.map(f => {
                      const chosen = fileNois[fileKey(f)] && fileNois[fileKey(f)].length ? fileNois[fileKey(f)] : addNois;
                      return (
                        <div key={fileKey(f)} style={{ border: `1px solid ${imsColours.border}`, borderRadius: 8, padding: "6px 10px", fontSize: 12 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                            <span style={{ color: imsColours.brand, fontWeight: 700, wordBreak: "break-all" }}>{f.name}</span>
                            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setAddFiles(prev => prev.filter(x => fileKey(x) !== fileKey(f)))} style={{ background: "none", border: "none", cursor: "pointer", color: imsColours.muted }}>✕</button>
                          </div>
                          {addNois.length > 1 && (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 4, color: imsColours.muted }}>
                              <span>Applies to:</span>
                              {[...addNois].sort().map(n => (
                                <label key={n} style={{ display: "flex", alignItems: "center", gap: 4, cursor: "pointer" }}>
                                  <input type="checkbox" checked={chosen.includes(n)} onChange={() => toggleFileNoi(f, n)} style={{ accentColor: imsColours.brand }} />
                                  NOI-{n}
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div style={imsFieldStyle}>
                <label style={{ ...imsLabelStyle, fontSize: 11, textTransform: "uppercase" as const, letterSpacing: "0.05em" }}>Notes (optional)</label>
                <textarea style={imsTextareaStyle} placeholder="Any additional context for the recipient…"
                  value={addNotes} onChange={e => setAddNotes(e.target.value)} />
              </div>
            </div>
            <div style={modalFooter}>
              <button style={imsGhostButtonStyle} onClick={() => setShowAdd(false)} disabled={saving}>Cancel</button>
              <button style={imsPrimaryButtonStyle} onClick={saveRecord} disabled={saving}>
                {saving ? "Saving…" : addRecipients.length > 0 ? "Save & Send Notification" : "Save Record"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── EVIDENCE MODAL ── */}
      {evidenceRecord && (
        <div style={overlay} onClick={e => e.target === e.currentTarget && closeEvidence()}>
          <div style={modal(560)}>
            <div style={modalHeader}>
              <span style={{ fontWeight: 800, fontSize: 14 }}>Inspection Evidence: {formatNoiRefs(evidenceRecord.noi_number)}</span>
              <button onClick={closeEvidence} style={{ background: "none", border: "none", color: "#fff", fontSize: 20, cursor: "pointer", lineHeight: 1 }}>✕</button>
            </div>
            <div style={modalBody}>
              <div style={evMetaBox}>
                <div style={evRow}><span style={evLbl}>NOI Reference</span><span style={evVal}>{formatNoiRefs(evidenceRecord.noi_number)}</span></div>
                {evidenceRecord.noi_description && (
                  <div style={evRow}><span style={evLbl}>Description</span><span style={evVal}>{evidenceRecord.noi_description}</span></div>
                )}
                <div style={evRow}>
                  <span style={evLbl}>ITP Points</span>
                  <span style={evVal}>
                    {(Array.isArray(evidenceRecord.point_snapshots) ? evidenceRecord.point_snapshots : []).map((p, i) => (
                      <span key={i} style={tagStyle(p.intervention_type)}>{p.noi_number ? `NOI-${p.noi_number} ` : ""}{sectionLabel(p.section_number)} {p.intervention_type}</span>
                    ))}
                  </span>
                </div>
                <div style={evRow}><span style={evLbl}>Uploaded by</span><span style={evVal}>{evidenceRecord.uploaded_by_name || "—"} · {fmtDate(evidenceRecord.created_at)}</span></div>
                <div style={evRow}>
                  <span style={evLbl}>Recipients</span>
                  <span style={evVal}>{(Array.isArray(evidenceRecord.recipients) ? evidenceRecord.recipients : []).map(r => r.name || r.email).join(", ") || "—"}</span>
                </div>
              </div>

              {evidenceNotifs.length > 0 && (
                <div style={notifBanner}>✅ Last notified {fmtDate(evidenceNotifs[0].sent_at)} — {evidenceNotifs.length} notification{evidenceNotifs.length > 1 ? "s" : ""} sent</div>
              )}

              <div style={sectionTitle}>Attached Files</div>
              {evidenceRecord.inspection_record_files.length === 0 ? (
                <p style={{ color: imsColours.muted, fontSize: 13 }}>No files attached yet.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {evidenceRecord.inspection_record_files.map(f => (
                    <div key={f.id} style={fileRow}>
                      <div style={fileIcon}>📄</div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 12, fontWeight: 700 }}>{f.file_name}</div>
                        <div style={{ fontSize: 11, color: imsColours.muted }}>{fmtSize(f.file_size)} · {fmtDate(f.uploaded_at)}{f.noi_numbers ? ` · ${formatNoiRefs(f.noi_numbers)} only` : ""}</div>
                      </div>
                      {signedUrls[f.id] && (
                        <a href={signedUrls[f.id]} target="_blank" rel="noreferrer"
                          style={{ fontSize: 12, fontWeight: 700, color: imsColours.brand, textDecoration: "underline" }}>
                          Open ↗
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div style={{ ...uploadZone, padding: 12, fontSize: 12 }} onClick={() => moreFileRef.current?.click()}>
                {uploadingMore ? "Uploading…" : "＋ Upload additional files to this record"}
              </div>
              <input ref={moreFileRef} type="file" multiple style={{ display: "none" }} onChange={uploadMoreFiles} />
              <button type="button" style={{ ...imsGhostButtonStyle, marginTop: 6, fontSize: 12, padding: "6px 12px", minHeight: 0 }} disabled={uploadingMore} onClick={() => moreFolderRef.current?.click()}>＋ Add a whole folder</button>
              <input ref={moreFolderRef} type="file" multiple style={{ display: "none" }} {...({ webkitdirectory: "", directory: "" } as Record<string, string>)} onChange={uploadMoreFiles} />

              {evidenceRecord.notes && (
                <>
                  <div style={sectionTitle}>Notes</div>
                  <p style={{ fontSize: 13 }}>{evidenceRecord.notes}</p>
                </>
              )}
            </div>
            <div style={modalFooter}>
              <button style={imsGhostButtonStyle} onClick={closeEvidence}>Close</button>
              <button
                style={{ ...imsPrimaryButtonStyle, background: imsColours.brandAccent }}
                onClick={sendNotification}
                disabled={sending || !(Array.isArray(evidenceRecord.recipients) && evidenceRecord.recipients.length > 0)}
              >
                {sending ? "Sending…" : evidenceNotifs.length > 0 ? "Resend Notification" : "Send Notification"}
              </button>
            </div>
          </div>
        </div>
      )}

      {message && <div style={msgStyle(messageType)}>{message}</div>}
    </main>
  );
}
