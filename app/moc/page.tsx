"use client";

import Link from "next/link";
import nextDynamic from "next/dynamic";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { CSSProperties, ChangeEvent, ClipboardEvent as ReactClipboardEvent, ReactNode, RefObject } from "react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  AlignmentType,
  BorderStyle,
  Document as WordDocument,
  Footer,
  HeadingLevel,
  Header,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  SimpleField,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import { QualityPageHero } from "../../src/components/QualityPageHero";
import { useImsPermissions } from "../../src/components/ImsPermissions";
import { ImsButton, ImsFilterPanel, ImsTopMetaRow } from "../../src/components/ImsPrimitives";
import { QualityKpiCard } from "../../src/components/QualityKpiCard";
import { PersonPicker } from "../../src/components/PersonPicker";
import { MocLivePreview, MocStageBar, MocViewToggle, computeMocChecks } from "../../src/components/MocWorkbench";
import type { MocStage, MocViewMode } from "../../src/components/MocWorkbench";
import { supabase } from "../../src/lib/supabase";
import { useUrlState } from "../../src/lib/useUrlState";
import { openFileUrl, saveBlobAsFile } from "../../src/lib/fileOpen";
import { downloadRegisterExcel, excelDateStamp } from "../../src/lib/registerExcel";
import { exportPdfTableTheme, exportRgb } from "../../src/lib/exportTheme";
import { uploadContentType } from "../../src/lib/fileTypes";

export const dynamic = "force-dynamic";

// The client MOC register report (Word and PDF) is loaded only when the Reports view is opened.
const MocRegisterAnnex = nextDynamic(() => import("../../src/components/MocRegisterAnnex").then((module) => module.MocRegisterAnnex), { ssr: false });

type MocStatus = "Draft" | "In Review" | "Approved" | "Closed";
type ChangeType = "Permanent" | "Temporary";
type YesNoNa = "Yes" | "No" | "N/A";
type ApprovedChoice = "" | "Yes" | "No";
type NoticeTone = "neutral" | "success" | "warning" | "error";
type MocViewFilter = "All" | "Recent" | "Expired Temporary" | "Expiry Soon" | "Draft Ageing";
type MocWorkspaceView = "dashboard" | "register" | "create" | "reports";

type MocReport = {
  id: string;
  moc_report_no: string;
  moc_report_title: string;
  project_worksite_address: string;
  moc_coordinator_name: string;
  moc_coordinator_position: string;
  responsible_manager_name: string;
  responsible_manager_position: string;
  proposed_change_description: string;
  reason_for_change: string;
  change_type: ChangeType;
  temporary_valid_from: string;
  temporary_valid_to: string;
  implementation_plan: string;
  supporting_documentation_note: string;
  impact_health_safety: boolean;
  impact_environment: boolean;
  impact_quality: boolean;
  impact_scm: boolean;
  impact_schedule: boolean;
  impact_equipment: boolean;
  impact_fabrication_opps: boolean;
  impact_engineering: boolean;
  impact_marine_operations: boolean;
  impact_organization: boolean;
  impact_regulatory: boolean;
  impact_documentation: boolean;
  impact_reputation: boolean;
  impact_simops: boolean;
  impact_other: boolean;
  impact_other_text: string;
  hira_required: YesNoNa;
  hira_reason: string;
  lifting_change_status: YesNoNa;
  lifting_change_description: string;
  ptw_change_status: YesNoNa;
  ptw_change_description: string;
  environmental_impact_description: string;
  hazard_risks_description: string;
  proposed_risk_mitigations: string;
  cost_review_description: string;
  schedule_review_description: string;
  supporting_documentation_information: string;
  variation_order_reference_no: string;
  variation_order_na: boolean;
  status: MocStatus;
  created_at: string;
  updated_at: string;
  // Numbering series and project details. series_key is empty on records created before project numbering.
  series_key: string;
  series_number: number | null;
  project_key: string;
  applies_to: string[];
  client_reference: string;
  implementation_from: string;
  implementation_to: string;
  next_step: string;
  next_step_owner: string;
  next_step_due: string;
  report_notes: string;
  status_to_confirm: boolean;
};

type MocSeries = { series_key: string; label: string; prefix: string; project_key: string | null; last_number: number; parts: string[] };

// Each project's parts (the "which part does it apply to" choices) are stored with its numbering series, so adding a project
// needs no code. Only if the database column is not there yet (before scripts/sql/project_registry.sql is run) does
// Wadden Sea fall back to its original parts.
const LEGACY_WADDEN_SEA_PARTS = ["BA3", "LW2", "LW4"];

function formatSeriesNumber(series: MocSeries | undefined, number: number) {
  return `${series?.prefix || "MOC"}-MOC-${String(number).padStart(3, "0")}`;
}

type MocActionPlanItem = {
  id: string;
  moc_report_id: string;
  sort_order: number;
  action_no: string;
  description: string;
  responsible_person: string;
  target_date: string;
  status: string;
  link_key: string;
};

type MocDocumentRow = {
  id: string;
  moc_report_id: string;
  sort_order: number;
  number: string;
  title: string;
  rev: string;
};

type MocReviewRow = {
  id: string;
  moc_report_id: string;
  sort_order: number;
  involved_party: string;
  approve_flag: boolean;
  inform_flag: boolean;
  name: string;
  position: string;
  approved_value: ApprovedChoice;
  signature: string;
  review_date: string;
  comments: string;
};

type MocSignoffRow = {
  id: string;
  moc_report_id: string;
  sort_order: number;
  role_label: string;
  position: string;
  name: string;
  signature: string;
  signoff_date: string;
  comments: string;
};

type MocSignoffTargetTable = "moc_review_endorsement_rows" | "moc_acceptance_rows" | "moc_closeout_rows";
type MocSignoffStatus = "Pending" | "Approved" | "Rejected" | "Needs Attention" | "Informed";

type MocSignoffRequest = {
  id: string;
  moc_report_id: string;
  target_table: MocSignoffTargetTable;
  sort_order: number;
  row_label: string;
  recipient_name: string;
  recipient_email: string;
  status: MocSignoffStatus;
  decision_name: string;
  decision_note: string;
  decided_at: string;
};

type MocAttachment = {
  id: string;
  moc_report_id: string;
  file_name: string;
  file_path: string;
  file_size: number | null;
  content_type: string | null;
  uploaded_at: string;
};

type MocActionAttachment = {
  id: string;
  action_item_link_key: string;
  file_name: string;
  file_path: string;
  file_size: number | null;
  content_type: string | null;
  uploaded_at: string;
};

type MocStarterForm = {
  series_key: string;
  applies_to: string[];
  moc_report_title: string;
  project_worksite_address: string;
  moc_coordinator_name: string;
  responsible_manager_name: string;
  change_type: ChangeType;
  status: MocStatus;
};

type PeopleOption = {
  id: string;
  name: string;
  email: string | null;
  department: string | null;
  active: boolean;
};

type MocBundle = {
  report: MocReport;
  actionItems: MocActionPlanItem[];
  affectedDocuments: MocDocumentRow[];
  riskDocuments: MocDocumentRow[];
  reviewRows: MocReviewRow[];
  acceptanceRows: MocSignoffRow[];
  closeoutRows: MocSignoffRow[];
};

type PersistableMocBundle = {
  report: MocReport;
  actionItems: MocActionPlanItem[];
  affectedDocuments: MocDocumentRow[];
  riskDocuments: MocDocumentRow[];
  reviewRows: MocReviewRow[];
  acceptanceRows: MocSignoffRow[];
  closeoutRows: MocSignoffRow[];
};

type PdfImageMeta = {
  dataUrl: string;
  width: number;
  height: number;
  format: "PNG" | "JPEG" | "WEBP";
};

const mocStatusOptions: MocStatus[] = ["Draft", "In Review", "Approved", "Closed"];
const mocViewOptions: MocViewFilter[] = ["All", "Recent", "Expired Temporary", "Expiry Soon", "Draft Ageing"];
const actionPlanStatusOptions = ["Open", "Ongoing", "Complete", "Hold"] as const;
const MOC_ATTACHMENT_BUCKET = "quality-evidence";
const allowedMocAttachmentExtensions = [
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".xlsm",
  ".ppt",
  ".pptx",
  ".csv",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".heic",
  ".heif",
  ".txt",
] as const;

const defaultReviewParties = [
  "HSE",
  "Quality",
  "PM",
  "Marine",
  "Engineering",
  "SCM",
  "Operations",
  "Assets",
  "Finance",
  "Crewing",
  "SMT",
  "CEO / COO",
];

const defaultAcceptanceRoles = [
  "MOC Co-Ordinator",
  "Responsible ENS Manager / Supervisor",
  "Client Representative (as applicable)",
  "Insert further Stakeholder (as applicable)",
];

const defaultCloseoutRoles = [
  "Responsible ENS Manager / Supervisor",
  "Client Representative (as applicable)",
  "Insert further Stakeholder (as applicable)",
];

function formatDateTime(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function normaliseStatus(value: string | null | undefined): MocStatus {
  const text = (value || "").trim().toLowerCase();
  if (text === "open" || text === "in review") return "In Review";
  if (text === "awaiting close-out" || text === "approved") return "Approved";
  if (text === "closed") return "Closed";
  return "Draft";
}

function normaliseChangeType(value: string | null | undefined): ChangeType {
  const text = (value || "").trim().toLowerCase();
  return text === "temporary" ? "Temporary" : "Permanent";
}

function normaliseYesNoNa(value: string | null | undefined): YesNoNa {
  const text = (value || "").trim().toLowerCase();
  if (text === "yes") return "Yes";
  if (text === "no") return "No";
  return "N/A";
}

function normaliseApprovedChoice(value: string | null | undefined): ApprovedChoice {
  const text = (value || "").trim().toLowerCase();
  if (text === "yes") return "Yes";
  if (text === "no") return "No";
  return "";
}

function normaliseActionPlanStatus(value: string | null | undefined) {
  const text = (value || "").trim().toLowerCase();
  if (text === "ongoing") return "Ongoing";
  if (text === "complete" || text === "completed") return "Complete";
  if (text === "hold" || text === "on hold") return "Hold";
  return "Open";
}

function mapMocActionStatusToCentralStatus(status: string) {
  const normalised = normaliseActionPlanStatus(status);
  if (normalised === "Complete") return "Closed";
  if (normalised === "Ongoing") return "In Progress";
  return "Open";
}

function extractCentralActionNumber(value: string | null | undefined) {
  if (!value) return null;
  const match = String(value).match(/(\d+)/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isNaN(num) ? null : num;
}

function formatCentralActionNumber(num: number) {
  return `ACT-${String(num).padStart(3, "0")}`;
}

function nextAvailableCentralActionNumbers(usedNumbers: Set<number>, count: number) {
  const numbers: string[] = [];
  let next = 1;
  while (numbers.length < count) {
    if (!usedNumbers.has(next)) {
      numbers.push(formatCentralActionNumber(next));
      usedNumbers.add(next);
    }
    next += 1;
  }
  return numbers;
}

function buildMocLinkedActionHref(report: MocReport) {
  const params = new URLSearchParams({
    prefill_source: "MOC",
    prefill_department: "HSEQ",
    prefill_project: report.project_worksite_address || "",
    prefill_owner: report.responsible_manager_name || report.moc_coordinator_name || "",
    linked_moc_id: report.id,
    linked_moc_number: report.moc_report_no,
  });

  return `/actions?${params.toString()}`;
}


function createEmptyReport(): MocReport {
  return {
    id: "",
    moc_report_no: "",
    moc_report_title: "",
    project_worksite_address: "",
    moc_coordinator_name: "",
    moc_coordinator_position: "",
    responsible_manager_name: "",
    responsible_manager_position: "",
    proposed_change_description: "",
    reason_for_change: "",
    change_type: "Permanent",
    temporary_valid_from: "",
    temporary_valid_to: "",
    implementation_plan: "",
    supporting_documentation_note: "",
    impact_health_safety: false,
    impact_environment: false,
    impact_quality: false,
    impact_scm: false,
    impact_schedule: false,
    impact_equipment: false,
    impact_fabrication_opps: false,
    impact_engineering: false,
    impact_marine_operations: false,
    impact_organization: false,
    impact_regulatory: false,
    impact_documentation: false,
    impact_reputation: false,
    impact_simops: false,
    impact_other: false,
    impact_other_text: "",
    hira_required: "N/A",
    hira_reason: "",
    lifting_change_status: "N/A",
    lifting_change_description: "",
    ptw_change_status: "N/A",
    ptw_change_description: "",
    environmental_impact_description: "",
    hazard_risks_description: "",
    proposed_risk_mitigations: "",
    cost_review_description: "",
    schedule_review_description: "",
    supporting_documentation_information: "",
    variation_order_reference_no: "",
    variation_order_na: false,
    status: "Draft",
    created_at: "",
    updated_at: "",
    series_key: "",
    series_number: null,
    project_key: "",
    applies_to: [],
    client_reference: "",
    implementation_from: "",
    implementation_to: "",
    next_step: "",
    next_step_owner: "",
    next_step_due: "",
    report_notes: "",
    status_to_confirm: false,
  };
}

function createStarterForm(): MocStarterForm {
  return {
    series_key: "ens",
    applies_to: [],
    moc_report_title: "",
    project_worksite_address: "",
    moc_coordinator_name: "",
    responsible_manager_name: "",
    change_type: "Permanent",
    status: "Draft",
  };
}

function createActionItem(sortOrder: number): MocActionPlanItem {
  return {
    id: "",
    moc_report_id: "",
    sort_order: sortOrder,
    action_no: String(sortOrder + 1),
    description: "",
    responsible_person: "",
    target_date: "",
    status: "Open",
    link_key: crypto.randomUUID(),
  };
}

function createDocumentRow(sortOrder: number): MocDocumentRow {
  return {
    id: "",
    moc_report_id: "",
    sort_order: sortOrder,
    number: "",
    title: "",
    rev: "",
  };
}

function createReviewRows(): MocReviewRow[] {
  return defaultReviewParties.map((party, index) => ({
    id: "",
    moc_report_id: "",
    sort_order: index,
    involved_party: party,
    approve_flag: false,
    inform_flag: false,
    name: "",
    position: "",
    approved_value: "",
    signature: "",
    review_date: "",
    comments: "",
  }));
}

function createSignoffRows(roles: string[]): MocSignoffRow[] {
  return roles.map((role, index) => ({
    id: "",
    moc_report_id: "",
    sort_order: index,
    role_label: role,
    position: "",
    name: "",
    signature: "",
    signoff_date: "",
    comments: "",
  }));
}

function getStatusTone(status: string) {
  const value = (status || "").toLowerCase();
  if (value.includes("closed")) return { bg: "#ECECE7", color: "#53565A" };
  if (value.includes("approved")) return { bg: "#ECECE7", color: "#005670" };
  if (value.includes("review")) return { bg: "#ECECE7", color: "#FFAD00" };
  return { bg: "#D0D0CE", color: "#53565A" };
}

function getActionPlanStatusTone(status: string) {
  const value = normaliseActionPlanStatus(status);
  if (value === "Complete") return { background: "#ECECE7", color: "#005670" };
  if (value === "Ongoing") return { background: "#ECECE7", color: "#FFAD00" };
  if (value === "Hold") return { background: "#ECECE7", color: "#53565A" };
  return { background: "#ECECE7", color: "#F93822" };
}

function getChangeTypeTone(value: ChangeType) {
  return value === "Temporary"
    ? { bg: "#ECECE7", color: "#53565A" }
    : { bg: "#ECECE7", color: "#005670" };
}

function toDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function getLogoDataUrl() {
  try {
    const response = await fetch("/enshore-primary-logo-colour.png");
    const blob = await response.blob();
    return await toDataUrl(blob);
  } catch {
    return "";
  }
}

function isDataImageUrl(value: string | null | undefined) {
  const text = (value || "").trim().toLowerCase();
  return text.startsWith("data:image/");
}

function getPdfCheckbox(checked: boolean) {
  return checked ? "[X]" : "[ ]";
}

function getPdfText(value: string | null | undefined) {
  return String(value || "").trim();
}

function getPdfDate(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getImageFormat(dataUrl: string): "PNG" | "JPEG" | "WEBP" {
  const lower = dataUrl.toLowerCase();
  if (lower.startsWith("data:image/jpeg") || lower.startsWith("data:image/jpg")) return "JPEG";
  if (lower.startsWith("data:image/webp")) return "WEBP";
  return "PNG";
}

function loadImageMeta(dataUrl: string) {
  return new Promise<PdfImageMeta>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () =>
      resolve({
        dataUrl,
        width: image.naturalWidth || image.width || 1,
        height: image.naturalHeight || image.height || 1,
        format: getImageFormat(dataUrl),
      });
    image.onerror = () => reject(new Error("Image load failed"));
    image.src = dataUrl;
  });
}

function drawImageFit(
  doc: jsPDF,
  image: PdfImageMeta,
  x: number,
  y: number,
  width: number,
  height: number,
  align: "left" | "center" | "right" = "center"
) {
  const ratio = Math.min(width / image.width, height / image.height);
  const drawWidth = image.width * ratio;
  const drawHeight = image.height * ratio;
  const drawX =
    align === "left" ? x : align === "right" ? x + width - drawWidth : x + (width - drawWidth) / 2;
  const drawY = y + (height - drawHeight) / 2;
  doc.addImage(image.dataUrl, image.format, drawX, drawY, drawWidth, drawHeight);
}

function buildParentPayload(report: MocReport, mocNo?: string) {
  return {
    moc_report_no: mocNo ?? report.moc_report_no,
    moc_report_title: report.moc_report_title,
    project_worksite_address: report.project_worksite_address,
    moc_coordinator_name: report.moc_coordinator_name,
    moc_coordinator_position: report.moc_coordinator_position,
    responsible_manager_name: report.responsible_manager_name,
    responsible_manager_position: report.responsible_manager_position,
    proposed_change_description: report.proposed_change_description,
    reason_for_change: report.reason_for_change,
    change_type: report.change_type,
    temporary_valid_from: report.temporary_valid_from || null,
    temporary_valid_to: report.temporary_valid_to || null,
    implementation_plan: report.implementation_plan,
    supporting_documentation_note: report.supporting_documentation_note,
    impact_health_safety: report.impact_health_safety,
    impact_environment: report.impact_environment,
    impact_quality: report.impact_quality,
    impact_scm: report.impact_scm,
    impact_schedule: report.impact_schedule,
    impact_equipment: report.impact_equipment,
    impact_fabrication_opps: report.impact_fabrication_opps,
    impact_engineering: report.impact_engineering,
    impact_marine_operations: report.impact_marine_operations,
    impact_organization: report.impact_organization,
    impact_regulatory: report.impact_regulatory,
    impact_documentation: report.impact_documentation,
    impact_reputation: report.impact_reputation,
    impact_simops: report.impact_simops,
    impact_other: report.impact_other,
    impact_other_text: report.impact_other_text,
    hira_required: report.hira_required,
    hira_reason: report.hira_reason,
    lifting_change_status: report.lifting_change_status,
    lifting_change_description: report.lifting_change_description,
    ptw_change_status: report.ptw_change_status,
    ptw_change_description: report.ptw_change_description,
    environmental_impact_description: report.environmental_impact_description,
    hazard_risks_description: report.hazard_risks_description,
    proposed_risk_mitigations: report.proposed_risk_mitigations,
    cost_review_description: report.cost_review_description,
    schedule_review_description: report.schedule_review_description,
    supporting_documentation_information: report.supporting_documentation_information,
    variation_order_reference_no: report.variation_order_reference_no,
    variation_order_na: report.variation_order_na,
    status: report.status,
    applies_to: report.applies_to,
    client_reference: report.client_reference || null,
    implementation_from: report.implementation_from || null,
    implementation_to: report.implementation_to || null,
    next_step: report.next_step || null,
    next_step_owner: report.next_step_owner || null,
    next_step_due: report.next_step_due || null,
    report_notes: report.report_notes || null,
    status_to_confirm: report.status_to_confirm,
    updated_at: new Date().toISOString(),
  };
}

function normaliseReport(row: Record<string, unknown>): MocReport {
  return {
    ...createEmptyReport(),
    id: String(row.id || ""),
    moc_report_no: String(row.moc_report_no || ""),
    moc_report_title: String(row.moc_report_title || ""),
    project_worksite_address: String(row.project_worksite_address || ""),
    moc_coordinator_name: String(row.moc_coordinator_name || ""),
    moc_coordinator_position: String(row.moc_coordinator_position || ""),
    responsible_manager_name: String(row.responsible_manager_name || ""),
    responsible_manager_position: String(row.responsible_manager_position || ""),
    proposed_change_description: String(row.proposed_change_description || ""),
    reason_for_change: String(row.reason_for_change || ""),
    change_type: normaliseChangeType(String(row.change_type || "")),
    temporary_valid_from: String(row.temporary_valid_from || ""),
    temporary_valid_to: String(row.temporary_valid_to || ""),
    implementation_plan: String(row.implementation_plan || ""),
    supporting_documentation_note: String(row.supporting_documentation_note || ""),
    impact_health_safety: Boolean(row.impact_health_safety),
    impact_environment: Boolean(row.impact_environment),
    impact_quality: Boolean(row.impact_quality),
    impact_scm: Boolean(row.impact_scm),
    impact_schedule: Boolean(row.impact_schedule),
    impact_equipment: Boolean(row.impact_equipment),
    impact_fabrication_opps: Boolean(row.impact_fabrication_opps),
    impact_engineering: Boolean(row.impact_engineering),
    impact_marine_operations: Boolean(row.impact_marine_operations),
    impact_organization: Boolean(row.impact_organization),
    impact_regulatory: Boolean(row.impact_regulatory),
    impact_documentation: Boolean(row.impact_documentation),
    impact_reputation: Boolean(row.impact_reputation),
    impact_simops: Boolean(row.impact_simops),
    impact_other: Boolean(row.impact_other),
    impact_other_text: String(row.impact_other_text || ""),
    hira_required: normaliseYesNoNa(String(row.hira_required || "")),
    hira_reason: String(row.hira_reason || ""),
    lifting_change_status: normaliseYesNoNa(String(row.lifting_change_status || "")),
    lifting_change_description: String(row.lifting_change_description || ""),
    ptw_change_status: normaliseYesNoNa(String(row.ptw_change_status || "")),
    ptw_change_description: String(row.ptw_change_description || ""),
    environmental_impact_description: String(row.environmental_impact_description || ""),
    hazard_risks_description: String(row.hazard_risks_description || ""),
    proposed_risk_mitigations: String(row.proposed_risk_mitigations || ""),
    cost_review_description: String(row.cost_review_description || ""),
    schedule_review_description: String(row.schedule_review_description || ""),
    supporting_documentation_information: String(row.supporting_documentation_information || ""),
    variation_order_reference_no: String(row.variation_order_reference_no || ""),
    variation_order_na: Boolean(row.variation_order_na),
    status: normaliseStatus(String(row.status || "")),
    created_at: String(row.created_at || ""),
    updated_at: String(row.updated_at || ""),
    series_key: String(row.series_key || ""),
    series_number: typeof row.series_number === "number" ? row.series_number : null,
    project_key: String(row.project_key || ""),
    applies_to: Array.isArray(row.applies_to) ? (row.applies_to as unknown[]).map(String) : [],
    client_reference: String(row.client_reference || ""),
    implementation_from: String(row.implementation_from || ""),
    implementation_to: String(row.implementation_to || ""),
    next_step: String(row.next_step || ""),
    next_step_owner: String(row.next_step_owner || ""),
    next_step_due: String(row.next_step_due || ""),
    report_notes: String(row.report_notes || ""),
    status_to_confirm: Boolean(row.status_to_confirm),
  };
}

function sortByOrder<T extends { sort_order: number }>(rows: T[]) {
  return [...rows].sort((a, b) => a.sort_order - b.sort_order);
}

function syncActionOrders(rows: MocActionPlanItem[]) {
  return rows.map((row, index) => ({ ...row, sort_order: index, action_no: String(index + 1) }));
}

function syncSimpleOrders<T extends { sort_order: number }>(rows: T[]) {
  return rows.map((row, index) => ({ ...row, sort_order: index }));
}

function moveArrayItem<T>(rows: T[], index: number, direction: -1 | 1) {
  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= rows.length) return rows;
  const nextRows = [...rows];
  const [item] = nextRows.splice(index, 1);
  nextRows.splice(nextIndex, 0, item);
  return nextRows;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unknown error";
}

function sanitizeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "-");
}

function isAllowedMocAttachment(file: File) {
  const lowerName = file.name.toLowerCase();
  return allowedMocAttachmentExtensions.some((extension) => lowerName.endsWith(extension));
}

function formatFileSize(value: number | null | undefined) {
  if (!value || value <= 0) return "Unknown size";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function getNoticeColours(tone: NoticeTone) {
  if (tone === "success") return { bg: "#ECECE7", border: "#ECECE7", text: "#005670" };
  if (tone === "warning") return { bg: "#ECECE7", border: "#ECECE7", text: "#000000" };
  if (tone === "error") return { bg: "#ECECE7", border: "#ECECE7", text: "#F93822" };
  return { bg: "#ffffff", border: "#D0D0CE", text: "#000000" };
}

function getCreatedOrUpdatedTime(report: MocReport) {
  return new Date(report.created_at || report.updated_at || 0).getTime();
}

function isRecentMoc(report: MocReport) {
  const threshold = new Date();
  threshold.setDate(threshold.getDate() - 30);
  const date = new Date(report.created_at || report.updated_at || 0);
  return !Number.isNaN(date.getTime()) && date >= threshold;
}
function getDaysFromToday(value: string | null | undefined) {
  if (!value) return null;

  const due = new Date(value);
  if (Number.isNaN(due.getTime())) return null;

  const today = new Date();
  due.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);

  const diffMs = due.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}
function formatDate(value: string | null | undefined) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
function isExpiredTemporary(report: MocReport) {
  if (report.change_type !== "Temporary" || report.status === "Closed") return false;
  const days = getDaysFromToday(report.temporary_valid_to);
  return days !== null && days < 0;
}

function isNearingTemporaryExpiry(report: MocReport) {
  if (report.change_type !== "Temporary" || report.status === "Closed") return false;
  const days = getDaysFromToday(report.temporary_valid_to);
  return days !== null && days >= 0 && days <= 7;
}

function isDraftAged(report: MocReport) {
  if (report.status !== "Draft") return false;
  const created = new Date(report.created_at || report.updated_at || 0);
  if (Number.isNaN(created.getTime())) return false;
  const today = new Date();
  created.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  const diffMs = today.getTime() - created.getTime();
  return diffMs / (1000 * 60 * 60 * 24) > 14;
}

function getTemporaryValidityLabel(report: MocReport) {
  if (report.change_type !== "Temporary") return "";
  const days = getDaysFromToday(report.temporary_valid_to);
  if (!report.temporary_valid_to) return "No validity end set";
  if (days === null) return `Valid to ${formatDate(report.temporary_valid_to)}`;
  if (days < 0) {
    return `Expired ${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ago`;
  }
  if (days === 0) return "Expires today";
  if (days <= 14) return `Expires in ${days} day${days === 1 ? "" : "s"}`;
  return `Valid to ${formatDate(report.temporary_valid_to)}`;
}

function getTemporaryValidityTone(report: MocReport) {
  if (isExpiredTemporary(report)) return { color: "#F93822" };
  if (isNearingTemporaryExpiry(report)) return { color: "#000000" };
  return { color: "#53565A" };
}

function getNextWorkflowStatus(status: MocStatus): MocStatus | null {
  if (status === "Draft") return "In Review";
  if (status === "In Review") return "Approved";
  if (status === "Approved") return "Closed";
  return null;
}

function getWorkflowButtonLabel(status: MocStatus) {
  if (status === "Draft") return "Mark In Review";
  if (status === "In Review") return "Mark Approved";
  if (status === "Approved") return "Mark Closed";
  return "";
}

function buildMocHref(params?: Record<string, string | number | null | undefined>) {
  if (!params) return "/moc";
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === null || value === undefined || value === "") return;
    search.set(key, String(value));
  });
  const query = search.toString();
  return query ? `/moc?${query}` : "/moc";
}

const MOC_STATUS_FILTER_VALUES: readonly ("All" | "Active" | MocStatus)[] = ["All", "Active", "Draft", "In Review", "Approved", "Closed"];
const MOC_CHANGE_TYPE_FILTER_VALUES: readonly ("All" | ChangeType)[] = ["All", "Permanent", "Temporary"];
const MOC_WORKSPACE_VIEW_VALUES: readonly (MocWorkspaceView | "")[] = ["", "dashboard", "register", "create", "reports"];

function parseMocStatusFilter(value: string | null | undefined): "All" | "Active" | MocStatus {
  if (value === "Active") return "Active";
  if (value === "Draft" || value === "In Review" || value === "Approved" || value === "Closed") return value;
  return "All";
}

function buildRegisterUpdatedAt(report: MocReport) {
  return report.updated_at || report.created_at || "";
}

function MOCPageContent() {
  const imsPermissions = useImsPermissions();
  const searchParams = useSearchParams();
  const linkedSearch = searchParams.get("search")?.trim() || "";
  const linkedStatus = searchParams.get("status")?.trim() || "All";
  const linkedChangeType = searchParams.get("change_type")?.trim() || "All";
  const linkedRecent = searchParams.get("recent")?.trim() || "";
  const linkedAttention = searchParams.get("attention")?.trim() || "";

  const [reports, setReports] = useState<MocReport[]>([]);
  const [mocSeries, setMocSeries] = useState<MocSeries[]>([]);
  const [actionPlanItems, setActionPlanItems] = useState<MocActionPlanItem[]>([]);
  const [affectedDocuments, setAffectedDocuments] = useState<MocDocumentRow[]>([]);
  const [riskDocuments, setRiskDocuments] = useState<MocDocumentRow[]>([]);
  const [reviewRows, setReviewRows] = useState<MocReviewRow[]>([]);
  const [acceptanceRows, setAcceptanceRows] = useState<MocSignoffRow[]>([]);
  const [closeoutRows, setCloseoutRows] = useState<MocSignoffRow[]>([]);
  const [attachments, setAttachments] = useState<MocAttachment[]>([]);
  const [peopleOptions, setPeopleOptions] = useState<PeopleOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [generatingWord, setGeneratingWord] = useState(false);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [attachmentActionId, setAttachmentActionId] = useState("");
  const [message, setMessage] = useState("Loading MOC register...");
  const [messageTone, setMessageTone] = useState<NoticeTone>("neutral");
  const [refreshStamp, setRefreshStamp] = useState("");
  const [search, setSearch] = useUrlState("search", "");
  const [statusFilter, setStatusFilter] = useUrlState<"All" | "Active" | MocStatus>("status", "All", MOC_STATUS_FILTER_VALUES);
  const [changeTypeFilter, setChangeTypeFilter] = useUrlState<"All" | ChangeType>("change_type", "All", MOC_CHANGE_TYPE_FILTER_VALUES);
  // "All", "company" (no project) or a project key such as wadden-sea.
  const [projectFilter, setProjectFilter] = useUrlState("project", "All");
  // ?attention= and ?recent=1 are deep links that pick the starting view filter; after that the choice lives in ?view=.
  const [initialViewFilter] = useState<MocViewFilter>(
    linkedAttention === "expired-temporary"
      ? "Expired Temporary"
      : linkedAttention === "expiry-soon"
      ? "Expiry Soon"
      : linkedAttention === "draft-ageing"
      ? "Draft Ageing"
      : linkedRecent === "1"
      ? "Recent"
      : "All"
  );
  const [viewFilter, setViewFilter] = useUrlState<MocViewFilter>("view", initialViewFilter, mocViewOptions);
  // The tab is stored in ?tab= once someone picks one; until then the deep-link params decide which tab opens.
  const [initialWorkspaceView] = useState<MocWorkspaceView>(() =>
    linkedSearch || linkedStatus !== "All" || linkedChangeType !== "All" || linkedRecent || linkedAttention
      ? "register"
      : "dashboard"
  );
  const [storedWorkspaceView, setActiveView] = useUrlState<MocWorkspaceView | "">("tab", "", MOC_WORKSPACE_VIEW_VALUES);
  const activeView: MocWorkspaceView = storedWorkspaceView || initialWorkspaceView;
  const [showRegisterFilters, setShowRegisterFilters] = useState(
    Boolean(linkedStatus !== "All" || linkedChangeType !== "All" || linkedRecent || linkedAttention)
  );
  const [selectedReportId, setSelectedReportId] = useState("");
  // Clicking a register row opens the record and scrolls it into view (UI standard: selecting a row scrolls to the detail panel).
  const detailPanelRef = useRef<HTMLElement>(null);
  function scrollToDetailPanel() {
    window.setTimeout(() => {
      detailPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }
  // Which of the four workbench stages is open. Reset to the first stage when a different MOC is opened.
  const [detailStage, setDetailStage] = useState<MocStage>("describe");
  useEffect(() => {
    setDetailStage("describe");
  }, [selectedReportId]);
  // Form only, split, or report only. Remembered per browser; falls back to split.
  const [detailView, setDetailView] = useState<MocViewMode>("split");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("ims-moc-detail-view");
      if (saved === "form" || saved === "split" || saved === "report") setDetailView(saved);
    } catch {
      /* storage unavailable: keep the default */
    }
  }, []);
  function chooseDetailView(view: MocViewMode) {
    setDetailView(view);
    try {
      window.localStorage.setItem("ims-moc-detail-view", view);
    } catch {
      /* ignore */
    }
  }
  function openDetailStage(stage: MocStage) {
    setDetailStage(stage);
    if (detailView === "report") chooseDetailView("split");
  }
  // The open record is remembered in ?selected=; the record's details are loaded back into the panel once the register has loaded.
  const [urlReportId, setUrlReportId] = useUrlState("selected", "");
  const [starterForm, setStarterForm] = useState<MocStarterForm>(createStarterForm());
  const [detailReport, setDetailReport] = useState<MocReport>(createEmptyReport());
  const [detailActionItems, setDetailActionItems] = useState<MocActionPlanItem[]>([createActionItem(0)]);
  const [detailAffectedDocuments, setDetailAffectedDocuments] = useState<MocDocumentRow[]>([
    createDocumentRow(0),
  ]);
  const [detailRiskDocuments, setDetailRiskDocuments] = useState<MocDocumentRow[]>([createDocumentRow(0)]);
  const [detailReviewRows, setDetailReviewRows] = useState<MocReviewRow[]>(createReviewRows());
  const [detailAcceptanceRows, setDetailAcceptanceRows] = useState<MocSignoffRow[]>(
    createSignoffRows(defaultAcceptanceRoles)
  );
  const [detailCloseoutRows, setDetailCloseoutRows] = useState<MocSignoffRow[]>(
    createSignoffRows(defaultCloseoutRoles)
  );
  const [signoffRequests, setSignoffRequests] = useState<MocSignoffRequest[]>([]);
  const [sendingSignoffKey, setSendingSignoffKey] = useState("");
  const [actionAttachments, setActionAttachments] = useState<MocActionAttachment[]>([]);
  const [uploadingActionAttachmentKey, setUploadingActionAttachmentKey] = useState("");
  const [actionAttachmentActionId, setActionAttachmentActionId] = useState("");

  const canCreateMoc = useMemo(() => {
    return imsPermissions.loaded && (imsPermissions.isMasterAdmin || imsPermissions.fullAccess || imsPermissions.canCreate);
  }, [imsPermissions.canCreate, imsPermissions.fullAccess, imsPermissions.isMasterAdmin, imsPermissions.loaded]);

  const canEditMoc = useMemo(() => {
    return imsPermissions.loaded && (imsPermissions.isMasterAdmin || imsPermissions.fullAccess || imsPermissions.canEdit);
  }, [imsPermissions.canEdit, imsPermissions.fullAccess, imsPermissions.isMasterAdmin, imsPermissions.loaded]);

  function requireCreatePermission(actionLabel: string) {
    if (canCreateMoc) return true;
    showMessage(`${actionLabel} requires Create permission for this IMS area.`, "warning");
    return false;
  }

  function requireEditPermission(actionLabel: string) {
    if (canEditMoc) return true;
    showMessage(`${actionLabel} requires Edit permission for this IMS area.`, "warning");
    return false;
  }

  const starterSeries = useMemo(
    () => mocSeries.find((item) => item.series_key === starterForm.series_key),
    [mocSeries, starterForm.series_key]
  );
  // Preview only: the database allocates the real number when the MOC is saved.
  const nextMocNumber = starterSeries
    ? formatSeriesNumber(starterSeries, starterSeries.last_number + 1)
    : "Numbering not set up";
  const projectSeries = useMemo(() => mocSeries.filter((item) => item.project_key), [mocSeries]);
  const [reportProjectChoice, setReportProjectChoice] = useState("");
  const reportProjectKey = projectSeries.some((item) => item.project_key === reportProjectChoice) ? reportProjectChoice : projectSeries[0]?.project_key || "";
  const setReportProjectKey = setReportProjectChoice;
  const starterParts = starterSeries?.project_key ? starterSeries.parts || [] : [];
  // Arriving from a project's MOC tab (?project=...) starts a new MOC in that project, not the first project in the list.
  const projectDefaultApplied = useRef(false);
  useEffect(() => {
    if (projectDefaultApplied.current) return;
    const match = projectSeries.find((item) => item.project_key && item.project_key === projectFilter);
    if (!match) return;
    projectDefaultApplied.current = true;
    setStarterForm((prev) => ({ ...prev, series_key: match.series_key, applies_to: [] }));
  }, [projectSeries, projectFilter]);
  const detailParts = useMemo(
    () => mocSeries.find((item) => item.project_key && item.project_key === detailReport.project_key)?.parts || [],
    [mocSeries, detailReport.project_key]
  );

  const selectedReport = useMemo(
    () => reports.find((report) => report.id === selectedReportId) || null,
    [reports, selectedReportId]
  );

  const selectedReportAttachments = useMemo(() => {
    if (!selectedReportId) return [];
    return attachments
      .filter((item) => item.moc_report_id === selectedReportId)
      .sort((a, b) => new Date(b.uploaded_at || 0).getTime() - new Date(a.uploaded_at || 0).getTime());
  }, [attachments, selectedReportId]);

  const latestMocSummary = useMemo(() => {
    const latest = reports[0];
    if (!latest) return "No MOCs loaded";
    return latest.moc_report_title
      ? `${latest.moc_report_no} - ${latest.moc_report_title}`
      : latest.moc_report_no || "No MOCs loaded";
  }, [reports]);

  const filteredReports = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...reports]
      .filter((report) => {
      const matchesSearch =
        !query ||
        report.moc_report_no.toLowerCase().includes(query) ||
        report.moc_report_title.toLowerCase().includes(query) ||
        report.project_worksite_address.toLowerCase().includes(query) ||
        report.moc_coordinator_name.toLowerCase().includes(query) ||
        report.responsible_manager_name.toLowerCase().includes(query);
      const matchesStatus =
        statusFilter === "All" ||
        (statusFilter === "Active" ? report.status !== "Closed" : report.status === statusFilter);
      const matchesChangeType = changeTypeFilter === "All" || report.change_type === changeTypeFilter;
      const matchesProject =
        projectFilter === "All" || (projectFilter === "company" ? !report.project_key : report.project_key === projectFilter);
      const matchesView =
        viewFilter === "All" ||
        (viewFilter === "Recent" && isRecentMoc(report)) ||
        (viewFilter === "Expired Temporary" && isExpiredTemporary(report)) ||
        (viewFilter === "Expiry Soon" && isNearingTemporaryExpiry(report)) ||
        (viewFilter === "Draft Ageing" && isDraftAged(report));
      return matchesSearch && matchesStatus && matchesChangeType && matchesProject && matchesView;
    })
      .sort((a, b) => getCreatedOrUpdatedTime(b) - getCreatedOrUpdatedTime(a));
  }, [reports, search, statusFilter, changeTypeFilter, projectFilter, viewFilter]);


  const resolvePersonEmail = useCallback(
    (name: string) => {
      const target = name.trim().toLowerCase();
      if (!target) return "";
      const match = peopleOptions.find((person) => person.name.trim().toLowerCase() === target);
      return (match?.email || "").trim();
    },
    [peopleOptions]
  );

  const signoffRequestFor = useCallback(
    (targetTable: MocSignoffTargetTable, sortOrder: number) =>
      signoffRequests.find((request) => request.target_table === targetTable && request.sort_order === sortOrder) ||
      null,
    [signoffRequests]
  );

  const scopedReports = useMemo(
    () => reports.filter((report) => projectFilter === "All" || (projectFilter === "company" ? !report.project_key : report.project_key === projectFilter)),
    [reports, projectFilter]
  );
  const openCount = useMemo(
    () => scopedReports.filter((report) => report.status !== "Closed").length,
    [scopedReports]
  );
  const temporaryCount = useMemo(
    () => scopedReports.filter((report) => report.change_type === "Temporary").length,
    [scopedReports]
  );
  const approvedCount = useMemo(
    () => scopedReports.filter((report) => report.status === "Approved").length,
    [scopedReports]
  );
  const inReviewCount = useMemo(
    () => scopedReports.filter((report) => report.status === "In Review").length,
    [scopedReports]
  );
  const expirySoonCount = useMemo(() => scopedReports.filter((report) => isNearingTemporaryExpiry(report)).length, [scopedReports]);
  const recentCount = useMemo(() => {
    return scopedReports.filter((report) => isRecentMoc(report)).length;
  }, [scopedReports]);
  const nextWorkflowStatus = getNextWorkflowStatus(detailReport.status);
  const canEditCoreFields = canEditMoc && (detailReport.status === "Draft" || detailReport.status === "In Review");
  const canEditImplementationFields =
    canEditMoc && (detailReport.status === "Draft" || detailReport.status === "In Review" || detailReport.status === "Approved");
  const canEditStructural = canEditMoc && detailReport.status === "Draft";
  const canEditImplementationStructure = canEditMoc && detailReport.status === "Draft";
  const canEditReviewSections = canEditMoc && (detailReport.status === "Draft" || detailReport.status === "In Review");
  const workbenchData = {
    report: detailReport,
    actions: detailActionItems,
    affectedDocuments: detailAffectedDocuments,
    riskDocuments: detailRiskDocuments,
    reviews: detailReviewRows,
    acceptance: detailAcceptanceRows,
    closeout: detailCloseoutRows,
  };
  const workbenchChecks = computeMocChecks(workbenchData);
  const canEditCloseout = canEditMoc && detailReport.status !== "Closed";
  const canEditCloseoutStructure = canEditMoc && (detailReport.status === "Draft" || detailReport.status === "Approved");
  const canManageAttachments = canEditMoc && detailReport.status !== "Closed";
  const canSaveDetail = Boolean(selectedReportId) && canEditMoc && detailReport.status !== "Closed";
  const detailWorkflowMessage =
    detailReport.status === "Draft"
      ? "Draft records are fully editable. Status progression is manual until routed workflow approvals are enabled."
      : detailReport.status === "In Review"
      ? "In Review records allow content edits only. Structural row changes are locked; approval routing is currently manual."
      : detailReport.status === "Approved"
      ? "Approved records stay live for implementation and close-out updates, but proposal and review structure is locked."
      : "Closed records are fully locked.";

  // Search, status and change type follow the address automatically. When a link changes them while the page is open, show the register.
  const linkedSignature = [linkedSearch, linkedStatus, linkedChangeType, linkedRecent, linkedAttention].join("|");
  const lastLinkedSignature = useRef(linkedSignature);
  useEffect(() => {
    if (lastLinkedSignature.current === linkedSignature) return;
    lastLinkedSignature.current = linkedSignature;
    if (linkedSearch || linkedStatus !== "All" || linkedChangeType !== "All" || linkedRecent || linkedAttention) {
      setActiveView("register");
    }
  }, [linkedAttention, linkedChangeType, linkedRecent, linkedSearch, linkedSignature, linkedStatus, setActiveView]);

  const showMessage = useCallback((text: string, tone: NoticeTone = "neutral") => {
    setMessage(text);
    setMessageTone(tone);
  }, []);

  const loadData = useCallback(async () => {
    const [
      reportsRes,
      actionRes,
      affectedDocsRes,
      riskDocsRes,
      reviewRes,
      acceptanceRes,
      closeoutRes,
      attachmentsRes,
      peopleRes,
    ] = await Promise.all([
      supabase.from("moc_reports").select("*").order("updated_at", { ascending: false }),
      supabase.from("moc_action_plan_items").select("*").order("sort_order", { ascending: true }),
      supabase.from("moc_affected_documents").select("*").order("sort_order", { ascending: true }),
      supabase.from("moc_risk_documents").select("*").order("sort_order", { ascending: true }),
      supabase.from("moc_review_endorsement_rows").select("*").order("sort_order", { ascending: true }),
      supabase.from("moc_acceptance_rows").select("*").order("sort_order", { ascending: true }),
      supabase.from("moc_closeout_rows").select("*").order("sort_order", { ascending: true }),
      supabase.from("moc_attachments").select("*").order("uploaded_at", { ascending: false }),
      supabase.from("people").select("id,name,email,department,active").eq("active", true).order("name", { ascending: true }),
    ]);

    if (
      reportsRes.error ||
      actionRes.error ||
      affectedDocsRes.error ||
      riskDocsRes.error ||
      reviewRes.error ||
      acceptanceRes.error ||
      closeoutRes.error ||
      attachmentsRes.error
    ) {
      showMessage(
        `MOC load failed: ${
          reportsRes.error?.message ||
          actionRes.error?.message ||
          affectedDocsRes.error?.message ||
          riskDocsRes.error?.message ||
          reviewRes.error?.message ||
          acceptanceRes.error?.message ||
          closeoutRes.error?.message ||
          attachmentsRes.error?.message ||
          "Unknown error"
        }`,
        "error"
      );
      setLoading(false);
      return {
        reports: [] as MocReport[],
        actionItems: [] as MocActionPlanItem[],
        affectedDocuments: [] as MocDocumentRow[],
        riskDocuments: [] as MocDocumentRow[],
        reviewRows: [] as MocReviewRow[],
        acceptanceRows: [] as MocSignoffRow[],
        closeoutRows: [] as MocSignoffRow[],
        attachments: [] as MocAttachment[],
      };
    }

    const nextReports = ((reportsRes.data || []) as Record<string, unknown>[]).map(normaliseReport);
    const nextActionItems = ((actionRes.data || []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id || ""),
      moc_report_id: String(row.moc_report_id || ""),
      sort_order: Number(row.sort_order || 0),
      action_no: String(row.action_no || ""),
      description: String(row.description || ""),
      responsible_person: String(row.responsible_person || ""),
      target_date: String(row.target_date || ""),
      status: normaliseActionPlanStatus(String(row.status || "")),
      link_key: String(row.link_key || ""),
    }));
    const nextAffectedDocuments = ((affectedDocsRes.data || []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id || ""),
      moc_report_id: String(row.moc_report_id || ""),
      sort_order: Number(row.sort_order || 0),
      number: String(row.number || ""),
      title: String(row.title || ""),
      rev: String(row.rev || ""),
    }));
    const nextRiskDocuments = ((riskDocsRes.data || []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id || ""),
      moc_report_id: String(row.moc_report_id || ""),
      sort_order: Number(row.sort_order || 0),
      number: String(row.number || ""),
      title: String(row.title || ""),
      rev: String(row.rev || ""),
    }));
    const nextReviewRows = ((reviewRes.data || []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id || ""),
      moc_report_id: String(row.moc_report_id || ""),
      sort_order: Number(row.sort_order || 0),
      involved_party: String(row.involved_party || ""),
      approve_flag: Boolean(row.approve_flag),
      inform_flag: Boolean(row.inform_flag),
      name: String(row.name || ""),
      position: String(row.position || ""),
      approved_value: normaliseApprovedChoice(String(row.approved_value || "")),
      signature: String(row.signature || ""),
      review_date: String(row.review_date || ""),
      comments: String(row.comments || ""),
    }));
    const nextAcceptanceRows = ((acceptanceRes.data || []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id || ""),
      moc_report_id: String(row.moc_report_id || ""),
      sort_order: Number(row.sort_order || 0),
      role_label: String(row.role_label || ""),
      position: String(row.position || ""),
      name: String(row.name || ""),
      signature: String(row.signature || ""),
      signoff_date: String(row.signoff_date || ""),
      comments: String(row.comments || ""),
    }));
    const nextCloseoutRows = ((closeoutRes.data || []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id || ""),
      moc_report_id: String(row.moc_report_id || ""),
      sort_order: Number(row.sort_order || 0),
      role_label: String(row.role_label || ""),
      position: String(row.position || ""),
      name: String(row.name || ""),
      signature: String(row.signature || ""),
      signoff_date: String(row.signoff_date || ""),
      comments: String(row.comments || ""),
    }));
    const nextAttachments = ((attachmentsRes.data || []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id || ""),
      moc_report_id: String(row.moc_report_id || ""),
      file_name: String(row.file_name || ""),
      file_path: String(row.file_path || ""),
      file_size: row.file_size == null ? null : Number(row.file_size),
      content_type: row.content_type == null ? null : String(row.content_type),
      uploaded_at: String(row.uploaded_at || ""),
    }));
    const nextPeopleOptions = peopleRes.error
      ? []
      : ((peopleRes.data || []) as Record<string, unknown>[])
          .map((row) => ({
            id: String(row.id || row.name || ""),
            name: String(row.name || "").trim(),
            email: row.email == null ? null : String(row.email),
            department: row.department == null ? null : String(row.department),
            active: Boolean(row.active),
          }))
          .filter((person) => person.name);

    // Numbering series are read separately so the register still opens if the project numbering script has not been applied yet.
    const seriesWithParts = await supabase.from("moc_series").select("series_key,label,prefix,project_key,last_number,parts").order("label", { ascending: true });
    const seriesRes = seriesWithParts.error
      ? await supabase.from("moc_series").select("series_key,label,prefix,project_key,last_number").order("label", { ascending: true })
      : seriesWithParts;
    setMocSeries(
      seriesRes.error
        ? []
        : ((seriesRes.data || []) as unknown as Array<Omit<MocSeries, "parts"> & { parts?: string[] | null }>).map((row) => ({
            ...row,
            parts: Array.isArray(row.parts) ? row.parts : row.project_key === "wadden-sea" ? LEGACY_WADDEN_SEA_PARTS : [],
          }))
    );

    setReports(nextReports);
    setActionPlanItems(nextActionItems);
    setAffectedDocuments(nextAffectedDocuments);
    setRiskDocuments(nextRiskDocuments);
    setReviewRows(nextReviewRows);
    setAcceptanceRows(nextAcceptanceRows);
    setCloseoutRows(nextCloseoutRows);
    setAttachments(nextAttachments);
    setPeopleOptions(nextPeopleOptions);
    setRefreshStamp(new Date().toLocaleString("en-GB"));
    showMessage("MOC register loaded.");
    setLoading(false);

    return {
      reports: nextReports,
      actionItems: nextActionItems,
      affectedDocuments: nextAffectedDocuments,
      riskDocuments: nextRiskDocuments,
      reviewRows: nextReviewRows,
      acceptanceRows: nextAcceptanceRows,
      closeoutRows: nextCloseoutRows,
      attachments: nextAttachments,
    };
  }, [showMessage]);

  useEffect(() => {
    let cancelled = false;

    async function initialise() {
      await loadData();
      if (cancelled) return;
    }

    void initialise();

    return () => {
      cancelled = true;
    };
  }, [loadData]);

  // Re-open the record named in ?selected= once the register has loaded (for example after pressing Back).
  useEffect(() => {
    if (!urlReportId || selectedReportId || reports.length === 0) return;
    if (reports.some((report) => report.id === urlReportId)) openBundle(urlReportId);
    else setUrlReportId("");
  }, [reports, urlReportId, selectedReportId]);

  function getBundleFromData(
    reportId: string,
    source?: {
      reports: MocReport[];
      actionItems: MocActionPlanItem[];
      affectedDocuments: MocDocumentRow[];
      riskDocuments: MocDocumentRow[];
      reviewRows: MocReviewRow[];
      acceptanceRows: MocSignoffRow[];
      closeoutRows: MocSignoffRow[];
    }
  ): MocBundle | null {
    const active = source || {
      reports,
      actionItems: actionPlanItems,
      affectedDocuments,
      riskDocuments,
      reviewRows,
      acceptanceRows,
      closeoutRows,
    };

    const report = active.reports.find((item) => item.id === reportId);
    if (!report) return null;

    return {
      report,
      actionItems: syncActionOrders(sortByOrder(active.actionItems.filter((item) => item.moc_report_id === reportId))),
      affectedDocuments: syncSimpleOrders(
        sortByOrder(active.affectedDocuments.filter((item) => item.moc_report_id === reportId))
      ),
      riskDocuments: syncSimpleOrders(
        sortByOrder(active.riskDocuments.filter((item) => item.moc_report_id === reportId))
      ),
      reviewRows: syncSimpleOrders(sortByOrder(active.reviewRows.filter((item) => item.moc_report_id === reportId))),
      acceptanceRows: syncSimpleOrders(
        sortByOrder(active.acceptanceRows.filter((item) => item.moc_report_id === reportId))
      ),
      closeoutRows: syncSimpleOrders(sortByOrder(active.closeoutRows.filter((item) => item.moc_report_id === reportId))),
    };
  }

  function openBundle(
    reportId: string,
    source?: {
      reports: MocReport[];
      actionItems: MocActionPlanItem[];
      affectedDocuments: MocDocumentRow[];
      riskDocuments: MocDocumentRow[];
      reviewRows: MocReviewRow[];
      acceptanceRows: MocSignoffRow[];
      closeoutRows: MocSignoffRow[];
    }
  ) {
    const bundle = getBundleFromData(reportId, source);
    if (!bundle) return;

    setSelectedReportId(reportId);
    setUrlReportId(reportId);
    setDetailReport(bundle.report);
    setDetailActionItems(bundle.actionItems.length ? bundle.actionItems : [createActionItem(0)]);
    setDetailAffectedDocuments(bundle.affectedDocuments.length ? bundle.affectedDocuments : [createDocumentRow(0)]);
    setDetailRiskDocuments(bundle.riskDocuments.length ? bundle.riskDocuments : [createDocumentRow(0)]);
    setDetailReviewRows(bundle.reviewRows.length ? bundle.reviewRows : createReviewRows());
    setDetailAcceptanceRows(
      bundle.acceptanceRows.length ? bundle.acceptanceRows : createSignoffRows(defaultAcceptanceRoles)
    );
    setDetailCloseoutRows(
      bundle.closeoutRows.length ? bundle.closeoutRows : createSignoffRows(defaultCloseoutRoles)
    );
    void loadSignoffRequests(reportId);
    void loadActionAttachments(bundle.actionItems.map((item) => item.link_key).filter(Boolean));
  }

  async function loadActionAttachments(linkKeys: string[]) {
    if (!linkKeys.length) {
      setActionAttachments([]);
      return;
    }
    const { data, error } = await supabase
      .from("moc_action_attachments")
      .select("*")
      .in("action_item_link_key", linkKeys)
      .order("uploaded_at", { ascending: false });
    if (error) return;
    const rows = ((data || []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id || ""),
      action_item_link_key: String(row.action_item_link_key || ""),
      file_name: String(row.file_name || ""),
      file_path: String(row.file_path || ""),
      file_size: row.file_size == null ? null : Number(row.file_size),
      content_type: row.content_type == null ? null : String(row.content_type),
      uploaded_at: String(row.uploaded_at || ""),
    }));
    setActionAttachments(rows);
  }

  async function uploadActionAttachment(linkKey: string, files: FileList | null) {
    if (!requireEditPermission("Uploading action attachments")) return;
    if (!files?.length) return;
    if (!linkKey) {
      showMessage("Save the MOC first, then upload attachments to this action.", "warning");
      return;
    }

    setUploadingActionAttachmentKey(linkKey);
    try {
      const uploadedPaths: string[] = [];
      const metadataRows: Array<{
        action_item_link_key: string;
        file_name: string;
        file_path: string;
        file_size: number;
        content_type: string;
      }> = [];

      for (const file of Array.from(files)) {
        const safeName = sanitizeFileName(file.name);
        const filePath = `MOC_ACTION/${linkKey}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;

        const { error: uploadError } = await supabase.storage
          .from(MOC_ATTACHMENT_BUCKET)
          .upload(filePath, file, { contentType: uploadContentType(file), cacheControl: "3600", upsert: false });
        if (uploadError) throw new Error(uploadError.message);

        uploadedPaths.push(filePath);
        metadataRows.push({
          action_item_link_key: linkKey,
          file_name: file.name,
          file_path: filePath,
          file_size: file.size,
          content_type: file.type || "application/octet-stream",
        });
      }

      const { error: metadataError } = await supabase.from("moc_action_attachments").insert(metadataRows);
      if (metadataError) {
        await supabase.storage.from(MOC_ATTACHMENT_BUCKET).remove(uploadedPaths);
        throw new Error(metadataError.message);
      }

      await loadActionAttachments(detailActionItems.map((item) => item.link_key).filter(Boolean));
      showMessage(
        metadataRows.length === 1 ? `Uploaded "${metadataRows[0].file_name}".` : `Uploaded ${metadataRows.length} attachments.`,
        "success"
      );
    } catch (error) {
      showMessage(`Attachment upload failed: ${getErrorMessage(error)}`, "error");
    } finally {
      setUploadingActionAttachmentKey("");
    }
  }

  async function openActionAttachment(file: MocActionAttachment) {
    setActionAttachmentActionId(file.id);
    try {
      const { data, error } = await supabase.storage
        .from(MOC_ATTACHMENT_BUCKET)
        .createSignedUrl(file.file_path, 60 * 60 * 24 * 180);
      if (error || !data?.signedUrl) throw new Error(error?.message || "Could not create file link.");
      openFileUrl(data.signedUrl);
    } catch (error) {
      showMessage(`Could not open attachment: ${getErrorMessage(error)}`, "error");
    } finally {
      setActionAttachmentActionId("");
    }
  }

  async function removeActionAttachment(file: MocActionAttachment) {
    if (!requireEditPermission("Removing action attachments")) return;
    if (!window.confirm(`Remove attachment "${file.file_name}"?`)) return;

    setActionAttachmentActionId(file.id);
    try {
      const { error: storageError } = await supabase.storage.from(MOC_ATTACHMENT_BUCKET).remove([file.file_path]);
      if (storageError) throw new Error(storageError.message);

      const { error: metadataError } = await supabase.from("moc_action_attachments").delete().eq("id", file.id);
      if (metadataError) throw new Error(metadataError.message);

      await loadActionAttachments(detailActionItems.map((item) => item.link_key).filter(Boolean));
      showMessage(`Removed "${file.file_name}".`, "success");
    } catch (error) {
      showMessage(`Could not remove attachment: ${getErrorMessage(error)}`, "error");
    } finally {
      setActionAttachmentActionId("");
    }
  }

  async function loadSignoffRequests(reportId: string) {
    if (!reportId) {
      setSignoffRequests([]);
      return;
    }
    const { data, error } = await supabase
      .from("moc_signoff_requests")
      .select("*")
      .eq("moc_report_id", reportId)
      .order("created_at", { ascending: false });
    if (error) return;
    const rows = ((data || []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id || ""),
      moc_report_id: String(row.moc_report_id || ""),
      target_table: String(row.target_table || "") as MocSignoffTargetTable,
      sort_order: Number(row.sort_order || 0),
      row_label: String(row.row_label || ""),
      recipient_name: String(row.recipient_name || ""),
      recipient_email: String(row.recipient_email || ""),
      status: String(row.status || "Pending") as MocSignoffStatus,
      decision_name: String(row.decision_name || ""),
      decision_note: String(row.decision_note || ""),
      decided_at: String(row.decided_at || ""),
    }));
    setSignoffRequests(rows);
  }

  async function sendSignoffRequest(
    targetTable: MocSignoffTargetTable,
    sortOrder: number,
    rowLabel: string,
    recipientName: string,
    mode: "decision" | "inform" = "decision",
    skipSave = false,
    fullPdfBase64: string | null = null
  ) {
    if (!requireEditPermission("Sending MOC sign-off")) return;
    if (!selectedReportId) return;
    const trimmedName = recipientName.trim();
    if (!trimmedName) {
      showMessage("Select a name before sending for sign-off.", "warning");
      return;
    }
    const recipientEmail = resolvePersonEmail(trimmedName);
    if (!recipientEmail) {
      showMessage(`No email on file for ${trimmedName}. Add one on the People record first.`, "warning");
      return;
    }

    const key = `${targetTable}:${sortOrder}`;
    setSendingSignoffKey(key);
    try {
      if (!skipSave) await saveSelectedMoc();
      // The reviewer gets the full MOC report (risk, hazards, cost, schedule, documents), not only the short summary.
      const attachPdf = fullPdfBase64 ?? (await generatePdfFor(selectedReportId, true, "base64").catch(() => null));
      const response = await fetch("/api/moc-signoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mocReportId: selectedReportId,
          targetTable,
          sortOrder,
          rowLabel,
          recipientName: trimmedName,
          recipientEmail,
          mode,
          // Very large reports fall back to the short summary rather than exceed the request limit.
          fullPdfBase64: attachPdf && attachPdf.length < 3_500_000 ? attachPdf : null,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Unable to send the sign-off request.");
      await loadSignoffRequests(selectedReportId);
      if (!skipSave) {
        const refreshed = await loadData();
        openBundle(selectedReportId, refreshed);
      }
      showMessage(
        mode === "inform" ? `Informed ${trimmedName} by email.` : `Sign-off requested from ${trimmedName}.`,
        "success"
      );
    } catch (error) {
      showMessage(getErrorMessage(error), "error");
    } finally {
      setSendingSignoffKey("");
    }
  }

  // Emails every review row that has Approve or Inform ticked and a person chosen, and has not been sent yet.
  async function sendAllReviewSignoffs() {
    if (!requireEditPermission("Sending MOC sign-off")) return;
    const targets = detailReviewRows
      .map((row, index) => ({ row, index }))
      .filter(({ row, index }) => (row.approve_flag || row.inform_flag) && row.name.trim() && !signoffRequestFor("moc_review_endorsement_rows", index));
    if (!targets.length) {
      showMessage("Nothing left to send. Tick Approve or Inform and choose a person on each row first; rows already sent are skipped.", "warning");
      return;
    }
    const summary = targets.map(({ row }) => `${row.involved_party || "Reviewer"}: ${row.name} (${row.approve_flag ? "sign-off" : "information"})`).join("\n");
    if (!window.confirm(`Send ${targets.length} email${targets.length === 1 ? "" : "s"} now?\n\n${summary}`)) return;
    try {
      await saveSelectedMoc();
      const sharedPdf = selectedReportId ? await generatePdfFor(selectedReportId, true, "base64").catch(() => null) : null;
      for (const { row, index } of targets) {
        await sendSignoffRequest(
          "moc_review_endorsement_rows",
          index,
          row.involved_party || `Review row ${index + 1}`,
          row.name,
          row.approve_flag ? "decision" : "inform",
          true,
          sharedPdf
        );
      }
      const refreshedAfterBulk = await loadData();
      openBundle(selectedReportId, refreshedAfterBulk);
    } catch (error) {
      showMessage(getErrorMessage(error), "error");
    }
  }

  function hideDetailPanel() {
    setSelectedReportId("");
    setUrlReportId("");
    setDetailReport(createEmptyReport());
    setDetailActionItems([createActionItem(0)]);
    setDetailAffectedDocuments([createDocumentRow(0)]);
    setDetailRiskDocuments([createDocumentRow(0)]);
    setDetailReviewRows(createReviewRows());
    setDetailAcceptanceRows(createSignoffRows(defaultAcceptanceRoles));
    setDetailCloseoutRows(createSignoffRows(defaultCloseoutRoles));
    setSignoffRequests([]);
    setActionAttachments([]);
  }

  function switchMocWorkspaceView(view: MocWorkspaceView) {
    setActiveView(view);
  }

  function applyMocDashboardFilter(next: {
    status?: "All" | "Active" | MocStatus;
    changeType?: "All" | ChangeType;
    view?: MocViewFilter;
  }) {
    if (next.status !== undefined) setStatusFilter(next.status);
    if (next.changeType !== undefined) setChangeTypeFilter(next.changeType);
    if (next.view !== undefined) setViewFilter(next.view);
    setActiveView("register");
  }

  function buildCurrentDetailBundle(): PersistableMocBundle {
    return {
      report: detailReport,
      actionItems: syncActionOrders(detailActionItems),
      affectedDocuments: syncSimpleOrders(detailAffectedDocuments),
      riskDocuments: syncSimpleOrders(detailRiskDocuments),
      reviewRows: syncSimpleOrders(detailReviewRows),
      acceptanceRows: syncSimpleOrders(detailAcceptanceRows),
      closeoutRows: syncSimpleOrders(detailCloseoutRows),
    };
  }

  async function replaceChildRows<T extends { sort_order: number }>(
    table: string,
    reportId: string,
    rows: T[],
    mapper: (row: T, index: number) => Record<string, unknown>
  ) {
    const deleteRes = await supabase.from(table).delete().eq("moc_report_id", reportId);
    if (deleteRes.error) throw new Error(deleteRes.error.message);

    if (!rows.length) return;

    const insertRes = await supabase
      .from(table)
      .insert(rows.map((row, index) => ({ ...mapper(row, index), moc_report_id: reportId, sort_order: index })));

    if (insertRes.error) throw new Error(insertRes.error.message);
  }

  async function persistChildTables(reportId: string, bundle: PersistableMocBundle) {
    const steps = [
      {
        label: "Action Plan",
        run: () =>
          replaceChildRows("moc_action_plan_items", reportId, bundle.actionItems, (row) => ({
            action_no: row.action_no,
            description: row.description,
            responsible_person: row.responsible_person,
            target_date: row.target_date || null,
            status: row.status,
            link_key: row.link_key || crypto.randomUUID(),
          })),
      },
      {
        label: "Affected Documentation",
        run: () =>
          replaceChildRows("moc_affected_documents", reportId, bundle.affectedDocuments, (row) => ({
            number: row.number,
            title: row.title,
            rev: row.rev,
          })),
      },
      {
        label: "Risk Documents",
        run: () =>
          replaceChildRows("moc_risk_documents", reportId, bundle.riskDocuments, (row) => ({
            number: row.number,
            title: row.title,
            rev: row.rev,
          })),
      },
      {
        label: "Review & Endorsement",
        run: () =>
          replaceChildRows("moc_review_endorsement_rows", reportId, bundle.reviewRows, (row) => ({
            involved_party: row.involved_party,
            approve_flag: row.approve_flag,
            inform_flag: row.inform_flag,
            name: row.name,
            position: row.position,
            approved_value: row.approved_value,
            signature: row.signature,
            review_date: row.review_date || null,
            comments: row.comments,
          })),
      },
      {
        label: "Acceptance",
        run: () =>
          replaceChildRows("moc_acceptance_rows", reportId, bundle.acceptanceRows, (row) => ({
            role_label: row.role_label,
            position: row.position,
            name: row.name,
            signature: row.signature,
            signoff_date: row.signoff_date || null,
            comments: row.comments,
          })),
      },
      {
        label: "Close-Out",
        run: () =>
          replaceChildRows("moc_closeout_rows", reportId, bundle.closeoutRows, (row) => ({
            role_label: row.role_label,
            position: row.position,
            name: row.name,
            signature: row.signature,
            signoff_date: row.signoff_date || null,
            comments: row.comments,
          })),
      },
    ];

    for (const step of steps) {
      try {
        await step.run();
      } catch (error) {
        console.error(`[MOC] Failed saving ${step.label} for ${reportId}`, error);
        throw new Error(`Child save failed in ${step.label}: ${getErrorMessage(error)}`);
      }
    }
  }

  async function restoreBundle(bundle: MocBundle) {
    const restoreParent = await supabase.from("moc_reports").update(buildParentPayload(bundle.report)).eq("id", bundle.report.id);
    if (restoreParent.error) {
      throw new Error(`Parent restore failed: ${restoreParent.error.message}`);
    }

    await persistChildTables(bundle.report.id, {
      report: bundle.report,
      actionItems: syncActionOrders(bundle.actionItems),
      affectedDocuments: syncSimpleOrders(bundle.affectedDocuments),
      riskDocuments: syncSimpleOrders(bundle.riskDocuments),
      reviewRows: syncSimpleOrders(bundle.reviewRows),
      acceptanceRows: syncSimpleOrders(bundle.acceptanceRows),
      closeoutRows: syncSimpleOrders(bundle.closeoutRows),
    });
  }

  async function createMoc() {
    if (!requireCreatePermission("Creating MOCs")) return;

    setSaving(true);
    try {
      if (!starterSeries) {
        throw new Error("MOC numbering is not set up yet. Apply scripts/sql/moc_project_series.sql in Supabase.");
      }
      if (starterSeries.project_key && starterParts.length && !starterForm.applies_to.length) {
        throw new Error(`Choose which parts of ${starterSeries.label} this MOC applies to (${starterParts.join(", ")} or All).`);
      }
      const newReport: MocReport = {
        ...createEmptyReport(),
        moc_report_no: "",
        moc_report_title: starterForm.moc_report_title,
        project_worksite_address: starterForm.project_worksite_address || (starterSeries.project_key ? starterSeries.label : ""),
        moc_coordinator_name: starterForm.moc_coordinator_name,
        responsible_manager_name: starterForm.responsible_manager_name,
        change_type: starterForm.change_type,
        status: "Draft",
        applies_to: starterForm.applies_to,
        series_key: starterSeries.series_key,
        project_key: starterSeries.project_key || "",
      };

      // The number in moc_report_no is a placeholder: the database trigger replaces it with the next number in the series.
      const insertRes = await supabase
        .from("moc_reports")
        .insert({
          ...buildParentPayload(newReport, `pending-${crypto.randomUUID()}`),
          series_key: starterSeries.series_key,
          project_key: starterSeries.project_key,
          created_at: new Date().toISOString(),
        })
        .select("id,moc_report_no")
        .single();

      if (insertRes.error || !insertRes.data?.id) {
        throw new Error(insertRes.error?.message || "Create MOC failed");
      }

      const reportId = String(insertRes.data.id);
      const nextNumber = String(insertRes.data.moc_report_no || nextMocNumber);
      newReport.moc_report_no = nextNumber;
      const initialBundle: PersistableMocBundle = {
        report: newReport,
        actionItems: [createActionItem(0)],
        affectedDocuments: [createDocumentRow(0)],
        riskDocuments: [createDocumentRow(0)],
        reviewRows: createReviewRows(),
        acceptanceRows: createSignoffRows(defaultAcceptanceRoles),
        closeoutRows: createSignoffRows(defaultCloseoutRoles),
      };

      try {
        await persistChildTables(reportId, initialBundle);
      } catch (error) {
        const rollbackRes = await supabase.from("moc_reports").delete().eq("id", reportId);
        if (rollbackRes.error) {
          console.error(`[MOC] Failed rolling back created parent ${reportId}`, rollbackRes.error);
          showMessage(
            `Partial failure while creating ${nextNumber}. Parent record could not be rolled back after a child save failed: ${getErrorMessage(
              error
            )}`,
            "warning"
          );
          return;
        }

        throw error;
      }

      const loaded = await loadData();
      openBundle(reportId, loaded);
      setStarterForm(createStarterForm());
      showMessage(`Created MOC ${nextNumber}.`, "success");
    } catch (error) {
      showMessage(getErrorMessage(error), "error");
    } finally {
      setSaving(false);
    }
  }

  async function withLatestSignoffDecisions(reportId: string, bundle: PersistableMocBundle) {
    // Review/acceptance/closeout rows are deleted and re-inserted on every save
    // (see replaceChildRows), but an emailed sign-off decision can land in the
    // DB between page loads. Overlay the decision-owned fields with the
    // current DB values so a stale in-memory save can't silently revert a
    // decision that was just recorded via the emailed sign-off link.
    const [reviewRes, acceptanceRes, closeoutRes] = await Promise.all([
      supabase
        .from("moc_review_endorsement_rows")
        .select("sort_order,approved_value,signature,review_date,comments")
        .eq("moc_report_id", reportId),
      supabase.from("moc_acceptance_rows").select("sort_order,signature,signoff_date,comments").eq("moc_report_id", reportId),
      supabase.from("moc_closeout_rows").select("sort_order,signature,signoff_date,comments").eq("moc_report_id", reportId),
    ]);

    const toMap = (rows: Record<string, unknown>[] | null) => {
      const map = new Map<number, Record<string, unknown>>();
      (rows || []).forEach((row) => map.set(Number(row.sort_order || 0), row));
      return map;
    };
    const reviewMap = toMap(reviewRes.data as Record<string, unknown>[] | null);
    const acceptanceMap = toMap(acceptanceRes.data as Record<string, unknown>[] | null);
    const closeoutMap = toMap(closeoutRes.data as Record<string, unknown>[] | null);

    return {
      ...bundle,
      reviewRows: bundle.reviewRows.map((row, index) => {
        const latest = reviewMap.get(index);
        if (!latest) return row;
        return {
          ...row,
          approved_value: normaliseApprovedChoice(String(latest.approved_value || "")),
          signature: String(latest.signature || ""),
          review_date: String(latest.review_date || ""),
          comments: String(latest.comments || ""),
        };
      }),
      acceptanceRows: bundle.acceptanceRows.map((row, index) => {
        const latest = acceptanceMap.get(index);
        if (!latest) return row;
        return {
          ...row,
          signature: String(latest.signature || ""),
          signoff_date: String(latest.signoff_date || ""),
          comments: String(latest.comments || ""),
        };
      }),
      closeoutRows: bundle.closeoutRows.map((row, index) => {
        const latest = closeoutMap.get(index);
        if (!latest) return row;
        return {
          ...row,
          signature: String(latest.signature || ""),
          signoff_date: String(latest.signoff_date || ""),
          comments: String(latest.comments || ""),
        };
      }),
    };
  }

  function departmentForResponsiblePerson(name: string): string {
    const target = name.trim().toLowerCase();
    const match = target ? peopleOptions.find((person) => person.name.trim().toLowerCase() === target) : undefined;
    return match?.department?.trim() || "HSEQ";
  }

  async function syncMocActionsToCentralActions(report: MocReport, actionItems: MocActionPlanItem[]) {
    const relevant = actionItems.filter((item) => item.description.trim() && item.link_key);
    const relevantKeys = new Set(relevant.map((item) => item.link_key));

    const [linkedRes, numbersRes, userRes] = await Promise.all([
      supabase.from("actions").select("id,linked_moc_action_key").eq("linked_moc_id", report.id),
      supabase.from("actions").select("action_number"),
      supabase.auth.getUser(),
    ]);
    if (linkedRes.error) throw new Error(linkedRes.error.message);
    if (numbersRes.error) throw new Error(numbersRes.error.message);
    const currentUserEmail = userRes.data.user?.email?.trim().toLowerCase() || null;

    const existingByKey = new Map(
      ((linkedRes.data || []) as { id: string; linked_moc_action_key: string | null }[])
        .filter((row) => row.linked_moc_action_key)
        .map((row) => [String(row.linked_moc_action_key), row.id])
    );

    const usedNumbers = new Set(
      ((numbersRes.data || []) as { action_number: string | null }[])
        .map((row) => extractCentralActionNumber(row.action_number))
        .filter((num): num is number => num !== null && num > 0)
    );

    const toCreate = relevant.filter((item) => !existingByKey.has(item.link_key));
    const toUpdate = relevant.filter((item) => existingByKey.has(item.link_key));
    const newNumbers = nextAvailableCentralActionNumbers(usedNumbers, toCreate.length);

    if (toCreate.length) {
      const inserts = toCreate.map((item, index) => ({
        action_number: newNumbers[index],
        title: item.description.trim() || `MOC Action ${item.action_no}`,
        description: item.description.trim() || null,
        department: departmentForResponsiblePerson(item.responsible_person),
        project: report.project_worksite_address || null,
        owner: item.responsible_person.trim() || null,
        priority: "Medium",
        status: mapMocActionStatusToCentralStatus(item.status),
        due_date: item.target_date || null,
        source: "MOC",
        raised_by_email: currentUserEmail,
        linked_moc_id: report.id,
        linked_moc_number: report.moc_report_no,
        linked_moc_action_key: item.link_key,
      }));
      const { error } = await supabase.from("actions").insert(inserts);
      if (error) throw new Error(error.message);
    }

    if (toUpdate.length) {
      const updateResults = await Promise.all(
        toUpdate.map((item) =>
          supabase
            .from("actions")
            .update({
              title: item.description.trim() || `MOC Action ${item.action_no}`,
              description: item.description.trim() || null,
              department: departmentForResponsiblePerson(item.responsible_person),
              owner: item.responsible_person.trim() || null,
              status: mapMocActionStatusToCentralStatus(item.status),
              due_date: item.target_date || null,
              linked_moc_number: report.moc_report_no,
            })
            .eq("id", existingByKey.get(item.link_key))
        )
      );
      const updateError = updateResults.find((result) => result.error)?.error;
      if (updateError) throw new Error(updateError.message);
    }

    const staleIds = ((linkedRes.data || []) as { id: string; linked_moc_action_key: string | null }[])
      .filter((row) => row.linked_moc_action_key && !relevantKeys.has(row.linked_moc_action_key))
      .map((row) => row.id);
    if (staleIds.length) {
      const { error } = await supabase.from("actions").delete().in("id", staleIds);
      if (error) throw new Error(error.message);
    }
  }

  async function saveSelectedMoc() {
    if (!selectedReportId) return;
    if (!requireEditPermission("Saving MOCs")) return;
    if (detailReport.status === "Closed") {
      showMessage("Closed MOCs are locked and cannot be edited.", "warning");
      return;
    }
    setSaving(true);
    const previousBundle = getBundleFromData(selectedReportId);
    try {
      const latestStatusRes = await supabase.from("moc_reports").select("status").eq("id", selectedReportId).maybeSingle();
      const latestStatus = (latestStatusRes.data?.status as MocStatus | undefined) || detailReport.status;
      const updateRes = await supabase
        .from("moc_reports")
        .update({ ...buildParentPayload(detailReport), status: latestStatus })
        .eq("id", selectedReportId);

      if (updateRes.error) {
        throw new Error(updateRes.error.message);
      }

      const mergedBundle = await withLatestSignoffDecisions(selectedReportId, buildCurrentDetailBundle());
      await persistChildTables(selectedReportId, mergedBundle);

      const loaded = await loadData();
      openBundle(selectedReportId, loaded);

      try {
        await syncMocActionsToCentralActions(
          detailReport,
          loaded.actionItems.filter((item) => item.moc_report_id === selectedReportId)
        );
      } catch (syncError) {
        showMessage(
          `Saved ${detailReport.moc_report_no}, but linking actions to Action Management failed: ${getErrorMessage(
            syncError
          )}`,
          "warning"
        );
        return;
      }

      showMessage(`Saved ${detailReport.moc_report_no}.`, "success");
    } catch (error) {
      if (previousBundle) {
        try {
          await restoreBundle(previousBundle);
          await loadData();
          openBundle(selectedReportId);
          showMessage(
            `Partial failure while saving ${detailReport.moc_report_no}. Previous saved data was restored. ${getErrorMessage(
              error
            )}`,
            "warning"
          );
        } catch (restoreError) {
          console.error(`[MOC] Failed restoring previous bundle for ${selectedReportId}`, restoreError);
          showMessage(
            `Partial failure while saving ${detailReport.moc_report_no}. Restore also failed: ${getErrorMessage(
              restoreError
            )}`,
            "warning"
          );
        }
      } else {
        showMessage(getErrorMessage(error), "error");
      }
    } finally {
      setSaving(false);
    }
  }

  async function progressSelectedMoc(nextStatus: MocStatus) {
    if (!selectedReportId) return;
    if (!requireEditPermission("Progressing MOC workflow")) return;

    const allowedNext = getNextWorkflowStatus(detailReport.status);
    if (allowedNext !== nextStatus) {
      showMessage(`Status cannot move directly from ${detailReport.status} to ${nextStatus}.`, "warning");
      return;
    }
    if (nextStatus === "Approved") {
      const rejectedBy = detailReviewRows.filter((row) => row.approve_flag && row.approved_value === "No").map((row) => row.involved_party || row.name);
      if (rejectedBy.length) {
        showMessage(`${detailReport.moc_report_no} cannot be approved while ${rejectedBy.join(", ")} has rejected it. Resolve the rejection first.`, "warning");
        return;
      }
    }

    setSaving(true);
    const previousBundle = getBundleFromData(selectedReportId);
    const nextReport = { ...detailReport, status: nextStatus };
    const nextBundle = {
      ...buildCurrentDetailBundle(),
      report: nextReport,
    };
    try {
      const updateRes = await supabase
        .from("moc_reports")
        .update(buildParentPayload(nextReport))
        .eq("id", selectedReportId);

      if (updateRes.error) {
        throw new Error(updateRes.error.message);
      }

      const mergedBundle = await withLatestSignoffDecisions(selectedReportId, nextBundle);
      await persistChildTables(selectedReportId, mergedBundle);

      const loaded = await loadData();
      openBundle(selectedReportId, loaded);

      try {
        await syncMocActionsToCentralActions(
          nextReport,
          loaded.actionItems.filter((item) => item.moc_report_id === selectedReportId)
        );
      } catch (syncError) {
        showMessage(
          `${detailReport.moc_report_no} moved to ${nextStatus}, but linking actions to Action Management failed: ${getErrorMessage(
            syncError
          )}`,
          "warning"
        );
        return;
      }

      showMessage(`${detailReport.moc_report_no} moved to ${nextStatus}.`, "success");
    } catch (error) {
      if (previousBundle) {
        try {
          await restoreBundle(previousBundle);
          await loadData();
          openBundle(selectedReportId);
          showMessage(
            `Partial failure while saving ${detailReport.moc_report_no}. Previous saved data was restored. ${getErrorMessage(
              error
            )}`,
            "warning"
          );
        } catch (restoreError) {
          console.error(`[MOC] Failed restoring previous bundle for ${selectedReportId}`, restoreError);
          showMessage(
            `Partial failure while saving ${detailReport.moc_report_no}. Restore also failed: ${getErrorMessage(
              restoreError
            )}`,
            "warning"
          );
        }
      } else {
        showMessage(getErrorMessage(error), "error");
      }
    } finally {
      setSaving(false);
    }
  }

  async function deleteSelectedMoc() {
    if (!selectedReportId) return;
    if (!requireEditPermission("Deleting MOCs")) return;
    if (!window.confirm(`Delete ${detailReport.moc_report_no}?`)) return;

    setSaving(true);
    try {
      const deleteRes = await supabase.from("moc_reports").delete().eq("id", selectedReportId);
      if (deleteRes.error) throw new Error(deleteRes.error.message);
      setSelectedReportId("");
      setUrlReportId("");
      setDetailReport(createEmptyReport());
      setDetailActionItems([createActionItem(0)]);
      setDetailAffectedDocuments([createDocumentRow(0)]);
      setDetailRiskDocuments([createDocumentRow(0)]);
      setDetailReviewRows(createReviewRows());
      setDetailAcceptanceRows(createSignoffRows(defaultAcceptanceRoles));
      setDetailCloseoutRows(createSignoffRows(defaultCloseoutRoles));
      await loadData();
      showMessage("MOC deleted.", "success");
    } catch (error) {
      showMessage(getErrorMessage(error), "error");
    } finally {
      setSaving(false);
    }
  }

  function updateDetailField<K extends keyof MocReport>(key: K, value: MocReport[K]) {
    setDetailReport((prev) => ({ ...prev, [key]: value }));
  }

  function toggleImpactField(
    key:
      | "impact_health_safety"
      | "impact_environment"
      | "impact_quality"
      | "impact_scm"
      | "impact_schedule"
      | "impact_equipment"
      | "impact_fabrication_opps"
      | "impact_engineering"
      | "impact_marine_operations"
      | "impact_organization"
      | "impact_regulatory"
      | "impact_documentation"
      | "impact_reputation"
      | "impact_simops"
      | "impact_other"
  ) {
    setDetailReport((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function addActionRow() {
    setDetailActionItems((prev) => [...syncActionOrders(prev), createActionItem(prev.length)]);
  }

  function updateActionRow(index: number, key: keyof MocActionPlanItem, value: string | number) {
    setDetailActionItems((prev) =>
      syncActionOrders(
        prev.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row))
      )
    );
  }

  // Paste rows copied from Excel (tab-separated: Action, Owner, Target, Status) into the action table.
  function pasteActionRows(index: number, event: ReactClipboardEvent<HTMLTextAreaElement>) {
    const pasted = event.clipboardData.getData("text");
    if (!pasted.includes("\n") && !pasted.includes("\t")) return;
    if (!canEditImplementationStructure) return;
    event.preventDefault();
    const lines = pasted.split(/\r?\n/).filter((line) => line.trim());
    const parseTarget = (value: string | undefined) => {
      const text = (value || "").trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
      const match = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
      if (!match) return "";
      return `${match[3].length === 2 ? `20${match[3]}` : match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
    };
    setDetailActionItems((prev) => {
      const next = [...prev];
      lines.forEach((line, offset) => {
        const cells = line.split("\t");
        const target = index + offset;
        const current = next[target] || createActionItem(target);
        next[target] = {
          ...current,
          description: (cells[0] || "").trim() || current.description,
          responsible_person: cells.length > 1 ? (cells[1] || "").trim() : current.responsible_person,
          target_date: parseTarget(cells[2]) || current.target_date,
          status: cells[3] && actionPlanStatusOptions.some((option) => option.toLowerCase() === cells[3].trim().toLowerCase())
            ? actionPlanStatusOptions.find((option) => option.toLowerCase() === cells[3].trim().toLowerCase())!
            : current.status,
        };
      });
      return syncActionOrders(next);
    });
  }

  function removeActionRow(index: number) {
    setDetailActionItems((prev) => syncActionOrders(prev.filter((_, rowIndex) => rowIndex !== index)));
  }

  function moveActionRow(index: number, direction: -1 | 1) {
    setDetailActionItems((prev) => syncActionOrders(moveArrayItem(prev, index, direction)));
  }

  function addAffectedDocumentRow() {
    setDetailAffectedDocuments((prev) => [...syncSimpleOrders(prev), createDocumentRow(prev.length)]);
  }

  function updateAffectedDocumentRow(index: number, key: keyof MocDocumentRow, value: string) {
    setDetailAffectedDocuments((prev) =>
      syncSimpleOrders(prev.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)))
    );
  }

  function removeAffectedDocumentRow(index: number) {
    setDetailAffectedDocuments((prev) => syncSimpleOrders(prev.filter((_, rowIndex) => rowIndex !== index)));
  }

  function moveAffectedDocumentRow(index: number, direction: -1 | 1) {
    setDetailAffectedDocuments((prev) => syncSimpleOrders(moveArrayItem(prev, index, direction)));
  }

  function addRiskDocumentRow() {
    setDetailRiskDocuments((prev) => [...syncSimpleOrders(prev), createDocumentRow(prev.length)]);
  }

  function updateRiskDocumentRow(index: number, key: keyof MocDocumentRow, value: string) {
    setDetailRiskDocuments((prev) =>
      syncSimpleOrders(prev.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)))
    );
  }

  function removeRiskDocumentRow(index: number) {
    setDetailRiskDocuments((prev) => syncSimpleOrders(prev.filter((_, rowIndex) => rowIndex !== index)));
  }

  function moveRiskDocumentRow(index: number, direction: -1 | 1) {
    setDetailRiskDocuments((prev) => syncSimpleOrders(moveArrayItem(prev, index, direction)));
  }

  function addReviewRow() {
    setDetailReviewRows((prev) => [
      ...syncSimpleOrders(prev),
      {
        id: "",
        moc_report_id: "",
        sort_order: prev.length,
        involved_party: "",
        approve_flag: false,
        inform_flag: false,
        name: "",
        position: "",
        approved_value: "",
        signature: "",
        review_date: "",
        comments: "",
      },
    ]);
  }

  function updateReviewRow(
    index: number,
    key: keyof MocReviewRow,
    value: string | boolean | number
  ) {
    setDetailReviewRows((prev) =>
      syncSimpleOrders(prev.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)))
    );
  }

  function removeReviewRow(index: number) {
    setDetailReviewRows((prev) => syncSimpleOrders(prev.filter((_, rowIndex) => rowIndex !== index)));
  }

  function moveReviewRow(index: number, direction: -1 | 1) {
    setDetailReviewRows((prev) => syncSimpleOrders(moveArrayItem(prev, index, direction)));
  }

  function addAcceptanceRow() {
    setDetailAcceptanceRows((prev) => [
      ...syncSimpleOrders(prev),
      { id: "", moc_report_id: "", sort_order: prev.length, role_label: "", position: "", name: "", signature: "", signoff_date: "", comments: "" },
    ]);
  }

  function updateAcceptanceRow(index: number, key: keyof MocSignoffRow, value: string | number) {
    setDetailAcceptanceRows((prev) =>
      syncSimpleOrders(prev.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)))
    );
  }

  function removeAcceptanceRow(index: number) {
    setDetailAcceptanceRows((prev) => syncSimpleOrders(prev.filter((_, rowIndex) => rowIndex !== index)));
  }

  function moveAcceptanceRow(index: number, direction: -1 | 1) {
    setDetailAcceptanceRows((prev) => syncSimpleOrders(moveArrayItem(prev, index, direction)));
  }

  function addCloseoutRow() {
    setDetailCloseoutRows((prev) => [
      ...syncSimpleOrders(prev),
      { id: "", moc_report_id: "", sort_order: prev.length, role_label: "", position: "", name: "", signature: "", signoff_date: "", comments: "" },
    ]);
  }

  function updateCloseoutRow(index: number, key: keyof MocSignoffRow, value: string | number) {
    setDetailCloseoutRows((prev) =>
      syncSimpleOrders(prev.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)))
    );
  }

  function removeCloseoutRow(index: number) {
    setDetailCloseoutRows((prev) => syncSimpleOrders(prev.filter((_, rowIndex) => rowIndex !== index)));
  }

  function moveCloseoutRow(index: number, direction: -1 | 1) {
    setDetailCloseoutRows((prev) => syncSimpleOrders(moveArrayItem(prev, index, direction)));
  }

  async function handleAttachmentUpload(event: ChangeEvent<HTMLInputElement>) {
    if (!requireEditPermission("Uploading MOC attachments")) {
      event.currentTarget.value = "";
      return;
    }

    if (!selectedReportId) {
      showMessage("Select an MOC first.", "warning");
      return;
    }

    if (!canManageAttachments) {
      showMessage("Closed MOCs are locked and attachments cannot be changed.", "warning");
      return;
    }

    const files = Array.from(event.target.files || []);
    event.currentTarget.value = "";

    if (!files.length) return;

    const invalidFile = files.find((file) => !isAllowedMocAttachment(file));
    if (invalidFile) {
      showMessage(
        `Unsupported file type for "${invalidFile.name}". Allowed files: ${allowedMocAttachmentExtensions.join(", ")}.`,
        "warning"
      );
      return;
    }

    setUploadingAttachments(true);

    try {
      const uploadedPaths: string[] = [];
      const metadataRows: Array<{
        moc_report_id: string;
        file_name: string;
        file_path: string;
        file_size: number;
        content_type: string;
      }> = [];

      for (const file of files) {
        const safeName = sanitizeFileName(file.name);
        const filePath = `MOC/${selectedReportId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;

        const { error: uploadError } = await supabase.storage
          .from(MOC_ATTACHMENT_BUCKET)
          .upload(filePath, file, { contentType: uploadContentType(file),
            cacheControl: "3600",
            upsert: false,
          });

        if (uploadError) {
          throw new Error(uploadError.message);
        }

        uploadedPaths.push(filePath);

        metadataRows.push({
          moc_report_id: selectedReportId,
          file_name: file.name,
          file_path: filePath,
          file_size: file.size,
          content_type: file.type || "application/octet-stream",
        });
      }

      const { error: metadataError } = await supabase.from("moc_attachments").insert(metadataRows);
      if (metadataError) {
        if (uploadedPaths.length > 0) {
          await supabase.storage.from(MOC_ATTACHMENT_BUCKET).remove(uploadedPaths);
        }
        throw new Error(metadataError.message);
      }

      const loaded = await loadData();
      openBundle(selectedReportId, loaded);
      showMessage(
        files.length === 1 ? `Uploaded "${files[0].name}".` : `Uploaded ${files.length} supporting documents.`,
        "success"
      );
    } catch (error) {
      showMessage(`Attachment upload failed: ${getErrorMessage(error)}`, "error");
    } finally {
      setUploadingAttachments(false);
    }
  }

  async function openAttachment(file: MocAttachment) {
    setAttachmentActionId(file.id);
    try {
      const { data, error } = await supabase.storage
        .from(MOC_ATTACHMENT_BUCKET)
        .createSignedUrl(file.file_path, 60 * 60 * 24 * 180);

      if (error || !data?.signedUrl) {
        throw new Error(error?.message || "Could not create file link.");
      }

      openFileUrl(data.signedUrl);
    } catch (error) {
      showMessage(`Could not open attachment: ${getErrorMessage(error)}`, "error");
    } finally {
      setAttachmentActionId("");
    }
  }

  async function removeAttachment(file: MocAttachment) {
    if (!requireEditPermission("Removing MOC attachments")) return;

    if (!canManageAttachments) {
      showMessage("Closed MOCs are locked and attachments cannot be removed.", "warning");
      return;
    }

    const confirmed = window.confirm(`Remove supporting document "${file.file_name}"?`);
    if (!confirmed) return;

    setAttachmentActionId(file.id);
    try {
      const { error: storageError } = await supabase.storage.from(MOC_ATTACHMENT_BUCKET).remove([file.file_path]);
      if (storageError) {
        throw new Error(storageError.message);
      }

      const { error: metadataError } = await supabase.from("moc_attachments").delete().eq("id", file.id);
      if (metadataError) {
        throw new Error(metadataError.message);
      }

      const loaded = await loadData();
      if (selectedReportId) {
        openBundle(selectedReportId, loaded);
      }
      showMessage(`Removed "${file.file_name}".`, "success");
    } catch (error) {
      showMessage(`Attachment delete failed: ${getErrorMessage(error)}`, "error");
    } finally {
      setAttachmentActionId("");
    }
  }

  let pdfPageDecorator: ((doc: jsPDF) => void) | null = null;

  function ensurePageSpace(doc: jsPDF, y: number, needed = 24) {
    if (y + needed <= 276) return y;
    doc.addPage();
    pdfPageDecorator?.(doc);
    return 28;
  }

  function drawFieldBlock(
    doc: jsPDF,
    x: number,
    y: number,
    width: number,
    label: string,
    value: string,
    height = 18
  ) {
    const labelHeight = 6;
    const lineHeight = 4;
    const maxLines = Math.max(1, Math.floor((height - labelHeight - 3.5) / lineHeight));

    doc.setDrawColor(208, 208, 206);
    doc.setFillColor(255, 255, 255);
    doc.rect(x, y, width, height, "FD");
    doc.setFillColor(236, 236, 231);
    doc.rect(x, y, width, labelHeight, "F");
    doc.line(x, y + labelHeight, x + width, y + labelHeight);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(83, 86, 90);
    doc.text(label, x + 2, y + 4.1);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    doc.setTextColor(0, 0, 0);
    const lines = doc.splitTextToSize(getPdfText(value) || " ", width - 4).slice(0, maxLines);
    doc.text(lines, x + 2, y + labelHeight + 4.4);
  }

  function drawSectionHeading(doc: jsPDF, y: number, heading: string) {
    doc.setFillColor(0, 86, 112);
    doc.roundedRect(12, y, 186, 8, 1.5, 1.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(10);
    doc.text(heading, 14, y + 5.3);
    doc.setTextColor(0, 0, 0);
  }

  function drawPdfPageChrome(doc: jsPDF, logoImage: PdfImageMeta | null, reportNo: string) {
    if (logoImage) {
      drawImageFit(doc, logoImage, 12, 7.8, 30, 9.2, "left");
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13.5);
    doc.setTextColor(0, 0, 0);
    doc.text("ENS-HSEQ-FRM-008 Management of Change Form", 105, 13.5, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.4);
    doc.setTextColor(83, 86, 90);
    doc.text("Rev D", 198, 10.8, { align: "right" });
    doc.text(getPdfText(reportNo), 198, 15.4, { align: "right" });
    doc.setDrawColor(208, 208, 206);
    doc.line(12, 20.5, 198, 20.5);
    doc.setTextColor(0, 0, 0);
  }

  function getLastAutoTableY(doc: jsPDF, fallback: number) {
    return (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || fallback;
  }

  function drawChoiceBlock(
    doc: jsPDF,
    x: number,
    y: number,
    width: number,
    label: string,
    items: Array<{ label: string; checked: boolean }>,
    height = 20
  ) {
    drawFieldBlock(doc, x, y, width, label, "", height);
    let rowY = y + 10.5;

    items.forEach((item) => {
      doc.setDrawColor(83, 86, 90);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.6);
      doc.setTextColor(0, 0, 0);
      doc.text(`${getPdfCheckbox(item.checked)} ${item.label}`, x + 2.2, rowY);
      rowY += 4.6;
    });
  }

  function drawFormTable(
    doc: jsPDF,
    config: {
      startY: number;
      head: string[][];
      body: Array<Array<string>>;
      fontSize?: number;
      cellPadding?: number;
      minCellHeight?: number;
      columnStyles?: Record<string | number, Record<string, unknown>>;
      signatureColumns?: number[];
      signatureImages?: Map<string, PdfImageMeta>;
      rowPageBreak?: "auto" | "avoid";
    }
  ) {
    autoTable(doc, {
      startY: config.startY,
      head: config.head,
      body: config.body.length ? config.body : [config.head[0].map(() => "")],
      theme: "grid",
      margin: { left: 12, right: 12 },
      styles: {
        fontSize: config.fontSize ?? 8,
        cellPadding: config.cellPadding ?? 2.2,
        textColor: [0, 0, 0],
        lineColor: [208, 208, 206],
        lineWidth: 0.1,
        overflow: "linebreak",
        valign: "middle",
        minCellHeight: config.minCellHeight ?? 8,
      },
      headStyles: {
        fillColor: [0, 86, 112],
        textColor: [255, 255, 255],
        fontStyle: "bold",
      },
      alternateRowStyles: { fillColor: [236, 236, 231] },
      bodyStyles: { fillColor: [255, 255, 255] },
      columnStyles: config.columnStyles,
      rowPageBreak: config.rowPageBreak ?? "avoid",
      didParseCell: (hook) => {
        if (
          hook.section === "body" &&
          config.signatureColumns?.includes(hook.column.index) &&
          typeof hook.cell.raw === "string" &&
          isDataImageUrl(hook.cell.raw)
        ) {
          hook.cell.text = [""];
          hook.cell.styles.minCellHeight = Math.max(Number(config.minCellHeight || 8), 12);
        }
      },
      didDrawCell: (hook) => {
        if (
          hook.section === "body" &&
          config.signatureColumns?.includes(hook.column.index) &&
          typeof hook.cell.raw === "string" &&
          isDataImageUrl(hook.cell.raw)
        ) {
          const signatureImage = config.signatureImages?.get(hook.cell.raw);
          if (signatureImage) {
            drawImageFit(doc, signatureImage, hook.cell.x + 1, hook.cell.y + 1, hook.cell.width - 2, hook.cell.height - 2);
          }
        }
      },
    });
    return getLastAutoTableY(doc, config.startY);
  }

  function drawReportDetails(doc: jsPDF, y: number, bundle: MocBundle) {
    drawSectionHeading(doc, y, "A. MOC REPORT DETAILS");
    y += 10;
    y = drawFormTable(doc, {
      startY: y,
      head: [["Field", "Details"]],
      body: [
        ["MOC Report No.", getPdfText(bundle.report.moc_report_no)],
        ["MOC Report Title", getPdfText(bundle.report.moc_report_title)],
        ["Project/Worksite Address", getPdfText(bundle.report.project_worksite_address)],
        ["MOC Co-Ordinator Name", getPdfText(bundle.report.moc_coordinator_name)],
        ["MOC Co-Ordinator Position", getPdfText(bundle.report.moc_coordinator_position)],
        ["Responsible ENS Manager / Supervisor Name", getPdfText(bundle.report.responsible_manager_name)],
        ["Responsible ENS Manager / Supervisor Position", getPdfText(bundle.report.responsible_manager_position)],
      ],
      fontSize: 7.9,
      cellPadding: 2.4,
      minCellHeight: 9,
      rowPageBreak: "auto",
      columnStyles: {
        0: { cellWidth: 58, fontStyle: "bold" },
        1: { cellWidth: 128 },
      },
    });
    return y + 9;
  }

  function drawChangeIdentification(doc: jsPDF, y: number, bundle: MocBundle) {
    y = ensurePageSpace(doc, y, 64);
    drawSectionHeading(doc, y, "B. CHANGE IDENTIFICATION");
    y += 10;
    drawChoiceBlock(
      doc,
      12,
      y,
      56,
      "Is the change?",
      [
        { label: "Permanent", checked: bundle.report.change_type === "Permanent" },
        { label: "Temporary", checked: bundle.report.change_type === "Temporary" },
      ],
      22
    );
    drawFieldBlock(doc, 70, y, 64, "If Temporary, From", getPdfDate(bundle.report.temporary_valid_from), 22);
    drawFieldBlock(doc, 134, y, 64, "If Temporary, To", getPdfDate(bundle.report.temporary_valid_to), 22);
    y += 26;
    y = drawFormTable(doc, {
      startY: y,
      head: [["Field", "Details"]],
      body: [
        ["Description of the change (proposed change)", getPdfText(bundle.report.proposed_change_description)],
        ["Reason for the change", getPdfText(bundle.report.reason_for_change)],
        ["How will the change be implemented?", getPdfText(bundle.report.implementation_plan)],
        ["Supporting documentation note / field", getPdfText(bundle.report.supporting_documentation_note)],
      ],
      fontSize: 7.8,
      cellPadding: 2.5,
      minCellHeight: 11,
      rowPageBreak: "auto",
      columnStyles: {
        0: { cellWidth: 52, fontStyle: "bold" },
        1: { cellWidth: 134 },
      },
    });
    return y + 9;
  }

  function drawActionPlan(doc: jsPDF, y: number, bundle: MocBundle) {
    y = ensurePageSpace(doc, y, 44);
    drawSectionHeading(doc, y, "C. ACTION PLAN");
    y += 10;
    y = drawFormTable(doc, {
      startY: y,
      head: [["No", "Description of Action", "Responsible Person", "Target Date", "Status"]],
      body: bundle.actionItems.map((row, index) => [
        getPdfText(row.action_no) || String(index + 1),
        getPdfText(row.description),
        getPdfText(row.responsible_person),
        getPdfDate(row.target_date),
        getPdfText(row.status),
      ]),
      fontSize: 7.8,
      cellPadding: 2.4,
      minCellHeight: 9,
      columnStyles: {
        0: { cellWidth: 14 },
        1: { cellWidth: 86 },
        2: { cellWidth: 42 },
        3: { cellWidth: 22 },
        4: { cellWidth: 20 },
      },
    });
    return y + 9;
  }

  function drawActionPlanAttachments(
    doc: jsPDF,
    y: number,
    attachmentRows: Array<{ actionNo: string; fileName: string; url: string | null }>
  ) {
    if (!attachmentRows.length) return y;
    y = ensurePageSpace(doc, y, 34);
    drawSectionHeading(doc, y, "C. ACTION PLAN - ATTACHMENTS");
    y += 10;
    autoTable(doc, {
      startY: y,
      margin: { left: 12, right: 14 },
      theme: "grid",
      styles: { font: "helvetica", fontSize: 7.8, cellPadding: 2.4, textColor: [0, 0, 0], lineColor: [208, 208, 206] },
      headStyles: { fillColor: [0, 86, 112], textColor: [255, 255, 255], fontStyle: "bold" },
      head: [["Action No", "File", "Link"]],
      body: attachmentRows.map((row) => [row.actionNo, row.fileName, row.url ? "Open attachment" : "Unavailable"]),
      columnStyles: { 0: { cellWidth: 22 }, 1: { cellWidth: 100 }, 2: { cellWidth: 40 } },
      didDrawCell: (data) => {
        if (data.section !== "body" || data.column.index !== 2) return;
        const row = attachmentRows[data.row.index];
        if (!row?.url) return;
        doc.link(data.cell.x, data.cell.y, data.cell.width, data.cell.height, { url: row.url });
      },
    });
    const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(83, 86, 90);
    doc.text("Attachment links are secure signed URLs valid for 6 months from generation. Regenerate this report for working links after that.", 12, finalY + 5);
    return finalY + 11;
  }

  function drawImpacts(doc: jsPDF, y: number, bundle: MocBundle) {
    y = ensurePageSpace(doc, y, 34);
    drawSectionHeading(doc, y, "D. CHANGE IMPACT");
    y += 10;
    const impactLines = [
      `${getPdfCheckbox(bundle.report.impact_health_safety)} Health & Safety`,
      `${getPdfCheckbox(bundle.report.impact_environment)} Environment`,
      `${getPdfCheckbox(bundle.report.impact_quality)} Quality`,
      `${getPdfCheckbox(bundle.report.impact_scm)} SCM`,
      `${getPdfCheckbox(bundle.report.impact_schedule)} Schedule`,
      `${getPdfCheckbox(bundle.report.impact_equipment)} Equipment`,
      `${getPdfCheckbox(bundle.report.impact_fabrication_opps)} Fabrication Opps`,
      `${getPdfCheckbox(bundle.report.impact_engineering)} Engineering`,
      `${getPdfCheckbox(bundle.report.impact_marine_operations)} Marine operations`,
      `${getPdfCheckbox(bundle.report.impact_organization)} Organization`,
      `${getPdfCheckbox(bundle.report.impact_regulatory)} Regulatory`,
      `${getPdfCheckbox(bundle.report.impact_documentation)} Documentation`,
      `${getPdfCheckbox(bundle.report.impact_reputation)} Reputation`,
      `${getPdfCheckbox(bundle.report.impact_simops)} SIMOPS`,
      `${getPdfCheckbox(bundle.report.impact_other)} Other${bundle.report.impact_other_text ? `: ${bundle.report.impact_other_text}` : ""}`,
    ];
    const columns = 3;
    const rows = Math.ceil(impactLines.length / columns);
    const blockHeight = 7 + rows * 5.2;
    const columnWidth = 186 / columns;

    doc.setDrawColor(208, 208, 206);
    doc.setFillColor(255, 255, 255);
    doc.rect(12, y, 186, blockHeight, "FD");
    doc.setFillColor(236, 236, 231);
    doc.rect(12, y, 186, 6, "F");
    doc.line(12, y + 6, 198, y + 6);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(83, 86, 90);
    doc.text("Impact areas", 14, y + 4.1);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(0, 0, 0);

    impactLines.forEach((line, index) => {
      const column = Math.floor(index / rows);
      const row = index % rows;
      const lineX = 14 + column * columnWidth;
      const lineY = y + 10.6 + row * 5;
      doc.text(line, lineX, lineY);
    });

    return y + blockHeight + 6;
  }

  function drawAffectedDocumentation(doc: jsPDF, y: number, bundle: MocBundle) {
    y = ensurePageSpace(doc, y, 32);
    drawSectionHeading(doc, y, "E. AFFECTED DOCUMENTATION");
    y += 10;
    y = drawFormTable(doc, {
      startY: y,
      head: [["Number", "Title", "Rev."]],
      body: bundle.affectedDocuments.map((row) => [getPdfText(row.number), getPdfText(row.title), getPdfText(row.rev)]),
      fontSize: 7.8,
      cellPadding: 2.4,
      minCellHeight: 9,
      columnStyles: {
        0: { cellWidth: 42 },
        1: { cellWidth: 118 },
        2: { cellWidth: 26 },
      },
    });
    return y + 9;
  }

  function drawRiskSection(doc: jsPDF, y: number, bundle: MocBundle) {
    y = ensurePageSpace(doc, y, 72);
    drawSectionHeading(doc, y, "F. RISK MANAGEMENT");
    y += 10;
    y = drawFormTable(doc, {
      startY: y,
      head: [["Number", "Title", "Rev."]],
      body: bundle.riskDocuments.map((row) => [getPdfText(row.number), getPdfText(row.title), getPdfText(row.rev)]),
      fontSize: 7.8,
      cellPadding: 2.4,
      minCellHeight: 9,
      columnStyles: {
        0: { cellWidth: 42 },
        1: { cellWidth: 118 },
        2: { cellWidth: 26 },
      },
    });
    y += 5;
    y = drawFormTable(doc, {
      startY: y,
      head: [["Question", "Response", "Details"]],
      body: [
        ["Is a HIRA required?", getPdfText(bundle.report.hira_required), getPdfText(bundle.report.hira_reason)],
        [
          "Change in lifting philosophy?",
          getPdfText(bundle.report.lifting_change_status),
          getPdfText(bundle.report.lifting_change_description),
        ],
        ["Change in PTW philosophy?", getPdfText(bundle.report.ptw_change_status), getPdfText(bundle.report.ptw_change_description)],
        ["Environmental Impact", "", getPdfText(bundle.report.environmental_impact_description)],
      ],
      fontSize: 7.7,
      cellPadding: 2.4,
      minCellHeight: 11,
      rowPageBreak: "auto",
      columnStyles: {
        0: { cellWidth: 52, fontStyle: "bold" },
        1: { cellWidth: 24, halign: "center" },
        2: { cellWidth: 110 },
      },
    });
    return y + 9;
  }

  function drawHazards(doc: jsPDF, y: number, bundle: MocBundle) {
    y = ensurePageSpace(doc, y, 48);
    drawSectionHeading(doc, y, "G. HAZARDS & MITIGATING ACTIONS");
    y += 10;
    y = drawFormTable(doc, {
      startY: y,
      head: [["Area", "Details"]],
      body: [
        ["Potential Hazards & Risks", getPdfText(bundle.report.hazard_risks_description)],
        ["Proposed Risk Mitigations", getPdfText(bundle.report.proposed_risk_mitigations)],
      ],
      fontSize: 7.8,
      cellPadding: 2.5,
      minCellHeight: 12,
      rowPageBreak: "auto",
      columnStyles: {
        0: { cellWidth: 44, fontStyle: "bold" },
        1: { cellWidth: 142 },
      },
    });
    return y + 9;
  }

  function drawCostSchedule(doc: jsPDF, y: number, bundle: MocBundle) {
    y = ensurePageSpace(doc, y, 34);
    drawSectionHeading(doc, y, "H. COST REVIEW");
    y += 10;
    y = drawFormTable(doc, {
      startY: y,
      head: [["Field", "Details"]],
      body: [["Description of cost impact (incl. future savings)", getPdfText(bundle.report.cost_review_description)]],
      fontSize: 7.8,
      cellPadding: 2.5,
      minCellHeight: 12,
      rowPageBreak: "auto",
      columnStyles: {
        0: { cellWidth: 58, fontStyle: "bold" },
        1: { cellWidth: 128 },
      },
    });
    y += 9;

    y = ensurePageSpace(doc, y, 34);
    drawSectionHeading(doc, y, "I. SCHEDULE REVIEW");
    y += 10;
    y = drawFormTable(doc, {
      startY: y,
      head: [["Field", "Details"]],
      body: [["Description of the schedule impact (incl. future savings)", getPdfText(bundle.report.schedule_review_description)]],
      fontSize: 7.8,
      cellPadding: 2.5,
      minCellHeight: 12,
      rowPageBreak: "auto",
      columnStyles: {
        0: { cellWidth: 58, fontStyle: "bold" },
        1: { cellWidth: 128 },
      },
    });
    return y + 9;
  }

  function drawSupportingDocs(doc: jsPDF, y: number, bundle: MocBundle) {
    y = ensurePageSpace(doc, y, 38);
    drawSectionHeading(doc, y, "J. SUPPORTING DOCUMENTATION AND INFORMATION");
    y += 10;
    y = drawFormTable(doc, {
      startY: y,
      head: [["Field", "Details"]],
      body: [["Supporting documentation / information", getPdfText(bundle.report.supporting_documentation_information)]],
      fontSize: 7.8,
      cellPadding: 2.5,
      minCellHeight: 12,
      rowPageBreak: "auto",
      columnStyles: {
        0: { cellWidth: 58, fontStyle: "bold" },
        1: { cellWidth: 128 },
      },
    });
    y += 5;
    y = ensurePageSpace(doc, y, 30);
    drawChoiceBlock(
      doc,
      12,
      y,
      186,
      "Variation Order",
      [
        { label: `Ref: ${getPdfText(bundle.report.variation_order_reference_no)}`, checked: !bundle.report.variation_order_na },
        { label: "N/A", checked: bundle.report.variation_order_na },
      ],
      24
    );
    return y + 30;
  }

  function drawReviewSection(doc: jsPDF, y: number, bundle: MocBundle, signatureImages: Map<string, PdfImageMeta>) {
    y = ensurePageSpace(doc, y, 48);
    drawSectionHeading(doc, y, "K. REVIEW AND ENDORSEMENT");
    y += 10;
    y = drawFormTable(doc, {
      startY: y,
      head: [["Approve", "Inform", "Involved Party", "Name", "Position", "Approved", "Signature", "Date", "Comments"]],
      body: bundle.reviewRows.map((row) => [
        getPdfCheckbox(row.approve_flag),
        getPdfCheckbox(row.inform_flag),
        getPdfText(row.involved_party),
        getPdfText(row.name),
        getPdfText(row.position),
        getPdfText(row.approved_value),
        row.signature || "",
        getPdfDate(row.review_date),
        getPdfText(row.comments),
      ]),
      fontSize: 6.7,
      cellPadding: 1.6,
      minCellHeight: 8.5,
      signatureColumns: [6],
      signatureImages,
      columnStyles: {
        0: { cellWidth: 12, halign: "center" },
        1: { cellWidth: 12, halign: "center" },
        2: { cellWidth: 22 },
        3: { cellWidth: 22 },
        4: { cellWidth: 22 },
        5: { cellWidth: 16 },
        6: { cellWidth: 24 },
        7: { cellWidth: 18 },
        8: { cellWidth: 38 },
      },
    });
    return y + 9;
  }

  function drawAcceptance(doc: jsPDF, y: number, bundle: MocBundle, signatureImages: Map<string, PdfImageMeta>) {
    y = ensurePageSpace(doc, y, 40);
    drawSectionHeading(doc, y, "L. MOC CHANGE ACCEPTANCE");
    y += 10;
    y = drawFormTable(doc, {
      startY: y,
      head: [["Role", "Name", "Position", "Signature", "Date"]],
      body: bundle.acceptanceRows.map((row) => [
        getPdfText(row.role_label),
        getPdfText(row.name),
        getPdfText(row.position),
        row.signature || "",
        getPdfDate(row.signoff_date),
      ]),
      fontSize: 7.8,
      cellPadding: 2.6,
      minCellHeight: 10,
      signatureColumns: [3],
      signatureImages,
      columnStyles: {
        0: { cellWidth: 62 },
        1: { cellWidth: 34 },
        2: { cellWidth: 38 },
        3: { cellWidth: 34 },
        4: { cellWidth: 18 },
      },
    });
    return y + 9;
  }

  function drawCloseout(doc: jsPDF, y: number, bundle: MocBundle, signatureImages: Map<string, PdfImageMeta>) {
    y = ensurePageSpace(doc, y, 40);
    drawSectionHeading(doc, y, "M. MOC CLOSE-OUT VERIFICATION");
    y += 10;
    return drawFormTable(doc, {
      startY: y,
      head: [["Role", "Name", "Position", "Signature", "Date"]],
      body: bundle.closeoutRows.map((row) => [
        getPdfText(row.role_label),
        getPdfText(row.name),
        getPdfText(row.position),
        row.signature || "",
        getPdfDate(row.signoff_date),
      ]),
      fontSize: 7.8,
      cellPadding: 2.6,
      minCellHeight: 10,
      signatureColumns: [3],
      signatureImages,
      columnStyles: {
        0: { cellWidth: 62 },
        1: { cellWidth: 34 },
        2: { cellWidth: 38 },
        3: { cellWidth: 34 },
        4: { cellWidth: 18 },
      },
    });
  }

  function wordValue(value: string | null | undefined) {
    const text = String(value || "").trim();
    return text;
  }

  function wordDate(value: string | null | undefined) {
    return getPdfDate(value);
  }

  function dataUrlToUint8Array(dataUrl: string) {
    const base64 = dataUrl.split(",")[1] || "";
    const binary = window.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  const wordTableBorder = { style: BorderStyle.SINGLE, color: "D0D0CE", size: 2 };
  const wordTableBorders = {
    top: wordTableBorder,
    bottom: wordTableBorder,
    left: wordTableBorder,
    right: wordTableBorder,
    insideHorizontal: wordTableBorder,
    insideVertical: wordTableBorder,
  };
  const wordNoBorder = { style: BorderStyle.NONE, color: "FFFFFF", size: 0 };
  const wordNoBorders = {
    top: wordNoBorder,
    bottom: wordNoBorder,
    left: wordNoBorder,
    right: wordNoBorder,
    insideHorizontal: wordNoBorder,
    insideVertical: wordNoBorder,
  };
  const wordBodyWidth = 9360;

  function wordPara(text: string, bold = false, options?: { after?: number; italic?: boolean; color?: string }) {
    return new Paragraph({
      children: [
            new TextRun({
              text,
              font: "Calibri",
              bold,
              italics: options?.italic,
              color: options?.color || "000000",
          size: 18,
        }),
      ],
      spacing: { after: options?.after ?? 100 },
    });
  }

  function wordSectionTitle(text: string) {
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      layout: TableLayoutType.FIXED,
      borders: wordNoBorders,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              shading: { type: ShadingType.CLEAR, fill: "005670", color: "auto" },
              margins: { top: 110, bottom: 110, left: 150, right: 150 },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: text.toUpperCase(), font: "Calibri", bold: true, color: "FFFFFF", size: 20 })],
                }),
              ],
            }),
          ],
        }),
      ],
    });
  }

  function wordSpacer(size = 100) {
    return new Paragraph({ children: [new TextRun({ text: "", font: "Calibri", size: 1 })], spacing: { after: size } });
  }

  function wordCell(
    text: string,
    options?: {
      header?: boolean;
      label?: boolean;
      width?: number;
      shaded?: boolean;
      align?: (typeof AlignmentType)[keyof typeof AlignmentType];
      fontSize?: number;
    }
  ) {
    const header = Boolean(options?.header);
    const label = Boolean(options?.label);
    return new TableCell({
      width: options?.width ? { size: options.width, type: WidthType.DXA } : undefined,
      verticalAlign: VerticalAlign.CENTER,
      shading: header
        ? { type: ShadingType.CLEAR, fill: "005670", color: "auto" }
        : options?.shaded
          ? { type: ShadingType.CLEAR, fill: "ECECE7", color: "auto" }
          : undefined,
      margins: { top: 110, bottom: 110, left: 120, right: 120 },
      children: [
        new Paragraph({
          alignment: options?.align,
          children: [
            new TextRun({
              text: wordValue(text),
              font: "Calibri",
              bold: header || label,
              color: header ? "FFFFFF" : "000000",
              size: options?.fontSize ?? (header ? 18 : 17),
            }),
          ],
        }),
      ],
    });
  }

  function wordTable(
    headers: string[],
    rows: string[][],
    options?: {
      columnWidths?: number[];
      labelFirstColumn?: boolean;
      headerFill?: string;
      headerFontSize?: number;
      bodyFontSize?: number;
      centerColumns?: number[];
    }
  ) {
    const rowsToRender = rows.length ? rows : [headers.map(() => "")];
    const columnWidths =
      options?.columnWidths ||
      headers.map(() => Math.floor(wordBodyWidth / Math.max(headers.length, 1)));

    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      layout: TableLayoutType.FIXED,
      columnWidths,
      borders: wordTableBorders,
      rows: [
        new TableRow({
          tableHeader: true,
          children: headers.map((header, index) =>
            wordCell(header, {
              header: true,
              width: columnWidths[index],
              fontSize: options?.headerFontSize,
              align: options?.centerColumns?.includes(index) ? AlignmentType.CENTER : undefined,
            })
          ),
        }),
        ...rowsToRender.map(
          (row, rowIndex) =>
            new TableRow({
              cantSplit: true,
              children: row.map((cell, cellIndex) =>
                wordCell(cell, {
                  width: columnWidths[cellIndex],
                  shaded: rowIndex % 2 === 0,
                  label: Boolean(options?.labelFirstColumn && cellIndex === 0),
                  fontSize: options?.bodyFontSize,
                  align: options?.centerColumns?.includes(cellIndex) ? AlignmentType.CENTER : undefined,
                })
              ),
            })
        ),
      ],
    });
  }

  function wordFieldTable(rows: string[][]) {
    return wordTable(["Field", "Details"], rows, {
      columnWidths: [2800, 6560],
      labelFirstColumn: true,
    });
  }

  function wordChoiceTable(rows: string[][]) {
    return wordTable(["Field", "Selection / Details"], rows, {
      columnWidths: [3000, 6360],
      labelFirstColumn: true,
    });
  }

  function wordCheckbox(checked: boolean) {
    return checked ? "[X]" : "[ ]";
  }

  function wordImpactCell(items: string[]) {
    return new TableCell({
      width: { size: 3120, type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 95, bottom: 95, left: 120, right: 120 },
      children: items.map(
        (item) =>
          new Paragraph({
            spacing: { after: 45 },
            children: [new TextRun({ text: item, font: "Calibri", color: "000000", size: 17 })],
          })
      ),
    });
  }

  function wordImpactTable(report: MocReport) {
    const impactLines = [
      `${wordCheckbox(report.impact_health_safety)} Health & Safety`,
      `${wordCheckbox(report.impact_environment)} Environment`,
      `${wordCheckbox(report.impact_quality)} Quality`,
      `${wordCheckbox(report.impact_scm)} SCM`,
      `${wordCheckbox(report.impact_schedule)} Schedule`,
      `${wordCheckbox(report.impact_equipment)} Equipment`,
      `${wordCheckbox(report.impact_fabrication_opps)} Fabrication Opps`,
      `${wordCheckbox(report.impact_engineering)} Engineering`,
      `${wordCheckbox(report.impact_marine_operations)} Marine operations`,
      `${wordCheckbox(report.impact_organization)} Organization`,
      `${wordCheckbox(report.impact_regulatory)} Regulatory`,
      `${wordCheckbox(report.impact_documentation)} Documentation`,
      `${wordCheckbox(report.impact_reputation)} Reputation`,
      `${wordCheckbox(report.impact_simops)} SIMOPS`,
      `${wordCheckbox(report.impact_other)} Other${report.impact_other_text ? `: ${report.impact_other_text}` : ""}`,
    ];
    const rows = Math.ceil(impactLines.length / 3);
    const columns = [0, 1, 2].map((columnIndex) =>
      impactLines.slice(columnIndex * rows, columnIndex * rows + rows)
    );

    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      layout: TableLayoutType.FIXED,
      columnWidths: [3120, 3120, 3120],
      borders: wordTableBorders,
      rows: [
        new TableRow({
          tableHeader: true,
          children: [
            new TableCell({
              columnSpan: 3,
              shading: { type: ShadingType.CLEAR, fill: "ECECE7", color: "auto" },
              margins: { top: 90, bottom: 90, left: 120, right: 120 },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: "Impact areas", font: "Calibri", bold: true, color: "53565A", size: 15 })],
                }),
              ],
            }),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: columns.map((items) => wordImpactCell(items)),
        }),
      ],
    });
  }

  function wordVariationOrderTable(report: MocReport) {
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      layout: TableLayoutType.FIXED,
      columnWidths: [wordBodyWidth],
      borders: wordTableBorders,
      rows: [
        new TableRow({
          tableHeader: true,
          children: [
            new TableCell({
              shading: { type: ShadingType.CLEAR, fill: "ECECE7", color: "auto" },
              margins: { top: 90, bottom: 90, left: 120, right: 120 },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: "Variation Order", font: "Calibri", bold: true, color: "53565A", size: 15 })],
                }),
              ],
            }),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 110, bottom: 110, left: 120, right: 120 },
              children: [
                new Paragraph({
                  spacing: { after: 55 },
                  children: [
                    new TextRun({
                      text: `${wordCheckbox(!report.variation_order_na)} Ref: ${wordValue(report.variation_order_reference_no)}`,
                      font: "Calibri",
                      color: "000000",
                      size: 17,
                    }),
                  ],
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `${wordCheckbox(report.variation_order_na)} N/A`,
                      font: "Calibri",
                      color: "000000",
                      size: 17,
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    });
  }

  function wordHeader(report: MocReport, logoData: string) {
    const logoCellChildren =
      logoData && logoData.startsWith("data:image/")
        ? [
            new Paragraph({
              children: [
                new ImageRun({
                  type: "png",
                  data: dataUrlToUint8Array(logoData),
                  transformation: { width: 112, height: 56 },
                }),
              ],
            }),
          ]
        : [
            new Paragraph({
              children: [new TextRun({ text: "ENSHORE", font: "Calibri", bold: true, size: 22, color: "000000" })],
            }),
          ];

    return new Header({
      children: [
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          layout: TableLayoutType.FIXED,
          columnWidths: [2400, 4560, 2400],
          borders: wordNoBorders,
          rows: [
            new TableRow({
              children: [
                new TableCell({ borders: wordNoBorders, margins: { top: 0, bottom: 45, left: 0, right: 80 }, children: logoCellChildren }),
                new TableCell({
                  borders: wordNoBorders,
                  margins: { top: 20, bottom: 45, left: 80, right: 80 },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      heading: HeadingLevel.HEADING_1,
                      children: [new TextRun({ text: "ENS-HSEQ-FRM-008 Management of Change Form", font: "Calibri", bold: true, size: 24, color: "000000" })],
                    }),
                  ],
                }),
                new TableCell({
                  borders: wordNoBorders,
                  margins: { top: 20, bottom: 45, left: 80, right: 0 },
                  children: [
                    new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: "Rev D", font: "Calibri", size: 17, color: "53565A" })] }),
                    new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: wordValue(report.moc_report_no), font: "Calibri", size: 17, color: "53565A" })] }),
                  ],
                }),
              ],
            }),
          ],
        }),
        new Paragraph({
          border: { bottom: { style: BorderStyle.SINGLE, color: "D0D0CE", size: 5 } },
          spacing: { after: 90 },
        }),
      ],
    });
  }

  function wordFooter() {
    return new Footer({
      children: [
        new Paragraph({
          border: { top: { style: BorderStyle.SINGLE, color: "D0D0CE", size: 4 } },
          spacing: { before: 80 },
                  children: [new TextRun({ text: "", font: "Calibri", size: 1 })],
        }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          layout: TableLayoutType.FIXED,
          columnWidths: [7000, 2360],
          borders: wordNoBorders,
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  borders: wordNoBorders,
                  children: [
                    new Paragraph({
                      children: [new TextRun({ text: "ENS-HSEQ-FRM-008 Management of Change Form Rev D", font: "Calibri", size: 16, color: "53565A" })],
                    }),
                  ],
                }),
                new TableCell({
                  borders: wordNoBorders,
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: [
                        new TextRun({ text: "Page ", font: "Calibri", size: 16, color: "53565A" }),
                        new SimpleField("PAGE"),
                        new TextRun({ text: " of ", font: "Calibri", size: 16, color: "53565A" }),
                        new SimpleField("NUMPAGES"),
                      ],
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    });
  }

  function wordSignatureValue(value: string) {
    if (!value) return "";
    if (isDataImageUrl(value)) return "Signature image attached in system / PDF output";
    return value;
  }

  async function generateWordFor(reportId: string, preferCurrentDetail = false) {
    const bundle =
      preferCurrentDetail && detailReport.id === reportId
        ? buildCurrentDetailBundle()
        : getBundleFromData(reportId);

    if (!bundle) return;

    setGeneratingWord(true);

    try {
      const report = bundle.report;
      const logoData = await getLogoDataUrl();

      const bundleAttachments = attachments
        .filter((file) => file.moc_report_id === reportId)
        .sort((a, b) => new Date(b.uploaded_at || 0).getTime() - new Date(a.uploaded_at || 0).getTime());

      const children = [
        wordPara(`Generated ${new Date().toLocaleString("en-GB")}`, false, { italic: true, color: "53565A", after: 60 }),
        wordPara("Generated from IMS as an editable working circulation copy. Controlled PDF output remains the formal record.", true, {
          color: "53565A",
          after: 160,
        }),

        wordSectionTitle("A. MOC Report Details"),
        wordSpacer(50),
        wordFieldTable([
          ["MOC Report No.", report.moc_report_no],
          ["MOC Report Title", report.moc_report_title],
          ["Project/Worksite Address", report.project_worksite_address],
          ["MOC Co-Ordinator Name", report.moc_coordinator_name],
          ["MOC Co-Ordinator Position", report.moc_coordinator_position],
          ["Responsible ENS Manager / Supervisor Name", report.responsible_manager_name],
          ["Responsible ENS Manager / Supervisor Position", report.responsible_manager_position],
          ["Status", report.status],
        ]),
        wordSpacer(),

        wordSectionTitle("B. Change Identification"),
        wordSpacer(50),
        wordChoiceTable([
          ["Description of the change", report.proposed_change_description],
          ["Reason for the change", report.reason_for_change],
          ["Change type", report.change_type],
          ["Temporary valid from", wordDate(report.temporary_valid_from)],
          ["Temporary valid to", wordDate(report.temporary_valid_to)],
          ["How will the change be implemented?", report.implementation_plan],
          ["Supporting documentation note / field", report.supporting_documentation_note],
        ]),
        wordSpacer(),

        wordSectionTitle("C. Action Plan"),
        wordSpacer(50),
        wordTable(
          ["No", "Description", "Responsible Person", "Target Date", "Status"],
          bundle.actionItems.map((row, index) => [
            row.action_no || String(index + 1),
            row.description,
            row.responsible_person,
            wordDate(row.target_date),
            normaliseActionPlanStatus(row.status),
          ]),
          { columnWidths: [900, 4300, 1750, 1250, 1160] }
        ),
        wordSpacer(),

        wordSectionTitle("D. Change Impact"),
        wordSpacer(50),
        wordImpactTable(report),
        wordSpacer(),

        wordSectionTitle("E. Affected Documentation"),
        wordSpacer(50),
        wordTable(["Number", "Title", "Rev."], bundle.affectedDocuments.map((row) => [row.number, row.title, row.rev]), {
          columnWidths: [2500, 5600, 1260],
        }),
        wordSpacer(),

        wordSectionTitle("F. Risk Management"),
        wordSpacer(50),
        wordTable(
          ["Question", "Response", "Details"],
          [
            ["Is a HIRA required?", report.hira_required, report.hira_reason],
            ["Change in lifting philosophy?", report.lifting_change_status, report.lifting_change_description],
            ["Change in PTW philosophy?", report.ptw_change_status, report.ptw_change_description],
            ["Environmental Impact", "", report.environmental_impact_description],
          ],
          { columnWidths: [3100, 1300, 4960], labelFirstColumn: true }
        ),
        wordSpacer(60),
        wordTable(["Risk Document Number", "Title", "Rev."], bundle.riskDocuments.map((row) => [row.number, row.title, row.rev]), {
          columnWidths: [2500, 5600, 1260],
        }),
        wordSpacer(),

        wordSectionTitle("G. Hazards & Mitigating Actions"),
        wordSpacer(50),
        wordFieldTable([
          ["Potential Hazards & Risks", report.hazard_risks_description],
          ["Proposed Risk Mitigations", report.proposed_risk_mitigations],
        ]),
        wordSpacer(),

        wordSectionTitle("H. Cost Review"),
        wordSpacer(50),
        wordFieldTable([["Description of cost impact", report.cost_review_description]]),
        wordSpacer(),

        wordSectionTitle("I. Schedule Review"),
        wordSpacer(50),
        wordFieldTable([["Description of schedule impact", report.schedule_review_description]]),
        wordSpacer(),

        wordSectionTitle("J. Supporting Documentation and Information"),
        wordSpacer(50),
        wordFieldTable([
          ["Supporting documentation / information", report.supporting_documentation_information],
        ]),
        wordSpacer(60),
        wordVariationOrderTable(report),
        wordSpacer(60),

        wordSectionTitle("Supporting Documents"),
        wordSpacer(50),
        wordTable(
          ["File Name", "Size", "Uploaded"],
          bundleAttachments.map((file) => [
            file.file_name,
            formatFileSize(file.file_size),
            formatDateTime(file.uploaded_at),
          ]),
          { columnWidths: [5600, 1300, 2460] }
        ),
        wordSpacer(),

        wordSectionTitle("K. Review and Endorsement"),
        wordSpacer(50),
        wordTable(
          ["Approve", "Inform", "Involved Party", "Name", "Position", "Approved", "Signature", "Date", "Comments"],
          bundle.reviewRows.map((row) => [
            wordCheckbox(row.approve_flag),
            wordCheckbox(row.inform_flag),
            row.involved_party,
            row.name,
            row.position,
            row.approved_value,
            wordSignatureValue(row.signature),
            wordDate(row.review_date),
            row.comments,
          ]),
          {
            columnWidths: [900, 800, 1260, 1160, 1160, 1080, 1120, 940, 940],
            headerFontSize: 15,
            bodyFontSize: 15,
            centerColumns: [0, 1, 5, 7],
          }
        ),
        wordSpacer(),

        wordSectionTitle("L. MOC Change Acceptance"),
        wordSpacer(50),
        wordTable(
          ["Role", "Name", "Position", "Signature", "Date"],
          bundle.acceptanceRows.map((row) => [
            row.role_label,
            row.name,
            row.position,
            wordSignatureValue(row.signature),
            wordDate(row.signoff_date),
          ]),
          { columnWidths: [3200, 1700, 1900, 1600, 960] }
        ),
        wordSpacer(),

        wordSectionTitle("M. MOC Close-Out Verification"),
        wordSpacer(50),
        wordTable(
          ["Role", "Name", "Position", "Signature", "Date"],
          bundle.closeoutRows.map((row) => [
            row.role_label,
            row.name,
            row.position,
            wordSignatureValue(row.signature),
            wordDate(row.signoff_date),
          ]),
          { columnWidths: [3200, 1700, 1900, 1600, 960] }
        ),
      ];

      const document = new WordDocument({
        styles: {
          default: {
            document: {
              run: {
                font: "Calibri",
                size: 18,
                color: "000000",
              },
            },
            title: {
              run: {
                font: "Calibri",
                size: 28,
                bold: true,
                color: "000000",
              },
            },
            heading1: {
              run: {
                font: "Calibri",
                size: 24,
                bold: true,
                color: "000000",
              },
            },
            heading2: {
              run: {
                font: "Calibri",
                size: 20,
                bold: true,
                color: "000000",
              },
            },
          },
        },
        sections: [
          {
            headers: { default: wordHeader(report, logoData) },
            footers: { default: wordFooter() },
            properties: {
              page: {
                margin: { top: 920, right: 720, bottom: 920, left: 720, header: 360, footer: 360 },
              },
            },
            children,
          },
        ],
      });

      const blob = await Packer.toBlob(document);
      saveBlobAsFile(blob, `${report.moc_report_no || "MOC"}-${sanitizeFileName(report.moc_report_title || "Management-of-Change")}.docx`);
      showMessage(`Generated Word circulation copy for ${report.moc_report_no}.`, "success");
    } catch (error) {
      showMessage(`Word export failed: ${getErrorMessage(error)}`, "error");
    } finally {
      setGeneratingWord(false);
    }
  }

  // mode "save" downloads the PDF. mode "base64" returns it (without the data-URI prefix) so it can be emailed.
  async function generatePdfFor(reportId: string, preferCurrentDetail = false, mode: "save" | "base64" = "save"): Promise<string | null> {
    const bundle =
      preferCurrentDetail && detailReport.id === reportId
        ? buildCurrentDetailBundle()
        : getBundleFromData(reportId);

    if (!bundle) return null;

    setGeneratingPdf(true);

    try {
      const doc = new jsPDF("p", "mm", "a4");
      const logoData = await getLogoDataUrl();
      const signatureValues = [
        ...bundle.reviewRows.map((row) => row.signature),
        ...bundle.acceptanceRows.map((row) => row.signature),
        ...bundle.closeoutRows.map((row) => row.signature),
      ].filter((value) => isDataImageUrl(value));
      const uniqueSignatureValues = Array.from(new Set(signatureValues));
      const signatureImageEntries = await Promise.all(
        uniqueSignatureValues.map(async (value) => {
          try {
            return [value, await loadImageMeta(value)] as const;
          } catch {
            return null;
          }
        })
      );
      const signatureImages = new Map<string, PdfImageMeta>(
        signatureImageEntries.filter((entry): entry is readonly [string, PdfImageMeta] => entry !== null)
      );
      const logoImage = logoData ? await loadImageMeta(logoData).catch(() => null) : null;

      const actionLinkKeys = bundle.actionItems.map((item) => item.link_key).filter(Boolean);
      const actionNoByLinkKey = new Map(bundle.actionItems.map((item, index) => [item.link_key, item.action_no || String(index + 1)]));
      const actionAttachmentRows: Array<{ actionNo: string; fileName: string; url: string | null }> = [];
      if (actionLinkKeys.length) {
        const { data: attachmentRows } = await supabase
          .from("moc_action_attachments")
          .select("action_item_link_key,file_name,file_path")
          .in("action_item_link_key", actionLinkKeys);
        for (const row of (attachmentRows || []) as { action_item_link_key: string; file_name: string; file_path: string }[]) {
          const { data: signedData } = await supabase.storage
            .from(MOC_ATTACHMENT_BUCKET)
            .createSignedUrl(row.file_path, 60 * 60 * 24 * 180);
          actionAttachmentRows.push({
            actionNo: actionNoByLinkKey.get(row.action_item_link_key) || "-",
            fileName: row.file_name,
            url: signedData?.signedUrl || null,
          });
        }
      }

      pdfPageDecorator = (pdfDoc) => drawPdfPageChrome(pdfDoc, logoImage, bundle.report.moc_report_no);
      pdfPageDecorator(doc);
      let y = 28;
      y = drawReportDetails(doc, y, bundle);
      y = drawChangeIdentification(doc, y, bundle);
      y = drawActionPlan(doc, y, bundle);
      y = drawActionPlanAttachments(doc, y, actionAttachmentRows);
      y = drawImpacts(doc, y, bundle);
      y = drawAffectedDocumentation(doc, y, bundle);
      y = drawRiskSection(doc, y, bundle);
      y = drawHazards(doc, y, bundle);
      y = drawCostSchedule(doc, y, bundle);
      y = drawSupportingDocs(doc, y, bundle);
      y = drawReviewSection(doc, y, bundle, signatureImages);
      y = drawAcceptance(doc, y, bundle, signatureImages);
      drawCloseout(doc, y, bundle, signatureImages);

      const pageCount = doc.getNumberOfPages();
      for (let page = 1; page <= pageCount; page += 1) {
        doc.setPage(page);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(83, 86, 90);
        doc.line(12, 288.5, 198, 288.5);
        doc.text("ENS-HSEQ-FRM-008 Management of Change Form Rev D", 12, 292);
        doc.text(`${page}/${pageCount}`, 198, 292, { align: "right" });
        doc.setTextColor(0, 0, 0);
      }

      if (mode === "base64") {
        return doc.output("datauristring").split(",")[1] || null;
      }
      doc.save(`${bundle.report.moc_report_no || "MOC"}-${bundle.report.moc_report_title || "Form"}.pdf`);
      showMessage(`Generated PDF for ${bundle.report.moc_report_no}.`, "success");
      return null;
    } catch (error) {
      showMessage(getErrorMessage(error), "error");
      return null;
    } finally {
      pdfPageDecorator = null;
      setGeneratingPdf(false);
    }
  }

  function clearRegisterFilters() {
    setSearch("");
    setStatusFilter("All");
    setChangeTypeFilter("All");
    setProjectFilter("All");
    setViewFilter("All");
  }

  // The register exports hold exactly the MOCs on screen, with the filters that produced them.
  function registerFilterDescriptions() {
    const projectLabel =
      projectFilter === "All"
        ? "All"
        : projectFilter === "company"
        ? "Company-wide"
        : projectSeries.find((item) => item.project_key === projectFilter)?.label || projectFilter;
    return [
      `Status: ${statusFilter}`,
      `Change type: ${changeTypeFilter}`,
      `Project: ${projectLabel}`,
      `View: ${viewFilter === "Recent" ? "Recently Created" : viewFilter}`,
      ...(search.trim() ? [`Search: "${search.trim()}"`] : []),
    ];
  }

  function exportRegisterPdf() {
    if (!filteredReports.length) {
      showMessage("There are no MOC records to export for the current filters.", "error");
      return;
    }
    try {
      const doc = new jsPDF("l", "mm", "a4");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.setTextColor(...exportRgb.brand);
      doc.text("MOC Register", 12, 16);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...exportRgb.muted);
      doc.text(`Generated ${new Date().toLocaleString("en-GB")} - ${filteredReports.length} record${filteredReports.length === 1 ? "" : "s"}`, 12, 22);
      doc.text(`Filters: ${registerFilterDescriptions().join(" | ")}`, 12, 27, { maxWidth: 273 });
      autoTable(doc, {
        startY: 32,
        margin: { left: 12, right: 12 },
        head: [["MOC No.", "Title", "Project / worksite", "Coordinator", "Manager", "Change type", "Status", "Updated"]],
        body: filteredReports.map((report) => [
          report.moc_report_no || "",
          report.moc_report_title || "Untitled MOC",
          report.project_worksite_address || "-",
          report.moc_coordinator_name || "-",
          report.responsible_manager_name || "-",
          report.change_type === "Temporary" ? `Temporary (${getTemporaryValidityLabel(report)})` : report.change_type,
          report.status,
          formatDateTime(buildRegisterUpdatedAt(report)),
        ]),
        theme: "grid",
        styles: { font: "helvetica", fontSize: 8, cellPadding: 2, lineColor: [...exportPdfTableTheme.bodyStyles.lineColor], lineWidth: 0.1 },
        headStyles: { fillColor: [...exportPdfTableTheme.headStyles.fillColor], textColor: [...exportPdfTableTheme.headStyles.textColor], fontStyle: "bold" },
        alternateRowStyles: { fillColor: [...exportPdfTableTheme.alternateRowStyles.fillColor] },
      });
      saveBlobAsFile(doc.output("blob"), `moc-register-${excelDateStamp()}.pdf`);
      showMessage(`MOC register PDF created with ${filteredReports.length} record${filteredReports.length === 1 ? "" : "s"}.`, "success");
    } catch (error) {
      showMessage(getErrorMessage(error), "error");
    }
  }

  async function exportRegisterExcel() {
    if (!filteredReports.length) {
      showMessage("There are no MOC records to export for the current filters.", "error");
      return;
    }
    try {
      await downloadRegisterExcel<MocReport>({
        fileName: `moc-register-${excelDateStamp()}.xlsx`,
        sheetName: "MOC Register",
        title: "MOC Register — Enshore IMS",
        filters: registerFilterDescriptions(),
        rows: filteredReports,
        columns: [
          { header: "MOC Report No.", width: 16, value: (report) => report.moc_report_no || "" },
          { header: "MOC Report Title", width: 40, value: (report) => report.moc_report_title || "" },
          { header: "Project / Worksite Address", width: 30, value: (report) => report.project_worksite_address || "" },
          { header: "Applies To", width: 28, value: (report) => report.applies_to.join(", ") },
          { header: "MOC Coordinator", width: 24, value: (report) => report.moc_coordinator_name || "" },
          { header: "Responsible ENS Manager / Supervisor", width: 30, value: (report) => report.responsible_manager_name || "" },
          { header: "Change Type", width: 12, value: (report) => report.change_type },
          { header: "Temporary Validity", width: 28, value: (report) => (report.change_type === "Temporary" ? getTemporaryValidityLabel(report) : "") },
          { header: "Status", width: 16, value: (report) => report.status },
          { header: "Created / Updated", width: 20, value: (report) => formatDateTime(buildRegisterUpdatedAt(report)) },
          { header: "Proposed Change", width: 60, value: (report) => report.proposed_change_description || "" },
        ],
      });
      showMessage(`MOC register Excel created with ${filteredReports.length} record${filteredReports.length === 1 ? "" : "s"}.`, "success");
    } catch (error) {
      showMessage(getErrorMessage(error), "error");
    }
  }

  return (
    <main>
      <QualityPageHero
        label="QUALITY COMMAND CENTRE"
        title="Management of Change"
        description="Operational MOC register aligned to the controlled Enshore form structure, with full record editing and PDF generation from saved values."
        contextCards={[
          { label: "Last Refreshed", value: refreshStamp || "-" },
          { label: "Latest MOC", value: latestMocSummary },
        ]}
      />

      <ImsTopMetaRow
        backHref="/home"
        backLabel="Back to IMS Home"
        status={<><strong>Status:</strong> {message}</>}
      />

      <nav className="ims-tabs" style={mocViewNavStyle} aria-label="MOC workspace views" role="tablist">
        {[
          ["dashboard", "Dashboard"],
          ["register", "MOC Register"],
          ["create", "Create MOC"],
          ["reports", "Reports"],
        ].map(([view, label]) => (
          <button
            key={view}
            type="button"
            role="tab"
            aria-selected={activeView === view}
            data-active={activeView === view ? "true" : "false"}
            style={activeView === view ? activeViewButtonStyle : viewButtonStyle}
            onClick={() => switchMocWorkspaceView(view as MocWorkspaceView)}
          >
            {label}
          </button>
        ))}
      </nav>

      {activeView === "dashboard" ? (
        <>
      <section className="quality-kpi-grid" style={kpiRowStyle}>
        <QualityKpiCard
          title="Active MOCs"
          value={openCount}
          accent="#FFAD00"
          onClick={() => applyMocDashboardFilter({ status: "Active" })}
        />
        <QualityKpiCard
          title="Temporary MOCs"
          value={temporaryCount}
          accent="#63B1BC"
          onClick={() => applyMocDashboardFilter({ changeType: "Temporary" })}
        />
        <QualityKpiCard
          title="In Review"
          value={inReviewCount}
          accent="#53565A"
          onClick={() => applyMocDashboardFilter({ status: "In Review" })}
        />
        <QualityKpiCard
          title="Approved MOCs"
          value={approvedCount}
          accent="#F93822"
          onClick={() => applyMocDashboardFilter({ status: "Approved" })}
        />
        <QualityKpiCard
          title="Expiry in 7 Days"
          value={expirySoonCount}
          accent="#000000"
          onClick={() => applyMocDashboardFilter({ view: "Expiry Soon" })}
        />
        <QualityKpiCard
          title="Recently Created"
          value={recentCount}
          accent="#005670"
          onClick={() => applyMocDashboardFilter({ view: "Recent" })}
        />
      </section>
      <section style={dashboardPanelGridStyle}>
        <SectionCard title="MOC Workload" subtitle="Quick operational split across live MOC states.">
          <div style={quickActionGridStyle}>
            <button type="button" style={quickActionCardStyle} onClick={() => applyMocDashboardFilter({ status: "Active" })}>
              <span style={quickActionLabelStyle}>Active</span>
              <strong style={quickActionValueStyle}>{openCount}</strong>
            </button>
            <button type="button" style={quickActionCardStyle} onClick={() => applyMocDashboardFilter({ status: "In Review" })}>
              <span style={quickActionLabelStyle}>In Review</span>
              <strong style={quickActionValueStyle}>{inReviewCount}</strong>
            </button>
            <button type="button" style={quickActionCardStyle} onClick={() => applyMocDashboardFilter({ status: "Approved" })}>
              <span style={quickActionLabelStyle}>Approved</span>
              <strong style={quickActionValueStyle}>{approvedCount}</strong>
            </button>
          </div>
        </SectionCard>

        <SectionCard title="Temporary Change Watch" subtitle="Temporary MOCs that need time-bound attention.">
          <div style={quickActionGridStyle}>
            <button type="button" style={quickActionCardStyle} onClick={() => applyMocDashboardFilter({ changeType: "Temporary" })}>
              <span style={quickActionLabelStyle}>Temporary</span>
              <strong style={quickActionValueStyle}>{temporaryCount}</strong>
            </button>
            <button type="button" style={quickActionCardStyle} onClick={() => applyMocDashboardFilter({ view: "Expiry Soon" })}>
              <span style={quickActionLabelStyle}>Expiry in 7 Days</span>
              <strong style={quickActionValueStyle}>{expirySoonCount}</strong>
            </button>
            <button type="button" style={quickActionCardStyle} onClick={() => applyMocDashboardFilter({ view: "Draft Ageing" })}>
              <span style={quickActionLabelStyle}>Draft Ageing</span>
              <strong style={quickActionValueStyle}>{scopedReports.filter((report) => isDraftAged(report)).length}</strong>
            </button>
          </div>
        </SectionCard>
      </section>
      </>
      ) : null}

      {activeView === "create" ? (
      <section style={topGridStyle}>
          <SectionCard title="Create MOC" subtitle="Start a new Management of Change record and complete the full form below after creation.">
            <div style={starterFormGridStyle}>
              <div style={{ gridColumn: "1 / -1" }}>
                <Field label="1. Does this change belong to a project?">
                  <div style={segmentedWrapWideStyle}>
                    {([
                      { key: "company", label: "No, company-wide" },
                      { key: "project", label: "Yes, a project" },
                    ] as const).map((option) => {
                      const active = option.key === "project" ? Boolean(starterSeries?.project_key) : !starterSeries?.project_key;
                      const disabled = option.key === "project" && !projectSeries.length;
                      return (
                        <button
                          key={option.key}
                          type="button"
                          disabled={disabled}
                          style={{
                            ...segmentedButtonStyle,
                            ...segmentedButtonFillStyle,
                            background: active ? "#EEF7F8" : "#ffffff",
 borderColor: active ? "#005670" : "#D0D0CE",
                            color: active ? "#005670" : "#000000",
                            opacity: disabled ? 0.5 : 1,
                          }}
                          onClick={() =>
                            setStarterForm((prev) => ({
                              ...prev,
                              series_key: option.key === "project" ? projectSeries.find((item) => item.project_key === projectFilter)?.series_key || projectSeries[0]?.series_key || prev.series_key : "ens",
                              applies_to: [],
                            }))
                          }
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </Field>
              </div>

              {starterSeries?.project_key ? (
                <div style={{ gridColumn: "1 / -1" }}>
                  <Field label="2. Which project?">
                    <div style={segmentedWrapWideStyle}>
                      {projectSeries.map((option) => (
                        <button
                          key={option.series_key}
                          type="button"
                          style={{
                            ...segmentedButtonStyle,
                            ...segmentedButtonFillStyle,
                            background: starterForm.series_key === option.series_key ? "#EEF7F8" : "#ffffff",
 borderColor: starterForm.series_key === option.series_key ? "#005670" : "#D0D0CE",
                            color: starterForm.series_key === option.series_key ? "#005670" : "#000000",
                          }}
                          onClick={() => setStarterForm((prev) => ({ ...prev, series_key: option.series_key, applies_to: [] }))}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </Field>
                </div>
              ) : null}

              {starterParts.length ? (
                <div style={{ gridColumn: "1 / -1" }}>
                  <Field label="3. Which parts does it affect?">
                    <div style={segmentedWrapWideStyle}>
                      {[...starterParts, "All"].map((part) => {
                        const active = starterForm.applies_to.includes(part);
                        return (
                          <button
                            key={part}
                            type="button"
                            style={{
                              ...segmentedButtonStyle,
                              ...segmentedButtonFillStyle,
                              background: active ? "#EEF7F8" : "#ffffff",
 borderColor: active ? "#005670" : "#D0D0CE",
                              color: active ? "#005670" : "#000000",
                            }}
                            onClick={() =>
                              setStarterForm((prev) => {
                                if (part === "All") return { ...prev, applies_to: ["All"] };
                                const without = prev.applies_to.filter((item) => item !== "All" && item !== part);
                                return { ...prev, applies_to: prev.applies_to.includes(part) ? without : [...without, part] };
                              })
                            }
                          >
                            {part}
                          </button>
                        );
                      })}
                    </div>
                  </Field>
                </div>
              ) : null}

              <Field label="MOC Report No. (allocated when you create it)">
                <input value={nextMocNumber} readOnly style={readOnlyInputStyle} />
              </Field>

              <Field label="Status">
                <input value="Draft" readOnly style={readOnlyInputStyle} />
              </Field>

              <div style={{ gridColumn: "1 / -1" }}>
                <Field label="MOC Report Title">
                  <input
                    value={starterForm.moc_report_title}
                    onChange={(e) => setStarterForm((prev) => ({ ...prev, moc_report_title: e.target.value }))}
                    style={inputStyle}
                    placeholder="Enter MOC report title"
                  />
                </Field>
              </div>

              <div style={{ gridColumn: "1 / -1" }}>
                <Field label="Project / Worksite Address">
                  <input
                    value={starterForm.project_worksite_address}
                    onChange={(e) => setStarterForm((prev) => ({ ...prev, project_worksite_address: e.target.value }))}
                    style={inputStyle}
                    placeholder="Project or worksite address"
                  />
                </Field>
              </div>

              <div style={starterAlignedRowStyle}>
                <Field group label="MOC Co-Ordinator Name">
                  <PersonPicker
                    value={starterForm.moc_coordinator_name}
                    onChange={(name) => setStarterForm((prev) => ({ ...prev, moc_coordinator_name: name }))}
                    people={peopleOptions}
                    placeholder="Search people"
                  />
                </Field>

                <Field group label="Responsible ENS Manager / Supervisor">
                  <PersonPicker
                    value={starterForm.responsible_manager_name}
                    onChange={(name) => setStarterForm((prev) => ({ ...prev, responsible_manager_name: name }))}
                    people={peopleOptions}
                    placeholder="Search people"
                  />
                </Field>

                <Field label="Change Type">
                  <div style={segmentedWrapWideStyle}>
                    {(["Permanent", "Temporary"] as ChangeType[]).map((option) => (
                      <button
                        key={option}
                        type="button"
                        style={{
                          ...segmentedButtonStyle,
                          ...segmentedButtonFillStyle,
                          background: starterForm.change_type === option ? "#EEF7F8" : "#ffffff",
 borderColor: starterForm.change_type === option ? "#005670" : "#D0D0CE",
                          color: starterForm.change_type === option ? "#005670" : "#000000",
                        }}
                        onClick={() => setStarterForm((prev) => ({ ...prev, change_type: option }))}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                </Field>
              </div>
            </div>

            <div style={buttonRowStyle}>
              <button
                type="button"
                style={primaryButtonStyle}
                onClick={() => void createMoc()}
                disabled={saving || !canCreateMoc}
              >
                {saving ? "Creating..." : "Create MOC"}
              </button>
              <button type="button" style={secondaryButtonStyle} onClick={() => setStarterForm(createStarterForm())}>
                Clear
              </button>
            </div>
          </SectionCard>
      </section>
      ) : null}

      {activeView === "register" ? (
      <section style={workspaceGridStyle}>
        <SectionCard title="MOC Register" subtitle="Main operational register for saved MOC reports. Click a row to open the full detail and edit panel.">
          <ImsFilterPanel
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search MOC number, title, project, coordinator or manager..."
            showFilters={showRegisterFilters}
            onToggleFilters={() => setShowRegisterFilters((current) => !current)}
            actions={<>
              <ImsButton variant="secondary" onClick={clearRegisterFilters}>Clear Filters</ImsButton>
              <ImsButton variant="primary" onClick={exportRegisterPdf} disabled={!filteredReports.length} title="Create a PDF of the MOC records currently shown">Export PDF</ImsButton>
              <ImsButton variant="secondary" onClick={() => void exportRegisterExcel()} disabled={!filteredReports.length} title="Download an Excel workbook of the MOC records currently shown">Export Excel</ImsButton>
            </>}
          >
            <>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "All" | "Active" | MocStatus)} style={toolbarSelectStyle}>
                <option value="All">All statuses</option>
                <option value="Active">Active</option>
                {mocStatusOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              <select
                value={changeTypeFilter}
                onChange={(e) => setChangeTypeFilter(e.target.value as "All" | ChangeType)}
                style={toolbarSelectStyle}
              >
                <option value="All">All change types</option>
                <option value="Permanent">Permanent</option>
                <option value="Temporary">Temporary</option>
              </select>
              <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} style={toolbarSelectStyle}>
                <option value="All">All projects</option>
                <option value="company">Company-wide</option>
                {projectSeries.map((option) => (
                  <option key={option.series_key} value={option.project_key || ""}>
                    {option.label}
                  </option>
                ))}
              </select>
              <select
                value={viewFilter}
                onChange={(e) => setViewFilter(e.target.value as MocViewFilter)}
                style={toolbarSelectStyle}
              >
                {mocViewOptions.map((option) => (
                  <option key={option} value={option}>
                    {option === "Recent" ? "Recently Created" : option}
                  </option>
                ))}
              </select>
            </>
          </ImsFilterPanel>

          <div style={tableInfoRowStyle}>
            Showing <strong>{filteredReports.length}</strong> of <strong>{reports.length}</strong> MOC records
          </div>

          {loading ? (
            <div style={emptyBoardStyle}>Loading MOC records...</div>
          ) : filteredReports.length === 0 ? (
            <div style={emptyBoardStyle}>
              {viewFilter === "Expired Temporary"
                ? "No expired temporary MOCs match the current filters."
                : viewFilter === "Expiry Soon"
                ? "No temporary MOCs nearing expiry match the current filters."
                : viewFilter === "Draft Ageing"
                ? "No draft MOCs older than 14 days match the current filters."
                : viewFilter === "Recent"
                ? "No recently created MOCs match the current filters."
                : "No MOC records match the current filters."}
            </div>
          ) : (
            <div className="ims-register-shell" style={registerTableWrapStyle}>
              <div className="ims-register-head" style={mocRegisterHeadStyle}>
                <div>MOC Report No.</div>
                <div>MOC Report Title</div>
                <div>Project / Worksite Address</div>
                <div>MOC Coordinator</div>
                <div>Responsible ENS Manager / Supervisor</div>
                <div>Change Type</div>
                <div>Status</div>
                <div>Created / Updated</div>
                <div>PDF</div>
              </div>

              <div style={registerBodyStyle}>
                {filteredReports.map((report) => {
                  const active = selectedReportId === report.id;
                  const statusTone = getStatusTone(report.status);
                  const typeTone = getChangeTypeTone(report.change_type);

                  return (
                    <button
                      className="ims-register-row"
                      aria-pressed={active}
                      data-selected={active ? "true" : "false"}
                      key={report.id}
                      type="button"
                      style={{
                        ...mocRegisterRowStyle,
                        background: active ? "#eef7f8" : "#ffffff",
                      }}
                      onClick={() => {
                        openBundle(report.id);
                        scrollToDetailPanel();
                      }}
                    >
                      <div style={registerSimpleTextStyle}>{report.moc_report_no}</div>
                      <div>
                        <div style={registerTitleStyle}>{report.moc_report_title || "Untitled MOC"}</div>
                        <div style={registerDescriptionStyle}>
                          {report.proposed_change_description || "No change description entered yet."}
                        </div>
                      </div>
                      <div style={registerSimpleTextStyle}>
                        {report.project_worksite_address || "-"}
                        {report.applies_to.length ? <div style={registerDescriptionStyle}>Applies to: {report.applies_to.join(", ")}</div> : null}
                      </div>
                      <div style={registerSimpleTextStyle}>{report.moc_coordinator_name || "-"}</div>
                      <div style={registerSimpleTextStyle}>{report.responsible_manager_name || "-"}</div>
                      <div>
                        <span style={{ ...badgeStyle, background: typeTone.bg, color: typeTone.color }}>
                          {report.change_type}
                        </span>
                        {report.change_type === "Temporary" ? (
                          <div style={{ ...temporaryMetaStyle, ...getTemporaryValidityTone(report) }}>
                            {getTemporaryValidityLabel(report)}
                          </div>
                        ) : null}
                      </div>
                      <div>
                        <span style={{ ...badgeStyle, background: statusTone.bg, color: statusTone.color }}>
                          {report.status}
                        </span>
                      </div>
                      <div style={registerSimpleTextStyle}>{formatDateTime(buildRegisterUpdatedAt(report))}</div>
                      <div>
                        <button
                          type="button"
                          style={secondaryButtonSmall}
                          onClick={(event) => {
                            event.stopPropagation();
                            void generatePdfFor(report.id);
                          }}
                          disabled={generatingPdf}
                        >
                          PDF
                        </button>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </SectionCard>

        {selectedReport ? (
          <SectionCard sectionRef={detailPanelRef} title="Detail Panel" subtitle="Full MOC form editor. The saved record stays table-led, and this panel appears only when needed.">
            <div style={detailHeaderStyle}>
              <div>
                <div style={detailRecordNumberStyle}>{detailReport.moc_report_no}</div>
                <h3 style={detailRecordTitleStyle}>{detailReport.moc_report_title || "Untitled MOC"}</h3>
                <div style={detailWorkflowHintStyle}>{detailWorkflowMessage}</div>
              </div>
              <div style={detailHeaderActionsStyle}>
                <span
                  style={{
                    ...badgeStyle,
                    background: getStatusTone(detailReport.status).bg,
                    color: getStatusTone(detailReport.status).color,
                  }}
                >
                  {detailReport.status}
                </span>
                {nextWorkflowStatus ? (
                  <button
                    type="button"
                    style={workflowButtonStyle}
                    onClick={() => void progressSelectedMoc(nextWorkflowStatus)}
                    disabled={saving || !canEditMoc}
                  >
                    {getWorkflowButtonLabel(detailReport.status)}
                  </button>
                ) : null}
                <button
                  type="button"
                  style={secondaryButtonStyle}
                  onClick={hideDetailPanel}
                >
                  Hide Panel
                </button>
              </div>
            </div>

            <MocViewToggle view={detailView} onChange={chooseDetailView} />
            <MocStageBar stage={detailStage} onChange={openDetailStage} checks={workbenchChecks} />
            <div style={detailView === "split" ? workbenchGridStyle : { ...workbenchGridStyle, gridTemplateColumns: "1fr" }}>
            <div style={detailView === "report" ? { ...subSectionStackStyle, display: "none" } : subSectionStackStyle}>
              {detailReport.project_key ? (
                <DetailSubsection title="PROJECT REPORTING" visible={detailStage === "describe"}>
                  <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditMoc || detailReport.status === "Closed"}>
                    <div style={detailFormGridStyle}>
                      {detailParts.length ? (
                      <div style={{ gridColumn: "1 / -1" }}>
                        <Field group label="Applies to">
                          <div style={segmentedWrapWideStyle}>
                            {[...detailParts, "All"].map((part) => {
                              const active = detailReport.applies_to.includes(part);
                              return (
                                <button
                                  key={part}
                                  type="button"
                                  style={{
                                    ...segmentedButtonStyle,
                                    ...segmentedButtonFillStyle,
                                    background: active ? "#EEF7F8" : "#ffffff",
 borderColor: active ? "#005670" : "#D0D0CE",
                                    color: active ? "#005670" : "#000000",
                                  }}
                                  onClick={() => {
                                    if (part === "All") return updateDetailField("applies_to", ["All"]);
                                    const without = detailReport.applies_to.filter((item) => item !== "All" && item !== part);
                                    updateDetailField("applies_to", active ? without : [...without, part]);
                                  }}
                                >
                                  {part}
                                </button>
                              );
                            })}
                          </div>
                        </Field>
                      </div>
                      ) : null}
                      <Field label="Client reference (as the client wrote it)">
                        <input
                          value={detailReport.client_reference}
                          onChange={(e) => updateDetailField("client_reference", e.target.value)}
                          style={inputStyle}
                        />
                      </Field>
                      <Field label="Implementation from">
                        <input
                          type="date"
                          value={detailReport.implementation_from}
                          onChange={(e) => updateDetailField("implementation_from", e.target.value)}
                          style={inputStyle}
                        />
                      </Field>
                      <Field label="Implementation to">
                        <input
                          type="date"
                          value={detailReport.implementation_to}
                          onChange={(e) => updateDetailField("implementation_to", e.target.value)}
                          style={inputStyle}
                        />
                      </Field>
                      <div style={{ gridColumn: "1 / -1" }}>
                        <Field label="Next step (shown in the monthly report)">
                          <input
                            value={detailReport.next_step}
                            onChange={(e) => updateDetailField("next_step", e.target.value)}
                            style={inputStyle}
                          />
                        </Field>
                      </div>
                      <Field group label="Next step owner">
                        <PersonPicker
                          value={detailReport.next_step_owner}
                          onChange={(name) => updateDetailField("next_step_owner", name)}
                          people={peopleOptions}
                          placeholder="Search people"
                          disabled={!canEditMoc || detailReport.status === "Closed"}
                        />
                      </Field>
                      <Field label="Next step due">
                        <input
                          type="date"
                          value={detailReport.next_step_due}
                          onChange={(e) => updateDetailField("next_step_due", e.target.value)}
                          style={inputStyle}
                        />
                      </Field>
                      <Field label="Status">
                        <label style={{ display: "inline-flex", gap: 8, alignItems: "center", minHeight: 40, fontWeight: 700 }}>
                          <input
                            type="checkbox"
                            checked={detailReport.status_to_confirm}
                            onChange={(e) => updateDetailField("status_to_confirm", e.target.checked)}
                          />
                          Status still to be confirmed
                        </label>
                      </Field>
                      <div style={{ gridColumn: "1 / -1" }}>
                        <Field label="Internal notes (never included in the client report)">
                          <textarea
                            value={detailReport.report_notes}
                            onChange={(e) => updateDetailField("report_notes", e.target.value)}
                            style={inputStyle}
                            rows={2}
                          />
                        </Field>
                      </div>
                    </div>
                  </fieldset>
                </DetailSubsection>
              ) : null}
              <DetailSubsection title="A. MOC REPORT DETAILS" visible={detailStage === "describe"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditCoreFields}>
                <div style={detailFormGridStyle}>
                  <Field label="MOC Report No.">
                    <input value={detailReport.moc_report_no} readOnly style={readOnlyInputStyle} />
                  </Field>
                  <Field label="Status">
                    <input value={detailReport.status} readOnly style={readOnlyInputStyle} />
                  </Field>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <Field gap={!detailReport.moc_report_title.trim()} label="MOC Report Title">
                      <input
                        value={detailReport.moc_report_title}
                        onChange={(e) => updateDetailField("moc_report_title", e.target.value)}
                        style={inputStyle}
                      />
                    </Field>
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <Field label="Project / Worksite Address">
                      <input
                        value={detailReport.project_worksite_address}
                        onChange={(e) => updateDetailField("project_worksite_address", e.target.value)}
                        style={inputStyle}
                      />
                    </Field>
                  </div>
                  <Field group gap={!detailReport.moc_coordinator_name.trim()} label="MOC Co-Ordinator Name">
                    <PersonPicker
                      value={detailReport.moc_coordinator_name}
                      onChange={(name) => updateDetailField("moc_coordinator_name", name)}
                      people={peopleOptions}
                      placeholder="Search people"
                      disabled={!canEditCoreFields}
                    />
                  </Field>
                  <Field label="MOC Co-Ordinator Position">
                    <input
                      value={detailReport.moc_coordinator_position}
                      onChange={(e) => updateDetailField("moc_coordinator_position", e.target.value)}
                      style={inputStyle}
                    />
                  </Field>
                  <Field group gap={!detailReport.responsible_manager_name.trim()} label="Responsible ENS Manager / Supervisor Name">
                    <PersonPicker
                      value={detailReport.responsible_manager_name}
                      onChange={(name) => updateDetailField("responsible_manager_name", name)}
                      people={peopleOptions}
                      placeholder="Search people"
                      disabled={!canEditCoreFields}
                    />
                  </Field>
                  <Field label="Responsible ENS Manager / Supervisor Position">
                    <input
                      value={detailReport.responsible_manager_position}
                      onChange={(e) => updateDetailField("responsible_manager_position", e.target.value)}
                      style={inputStyle}
                    />
                  </Field>
                </div>
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="B. CHANGE IDENTIFICATION" visible={detailStage === "describe"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditCoreFields}>
                <div style={detailFormGridStyle}>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <Field gap={!detailReport.proposed_change_description.trim()} label="Description of the change (proposed change)">
                      <textarea
                        value={detailReport.proposed_change_description}
                        onChange={(e) => updateDetailField("proposed_change_description", e.target.value)}
                        style={textareaStyle}
                      />
                    </Field>
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <Field gap={!detailReport.reason_for_change.trim()} label="Reason for the change">
                      <textarea
                        value={detailReport.reason_for_change}
                        onChange={(e) => updateDetailField("reason_for_change", e.target.value)}
                        style={textareaStyle}
                      />
                    </Field>
                  </div>
                  <div style={detailChangeTypeRowStyle}>
                    <Field label="Is the change">
                      <div style={segmentedWrapWideStyle}>
                        {(["Permanent", "Temporary"] as ChangeType[]).map((option) => (
                          <button
                            key={option}
                            type="button"
                            style={{
                              ...segmentedButtonStyle,
                              ...segmentedButtonFillStyle,
                              background: detailReport.change_type === option ? "#EEF7F8" : "#ffffff",
 borderColor: detailReport.change_type === option ? "#005670" : "#D0D0CE",
                              color: detailReport.change_type === option ? "#005670" : "#000000",
                              opacity: canEditStructural ? 1 : 0.65,
                            }}
                            disabled={!canEditStructural}
                            onClick={() => updateDetailField("change_type", option)}
                          >
                            {option}
                          </button>
                        ))}
                      </div>
                    </Field>
                    <div style={detailTemporaryDatesStyle}>
                      <Field label="If Temporary, From">
                        <input
                          type="date"
                          value={detailReport.temporary_valid_from}
                          onChange={(e) => updateDetailField("temporary_valid_from", e.target.value)}
                          style={inputStyle}
                        />
                      </Field>
                      <Field label="If Temporary, To">
                        <input
                          type="date"
                          value={detailReport.temporary_valid_to}
                          onChange={(e) => updateDetailField("temporary_valid_to", e.target.value)}
                          style={inputStyle}
                        />
                      </Field>
                    </div>
                  </div>
                  {detailReport.change_type === "Temporary" ? (
                    <div style={detailTemporaryHintStyle}>
                      {getTemporaryValidityLabel(detailReport) || "Set temporary validity dates to track expiry."}
                    </div>
                  ) : null}
                  <div style={{ gridColumn: "1 / -1" }}>
                    <Field label="How will the change be implemented?">
                      <textarea
                        value={detailReport.implementation_plan}
                        onChange={(e) => updateDetailField("implementation_plan", e.target.value)}
                        style={textareaStyle}
                      />
                    </Field>
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <Field label="Supporting documentation note / field">
                      <textarea
                        value={detailReport.supporting_documentation_note}
                        onChange={(e) => updateDetailField("supporting_documentation_note", e.target.value)}
                        style={textareaStyle}
                      />
                    </Field>
                  </div>
                </div>
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="C. ACTION PLAN" visible={detailStage === "plan"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditImplementationFields}>
                <div style={actionPlanIntroStyle}>
                  <div>
                    <strong style={actionPlanIntroTitleStyle}>MOC implementation actions</strong>
                    <span style={actionPlanIntroTextStyle}>
                      Every action with a description is automatically linked to central Action Management on save, and kept in sync with any edits here, so it gets ownership, reminders, and reporting there too.
                    </span>
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}>
                  <span style={quietHintTextStyle}>Tip: paste rows from Excel (Action, Owner, Target, Status) into any Action cell to add them all.</span>
                  <Link href={`/actions?search=${encodeURIComponent(detailReport.moc_report_no)}`} style={centralActionLinkStyle}>
                    View in Action Management ↗
                  </Link>
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table style={gridTableStyle}>
                    <thead>
                      <tr>
                        <th style={gridHeadCellStyle}>No.</th>
                        <th style={gridHeadCellStyle}>Action</th>
                        <th style={gridHeadCellStyle}>Owner</th>
                        <th style={gridHeadCellStyle}>Target</th>
                        <th style={gridHeadCellStyle}>Status</th>
                        <th style={gridHeadCellStyle}>Files</th>
                        <th style={gridHeadCellStyle}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailActionItems.map((row, index) => {
                        const rowFiles = actionAttachments.filter((file) => file.action_item_link_key === row.link_key);
                        return (
                          <tr key={`${row.id || "new"}-${index}`}>
                            <td style={{ ...gridCellStyle, width: 44, textAlign: "center", color: "#53565A", fontSize: 12, paddingTop: 11 }}>
                              {row.action_no || index + 1}
                            </td>
                            <td style={{ ...gridCellStyle, minWidth: 260 }}>
                              <textarea
                                rows={2}
                                value={row.description}
                                onChange={(e) => updateActionRow(index, "description", e.target.value)}
                                onPaste={(e) => pasteActionRows(index, e)}
                                className="ims-moc-cell" style={{ ...gridInputStyle, resize: "vertical" }}
                                aria-label={`Action ${index + 1} description`}
                              />
                            </td>
                            <td style={{ ...gridCellStyle, minWidth: 150 }}>
                              <PersonPicker
                                compact
                                value={row.responsible_person}
                                onChange={(name) => updateActionRow(index, "responsible_person", name)}
                                people={peopleOptions}
                                placeholder="Owner"
                                disabled={!canEditImplementationFields}
                                ariaLabel={`Action ${index + 1} owner`}
                              />
                            </td>
                            <td style={{ ...gridCellStyle, minWidth: 130 }}>
                              <input
                                type="date"
                                value={row.target_date}
                                onChange={(e) => updateActionRow(index, "target_date", e.target.value)}
                                className="ims-moc-cell" style={gridInputStyle}
                                aria-label={`Action ${index + 1} target date`}
                              />
                            </td>
                            <td style={{ ...gridCellStyle, minWidth: 110 }}>
                              <select
                                value={normaliseActionPlanStatus(row.status)}
                                onChange={(e) => updateActionRow(index, "status", e.target.value)}
                                className="ims-moc-cell" style={gridInputStyle}
                                aria-label={`Action ${index + 1} status`}
                              >
                                {actionPlanStatusOptions.map((option) => (
                                  <option key={option} value={option}>
                                    {option}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td style={{ ...gridCellStyle, minWidth: 130, padding: "6px 8px" }}>
                              {rowFiles.map((file) => (
                                <div key={file.id} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
                                  <button
                                    type="button"
                                    style={actionAttachmentLinkButtonStyle}
                                    onClick={() => void openActionAttachment(file)}
                                    disabled={actionAttachmentActionId === file.id}
                                  >
                                    📎 {file.file_name}
                                  </button>
                                  <button
                                    type="button"
                                    style={actionAttachmentRemoveButtonStyle}
                                    onClick={() => void removeActionAttachment(file)}
                                    disabled={!canEditImplementationFields || actionAttachmentActionId === file.id}
                                  >
                                    ✕
                                  </button>
                                </div>
                              ))}
                              <label style={{ fontSize: 12, color: "#005670", cursor: "pointer", fontWeight: 700 }}>
                                {row.link_key && uploadingActionAttachmentKey === row.link_key ? "Uploading..." : "+ Add file"}
                                <input
                                  type="file"
                                  multiple
                                  style={hiddenFileInputStyle}
                                  disabled={Boolean(uploadingActionAttachmentKey) || !canEditImplementationFields}
                                  onChange={(e) => {
                                    void uploadActionAttachment(row.link_key, e.target.files);
                                    e.currentTarget.value = "";
                                  }}
                                />
                              </label>
                            </td>
                            <td style={{ ...gridCellStyle, padding: "6px 8px", whiteSpace: "nowrap" }}>
                              <RowOrderControls
                                index={index}
                                total={detailActionItems.length}
                                onMove={(direction) => moveActionRow(index, direction)}
                                disabled={!canEditImplementationStructure}
                              />
                              <button
                                type="button"
                                style={removeRowButtonStyle}
                                onClick={() => removeActionRow(index)}
                                disabled={!canEditImplementationStructure}
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <RepeatTableToolbar
                  onAdd={addActionRow}
                  label="Add Action Row"
                  disabled={!canEditImplementationStructure}
                />
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="D. CHANGE IMPACT" visible={detailStage === "assess"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditCoreFields}>
                <div style={impactGridStyle}>
                  <ImpactToggle
                    label="Health & Safety"
                    checked={detailReport.impact_health_safety}
                    onToggle={() => toggleImpactField("impact_health_safety")}
                  />
                  <ImpactToggle
                    label="Environment"
                    checked={detailReport.impact_environment}
                    onToggle={() => toggleImpactField("impact_environment")}
                  />
                  <ImpactToggle
                    label="Quality"
                    checked={detailReport.impact_quality}
                    onToggle={() => toggleImpactField("impact_quality")}
                  />
                  <ImpactToggle label="SCM" checked={detailReport.impact_scm} onToggle={() => toggleImpactField("impact_scm")} />
                  <ImpactToggle
                    label="Schedule"
                    checked={detailReport.impact_schedule}
                    onToggle={() => toggleImpactField("impact_schedule")}
                  />
                  <ImpactToggle
                    label="Equipment"
                    checked={detailReport.impact_equipment}
                    onToggle={() => toggleImpactField("impact_equipment")}
                  />
                  <ImpactToggle
                    label="Fabrication Opps"
                    checked={detailReport.impact_fabrication_opps}
                    onToggle={() => toggleImpactField("impact_fabrication_opps")}
                  />
                  <ImpactToggle
                    label="Engineering"
                    checked={detailReport.impact_engineering}
                    onToggle={() => toggleImpactField("impact_engineering")}
                  />
                  <ImpactToggle
                    label="Marine operations"
                    checked={detailReport.impact_marine_operations}
                    onToggle={() => toggleImpactField("impact_marine_operations")}
                  />
                  <ImpactToggle
                    label="Organization"
                    checked={detailReport.impact_organization}
                    onToggle={() => toggleImpactField("impact_organization")}
                  />
                  <ImpactToggle
                    label="Regulatory"
                    checked={detailReport.impact_regulatory}
                    onToggle={() => toggleImpactField("impact_regulatory")}
                  />
                  <ImpactToggle
                    label="Documentation"
                    checked={detailReport.impact_documentation}
                    onToggle={() => toggleImpactField("impact_documentation")}
                  />
                  <ImpactToggle
                    label="Reputation"
                    checked={detailReport.impact_reputation}
                    onToggle={() => toggleImpactField("impact_reputation")}
                  />
                  <ImpactToggle
                    label="SIMOPS"
                    checked={detailReport.impact_simops}
                    onToggle={() => toggleImpactField("impact_simops")}
                  />
                  <ImpactToggle
                    label="Other"
                    checked={detailReport.impact_other}
                    onToggle={() => toggleImpactField("impact_other")}
                  />
                </div>

                {detailReport.impact_other ? (
                  <div style={{ marginTop: 12 }}>
                    <Field label="Other (specify)">
                      <input
                        value={detailReport.impact_other_text}
                        onChange={(e) => updateDetailField("impact_other_text", e.target.value)}
                        style={inputStyle}
                      />
                    </Field>
                  </div>
                ) : null}
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="E. AFFECTED DOCUMENTATION" visible={detailStage === "plan"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditCoreFields}>
                <SimpleDocumentTable
                  rows={detailAffectedDocuments}
                  onChange={updateAffectedDocumentRow}
                  onRemove={removeAffectedDocumentRow}
                  onMove={moveAffectedDocumentRow}
                  disabled={!canEditStructural}
                />
                <RepeatTableToolbar onAdd={addAffectedDocumentRow} label="Add Document Row" disabled={!canEditStructural} />
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="F. RISK MANAGEMENT" visible={detailStage === "assess"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditCoreFields}>
                <SimpleDocumentTable
                  rows={detailRiskDocuments}
                  onChange={updateRiskDocumentRow}
                  onRemove={removeRiskDocumentRow}
                  onMove={moveRiskDocumentRow}
                  disabled={!canEditStructural}
                />
                <RepeatTableToolbar onAdd={addRiskDocumentRow} label="Add Risk Document Row" disabled={!canEditStructural} />

                <div style={{ marginTop: 16 }} />
                <div style={detailFormGridStyle}>
                  <Field label="Is a HIRA required?">
                    <select
                      value={detailReport.hira_required}
                      onChange={(e) => updateDetailField("hira_required", e.target.value as YesNoNa)}
                      style={inputStyle}
                    >
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                      <option value="N/A">N/A</option>
                    </select>
                  </Field>
                  <Field label="If No, give reasons why">
                    <input
                      value={detailReport.hira_reason}
                      onChange={(e) => updateDetailField("hira_reason", e.target.value)}
                      style={inputStyle}
                    />
                  </Field>
                  <Field label="Change in lifting philosophy?">
                    <select
                      value={detailReport.lifting_change_status}
                      onChange={(e) => updateDetailField("lifting_change_status", e.target.value as YesNoNa)}
                      style={inputStyle}
                    >
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                      <option value="N/A">N/A</option>
                    </select>
                  </Field>
                  <Field label="Describe change">
                    <input
                      value={detailReport.lifting_change_description}
                      onChange={(e) => updateDetailField("lifting_change_description", e.target.value)}
                      style={inputStyle}
                    />
                  </Field>
                  <Field label="Change in PTW philosophy?">
                    <select
                      value={detailReport.ptw_change_status}
                      onChange={(e) => updateDetailField("ptw_change_status", e.target.value as YesNoNa)}
                      style={inputStyle}
                    >
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                      <option value="N/A">N/A</option>
                    </select>
                  </Field>
                  <Field label="Describe change">
                    <input
                      value={detailReport.ptw_change_description}
                      onChange={(e) => updateDetailField("ptw_change_description", e.target.value)}
                      style={inputStyle}
                    />
                  </Field>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <Field label="Environmental Impact (Describe)">
                      <textarea
                        value={detailReport.environmental_impact_description}
                        onChange={(e) => updateDetailField("environmental_impact_description", e.target.value)}
                        style={textareaStyle}
                      />
                    </Field>
                  </div>
                </div>
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="G. HAZARDS & MITIGATING ACTIONS" visible={detailStage === "assess"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditImplementationFields}>
                <div style={detailFormGridStyle}>
                  <div>
                    <Field gap={!detailReport.hazard_risks_description.trim()} label="Describe potential Hazards & Risks">
                      <textarea
                        value={detailReport.hazard_risks_description}
                        onChange={(e) => updateDetailField("hazard_risks_description", e.target.value)}
                        style={tallTextareaStyle}
                      />
                    </Field>
                  </div>
                  <div>
                    <Field gap={!detailReport.proposed_risk_mitigations.trim()} label="Proposed Risk Mitigations">
                      <textarea
                        value={detailReport.proposed_risk_mitigations}
                        onChange={(e) => updateDetailField("proposed_risk_mitigations", e.target.value)}
                        style={tallTextareaStyle}
                      />
                    </Field>
                  </div>
                </div>
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="H. COST REVIEW" visible={detailStage === "assess"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditImplementationFields}>
                <Field gap={!detailReport.cost_review_description.trim()} label="Description of cost impact (incl. future savings)">
                  <textarea
                    value={detailReport.cost_review_description}
                    onChange={(e) => updateDetailField("cost_review_description", e.target.value)}
                    style={textareaStyle}
                  />
                </Field>
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="I. SCHEDULE REVIEW" visible={detailStage === "assess"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditImplementationFields}>
                <Field gap={!detailReport.schedule_review_description.trim()} label="Description of the schedule impact (incl. future savings)">
                  <textarea
                    value={detailReport.schedule_review_description}
                    onChange={(e) => updateDetailField("schedule_review_description", e.target.value)}
                    style={textareaStyle}
                  />
                </Field>
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="J. SUPPORTING DOCUMENTATION AND INFORMATION" visible={detailStage === "plan"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditImplementationFields}>
                <div style={detailFormGridStyle}>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <Field label="Supporting documentation and information">
                      <textarea
                        value={detailReport.supporting_documentation_information}
                        onChange={(e) => updateDetailField("supporting_documentation_information", e.target.value)}
                        style={tallTextareaStyle}
                      />
                    </Field>
                  </div>
                  <Field label="Variation Order Reference No.">
                    <input
                      value={detailReport.variation_order_reference_no}
                      onChange={(e) => updateDetailField("variation_order_reference_no", e.target.value)}
                      style={inputStyle}
                    />
                  </Field>
                  <Field label="N/A">
                    <label style={checkToggleStyle}>
                      <input
                        type="checkbox"
                        checked={detailReport.variation_order_na}
                        onChange={() => updateDetailField("variation_order_na", !detailReport.variation_order_na)}
                      />
                      <span>Variation order not applicable</span>
                    </label>
                  </Field>
                </div>
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="Supporting Documents">
                <div style={attachmentSectionIntroStyle}>
                  Upload and manage MOC-specific supporting files such as procedures, drawings, HIRAs, client documents, screenshots, or implementation evidence.
                </div>

                <div style={attachmentToolbarStyle}>
                  <label
                    htmlFor="moc-attachment-upload"
                    style={{
                      ...secondaryButtonStyle,
                      opacity: uploadingAttachments || !canManageAttachments ? 0.6 : 1,
                      cursor: uploadingAttachments || !canManageAttachments ? "not-allowed" : "pointer",
                    }}
                  >
                    {uploadingAttachments ? "Uploading..." : "Upload Document"}
                    <input
                      id="moc-attachment-upload"
                      type="file"
                      multiple
                      accept={allowedMocAttachmentExtensions.join(",")}
                      onChange={(event) => void handleAttachmentUpload(event)}
                      style={hiddenFileInputStyle}
                      disabled={uploadingAttachments || !canManageAttachments}
                    />
                  </label>
                  <div style={attachmentToolbarHintStyle}>
                    {canManageAttachments
                      ? "Files remain attached to this MOC record and can be opened or removed here."
                      : "Closed MOCs are read-only. Supporting documents can still be viewed."}
                  </div>
                </div>

                {selectedReportAttachments.length === 0 ? (
                  <div style={attachmentEmptyStateStyle}>No supporting documents uploaded for this MOC yet.</div>
                ) : (
                  <div style={attachmentListStyle}>
                    {selectedReportAttachments.map((file) => (
                      <div key={file.id} style={attachmentRowStyle}>
                        <div style={{ minWidth: 0 }}>
                          <div style={attachmentFileNameStyle}>{file.file_name}</div>
                          <div style={attachmentMetaStyle}>
                            {formatFileSize(file.file_size)} | {file.content_type || "Unknown type"} | Uploaded{" "}
                            {formatDateTime(file.uploaded_at)}
                          </div>
                        </div>
                        <div style={attachmentActionsStyle}>
                          <button
                            type="button"
                            style={secondaryButtonSmall}
                            onClick={() => void openAttachment(file)}
                            disabled={attachmentActionId === file.id}
                          >
                            Open / Download
                          </button>
                          <button
                            type="button"
                            style={removeRowButtonStyle}
                            onClick={() => void removeAttachment(file)}
                            disabled={!canManageAttachments || attachmentActionId === file.id}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </DetailSubsection>

              <DetailSubsection title="K. REVIEW AND ENDORSEMENT" visible={detailStage === "signoff"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditReviewSections}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}>
                  <span style={quietHintTextStyle}>
                    Nobody is chosen for you. For each party that needs to see this MOC, tick Approve (needs a decision) or Inform (for information only) and choose a person. Each person is emailed a link with a PDF summary.
                  </span>
                  <button
                    type="button"
                    style={sendSignoffButtonStyle}
                    onClick={() => void sendAllReviewSignoffs()}
                    disabled={!canEditReviewSections || Boolean(sendingSignoffKey)}
                  >
                    Email all chosen reviewers
                  </button>
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table style={gridTableStyle}>
                    <thead>
                      <tr>
                        <th style={gridHeadCellStyle}>Involved party</th>
                        <th style={gridHeadCellStyle}>Person</th>
                        <th style={gridHeadCellStyle}>Position</th>
                        <th style={{ ...gridHeadCellStyle, textAlign: "center" }}>Approve</th>
                        <th style={{ ...gridHeadCellStyle, textAlign: "center" }}>Inform</th>
                        <th style={gridHeadCellStyle}>Decision</th>
                        <th style={gridHeadCellStyle}>Email</th>
                        <th style={gridHeadCellStyle}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailReviewRows.map((row, index) => (
                        <tr key={`${row.id || "new"}-${index}`}>
                          <td style={{ ...gridCellStyle, verticalAlign: "middle", minWidth: 130 }}>
                            <input
                              value={row.involved_party}
                              onChange={(e) => updateReviewRow(index, "involved_party", e.target.value)}
                              className="ims-moc-cell" style={{ ...gridInputStyle, fontWeight: 700 }}
                              aria-label={`Review row ${index + 1} party`}
                            />
                          </td>
                          <td style={{ ...gridCellStyle, verticalAlign: "middle", minWidth: 190, padding: "4px 6px" }}>
                            <PersonPicker
                              compact
                              value={row.name}
                              onChange={(name) => updateReviewRow(index, "name", name)}
                              people={peopleOptions}
                              placeholder="Choose a person"
                              disabled={!canEditReviewSections}
                              ariaLabel={`Review row ${index + 1} person`}
                            />
                          </td>
                          <td style={{ ...gridCellStyle, verticalAlign: "middle", minWidth: 130 }}>
                            <input
                              value={row.position}
                              onChange={(e) => updateReviewRow(index, "position", e.target.value)}
                              className="ims-moc-cell" style={gridInputStyle}
                              aria-label={`Review row ${index + 1} position`}
                            />
                          </td>
                          <td style={{ ...gridCellStyle, verticalAlign: "middle", textAlign: "center" }}>
                            <input
                              type="checkbox"
                              checked={row.approve_flag}
                              onChange={(e) => updateReviewRow(index, "approve_flag", e.target.checked)}
                              aria-label={`Approve: ${row.involved_party}`}
                            />
                          </td>
                          <td style={{ ...gridCellStyle, verticalAlign: "middle", textAlign: "center" }}>
                            <input
                              type="checkbox"
                              checked={row.inform_flag}
                              onChange={(e) => updateReviewRow(index, "inform_flag", e.target.checked)}
                              aria-label={`Inform: ${row.involved_party}`}
                            />
                          </td>
                          <td style={{ ...gridCellStyle, verticalAlign: "middle", minWidth: 150, padding: "10px 8px", fontSize: 12.5 }}>
                            {row.approved_value === "Yes" ? "Approved" : row.approved_value === "No" ? "Rejected" : "Awaiting"}
                            {row.review_date ? ` - ${getPdfDate(row.review_date)}` : ""}
                            {row.comments ? <div style={{ color: "#53565A", marginTop: 2 }}>“{row.comments}”</div> : null}
                          </td>
                          <td style={{ ...gridCellStyle, verticalAlign: "middle", minWidth: 210, padding: "6px 8px" }}>
                            <SignoffStatusControl
                              centered
                              request={signoffRequestFor("moc_review_endorsement_rows", index)}
                              recipientName={row.name}
                              disabled={!canEditReviewSections}
                              sending={sendingSignoffKey === `moc_review_endorsement_rows:${index}`}
                              blockedHint={!row.approve_flag && !row.inform_flag ? "Not included" : undefined}
                              sendLabel={row.approve_flag ? "Send for Sign-Off" : "Send for Information"}
                              onSend={() =>
                                void sendSignoffRequest(
                                  "moc_review_endorsement_rows",
                                  index,
                                  row.involved_party || `Review row ${index + 1}`,
                                  row.name,
                                  row.approve_flag ? "decision" : "inform"
                                )
                              }
                            />
                          </td>
                          <td style={{ ...gridCellStyle, verticalAlign: "middle", padding: "6px 8px", whiteSpace: "nowrap" }}>
                            <RowOrderControls
                              index={index}
                              total={detailReviewRows.length}
                              onMove={(direction) => moveReviewRow(index, direction)}
                              disabled={!canEditStructural}
                            />
                            <button type="button" style={removeRowButtonStyle} onClick={() => removeReviewRow(index)} disabled={!canEditStructural}>
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <RepeatTableToolbar onAdd={addReviewRow} label="Add Review Row" disabled={!canEditStructural} />
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="L. MOC CHANGE ACCEPTANCE" visible={detailStage === "signoff"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditReviewSections}>
                <SimpleSignoffTable
                  rows={detailAcceptanceRows}
                  onChange={updateAcceptanceRow}
                  onRemove={removeAcceptanceRow}
                  onMove={moveAcceptanceRow}
                  disabled={!canEditReviewSections}
                  peopleOptions={peopleOptions}
                  targetTable="moc_acceptance_rows"
                  signoffRequestFor={signoffRequestFor}
                  sendingSignoffKey={sendingSignoffKey}
                  onSendSignoff={sendSignoffRequest}
                />
                <RepeatTableToolbar onAdd={addAcceptanceRow} label="Add Acceptance Row" disabled={!canEditStructural} />
                </fieldset>
              </DetailSubsection>

              <DetailSubsection title="M. MOC CLOSE-OUT VERIFICATION" visible={detailStage === "signoff"}>
                <fieldset style={fieldsetResetStyle} data-ims-unstyled="true" disabled={!canEditCloseout}>
                <SimpleSignoffTable
                  rows={detailCloseoutRows}
                  onChange={updateCloseoutRow}
                  onRemove={removeCloseoutRow}
                  onMove={moveCloseoutRow}
                  disabled={!canEditCloseoutStructure}
                  peopleOptions={peopleOptions}
                  targetTable="moc_closeout_rows"
                  signoffRequestFor={signoffRequestFor}
                  sendingSignoffKey={sendingSignoffKey}
                  onSendSignoff={sendSignoffRequest}
                />
                <RepeatTableToolbar
                  onAdd={addCloseoutRow}
                  label="Add Close-Out Row"
                  disabled={!canEditCloseoutStructure}
                />
                </fieldset>
              </DetailSubsection>
            </div>
            {detailView !== "form" ? <MocLivePreview data={workbenchData} onJump={openDetailStage} wide={detailView === "report"} /> : null}
            </div>

            <div style={detailButtonRowStyle}>
              <button
                type="button"
                style={primaryButtonStyle}
                onClick={() => void saveSelectedMoc()}
                disabled={saving || !canSaveDetail}
              >
                {saving ? "Saving..." : "Save MOC"}
              </button>
              <button
                type="button"
                style={secondaryButtonStyle}
                onClick={() => void generatePdfFor(selectedReportId, true)}
                disabled={generatingPdf}
              >
                {generatingPdf ? "Generating PDF..." : "Generate PDF"}
              </button>
              <button
                type="button"
                style={secondaryButtonStyle}
                onClick={() => void generateWordFor(selectedReportId, true)}
                disabled={generatingWord}
              >
                {generatingWord ? "Generating Word..." : "Generate Word"}
              </button>
              <Link
                href={buildMocLinkedActionHref(detailReport)}
                style={{ ...secondaryButtonStyle, border: "1px solid #D0D0CE", color: "#005670", textDecoration: "none" }}
              >
                Generate Linked Action
              </Link>
              {detailReport.project_key ? null : (
                // Numbered project MOCs are never deleted: the client holds the number, so a withdrawn MOC is closed instead.
                <button
                  type="button"
                  style={dangerButtonStyle}
                  onClick={() => void deleteSelectedMoc()}
                  disabled={saving || !canEditMoc}
                >
                  Delete
                </button>
              )}
            </div>
          </SectionCard>
        ) : null}
      </section>
      ) : null}

      {activeView === "reports" ? (
        <section style={reportsGridStyle}>
          <SectionCard title="MOC Reports" subtitle="Generate controlled MOC PDF outputs from saved records.">
            <div style={reportActionGridStyle}>
              {reports.length === 0 ? (
                <div style={emptyBoardStyle}>No MOC records are available for reporting.</div>
              ) : (
                reports.slice(0, 12).map((report) => (
                  <button
                    key={report.id}
                    type="button"
                    style={reportActionCardStyle}
                    onClick={() => void generatePdfFor(report.id, selectedReportId === report.id)}
                    disabled={generatingPdf}
                  >
                    <span style={reportActionLabelStyle}>{report.moc_report_no || "MOC"}</span>
                    <strong style={reportActionTitleStyle}>{report.moc_report_title || "Untitled MOC"}</strong>
                    <span style={reportActionHintStyle}>
                      {report.status} | {report.change_type} | {formatDateTime(buildRegisterUpdatedAt(report))}
                    </span>
                  </button>
                ))
              )}
            </div>
          </SectionCard>
          {projectSeries.length ? (
            <SectionCard title="Client MOC register report" subtitle="The monthly Word and PDF register of a project's MOCs and open actions, read live from this module.">
              <div style={{ display: "grid", gap: 14 }}>
                <div style={{ maxWidth: 320 }}>
                  <Field label="Project">
                    <select value={reportProjectKey} onChange={(event) => setReportProjectKey(event.target.value)} style={inputStyle}>
                      {projectSeries.map((item) => (
                        <option key={item.series_key} value={item.project_key || ""}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                {reportProjectKey ? <MocRegisterAnnex key={reportProjectKey} projectKey={reportProjectKey} /> : null}
              </div>
            </SectionCard>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}

function SectionCard({
  title,
  subtitle,
  children,
  sectionRef,
}: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
  sectionRef?: RefObject<HTMLElement | null>;
}) {
  return (
    <section ref={sectionRef} style={{ ...panelStyle, scrollMarginTop: 12 }}>
      <div style={sectionHeaderStyle}>
        <h2 style={sectionTitleStyle}>{title}</h2>
        {subtitle ? <p style={sectionSubtitleStyle}>{subtitle}</p> : null}
      </div>
      {children || null}
    </section>
  );
}

function Field({ label, children, group = false, gap = false }: { label: string; children: ReactNode; group?: boolean; gap?: boolean }) {
  const content = (
    <>
      <span style={labelStyle}>{label}</span>
      {children}
      {gap ? (
        <span style={gapHintStyle}>
          <span style={gapDotStyle} aria-hidden="true" />
          The PDF and Word document print this blank
        </span>
      ) : null}
    </>
  );
  return group ? <div style={{ display: "block" }}>{content}</div> : <label style={{ display: "block" }}>{content}</label>;
}

// "A. MOC REPORT DETAILS" -> "A. MOC report details"
function sentenceTitle(title: string) {
  const lower = title.toLowerCase().replace(/\bmoc\b/g, "MOC").replace(/\bens\b/g, "ENS");
  return lower.replace(/^((?:[a-z]\.\s+)?)(\S)/, (_m, prefix: string, first: string) => prefix.toUpperCase() + first.toUpperCase());
}

function DetailSubsection({ title, children, visible = true }: { title: string; children: ReactNode; visible?: boolean }) {
  if (!visible) return null;
  return (
    <section style={detailCardStyle}>
      <div style={detailSectionTitleStyle}>{sentenceTitle(title)}</div>
      {children}
    </section>
  );
}

function RepeatTableToolbar({ onAdd, label, disabled }: { onAdd: () => void; label: string; disabled?: boolean }) {
  return (
    <div style={repeatToolbarStyle}>
      <button type="button" style={secondaryButtonStyle} onClick={onAdd} disabled={disabled}>
        {label}
      </button>
    </div>
  );
}

function RowOrderControls({
  index,
  total,
  onMove,
  disabled,
}: {
  index: number;
  total: number;
  onMove: (direction: -1 | 1) => void;
  disabled?: boolean;
}) {
  return (
    <div style={rowActionsStyle}>
      <button type="button" style={rowMoveButtonStyle} onClick={() => onMove(-1)} disabled={disabled || index === 0}>
        Up
      </button>
      <button type="button" style={rowMoveButtonStyle} onClick={() => onMove(1)} disabled={disabled || index === total - 1}>
        Down
      </button>
    </div>
  );
}

function ImpactToggle({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      style={{
        ...impactToggleStyle,
        background: checked ? "#ECECE7" : "#ffffff",
        borderColor: checked ? "#005670" : "#D0D0CE",
      }}
      onClick={onToggle}
    >
      <span style={{ ...impactCheckboxStyle, background: checked ? "#005670" : "#ffffff", color: checked ? "#ffffff" : "#000000" }}>
        {checked ? "x" : ""}
      </span>
      <span>{label}</span>
    </button>
  );
}

function signoffStatusTone(status: MocSignoffStatus) {
  if (status === "Approved") return { bg: "#ECECE7", color: "#005670" };
  if (status === "Rejected") return { bg: "#ECECE7", color: "#F93822" };
  if (status === "Needs Attention") return { bg: "#ECECE7", color: "#FFAD00" };
  if (status === "Informed") return { bg: "#ECECE7", color: "#53565A" };
  return { bg: "#D0D0CE", color: "#53565A" };
}

function SignoffStatusControl({
  request,
  recipientName,
  disabled,
  sending,
  onSend,
  blockedHint,
  sendLabel,
  centered = false,
}: {
  centered?: boolean;
  request: MocSignoffRequest | null;
  recipientName: string;
  disabled?: boolean;
  sending?: boolean;
  onSend: () => void;
  blockedHint?: string;
  sendLabel?: string;
}) {
  const tone = request ? signoffStatusTone(request.status) : null;
  return (
    <div style={centered ? { ...signoffStatusStackStyle, flexDirection: "column", justifyContent: "center", textAlign: "center", gap: 6 } : signoffStatusStackStyle}>
      {request ? (
        <>
          <span style={{ ...statusDotStyle, background: tone!.color }} />
          <span style={signoffStatusTextStyle}>
            <strong>{request.status}</strong> - sent to {request.recipient_name}
            {request.decided_at ? ` · ${formatDateTime(request.decided_at)}` : ""}
          </span>
          <button
            type="button"
            style={quietLinkButtonStyle}
            onClick={onSend}
            disabled={disabled || sending || !recipientName.trim() || Boolean(blockedHint)}
          >
            {sending ? "Sending..." : "Resend email"}
          </button>
        </>
      ) : blockedHint ? (
        <span style={quietHintTextStyle}>{blockedHint}</span>
      ) : (
        <>
          <span style={quietHintTextStyle}>Not yet sent for sign-off.</span>
          <button
            type="button"
            style={sendSignoffButtonStyle}
            onClick={onSend}
            disabled={disabled || sending || !recipientName.trim()}
          >
            {sending ? "Sending..." : sendLabel || "Send for Sign-Off"}
          </button>
        </>
      )}
    </div>
  );
}

function SimpleDocumentTable({
  rows,
  onChange,
  onRemove,
  onMove,
  disabled,
}: {
  rows: MocDocumentRow[];
  onChange: (index: number, key: keyof MocDocumentRow, value: string) => void;
  onRemove: (index: number) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  disabled?: boolean;
}) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={gridTableStyle}>
        <thead>
          <tr>
            <th style={gridHeadCellStyle}>Number</th>
            <th style={gridHeadCellStyle}>Title</th>
            <th style={gridHeadCellStyle}>Rev.</th>
            <th style={gridHeadCellStyle}></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.id || "new"}-${index}`}>
              <td style={{ ...gridCellStyle, minWidth: 140 }}>
                <input value={row.number} onChange={(e) => onChange(index, "number", e.target.value)} className="ims-moc-cell" style={gridInputStyle} aria-label={`Document ${index + 1} number`} />
              </td>
              <td style={{ ...gridCellStyle, minWidth: 220 }}>
                <input value={row.title} onChange={(e) => onChange(index, "title", e.target.value)} className="ims-moc-cell" style={gridInputStyle} aria-label={`Document ${index + 1} title`} />
              </td>
              <td style={{ ...gridCellStyle, width: 80 }}>
                <input value={row.rev} onChange={(e) => onChange(index, "rev", e.target.value)} className="ims-moc-cell" style={gridInputStyle} aria-label={`Document ${index + 1} revision`} />
              </td>
              <td style={{ ...gridCellStyle, padding: "6px 8px", whiteSpace: "nowrap" }}>
                <RowOrderControls index={index} total={rows.length} onMove={(direction) => onMove(index, direction)} disabled={disabled} />
                <button type="button" style={removeRowButtonStyle} onClick={() => onRemove(index)} disabled={disabled}>
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SimpleSignoffTable({
  rows,
  onChange,
  onRemove,
  onMove,
  disabled,
  peopleOptions,
  targetTable,
  signoffRequestFor,
  sendingSignoffKey,
  onSendSignoff,
}: {
  rows: MocSignoffRow[];
  onChange: (index: number, key: keyof MocSignoffRow, value: string | number) => void;
  onRemove: (index: number) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  disabled?: boolean;
  peopleOptions: PeopleOption[];
  targetTable: MocSignoffTargetTable;
  signoffRequestFor: (targetTable: MocSignoffTargetTable, sortOrder: number) => MocSignoffRequest | null;
  sendingSignoffKey: string;
  onSendSignoff: (
    targetTable: MocSignoffTargetTable,
    sortOrder: number,
    rowLabel: string,
    recipientName: string
  ) => void;
}) {
  return (
    <div style={repeatCardStackStyle}>
      {rows.map((row, index) => (
        <div key={`${row.id || "new"}-${index}`} style={repeatCardStyle}>
          <div style={repeatCardHeaderStyle}>
            <div>
              <div style={repeatCardKickerStyle}>Signoff row</div>
              <div style={repeatCardTitleStyle}>{row.role_label || `Signoff ${index + 1}`}</div>
            </div>
            <div style={rowActionsWrapStyle}>
              <RowOrderControls
                index={index}
                total={rows.length}
                onMove={(direction) => onMove(index, direction)}
                disabled={disabled}
              />
              <button type="button" style={removeRowButtonStyle} onClick={() => onRemove(index)} disabled={disabled}>
                Remove
              </button>
            </div>
          </div>
          <div style={signoffCardGridStyle}>
            <Field label="Role">
              <input value={row.role_label} onChange={(e) => onChange(index, "role_label", e.target.value)} style={inputStyle} />
            </Field>
            <Field group label="Name">
              <PersonPicker
                value={row.name}
                onChange={(name) => onChange(index, "name", name)}
                people={peopleOptions}
                placeholder="Choose a person"
                disabled={disabled}
              />
            </Field>
            <Field label="Position">
              <input value={row.position} onChange={(e) => onChange(index, "position", e.target.value)} style={inputStyle} />
            </Field>
            <Field label="Decided">
              <div style={readOnlyValueStyle}>{row.signoff_date ? getPdfDate(row.signoff_date) : "Awaiting decision"}</div>
            </Field>
            <div style={{ gridColumn: "1 / -1" }}>
              <Field label="Comments">
                <div style={readOnlyValueStyle}>{row.comments || "No comments returned."}</div>
              </Field>
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <Field label="Sign-Off">
                <SignoffStatusControl
                  request={signoffRequestFor(targetTable, index)}
                  recipientName={row.name}
                  disabled={disabled}
                  sending={sendingSignoffKey === `${targetTable}:${index}`}
                  onSend={() => onSendSignoff(targetTable, index, row.role_label || `Signoff ${index + 1}`, row.name)}
                />
              </Field>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}


const topGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: "18px",
  marginBottom: "20px",
};

const workspaceGridStyle: CSSProperties = {
  display: "grid",
  gap: "20px",
};

const kpiRowStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
  gap: "12px",
  marginBottom: "18px",
};

const mocViewNavStyle: CSSProperties = {
  display: "flex",
  gap: "10px",
  flexWrap: "wrap",
  marginBottom: "20px",
};

const viewButtonStyle: CSSProperties = {
  background: "#ECECE7",
  color: "#000000",
  border: "none",
  padding: "10px 14px",
  borderRadius: "10px",
  cursor: "pointer",
  fontWeight: 800,
  minHeight: "44px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  lineHeight: 1.2,
  boxSizing: "border-box",
};

const activeViewButtonStyle: CSSProperties = {
  ...viewButtonStyle,
  background: "#005670",
  color: "#ffffff",
};

const dashboardPanelGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
  gap: "16px",
  marginBottom: "20px",
};

const quickActionGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
  gap: "12px",
};

const quickActionCardStyle: CSSProperties = {
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  borderRadius: "14px",
  padding: "14px",
  cursor: "pointer",
  textAlign: "left",
  display: "grid",
  gap: "6px",
};

const quickActionLabelStyle: CSSProperties = {
  fontSize: "12px",
  fontWeight: 800,
  color: "#53565A",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
};

const quickActionValueStyle: CSSProperties = {
  fontSize: "28px",
  color: "#000000",
  lineHeight: 1,
};

const reportsGridStyle: CSSProperties = {
  display: "grid",
  gap: "16px",
  marginBottom: "20px",
};

const reportActionGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
  gap: "12px",
};

const reportActionCardStyle: CSSProperties = {
  ...quickActionCardStyle,
  minHeight: "150px",
};

const reportActionLabelStyle: CSSProperties = {
  ...quickActionLabelStyle,
};

const reportActionTitleStyle: CSSProperties = {
  fontSize: "18px",
  color: "#000000",
  lineHeight: 1.25,
};

const reportActionHintStyle: CSSProperties = {
  color: "#53565A",
  fontSize: "13px",
  lineHeight: 1.45,
};

const panelStyle: CSSProperties = {
  background: "white",
  borderRadius: "18px",
  padding: "20px",
  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.08)",
};

const sectionHeaderStyle: CSSProperties = {
  marginBottom: "16px",
};

const sectionTitleStyle: CSSProperties = {
  margin: 0,
  fontSize: "20px",
  color: "#000000",
};

const sectionSubtitleStyle: CSSProperties = {
  margin: "6px 0 0",
  color: "#53565A",
  fontSize: "14px",
};

const detailFormGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
  gap: "12px",
  alignItems: "start",
};

const detailChangeTypeRowStyle: CSSProperties = {
  gridColumn: "1 / -1",
  display: "grid",
  gridTemplateColumns: "minmax(220px, 1.05fr) minmax(280px, 0.95fr)",
  gap: "12px",
  alignItems: "end",
};

const starterFormGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: "12px",
};

const starterAlignedRowStyle: CSSProperties = {
  gridColumn: "1 / -1",
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr) minmax(220px, 0.9fr)",
  gap: "12px",
  alignItems: "end",
};

const detailTemporaryDatesStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "12px",
  alignItems: "end",
};

const inputStyle: CSSProperties = {
  width: "100%",
  minHeight: 42,
  padding: "10px 12px",
  borderRadius: 10,
  border: "1px solid #D0D0CE",
  background: "#ffffff",
  fontSize: 14,
  color: "#000000",
  boxSizing: "border-box",
};

const readOnlyInputStyle: CSSProperties = {
  ...inputStyle,
  background: "#F4F8F8",
  border: "1px dashed #D0D0CE",
  color: "#53565A",
};

const textareaStyle: CSSProperties = {
  ...inputStyle,
  minHeight: 96,
  resize: "vertical",
  fontFamily: "inherit",
};

const tallTextareaStyle: CSSProperties = {
  ...textareaStyle,
  minHeight: 130,
};

const labelStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 800,
  color: "#53565A",
  marginBottom: 6,
  display: "block",
};

const gapHintStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  marginTop: 6,
  fontSize: 12,
  fontWeight: 700,
  color: "#53565A",
};

const gapDotStyle: CSSProperties = { width: 8, height: 8, borderRadius: "50%", background: "#FFAD00", display: "inline-block", flex: "none" };

const segmentedWrapStyle: CSSProperties = {
  display: "inline-flex",
  gap: 6,
  flexWrap: "wrap",
};

const segmentedWrapWideStyle: CSSProperties = {
  ...segmentedWrapStyle,
  display: "flex",
  width: "100%",
  minWidth: 0,
};

const segmentedButtonStyle: CSSProperties = {
  minHeight: 42,
  padding: "0 16px",
  borderRadius: 10,
  border: "1px solid #D0D0CE",
  cursor: "pointer",
  fontWeight: 700,
};

const segmentedButtonFillStyle: CSSProperties = {
  flex: "1 1 0",
  justifyContent: "center",
  display: "inline-flex",
  minWidth: 0,
  whiteSpace: "nowrap",
};

const toolbarSelectStyle: CSSProperties = {
  ...inputStyle,
  minWidth: "180px",
};

const tableInfoRowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-start",
  gap: "4px",
  flexWrap: "wrap",
  color: "#53565A",
  fontSize: "13px",
  fontWeight: 700,
  margin: "12px 0",
};

const registerTableWrapStyle: CSSProperties = {
  overflowX: "auto",
  border: "1px solid #D0D0CE",
  borderRadius: "14px",
  background: "#ffffff",
  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.06)",
};

const mocRegisterHeadStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr 1.7fr 1.2fr 1.1fr 1.2fr 0.9fr 0.9fr 1.15fr 0.7fr",
  gap: "8px",
  padding: "9px 10px",
  background: "#005670",
  borderBottom: "1px solid #005670",
  fontSize: "10px",
  fontWeight: 800,
  color: "#ffffff",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  alignItems: "center",
};

const registerBodyStyle: CSSProperties = {
  overflowY: "visible",
};

const mocRegisterRowStyle: CSSProperties = {
  width: "100%",
  textAlign: "left",
  display: "grid",
  gridTemplateColumns: "1fr 1.7fr 1.2fr 1.1fr 1.2fr 0.9fr 0.9fr 1.15fr 0.7fr",
  gap: "8px",
  padding: "10px",
  border: "none",
  borderBottom: "1px solid #D0D0CE",
  cursor: "pointer",
  alignItems: "start",
};

const registerTitleStyle: CSSProperties = {
  fontSize: "12px",
  fontWeight: 800,
  color: "#000000",
  marginBottom: "6px",
};

const registerDescriptionStyle: CSSProperties = {
  fontSize: "13px",
  color: "#53565A",
  lineHeight: 1.45,
};

const registerSimpleTextStyle: CSSProperties = {
  fontSize: "13px",
  color: "#000000",
  fontWeight: 700,
};

const temporaryMetaStyle: CSSProperties = {
  marginTop: "6px",
  fontSize: "12px",
  fontWeight: 700,
  lineHeight: 1.35,
};

const detailHeaderStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "14px",
  alignItems: "center",
  flexWrap: "wrap",
  paddingBottom: "14px",
  marginBottom: "18px",
  borderBottom: "1px solid #D0D0CE",
};

const detailRecordNumberStyle: CSSProperties = {
  fontSize: "13px",
  fontWeight: 800,
  color: "#53565A",
};

const detailRecordTitleStyle: CSSProperties = {
  margin: "4px 0 0 0",
  fontSize: "22px",
  color: "#000000",
};

const detailWorkflowHintStyle: CSSProperties = {
  marginTop: "8px",
  fontSize: "13px",
  color: "#53565A",
  lineHeight: 1.45,
};

const detailHeaderActionsStyle: CSSProperties = {
  display: "flex",
  gap: "10px",
  flexWrap: "wrap",
  alignItems: "center",
};

const workflowButtonStyle: CSSProperties = {
  padding: "10px 16px",
  borderRadius: 10,
  border: "1px solid #005670",
  background: "#005670",
  color: "#ffffff",
  cursor: "pointer",
  fontWeight: 700,
};

const fieldsetResetStyle: CSSProperties = {
  margin: 0,
  padding: 0,
  border: "none",
  minWidth: 0,
};

const subSectionStackStyle: CSSProperties = {
  display: "grid",
  gap: "14px",
  minWidth: 0,
  alignContent: "start",
};

const detailCardStyle: CSSProperties = {
  display: "grid",
  gap: "12px",
  background: "#ffffff",
  border: "1px solid #D0D0CE",
  borderRadius: "12px",
  padding: "14px",
  minWidth: 0,
};

const workbenchGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 460px), 1fr))",
  gap: "16px",
  alignItems: "start",
};

const gridTableStyle: CSSProperties = { width: "100%", borderCollapse: "separate", borderSpacing: "0 6px" };
const gridHeadCellStyle: CSSProperties = { textAlign: "left", fontSize: 12, fontWeight: 800, color: "#53565A", padding: "0 4px 2px 0", whiteSpace: "nowrap" };
const gridCellStyle: CSSProperties = { padding: "0 4px 0 0", verticalAlign: "top" };
const gridInputStyle: CSSProperties = { width: "100%", minHeight: 38, border: "1px solid #D0D0CE", borderRadius: 10, background: "#F4F8F8", padding: "8px 10px", boxSizing: "border-box", font: "inherit", fontSize: 14, color: "#000000", minWidth: 0 };

const detailSectionTitleStyle: CSSProperties = {
  fontSize: "13px",
  fontWeight: 800,
  color: "#005670",
};

const detailTemporaryHintStyle: CSSProperties = {
  gridColumn: "1 / -1",
  marginTop: "-2px",
  marginBottom: "2px",
  padding: "10px 12px",
  borderRadius: "10px",
  border: "1px solid #ECECE7",
  background: "#ECECE7",
  color: "#000000",
  fontSize: "13px",
  fontWeight: 700,
};

const repeatToolbarStyle: CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  marginTop: "14px",
};

const tableEditorWrapStyle: CSSProperties = {
  display: "grid",
  gap: "10px",
  overflowX: "auto",
  paddingBottom: "4px",
};

const repeatCardStackStyle: CSSProperties = {
  display: "grid",
  gap: "14px",
};

const repeatCardStyle: CSSProperties = {
  border: "1px solid #D0D0CE",
  borderRadius: "16px",
  background: "#ffffff",
  padding: "14px",
  boxShadow: "0 1px 2px rgba(0, 0, 0, 0.05)",
};

const repeatCardHeaderStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "12px",
  alignItems: "flex-start",
  marginBottom: "12px",
  flexWrap: "wrap",
};

const repeatCardKickerStyle: CSSProperties = {
  fontSize: "11px",
  fontWeight: 800,
  color: "#53565A",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
};

const repeatCardTitleStyle: CSSProperties = {
  marginTop: "3px",
  fontSize: "15px",
  fontWeight: 900,
  color: "#000000",
};

const actionPlanCardGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(110px, 0.6fr) minmax(180px, 1fr) minmax(150px, 0.8fr) minmax(140px, 0.7fr)",
  gap: "12px",
};

const actionPlanIntroStyle: CSSProperties = {
  marginBottom: "12px",
  padding: "12px 14px",
  borderRadius: "14px",
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  color: "#000000",
};

const actionPlanIntroTitleStyle: CSSProperties = {
  display: "block",
  fontSize: "13px",
  fontWeight: 900,
  color: "#005670",
  marginBottom: "4px",
};

const actionPlanIntroTextStyle: CSSProperties = {
  display: "block",
  fontSize: "13px",
  lineHeight: 1.45,
  color: "#53565A",
};

const actionPlanCardTitleRowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  flexWrap: "wrap",
};

const actionPlanSummaryStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: "10px",
  marginBottom: "12px",
};

const miniMetaLabelStyle: CSSProperties = {
  display: "block",
  fontSize: "11px",
  fontWeight: 800,
  color: "#53565A",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  marginBottom: "3px",
};

const miniMetaValueStyle: CSSProperties = {
  display: "block",
  fontSize: "13px",
  color: "#000000",
  lineHeight: 1.35,
};

const centralActionLinkStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: "38px",
  padding: "9px 12px",
  borderRadius: "10px",
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  color: "#005670",
  fontSize: "13px",
  fontWeight: 800,
  textDecoration: "none",
  whiteSpace: "nowrap",
};

const optionsMenuStyle: CSSProperties = { position: "relative" };
const optionsSummaryStyle: CSSProperties = {
  listStyle: "none",
  cursor: "pointer",
  padding: "10px 12px",
  borderRadius: "8px",
  border: "1px solid #D0D0CE",
  background: "#ffffff",
  color: "#000000",
  fontSize: "13px",
  fontWeight: 800,
  userSelect: "none",
};
const optionsMenuPanelStyle: CSSProperties = {
  position: "absolute",
  zIndex: 40,
  right: 0,
  top: "calc(100% + 6px)",
  width: "220px",
  display: "grid",
  padding: "6px",
  borderRadius: "12px",
  border: "1px solid #D0D0CE",
  background: "#ffffff",
  boxShadow: "0 16px 35px rgba(15, 23, 42, 0.18)",
};
const optionsMenuItemStyle: CSSProperties = {
  display: "block",
  width: "100%",
  boxSizing: "border-box",
  border: 0,
  borderRadius: "8px",
  background: "transparent",
  padding: "10px 11px",
  color: "#000000",
  textAlign: "left",
  font: "inherit",
  fontSize: "13px",
  fontWeight: 700,
  cursor: "pointer",
};

const actionAttachmentListStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: "8px",
};
const actionAttachmentChipStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  border: "1px solid #D0D0CE",
  borderRadius: "10px",
  background: "#ECECE7",
  padding: "8px 10px",
  fontSize: "13px",
  color: "#000000",
};
const actionAttachmentLinkButtonStyle: CSSProperties = {
  border: "1px solid #D0D0CE",
  borderRadius: "999px",
  background: "#ffffff",
  color: "#005670",
  fontWeight: 700,
  cursor: "pointer",
  fontSize: "12px",
  padding: "4px 10px",
};
const actionAttachmentRemoveButtonStyle: CSSProperties = {
  border: "1px solid #D0D0CE",
  borderRadius: "999px",
  background: "#ffffff",
  color: "#F93822",
  fontWeight: 700,
  cursor: "pointer",
  fontSize: "12px",
  padding: "4px 9px",
  lineHeight: 1,
};

const documentCardGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(150px, 0.8fr) minmax(260px, 1.6fr) minmax(90px, 0.45fr)",
  gap: "12px",
};

const reviewIntentGridStyle: CSSProperties = {
  display: "flex",
  gap: "10px",
  flexWrap: "wrap",
  marginBottom: "12px",
};

const reviewChoiceStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  minHeight: "38px",
  padding: "8px 12px",
  borderRadius: "999px",
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  color: "#000000",
  fontSize: "13px",
  fontWeight: 800,
};

const reviewCardGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(5, minmax(140px, 1fr))",
  gap: "12px",
};

const signoffCardGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(220px, 1.3fr) minmax(180px, 1fr) minmax(160px, 0.9fr) minmax(140px, 0.7fr)",
  gap: "12px",
};

const actionPlanHeadStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "0.55fr 2fr 1.3fr 1fr 0.9fr 1.15fr",
  gap: "10px",
  fontSize: "12px",
  fontWeight: 800,
  color: "#53565A",
  textTransform: "uppercase",
  letterSpacing: 0.3,
};

const actionPlanRowStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "0.55fr 2fr 1.3fr 1fr 0.9fr 1.15fr",
  gap: "10px",
  alignItems: "center",
};

const simpleDocHeadStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr 2fr 0.8fr 1.15fr",
  gap: "10px",
  fontSize: "12px",
  fontWeight: 800,
  color: "#53565A",
  textTransform: "uppercase",
};

const simpleDocRowStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr 2fr 0.8fr 1.15fr",
  gap: "10px",
  alignItems: "center",
};

const reviewTableWrapStyle: CSSProperties = {
  display: "grid",
  gap: "12px",
  overflowX: "auto",
  paddingBottom: "4px",
};

const reviewHeadStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns:
    "72px 72px minmax(130px, 1fr) minmax(150px, 1.1fr) minmax(130px, 1fr) 94px minmax(170px, 1.2fr) 124px minmax(220px, 1.5fr) 128px",
  gap: "10px",
  padding: "10px 12px",
  borderRadius: "14px",
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  minWidth: "1320px",
  fontSize: "12px",
  fontWeight: 800,
  color: "#53565A",
  textTransform: "uppercase",
  letterSpacing: 0.3,
  alignItems: "center",
};

const reviewRowStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns:
    "72px 72px minmax(130px, 1fr) minmax(150px, 1.1fr) minmax(130px, 1fr) 94px minmax(170px, 1.2fr) 124px minmax(220px, 1.5fr) 128px",
  gap: "10px",
  alignItems: "center",
  padding: "12px",
  borderRadius: "14px",
  border: "1px solid #D0D0CE",
  background: "#ffffff",
  minWidth: "1320px",
};

const checkboxCellStyle: CSSProperties = {
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  minHeight: "42px",
  borderRadius: "10px",
  border: "1px solid #D0D0CE",
  background: "#ffffff",
};

const simpleSignoffHeadStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1.3fr 1.1fr 1fr 1.35fr 0.95fr 1.1fr",
  gap: "10px",
  padding: "10px 12px",
  borderRadius: "14px",
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  minWidth: "1040px",
  fontSize: "12px",
  fontWeight: 800,
  color: "#53565A",
  textTransform: "uppercase",
  letterSpacing: 0.3,
};

const simpleSignoffRowStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1.3fr 1.1fr 1fr 1.35fr 0.95fr 1.1fr",
  gap: "10px",
  alignItems: "center",
  padding: "12px",
  borderRadius: "14px",
  border: "1px solid #D0D0CE",
  background: "#ffffff",
  minWidth: "1040px",
};

const readOnlyValueStyle: CSSProperties = {
  minHeight: "38px",
  borderRadius: "10px",
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  color: "#53565A",
  padding: "9px 11px",
  fontSize: "14px",
  lineHeight: 1.45,
  display: "flex",
  alignItems: "center",
};

const rowActionsWrapStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
};

const rowActionsStyle: CSSProperties = {
  display: "inline-flex",
  gap: "6px",
};

const signoffStatusStackStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  flexWrap: "wrap",
};

const quietHintTextStyle: CSSProperties = {
  fontSize: "13.5px",
  color: "#53565A",
  fontStyle: "italic",
};

const signoffStatusTextStyle: CSSProperties = {
  fontSize: "13.5px",
  color: "#000000",
};

const statusDotStyle: CSSProperties = {
  display: "inline-block",
  width: "8px",
  height: "8px",
  borderRadius: "50%",
  flex: "none",
};

const quietLinkButtonStyle: CSSProperties = {
  marginLeft: "auto",
  border: "none",
  background: "transparent",
  color: "#005670",
  fontWeight: 700,
  fontSize: "13px",
  cursor: "pointer",
  padding: "6px 4px",
};

const sendSignoffButtonStyle: CSSProperties = {
  marginLeft: "auto",
  padding: "10px 16px",
  borderRadius: 10,
  border: "none",
  background: "#005670",
  color: "#ffffff",
  fontWeight: 700,
  cursor: "pointer",
  fontSize: "13px",
  whiteSpace: "nowrap",
};

const hiddenFileInputStyle: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  border: 0,
};


const rowMoveButtonStyle: CSSProperties = {
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid #D0D0CE",
  background: "#ffffff",
  color: "#000000",
  fontWeight: 700,
  cursor: "pointer",
};

const removeRowButtonStyle: CSSProperties = {
  padding: "10px 12px",
  borderRadius: 10,
  border: "1px solid #ECECE7",
  background: "#ECECE7",
  color: "#F93822",
  fontWeight: 700,
  cursor: "pointer",
};

const impactGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: "10px",
};

const impactToggleStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  border: "1px solid #D0D0CE",
  borderRadius: "12px",
  padding: "12px 14px",
  cursor: "pointer",
  color: "#000000",
  fontWeight: 700,
  textAlign: "left",
};

const impactCheckboxStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "20px",
  height: "20px",
  borderRadius: "6px",
  border: "1px solid #005670",
  fontSize: "12px",
  fontWeight: 800,
};

const checkToggleStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  minHeight: "42px",
  border: "1px solid #D0D0CE",
  borderRadius: "10px",
  padding: "0 12px",
  background: "#ffffff",
};

const badgeStyle: CSSProperties = {
  padding: "7px 11px",
  borderRadius: "999px",
  fontSize: "12px",
  fontWeight: 800,
  textTransform: "uppercase",
  letterSpacing: "0.02em",
  display: "inline-block",
  whiteSpace: "nowrap",
};

const primaryButtonStyle: CSSProperties = {
  padding: "10px 16px",
  borderRadius: 10,
  border: "none",
  background: "#005670",
  color: "#ffffff",
  fontWeight: 700,
  cursor: "pointer",
};

const secondaryButtonStyle: CSSProperties = {
  padding: "10px 16px",
  borderRadius: 10,
  border: "1px solid #D0D0CE",
  background: "#ffffff",
  color: "#000000",
  fontWeight: 700,
  cursor: "pointer",
};

const secondaryButtonSmall: CSSProperties = {
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid #D0D0CE",
  background: "#ffffff",
  color: "#000000",
  fontWeight: 700,
  cursor: "pointer",
};

const dangerButtonStyle: CSSProperties = {
  padding: "10px 16px",
  borderRadius: 10,
  border: "1px solid #ECECE7",
  background: "#ECECE7",
  color: "#F93822",
  fontWeight: 700,
  cursor: "pointer",
};

const buttonRowStyle: CSSProperties = {
  display: "flex",
  gap: "10px",
  flexWrap: "wrap",
  marginTop: "12px",
};

const detailButtonRowStyle: CSSProperties = {
  display: "flex",
  gap: "10px",
  flexWrap: "wrap",
  marginTop: "20px",
};

const attachmentSectionIntroStyle: CSSProperties = {
  marginBottom: "12px",
  color: "#53565A",
  fontSize: "14px",
  lineHeight: 1.5,
};

const attachmentToolbarStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "12px",
  alignItems: "center",
  flexWrap: "wrap",
  marginBottom: "14px",
};

const attachmentToolbarHintStyle: CSSProperties = {
  color: "#53565A",
  fontSize: "13px",
};

const attachmentEmptyStateStyle: CSSProperties = {
  padding: "16px",
  borderRadius: "14px",
  border: "1px dashed #D0D0CE",
  background: "#ffffff",
  color: "#53565A",
};

const compactAttachmentEmptyStateStyle: CSSProperties = {
  padding: "10px 12px",
  borderRadius: "10px",
  border: "1px dashed #D0D0CE",
  background: "#ffffff",
  color: "#53565A",
  fontSize: "13px",
};

const attachmentListStyle: CSSProperties = {
  display: "grid",
  gap: "10px",
};

const attachmentRowStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "12px",
  alignItems: "center",
  flexWrap: "wrap",
  padding: "14px 16px",
  borderRadius: "14px",
  border: "1px solid #D0D0CE",
  background: "#ffffff",
};

const attachmentFileNameStyle: CSSProperties = {
  fontSize: "14px",
  fontWeight: 800,
  color: "#000000",
  overflowWrap: "anywhere",
};

const attachmentMetaStyle: CSSProperties = {
  marginTop: "4px",
  fontSize: "12px",
  color: "#53565A",
};

const attachmentActionsStyle: CSSProperties = {
  display: "flex",
  gap: "8px",
  flexWrap: "wrap",
};

const emptyBoardStyle: CSSProperties = {
  padding: 18,
  borderRadius: 16,
  background: "#ffffff",
  border: "1px dashed #D0D0CE",
  color: "#53565A",
};

export default function MOCPage() {
  return (
    <Suspense fallback={<main style={{ padding: "24px" }}>Loading MOC...</main>}>
      <MOCPageContent />
    </Suspense>
  );
}
