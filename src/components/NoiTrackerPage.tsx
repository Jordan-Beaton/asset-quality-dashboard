"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import XLSXStyle from "xlsx-js-style";
import { ImsTopMetaRow } from "./ImsPrimitives";
import { QualityKpiCard } from "./QualityKpiCard";
import { QualityPageHero } from "./QualityPageHero";
import { ProjectWorkspaceNav } from "./ProjectWorkspaceNav";
import { supabase } from "../lib/supabase";
import { getProject } from "../lib/projectRegistry";
import { useProjectRegistry } from "../lib/useProjectRegistry";
import { addColumnChoicePrefix, candidatesForColumn, reviewCandidatesForColumn, sameColumnLabel, type GridResult, type ReviewCandidate } from "../lib/noiColumnGrid";
import { postScan } from "../lib/noiScanClient";
import { useUrlState } from "../lib/useUrlState";

const STORAGE_BUCKET = "project-documents";

type Revision = { id: string; revision: string; file_name: string; file_path: string; is_current: boolean; uploaded_at: string };
type Itp = { id: string; document_number: string; title: string; supplier: string | null; scope: string | null; project_itp_revisions?: Revision[] };
type InterventionType = string;
type Candidate = { sectionNumber: string; activityDescription: string; interventionType: InterventionType; partyHeading: string; confidence: string; sourceLocation: string; selected: boolean };
type NoiPoint = {
  id: string; itp_id: string; revision_id: string; section_number: string; activity_description: string;
  intervention_type: InterventionType; party_heading: string; extraction_confidence: string; source_location: string | null;
  status: string; planned_date: string | null; noi_number: string | null; notes: string | null; manually_confirmed: boolean;
};

const statuses = ["Planned", "NOI Required", "NOI Issued", "Completed", "Cancelled"];
const emptyManualPoint = {
  sectionNumber: "",
  activityDescription: "",
  interventionType: "W",
  partyHeading: "Enshore / Contractor",
  sourceReference: "",
  plannedDate: "",
  noiNumber: "",
  status: "Planned",
  notes: "",
};

function currentRevision(itp: Itp) {
  return (itp.project_itp_revisions || []).find((revision) => revision.is_current)
    || [...(itp.project_itp_revisions || [])].sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0];
}

function typeTone(type: InterventionType) {
  if (type.includes("/")) return { background: "#ECECE7", color: "#53565A" };
  if (type === "H") return { background: "#ECECE7", color: "#F93822" };
  return { background: "#ECECE7", color: "#005670" };
}

function statusTone(status: string) {
  if (status === "NOI Required") return { background: "#FFAD00", color: "#FFFFFF" };
  if (status === "NOI Issued") return { background: "#005670", color: "#FFFFFF" };
  if (status === "Completed") return { background: "#63B1BC", color: "#FFFFFF" };
  if (status === "Cancelled") return { background: "#F93822", color: "#FFFFFF" };
  return { background: "#ECECE7", color: "#53565A" };
}

function validIntervention(value: string) {
  const normalised = value.toUpperCase().replace(/\s+/g, "");
  return /^[A-Z](?:\/[A-Z])*$/.test(normalised) && normalised.split("/").some((part) => part === "W" || part === "H");
}

export function NoiTrackerPage({ projectKey }: { projectKey: string }) {
  useProjectRegistry();
  const config = getProject(projectKey);
  const [itps, setItps] = useState<Itp[]>([]);
  const [points, setPoints] = useState<NoiPoint[]>([]);
  const [selectedItpId, setSelectedItpId] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useUrlState("search", "");
  const [typeFilter, setTypeFilter] = useUrlState("type", "All");
  const [statusFilter, setStatusFilter] = useUrlState("status", "All");
  const [itpNumberFilter, setItpNumberFilter] = useUrlState("itp", "All");
  const [itpTitleFilter, setItpTitleFilter] = useUrlState("title", "All");
  const [supplierFilter, setSupplierFilter] = useUrlState("supplier", "All");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [manualPoint, setManualPoint] = useState(emptyManualPoint);
  const [grid, setGrid] = useState<GridResult | null>(null);
  const [chosenColumn, setChosenColumn] = useState("");
  const [rememberColumn, setRememberColumn] = useState(true);
  const [rememberedColumn, setRememberedColumn] = useState("");
  const [gridNotice, setGridNotice] = useState("");
  // Review (R) and approval (A) points from the same chosen column; they go to the Review Points tracker.
  const [reviewCandidates, setReviewCandidates] = useState<Array<ReviewCandidate & { selected: boolean }>>([]);
  const [scannerOpen, setScannerOpen] = useState(false);
  // The scanner panel collapses by default so the register (what people use
  // day-to-day) isn't pushed below the fold, but it stays open automatically
  // while there's scan/manual-entry work in progress so nothing gets hidden.
  const scannerExpanded = scannerOpen || showManualEntry || candidates.length > 0 || Boolean(grid);

  const load = useCallback(async () => {
    const [itpResult, pointResult] = await Promise.all([
      supabase.from("project_itps").select("id,document_number,title,supplier,scope,project_itp_revisions(id,revision,file_name,file_path,is_current,uploaded_at)").eq("project_key", projectKey).order("document_number"),
      supabase.from("project_noi_points").select("*").eq("project_key", projectKey).order("created_at"),
    ]);
    if (itpResult.error) setMessage(itpResult.error.message);
    else {
      const rows = (itpResult.data || []) as Itp[];
      setItps(rows);
      setSelectedItpId((current) => current || rows[0]?.id || "");
    }
    if (pointResult.error) setMessage(pointResult.error.message.includes("project_noi_points") ? "The NOI register database setup is not live yet. Apply scripts/sql/project_itp_tracker.sql in Supabase." : pointResult.error.message);
    else setPoints((pointResult.data || []) as NoiPoint[]);
  }, [projectKey]);

  useEffect(() => { void load(); }, [load]);

  const selectedItp = itps.find((itp) => itp.id === selectedItpId);
  const pointRows = useMemo(() => points.map((point) => ({ point, itp: itps.find((itp) => itp.id === point.itp_id) })).filter(({ point, itp }) => {
    const haystack = [itp?.document_number, itp?.title, itp?.supplier, point.section_number, point.activity_description, point.noi_number].join(" ").toLowerCase();
    return (!query || haystack.includes(query.toLowerCase()))
      && (typeFilter === "All" || point.intervention_type === typeFilter)
      && (statusFilter === "All" || point.status === statusFilter)
      && (itpNumberFilter === "All" || itp?.document_number === itpNumberFilter)
      && (itpTitleFilter === "All" || itp?.title === itpTitleFilter)
      && (supplierFilter === "All" || (itp?.supplier || "No supplier") === supplierFilter);
  }), [points, itps, query, typeFilter, statusFilter, itpNumberFilter, itpTitleFilter, supplierFilter]);

  // Each filter's own option list is scoped to the OTHER active filters (never
  // to itself), so choosing e.g. Supplier: Dynpap immediately narrows what the
  // ITP number/title, point type and status dropdowns offer to Dynpap-only
  // values, instead of always listing every value across every supplier.
  const itpsMatchingItpFilters = useCallback((exclude: Array<"itpNumber" | "itpTitle" | "supplier">) => itps.filter((itp) => {
    if (!exclude.includes("itpNumber") && itpNumberFilter !== "All" && itp.document_number !== itpNumberFilter) return false;
    if (!exclude.includes("itpTitle") && itpTitleFilter !== "All" && itp.title !== itpTitleFilter) return false;
    if (!exclude.includes("supplier") && supplierFilter !== "All" && (itp.supplier || "No supplier") !== supplierFilter) return false;
    return true;
  }), [itps, itpNumberFilter, itpTitleFilter, supplierFilter]);
  const pointsMatchingPointFilters = useCallback((exclude: Array<"type" | "status">) => points.filter((point) => {
    const itp = itps.find((candidate) => candidate.id === point.itp_id);
    if (itpNumberFilter !== "All" && itp?.document_number !== itpNumberFilter) return false;
    if (itpTitleFilter !== "All" && itp?.title !== itpTitleFilter) return false;
    if (supplierFilter !== "All" && (itp?.supplier || "No supplier") !== supplierFilter) return false;
    if (!exclude.includes("type") && typeFilter !== "All" && point.intervention_type !== typeFilter) return false;
    if (!exclude.includes("status") && statusFilter !== "All" && point.status !== statusFilter) return false;
    return true;
  }), [points, itps, itpNumberFilter, itpTitleFilter, supplierFilter, typeFilter, statusFilter]);
  const itpNumberOptions = useMemo(() => [...new Set(itpsMatchingItpFilters(["itpNumber"]).map((itp) => itp.document_number))].sort(), [itpsMatchingItpFilters]);
  const itpTitleOptions = useMemo(() => [...new Set(itpsMatchingItpFilters(["itpTitle"]).map((itp) => itp.title))].sort(), [itpsMatchingItpFilters]);
  const supplierOptions = useMemo(() => [...new Set(itpsMatchingItpFilters(["supplier"]).map((itp) => itp.supplier || "No supplier"))].sort(), [itpsMatchingItpFilters]);
  const typeOptions = useMemo(() => [...new Set(pointsMatchingPointFilters(["type"]).map((point) => point.intervention_type))].sort(), [pointsMatchingPointFilters]);
  const statusOptions = useMemo(() => {
    const available = new Set(pointsMatchingPointFilters(["status"]).map((point) => point.status));
    return statuses.filter((status) => available.has(status));
  }, [pointsMatchingPointFilters]);

  // Points grouped under their ITP so supplier/revision context is shown once
  // per group instead of repeated on every row, and groups are ordered by
  // document number so the register reads the same way every time.
  const groupedRows = useMemo(() => {
    const groups = new Map<string, { itp?: Itp; rows: typeof pointRows }>();
    pointRows.forEach((row) => {
      const key = row.itp?.id || "unassigned";
      if (!groups.has(key)) groups.set(key, { itp: row.itp, rows: [] });
      groups.get(key)!.rows.push(row);
    });
    return [...groups.values()].sort((a, b) => (a.itp?.document_number || "￿").localeCompare(b.itp?.document_number || "￿"));
  }, [pointRows]);

  const activeFilterChips = useMemo(() => {
    const chips: { key: string; label: string; clear: () => void }[] = [];
    if (query.trim()) chips.push({ key: "query", label: `Search: ${query.trim()}`, clear: () => setQuery("") });
    if (supplierFilter !== "All") chips.push({ key: "supplier", label: `Supplier: ${supplierFilter}`, clear: () => setSupplierFilter("All") });
    if (itpNumberFilter !== "All") chips.push({ key: "itpNumber", label: `ITP: ${itpNumberFilter}`, clear: () => setItpNumberFilter("All") });
    if (itpTitleFilter !== "All") chips.push({ key: "itpTitle", label: `Title: ${itpTitleFilter}`, clear: () => setItpTitleFilter("All") });
    if (typeFilter !== "All") chips.push({ key: "type", label: `Point: ${typeFilter}`, clear: () => setTypeFilter("All") });
    if (statusFilter !== "All") chips.push({ key: "status", label: `Status: ${statusFilter}`, clear: () => setStatusFilter("All") });
    return chips;
  }, [query, supplierFilter, itpNumberFilter, itpTitleFilter, typeFilter, statusFilter]);

  function clearAllFilters() {
    setQuery("");
    setSupplierFilter("All");
    setItpNumberFilter("All");
    setItpTitleFilter("All");
    setTypeFilter("All");
    setStatusFilter("All");
  }

  const metrics = useMemo(() => ({
    total: points.length,
    witness: points.filter((point) => point.intervention_type.split("/").includes("W")).length,
    hold: points.filter((point) => point.intervention_type.split("/").includes("H")).length,
    combined: points.filter((point) => point.intervention_type.includes("/")).length,
    outstanding: points.filter((point) => !["Completed", "Cancelled"].includes(point.status)).length,
  }), [points]);

  function compactPages(pages: number[]) {
    const sorted = [...new Set(pages)].sort((a, b) => a - b);
    const parts: string[] = [];
    for (let index = 0; index < sorted.length; index += 1) {
      let end = index;
      while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end += 1;
      parts.push(end > index ? `${sorted[index]}-${sorted[end]}` : String(sorted[index]));
      index = end;
    }
    return parts.join(", ");
  }

  function pickColumn(result: GridResult, columnId: string) {
    setChosenColumn(columnId);
    setCandidates(columnId ? candidatesForColumn(result, columnId).map((candidate) => ({ ...candidate, selected: true })) : []);
    setReviewCandidates(columnId ? reviewCandidatesForColumn(result, columnId).map((candidate) => ({ ...candidate, selected: true })) : []);
  }

  // Reads every inspection column of the ITP (PDF, Word or Excel), lets the person choose
  // Enshore's, then takes the W/H points from that column only.
  async function scanColumns(revision: Revision) {
    if (!selectedItp) return;
    setBusy(true);
    setCandidates([]);
    setReviewCandidates([]);
    setGrid(null);
    setChosenColumn("");
    setGridNotice("");
    setMessage(`Reading the columns in ${revision.file_name}...`);
    let stage = "reading the ITP columns";
    try {
      const form = (phase: string) => {
        const data = new FormData();
        data.append("filePath", revision.file_path);
        data.append("supplierName", selectedItp.supplier || "");
        data.append("phase", phase);
        return data;
      };
      const digital = await postScan(form("grid"));
      let result = (digital.grid as GridResult | null) || null;
      const pageCount = Number(digital.pageCount || 0);
      const scannedPages = ((digital.scannedPages as number[]) || []).map(Number);
      const unreadPages = ((digital.unreadPages as number[]) || []).map(Number);
      const visualPages = [...new Set([...scannedPages, ...unreadPages])].sort((a, b) => a - b);
      let notice = "";

      if (visualPages.length) {
        const approved = window.confirm(
          `Page${visualPages.length === 1 ? "" : "s"} ${compactPages(visualPages)} of this ITP ${visualPages.length === 1 ? "is" : "are"} scanned or use a layout that cannot be read from the text. To read ${visualPages.length === 1 ? "it" : "them"}, ${visualPages.length === 1 ? "that page" : "those pages"} will be securely sent to the configured OpenAI vision service.\n\nContinue? Choose Cancel to carry on without ${visualPages.length === 1 ? "it" : "them"}.`,
        );
        if (approved) {
          stage = "reading the scanned pages visually";
          const batches: number[][] = [];
          for (let index = 0; index < visualPages.length; index += 3) batches.push(visualPages.slice(index, index + 3));
          const chunks: unknown[] = [];
          const failures: string[] = [];
          let completed = 0;
          let next = 0;
          const worker = async () => {
            while (next < batches.length) {
              const pages = batches[next];
              next += 1;
              const data = form("visual-grid-chunk");
              data.append("pages", JSON.stringify(pages));
              try {
                let chunk: Record<string, unknown>;
                try {
                  chunk = await postScan(data);
                } catch {
                  chunk = await postScan(data);
                }
                chunks.push(chunk.chunk);
              } catch (error) {
                failures.push(`Pages ${compactPages(pages)}: ${error instanceof Error ? error.message : "could not be read"}`);
              }
              completed += 1;
              setMessage(`Reading scanned pages: ${completed} of ${batches.length} batch${batches.length === 1 ? "" : "es"} done...`);
            }
          };
          setMessage(`Reading ${visualPages.length} scanned page${visualPages.length === 1 ? "" : "s"} in ${batches.length} batch${batches.length === 1 ? "" : "es"}...`);
          await Promise.all(Array.from({ length: Math.min(3, batches.length) }, () => worker()));
          const merge = form("grid-merge");
          merge.delete("filePath");
          merge.append("grid", JSON.stringify(result));
          merge.append("chunks", JSON.stringify(chunks));
          merge.append("pageCount", String(pageCount));
          merge.append("scannedPages", JSON.stringify(scannedPages));
          stage = "combining the pages";
          result = ((await postScan(merge)).grid as GridResult) || result;
          if (failures.length) notice = `Some pages could not be read: ${failures.join(" | ")}`;
        } else {
          notice = `Pages ${compactPages(visualPages)} were not read. Add any points from them manually.`;
        }
      }

      if (!result || !result.columns.length || !result.rows.length) {
        setGridNotice(notice);
        setMessage("No inspection columns with W/H marks could be read from this ITP. Use Add manual point to enter the points.");
        return;
      }

      // The person's earlier choice for ITPs with the same columns, if any.
      stage = "checking for a remembered choice";
      let remembered = "";
      const stored = await supabase.storage.from(STORAGE_BUCKET).download(`${projectKey}/extraction-mappings/${addColumnChoicePrefix(result.fingerprint)}.json`);
      if (!stored.error) {
        try {
          remembered = String((JSON.parse(await stored.data.text()) as { label?: string }).label || "");
        } catch {
          remembered = "";
        }
      }
      const rememberedMatch = remembered ? result.columns.find((column) => sameColumnLabel(column.label, remembered)) : undefined;
      const preselect = rememberedMatch || result.columns.find((column) => column.suggested);
      setRememberedColumn(rememberedMatch ? rememberedMatch.id : "");
      setGrid(result);
      setGridNotice(notice);
      pickColumn(result, preselect?.id || "");
      setMessage(
        preselect
          ? `Found ${result.columns.length} inspection column${result.columns.length === 1 ? "" : "s"}. ${rememberedMatch ? "Using the column you chose before" : "Suggested"}: ${preselect.label}. Confirm it is Enshore's column.`
          : `Found ${result.columns.length} inspection column${result.columns.length === 1 ? "" : "s"}. Choose the column that is Enshore's.`,
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : "The ITP could not be scanned.";
      setMessage(`The scan stopped while ${stage}. ${reason}`);
    } finally {
      setBusy(false);
    }
  }

  async function scanSelectedItp() {
    if (!selectedItp) return;
    const revision = currentRevision(selectedItp);
    if (!revision) {
      setMessage("This ITP has no current source document.");
      return;
    }
    await scanColumns(revision);
  }

  async function saveCandidates() {
    if (!selectedItp) return;
    const revision = currentRevision(selectedItp);
    const selected = candidates.filter((candidate) => candidate.selected);
    if (!revision || !selected.length) {
      setMessage("Select at least one extracted point.");
      return;
    }
    const invalid = selected.find((candidate) => !validIntervention(candidate.interventionType));
    if (invalid) {
      setMessage(`"${invalid.interventionType}" is not a valid intervention code. The code must contain W or H.`);
      return;
    }
    setBusy(true);
    const { data: auth } = await supabase.auth.getUser();
    const payload = selected.map((candidate) => ({
      project_key: projectKey,
      itp_id: selectedItp.id,
      revision_id: revision.id,
      section_number: candidate.sectionNumber.trim(),
      activity_description: candidate.activityDescription.trim(),
      intervention_type: candidate.interventionType,
      party_heading: candidate.partyHeading,
      extraction_confidence: candidate.confidence,
      source_location: candidate.sourceLocation,
      status: "Planned",
      manually_confirmed: true,
      created_by: auth.user?.id,
      updated_at: new Date().toISOString(),
    }));
    const result = await supabase.from("project_noi_points").upsert(payload, { onConflict: "revision_id,section_number,intervention_type,activity_description", ignoreDuplicates: true });
    if (result.error) setMessage(result.error.message);
    else {
      const chosen = grid?.columns.find((column) => column.id === chosenColumn);
      if (grid && chosen && rememberColumn) {
        await supabase.storage.from(STORAGE_BUCKET).upload(
          `${projectKey}/extraction-mappings/${addColumnChoicePrefix(grid.fingerprint)}.json`,
          new Blob([JSON.stringify({ label: chosen.label })], { type: "application/json" }),
          { upsert: true, contentType: "application/json" },
        );
      }
      setMessage(`${selected.length} confirmed point${selected.length === 1 ? "" : "s"} added. Existing matches were not duplicated.`);
      setCandidates([]);
      setGrid(null);
      setChosenColumn("");
      await load();
    }
    setBusy(false);
  }

  // Adds the ticked review / approval points to the Review Points tracker (as Pending). The server does the
  // writing so duplicates are skipped and every new point gets its history entry.
  async function saveReviewCandidates() {
    if (!selectedItp) return;
    const revision = currentRevision(selectedItp);
    const selected = reviewCandidates.filter((candidate) => candidate.selected);
    if (!revision || !selected.length) {
      setMessage("Select at least one review point.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/projects/review-points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import",
          projectKey,
          itpId: selectedItp.id,
          revisionId: revision.id,
          points: selected.map(({ sectionNumber, activityDescription, code, sourceLocation }) => ({ sectionNumber, activityDescription, code, sourceLocation })),
        }),
      });
      const result = await response.json().catch(() => ({})) as { added?: number; skipped?: number; error?: string };
      if (!response.ok) throw new Error(result.error || "The review points could not be added.");
      setMessage(`${result.added || 0} review point${result.added === 1 ? "" : "s"} added to Review Points as Pending${result.skipped ? `; ${result.skipped} already there` : ""}.`);
      setReviewCandidates([]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The review points could not be added.");
    } finally {
      setBusy(false);
    }
  }

  async function saveManualPoint(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedItp) return;
    const revision = currentRevision(selectedItp);
    const sectionNumber = manualPoint.sectionNumber.trim();
    const activityDescription = manualPoint.activityDescription.trim();
    const interventionType = manualPoint.interventionType.toUpperCase().replace(/\s+/g, "");
    if (!revision) {
      setMessage("The selected ITP has no current revision.");
      return;
    }
    if (!sectionNumber || !activityDescription) {
      setMessage("Enter the section/item number and activity description.");
      return;
    }
    if (!validIntervention(interventionType)) {
      setMessage("Manual intervention codes must contain W or H, for example W, H, R/W, M/W, or W/H.");
      return;
    }
    setBusy(true);
    const { data: auth } = await supabase.auth.getUser();
    const sourceReference = manualPoint.sourceReference.trim();
    const payload = {
      project_key: projectKey,
      itp_id: selectedItp.id,
      revision_id: revision.id,
      section_number: sectionNumber,
      activity_description: activityDescription,
      intervention_type: interventionType,
      party_heading: manualPoint.partyHeading.trim() || "Enshore / Contractor",
      extraction_confidence: "Manual",
      source_location: sourceReference ? `Manual entry · ${sourceReference}` : "Manual entry",
      status: manualPoint.status,
      planned_date: manualPoint.plannedDate || null,
      noi_number: manualPoint.noiNumber.trim() || null,
      notes: manualPoint.notes.trim() || null,
      manually_confirmed: true,
      created_by: auth.user?.id,
      updated_at: new Date().toISOString(),
    };
    const result = await supabase.from("project_noi_points").upsert(payload, {
      onConflict: "revision_id,section_number,intervention_type,activity_description",
      ignoreDuplicates: true,
    });
    if (result.error) setMessage(result.error.message);
    else {
      setMessage(`Manual ${interventionType} point ${sectionNumber} added to ${selectedItp.document_number}.`);
      setManualPoint(emptyManualPoint);
      setShowManualEntry(false);
      await load();
    }
    setBusy(false);
  }

  async function updatePoint(point: NoiPoint, changes: Partial<NoiPoint>) {
    setSavingId(point.id);
    setPoints((current) => current.map((item) => item.id === point.id ? { ...item, ...changes } : item));
    const { error } = await supabase.from("project_noi_points").update({ ...changes, updated_at: new Date().toISOString() }).eq("id", point.id);
    if (error) {
      setMessage(error.message);
      await load();
    }
    setSavingId(null);
  }

  async function deletePoint(point: NoiPoint) {
    if (!window.confirm(`Delete section ${point.section_number} — ${point.activity_description}?`)) return;
    const { error } = await supabase.from("project_noi_points").delete().eq("id", point.id);
    if (error) setMessage(error.message);
    else setPoints((current) => current.filter((item) => item.id !== point.id));
  }

  function exportPdf() {
    if (!pointRows.length) {
      setMessage("There are no NOI requirements in the current filtered view to export.");
      return;
    }
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const generatedAt = new Date();
    doc.setFillColor(31, 48, 67);
    doc.rect(0, 0, 297, 24, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text(`${config.label.toUpperCase()} PROJECT · NOI REQUIREMENTS`, 10, 10);
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(`Generated ${generatedAt.toLocaleDateString("en-GB")} · ${pointRows.length} requirement${pointRows.length === 1 ? "" : "s"}`, 10, 17);
    doc.setTextColor(40, 55, 70);
    doc.setFontSize(8);
    const activeFilters = [
      itpNumberFilter !== "All" ? `ITP: ${itpNumberFilter}` : "",
      itpTitleFilter !== "All" ? `Title: ${itpTitleFilter}` : "",
      supplierFilter !== "All" ? `Supplier: ${supplierFilter}` : "",
      typeFilter !== "All" ? `Point: ${typeFilter}` : "",
      statusFilter !== "All" ? `Status: ${statusFilter}` : "",
    ].filter(Boolean).join(" · ") || "All project NOI requirements";
    doc.text(activeFilters, 10, 29);
    autoTable(doc, {
      startY: 34,
      head: [["ITP number / revision", "Title", "Supplier / scope", "Section", "Activity", "Code", "Party / source", "Planned", "NOI number", "Status", "Notes"]],
      body: pointRows.map(({ point, itp }) => {
        const revision = itp?.project_itp_revisions?.find((item) => item.id === point.revision_id);
        return [
          `${itp?.document_number || "Unknown"}\nRev ${revision?.revision || "—"}`,
          itp?.title || "—",
          `${itp?.supplier || "—"}\n${itp?.scope || "No scope"}`,
          point.section_number,
          point.activity_description,
          point.intervention_type,
          `${point.party_heading}\n${point.source_location || "Manual"}`,
          point.planned_date ? new Date(`${point.planned_date}T00:00:00`).toLocaleDateString("en-GB") : "TBC",
          point.noi_number || "TBC",
          point.status,
          point.notes || "",
        ];
      }),
      theme: "grid",
      styles: { font: "helvetica", fontSize: 6.5, cellPadding: 1.8, valign: "top", lineColor: [205, 216, 226], lineWidth: 0.15 },
      headStyles: { fillColor: [0, 86, 112], textColor: 255, fontStyle: "bold", fontSize: 6.5 },
      columnStyles: {
        0: { cellWidth: 27 }, 1: { cellWidth: 31 }, 2: { cellWidth: 25 }, 3: { cellWidth: 14 },
        4: { cellWidth: 52 }, 5: { cellWidth: 12 }, 6: { cellWidth: 35 }, 7: { cellWidth: 18 },
        8: { cellWidth: 20 }, 9: { cellWidth: 20 }, 10: { cellWidth: 27 },
      },
      margin: { left: 8, right: 8, bottom: 12 },
    });
    const pageCount = doc.getNumberOfPages();
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      doc.setPage(pageNumber);
      doc.setFontSize(7);
      doc.setTextColor(83, 86, 90);
      doc.text(`${config.label} · Project NOI Requirements · Page ${pageNumber} of ${pageCount}`, 10, 204);
    }
    doc.save(`${projectKey}-noi-requirements-${generatedAt.toISOString().slice(0, 10)}.pdf`);
  }

  function exportExcel() {
    if (!pointRows.length) {
      setMessage("There are no NOI requirements in the current filtered view to export.");
      return;
    }

    const HEADERS = [
      "ITP Number", "Revision", "ITP Title", "Supplier", "Scope",
      "Section", "Activity Description", "W/H Code", "Party / Source",
      "Planned Date", "NOI Number", "Status", "Notes",
    ];
    const COL_WIDTHS = [14, 8, 28, 20, 10, 10, 50, 9, 22, 14, 11, 14, 30];

    const headerStyle = {
      fill: { patternType: "solid", fgColor: { rgb: "005670" } },
      font: { bold: true, color: { rgb: "FFFFFF" }, sz: 9, name: "Arial" },
      alignment: { vertical: "center", wrapText: false },
    };
    const cellStyle = (alt: boolean) => ({
      fill: alt ? { patternType: "solid", fgColor: { rgb: "ECECE7" } } : { patternType: "none" },
      font: { color: { rgb: "53565A" }, sz: 9, name: "Arial" },
      alignment: { vertical: "top" },
    });

    const dataRows = pointRows.map(({ point, itp }) => {
      const revision = itp?.project_itp_revisions?.find((item) => item.id === point.revision_id);
      return [
        itp?.document_number || "",
        revision?.revision || "",
        itp?.title || "",
        itp?.supplier || "",
        itp?.scope || "",
        point.section_number,
        point.activity_description,
        point.intervention_type,
        point.party_heading,
        point.planned_date ? new Date(`${point.planned_date}T00:00:00`).toLocaleDateString("en-GB") : "",
        point.noi_number || "",
        point.status,
        point.notes || "",
      ];
    });

    const ws = XLSXStyle.utils.aoa_to_sheet([HEADERS, ...dataRows]);

    HEADERS.forEach((_, c) => {
      const ref = XLSXStyle.utils.encode_cell({ r: 0, c });
      ws[ref].s = headerStyle;
    });
    dataRows.forEach((_, r) => {
      HEADERS.forEach((_, c) => {
        const ref = XLSXStyle.utils.encode_cell({ r: r + 1, c });
        if (ws[ref]) ws[ref].s = cellStyle(r % 2 === 1);
      });
    });

    ws["!cols"] = COL_WIDTHS.map((wch) => ({ wch }));
    ws["!autofilter"] = { ref: XLSXStyle.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: dataRows.length, c: HEADERS.length - 1 } }) };
    ws["!freeze"] = { xSplit: 0, ySplit: 1 };

    const wb = XLSXStyle.utils.book_new();
    XLSXStyle.utils.book_append_sheet(wb, ws, "NOI Requirements");
    XLSXStyle.writeFile(wb, `${projectKey}-noi-requirements-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  return (
    <main style={page}>
      <style>{`
        .noi-register-table tbody tr:hover { background: rgba(0, 86, 112, 0.06); }
      `}</style>
      <QualityPageHero label={`${config.label} · Inspection intelligence`} title="NOI Tracker" description="Controlled witness and hold-point register extracted from current Supplier ITP revisions." />
      <ImsTopMetaRow backHref={`/projects/${projectKey}`} backLabel={`Back to ${config.label}`} status={<><strong>Status:</strong> {message || "Client, Enshore and Contractor W/H requirements loaded."}</>} />
      <ProjectWorkspaceNav projectKey={projectKey} active="noi" />

      <section className="quality-kpi-grid" style={metricsGrid}>
        <QualityKpiCard title="Total Points" value={metrics.total} accent="#005670" />
        <QualityKpiCard title="Contains W" value={metrics.witness} accent="#63B1BC" />
        <QualityKpiCard title="Contains H" value={metrics.hold} accent="#F93822" />
        <QualityKpiCard title="Composite Codes" value={metrics.combined} accent="#53565A" />
        <QualityKpiCard title="Outstanding" value={metrics.outstanding} accent="#FFAD00" />
      </section>

      <section style={surface}>
        <div style={panelHeadClickable} onClick={() => setScannerOpen((current) => !current)}>
          <div><div style={kicker}>ITP scanner</div><h2 style={title}>Extract or add W/H points</h2></div>
          <span style={{ ...chevron, transform: scannerExpanded ? "rotate(0deg)" : "rotate(-90deg)" }}>▾</span>
        </div>
        {message && <div style={notice}>{message}</div>}
        {scannerExpanded && <>
        <div style={scanner}>
          <label style={field}><span>Current ITP</span><select style={input} value={selectedItpId} onChange={(event) => { setSelectedItpId(event.target.value); setCandidates([]); setReviewCandidates([]); setGrid(null); setChosenColumn(""); setGridNotice(""); }}>{itps.map((itp) => {
            const revision = currentRevision(itp);
            return <option key={itp.id} value={itp.id}>{itp.document_number} · Rev {revision?.revision || "—"} · {itp.supplier || "No supplier"}</option>;
          })}</select></label>
          <button style={primaryButton} disabled={busy || !selectedItp} onClick={() => void scanSelectedItp()}>{busy ? "Scanning..." : "Scan current revision"}</button>
          <button style={secondaryButton} disabled={busy || !selectedItp} onClick={() => setShowManualEntry((current) => !current)}>{showManualEntry ? "Close manual entry" : "Add manual point"}</button>
        </div>
        {showManualEntry && <form style={manualPanel} onSubmit={(event) => void saveManualPoint(event)}>
          <div style={candidateHeader}><strong>Add manual NOI point</strong><span>Saved against the selected current ITP revision and labelled as a manual entry.</span></div>
          <div style={manualGrid}>
            <label style={field}><span>Section / item *</span><input style={input} value={manualPoint.sectionNumber} onChange={(event) => setManualPoint((current) => ({ ...current, sectionNumber: event.target.value }))} placeholder="e.g. 4.5" /></label>
            <label style={{ ...field, gridColumn: "span 2" }}><span>Activity description *</span><input style={input} value={manualPoint.activityDescription} onChange={(event) => setManualPoint((current) => ({ ...current, activityDescription: event.target.value }))} placeholder="Inspection or test activity" /></label>
            <label style={field}><span>W/H code *</span><input list="noi-intervention-codes" style={input} value={manualPoint.interventionType} onChange={(event) => setManualPoint((current) => ({ ...current, interventionType: event.target.value.toUpperCase() }))} /></label>
            <label style={field}><span>Relevant party</span><input style={input} value={manualPoint.partyHeading} onChange={(event) => setManualPoint((current) => ({ ...current, partyHeading: event.target.value }))} /></label>
            <label style={field}><span>Source page / reference</span><input style={input} value={manualPoint.sourceReference} onChange={(event) => setManualPoint((current) => ({ ...current, sourceReference: event.target.value }))} placeholder="e.g. Page 6" /></label>
            <label style={field}><span>Planned date</span><input style={input} type="date" value={manualPoint.plannedDate} onChange={(event) => setManualPoint((current) => ({ ...current, plannedDate: event.target.value }))} /></label>
            <label style={field}><span>NOI number</span><input style={input} value={manualPoint.noiNumber} onChange={(event) => setManualPoint((current) => ({ ...current, noiNumber: event.target.value }))} placeholder="TBC" /></label>
            <label style={field}><span>Status</span><select style={input} value={manualPoint.status} onChange={(event) => setManualPoint((current) => ({ ...current, status: event.target.value }))}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
            <label style={{ ...field, gridColumn: "span 2" }}><span>Notes</span><input style={input} value={manualPoint.notes} onChange={(event) => setManualPoint((current) => ({ ...current, notes: event.target.value }))} placeholder="Reason for manual entry or supporting note" /></label>
          </div>
          <div style={candidateActions}><button type="button" style={secondaryButton} onClick={() => { setManualPoint(emptyManualPoint); setShowManualEntry(false); }}>Cancel</button><button type="submit" style={primaryButton} disabled={busy}>{busy ? "Saving..." : "Add point to register"}</button></div>
        </form>}
        {grid && <div style={columnPickerPanel}>
          <div style={candidateHeader}><strong>Choose Enshore&apos;s column</strong><span>These are the inspection columns found in the ITP. Only the column you choose is used; marks in the others are ignored.</span></div>
          <div style={columnCardGrid} role="radiogroup" aria-label="Inspection columns">
            {grid.columns.map((column) => {
              const selectedCard = column.id === chosenColumn;
              const sample = candidatesForColumn(grid, column.id).slice(0, 3).map((candidate) => `${candidate.sectionNumber} ${candidate.interventionType}`).join(", ");
              return <button type="button" key={column.id} role="radio" aria-checked={selectedCard} style={selectedCard ? { ...columnCard, ...columnCardSelected } : columnCard} onClick={() => pickColumn(grid, column.id)}>
                <span style={columnCardTop}>
                  <strong style={columnCardName}>{column.label}</strong>
                  {column.id === rememberedColumn ? <span style={pillBrand}>Your choice</span> : column.suggested ? <span style={pillBrand}>Suggested</span> : column.supplierLike ? <span style={pillRed}>Supplier</span> : null}
                </span>
                <span style={columnCardCount}><b>{column.marks}</b> W/H mark{column.marks === 1 ? "" : "s"}</span>
                <small style={columnCardDetail}>{column.marks ? `H ${column.counts.H} · W ${column.counts.W} · W/H ${column.counts.WH}${column.counts.other ? ` · other ${column.counts.other}` : ""}` : "Empty or no W/H codes"}</small>
                <small style={columnCardDetail}>{column.pages.length ? `${grid.unit || "Page"}${column.pages.length === 1 ? "" : "s"} ${compactPages(column.pages)}` : ""}{sample ? ` · ${sample}` : ""}</small>
              </button>;
            })}
          </div>
          <label style={rememberRow}><input type="checkbox" checked={rememberColumn} onChange={(event) => setRememberColumn(event.target.checked)} /> Remember this choice for ITPs with these columns</label>
          {gridNotice && <div style={notice}>{gridNotice}</div>}
          {!chosenColumn && <div style={notice}>Select a column above to see its W/H points.</div>}
        </div>}
        {candidates.length > 0 && <div style={candidatePanel}>
          <div style={candidateHeader}><strong>Review extracted points</strong><span>Untick anything that is not applicable and edit the description if needed.</span></div>
          {candidates.map((candidate, index) => <div key={`${candidate.sectionNumber}-${index}`} style={candidateRow}>
            <input type="checkbox" checked={candidate.selected} onChange={(event) => setCandidates((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, selected: event.target.checked } : item))} />
            <input style={compactInput} value={candidate.sectionNumber} onChange={(event) => setCandidates((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, sectionNumber: event.target.value } : item))} />
            <input style={{ ...wideInput, fontSize: 12, color: "#000000" }} value={candidate.activityDescription} onChange={(event) => setCandidates((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, activityDescription: event.target.value } : item))} />
            <input list="noi-intervention-codes" style={{ ...compactInput, ...typeTone(candidate.interventionType) }} value={candidate.interventionType} onChange={(event) => setCandidates((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, interventionType: event.target.value.toUpperCase() } : item))} />
            <span style={source}><strong>{candidate.partyHeading}</strong><small>{candidate.sourceLocation} · {candidate.confidence}</small></span>
          </div>)}
          <div style={candidateActions}><button style={secondaryButton} onClick={() => setCandidates([])}>Discard</button><button style={primaryButton} disabled={busy} onClick={() => void saveCandidates()}>Add selected points to register</button></div>
        </div>}
        {reviewCandidates.length > 0 && <div style={candidatePanel}>
          <div style={candidateHeader}><strong>Review points ({reviewCandidates.length})</strong><span>Review (R) and approval (A) points in the same column. These go to Review Points, not the NOI register.</span></div>
          {reviewCandidates.map((candidate, index) => <div key={`review-${candidate.sectionNumber}-${index}`} style={candidateRow}>
            <input type="checkbox" aria-label={`Include review point ${candidate.sectionNumber}`} checked={candidate.selected} onChange={(event) => setReviewCandidates((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, selected: event.target.checked } : item))} />
            <input style={compactInput} value={candidate.sectionNumber} onChange={(event) => setReviewCandidates((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, sectionNumber: event.target.value } : item))} />
            <input style={{ ...wideInput, fontSize: 12, color: "#000000" }} value={candidate.activityDescription} onChange={(event) => setReviewCandidates((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, activityDescription: event.target.value } : item))} />
            <span style={{ ...compactInput, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "#ECECE7", color: "#005670", fontWeight: 900 }}>{candidate.code}</span>
            <span style={source}><small>{candidate.sourceLocation}</small></span>
          </div>)}
          <div style={candidateActions}><button style={secondaryButton} onClick={() => setReviewCandidates([])}>Discard</button><button style={primaryButton} disabled={busy} onClick={() => void saveReviewCandidates()}>Add selected review points</button></div>
        </div>}
        </>}
      </section>

      <section style={surface}>
        <div style={sectionHeader}><div><div style={kicker}>Controlled register</div><h2 style={title}>Project NOI requirements</h2></div><div style={exportButtons}><button style={secondaryButton} onClick={exportExcel}>Download Excel</button><button style={primaryButton} onClick={exportPdf}>Download PDF</button></div></div>
        <datalist id="noi-intervention-codes"><option value="W" /><option value="H" /><option value="W/H" /><option value="R/W" /><option value="M/W" /><option value="H/R" /></datalist>
        <div style={filterGrid}>
          <input style={input} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search section, activity, NOI or notes..." />
          <select aria-label="Filter by ITP number" style={input} value={itpNumberFilter} onChange={(event) => setItpNumberFilter(event.target.value)}><option value="All">All ITP numbers</option>{itpNumberOptions.map((value) => <option key={value}>{value}</option>)}</select>
          <select aria-label="Filter by ITP title" style={input} value={itpTitleFilter} onChange={(event) => setItpTitleFilter(event.target.value)}><option value="All">All ITP titles</option>{itpTitleOptions.map((value) => <option key={value}>{value}</option>)}</select>
          <select aria-label="Filter by supplier" style={input} value={supplierFilter} onChange={(event) => setSupplierFilter(event.target.value)}><option value="All">All suppliers</option>{supplierOptions.map((value) => <option key={value}>{value}</option>)}</select>
          <select aria-label="Filter by point type" style={input} value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="All">All point types</option>{typeOptions.map((type) => <option key={type}>{type}</option>)}</select>
          <select aria-label="Filter by status" style={input} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="All">All statuses</option>{statusOptions.map((status) => <option key={status}>{status}</option>)}</select>
        </div>
        {activeFilterChips.length > 0 && <div style={activeFiltersRow}>
          {activeFilterChips.map((chip) => (
            <span key={chip.key} style={filterTag}>
              {chip.label}
              <button type="button" style={filterTagRemove} onClick={chip.clear} title="Remove filter">✕</button>
            </span>
          ))}
          <button type="button" style={clearAllLink} onClick={clearAllFilters}>Clear all</button>
        </div>}
        <div style={tableWrap}><table style={table} className="noi-register-table">
          <colgroup>
            <col style={{ width: "8%" }} /><col style={{ width: "25%" }} /><col style={{ width: "9%" }} />
            <col style={{ width: "12%" }} /><col style={{ width: "11%" }} /><col style={{ width: "13%" }} /><col style={{ width: "14%" }} /><col style={{ width: "8%" }} />
          </colgroup>
          <thead><tr>{["Section", "Activity", "Point", "Planned date", "NOI number", "Status", "Notes", ""].map((heading) => <th key={heading} style={th}>{heading}</th>)}</tr></thead>
          {groupedRows.map(({ itp, rows }) => {
            const revision = itp ? currentRevision(itp) : undefined;
            const issuedCount = rows.filter((row) => Boolean(row.point.noi_number)).length;
            const progressPct = rows.length ? Math.round((issuedCount / rows.length) * 100) : 0;
            return (
              <tbody key={itp?.id || "unassigned"}>
                <tr>
                  <td colSpan={8} style={groupHeadCell}>
                    <div style={groupHeadRow}>
                      <span style={groupItpDoc}>{itp?.document_number || "Unknown ITP"}</span>
                      <span style={groupItpTitle}>{itp?.title || "No title on record"}</span>
                      <span style={{ ...pill, ...pillSupplier }}>{itp?.supplier || "No supplier"}</span>
                      {revision && <span style={{ ...pill, ...pillRev }}>Rev {revision.revision}</span>}
                      <span style={progressWrap}>
                        <span style={progressTrack}><span style={{ ...progressFill, width: `${progressPct}%` }} /></span>
                        {issuedCount} of {rows.length} issued
                      </span>
                    </div>
                  </td>
                </tr>
                {rows.map(({ point }) => (
                  <tr key={point.id}>
                    <td style={td}><strong>{point.section_number}</strong><small style={small}>{point.source_location || point.party_heading}</small></td>
                    <td style={td}><textarea rows={2} style={activityTextareaStyle} value={point.activity_description} onChange={(event) => setPoints((current) => current.map((item) => item.id === point.id ? { ...item, activity_description: event.target.value } : item))} onBlur={(event) => void updatePoint(point, { activity_description: event.target.value })} /></td>
                    <td style={td}><input list="noi-intervention-codes" style={{ ...compactInput, ...typeTone(point.intervention_type) }} value={point.intervention_type} onChange={(event) => setPoints((current) => current.map((item) => item.id === point.id ? { ...item, intervention_type: event.target.value.toUpperCase() } : item))} onBlur={(event) => {
                      const value = event.target.value.toUpperCase().replace(/\s+/g, "");
                      if (validIntervention(value)) void updatePoint(point, { intervention_type: value });
                      else { setMessage("Intervention codes must contain W or H, for example W, H, R/W, M/W, or W/H."); void load(); }
                    }} /></td>
                    <td style={td}><input style={dateInput} type="date" value={point.planned_date || ""} onChange={(event) => void updatePoint(point, { planned_date: event.target.value || null })} /></td>
                    <td style={td}><input style={compactInput} value={point.noi_number || ""} placeholder="TBC" onChange={(event) => setPoints((current) => current.map((item) => item.id === point.id ? { ...item, noi_number: event.target.value } : item))} onBlur={(event) => void updatePoint(point, { noi_number: event.target.value || null })} /></td>
                    <td style={td}><select style={{ ...statusPill, ...statusTone(point.status) }} value={point.status} onChange={(event) => void updatePoint(point, { status: event.target.value })}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></td>
                    <td style={td}><input style={wideInput} value={point.notes || ""} placeholder="Notes" onChange={(event) => setPoints((current) => current.map((item) => item.id === point.id ? { ...item, notes: event.target.value } : item))} onBlur={(event) => void updatePoint(point, { notes: event.target.value || null })} /></td>
                    <td style={td}>
                      <div style={rowActions}>
                        {point.noi_number ? <Link style={iconButton} href={`/projects/${projectKey}/noi/create?noi=${encodeURIComponent(point.noi_number)}`} title="Open in NOI Creator">↗</Link> : null}
                        <button style={iconButtonDanger} disabled={savingId === point.id} onClick={() => void deletePoint(point)} title="Delete">{savingId === point.id ? "…" : "✕"}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            );
          })}
          {pointRows.length === 0 && <tbody><tr><td colSpan={8} style={empty}>No NOI points match the current filters.</td></tr></tbody>}
        </table></div>
      </section>
    </main>
  );
}

const page: CSSProperties = { display: "grid", gap: 16 };
const metricsGrid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(5,minmax(0,1fr))", gap: 16, marginBottom: 4 };
const surface: CSSProperties = { background: "#fff", border: "1px solid #D0D0CE", borderRadius: 18, overflow: "hidden" };
const sectionHeader: CSSProperties = { padding: "16px 18px 10px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 };
const exportButtons: CSSProperties = { display: "flex", gap: 8 };
const kicker: CSSProperties = { color: "#005670", fontWeight: 900, fontSize: 10, letterSpacing: ".1em", textTransform: "uppercase" };
const title: CSSProperties = { margin: "3px 0 0", color: "#53565A", fontSize: 20 };
const scanner: CSSProperties = { padding: "4px 18px 14px", display: "grid", gridTemplateColumns: "1fr auto auto", alignItems: "end", gap: 10 };
const field: CSSProperties = { display: "grid", gap: 5, color: "#53565A", fontWeight: 800, fontSize: 11 };
const input: CSSProperties = { width: "100%", boxSizing: "border-box", border: "1px solid #D0D0CE", borderRadius: 9, background: "#fff", padding: "9px 10px", color: "#53565A", font: "inherit" };
const primaryButton: CSSProperties = { border: 0, borderRadius: 9, background: "#005670", color: "#fff", padding: "10px 14px", fontWeight: 900, cursor: "pointer" };
const secondaryButton: CSSProperties = { ...primaryButton, background: "#D0D0CE", color: "#53565A" };
const notice: CSSProperties = { margin: "0 18px 14px", padding: "10px 12px", borderRadius: 9, background: "#ECECE7", color: "#000000", fontSize: 12 };
const columnPickerPanel: CSSProperties = { margin: "0 18px 14px", border: "1px solid #D0D0CE", borderRadius: 10, background: "#fff", padding: 12, display: "grid", gap: 10 };
const columnCardGrid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 10 };
const columnCard: CSSProperties = { border: "1px solid #D0D0CE", borderRadius: 12, background: "#fff", padding: 11, display: "grid", gap: 4, textAlign: "left", cursor: "pointer", font: "inherit", color: "#000000", minWidth: 0 };
const columnCardSelected: CSSProperties = { borderColor: "#005670", background: "#EEF7F8", boxShadow: "0 0 0 2px rgba(0, 86, 112, 0.16)" };
const columnCardTop: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "start", gap: 8 };
const columnCardName: CSSProperties = { fontSize: 13, overflowWrap: "anywhere" };
const columnCardCount: CSSProperties = { fontSize: 13 };
const columnCardDetail: CSSProperties = { color: "#53565A", fontSize: 11, overflowWrap: "anywhere" };
const pillBrand: CSSProperties = { background: "#005670", color: "#FFFFFF", borderRadius: 999, padding: "2px 8px", fontSize: 10, fontWeight: 900, whiteSpace: "nowrap" };
const pillRed: CSSProperties = { background: "#ECECE7", color: "#F93822", borderRadius: 999, padding: "2px 8px", fontSize: 10, fontWeight: 900, whiteSpace: "nowrap" };
const rememberRow: CSSProperties = { display: "flex", alignItems: "center", gap: 8, color: "#53565A", fontSize: 12, fontWeight: 800 };
const candidatePanel: CSSProperties = { borderTop: "1px solid #D0D0CE", background: "#ECECE7", padding: 16, display: "grid", gap: 7 };
const manualPanel: CSSProperties = { ...candidatePanel, background: "#ECECE7" };
const manualGrid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(4,minmax(130px,1fr))", gap: 9 };
const candidateHeader: CSSProperties = { display: "flex", justifyContent: "space-between", color: "#53565A", fontSize: 11, marginBottom: 3 };
const candidateRow: CSSProperties = { display: "grid", gridTemplateColumns: "22px 75px 1fr 60px 190px", gap: 7, alignItems: "center", background: "#fff", border: "1px solid #D0D0CE", borderRadius: 8, padding: 7 };
const compactInput: CSSProperties = { ...input, padding: "6px 7px", borderRadius: 6, fontSize: 13 };
const wideInput: CSSProperties = { ...compactInput, width: "100%" };
// A little less horizontal padding and a slightly smaller font than the
// other compact inputs, so the browser's native calendar-picker icon has
// room to sit inside the border instead of overlapping/clipping against it.
const dateInput: CSSProperties = { ...compactInput, padding: "6px 4px" };
const activityTextareaStyle: CSSProperties = { ...wideInput, fontSize: 13, color: "#000000", lineHeight: 1.4, padding: "7px 9px", resize: "vertical", minHeight: 44, fontFamily: "inherit" };
const source: CSSProperties = { display: "grid", gap: 2, color: "#53565A", fontSize: 10 };
const candidateActions: CSSProperties = { display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 5 };
const filterGrid: CSSProperties = { display: "grid", gridTemplateColumns: "minmax(220px,1.4fr) repeat(5,minmax(120px,1fr))", gap: 8, padding: "3px 18px 14px" };
const tableWrap: CSSProperties = { width: "100%", overflowX: "auto", borderTop: "1px solid #D0D0CE" };
const table: CSSProperties = { width: "100%", minWidth: 1200, borderCollapse: "collapse", tableLayout: "fixed", fontSize: 11 };
const th: CSSProperties = { textAlign: "left", background: "#005670", color: "#fff", padding: "9px 7px", fontSize: 9, textTransform: "uppercase" };
const td: CSSProperties = { borderBottom: "1px solid #D0D0CE", padding: "7px", verticalAlign: "top", color: "#53565A" };
const small: CSSProperties = { display: "block", color: "#53565A", marginTop: 3, lineHeight: 1.25 };
const rowActions: CSSProperties = { display: "flex", gap: 6, alignItems: "center", justifyContent: "center" };
const empty: CSSProperties = { padding: 30, textAlign: "center", color: "#53565A" };

const panelHeadClickable: CSSProperties = { ...sectionHeader, cursor: "pointer", userSelect: "none" };
const chevron: CSSProperties = { color: "#53565A", fontSize: 14, transition: "transform .15s ease" };

const activeFiltersRow: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", padding: "0 18px 14px" };
const filterTag: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 7, background: "rgba(0, 86, 112, 0.08)", color: "#005670", border: "1px solid rgba(0, 86, 112, 0.25)", borderRadius: 999, padding: "6px 6px 6px 12px", fontSize: 12, fontWeight: 700 };
const filterTagRemove: CSSProperties = { border: "none", background: "rgba(0, 86, 112, 0.16)", color: "#005670", width: 16, height: 16, borderRadius: "50%", cursor: "pointer", fontSize: 9, lineHeight: 1, fontWeight: 900, display: "grid", placeItems: "center", padding: 0 };
const clearAllLink: CSSProperties = { border: "none", background: "transparent", color: "#53565A", fontSize: 12, fontWeight: 700, textDecoration: "underline", cursor: "pointer", padding: "6px 2px" };

const groupHeadCell: CSSProperties = { background: "#ECECE7", borderTop: "1px solid #D0D0CE", borderBottom: "1px solid #D0D0CE", padding: "10px 12px" };
const groupHeadRow: CSSProperties = { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" };
const groupItpDoc: CSSProperties = { fontWeight: 900, color: "#005670", fontSize: 13 };
const groupItpTitle: CSSProperties = { color: "#53565A", fontSize: 12 };
const pill: CSSProperties = { display: "inline-flex", alignItems: "center", borderRadius: 999, padding: "3px 10px", fontSize: 10, fontWeight: 800 };
const pillSupplier: CSSProperties = { background: "#FFFFFF", color: "#53565A", border: "1px solid #D0D0CE" };
const pillRev: CSSProperties = { background: "#FFFFFF", color: "#005670", border: "1px solid #D0D0CE" };
// No marginLeft: "auto" here — this row spans the full (often wider-than-
// viewport, horizontally scrollable) table, so pushing it to the far right
// edge put it out of view on anything narrower than ~1200px. It sits inline
// with the pills instead.
const progressWrap: CSSProperties = { display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "#53565A", fontWeight: 700, whiteSpace: "nowrap" };
const progressTrack: CSSProperties = { width: 74, height: 6, borderRadius: 999, background: "#ECECE7", border: "1px solid #D0D0CE", overflow: "hidden" };
const progressFill: CSSProperties = { display: "block", height: "100%", background: "#005670", borderRadius: 999 };

// Pinned to its own explicit size (rather than just inheriting compactInput)
// so it stays put if compactInput's size changes again later — this is the
// reference size the other register fields were asked to match.
const statusPill: CSSProperties = { ...compactInput, fontSize: 11, border: "none", borderRadius: 999, fontWeight: 800, textAlign: "center" };

const iconButton: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  boxSizing: "border-box",
  width: 28,
  height: 28,
  padding: 0,
  margin: 0,
  flexShrink: 0,
  borderRadius: "50%",
  border: "1px solid #D0D0CE",
  background: "#fff",
  color: "#53565A",
  textDecoration: "none",
  fontSize: 13,
  lineHeight: 1,
  cursor: "pointer",
};
const iconButtonDanger: CSSProperties = { ...iconButton, color: "#F93822", borderColor: "#F93822" };
