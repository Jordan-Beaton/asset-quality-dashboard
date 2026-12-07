// Excel extract of every inspection point the IMS holds for a project's current ITPs: witness (W), hold (H) from the NOI register
// and review (R), approval (A) from the review points register. It reads the stored points; it never rescans an ITP.

import XLSXStyle from "xlsx-js-style";
import { supabase } from "./supabase";

export type PointsExportItp = {
  id: string;
  document_number: string;
  title: string;
  supplier: string | null;
  scope: string | null;
  project_itp_revisions?: Array<{ id: string; revision: string; is_current: boolean; uploaded_at: string }> | null;
};

const LETTER_NAMES: Record<string, string> = { W: "Witness", H: "Hold", R: "Review", A: "Approval", M: "Monitor" };
const LETTER_ORDER = ["H", "W", "A", "R", "M"];

// "W" -> "Witness", "W/H" -> "Witness / Hold".
const typeLabel = (code: string) => code.split("/").map((letter) => LETTER_NAMES[letter] || letter).join(" / ");
const typeRank = (code: string) => Math.min(...code.split("/").map((letter) => { const index = LETTER_ORDER.indexOf(letter); return index < 0 ? 99 : index; }));
const dayOnly = (value: string | null | undefined) => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB") : "");

function currentRevision(itp: PointsExportItp) {
  const revisions = itp.project_itp_revisions || [];
  return revisions.find((revision) => revision.is_current) || [...revisions].sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0];
}

export type Row = { itp: PointsExportItp; revision: string; code: string; section: string; activity: string; status: string; date: string; noi: string; reviewer: string; decidedBy: string; decidedOn: string; notes: string };

// Turns the stored points into the rows of the extract: current revision of each ITP only, sorted by ITP, section and type.
export function buildPointRows(itps: PointsExportItp[], noiPoints: any[], reviewPoints: any[]): Row[] {
  const current = new Map<string, { itp: PointsExportItp; revisionId: string; revision: string }>();
  for (const itp of itps) {
    const revision = currentRevision(itp);
    if (revision) current.set(itp.id, { itp, revisionId: revision.id, revision: revision.revision });
  }

  const rows: Row[] = [];
  for (const point of noiPoints) {
    const match = current.get(point.itp_id);
    if (!match || point.revision_id !== match.revisionId) continue;
    rows.push({
      itp: match.itp, revision: match.revision, code: String(point.intervention_type || ""), section: String(point.section_number || ""),
      activity: String(point.activity_description || ""), status: String(point.status || ""), date: dayOnly(point.planned_date),
      noi: String(point.noi_number || ""), reviewer: "", decidedBy: "", decidedOn: "", notes: String(point.notes || ""),
    });
  }
  for (const point of reviewPoints) {
    const match = current.get(point.itp_id);
    if (!match || point.revision_id !== match.revisionId) continue;
    rows.push({
      itp: match.itp, revision: match.revision, code: String(point.code || ""), section: String(point.section_number || ""),
      activity: String(point.activity_description || ""), status: String(point.status || ""), date: dayOnly(point.target_date),
      noi: "", reviewer: String(point.reviewer || ""), decidedBy: String(point.decided_by || ""), decidedOn: dayOnly(point.decided_at), notes: String(point.decision_note || ""),
    });
  }
  rows.sort((a, b) =>
    a.itp.document_number.localeCompare(b.itp.document_number, undefined, { numeric: true })
    || a.section.localeCompare(b.section, undefined, { numeric: true })
    || typeRank(a.code) - typeRank(b.code));
  return rows;
}

export async function exportItpPointsExcel(projectKey: string, projectLabel: string, itps: PointsExportItp[]) {
  const [noiResult, reviewResult] = await Promise.all([
    supabase.from("project_noi_points").select("*").eq("project_key", projectKey),
    supabase.from("project_review_points").select("*").eq("project_key", projectKey),
  ]);
  if (noiResult.error) throw new Error(noiResult.error.message);
  // The review points register is separate; if it has not been set up yet the extract still carries the witness and hold points.
  const reviewPoints = reviewResult.error ? [] : reviewResult.data || [];

  const rows = buildPointRows(itps, noiResult.data || [], reviewPoints);
  if (!rows.length) return { count: 0, itps: 0 };


  const HEADERS = ["ITP Number", "Rev", "ITP Title", "Supplier", "Scope", "Point Type", "Code", "Section", "Activity Description", "Status", "Planned / Target Date", "NOI Number", "Reviewer", "Decided By", "Decision Date", "Notes"];
  const WIDTHS = [16, 6, 30, 20, 12, 18, 7, 9, 56, 12, 16, 11, 20, 20, 13, 34];
  const headerStyle = { fill: { patternType: "solid", fgColor: { rgb: "005670" } }, font: { bold: true, color: { rgb: "FFFFFF" }, sz: 9, name: "Arial" }, alignment: { vertical: "center", wrapText: false } };
  const cellStyle = (alt: boolean) => ({ fill: alt ? { patternType: "solid", fgColor: { rgb: "ECECE7" } } : { patternType: "none" }, font: { color: { rgb: "53565A" }, sz: 9, name: "Arial" }, alignment: { vertical: "top", wrapText: true } });

  const data = rows.map((row) => [
    row.itp.document_number, row.revision, row.itp.title, row.itp.supplier || "", row.itp.scope || "", typeLabel(row.code), row.code, row.section,
    row.activity, row.status, row.date, row.noi, row.reviewer, row.decidedBy, row.decidedOn, row.notes,
  ]);
  const sheet = XLSXStyle.utils.aoa_to_sheet([HEADERS, ...data]);
  HEADERS.forEach((_, c) => { sheet[XLSXStyle.utils.encode_cell({ r: 0, c })].s = headerStyle; });
  data.forEach((_, r) => HEADERS.forEach((__, c) => { const cell = sheet[XLSXStyle.utils.encode_cell({ r: r + 1, c })]; if (cell) cell.s = cellStyle(r % 2 === 1); }));
  sheet["!cols"] = WIDTHS.map((wch) => ({ wch }));
  sheet["!autofilter"] = { ref: XLSXStyle.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: data.length, c: HEADERS.length - 1 } }) };
  sheet["!freeze"] = { xSplit: 0, ySplit: 1 };

  // Summary: how many points of each type (a combined code such as W/H counts under both).
  const perLetter = new Map<string, number>();
  for (const row of rows) for (const letter of row.code.split("/")) perLetter.set(letter, (perLetter.get(letter) || 0) + 1);
  const letters = [...perLetter.keys()].sort((a, b) => (LETTER_ORDER.indexOf(a) < 0 ? 99 : LETTER_ORDER.indexOf(a)) - (LETTER_ORDER.indexOf(b) < 0 ? 99 : LETTER_ORDER.indexOf(b)));
  const itpCount = new Set(rows.map((row) => row.itp.id)).size;
  const summary = XLSXStyle.utils.aoa_to_sheet([
    [`${projectLabel} - ITP inspection points`],
    [`Extracted ${new Date().toLocaleDateString("en-GB")} from the Enshore IMS. Current revision of each ITP.`],
    [],
    ["Point type", "Points"],
    ...letters.map((letter) => [LETTER_NAMES[letter] || letter, perLetter.get(letter) || 0]),
    [],
    ["ITPs covered", itpCount],
    ["Total points listed", rows.length],
  ]);
  summary["A1"].s = { font: { bold: true, sz: 13, color: { rgb: "005670" }, name: "Arial" } };
  summary["A2"].s = { font: { sz: 9, color: { rgb: "53565A" }, name: "Arial" } };
  ["A4", "B4"].forEach((ref) => { summary[ref].s = headerStyle; });
  summary["!cols"] = [{ wch: 28 }, { wch: 12 }];

  const workbook = XLSXStyle.utils.book_new();
  XLSXStyle.utils.book_append_sheet(workbook, summary, "Summary");
  XLSXStyle.utils.book_append_sheet(workbook, sheet, "All points");
  XLSXStyle.writeFile(workbook, `${projectKey}-itp-points-${new Date().toISOString().slice(0, 10)}.xlsx`);
  return { count: rows.length, itps: itpCount };
}
