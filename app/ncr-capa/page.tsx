"use client";

import { ImsBackNav } from "../../src/components/ImsBackNav";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  AlignmentType,
  BorderStyle,
  Document as WordDocument,
  ExternalHyperlink,
  Footer,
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
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import * as XLSX from "xlsx";
import { useImsPermissions } from "../../src/components/ImsPermissions";
import { ImsButton, ImsFilterPanel } from "../../src/components/ImsPrimitives";
import { ModuleSectionHeader } from "../../src/components/ModuleSectionHeader";
import {
  DocPreview,
  RecordHeader,
  RecordWorkbench,
  StatusPill,
  WorkbenchStep,
  percentDone,
  toneForStatus,
} from "../../src/components/RecordWorkbench";
import type { DocPreviewSection, WorkbenchStepDef } from "../../src/components/RecordWorkbench";
import { QualityKpiCard } from "../../src/components/QualityKpiCard";
import { QualityPageHero } from "../../src/components/QualityPageHero";
import { exportColours, exportRgb, exportTypography } from "../../src/lib/exportTheme";
import { downloadRegisterExcel, excelDateStamp } from "../../src/lib/registerExcel";
import { supabase } from "../../src/lib/supabase";
import { NCR_EFFECTIVENESS_RESULTS, ncrEffectivenessText, normaliseNcrEffectiveness } from "../../src/lib/ncrEffectiveness";
import { useUrlFlag, useUrlState } from "../../src/lib/useUrlState";
import { openFileUrl, saveBlobAsFile } from "../../src/lib/fileOpen";
import { uploadContentType } from "../../src/lib/fileTypes";
import NcrByOwner from "../../src/components/NcrByOwner";
import { groupNcrsByOwner } from "../../src/lib/ncrOwnerView";

export const dynamic = "force-dynamic";

type Ncr = {
  id: string;
  ncr_number: string | null;
  title: string | null;
  description: string | null;
  containment_action: string | null;
  corrective_action: string | null;
  severity: string | null;
  status: string | null;
  owner: string | null;
  area: string | null;
  due_date: string | null;
  created_at: string | null;
  closed_at: string | null;
  project: string | null;
  source_type: string | null;
  root_cause_category: string | null;
  root_cause_description: string | null;
  supplier_response: string | null;
  supplier_acknowledgement: string | null;
  // Added by scripts/sql/ncr_record_extras.sql. Absent until that SQL has been run.
  supplier?: string | null;
  raised_by?: string | null;
  disposition?: string | null;
  quantity_affected?: string | null;
  containment_by?: string | null;
  containment_on?: string | null;
  repeat_of?: string | null;
  effectiveness_check?: string | null;
  effectiveness_checker?: string | null;
  // Added by scripts/sql/ncr_effectiveness_review.sql. Absent until that SQL has been run.
  effectiveness_result?: string | null;
  effectiveness_comments?: string | null;
  effectiveness_checked_on?: string | null;
  internal_hours?: number | null;
  cost_amount?: number | null;
};

type Capa = {
  id: string;
  capa_number: string | null;
  title: string | null;
  description: string | null;
  status: string | null;
  owner: string | null;
  due_date: string | null;
  created_at: string | null;
  linked_to: string | null;
  project: string | null;
  correction_description: string | null;
  corrective_action_description: string | null;
  effectiveness_status: string | null;
  effectiveness_review_date: string | null;
  effectiveness_reviewer: string | null;
  effectiveness_comments: string | null;
  effectiveness_due_date: string | null;
};

type EvidenceFile = {
  id: string;
  record_type: "NCR" | "CAPA" | "ACTION";
  record_id: string;
  file_name: string;
  file_path: string;
  file_size: number | null;
  content_type: string | null;
  notes: string | null;
  uploaded_at: string;
};

type NcrCapaPdf = {
  id: string;
  ncr_id: string;
  file_name: string;
  file_path: string;
  generated_at: string;
  generated_by: string | null;
  include_linked_capa: boolean;
  include_evidence_list: boolean;
  external_facing: boolean;
};

type LinkedAction = {
  id: string;
  action_number: string | null;
  title: string | null;
  status: string | null;
  owner: string | null;
  due_date: string | null;
  linked_ncr_id: string | null;
  linked_ncr_number: string | null;
};

type LinkedOption = {
  id: string;
  label: string;
};

type PersonOption = {
  id: string;
  name: string | null;
  email: string | null;
  department: string | null;
  active: boolean | null;
};

type CombinedRow = {
  type: "NCR" | "CAPA";
  id: string;
  number: string;
  title: string;
  description: string;
  containment_action: string;
  corrective_action: string;
  severity: string;
  status: string;
  owner: string;
  area: string;
  due_date: string;
  created_at: string;
  closed_at: string;
  project: string;
  source_type: string;
  linked_to: string;
  root_cause_category: string;
  root_cause_description: string;
  supplier_response: string;
  supplier_acknowledgement: string;
  supplier: string;
  raised_by: string;
  disposition: string;
  quantity_affected: string;
  containment_by: string;
  containment_on: string;
  repeat_of: string;
  effectiveness_check: string;
  effectiveness_checker: string;
  internal_hours: string;
  cost_amount: string;
  correction_description: string;
  corrective_action_description: string;
  effectiveness_status: string;
  effectiveness_review_date: string;
  effectiveness_reviewer: string;
  effectiveness_comments: string;
  effectiveness_due_date: string;
};

type NcrImportFields = Pick<
  CombinedRow,
  "containment_action" | "corrective_action" | "root_cause_category" | "root_cause_description" | "supplier_response" | "supplier_acknowledgement"
>;
type NcrImportPreview = { ncrId: string; file: File; fields: NcrImportFields };

type NcrSortKey = "number" | "severity" | "status" | "due_date";
type SortDirection = "asc" | "desc";
type NcrQuickFilter = "" | "Open" | "In Progress" | "Closed" | "Overdue" | "DueSoon" | "All";
type NcrWorkspaceView = "dashboard" | "register" | "suppliers" | "create" | "import" | "reports";

type NcrImportRow = {
  rowNumber: number;
  ncr_number: string;
  title: string;
  description: string;
  containment_action: string;
  corrective_action: string;
  project: string;
  owner: string;
  severity: string;
  status: string;
  source_type: string;
  area: string;
  due_date: string;
  root_cause_category: string;
  root_cause_description: string;
  evidence_files: string;
  evidence_notes: string;
  errors: string[];
};

const ncrWorkspaceViews: { id: NcrWorkspaceView; label: string }[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "register", label: "NCR Register" },
  { id: "suppliers", label: "Suppliers" },
  { id: "create", label: "Create NCR" },
  { id: "import", label: "Import" },
  { id: "reports", label: "Reports" },
];

function parseNcrWorkspaceView(value: string | null): NcrWorkspaceView | null {
  if (!value) return null;
  const normalised = value.trim().toLowerCase();
  if (normalised === "dashboard") return "dashboard";
  if (normalised === "register" || normalised === "ncr-register") return "register";
  if (normalised === "suppliers" || normalised === "supplier") return "suppliers";
  if (normalised === "create" || normalised === "create-ncr") return "create";
  if (normalised === "import") return "import";
  if (normalised === "reports") return "reports";
  return null;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("en-GB");
}

function buildNcrLinkedActionHref(row: CombinedRow) {
  const params = new URLSearchParams({
    prefill_source: "NCR/CAPA",
    prefill_department: "HSEQ",
    prefill_project: row.project || "",
    prefill_owner: row.owner || "",
    linked_ncr_id: row.id,
    linked_ncr_number: row.number,
  });

  return `/actions?${params.toString()}`;
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatFileSize(bytes: number | null | undefined) {
  if (!bytes || bytes <= 0) return "-";
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  return `${size >= 10 || unitIndex === 0 ? size.toFixed(0) : size.toFixed(1)} ${units[unitIndex]}`;
}

function getOverdueDays(value: string | null | undefined) {
  if (!value) return null;
  const due = new Date(value);
  if (Number.isNaN(due.getTime())) return null;
  const today = new Date();
  due.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
  return diff > 0 ? diff : 0;
}

function dueState(date: string | null | undefined) {
  if (!date) return "none";
  const today = new Date();
  const due = new Date(date);
  today.setHours(0, 0, 0, 0);
  due.setHours(0, 0, 0, 0);
  const diff = Math.ceil((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diff < 0) return "overdue";
  if (diff <= 7) return "soon";
  return "ok";
}

// A closed record is finished, so it is never overdue or due soon.
function rowDueState(row: { status: string; due_date: string | null | undefined }) {
  return (row.status || "") === "Closed" ? "none" : dueState(row.due_date);
}

const DAY_MS_REG = 86400000;
const NCR_STALE_DAYS = 14;
const NCR_CHASE_GAP_DAYS = 7;

function ncrAgeDays(row: { created_at?: string | null; closed_at?: string | null; status: string }) {
  if (!row.created_at) return null;
  const start = new Date(row.created_at).getTime();
  const closedAt = row.closed_at ? new Date(row.closed_at).getTime() : NaN;
  const end = row.status === "Closed" && !Number.isNaN(closedAt) ? closedAt : Date.now();
  if (Number.isNaN(start)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS_REG));
}

function daysAgoLabel(value: string | null | undefined) {
  if (!value) return "";
  const days = Math.floor((Date.now() - new Date(value).getTime()) / DAY_MS_REG);
  if (Number.isNaN(days)) return "";
  if (days <= 0) return "today";
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

type NcrListView = "" | "overdue" | "week" | "owner" | "mine" | "stale";
const NCR_LIST_VIEWS: Array<{ key: NcrListView; label: string; hint: string }> = [
  { key: "", label: "All", hint: "Every NCR shown by the filters" },
  { key: "overdue", label: "Overdue", hint: "Open NCRs past their due date" },
  { key: "week", label: "Due in 7 days", hint: "Open NCRs due within the next 7 days" },
  { key: "owner", label: "Owner needed", hint: "Open NCRs with no named person as owner" },
  { key: "mine", label: "Mine", hint: "Open NCRs where you are the owner" },
  { key: "stale", label: `Quiet ${NCR_STALE_DAYS}+ days`, hint: `Open NCRs with nothing logged for ${NCR_STALE_DAYS} days or more` },
];

// What the NCR report prints for the effectiveness review. Empty until something has been recorded.
function ncrRowEffectivenessText(row: CombinedRow) {
  return ncrEffectivenessText({ result: row.effectiveness_status, checkedOn: row.effectiveness_review_date, checker: row.effectiveness_checker, comments: row.effectiveness_comments });
}

type NcrExtraRow = [string, string, string, string];

// Extra detail rows for the NCR report header, from the new record fields. Empty rows are left out.
// Cost and internal hours are for internal reports only; the external-facing version never carries them.
function ncrExtraDetailRows(row: CombinedRow, external: boolean): NcrExtraRow[] {
  const pairs: Array<[[string, string], [string, string]]> = [
    [["Supplier", row.supplier], ["Raised By", row.raised_by]],
    [["Disposition", row.disposition], ["Quantity Affected", row.quantity_affected]],
    [["Contained By", row.containment_by], ["Contained On", row.containment_on ? formatDate(row.containment_on) : ""]],
    [["Repeat Of", row.repeat_of], ["Effectiveness Check", row.effectiveness_check]],
    [["Checked By", row.effectiveness_checker], ["", ""]],
    ...(external
      ? []
      : ([[["Internal Hours", row.internal_hours], ["Cost", row.cost_amount ? Number(row.cost_amount).toLocaleString("en-GB", { maximumFractionDigits: 2 }) : ""]]] as Array<[[string, string], [string, string]]>)),
  ];
  return pairs
    .filter(([a, b]) => (a[1] || "").trim() || (b[1] || "").trim())
    .map(([a, b]) => [a[0], (a[1] || "").trim(), b[0], (b[1] || "").trim()] as NcrExtraRow);
}

function getSeverityTone(severity: string) {
  const value = (severity || "").toLowerCase();
  if (value.includes("high") || value.includes("major") || value.includes("critical")) {
    return { bg: "#ECECE7", color: "#F93822" };
  }
  if (value.includes("medium")) return { bg: "#ECECE7", color: "#000000" };
  if (value.includes("low") || value.includes("minor")) return { bg: "#ECECE7", color: "#005670" };
  return { bg: "#D0D0CE", color: "#53565A" };
}

function getSeverityDisplay(severity: string | null | undefined) {
  const value = (severity || "").trim().toLowerCase();
  if (value === "high" || value === "major" || value === "critical") return "High";
  if (value === "medium" || value === "minor") return "Medium";
  if (value === "low" || value === "ofi" || value === "obs") return "Low";
  return "Low";
}

function getSeverityRank(severity: string | null | undefined) {
  const display = getSeverityDisplay(severity);
  if (display === "High") return 0;
  if (display === "Medium") return 1;
  return 2;
}

function getNcrSeveritySortRank(severity: string | null | undefined) {
  const display = getSeverityDisplay(severity);
  if (display === "Low") return 0;
  if (display === "Medium") return 1;
  if (display === "High") return 2;
  return 3;
}

function getNcrStatusSortRank(status: string | null | undefined) {
  const value = (status || "").trim().toLowerCase();
  if (value === "open") return 0;
  if (value === "in progress") return 1;
  if (value === "on hold") return 2;
  if (value === "closed") return 3;
  return 4;
}

function getTrailingNumber(value: string | null | undefined) {
  const match = (value || "").match(/(\d+)$/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const parsed = Number(match[1]);
  return Number.isNaN(parsed) ? Number.MAX_SAFE_INTEGER : parsed;
}

function hexToRgbTriplet(value: string) {
  const normalized = value.replace("#", "");
  const parts = normalized.match(/.{1,2}/g);
  if (!parts || parts.length < 3) return [208, 208, 206] as [number, number, number];
  return parts.slice(0, 3).map((item) => Number.parseInt(item, 16)) as [number, number, number];
}

function getTypeTone(type: "NCR" | "CAPA") {
  return type === "NCR"
    ? { bg: "#ECECE7", color: "#005670", border: "#63B1BC" }
    : { bg: "#ECECE7", color: "#53565A", border: "#ECECE7" };
}

function buildNextNumber(prefix: string, values: (string | null)[]) {
  const used = new Set<number>();

  values.forEach((value) => {
    if (!value) return;
    const match = value.match(/(\d+)$/);
    if (!match) return;
    used.add(Number(match[1]));
  });

  let next = 1;
  while (used.has(next)) next += 1;

  return `${prefix}-${String(next).padStart(3, "0")}`;
}

function sanitizeFileName(fileName: string) {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function wordText(value: string | null | undefined) {
  const text = (value || "").trim();
  return text;
}

function narrativeParagraphs(value: string | null | undefined) {
  const paragraphs: string[] = [];
  let currentParagraph = "";

  const flushParagraph = () => {
    if (currentParagraph) paragraphs.push(currentParagraph);
    currentParagraph = "";
  };

  for (const rawLine of (value || "").replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.replace(/[\t\u00a0 ]+/g, " ").trim();
    if (!line) {
      flushParagraph();
      continue;
    }

    const startsListItem = /^(?:\d+[.)]|[-*])\s+/.test(line);
    if (currentParagraph && startsListItem) flushParagraph();
    currentParagraph = currentParagraph ? `${currentParagraph} ${line}` : line;
  }

  flushParagraph();
  return paragraphs;
}

function wordParagraph(text: string, options?: { bold?: boolean; size?: number; color?: string; spacingAfter?: number }) {
  return new Paragraph({
    spacing: { after: options?.spacingAfter ?? 120 },
    children: [
      new TextRun({
        text: wordText(text),
        font: "Calibri",
        bold: options?.bold,
        size: options?.size ?? 20,
        color: options?.color ?? "000000",
      }),
    ],
  });
}

function wordHeading(text: string) {
  return new Paragraph({
    spacing: { before: 180, after: 70 },
    children: [
      new TextRun({
        text,
        font: "Calibri",
        bold: true,
        size: 22,
        color: "000000",
      }),
    ],
  });
}

function wordCell(
  children: Array<Paragraph | Table> | string,
  options?: {
    width?: number;
    fill?: string;
    bold?: boolean;
    color?: string;
    size?: number;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  }
) {
  const cellChildren =
    typeof children === "string"
      ? [
          new Paragraph({
            alignment: options?.align,
            children: [
              new TextRun({
                text: wordText(children),
                font: "Calibri",
                bold: options?.bold,
                color: options?.color ?? "000000",
                size: options?.size ?? 18,
              }),
            ],
          }),
        ]
      : children;

  return new TableCell({
    width: options?.width ? { size: options.width, type: WidthType.DXA } : undefined,
    verticalAlign: VerticalAlign.CENTER,
    shading: options?.fill ? { type: ShadingType.CLEAR, color: "auto", fill: options.fill } : undefined,
    margins: { top: 105, bottom: 105, left: 110, right: 110 },
    children: cellChildren,
  });
}

function wordTable(rows: TableRow[], columnWidths?: number[]) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    columnWidths,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 1, color: "D0D0CE" },
      bottom: { style: BorderStyle.SINGLE, size: 1, color: "D0D0CE" },
      left: { style: BorderStyle.SINGLE, size: 1, color: "D0D0CE" },
      right: { style: BorderStyle.SINGLE, size: 1, color: "D0D0CE" },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: "D0D0CE" },
      insideVertical: { style: BorderStyle.SINGLE, size: 1, color: "D0D0CE" },
    },
    rows,
  });
}

function wordKeyValueTable(rows: Array<[string, string, string, string]>) {
  const widths = [1500, 3200, 1500, 3160];
  return wordTable(
    [
      new TableRow({
        tableHeader: true,
        children: [
          wordCell("Field", { fill: "005670", color: "FFFFFF", bold: true, width: widths[0] }),
          wordCell("Value", { fill: "005670", color: "FFFFFF", bold: true, width: widths[1] }),
          wordCell("Field", { fill: "005670", color: "FFFFFF", bold: true, width: widths[2] }),
          wordCell("Value", { fill: "005670", color: "FFFFFF", bold: true, width: widths[3] }),
        ],
      }),
      ...rows.map(
        (row) =>
          new TableRow({
            cantSplit: true,
            children: [
              wordCell(row[0], { fill: "ECECE7", bold: true, width: widths[0] }),
              wordCell(row[1], { fill: "FFFFFF", width: widths[1] }),
              wordCell(row[2], { fill: "ECECE7", bold: true, width: widths[2] }),
              wordCell(row[3], { fill: "FFFFFF", width: widths[3] }),
            ],
          })
      ),
    ],
    widths
  );
}

function wordParagraphBox(label: string, value: string | null | undefined) {
  const paragraphs = narrativeParagraphs(value);

  return [
    wordParagraph(label, { bold: true, size: 18, color: "000000", spacingAfter: 60 }),
    wordTable(
      [
        new TableRow({
          children: [
            wordCell(
              paragraphs.length
                ? paragraphs.map(
                    (paragraph, index) =>
                      new Paragraph({
                        spacing: {
                          line: 235,
                          after: index < paragraphs.length - 1 ? 90 : 0,
                        },
                        children: [
                          new TextRun({
                            text: paragraph,
                            font: exportTypography.wordFont,
                            size: exportTypography.bodyPt * 2,
                            color: exportColours.ink,
                          }),
                        ],
                      })
                  )
                : [
                    new Paragraph({
                      spacing: { line: 235 },
                      children: [
                        new TextRun({
                          text: "",
                          font: exportTypography.wordFont,
                          size: exportTypography.bodyPt * 2,
                        }),
                      ],
                    }),
                  ],
              {
                width: 9360,
                fill: "FFFFFF",
              }
            ),
          ],
        }),
      ],
      [9360]
    ),
  ];
}

function wordPlainBorders(color = "FFFFFF") {
  return {
    top: { style: BorderStyle.NONE, size: 0, color },
    bottom: { style: BorderStyle.NONE, size: 0, color },
    left: { style: BorderStyle.NONE, size: 0, color },
    right: { style: BorderStyle.NONE, size: 0, color },
    insideHorizontal: { style: BorderStyle.NONE, size: 0, color },
    insideVertical: { style: BorderStyle.NONE, size: 0, color },
  };
}

function wordReportFooter(reference: string) {
  return new Footer({
    children: [
      new Paragraph({
        border: { top: { style: BorderStyle.SINGLE, color: "005670", size: 4 } },
        spacing: { before: 80 },
        children: [new TextRun({ text: "", size: 1 })],
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        layout: TableLayoutType.FIXED,
        columnWidths: [6500, 2860],
        borders: wordPlainBorders(),
        rows: [
          new TableRow({
            children: [
              wordCell(`Enshore | ${reference}`, { width: 6500, size: 16, color: "53565A" }),
              new TableCell({
                width: { size: 2860, type: WidthType.DXA },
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

function normaliseEffectivenessStatus(value: string | null | undefined) {
  const trimmed = (value || "").trim();
  if (!trimmed) return "Pending";
  if (trimmed.toLowerCase() === "effective") return "Effective";
  if (trimmed.toLowerCase() === "not effective") return "Not Effective";
  return "Pending";
}

function normalizeImportHeader(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeImportOption(value: string, options: string[], fallback: string) {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  const matched = options.find((option) => option.toLowerCase() === trimmed.toLowerCase());
  return matched || trimmed;
}

function normalizeImportDate(value: unknown) {
  if (value === null || value === undefined || value === "") return "";

  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return "";
    const year = String(parsed.y).padStart(4, "0");
    const month = String(parsed.m).padStart(2, "0");
    const day = String(parsed.d).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    return value.toISOString().slice(0, 10);
  }

  const text = String(value).trim();
  if (!text) return "";

  const isoMatch = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
  }

  const gbMatch = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (gbMatch) {
    const year = gbMatch[3].length === 2 ? `20${gbMatch[3]}` : gbMatch[3];
    return `${year}-${gbMatch[2].padStart(2, "0")}-${gbMatch[1].padStart(2, "0")}`;
  }

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}

function buildImportedEvidenceNote(evidenceFiles: string, evidenceNotes: string) {
  const lines = [
    evidenceFiles.trim() ? `Evidence Files: ${evidenceFiles.trim()}` : "",
    evidenceNotes.trim() ? `Evidence Notes: ${evidenceNotes.trim()}` : "",
  ].filter(Boolean);

  return lines.length ? `Imported Evidence Reference\n${lines.join("\n")}` : "";
}

function appendImportedEvidenceReference(rootCauseDescription: string, evidenceFiles: string, evidenceNotes: string) {
  const evidenceReference = buildImportedEvidenceNote(evidenceFiles, evidenceNotes);
  if (!evidenceReference) return rootCauseDescription.trim();
  return [rootCauseDescription.trim(), evidenceReference].filter(Boolean).join("\n\n");
}

function getPdfText(value: string | null | undefined) {
  const trimmed = (value || "").trim();
  return trimmed || "";
}

function parseLinkedReferences(value: string | null | undefined) {
  return (value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function toDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const evidenceImageExtensions = new Set(["jpg", "jpeg", "png", "webp"]);

function getFileExtension(fileName: string | null | undefined) {
  const name = (fileName || "").trim();
  const match = name.match(/\.([a-z0-9]+)$/i);
  return match ? match[1].toLowerCase() : "";
}

function isImageEvidence(file: EvidenceFile) {
  if ((file.content_type || "").toLowerCase().startsWith("image/")) return true;
  return evidenceImageExtensions.has(getFileExtension(file.file_name));
}

function getEvidenceTypeLabel(file: EvidenceFile) {
  if (file.content_type) return file.content_type;
  const extension = getFileExtension(file.file_name);
  return extension ? extension.toUpperCase() : "Unknown";
}

async function fetchImagePreviewData(url: string) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Image fetch failed with status ${response.status}`);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Image decode failed"));
      img.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Canvas context not available");
    }

    canvas.width = image.naturalWidth || image.width;
    canvas.height = image.naturalHeight || image.height;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    return {
      dataUrl: canvas.toDataURL("image/png"),
      width: canvas.width,
      height: canvas.height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function unknownArrayToOptions(
  data: unknown,
  primaryKeys: string[],
  secondaryKeys: string[]
): LinkedOption[] {
  if (!Array.isArray(data)) return [];

  return (data as unknown[])
    .map((row) => {
      if (typeof row !== "object" || row === null) return null;

      const obj = row as Record<string, unknown>;
      const fallbackId = String(obj["id"] ?? "").trim();

      const primary =
        primaryKeys.map((key) => String(obj[key] ?? "").trim()).find(Boolean) || fallbackId;

      const secondary =
        secondaryKeys.map((key) => String(obj[key] ?? "").trim()).find(Boolean) || "";

      return {
        id: primary || fallbackId,
        label: secondary ? `${primary} - ${secondary}` : primary || fallbackId,
      };
    })
    .filter((item): item is LinkedOption => Boolean(item?.id));
}

async function tryLoadNcrOptions(): Promise<LinkedOption[]> {
  const attempts = [
    { table: "ncrs", columns: "id,ncr_number,title" },
    { table: "ncrs", columns: "id,ncr_number,description" },
    { table: "ncrs", columns: "id,reference,title" },
    { table: "ncrs", columns: "id,reference,description" },
    { table: "ncr_capa", columns: "id,ncr_number,title" },
    { table: "ncr_capa", columns: "id,reference,title" },
  ];

  for (const attempt of attempts) {
    const result = await supabase.from(attempt.table).select(attempt.columns).limit(500);
    if (result.error) continue;

    const mapped = unknownArrayToOptions(
      result.data as unknown,
      ["ncr_number", "reference", "id"],
      ["title", "description"]
    );

    if (mapped.length > 0) return mapped;
  }

  return [];
}

// Suggested close-out time by severity, offered (never forced) when an NCR is raised.
const DUE_DAYS_BY_SEVERITY: Record<string, number> = { High: 30, Medium: 60, Low: 90 };
function suggestedDueDate(severity: string) {
  const days = DUE_DAYS_BY_SEVERITY[severity] || 60;
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}
function toNumberOrNull(value: string) {
  const cleaned = (value || "").replace(/[^0-9.\-]/g, "");
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}
const DISPOSITION_OPTIONS = ["Not applicable", "Use as is", "Rework", "Repair", "Scrap", "Return to supplier"];
const EFFECTIVENESS_CHECK_OPTIONS = ["Check 30 days after closing", "Check 90 days after closing", "Check 180 days after closing", "Not required"];

function NcrCapaPageContent() {
  const imsPermissions = useImsPermissions();
  const searchParams = useSearchParams();
  const linkedSearch = searchParams.get("search")?.trim() || "";
  const linkedStatus = searchParams.get("status")?.trim() || "All";
  const linkedSeverity = searchParams.get("severity")?.trim() || "All";
  const linkedSource = searchParams.get("source")?.trim() || "All";
  const linkedProject = searchParams.get("project")?.trim() || "All";
  const linkedOverdueOnly = searchParams.get("overdue") === "1";
  const linkedDueWindow = Number(searchParams.get("dueWindow") || "0");
  const linkedCreatedMonth = searchParams.get("createdMonth")?.trim() || "";
  const linkedClosedMonth = searchParams.get("closedMonth")?.trim() || "";
  const directNcrNumber = searchParams.get("ncr")?.trim() || "";
  const directNcrId = searchParams.get("ncrId")?.trim() || "";
  const requestedWorkspaceView = parseNcrWorkspaceView(searchParams.get("view"));
  const linkedYear = searchParams.get("year")?.trim() || "";
  const hasRegisterQuery =
    Boolean(linkedSearch) ||
    linkedStatus !== "All" ||
    linkedSeverity !== "All" ||
    linkedSource !== "All" ||
    linkedProject !== "All" ||
    linkedOverdueOnly ||
    linkedDueWindow > 0 ||
    Boolean(linkedCreatedMonth) ||
    Boolean(linkedClosedMonth) ||
    Boolean(directNcrNumber) ||
    Boolean(directNcrId) ||
    linkedYear === "All Years";

  const [ncrs, setNcrs] = useState<Ncr[]>([]);
  const [capas, setCapas] = useState<Capa[]>([]);
  const [linkedActions, setLinkedActions] = useState<LinkedAction[]>([]);
  const [evidenceFiles, setEvidenceFiles] = useState<EvidenceFile[]>([]);
  const [savedPdfFiles, setSavedPdfFiles] = useState<NcrCapaPdf[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [activeCreateTab] = useState<"NCR" | "CAPA">("NCR");
  // The chosen screen lives in the address (?view=); with none chosen, a search/filter link opens the register.
  const [workspaceViewParam, setWorkspaceViewParam] = useUrlState("view", "");
  const activeWorkspaceView: NcrWorkspaceView =
    parseNcrWorkspaceView(workspaceViewParam) || (hasRegisterQuery ? "register" : "dashboard");
  const setActiveWorkspaceView = (view: NcrWorkspaceView) => setWorkspaceViewParam(view);
  const [selectedRow, setSelectedRow] = useState<CombinedRow | null>(null);
  const [ncrHistory, setNcrHistory] = useState<Array<{ id: string; event: string; detail: string | null; actor: string | null; created_at: string }>>([]);
  const [ncrHistoryReady, setNcrHistoryReady] = useState(false);
  const [chasing, setChasing] = useState(false);
  const actorNameRef = useRef<string | null>(null);
  const [myName, setMyName] = useState("");
  const [activityByNcr, setActivityByNcr] = useState<Record<string, { event: string; at: string }>>({});
  const [lastChaseByNcr, setLastChaseByNcr] = useState<Record<string, string>>({});
  const [activityReady, setActivityReady] = useState(false);
  const [bulkChasing, setBulkChasing] = useState(false);
  const [selectedId, setSelectedId] = useUrlState("selected", "");
  const selectedDetailRef = useRef<HTMLDivElement | null>(null);
  const [refreshStamp, setRefreshStamp] = useState<string>("");
  const [message, setMessage] = useState("");
  const [ncrImportPreview, setNcrImportPreview] = useState<NcrImportPreview | null>(null);
  const [importingNcrWordId, setImportingNcrWordId] = useState("");
  const [applyingNcrImport, setApplyingNcrImport] = useState(false);

  const [search, setSearchValue] = useUrlState("search", "");
  // Remembers what was typed, so typing in the search box is not mistaken for a "?search=" link that opens a record.
  const typedSearchRef = useRef<string | null>(null);
  function setSearch(value: string) {
    typedSearchRef.current = value.trim();
    setSearchValue(value);
  }
  const [statusFilter, setStatusFilter] = useUrlState("status", "All");
  const [ncrGroup, setNcrGroup] = useUrlState<"" | "owner">("group", "", ["", "owner"]);
  const [chasingNcrOwner, setChasingNcrOwner] = useState("");
  const [listView, setListView] = useUrlState<NcrListView>("list", "", ["", "overdue", "week", "owner", "mine", "stale"]);
  const [severityFilter, setSeverityFilter] = useUrlState("severity", "All");
  const [sourceFilter, setSourceFilter] = useUrlState("source", "All");
  const [projectFilter, setProjectFilter] = useUrlState("project", "All");
  // A link that arrives with filters opens the filter panel, unless the address says otherwise.
  const [registerFiltersOpenByDefault] = useState(
    Boolean(linkedStatus !== "All" || linkedSeverity !== "All" || linkedSource !== "All" || linkedProject !== "All")
  );
  const [showRegisterFilters, setShowRegisterFilters] = useUrlFlag("filters", registerFiltersOpenByDefault);
  const [showReportFilters, setShowReportFilters] = useUrlFlag("reportfilters");
  const [showAttentionOnly, setShowAttentionOnly] = useUrlFlag("attention");
  // Closed NCRs are hidden from the register unless this is ticked.
  const [showClosedNcrs, setShowClosedNcrs] = useUrlFlag("closed");
  const [activeLogTab, setActiveLogTab] = useUrlState<"NCR" | "CAPA">("tab", "NCR", ["NCR", "CAPA"]);
  const [ncrQuickFilter, setNcrQuickFilter] = useUrlState<NcrQuickFilter>("quick", "", ["", "Open", "In Progress", "Closed", "Overdue", "DueSoon", "All"]);
  const [yearFilter, setYearFilter] = useUrlState("year", String(new Date().getFullYear()));
  const [ncrSortKey, setNcrSortKey] = useUrlState<"" | NcrSortKey>("sort", "", ["", "number", "severity", "status", "due_date"]);
  const [ncrSortDirection, setNcrSortDirection] = useUrlState<SortDirection>("dir", "asc", ["asc", "desc"]);
  const ncrSort = useMemo(
    () => (ncrSortKey ? { key: ncrSortKey, direction: ncrSortDirection } : null),
    [ncrSortKey, ncrSortDirection]
  );

  const [ncrOptions, setNcrOptions] = useState<LinkedOption[]>([]);
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [newLinkedNcrToAdd, setNewLinkedNcrToAdd] = useState("");
  const [editLinkedNcrToAdd, setEditLinkedNcrToAdd] = useState("");

  const [newNcr, setNewNcr] = useState({
    title: "",
    description: "",
    containment_action: "",
    corrective_action: "",
    severity: "Medium",
    status: "Open",
    owner: "",
    area: "",
    due_date: "",
    project: "",
    source_type: "Internal",
    supplier: "",
    root_cause_category: "",
    root_cause_description: "",
  });

  const [newCapa, setNewCapa] = useState({
    title: "",
    description: "",
    status: "Open",
    owner: "",
    due_date: "",
    linked_to: "",
    project: "",
    correction_description: "",
    corrective_action_description: "",
    effectiveness_status: "Pending",
    effectiveness_review_date: "",
    effectiveness_reviewer: "",
    effectiveness_comments: "",
    effectiveness_due_date: "",
  });

  const [createNcrFiles, setCreateNcrFiles] = useState<File[]>([]);
  const [createNcrEvidenceNotes, setCreateNcrEvidenceNotes] = useState("");
  const [createCapaFiles, setCreateCapaFiles] = useState<File[]>([]);
  const [createCapaEvidenceNotes, setCreateCapaEvidenceNotes] = useState("");
  const [importFileName, setImportFileName] = useState("");
  const [importRows, setImportRows] = useState<NcrImportRow[]>([]);
  const [importingNcrs, setImportingNcrs] = useState(false);
  const [newRootCauseOther, setNewRootCauseOther] = useState("");
  const [editRootCauseOther, setEditRootCauseOther] = useState("");

  const [editRow, setEditRow] = useState<CombinedRow | null>(null);
  const [selectedEvidenceFiles, setSelectedEvidenceFiles] = useState<File[]>([]);
  const [selectedEvidenceNotes, setSelectedEvidenceNotes] = useState("");
  const [includeLinkedCapaInPdf, setIncludeLinkedCapaInPdf] = useState(true);
  const [includeEvidenceListInPdf, setIncludeEvidenceListInPdf] = useState(() => {
    if (typeof window === "undefined") return true;
    try {
      const stored = window.localStorage.getItem("ncr-report-include-evidence-list");
      return stored === null ? true : stored === "true";
    } catch {
      return true;
    }
  });
  const [externalFacingPdf, setExternalFacingPdf] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("ncr-report-external-facing") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem("ncr-report-include-evidence-list", String(includeEvidenceListInPdf));
    } catch {
      // localStorage can be unavailable (private browsing, blocked site data) - not worth surfacing.
    }
  }, [includeEvidenceListInPdf]);

  useEffect(() => {
    try {
      window.localStorage.setItem("ncr-report-external-facing", String(externalFacingPdf));
    } catch {
      // localStorage can be unavailable (private browsing, blocked site data) - not worth surfacing.
    }
  }, [externalFacingPdf]);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [generatingWord, setGeneratingWord] = useState(false);
  const [generatingFilteredNcrReport, setGeneratingFilteredNcrReport] = useState(false);

  const canCreateNcr = useMemo(() => {
    return imsPermissions.loaded && (imsPermissions.isMasterAdmin || imsPermissions.fullAccess || imsPermissions.canCreate);
  }, [imsPermissions.canCreate, imsPermissions.fullAccess, imsPermissions.isMasterAdmin, imsPermissions.loaded]);

  const canEditNcr = useMemo(() => {
    return imsPermissions.loaded && (imsPermissions.isMasterAdmin || imsPermissions.fullAccess || imsPermissions.canEdit);
  }, [imsPermissions.canEdit, imsPermissions.fullAccess, imsPermissions.isMasterAdmin, imsPermissions.loaded]);

  function requireCreatePermission(actionLabel: string) {
    if (canCreateNcr) return true;
    setMessage(`${actionLabel} requires Create permission for this IMS area.`);
    return false;
  }

  function requireEditPermission(actionLabel: string) {
    if (canEditNcr) return true;
    setMessage(`${actionLabel} requires Edit permission for this IMS area.`);
    return false;
  }

  async function loadData() {
    setLoading(true);

    const [
      { data: ncrData, error: ncrError },
      { data: capaData, error: capaError },
      { data: actionData, error: actionError },
      { data: evidenceData, error: evidenceError },
      { data: pdfData, error: pdfError },
    ] = await Promise.all([
      supabase.from("ncrs").select("*").order("created_at", { ascending: false }),
      supabase.from("capas").select("*").order("created_at", { ascending: false }),
      supabase
        .from("actions")
        .select("id,action_number,title,status,owner,due_date,linked_ncr_id,linked_ncr_number")
        .order("action_number", { ascending: true }),
      supabase
        .from("evidence_files")
        .select("*")
        .in("record_type", ["NCR", "CAPA"])
        .order("uploaded_at", { ascending: false }),
      supabase.from("ncr_capa_pdfs").select("*").order("generated_at", { ascending: false }),
    ]);

    const loadErrors = [
      ncrError ? `NCRs: ${ncrError.message}` : "",
      capaError ? `legacy CAPA data: ${capaError.message}` : "",
      actionError ? `linked actions: ${actionError.message}` : "",
      evidenceError ? `evidence: ${evidenceError.message}` : "",
      pdfError ? `saved PDFs: ${pdfError.message}` : "",
    ].filter(Boolean);

    if (loadErrors.length > 0) {
      console.error("Error loading NCR module data:", loadErrors);
      setMessage(`Load warning: ${loadErrors.join(" | ")}`);
    }

    setNcrs((ncrData as Ncr[]) || []);
    setCapas((capaData as Capa[]) || []);
    setLinkedActions((actionData as LinkedAction[]) || []);
    setEvidenceFiles((evidenceData as EvidenceFile[]) || []);
    setSavedPdfFiles((pdfData as NcrCapaPdf[]) || []);
    setRefreshStamp(new Date().toLocaleString("en-GB"));
    setLoading(false);
  }

  async function loadNcrOptions() {
    const options = await tryLoadNcrOptions();
    setNcrOptions(options);
  }

  async function loadPeople() {
    const { data, error } = await supabase
      .from("people")
      .select("id,name,email,department,active")
      .eq("active", true)
      .order("name", { ascending: true });

    if (error) {
      console.error("Error loading people:", error.message);
      return;
    }

    setPeople(((data as PersonOption[]) || []).filter((person) => Boolean(person.name?.trim())));
  }

  useEffect(() => {
    void loadData();
    void loadNcrOptions();
    void loadPeople();
  }, []);

  useEffect(() => {
    // A screen chosen in the address (including one the person picked themselves) wins; otherwise a filter link opens the register.
    if (requestedWorkspaceView) {
      setActiveWorkspaceView(requestedWorkspaceView);
      return;
    }

    if (hasRegisterQuery) {
      setActiveWorkspaceView("register");
    }
  }, [hasRegisterQuery, requestedWorkspaceView]);

  useEffect(() => {
    setEditRow(selectedRow);
    setSelectedEvidenceFiles([]);
    setSelectedEvidenceNotes("");
    setEditLinkedNcrToAdd("");
    setIncludeLinkedCapaInPdf(true);
    setIncludeEvidenceListInPdf(true);
    setExternalFacingPdf(false);
    setEditRootCauseOther(getOtherRootCauseCategoryText(selectedRow?.root_cause_category || ""));
  }, [selectedRow]);

  // ---- NCR history and Chase. Hidden until scripts/sql/ncr_history.sql has been run (the history table then answers).
  async function currentPersonName() {
    if (actorNameRef.current) return actorNameRef.current;
    try {
      const { data: userData } = await supabase.auth.getUser();
      const email = userData.user?.email || "";
      if (!email) return null;
      const { data: person } = await supabase.from("people").select("name").ilike("email", email).maybeSingle();
      actorNameRef.current = (person?.name as string | undefined) || email;
    } catch {
      return null;
    }
    return actorNameRef.current;
  }

  async function loadNcrHistory(ncrId: string) {
    const { data, error } = await supabase
      .from("ncr_history")
      .select("id,event,detail,actor,created_at")
      .eq("ncr_id", ncrId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) {
      setNcrHistoryReady(false);
      setNcrHistory([]);
      return;
    }
    setNcrHistoryReady(true);
    setNcrHistory((data || []) as typeof ncrHistory);
  }

  useEffect(() => {
    if (selectedRow?.type === "NCR") void loadNcrHistory(selectedRow.id);
    else setNcrHistory([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRow?.id, selectedRow?.type]);

  async function logNcrEvents(ncrId: string, events: Array<{ event: string; detail?: string }>) {
    if (!events.length) return;
    const actor = await currentPersonName();
    await supabase.from("ncr_history").insert(events.map((item) => ({ ncr_id: ncrId, event: item.event, detail: item.detail || null, actor })));
    void loadRegisterActivity();
  }

  async function chaseOwner(record: CombinedRow) {
    if (record.type !== "NCR") return;
    if (!requireEditPermission("Chasing an owner")) return;
    if (!record.owner.trim()) {
      alert("Name an owner first, so the reminder reaches someone.");
      return;
    }
    if (!window.confirm(`Email a reminder about ${record.number} to ${record.owner}?`)) return;
    setChasing(true);
    try {
      const response = await fetch("/api/ncr-chase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ncrId: record.id }),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string; ownerName?: string };
      if (!response.ok) alert(result.error || "The reminder could not be sent.");
      else setMessage(`Reminder emailed to ${result.ownerName || record.owner}.`);
    } catch {
      alert("The reminder could not be sent. Check your connection and try again.");
    } finally {
      setChasing(false);
      await loadNcrHistory(record.id);
      void loadRegisterActivity();
    }
  }

  // Emails one named owner a single reminder listing all of their overdue NCRs that have not been chased in the last 7 days.
  async function chaseNcrOwner(ownerName: string) {
    if (!requireEditPermission("Chasing owners")) return;
    const group = ownerGroups.find((item) => item.owner === ownerName);
    const count = group?.chasable.length ?? 0;
    if (count === 0) {
      alert("Nothing to chase: this person's overdue NCRs were all chased in the last 7 days.");
      return;
    }
    if (!window.confirm(`Email ${ownerName} one reminder listing ${count} overdue NCR${count === 1 ? "" : "s"}?\n\n${group?.chasable.map((n) => n.number).join(", ")}`)) return;
    setChasingNcrOwner(ownerName);
    try {
      const response = await fetch("/api/ncr-chase-owner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerName }),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string; ownerName?: string; count?: number };
      if (!response.ok) alert(result.error || "The reminder could not be sent.");
      else setMessage(`Reminder emailed to ${result.ownerName || ownerName} about ${result.count ?? count} NCR${(result.count ?? count) === 1 ? "" : "s"}.`);
    } catch {
      alert("The reminder could not be sent. Check your connection and try again.");
    } finally {
      setChasingNcrOwner("");
      await loadRegisterActivity();
    }
  }

  // Chases every overdue NCR currently shown that has a named person as owner and has not been chased in the last 7 days.
  async function chaseOverdueShown() {
    if (!requireEditPermission("Chasing owners")) return;
    const targets = filteredRows.filter((row) => {
      if (row.type !== "NCR" || row.status === "Closed" || rowDueState(row) !== "overdue") return false;
      if (!row.owner.trim() || /\bteam\b/i.test(row.owner)) return false;
      const last = lastChaseByNcr[row.id];
      return !last || Date.now() - new Date(last).getTime() >= NCR_CHASE_GAP_DAYS * DAY_MS_REG;
    });
    if (targets.length === 0) {
      alert("Nothing to chase: every overdue NCR shown either has no named owner or was chased in the last 7 days.");
      return;
    }
    const owners = Array.from(new Set(targets.map((row) => row.owner.trim())));
    const preview = targets.slice(0, 12).map((row) => `${row.number} - ${row.owner}`).join("\n");
    const more = targets.length > 12 ? `\n...and ${targets.length - 12} more` : "";
    if (!window.confirm(`Email a reminder about ${targets.length} overdue NCR${targets.length === 1 ? "" : "s"} to ${owners.length} owner${owners.length === 1 ? "" : "s"}?\n\n${preview}${more}\n\nEach NCR is chased once. Nothing repeats automatically.`)) return;
    setBulkChasing(true);
    let sent = 0;
    const failed: string[] = [];
    for (const row of targets) {
      try {
        const response = await fetch("/api/ncr-chase", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ncrId: row.id }),
        });
        if (response.ok) sent += 1;
        else failed.push(row.number);
      } catch {
        failed.push(row.number);
      }
    }
    setBulkChasing(false);
    await loadRegisterActivity();
    setMessage(`Reminders emailed for ${sent} NCR${sent === 1 ? "" : "s"}${failed.length ? `; could not send for ${failed.join(", ")}` : ""}.`);
  }

  // The new record fields only appear once scripts/sql/ncr_record_extras.sql has been run (the columns then exist on every row).
  const ncrExtrasReady = ncrs.some((n) => "raised_by" in n);
  // The effectiveness review fields only appear once scripts/sql/ncr_effectiveness_review.sql has been run.
  const ncrEffectivenessReady = ncrs.some((n) => "effectiveness_result" in n);
  const supplierOptions = useMemo(
    () => Array.from(new Set(ncrs.map((n) => (n.supplier || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [ncrs]
  );

  const combinedRows = useMemo<CombinedRow[]>(() => {
    const mappedNcrs: CombinedRow[] = ncrs.map((n) => ({
      type: "NCR",
      id: n.id,
      number: n.ncr_number || "NCR-???",
      title: n.title || "",
      description: n.description || "",
      containment_action: n.containment_action || "",
      corrective_action: n.corrective_action || "",
      severity: n.severity || "-",
      status: n.status || "Open",
      owner: n.owner || "",
      area: n.area || "",
      due_date: n.due_date || "",
      created_at: n.created_at || "",
      closed_at: n.closed_at || "",
      project: n.project || "",
      source_type: n.source_type || "Internal",
      linked_to: "",
      root_cause_category: n.root_cause_category || "",
      root_cause_description: n.root_cause_description || "",
      supplier_response: n.supplier_response || "",
      supplier_acknowledgement: n.supplier_acknowledgement || "",
      supplier: n.supplier || "",
      raised_by: n.raised_by || "",
      disposition: n.disposition || "",
      quantity_affected: n.quantity_affected || "",
      containment_by: n.containment_by || "",
      containment_on: n.containment_on || "",
      repeat_of: n.repeat_of || "",
      effectiveness_check: n.effectiveness_check || "",
      effectiveness_checker: n.effectiveness_checker || "",
      internal_hours: n.internal_hours == null ? "" : String(n.internal_hours),
      cost_amount: n.cost_amount == null ? "" : String(n.cost_amount),
      correction_description: "",
      corrective_action_description: "",
      effectiveness_status: normaliseNcrEffectiveness(n.effectiveness_result),
      effectiveness_review_date: n.effectiveness_checked_on || "",
      effectiveness_reviewer: "",
      effectiveness_comments: n.effectiveness_comments || "",
      effectiveness_due_date: "",
    }));

    const mappedCapas: CombinedRow[] = capas.map((c) => ({
      type: "CAPA",
      id: c.id,
      number: c.capa_number || "CAPA-???",
      title: c.title || "",
      description: c.description || "",
      containment_action: "",
      corrective_action: "",
      severity: "-",
      status: c.status || "Open",
      owner: c.owner || "",
      area: "",
      due_date: c.due_date || "",
      created_at: c.created_at || "",
      closed_at: "",
      project: c.project || "",
      source_type: "",
      linked_to: c.linked_to || "",
      root_cause_category: "",
      root_cause_description: "",
      supplier_response: "",
      supplier_acknowledgement: "",
      supplier: "",
      raised_by: "",
      disposition: "",
      quantity_affected: "",
      containment_by: "",
      containment_on: "",
      repeat_of: "",
      effectiveness_check: "",
      effectiveness_checker: "",
      internal_hours: "",
      cost_amount: "",
      correction_description: c.correction_description || "",
      corrective_action_description: c.corrective_action_description || "",
      effectiveness_status: normaliseEffectivenessStatus(c.effectiveness_status),
      effectiveness_review_date: c.effectiveness_review_date || "",
      effectiveness_reviewer: c.effectiveness_reviewer || "",
      effectiveness_comments: c.effectiveness_comments || "",
      effectiveness_due_date: c.effectiveness_due_date || "",
    }));

    return [...mappedNcrs, ...mappedCapas].sort((a, b) => {
      const aTime = new Date(a.created_at || 0).getTime();
      const bTime = new Date(b.created_at || 0).getTime();
      return bTime - aTime;
    });
  }, [ncrs, capas]);

  // A record that was open when the address was saved is reopened once the data has loaded.
  const selectionRestoredRef = useRef(false);
  const selectionInAddressOnLoadRef = useRef(selectedId !== "");
  const handledLinkRef = useRef("");

  useEffect(() => {
    if ((!linkedSearch && !directNcrNumber && !directNcrId) || combinedRows.length === 0) return;

    // Typing in the search box (or reloading a saved search) is not a link to a record: do not open the first match.
    const linkKey = `${linkedSearch}|${directNcrNumber}|${directNcrId}`;
    if (!directNcrNumber && !directNcrId) {
      if (typedSearchRef.current === linkedSearch) return;
      if (selectionInAddressOnLoadRef.current && !handledLinkRef.current) {
        handledLinkRef.current = linkKey;
        return;
      }
    }
    if (handledLinkRef.current === linkKey) return;

    const value = (directNcrNumber || linkedSearch).toLowerCase();
    const match = combinedRows.find(
      (row) =>
        row.type === "NCR" &&
        ((directNcrId && row.id === directNcrId) ||
          Boolean(
            value &&
              (row.number.toLowerCase() === value ||
                row.title.toLowerCase().includes(value) ||
                row.linked_to.toLowerCase().includes(value))
          ))
    );

    if (match) {
      handledLinkRef.current = linkKey;
      setActiveLogTab(match.type);
      setActiveWorkspaceView("register");
      setSelectedRow((current) => (current?.id === match.id ? current : match));
    }
  }, [directNcrId, directNcrNumber, linkedSearch, combinedRows]);

  useEffect(() => {
    if (!selectionRestoredRef.current) {
      if (!selectedId) {
        selectionRestoredRef.current = true;
        return;
      }
      if (combinedRows.length === 0) return;
      selectionRestoredRef.current = true;
      const saved =
        combinedRows.find((row) => row.id === selectedId && row.type === activeLogTab) ||
        combinedRows.find((row) => row.id === selectedId);
      if (saved) setSelectedRow((current) => current || saved);
      return;
    }
    setSelectedId(selectedRow?.id ?? "");
  }, [selectedRow, selectedId, combinedRows]);

  const evidenceCountMap = useMemo(() => {
    const map = new Map<string, number>();
    evidenceFiles.forEach((file) => {
      const key = `${file.record_type}-${file.record_id}`;
      map.set(key, (map.get(key) || 0) + 1);
    });
    return map;
  }, [evidenceFiles]);

  const selectedRowEvidence = useMemo(() => {
    if (!selectedRow) return [];
    return evidenceFiles.filter(
      (file) => file.record_type === selectedRow.type && file.record_id === selectedRow.id
    );
  }, [evidenceFiles, selectedRow]);

  const selectedLinkedActions = useMemo(() => {
    if (!selectedRow || selectedRow.type !== "NCR") return [];
    return linkedActions.filter(
      (action) =>
        (action.linked_ncr_id && action.linked_ncr_id === selectedRow.id) ||
        (action.linked_ncr_number && action.linked_ncr_number === selectedRow.number)
    );
  }, [linkedActions, selectedRow]);

  function selectRowAndScroll(row: CombinedRow) {
    setSelectedRow(row);
    window.setTimeout(() => {
      selectedDetailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  const selectedNcrPdfEvidence = useMemo(() => {
    if (!selectedRow || selectedRow.type !== "NCR") return [];
    return evidenceFiles.filter((file) => file.record_type === "NCR" && file.record_id === selectedRow.id);
  }, [evidenceFiles, selectedRow]);

  const selectedSavedPdfHistory = useMemo(() => {
    if (!selectedRow || selectedRow.type !== "NCR") return [];
    return savedPdfFiles.filter((file) => file.ncr_id === selectedRow.id);
  }, [savedPdfFiles, selectedRow]);

  const latestSavedPdf = useMemo(() => {
    return selectedSavedPdfHistory[0] || null;
  }, [selectedSavedPdfHistory]);

  const statusOptions = ["Open", "In Progress", "Closed"];
  const severityOptions = ["Low", "Medium", "High"];
  const sourceOptions = ["Internal", "Supplier", "External"];
  const rootCauseOptions = [
    "Human Error",
    "Procedure Gap",
    "Training / Competence",
    "Supplier Issue",
    "Design Issue",
    "Equipment Failure",
    "Other",
  ];
  const effectivenessStatusOptions = ["Pending", "Effective", "Not Effective"];

  const projectOptions = useMemo(() => {
    const values = new Set<string>();
    combinedRows.filter((row) => row.type === "NCR").forEach((row) => {
      if (row.project?.trim()) values.add(row.project.trim());
    });
    return ["All", ...Array.from(values).sort()];
  }, [combinedRows]);

  const yearOptions = useMemo(() => {
    const values = new Set<string>();
    ncrs.forEach((ncr) => {
      const value = ncr.created_at ? new Date(ncr.created_at) : null;
      if (value && !Number.isNaN(value.getTime())) values.add(String(value.getFullYear()));
    });
    values.add(String(new Date().getFullYear()));
    return ["All Years", ...Array.from(values).sort((a, b) => Number(b) - Number(a))];
  }, [ncrs]);

  const peopleNameOptions = useMemo(() => {
    return Array.from(
      new Set(people.map((person) => person.name?.trim()).filter((name): name is string => Boolean(name)))
    ).sort((a, b) => a.localeCompare(b));
  }, [people]);

  const createOwnerOptions = useMemo(() => {
    const currentOwner = newNcr.owner.trim();
    if (!currentOwner || peopleNameOptions.includes(currentOwner)) return peopleNameOptions;
    return [currentOwner, ...peopleNameOptions];
  }, [newNcr.owner, peopleNameOptions]);

  const editOwnerOptions = useMemo(() => {
    const currentOwner = editRow?.owner.trim() || "";
    if (!currentOwner || peopleNameOptions.includes(currentOwner)) return peopleNameOptions;
    return [currentOwner, ...peopleNameOptions];
  }, [editRow?.owner, peopleNameOptions]);

  const supplierSummary = useMemo(() => {
    const groups = new Map<string, CombinedRow[]>();
    let withoutSupplier = 0;
    for (const row of combinedRows) {
      if (row.type !== "NCR") continue;
      const name = (row.supplier || "").trim();
      if (!name) {
        withoutSupplier += 1;
        continue;
      }
      const key = name.toLowerCase();
      groups.set(key, [...(groups.get(key) || []), row]);
    }
    const rows = Array.from(groups.values()).map((items) => {
      const open = items.filter((row) => row.status !== "Closed");
      const closed = items.filter((row) => row.status === "Closed");
      const closeDays = closed.map((row) => ncrAgeDays(row)).filter((value): value is number => value !== null);
      const causeCounts = new Map<string, number>();
      for (const row of items) {
        const cause = (row.root_cause_category || "").trim();
        if (cause) causeCounts.set(cause, (causeCounts.get(cause) || 0) + 1);
      }
      const topCause = Array.from(causeCounts.entries()).sort((a, b) => b[1] - a[1])[0];
      const costTotal = items.reduce((sum, row) => sum + (toNumberOrNull(row.cost_amount) || 0), 0);
      const repeats = items.filter((row) => (row.repeat_of || "").trim()).length;
      return {
        name: items[0].supplier.trim(),
        total: items.length,
        open: open.length,
        overdue: open.filter((row) => rowDueState(row) === "overdue").length,
        high: items.filter((row) => getSeverityDisplay(row.severity) === "High").length,
        repeats,
        avgCloseDays: closeDays.length ? Math.round(closeDays.reduce((a, b) => a + b, 0) / closeDays.length) : null,
        topCause: topCause ? `${topCause[0]} (${topCause[1]})` : "-",
        costTotal,
      };
    });
    rows.sort((a, b) => b.open - a.open || b.total - a.total || a.name.localeCompare(b.name));
    return { rows, withoutSupplier };
  }, [combinedRows]);

  const ncrRegisterGrid = activityReady ? "1fr 2.2fr 0.8fr 1.1fr 0.9fr 0.9fr 0.5fr 1.2fr" : "1.1fr 2.3fr 1fr 1fr 1fr 1.1fr 0.5fr";

  function rowMatchesView(row: CombinedRow, view: NcrListView) {
    if (!view) return true;
    if (row.type !== "NCR" || row.status === "Closed") return false;
    if (view === "overdue") return rowDueState(row) === "overdue";
    if (view === "week") return rowDueState(row) === "soon";
    if (view === "owner") return !row.owner.trim() || /\bteam\b/i.test(row.owner);
    if (view === "mine") return Boolean(myName) && row.owner.trim().toLowerCase() === myName.toLowerCase();
    if (view === "stale") {
      if (!activityReady) return false;
      const last = activityByNcr[row.id]?.at || row.created_at || "";
      return last ? Date.now() - new Date(last).getTime() >= NCR_STALE_DAYS * DAY_MS_REG : false;
    }
    return true;
  }

  const viewCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const view of NCR_LIST_VIEWS) {
      counts[view.key] = view.key ? combinedRows.filter((row) => rowMatchesView(row, view.key)).length : 0;
    }
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combinedRows, myName, activityByNcr, activityReady]);

  async function loadRegisterActivity() {
    const { data, error } = await supabase
      .from("ncr_history")
      .select("ncr_id,event,created_at")
      .order("created_at", { ascending: false })
      .limit(5000);
    if (error) {
      setActivityReady(false);
      return;
    }
    const latest: Record<string, { event: string; at: string }> = {};
    const chased: Record<string, string> = {};
    for (const item of (data || []) as Array<{ ncr_id: string; event: string; created_at: string }>) {
      if (!latest[item.ncr_id]) latest[item.ncr_id] = { event: item.event, at: item.created_at };
      if (item.event === "Chased" && !chased[item.ncr_id]) chased[item.ncr_id] = item.created_at;
    }
    setActivityByNcr(latest);
    setLastChaseByNcr(chased);
    setActivityReady(true);
  }

  useEffect(() => {
    void loadRegisterActivity();
    void currentPersonName().then((name) => setMyName(name || ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredRows = useMemo(() => {
    const filtered = combinedRows.filter((row) => {
      const q = search.trim().toLowerCase();

      const matchesSearch =
        !q ||
        row.number.toLowerCase().includes(q) ||
        row.title.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q) ||
        row.owner.toLowerCase().includes(q) ||
        row.project.toLowerCase().includes(q) ||
        row.linked_to.toLowerCase().includes(q);

      const matchesType = row.type === activeLogTab;
      const matchesStatus = statusFilter === "All" || row.status === statusFilter;
      const matchesSeverity =
        activeLogTab === "CAPA" || severityFilter === "All" || row.severity === severityFilter;
      const matchesSource =
        activeLogTab === "CAPA" || sourceFilter === "All" || row.source_type === sourceFilter;
      const matchesProject = projectFilter === "All" || row.project === projectFilter;
      const matchesOverdueOnly = !linkedOverdueOnly || rowDueState(row) === "overdue";
      // Closed NCRs only show when asked for: the tick box, or a request that is explicitly about closed
      // records (Closed status/KPI, a closed month, a direct link to an NCR, or a search).
      const includeClosedNcrs =
        showClosedNcrs ||
        statusFilter === "Closed" ||
        ncrQuickFilter === "Closed" ||
        ncrQuickFilter === "All" ||
        Boolean(linkedClosedMonth) ||
        Boolean(directNcrNumber) ||
        Boolean(directNcrId) ||
        q.length > 0;
      const matchesClosedVisibility = includeClosedNcrs || row.status !== "Closed";
      const matchesDueWindow =
        linkedDueWindow <= 0 ||
        (() => {
          if (!row.due_date || row.status === "Closed") return false;
          const days = getOverdueDays(row.due_date);
          return days !== null && days >= 0 && days <= linkedDueWindow;
        })();
      const rowYear = row.created_at ? String(new Date(row.created_at).getFullYear()) : "";
      const matchesCreatedMonth = !linkedCreatedMonth || row.created_at?.startsWith(linkedCreatedMonth);
      const matchesClosedMonth =
        !linkedClosedMonth ||
        (row.status === "Closed" && (row.closed_at || row.created_at || "").startsWith(linkedClosedMonth));
      const matchesYear = yearFilter === "All Years" || rowYear === yearFilter;
      const matchesQuickFilter =
        !ncrQuickFilter ||
        (ncrQuickFilter === "All" && ["Open", "In Progress", "Closed"].includes(row.status)) ||
        (ncrQuickFilter === "Open" && row.status === "Open") ||
        (ncrQuickFilter === "In Progress" && row.status === "In Progress") ||
        (ncrQuickFilter === "Closed" && row.status === "Closed") ||
        (ncrQuickFilter === "Overdue" && rowDueState(row) === "overdue") ||
        (ncrQuickFilter === "DueSoon" && rowDueState(row) === "soon");

      const matchesView = activeLogTab !== "NCR" || rowMatchesView(row, listView);
      const attention = rowDueState(row) === "overdue" || row.status === "Open";
      const matchesAttention = !showAttentionOnly || attention;

      return (
        matchesSearch &&
        matchesType &&
        matchesStatus &&
        matchesSeverity &&
        matchesSource &&
        matchesProject &&
        matchesDueWindow &&
        matchesCreatedMonth &&
        matchesClosedMonth &&
        matchesYear &&
        matchesOverdueOnly &&
        matchesQuickFilter &&
        matchesClosedVisibility &&
        matchesView &&
        matchesAttention
      );
    });

    return [...filtered].sort((a, b) => {
      const aCreated = new Date(a.created_at || 0).getTime();
      const bCreated = new Date(b.created_at || 0).getTime();

      if (activeLogTab === "NCR") {
        if (ncrSort) {
          const directionFactor = ncrSort.direction === "asc" ? 1 : -1;
          let result = 0;

          if (ncrSort.key === "number") {
            result = getTrailingNumber(a.number) - getTrailingNumber(b.number);
          } else if (ncrSort.key === "severity") {
            result = getNcrSeveritySortRank(a.severity) - getNcrSeveritySortRank(b.severity);
          } else if (ncrSort.key === "status") {
            result = getNcrStatusSortRank(a.status) - getNcrStatusSortRank(b.status);
          } else if (ncrSort.key === "due_date") {
            const aDueTime = a.due_date ? new Date(a.due_date).getTime() : Number.MAX_SAFE_INTEGER;
            const bDueTime = b.due_date ? new Date(b.due_date).getTime() : Number.MAX_SAFE_INTEGER;
            result = aDueTime - bDueTime;
          }

          if (result !== 0) return result * directionFactor;
          return bCreated - aCreated;
        }

        const aNumber = getTrailingNumber(a.number);
        const bNumber = getTrailingNumber(b.number);
        if (aNumber !== bNumber) return bNumber - aNumber;
        return bCreated - aCreated;
      }

      const aDueState = rowDueState(a);
      const bDueState = rowDueState(b);
      const aDueRank = aDueState === "overdue" ? 0 : aDueState === "soon" ? 1 : 2;
      const bDueRank = bDueState === "overdue" ? 0 : bDueState === "soon" ? 1 : 2;
      if (aDueRank !== bDueRank) return aDueRank - bDueRank;

      const aDueTime = a.due_date ? new Date(a.due_date).getTime() : Number.MAX_SAFE_INTEGER;
      const bDueTime = b.due_date ? new Date(b.due_date).getTime() : Number.MAX_SAFE_INTEGER;
      if (aDueTime !== bDueTime) return aDueTime - bDueTime;

      return bCreated - aCreated;
    });
  }, [
    combinedRows,
    search,
    statusFilter,
    severityFilter,
    sourceFilter,
    projectFilter,
    yearFilter,
    ncrQuickFilter,
    linkedOverdueOnly,
    linkedDueWindow,
    linkedCreatedMonth,
    linkedClosedMonth,
    directNcrNumber,
    directNcrId,
    showClosedNcrs,
    showAttentionOnly,
    activeLogTab,
    ncrSort,
    listView,
    myName,
    activityByNcr,
    activityReady,
  ]);

  const ownerGroups = useMemo(
    () =>
      groupNcrsByOwner(
        filteredRows
          .filter((row) => row.type === "NCR")
          .map((row) => ({ id: row.id, number: row.number, title: row.title, severity: getSeverityDisplay(row.severity), owner: row.owner, status: row.status, due_date: row.due_date })),
        lastChaseByNcr
      ),
    [filteredRows, lastChaseByNcr]
  );

  function clearFilters() {
    setSearch("");
    setStatusFilter("All");
    setSeverityFilter("All");
    setSourceFilter("All");
    setProjectFilter("All");
    setShowAttentionOnly(false);
    setNcrQuickFilter("");
    setShowClosedNcrs(false);
    setYearFilter(String(new Date().getFullYear()));
  }

  function applyKpiFilter(filter: NcrQuickFilter) {
    setActiveWorkspaceView("register");
    setActiveLogTab("NCR");
    setNcrQuickFilter(filter);
  }

  function toggleNcrSort(key: NcrSortKey) {
    if (!ncrSort || ncrSort.key !== key) {
      setNcrSortKey(key);
      setNcrSortDirection("asc");
      return;
    }
    setNcrSortDirection(ncrSort.direction === "asc" ? "desc" : "asc");
  }

  function ncrSortLabel(key: NcrSortKey, label: string) {
    if (ncrSort?.key !== key) return label;
    return `${label} ${ncrSort.direction === "asc" ? "↑" : "↓"}`;
  }

  const kpis = useMemo(() => {
    const yearScopedNcrs = combinedRows.filter((row) => {
      if (row.type !== "NCR") return false;
      const rowYear = row.created_at ? String(new Date(row.created_at).getFullYear()) : "";
      return yearFilter === "All Years" || rowYear === yearFilter;
    });
    const openNcrsCount = yearScopedNcrs.filter((n) => n.status === "Open").length;
    const inProgressCount = yearScopedNcrs.filter((n) => n.status === "In Progress").length;
    const closedCount = yearScopedNcrs.filter((n) => n.status === "Closed").length;
    const totalNcrs = openNcrsCount + inProgressCount + closedCount;
    const overdue = yearScopedNcrs.filter((row) => rowDueState(row) === "overdue").length;
    const dueSoon = yearScopedNcrs.filter((row) => rowDueState(row) === "soon").length;

    return {
      totalNcrs,
      openItems: openNcrsCount,
      inProgress: inProgressCount,
      closed: closedCount,
      overdue,
      dueSoon,
    };
  }, [combinedRows, yearFilter]);

  const yearScopedNcrRows = useMemo(() => {
    return combinedRows.filter((row) => {
      if (row.type !== "NCR") return false;
      const rowYear = row.created_at ? String(new Date(row.created_at).getFullYear()) : "";
      return yearFilter === "All Years" || rowYear === yearFilter;
    });
  }, [combinedRows, yearFilter]);

  const ncrStatusStory = useMemo(
    () =>
      statusOptions.map((status) => ({
        label: status,
        value: yearScopedNcrRows.filter((row) => row.status === status).length,
        color: status === "Closed" ? "#005670" : status === "In Progress" ? "#53565A" : "#FFAD00",
      })),
    [statusOptions, yearScopedNcrRows]
  );

  const ncrSeverityStory = useMemo(
    () =>
      severityOptions.map((severity) => ({
        label: severity,
        value: yearScopedNcrRows.filter((row) => row.severity === severity).length,
        color: severity === "High" ? "#F93822" : severity === "Medium" ? "#FFAD00" : "#005670",
      })),
    [severityOptions, yearScopedNcrRows]
  );

  const ncrSourceStory = useMemo(
    () =>
      sourceOptions.map((source) => ({
        label: source,
        value: yearScopedNcrRows.filter((row) => row.source_type === source).length,
        color: source === "Supplier" ? "#63B1BC" : source === "External" ? "#53565A" : "#005670",
      })),
    [sourceOptions, yearScopedNcrRows]
  );

  const ncrDueStory = useMemo(
    () => [
      {
        label: "Overdue",
        value: yearScopedNcrRows.filter((row) => rowDueState(row) === "overdue").length,
        color: "#F93822",
      },
      {
        label: "Due 7 Days",
        value: yearScopedNcrRows.filter((row) => rowDueState(row) === "soon").length,
        color: "#FFAD00",
      },
      {
        label: "In Date",
        value: yearScopedNcrRows.filter((row) => rowDueState(row) === "ok").length,
        color: "#005670",
      },
      {
        label: "No Due Date",
        value: yearScopedNcrRows.filter((row) => !row.due_date).length,
        color: "#53565A",
      },
    ],
    [yearScopedNcrRows]
  );

  const ncrClosureRate = useMemo(() => {
    if (kpis.totalNcrs === 0) return 0;
    return Math.round((kpis.closed / kpis.totalNcrs) * 100);
  }, [kpis.closed, kpis.totalNcrs]);

  const latestRecordLabel = useMemo(() => {
    const latest = combinedRows.find((row) => row.type === "NCR");
    return latest ? `${latest.number} - ${latest.title}` : "No NCR records";
  }, [combinedRows]);

  const topRaisedNcrs = useMemo(() => {
    return [...ncrs]
      .sort((a, b) => {
        const severityRank = getSeverityRank(a.severity) - getSeverityRank(b.severity);
        if (severityRank !== 0) return severityRank;

        const aTime = new Date(a.created_at || 0).getTime();
        const bTime = new Date(b.created_at || 0).getTime();
        return bTime - aTime;
      })
      .slice(0, 5);
  }, [ncrs]);

  const topUpcomingCapas = useMemo(() => {
    return [...capas]
      .sort((a, b) => {
        const aState = dueState(a.due_date);
        const bState = dueState(b.due_date);
        const aRank = aState === "overdue" ? 0 : aState === "soon" ? 1 : 2;
        const bRank = bState === "overdue" ? 0 : bState === "soon" ? 1 : 2;
        if (aRank !== bRank) return aRank - bRank;

        const aTime = a.due_date ? new Date(a.due_date).getTime() : Number.MAX_SAFE_INTEGER;
        const bTime = b.due_date ? new Date(b.due_date).getTime() : Number.MAX_SAFE_INTEGER;
        return aTime - bTime;
      })
      .slice(0, 5);
  }, [capas]);

  const newCapaLinkedItems = useMemo(() => {
    return newCapa.linked_to
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }, [newCapa.linked_to]);

  const editCapaLinkedItems = useMemo(() => {
    if (!editRow || editRow.type !== "CAPA") return [];
    return editRow.linked_to
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }, [editRow]);

  function handleCreateNcrFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    if (!requireCreatePermission("Adding NCR evidence")) {
      event.target.value = "";
      return;
    }
    setCreateNcrFiles(Array.from(event.target.files || []));
  }

  function handleCreateCapaFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    if (!requireCreatePermission("Adding CAPA evidence")) {
      event.target.value = "";
      return;
    }
    setCreateCapaFiles(Array.from(event.target.files || []));
  }

  function handleSelectedEvidenceFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    if (!requireEditPermission("Adding evidence")) {
      event.target.value = "";
      return;
    }
    setSelectedEvidenceFiles(Array.from(event.target.files || []));
  }

  async function uploadEvidenceForRecord(
    recordType: "NCR" | "CAPA",
    recordId: string,
    files: File[],
    notes: string
  ) {
    if (!files.length) return { ok: true as const };

    const uploadedPaths: string[] = [];
    const metadataRows: Array<{
      record_type: "NCR" | "CAPA";
      record_id: string;
      file_name: string;
      file_path: string;
      file_size: number;
      content_type: string;
      notes: string | null;
      uploaded_at: string;
    }> = [];

    for (const file of files) {
      const safeName = sanitizeFileName(file.name);
      const filePath = `${recordType}/${recordId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;

      const { error: uploadError } = await supabase.storage
        .from("quality-evidence")
        .upload(filePath, file, { contentType: uploadContentType(file),
          cacheControl: "3600",
          upsert: false,
        });

      if (uploadError) {
        return { ok: false as const, message: uploadError.message };
      }

      uploadedPaths.push(filePath);

      metadataRows.push({
        record_type: recordType,
        record_id: recordId,
        file_name: file.name,
        file_path: filePath,
        file_size: file.size,
        content_type: file.type || "application/octet-stream",
        notes: notes.trim() || null,
        uploaded_at: new Date().toISOString(),
      });
    }

    const { error: metadataError } = await supabase.from("evidence_files").insert(metadataRows);

    if (metadataError) {
      const shouldRetryLegacyInsert =
        metadataError.code === "PGRST204" ||
        /content_type|notes|uploaded_at|schema cache/i.test(metadataError.message);

      if (shouldRetryLegacyInsert) {
        const legacyRows = metadataRows.map(({ content_type, notes, uploaded_at, ...row }) => row);
        const { error: legacyError } = await supabase.from("evidence_files").insert(legacyRows);
        if (!legacyError) return { ok: true as const };
      }

      if (uploadedPaths.length > 0) {
        await supabase.storage.from("quality-evidence").remove(uploadedPaths);
      }

      return { ok: false as const, message: metadataError.message };
    }

    return { ok: true as const };
  }

  async function handleCompletedNcrUpload(row: CombinedRow, event: React.ChangeEvent<HTMLInputElement>) {
    if (!requireEditPermission("Importing completed NCR responses")) {
      event.target.value = "";
      return;
    }
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setImportingNcrWordId(row.id);
    setNcrImportPreview(null);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("expectedNumber", row.number);
      const response = await fetch("/api/ncr-completed-import", { method: "POST", body });
      const result = (await response.json()) as { error?: string; fields?: NcrImportFields };
      if (!response.ok || !result.fields) throw new Error(result.error || "The completed NCR could not be read.");
      setNcrImportPreview({ ncrId: row.id, file, fields: result.fields });
      setMessage(`${row.number} extracted. Review the proposed changes before applying them.`);
    } catch (error) {
      setMessage(`Completed NCR import failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setImportingNcrWordId("");
    }
  }

  async function applyCompletedNcrImport(row: CombinedRow, accept: boolean) {
    const preview = ncrImportPreview;
    if (!preview || preview.ncrId !== row.id) return;
    if (!requireEditPermission("Applying completed NCR responses")) return;

    setApplyingNcrImport(true);
    try {
      if (accept) {
        const payload: Record<string, string> = {};
        (Object.keys(preview.fields) as Array<keyof NcrImportFields>).forEach((field) => {
          const value = String(preview.fields[field] || "").trim();
          if (value && value !== String(row[field] || "").trim()) payload[field] = value;
        });
        if (Object.keys(payload).length) {
          const { error } = await supabase.from("ncrs").update(payload).eq("id", row.id);
          if (error) throw new Error(error.message);
          // loadData() below refreshes the register, but the open edit form
          // holds its own copy of the row - patch it locally too so the
          // fields the user just approved show up immediately.
          setEditRow((prev) => (prev && prev.id === row.id ? { ...prev, ...payload } : prev));
          setSelectedRow((prev) => (prev && prev.id === row.id ? { ...prev, ...payload } : prev));
        }
      }

      // The returned file is kept as evidence either way - even a rejected
      // round is part of the record, so nothing about the supplier/client
      // exchange gets lost if this needs another back-and-forth.
      const uploadResult = await uploadEvidenceForRecord(
        "NCR",
        row.id,
        [preview.file],
        accept ? "Supplier / client response - accepted" : "Supplier / client response - not yet accepted, needs revision"
      );
      if (!uploadResult.ok) throw new Error(uploadResult.message);

      setNcrImportPreview(null);
      await loadData();
      setMessage(
        accept
          ? `${row.number} updated from the returned Word document and the source file was retained as evidence.`
          : `${row.number} response kept as evidence. No fields were changed - awaiting a revised response.`
      );
    } catch (error) {
      setMessage(`NCR update failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setApplyingNcrImport(false);
    }
  }

  function renderNcrImportPreview(row: CombinedRow) {
    const preview = ncrImportPreview?.ncrId === row.id ? ncrImportPreview : null;
    if (!preview) return null;

    const labels: Record<keyof NcrImportFields, string> = {
      containment_action: "Containment Action",
      corrective_action: "Corrective Action",
      root_cause_category: "Root Cause Category",
      root_cause_description: "Root Cause Description",
      supplier_response: "Response / Proposed Action",
      supplier_acknowledgement: "Acknowledgement / Responsible Contact",
    };
    const changes = (Object.keys(labels) as Array<keyof NcrImportFields>).filter((field) => {
      const value = String(preview.fields[field] || "").trim();
      return value && value !== String(row[field] || "").trim();
    });

    return (
      <div style={importPreviewStyle}>
        <div style={importPreviewHeadStyle}>
          <div>
            <strong>Returned NCR response review</strong>
            <div style={{ fontSize: "12px", color: "#53565A" }}>{preview.file.name}</div>
          </div>
          <button type="button" style={quietLinkButtonStyle} onClick={() => setNcrImportPreview(null)}>
            Discard
          </button>
        </div>
        {changes.length ? (
          <div style={importComparisonStyle}>
            {changes.map((field) => (
              <div key={field} style={importComparisonRowStyle}>
                <strong>{labels[field]}</strong>
                <div>
                  <span style={{ fontSize: "11px", fontWeight: 800, color: "#53565A", textTransform: "uppercase" }}>Current IMS</span>
                  <p style={{ margin: "4px 0 0" }}>{String(row[field] || "Not recorded")}</p>
                </div>
                <div>
                  <span style={{ fontSize: "11px", fontWeight: 800, color: "#53565A", textTransform: "uppercase" }}>Returned Word</span>
                  <p style={{ margin: "4px 0 0" }}>{String(preview.fields[field])}</p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p style={emptyTextStyle}>No populated fields differ from the current IMS record.</p>
        )}
        <div style={buttonRowStyle}>
          <button
            type="button"
            style={primaryButton}
            disabled={!changes.length || applyingNcrImport}
            onClick={() => void applyCompletedNcrImport(row, true)}
          >
            {applyingNcrImport ? "Applying..." : "Approve Updates"}
          </button>
          <button
            type="button"
            style={secondaryButton}
            disabled={applyingNcrImport}
            onClick={() => void applyCompletedNcrImport(row, false)}
          >
            {applyingNcrImport ? "Saving..." : "Reject - Keep as Evidence"}
          </button>
        </div>
      </div>
    );
  }

  function addLinkedNcrToNewCapa() {
    if (!newLinkedNcrToAdd) return;

    setNewCapa((prev) => {
      const existing = prev.linked_to
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

      if (existing.includes(newLinkedNcrToAdd)) {
        return prev;
      }

      return {
        ...prev,
        linked_to: [...existing, newLinkedNcrToAdd].join(", "),
      };
    });

    setNewLinkedNcrToAdd("");
  }

  function removeLinkedNcrFromNewCapa(reference: string) {
    setNewCapa((prev) => {
      const next = prev.linked_to
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
        .filter((item) => item !== reference);

      return {
        ...prev,
        linked_to: next.join(", "),
      };
    });
  }

  function addLinkedNcrToEditCapa() {
    if (!editLinkedNcrToAdd || !editRow || editRow.type !== "CAPA") return;

    const existing = editRow.linked_to
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    if (existing.includes(editLinkedNcrToAdd)) {
      setEditLinkedNcrToAdd("");
      return;
    }

    setEditRow({
      ...editRow,
      linked_to: [...existing, editLinkedNcrToAdd].join(", "),
    });
    setEditLinkedNcrToAdd("");
  }

  function removeLinkedNcrFromEditCapa(reference: string) {
    if (!editRow || editRow.type !== "CAPA") return;

    const next = editRow.linked_to
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .filter((item) => item !== reference);

    setEditRow({
      ...editRow,
      linked_to: next.join(", "),
    });
  }

  async function createNcr() {
    if (!requireCreatePermission("Creating NCRs")) return;

    if (!newNcr.title.trim()) {
      alert("Please enter an NCR title.");
      return;
    }

    // Every NCR needs one named person who can be chased, not a team.
    if (!newNcr.owner.trim()) {
      alert("Please choose a named owner. A person is needed so reminders reach someone.");
      return;
    }

    setSaving(true);

    const nextNumber = buildNextNumber("NCR", ncrs.map((n) => n.ncr_number));

    // Who raised it, taken from the signed-in person (only when the new columns exist).
    let raisedBy: string | null = null;
    if (ncrExtrasReady) {
      try {
        const { data: userData } = await supabase.auth.getUser();
        const email = userData.user?.email || "";
        if (email) {
          const { data: person } = await supabase.from("people").select("name").ilike("email", email).maybeSingle();
          raisedBy = (person?.name as string | undefined) || email;
        }
      } catch {
        raisedBy = null;
      }
    }

    const { data, error } = await supabase
      .from("ncrs")
      .insert([
          {
            ncr_number: nextNumber,
            title: newNcr.title.trim(),
            description: newNcr.description.trim() || null,
            containment_action: newNcr.containment_action.trim() || null,
            corrective_action: newNcr.corrective_action.trim() || null,
            severity: newNcr.severity,
            status: newNcr.status,
            owner: newNcr.owner.trim() || null,
            area: newNcr.area.trim() || null,
            due_date: newNcr.due_date || null,
            closed_at: newNcr.status === "Closed" ? new Date().toISOString() : null,
            project: newNcr.project.trim() || null,
            source_type: newNcr.source_type,
            root_cause_category: resolveRootCauseCategory(newNcr.root_cause_category, newRootCauseOther) || null,
            root_cause_description: newNcr.root_cause_description.trim() || null,
            ...(ncrExtrasReady ? { supplier: newNcr.supplier.trim() || null, raised_by: raisedBy } : {}),
          },
      ])
      .select("*")
      .single();

    if (error || !data) {
      setSaving(false);
      alert(`Error creating NCR: ${error?.message || "Unknown error"}`);
      return;
    }

    if (ncrHistoryReady) {
      await logNcrEvents(data.id, [{ event: "Raised", detail: `Owner ${newNcr.owner.trim()}, ${newNcr.severity} severity` }]);
    }

    if (createNcrFiles.length > 0) {
      const uploadResult = await uploadEvidenceForRecord(
        "NCR",
        data.id,
        createNcrFiles,
        createNcrEvidenceNotes
      );

      if (!uploadResult.ok) {
        setSaving(false);
        setMessage(`NCR created, but evidence upload failed: ${uploadResult.message}`);
        await loadData();
        return;
      }
    }

    setNewNcr({
      title: "",
      description: "",
      containment_action: "",
      corrective_action: "",
      severity: "Medium",
      status: "Open",
      owner: "",
      area: "",
      due_date: "",
      project: "",
      source_type: "Internal",
      supplier: "",
      root_cause_category: "",
      root_cause_description: "",
    });
    setCreateNcrFiles([]);
    setCreateNcrEvidenceNotes("");
    setNewRootCauseOther("");
    setSaving(false);
    setMessage(`${nextNumber} created successfully.`);

    if (newNcr.owner.trim()) {
      const ownerRecord = people.find((p) => (p.name ?? "").toLowerCase() === newNcr.owner.trim().toLowerCase());
      if (ownerRecord?.email) {
        void fetch("/api/notify-assignment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "assigned",
            recipientEmail: ownerRecord.email,
            recipientName: ownerRecord.name,
            itemType: "NCR",
            itemRef: nextNumber,
            itemTitle: newNcr.title.trim(),
            status: newNcr.status,
            dueDate: newNcr.due_date || undefined,
            itemUrl: `${window.location.origin}/ncr-capa?ncr=${encodeURIComponent(nextNumber)}`,
          }),
        });
      }
    }

    await loadData();
    await loadNcrOptions();
  }

  async function createCapa() {
    if (!requireCreatePermission("Creating CAPAs")) return;

    if (!newCapa.title.trim()) {
      alert("Please enter a CAPA title.");
      return;
    }

    setSaving(true);

    if (
      newCapa.status === "Closed" &&
      normaliseEffectivenessStatus(newCapa.effectiveness_status) !== "Effective"
    ) {
      setSaving(false);
      setMessage("CAPA cannot be closed until effectiveness is reviewed and marked Effective.");
      return;
    }

    const nextNumber = buildNextNumber("CAPA", capas.map((c) => c.capa_number));
    const cleanedLinkedTo = newCapa.linked_to
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .join(", ");

    const { data, error } = await supabase
      .from("capas")
      .insert([
        {
          capa_number: nextNumber,
          title: newCapa.title.trim(),
          description: newCapa.description.trim() || null,
          status: newCapa.status,
          owner: newCapa.owner.trim() || null,
          due_date: newCapa.due_date || null,
          linked_to: cleanedLinkedTo || null,
          project: newCapa.project.trim() || null,
          correction_description: newCapa.correction_description.trim() || null,
          corrective_action_description: newCapa.corrective_action_description.trim() || null,
          effectiveness_status: normaliseEffectivenessStatus(newCapa.effectiveness_status),
          effectiveness_review_date: newCapa.effectiveness_review_date || null,
          effectiveness_reviewer: newCapa.effectiveness_reviewer.trim() || null,
          effectiveness_comments: newCapa.effectiveness_comments.trim() || null,
          effectiveness_due_date: newCapa.effectiveness_due_date || null,
        },
      ])
      .select("*")
      .single();

    if (error || !data) {
      setSaving(false);
      alert(`Error creating CAPA: ${error?.message || "Unknown error"}`);
      return;
    }

    if (createCapaFiles.length > 0) {
      const uploadResult = await uploadEvidenceForRecord(
        "CAPA",
        data.id,
        createCapaFiles,
        createCapaEvidenceNotes
      );

      if (!uploadResult.ok) {
        setSaving(false);
        setMessage(`CAPA created, but evidence upload failed: ${uploadResult.message}`);
        await loadData();
        return;
      }
    }

    setNewCapa({
      title: "",
      description: "",
      status: "Open",
      owner: "",
      due_date: "",
      linked_to: "",
      project: "",
      correction_description: "",
      corrective_action_description: "",
      effectiveness_status: "Pending",
      effectiveness_review_date: "",
      effectiveness_reviewer: "",
      effectiveness_comments: "",
      effectiveness_due_date: "",
    });
    setCreateCapaFiles([]);
    setCreateCapaEvidenceNotes("");
    setNewLinkedNcrToAdd("");
    setSaving(false);
    setMessage(`${nextNumber} created successfully.`);
    await loadData();
  }

  // A caller can pass the record to save (Close NCR passes it with the status already set to Closed).
  async function saveEdit(override?: CombinedRow) {
    const record = override ?? editRow;
    if (!record) return;
    if (!requireEditPermission("Saving NCR/CAPA changes")) return;

    setSaving(true);

    if (record.type === "NCR") {
      const wasClosed = (selectedRow?.status || "").trim().toLowerCase() === "closed";
      const isClosed = (record.status || "").trim().toLowerCase() === "closed";
      const nextClosedAt = !wasClosed && isClosed ? new Date().toISOString() : wasClosed && !isClosed ? null : selectedRow?.closed_at || null;

      const { error } = await supabase
        .from("ncrs")
        .update({
          title: record.title || null,
          description: record.description || null,
          containment_action: record.containment_action || null,
          corrective_action: record.corrective_action || null,
          severity: record.severity || null,
          status: record.status || null,
          owner: record.owner || null,
          area: record.area || null,
          due_date: record.due_date || null,
          closed_at: nextClosedAt,
          project: record.project || null,
          source_type: record.source_type || "Internal",
          root_cause_category:
            resolveRootCauseCategory(record.root_cause_category, editRootCauseOther) || null,
          root_cause_description: record.root_cause_description || null,
          supplier_response: record.supplier_response || null,
          supplier_acknowledgement: record.supplier_acknowledgement || null,
          ...(ncrExtrasReady
            ? {
                supplier: record.supplier.trim() || null,
                disposition: record.disposition || null,
                quantity_affected: record.quantity_affected.trim() || null,
                containment_by: record.containment_by.trim() || null,
                containment_on: record.containment_on || null,
                repeat_of: record.repeat_of.trim() || null,
                effectiveness_check: record.effectiveness_check || null,
                effectiveness_checker: record.effectiveness_checker.trim() || null,
                internal_hours: toNumberOrNull(record.internal_hours),
                cost_amount: toNumberOrNull(record.cost_amount),
              }
            : {}),
          ...(ncrEffectivenessReady
            ? {
                effectiveness_result: normaliseNcrEffectiveness(record.effectiveness_status),
                effectiveness_comments: record.effectiveness_comments.trim() || null,
                effectiveness_checked_on: record.effectiveness_review_date || null,
              }
            : {}),
        })
        .eq("id", record.id);

      if (error) {
        setSaving(false);
        alert(`Error saving NCR: ${error.message}`);
        return;
      }

      if (ncrHistoryReady && selectedRow && selectedRow.id === record.id) {
        const before = selectedRow;
        const events: Array<{ event: string; detail?: string }> = [];
        if ((before.status || "") !== (record.status || "")) events.push({ event: "Status changed", detail: `${before.status || "none"} to ${record.status || "none"}` });
        if ((before.owner || "") !== (record.owner || "")) events.push({ event: "Owner changed", detail: `${before.owner || "none"} to ${record.owner || "none"}` });
        if ((before.severity || "") !== (record.severity || "")) events.push({ event: "Severity changed", detail: `${before.severity || "none"} to ${record.severity || "none"}` });
        if ((before.due_date || "").slice(0, 10) !== (record.due_date || "").slice(0, 10)) {
          events.push({ event: "Due date changed", detail: `${before.due_date ? formatDate(before.due_date) : "none"} to ${record.due_date ? formatDate(record.due_date) : "none"}` });
        }
        await logNcrEvents(record.id, events);
        await loadNcrHistory(record.id);
      }
    } else {
      if (
        record.status === "Closed" &&
        normaliseEffectivenessStatus(record.effectiveness_status) !== "Effective"
      ) {
        setSaving(false);
        setMessage("CAPA cannot be closed until effectiveness is reviewed and marked Effective.");
        return;
      }

      const cleanedLinkedTo = record.linked_to
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
        .join(", ");

      const { error } = await supabase
        .from("capas")
        .update({
          title: record.title || null,
          description: record.description || null,
          status: record.status || null,
          owner: record.owner || null,
          due_date: record.due_date || null,
          linked_to: cleanedLinkedTo || null,
          project: record.project || null,
          correction_description: record.correction_description || null,
          corrective_action_description: record.corrective_action_description || null,
          effectiveness_status: normaliseEffectivenessStatus(record.effectiveness_status),
          effectiveness_review_date: record.effectiveness_review_date || null,
          effectiveness_reviewer: record.effectiveness_reviewer || null,
          effectiveness_comments: record.effectiveness_comments || null,
          effectiveness_due_date: record.effectiveness_due_date || null,
        })
        .eq("id", record.id);

      if (error) {
        setSaving(false);
        alert(`Error saving CAPA: ${error.message}`);
        return;
      }
    }

    setSaving(false);
    setMessage(`${record.number} updated successfully.`);

    // Only notify the owner about what actually changed: a genuine (re)assignment,
    // or a status change on a record they already own. Editing unrelated fields
    // (e.g. root cause, description) with the owner and status unchanged should
    // not tell them they've "been assigned" — that isn't what happened.
    const prevOwner = (selectedRow?.owner ?? "").trim().toLowerCase();
    const newOwner = (record.owner ?? "").trim();
    const prevStatus = selectedRow?.status ?? "";
    const newStatus = record.status ?? "";
    const notifyKind: "assigned" | "status-changed" | null =
      newOwner && newOwner.toLowerCase() !== prevOwner
        ? "assigned"
        : newOwner && newStatus !== prevStatus
        ? "status-changed"
        : null;

    if (notifyKind) {
      const ownerRecord = people.find((p) => (p.name ?? "").toLowerCase() === newOwner.toLowerCase());
      if (ownerRecord?.email) {
        void fetch("/api/notify-assignment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: notifyKind,
            recipientEmail: ownerRecord.email,
            recipientName: ownerRecord.name,
            itemType: record.type === "NCR" ? "NCR" : "CAPA",
            itemRef: record.number,
            itemTitle: record.title,
            status: record.status,
            dueDate: record.due_date || undefined,
            itemUrl: `${window.location.origin}/ncr-capa?ncr=${encodeURIComponent(record.number)}`,
          }),
        });
      }
    }

    await loadData();
    await loadNcrOptions();
  }

  async function deleteSelected() {
    if (!selectedRow) return;
    if (!requireEditPermission("Deleting NCR/CAPA records")) return;

    const confirmed = window.confirm(
      `Delete ${selectedRow.number}? This does not automatically delete evidence files.`
    );
    if (!confirmed) return;

    setSaving(true);

    const table = selectedRow.type === "NCR" ? "ncrs" : "capas";
    const { error } = await supabase.from(table).delete().eq("id", selectedRow.id);

    setSaving(false);

    if (error) {
      alert(`Error deleting record: ${error.message}`);
      return;
    }

    setSelectedRow(null);
    setEditRow(null);
    setMessage("Record deleted successfully.");
    await loadData();
    await loadNcrOptions();
  }

  async function uploadEvidenceToSelected() {
    if (!requireEditPermission("Uploading evidence")) return;

    if (!selectedRow) {
      setMessage("Select a record first.");
      return;
    }

    if (!selectedEvidenceFiles.length) {
      setMessage("Select at least one evidence file to upload.");
      return;
    }

    setUploadingEvidence(true);

    const uploadResult = await uploadEvidenceForRecord(
      selectedRow.type,
      selectedRow.id,
      selectedEvidenceFiles,
      selectedEvidenceNotes
    );

    setUploadingEvidence(false);

    if (!uploadResult.ok) {
      setMessage(`Evidence upload failed: ${uploadResult.message}`);
      return;
    }

    setSelectedEvidenceFiles([]);
    setSelectedEvidenceNotes("");
    setMessage("Evidence uploaded successfully.");
    await loadData();
  }

  // Default expiry covers links baked into exported PDF/Word evidence lists,
  // which are routinely emailed to external recipients with no IMS access —
  // 6 months (180 days) so the link itself carries the access. openEvidence()
  // below passes its own short expiry since that link is consumed immediately.
  async function createEvidenceSignedUrl(filePath: string, expiresIn = 60 * 60 * 24 * 180) {
    const { data, error } = await supabase.storage
      .from("quality-evidence")
      .createSignedUrl(filePath, expiresIn);

    if (error || !data?.signedUrl) {
      throw new Error(error?.message || "Could not create a signed evidence URL.");
    }

    return data.signedUrl;
  }

  async function openEvidence(file: EvidenceFile) {
    try {
      const signedUrl = await createEvidenceSignedUrl(file.file_path, 300);
      openFileUrl(signedUrl);
    } catch (error) {
      setMessage(
        `Could not open file: ${error instanceof Error ? error.message : "Unknown error"}`
      );
      return;
    }
  }

  async function deleteEvidence(file: EvidenceFile) {
    if (!requireEditPermission("Deleting evidence")) return;

    const confirmed = window.confirm(`Delete evidence file "${file.file_name}"?`);
    if (!confirmed) return;

    const { error: storageError } = await supabase.storage
      .from("quality-evidence")
      .remove([file.file_path]);

    if (storageError) {
      setMessage(`File delete failed: ${storageError.message}`);
      return;
    }

    const { error: metadataError } = await supabase
      .from("evidence_files")
      .delete()
      .eq("id", file.id);

    if (metadataError) {
      setMessage(`Evidence record delete failed: ${metadataError.message}`);
      return;
    }

    setMessage("Evidence deleted successfully.");
    await loadData();
  }

  async function openSavedPdf(file: NcrCapaPdf) {
    const { data, error } = await supabase.storage
      .from("quality-evidence")
      .createSignedUrl(file.file_path, 60 * 60 * 24 * 180);

    if (error || !data?.signedUrl) {
      setMessage(`Could not open saved PDF: ${error?.message || "Unknown error"}`);
      return;
    }

    openFileUrl(data.signedUrl);
  }

  // A report is built from what is on screen. If the NCR is open for editing, the typed text is used, so a
  // section filled in but not yet saved does not come out blank.
  function ncrReportRow(saved: CombinedRow): CombinedRow {
    return editRow && editRow.id === saved.id && editRow.type === "NCR" ? editRow : saved;
  }

  function hasSupplierResponse(row: CombinedRow) {
    return Boolean((row.supplier_response || "").trim() || (row.supplier_acknowledgement || "").trim());
  }

  async function generateNcrPdf() {
    if (!requireEditPermission("Generating saved NCR PDFs")) return;

    if (!selectedRow || selectedRow.type !== "NCR") {
      setMessage("Select an NCR first.");
      return;
    }

    try {
      setGeneratingPdf(true);
      const reportRow = ncrReportRow(selectedRow);

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 14;
      const contentTop = 18;
      const contentBottom = pageHeight - 18;
      const title = externalFacingPdf
        ? "Supplier / Client NCR Response Form"
        : "Non-Conformance Report";

      try {
        const logoResponse = await fetch("/enshore-primary-logo-colour.png");
        if (logoResponse.ok) {
          const logoBlob = await logoResponse.blob();
          const logoFile = new File([logoBlob], "enshore-primary-logo-colour.png", {
            type: logoBlob.type || "image/png",
          });
          const logoDataUrl = await toDataUrl(logoFile);
          doc.addImage(logoDataUrl, "PNG", margin, 10, 48, 24);
        }
      } catch {
        // Keep PDF generation resilient if the logo cannot be loaded.
      }

      doc.setFont("helvetica", "bold");
      doc.setTextColor(0, 0, 0);
      doc.setFontSize(18);
      doc.text(title, pageWidth - margin, 17, { align: "right" });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(10.5);
      doc.setTextColor(83, 86, 90);
      doc.text(`Reference: ${selectedRow.number}`, pageWidth - margin, 24, { align: "right" });
      doc.text(`Generated: ${new Date().toLocaleString("en-GB")}`, pageWidth - margin, 30, {
        align: "right",
      });

      doc.setDrawColor(0, 86, 112);
      doc.setLineWidth(0.7);
      doc.line(margin, 37, pageWidth - margin, 37);

      autoTable(doc, {
        startY: 44,
        theme: "grid",
        margin: { left: margin, right: margin },
        head: [["Field", "Value", "Field", "Value"]],
        body: [
          ["NCR Number", reportRow.number, "Status", reportRow.status || ""],
          ["Title", reportRow.title || "", "Severity", getSeverityDisplay(reportRow.severity)],
          ["Source Type", reportRow.source_type || "", "Project", reportRow.project || ""],
          ["Owner", reportRow.owner || "", "Due Date", formatDate(reportRow.due_date)],
          ...ncrExtraDetailRows(reportRow, externalFacingPdf),
        ],
        styles: {
          font: "helvetica",
          fontSize: 9,
          cellPadding: 2.4,
          lineColor: [208, 208, 206],
          lineWidth: 0.2,
          textColor: [0, 0, 0],
          overflow: "linebreak",
        },
        headStyles: {
          fillColor: [0, 86, 112],
          textColor: [255, 255, 255],
          fontStyle: "bold",
        },
        columnStyles: {
          0: { cellWidth: 28, fontStyle: "bold" },
          1: { cellWidth: 60 },
          2: { cellWidth: 28, fontStyle: "bold" },
          3: { cellWidth: 60 },
        },
      });

      let y = ((doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 44) + 8;

      const drawHeading = (heading: string) => {
        if (y > contentBottom - 12) {
          doc.addPage();
          y = contentTop;
        }
        doc.setFont(exportTypography.pdfFont, "bold");
        doc.setFontSize(exportTypography.headingPt);
        doc.setTextColor(...exportRgb.ink);
        doc.text(heading, margin, y);
        y += 5;
      };

      const drawParagraphBox = (label: string, value: string, minHeight = 22) => {
        const paragraphs = narrativeParagraphs(getPdfText(value));
        doc.setFont(exportTypography.pdfFont, "normal");
        doc.setFontSize(exportTypography.bodyPt);
        const lines = paragraphs.flatMap((paragraph, index) => [
          ...(index > 0 ? [""] : []),
          ...doc.splitTextToSize(paragraph, pageWidth - margin * 2 - 4),
        ]);
        const lineHeight = 4.5;
        let lineIndex = 0;
        let fragmentIndex = 0;

        do {
          const continuationLabel = fragmentIndex === 0 ? label : `${label} (continued)`;
          if (y + 2 + minHeight > contentBottom) {
            doc.addPage();
            y = contentTop;
          }

          doc.setFont(exportTypography.pdfFont, "bold");
          doc.setFontSize(exportTypography.bodyPt + 0.5);
          doc.setTextColor(...exportRgb.ink);
          doc.text(continuationLabel, margin, y);

          const boxY = y + 2;
          const availableHeight = contentBottom - boxY;
          const maximumLineCount = Math.max(1, Math.floor((availableHeight - 6) / lineHeight));
          const fragmentLines = lines.slice(lineIndex, lineIndex + maximumLineCount);
          const hasMore = lineIndex + fragmentLines.length < lines.length;
          const bodyHeight = hasMore
            ? availableHeight
            : Math.max(minHeight, fragmentLines.length * lineHeight + 6);

          doc.setDrawColor(...exportRgb.border);
          doc.setFillColor(...exportRgb.white);
          doc.roundedRect(margin, boxY, pageWidth - margin * 2, bodyHeight, 1.8, 1.8, "FD");
          if (fragmentLines.length > 0) {
            doc.setFont(exportTypography.pdfFont, "normal");
            doc.setFontSize(exportTypography.bodyPt);
            doc.setTextColor(...exportRgb.ink);
            doc.text(fragmentLines, margin + 2, y + 7);
          }

          lineIndex += fragmentLines.length;
          y += bodyHeight + 8;
          fragmentIndex += 1;

          if (hasMore) {
            doc.addPage();
            y = contentTop;
          }
        } while (lineIndex < lines.length);

        if (lines.length === 0) {
          y = Math.max(y, contentTop);
        }
      };

      const drawKeyValueTable = (rows: Array<[string, string]>) => {
        if (y > pageHeight - 60) {
          doc.addPage();
          y = 18;
        }
        autoTable(doc, {
          startY: y,
          theme: "grid",
          margin: { left: margin, right: margin },
          body: rows,
          styles: {
            font: "helvetica",
            fontSize: 8.8,
            cellPadding: 2.2,
            lineColor: [208, 208, 206],
            lineWidth: 0.2,
            textColor: [0, 0, 0],
            overflow: "linebreak",
            valign: "top",
          },
          columnStyles: {
            0: { cellWidth: 46, fontStyle: "bold", fillColor: [236, 236, 231] },
            1: { cellWidth: 136 },
          },
        });
        y = ((doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y) + 8;
      };

      // Sections follow the lettering on the NCR form (A to F) so the report reads the same as the screen.
      drawHeading("A. NCR DETAILS");
      drawParagraphBox("Issue / Description", reportRow.description, 28);
      drawHeading("B. CONTAINMENT ACTION");
      drawParagraphBox("Containment Action", reportRow.containment_action, 20);
      drawHeading("C. ROOT CAUSE");
      drawParagraphBox("Root Cause Category", reportRow.root_cause_category, 12);
      drawParagraphBox("Root Cause Description", reportRow.root_cause_description, 22);
      drawHeading("D. CORRECTIVE ACTION");
      drawParagraphBox("Corrective Action", reportRow.corrective_action, 20);
      const effectivenessReviewText = ncrRowEffectivenessText(reportRow);
      if (effectivenessReviewText) drawParagraphBox("Effectiveness Review", effectivenessReviewText, 16);

        const evidenceUrlMap = new Map<string, string>();

        // The supplier / client section prints for the external form, and whenever a response has been recorded.
        if (externalFacingPdf || hasSupplierResponse(reportRow)) {
          drawHeading("E. SUPPLIER / CLIENT RESPONSE");
          drawParagraphBox("Response / Proposed Action", reportRow.supplier_response, 28);
          drawParagraphBox("Acknowledgement / Responsible Contact", reportRow.supplier_acknowledgement, 18);
      }

        if (includeEvidenceListInPdf) {
          drawHeading("F. EVIDENCE LIST");

          if (selectedNcrPdfEvidence.length === 0) {
            drawParagraphBox("Attached Evidence", "No evidence files listed for this export.", 14);
          } else {
            await Promise.all(
              selectedNcrPdfEvidence.map(async (file) => {
                try {
                  const signedUrl = await createEvidenceSignedUrl(file.file_path);
                  evidenceUrlMap.set(file.id, signedUrl);
                } catch (error) {
                  console.warn(`Evidence link unavailable for ${file.file_name}`, error);
                }
              })
            );

              const evidenceRows = selectedNcrPdfEvidence.map((file) => ({
                record: selectedRow.number,
                file_name: file.file_name,
                uploaded: formatDateTime(file.uploaded_at),
                file_type: getEvidenceTypeLabel(file),
                reference: file.notes || "",
                link: "",
                url: evidenceUrlMap.get(file.id) || "",
              }));

            autoTable(doc, {
              startY: y,
              theme: "grid",
              margin: { left: margin, right: margin },
              columns: [
                { header: "Record", dataKey: "record" },
                { header: "File Name", dataKey: "file_name" },
                { header: "Type", dataKey: "file_type" },
                { header: "Uploaded", dataKey: "uploaded" },
                { header: "Reference", dataKey: "reference" },
                { header: "Link", dataKey: "link" },
              ],
              body: evidenceRows,
              styles: {
                font: "helvetica",
                fontSize: 8.6,
                cellPadding: 2.1,
                lineColor: [208, 208, 206],
              lineWidth: 0.2,
              textColor: [0, 0, 0],
              overflow: "linebreak",
            },
              headStyles: {
                fillColor: [...exportRgb.brand],
                textColor: [255, 255, 255],
                fontStyle: "bold",
              },
              columnStyles: {
                record: { cellWidth: 24 },
                file_name: { cellWidth: 52 },
                file_type: { cellWidth: 24 },
                uploaded: { cellWidth: 28 },
                reference: { cellWidth: 38 },
                link: { cellWidth: 24 },
              },
              didDrawCell: (data) => {
                if (data.section !== "body" || data.column.dataKey !== "link") return;

                const row = data.row.raw as (typeof evidenceRows)[number];
                if (!row.url) return;

                const linkText = "Open evidence";
                doc.setFont("helvetica", "normal");
                doc.setFontSize(8.6);
                doc.setTextColor(0, 86, 112);
                doc.textWithLink(
                  linkText,
                  data.cell.x + 1.8,
                  data.cell.y + data.cell.height / 2 + 1.4,
                  { url: row.url }
                );
                doc.setTextColor(0, 0, 0);
              },
            });

            y = ((doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y) + 8;

            const imageEvidence = selectedNcrPdfEvidence.filter((file) => isImageEvidence(file));

            if (imageEvidence.length > 0) {
              drawHeading("EVIDENCE IMAGES");

              for (const file of imageEvidence) {
                const signedUrl = evidenceUrlMap.get(file.id);
                if (!signedUrl) continue;

                try {
                  const preview = await fetchImagePreviewData(signedUrl);
                  const maxImageWidth = pageWidth - margin * 2;
                  const maxImageHeight = pageHeight - margin - 34;
                  const widthRatio = maxImageWidth / preview.width;
                  const heightRatio = maxImageHeight / preview.height;
                  const scale = Math.min(widthRatio, heightRatio, 1);
                  const drawWidth = preview.width * scale;
                  const drawHeight = preview.height * scale;
                  const captionLines = doc.splitTextToSize(
                    file.notes ? `${file.file_name} - ${file.notes}` : file.file_name,
                    maxImageWidth
                  );
                  const captionHeight = Math.max(6, captionLines.length * 4.2);
                  const metaLine = `${selectedRow.number} | ${formatDateTime(file.uploaded_at)}`;
                  const blockHeight = captionHeight + 5 + drawHeight + 10;

                  if (y + blockHeight > pageHeight - margin) {
                    doc.addPage();
                    y = 18;
                  }

                  doc.setFont("helvetica", "bold");
                  doc.setFontSize(9.4);
                  doc.setTextColor(0, 0, 0);
                  doc.text(captionLines, margin, y);
                  y += captionHeight;

                  doc.setFont("helvetica", "normal");
                  doc.setFontSize(8.2);
                  doc.setTextColor(83, 86, 90);
                  doc.text(metaLine, margin, y);
                  y += 4;

                  doc.setDrawColor(208, 208, 206);
                  doc.roundedRect(margin, y, drawWidth, drawHeight, 1.2, 1.2);
                  doc.addImage(preview.dataUrl, "PNG", margin, y, drawWidth, drawHeight, undefined, "FAST");
                  y += drawHeight + 8;
                } catch (error) {
                  console.warn(`Image preview skipped for ${file.file_name}`, error);
                }
              }
            }
          }
        }

      const pageCount = doc.getNumberOfPages();
      for (let page = 1; page <= pageCount; page += 1) {
        doc.setPage(page);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.8);
        doc.setTextColor(83, 86, 90);
        doc.text(`Enshore | ${selectedRow.number}`, margin, pageHeight - 8);
        doc.text(`Page ${page} of ${pageCount}`, pageWidth - margin, pageHeight - 8, {
          align: "right",
        });
      }

      const fileName = `${selectedRow.number}-${externalFacingPdf ? "external" : "internal"}-ncr-report.pdf`
        .replace(/[^a-zA-Z0-9._-]/g, "-");
      const pdfBlob = doc.output("blob");
      const safeFileName = sanitizeFileName(fileName);
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const filePath = `NCR-PDF/${selectedRow.id}/${timestamp}-${safeFileName}`;

      const { error: uploadError } = await supabase.storage
        .from("quality-evidence")
        .upload(filePath, pdfBlob, {
          cacheControl: "3600",
          upsert: false,
          contentType: "application/pdf",
        });

      if (uploadError) {
        setMessage(`PDF upload failed: ${uploadError.message}`);
        return;
      }

      const { data: authData } = await supabase.auth.getUser();
      const generatedBy = authData.user?.email || authData.user?.id || null;

      const { error: metadataError } = await supabase.from("ncr_capa_pdfs").insert([
        {
          ncr_id: selectedRow.id,
          file_name: fileName,
          file_path: filePath,
          generated_by: generatedBy,
          include_linked_capa: false,
          include_evidence_list: includeEvidenceListInPdf,
          external_facing: externalFacingPdf,
        },
      ]);

      if (metadataError) {
        setMessage(`PDF metadata save failed: ${metadataError.message}`);
        return;
      }

      setMessage("NCR PDF generated and saved successfully.");
      await loadData();
    } catch (error) {
      console.error(error);
      setMessage("NCR PDF generation failed.");
    } finally {
      setGeneratingPdf(false);
    }
  }

  async function generateNcrWord() {
    if (!selectedRow || selectedRow.type !== "NCR") {
      setMessage("Select an NCR first.");
      return;
    }

    try {
      setGeneratingWord(true);
      const reportRow = ncrReportRow(selectedRow);

      const title = externalFacingPdf
        ? "Supplier / Client NCR Response Form"
        : "Non-Conformance Report";
      const generatedAt = new Date().toLocaleString("en-GB");
      const children: Array<Paragraph | Table> = [];
      let logoData: ArrayBuffer | null = null;

      try {
        const logoResponse = await fetch("/enshore-primary-logo-colour.png");
        if (logoResponse.ok) {
          logoData = await logoResponse.arrayBuffer();
        }
      } catch {
        // Keep Word generation resilient if the logo cannot be loaded.
      }

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          layout: TableLayoutType.FIXED,
          columnWidths: [3600, 5760],
          borders: wordPlainBorders(),
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 3600, type: WidthType.DXA },
                  margins: { top: 0, bottom: 0, left: 0, right: 0 },
                  children: [
                    new Paragraph({
                      children: logoData
                        ? [
                            new ImageRun({
                              type: "png",
                              data: logoData,
                              transformation: { width: 170, height: 85 },
                            }),
                          ]
                        : [new TextRun({ text: "ENSHORE", font: "Calibri", bold: true, size: 30 })],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: 5760, type: WidthType.DXA },
                  margins: { top: 90, bottom: 0, left: 0, right: 0 },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      spacing: { after: 55 },
                      children: [new TextRun({ text: title, font: "Calibri", bold: true, size: 30, color: "000000" })],
                    }),
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      spacing: { after: 35 },
                      children: [new TextRun({ text: `Reference: ${selectedRow.number}`, font: "Calibri", size: 20, color: "53565A" })],
                    }),
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: [new TextRun({ text: `Generated: ${generatedAt}`, font: "Calibri", size: 20, color: "53565A" })],
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
        new Paragraph({
          border: { bottom: { style: BorderStyle.SINGLE, color: "005670", size: 8 } },
          spacing: { before: 70, after: 240 },
          children: [new TextRun({ text: "", size: 1 })],
        }),
        wordKeyValueTable([
          ["NCR Number", reportRow.number, "Status", reportRow.status || ""],
          ["Title", reportRow.title || "", "Severity", getSeverityDisplay(reportRow.severity)],
          ["Source Type", reportRow.source_type || "", "Project", reportRow.project || ""],
          ["Owner", reportRow.owner || "", "Due Date", formatDate(reportRow.due_date)],
          ...ncrExtraDetailRows(reportRow, externalFacingPdf),
        ]),
        wordHeading("A. NCR DETAILS"),
        ...wordParagraphBox("Issue / Description", reportRow.description),
        wordHeading("B. CONTAINMENT ACTION"),
        ...wordParagraphBox("Containment Action", reportRow.containment_action),
        wordHeading("C. ROOT CAUSE"),
        ...wordParagraphBox("Root Cause Category", reportRow.root_cause_category),
        ...wordParagraphBox("Root Cause Description", reportRow.root_cause_description),
        wordHeading("D. CORRECTIVE ACTION"),
        ...wordParagraphBox("Corrective Action", reportRow.corrective_action),
        ...(ncrRowEffectivenessText(reportRow) ? wordParagraphBox("Effectiveness Review", ncrRowEffectivenessText(reportRow)) : [])
      );

      const evidenceUrlMap = new Map<string, string>();

      if (externalFacingPdf || hasSupplierResponse(reportRow)) {
        children.push(
          wordHeading("E. SUPPLIER / CLIENT RESPONSE"),
          ...wordParagraphBox("Response / Proposed Action", reportRow.supplier_response),
          ...wordParagraphBox("Acknowledgement / Responsible Contact", reportRow.supplier_acknowledgement)
        );
      }

      if (includeEvidenceListInPdf) {
        children.push(wordHeading("F. EVIDENCE LIST"));

        if (selectedNcrPdfEvidence.length === 0) {
          children.push(...wordParagraphBox("Attached Evidence", "No evidence files listed for this export."));
        } else {
          await Promise.all(
            selectedNcrPdfEvidence.map(async (file) => {
              try {
                const signedUrl = await createEvidenceSignedUrl(file.file_path);
                evidenceUrlMap.set(file.id, signedUrl);
              } catch (error) {
                console.warn(`Evidence link unavailable for ${file.file_name}`, error);
              }
            })
          );

          children.push(
            wordTable(
              [
                new TableRow({
                  children: [
                    wordCell("Record", { fill: exportColours.brand, color: exportColours.white, bold: true, width: 1200 }),
                    wordCell("File Name", { fill: exportColours.brand, color: exportColours.white, bold: true, width: 2600 }),
                    wordCell("Type", { fill: exportColours.brand, color: exportColours.white, bold: true, width: 1200 }),
                    wordCell("Uploaded", { fill: exportColours.brand, color: exportColours.white, bold: true, width: 1600 }),
                    wordCell("Reference", { fill: exportColours.brand, color: exportColours.white, bold: true, width: 1800 }),
                    wordCell("Link", { fill: exportColours.brand, color: exportColours.white, bold: true, width: 960 }),
                  ],
                }),
                ...selectedNcrPdfEvidence.map((file) => {
                  const url = evidenceUrlMap.get(file.id);
                  return new TableRow({
                  children: [
                    wordCell(selectedRow.number, { width: 1200 }),
                    wordCell(file.file_name, { width: 2600 }),
                    wordCell(getEvidenceTypeLabel(file), { width: 1200 }),
                    wordCell(formatDateTime(file.uploaded_at), { width: 1600 }),
                    wordCell(file.notes || "", { width: 1800 }),
                    wordCell(
                      [
                        new Paragraph({
                          children: url
                            ? [
                                new ExternalHyperlink({
                                  link: url,
                                  children: [
                                    new TextRun({
                                      text: "Open evidence",
                                      style: "Hyperlink",
                                    }),
                                  ],
                                }),
                              ]
                            : [new TextRun({ text: "Unavailable", size: 18 })],
                        }),
                      ],
                      { width: 960 }
                    ),
                  ],
                  });
                }),
              ],
              [1200, 2600, 1200, 1600, 1800, 960]
            )
          );

          const imageEvidence = selectedNcrPdfEvidence.filter((file) => isImageEvidence(file));

          if (imageEvidence.length > 0) {
            children.push(wordHeading("EVIDENCE IMAGES"));

            for (const file of imageEvidence) {
              const signedUrl = evidenceUrlMap.get(file.id);
              if (!signedUrl) continue;

              try {
                const preview = await fetchImagePreviewData(signedUrl);
                const imageResponse = await fetch(signedUrl);
                if (!imageResponse.ok) continue;

                const imageData = await imageResponse.arrayBuffer();
                const maxWidth = 520;
                const maxHeight = 640;
                const scale = Math.min(maxWidth / preview.width, maxHeight / preview.height, 1);
                const extension = (file.content_type || file.file_name).toLowerCase().includes("jpg") ||
                  (file.content_type || file.file_name).toLowerCase().includes("jpeg")
                    ? "jpg"
                    : "png";

                children.push(
                  wordParagraph(file.notes ? `${file.file_name} - ${file.notes}` : file.file_name, {
                    bold: true,
                    size: 19,
                    color: "000000",
                    spacingAfter: 40,
                  }),
                  wordParagraph(`${selectedRow.number} | ${formatDateTime(file.uploaded_at)}`, {
                    size: 16,
                    color: "53565A",
                    spacingAfter: 80,
                  }),
                  new Paragraph({
                    spacing: { after: 180 },
                    children: [
                      new ImageRun({
                        type: extension,
                        data: imageData,
                        transformation: {
                          width: Math.round(preview.width * scale),
                          height: Math.round(preview.height * scale),
                        },
                      }),
                    ],
                  })
                );
              } catch (error) {
                console.warn(`Word image preview skipped for ${file.file_name}`, error);
              }
            }
          }
        }
      }

      const wordDoc = new WordDocument({
        styles: {
          default: {
            document: {
              run: {
                font: "Calibri",
                size: 19,
                color: "000000",
              },
            },
          },
        },
        sections: [
          {
            properties: {
              page: {
                margin: {
                  top: 360,
                  right: 720,
                  bottom: 900,
                  left: 720,
                  footer: 360,
                },
              },
            },
            footers: {
              default: wordReportFooter(selectedRow.number),
            },
            children,
          },
        ],
      });

      const blob = await Packer.toBlob(wordDoc);
      const fileName = `${selectedRow.number}-${externalFacingPdf ? "external" : "internal"}-ncr-report.docx`
        .replace(/[^a-zA-Z0-9._-]/g, "-");
      saveBlobAsFile(blob, fileName);

      setMessage(`${selectedRow.number} Word report generated.`);
    } catch (error) {
      console.error(error);
      setMessage("NCR Word generation failed.");
    } finally {
      setGeneratingWord(false);
    }
  }

  async function generateFilteredNcrReport() {
    const filteredNcrRows = filteredRows.filter((row) => row.type === "NCR");

    if (filteredNcrRows.length === 0) {
      setMessage("No filtered NCRs available for report generation.");
      return;
    }

    try {
      setGeneratingFilteredNcrReport(true);

      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 12;
      const generatedAt = new Date().toLocaleString("en-GB");
      const filterSummaryRows = [
        ["Status", statusFilter],
        ["Severity", severityFilter],
        ["Source Type", sourceFilter],
        ["Project", projectFilter],
        ["Year", yearFilter],
        ["Search", search.trim() || "None"],
        ["Quick Filter", ncrQuickFilter || "None"],
      ];

      try {
        const logoResponse = await fetch("/enshore-primary-logo-colour.png");
        if (logoResponse.ok) {
          const logoBlob = await logoResponse.blob();
          const logoDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ""));
            reader.onerror = () => reject(new Error("Could not convert logo to data URL."));
            reader.readAsDataURL(logoBlob);
          });
          doc.addImage(logoDataUrl, "PNG", margin, 8, 44, 22);
        }
      } catch {
        // Keep report generation resilient if the logo cannot be loaded.
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(17);
      doc.setTextColor(0, 0, 0);
      doc.text("Filtered NCR Report", pageWidth / 2, 17, { align: "center" });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(83, 86, 90);
      doc.text("Management meeting register of NCRs matching the current register filters.", pageWidth / 2, 23, {
        align: "center",
      });
      doc.text(`Generated: ${generatedAt}`, pageWidth - margin, 17, { align: "right" });
      doc.text(`Filtered NCRs: ${filteredNcrRows.length}`, pageWidth - margin, 23, { align: "right" });

      doc.setDrawColor(0, 86, 112);
      doc.setLineWidth(0.7);
      doc.line(margin, 31, pageWidth - margin, 31);

      autoTable(doc, {
        startY: 35,
        theme: "grid",
        margin: { left: margin, right: margin },
        tableWidth: "auto",
        body: filterSummaryRows,
        styles: {
          font: "helvetica",
          fontSize: 8.2,
          cellPadding: 1.6,
          lineColor: [208, 208, 206],
          lineWidth: 0.2,
          textColor: [0, 0, 0],
        },
        columnStyles: {
          0: { cellWidth: 28, fontStyle: "bold", fillColor: [236, 236, 231] },
          1: { cellWidth: 72 },
        },
      });

      const reportRows = filteredNcrRows.map((row) => {
        const overdueDays = getOverdueDays(row.due_date);
        const sourceLabel = [row.project, row.area].filter(Boolean).join(" / ") || "-";
        return {
          ncr_number: row.number || "-",
          source: sourceLabel,
          audit_type: row.source_type || "-",
          category: row.root_cause_category || getSeverityDisplay(row.severity),
          status: row.status || "-",
          owner: row.owner || "-",
          due_date: formatDate(row.due_date),
          overdue_days: overdueDays ? String(overdueDays) : "-",
          description: row.description || "-",
          root_cause: row.root_cause_description || "-",
          containment_action: row.containment_action || "-",
          corrective_action: row.corrective_action || "-",
          is_overdue: Boolean(overdueDays),
          severity: row.severity || "",
        };
      });

      autoTable(doc, {
        startY: ((doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 35) + 5,
        theme: "grid",
        margin: { left: margin, right: margin, bottom: 14 },
        tableWidth: "auto",
        columns: [
          { header: "NCR Number", dataKey: "ncr_number" },
          { header: "Source", dataKey: "source" },
          { header: "Audit Type", dataKey: "audit_type" },
          { header: "Category", dataKey: "category" },
          { header: "Status", dataKey: "status" },
          { header: "Owner", dataKey: "owner" },
          { header: "Due Date", dataKey: "due_date" },
          { header: "Overdue Days", dataKey: "overdue_days" },
          { header: "Description", dataKey: "description" },
          { header: "Containment", dataKey: "containment_action" },
          { header: "Root Cause", dataKey: "root_cause" },
          { header: "Corrective Action", dataKey: "corrective_action" },
        ],
        body: reportRows,
        styles: {
          font: "helvetica",
          fontSize: 7.4,
          cellPadding: 1.8,
          lineColor: [208, 208, 206],
          lineWidth: 0.2,
          textColor: [0, 0, 0],
          overflow: "linebreak",
          valign: "top",
        },
        headStyles: {
          fillColor: [0, 0, 0],
          textColor: [255, 255, 255],
          fontStyle: "bold",
        },
        columnStyles: {
          ncr_number: { cellWidth: 22 },
          source: { cellWidth: 18 },
          audit_type: { cellWidth: 16 },
          category: { cellWidth: 18 },
          status: { cellWidth: 14 },
          owner: { cellWidth: 16 },
          due_date: { cellWidth: 14 },
          overdue_days: { cellWidth: 12, halign: "center" },
          description: { cellWidth: 31 },
          containment_action: { cellWidth: 31 },
          root_cause: { cellWidth: 31 },
          corrective_action: { cellWidth: 31 },
        },
        didParseCell: (data) => {
          if (data.section !== "body") return;
          const row = data.row.raw as (typeof reportRows)[number];

          if (data.column.dataKey === "category") {
            const tone = getSeverityTone(row.severity);
            data.cell.styles.fillColor = hexToRgbTriplet(tone.bg);
            data.cell.styles.textColor = hexToRgbTriplet(tone.color);
          }

          if ((data.column.dataKey === "due_date" || data.column.dataKey === "overdue_days") && row.is_overdue) {
            data.cell.styles.fillColor = [254, 226, 226];
            data.cell.styles.textColor = [153, 27, 27];
            data.cell.styles.fontStyle = "bold";
          }
        },
        didDrawPage: () => {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8.5);
          doc.setTextColor(83, 86, 90);
          doc.text("Enshore Quality Management System", margin, pageHeight - 6);
          doc.text(
            `Page ${doc.getCurrentPageInfo().pageNumber} of ${doc.getNumberOfPages()}`,
            pageWidth - margin,
            pageHeight - 6,
            { align: "right" }
          );
        },
      });

      const fileName = `filtered-ncr-report-${new Date().toISOString().slice(0, 10)}.pdf`;
      doc.save(fileName);
      setMessage("Filtered NCR report generated successfully.");
    } catch (error) {
      console.error(error);
      setMessage("Filtered NCR report generation failed.");
    } finally {
      setGeneratingFilteredNcrReport(false);
    }
  }

  const importHasErrors = importRows.some((row) => row.errors.length > 0);
  const importValidRows = importRows.filter((row) => row.errors.length === 0);

  function getOtherRootCauseCategoryText(value: string) {
    const trimmed = value.trim();
    if (!trimmed || trimmed === "Other") return "";
    if (trimmed.startsWith("Other - ")) return trimmed.replace("Other - ", "").trim();
    if (!rootCauseOptions.includes(trimmed)) return trimmed;
    return "";
  }

  function getRootCauseCategorySelectValue(value: string) {
    const trimmed = value.trim();
    if (!trimmed) return "";
    if (trimmed === "Other" || trimmed.startsWith("Other - ") || !rootCauseOptions.includes(trimmed)) {
      return "Other";
    }
    return trimmed;
  }

  function resolveRootCauseCategory(category: string, otherCategory: string) {
    if (getRootCauseCategorySelectValue(category) !== "Other") return category;
    const trimmedOther = otherCategory.trim();
    return trimmedOther ? `Other - ${trimmedOther}` : "Other";
  }

  function getImportCell(row: Record<string, unknown>, columnName: string) {
    const target = normalizeImportHeader(columnName);
    const entry = Object.entries(row).find(([key]) => normalizeImportHeader(key) === target);
    const value = entry?.[1];
    return value === null || value === undefined ? "" : String(value).trim();
  }

  async function handleNcrImportFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    if (!requireCreatePermission("Importing NCRs")) {
      event.target.value = "";
      return;
    }

    const file = event.target.files?.[0];
    if (!file) return;

    setImportFileName(file.name);
    setImportRows([]);
    setMessage(`Reading ${file.name}...`);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
      const firstSheetName = workbook.SheetNames[0];

      if (!firstSheetName) {
        setMessage("Import failed: workbook does not contain any sheets.");
        return;
      }

      const sheet = workbook.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: "",
        raw: true,
      });

      if (rows.length === 0) {
        setMessage("Import failed: first sheet has no data rows.");
        return;
      }

      const allocatedNumbers = ncrs.map((ncr) => ncr.ncr_number);
      const parsedRows: NcrImportRow[] = rows.map((row, index) => {
        const nextNumber = buildNextNumber("NCR", allocatedNumbers);
        allocatedNumbers.push(nextNumber);

        const title = getImportCell(row, "Title");
        const description = getImportCell(row, "Description");
        const containmentAction = getImportCell(row, "Containment Action");
        const correctiveAction = getImportCell(row, "Corrective Action");
        const project = getImportCell(row, "Project");
        const owner = getImportCell(row, "Owner");
        const severity = normalizeImportOption(getImportCell(row, "Severity"), severityOptions, "");
        const status = normalizeImportOption(getImportCell(row, "Status"), statusOptions, "");
        const sourceType = normalizeImportOption(getImportCell(row, "Source Type"), sourceOptions, "Internal");
        const area = getImportCell(row, "Area");
        const dueDate = normalizeImportDate(row[Object.keys(row).find((key) => normalizeImportHeader(key) === "due date") || ""]);
        const rootCauseCategory = normalizeImportOption(
          getImportCell(row, "Root Cause Category"),
          rootCauseOptions,
          ""
        );
        const rootCauseDescription = getImportCell(row, "Root Cause Description");
        const evidenceFiles = getImportCell(row, "Evidence Files");
        const evidenceNotes = getImportCell(row, "Evidence Notes");
        const errors: string[] = [];

        if (!title) errors.push("Title is required.");
        if (!description) errors.push("Description is required.");
        if (!project) errors.push("Project is required.");
        if (!owner) errors.push("Owner is required.");
        if (!severity) errors.push("Severity is required.");
        if (!status) errors.push("Status is required.");
        if (!dueDate) errors.push("Due Date is required or invalid.");
        if (severity && !severityOptions.includes(severity)) {
          errors.push(`Severity must be one of: ${severityOptions.join(", ")}.`);
        }
        if (status && !statusOptions.includes(status)) {
          errors.push(`Status must be one of: ${statusOptions.join(", ")}.`);
        }
        if (sourceType && !sourceOptions.includes(sourceType)) {
          errors.push(`Source Type must be one of: ${sourceOptions.join(", ")}.`);
        }
        if (rootCauseCategory && !rootCauseOptions.includes(rootCauseCategory)) {
          errors.push(`Root Cause Category must be one of: ${rootCauseOptions.join(", ")}.`);
        }

        return {
          rowNumber: index + 2,
          ncr_number: nextNumber,
          title,
          description,
          containment_action: containmentAction,
          corrective_action: correctiveAction,
          project,
          owner,
          severity,
          status,
          source_type: sourceType || "Internal",
          area,
          due_date: dueDate,
          root_cause_category: rootCauseCategory,
          root_cause_description: rootCauseDescription,
          evidence_files: evidenceFiles,
          evidence_notes: evidenceNotes,
          errors,
        };
      });

      setImportRows(parsedRows);
      setMessage(
        `Preview ready: ${parsedRows.length} NCR row${parsedRows.length === 1 ? "" : "s"} loaded from ${file.name}.`
      );
    } catch (error) {
      setMessage(`Import preview failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      event.target.value = "";
    }
  }

  async function importPreviewedNcrs() {
    if (!requireCreatePermission("Importing NCRs")) return;

    if (!importRows.length) {
      setMessage("Select an Excel file before importing.");
      return;
    }

    if (importHasErrors) {
      setMessage("Fix import preview errors before importing NCRs.");
      return;
    }

    setImportingNcrs(true);

    const insertRows = importRows.map((row) => ({
      ncr_number: row.ncr_number,
      title: row.title,
      description: row.description,
      containment_action: row.containment_action || null,
      corrective_action: row.corrective_action || null,
      severity: row.severity,
      status: row.status,
      owner: row.owner,
      area: row.area || null,
      due_date: row.due_date,
      closed_at: row.status === "Closed" ? new Date().toISOString() : null,
      project: row.project,
      source_type: row.source_type || "Internal",
      root_cause_category: row.root_cause_category || null,
      root_cause_description:
        appendImportedEvidenceReference(row.root_cause_description, row.evidence_files, row.evidence_notes) ||
        null,
    }));

    const { error } = await supabase.from("ncrs").insert(insertRows);

    setImportingNcrs(false);

    if (error) {
      setMessage(`NCR import failed: ${error.message}`);
      return;
    }

    setMessage(`Imported ${insertRows.length} NCR${insertRows.length === 1 ? "" : "s"} from ${importFileName}.`);
    setImportRows([]);
    setImportFileName("");
    await loadData();
    await loadNcrOptions();
  }

  // ---- NCR record workbench -------------------------------------------------------------------------------------
  // The NCR detail panel is a four-step workbench. The fields, handlers and saving are the same as before; this only
  // groups them into steps and shows what is still missing. Closing stays a manual decision (warn, never block).
  const ncrWorkbenchRef = useRef<HTMLDivElement | null>(null);
  const ncrStepKeys = ["describe", "contain", "cause", "verify"];

  // The live summary and the missing chips jump to a step by pressing that step's tab.
  function jumpToNcrStep(stepKey: string) {
    const index = ncrStepKeys.indexOf(stepKey);
    const tabs = ncrWorkbenchRef.current?.querySelectorAll<HTMLButtonElement>(".ims-steps .ims-step");
    if (index >= 0) tabs?.[index]?.click();
  }

  // Closing an NCR sets the status to Closed and runs the same save as the Save Changes button.
  function closeNcrRecord(record: CombinedRow, missingLabels: string[]) {
    if (record.type !== "NCR" || (record.status || "").trim().toLowerCase() === "closed") return;
    if (!requireEditPermission("Closing an NCR")) return;
    if (missingLabels.length > 0) {
      const count = missingLabels.length;
      const proceed = window.confirm(
        `${count} item${count === 1 ? " is" : "s are"} still missing: ${missingLabels.join(", ")}. Close anyway?`
      );
      if (!proceed) return;
    }
    const closing: CombinedRow = { ...record, status: "Closed" };
    setEditRow(closing);
    void saveEdit(closing);
  }

  function renderEvidenceBody() {
    return (
      <>
                <div style={detailFormGridStyle}>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Select Files</label>
                    <input
                      type="file"
                      multiple
                      style={inputStyle}
                      onChange={handleSelectedEvidenceFileChange}
                      disabled={!canEditNcr}
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Evidence Notes (optional)</label>
                    <textarea
                      style={textareaStyle}
                      value={selectedEvidenceNotes}
                      onChange={(e) => setSelectedEvidenceNotes(e.target.value)}
                      placeholder="Add a note for the uploaded evidence"
                    />
                  </div>
                </div>

                <SelectedFilesList files={selectedEvidenceFiles} />

                <div style={buttonRowStyle}>
                  <button
                    type="button"
                    style={{ ...primaryButton, background: "#53565A" }}
                    onClick={() => void uploadEvidenceToSelected()}
                    disabled={uploadingEvidence || !canEditNcr}
                  >
                    {uploadingEvidence ? "Uploading..." : "Upload Evidence"}
                  </button>
                </div>

                <div style={evidenceListStyle}>
                  {selectedRowEvidence.length === 0 ? (
                    <div style={emptyBoardStyle}>No evidence attached yet.</div>
                  ) : (
                    selectedRowEvidence.map((file) => (
                      <div key={file.id} style={evidenceItemStyle}>
                        <div style={{ minWidth: 0 }}>
                          <div style={evidenceFileNameStyle}>{file.file_name}</div>
                          <div style={evidenceMetaTextStyle}>
                            {formatFileSize(file.file_size)} | {file.content_type || "Unknown type"} | Uploaded{" "}
                            {formatDateTime(file.uploaded_at)}
                          </div>
                          {file.notes ? <div style={evidenceNoteStyle}>Note: {file.notes}</div> : null}
                        </div>

                        <div style={actionButtonsWrapStyle}>
                          <button type="button" style={secondaryButtonSmall} onClick={() => void openEvidence(file)}>
                            Open
                          </button>
                          <button
                            type="button"
                            style={{
                              ...secondaryButtonSmall,
                              border: "1px solid #ECECE7",
                              color: "#F93822",
                              background: "#ECECE7",
                            }}
                            onClick={() => void deleteEvidence(file)}
                            disabled={!canEditNcr}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
      </>
    );
  }

  function renderNcrWorkbench(editRow: CombinedRow) {
    const live = ncrs.find((item) => item.id === editRow.id);
    const filled = (value: string | null | undefined) => Boolean((value || "").trim());
    const clip = (value: string, limit = 240) => {
      const text = (value || "").trim();
      return text.length > limit ? `${text.slice(0, limit).trim()}...` : text;
    };
    const isClosed = (editRow.status || "").trim().toLowerCase() === "closed";
    const closedAt = live?.closed_at || "";
    const externalSource = editRow.source_type === "Supplier" || editRow.source_type === "External";

    // What each step needs, taken from the values on screen (typed but unsaved text counts).
    const rootCategoryRecorded =
      filled(editRow.root_cause_category) &&
      (getRootCauseCategorySelectValue(editRow.root_cause_category) !== "Other" || filled(editRootCauseOther));

    type NcrCheck = { label: string; ok: boolean };
    const describeChecks: NcrCheck[] = [
      { label: "Title", ok: filled(editRow.title) },
      { label: "Description", ok: filled(editRow.description) },
      { label: "Owner", ok: filled(editRow.owner) },
      { label: "Project", ok: filled(editRow.project) },
      { label: "Due date", ok: filled(editRow.due_date) },
    ];
    const containChecks: NcrCheck[] = [{ label: "Containment action", ok: filled(editRow.containment_action) }];
    const causeChecks: NcrCheck[] = [
      { label: "Root cause category", ok: rootCategoryRecorded },
      { label: "Root cause description", ok: filled(editRow.root_cause_description) },
      { label: "Corrective action written", ok: filled(editRow.corrective_action) },
      ...(externalSource
        ? [{ label: "Supplier / client response", ok: filled(editRow.supplier_response) || filled(editRow.supplier_acknowledgement) }]
        : []),
    ];
    // Step 4 is closing readiness: the status is Closed and the save has stamped the closure date. These are the
    // result of closing, not "before closing" items, so they do not appear in the missing list.
    const closureRecorded = isClosed && filled(closedAt);
    const verifyChecks: NcrCheck[] = [
      { label: "Status is Closed", ok: isClosed },
      { label: "Closure date", ok: closureRecorded },
    ];

    const steps: WorkbenchStepDef[] = [
      { key: "describe", label: "Describe", sub: "Section A and evidence", pct: percentDone(describeChecks.map((c) => c.ok)) },
      { key: "contain", label: "Contain", sub: "Section B", pct: percentDone(containChecks.map((c) => c.ok)) },
      { key: "cause", label: "Cause & actions", sub: "Sections C, D, E, linked actions", pct: percentDone(causeChecks.map((c) => c.ok)) },
      { key: "verify", label: "Verify & close", sub: "Status, closure, reports", pct: percentDone(verifyChecks.map((c) => c.ok)) },
    ];
    const initialStep = steps.find((step) => (step.pct ?? 100) < 100)?.key || "describe";

    const missing: Array<{ label: string; step: string }> = [
      ...describeChecks.filter((c) => !c.ok).map((c) => ({ label: c.label, step: "describe" })),
      ...containChecks.filter((c) => !c.ok).map((c) => ({ label: c.label, step: "contain" })),
      ...causeChecks.filter((c) => !c.ok).map((c) => ({ label: c.label, step: "cause" })),
    ];
    const missingLabels = missing.map((item) => item.label);

    const reportSections: DocPreviewSection[] = [
      {
        heading: "Report header",
        rows: [
          { label: "NCR Number", value: editRow.number },
          { label: "Status", value: editRow.status },
          { label: "Title", value: editRow.title, step: "describe" },
          { label: "Severity", value: getSeverityDisplay(editRow.severity) },
          { label: "Source Type", value: editRow.source_type, step: "describe" },
          { label: "Project", value: editRow.project, step: "describe" },
          { label: "Owner", value: editRow.owner, step: "describe" },
          { label: "Due Date", value: editRow.due_date ? formatDate(editRow.due_date) : "", step: "describe" },
        ],
      },
      { heading: "A. NCR details", rows: [{ label: "Issue / Description", value: clip(editRow.description), step: "describe" }] },
      { heading: "B. Containment action", rows: [{ label: "Containment Action", value: clip(editRow.containment_action), step: "contain" }] },
      {
        heading: "C. Root cause",
        rows: [
          { label: "Root Cause Category", value: editRow.root_cause_category, step: "cause" },
          { label: "Root Cause Description", value: clip(editRow.root_cause_description), step: "cause" },
        ],
      },
      {
        heading: "D. Corrective action",
        rows: [
          { label: "Corrective Action", value: clip(editRow.corrective_action), step: "cause" },
          ...(ncrRowEffectivenessText(editRow) ? [{ label: "Effectiveness Review", value: clip(ncrRowEffectivenessText(editRow)), step: "verify" }] : []),
        ],
      },
      ...(externalFacingPdf || hasSupplierResponse(editRow)
        ? [
            {
              heading: "E. Supplier / client response",
              rows: [
                { label: "Response / Proposed Action", value: clip(editRow.supplier_response), step: "cause" },
                { label: "Acknowledgement / Contact", value: clip(editRow.supplier_acknowledgement), step: "cause" },
              ],
            },
          ]
        : []),
      ...(includeEvidenceListInPdf
        ? [
            {
              heading: "F. Evidence list",
              rows: [
                {
                  label: "Attached Evidence",
                  value:
                    selectedNcrPdfEvidence.length === 0
                      ? "No evidence files listed for this export."
                      : `${selectedNcrPdfEvidence.length} file${selectedNcrPdfEvidence.length === 1 ? "" : "s"} listed`,
                },
              ],
            },
          ]
        : []),
    ];

    return (
      <SectionCard title="NCR Record" subtitle="Work through the four steps. Every section of the NCR is still here under All sections.">
        <div ref={ncrWorkbenchRef}>
          <RecordWorkbench
            key={editRow.id}
            header={
              <RecordHeader
                id={editRow.number}
                title={editRow.title}
                status={{ label: editRow.status, tone: toneForStatus(editRow.status) }}
                actions={
                  <>
                    {isClosed || !ncrHistoryReady ? null : (
                      <ImsButton
                        variant="secondary"
                        onClick={() => void chaseOwner(editRow)}
                        disabled={chasing || !canEditNcr}
                        title={canEditNcr ? "Email the named owner a reminder (at most once every 7 days)" : "Chasing needs Edit permission for this IMS area"}
                      >
                        {chasing ? "Sending..." : "Chase owner"}
                      </ImsButton>
                    )}
                    {isClosed ? null : (
                      <ImsButton
                        onClick={() => closeNcrRecord(editRow, missingLabels)}
                        disabled={saving || !canEditNcr}
                        title={canEditNcr ? "Set the status to Closed and save" : "Closing needs Edit permission for this IMS area"}
                      >
                        Close NCR
                      </ImsButton>
                    )}
                    <ImsButton
                      variant="secondary"
                      onClick={() => {
                        setSelectedRow(null);
                        setEditRow(null);
                      }}
                    >
                      Hide Panel
                    </ImsButton>
                  </>
                }
                note={
                  <>
                    Close the NCR here or in step 4. Closing is always a manual decision.{" "}
                    {missing.length === 0
                      ? "Nothing is missing."
                      : `${missing.length} item${missing.length === 1 ? " is" : "s are"} still missing.`}
                    {canEditNcr ? "" : " You have read-only access to this record."}
                  </>
                }
              />
            }
            steps={steps}
            initialStep={initialStep}
            missing={missing}
            gate="closing this NCR"
            reportLabel="Word report"
            side={<DocPreview title="NCR report" sections={reportSections} onJump={jumpToNcrStep} />}
          >
            <WorkbenchStep stepKey="describe">
              <div style={detailSectionStyle}>
                <div style={ncrStepGridStyle}>
                  <div style={formSectionTitleStyle}>A. Core NCR Information</div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Title</label>
                    <input
                      style={inputStyle}
                      value={editRow.title}
                      onChange={(e) => setEditRow({ ...editRow, title: e.target.value })}
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Description</label>
                    <textarea
                      style={textareaStyle}
                      value={editRow.description}
                      onChange={(e) => setEditRow({ ...editRow, description: e.target.value })}
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Status</label>
                    <select
                      style={inputStyle}
                      value={editRow.status}
                      onChange={(e) => setEditRow({ ...editRow, status: e.target.value })}
                    >
                      {statusOptions.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Owner</label>
                    <select
                      style={inputStyle}
                      value={editRow.owner}
                      onChange={(e) => setEditRow({ ...editRow, owner: e.target.value })}
                    >
                      <option value="">Select owner</option>
                      {editOwnerOptions.map((owner) => (
                        <option key={owner} value={owner}>
                          {owner}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Project</label>
                    <input
                      style={inputStyle}
                      value={editRow.project}
                      onChange={(e) => setEditRow({ ...editRow, project: e.target.value })}
                    />
                  </div>

                  {ncrExtrasReady ? (
                    <>
                      <div>
                        <label style={labelStyle}>Supplier (if applicable)</label>
                        <input
                          style={inputStyle}
                          list="ncr-suppliers"
                          value={editRow.supplier}
                          onChange={(e) => setEditRow({ ...editRow, supplier: e.target.value })}
                          placeholder="Start typing a supplier"
                        />
                        <datalist id="ncr-suppliers">
                          {supplierOptions.map((name) => (
                            <option key={name} value={name} />
                          ))}
                        </datalist>
                      </div>
                      <div>
                        <label style={labelStyle}>Raised</label>
                        <div style={ncrReadOnlyValueStyle}>
                          {editRow.created_at ? formatDate(editRow.created_at) : "-"}
                          {editRow.raised_by ? ` by ${editRow.raised_by}` : ""}
                        </div>
                      </div>
                    </>
                  ) : null}

                  <div>
                    <label style={labelStyle}>Due Date</label>
                    <input
                      type="date"
                      style={inputStyle}
                      value={editRow.due_date ? editRow.due_date.slice(0, 10) : ""}
                      onChange={(e) => setEditRow({ ...editRow, due_date: e.target.value })}
                    />
                  </div>
                      <div>
                        <label style={labelStyle}>Severity</label>
                        <select
                          style={inputStyle}
                          value={editRow.severity}
                          onChange={(e) => setEditRow({ ...editRow, severity: e.target.value })}
                        >
                          {severityOptions.map((option) => (
                            <option key={option}>{option}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label style={labelStyle}>Source Type</label>
                        <select
                          style={inputStyle}
                          value={editRow.source_type}
                          onChange={(e) => setEditRow({ ...editRow, source_type: e.target.value })}
                        >
                          {sourceOptions.map((option) => (
                            <option key={option}>{option}</option>
                          ))}
                        </select>
                      </div>

                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Area</label>
                        <input
                          style={inputStyle}
                          value={editRow.area}
                          onChange={(e) => setEditRow({ ...editRow, area: e.target.value })}
                        />
                      </div>
                </div>
              </div>
              <div style={detailSectionStyle}>
                <div style={formSectionTitleStyle}>Evidence and attachments</div>
                {renderEvidenceBody()}
              </div>
            </WorkbenchStep>

            <WorkbenchStep stepKey="contain">
              <div style={detailSectionStyle}>
                <div style={ncrStepGridStyle}>
                  <div style={formSectionTitleStyle}>B. Containment Action</div>
                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Containment Action</label>
                        <textarea
                          style={textareaStyle}
                          value={editRow.containment_action}
                          onChange={(e) =>
                            setEditRow({ ...editRow, containment_action: e.target.value })
                          }
                        />
                      </div>

                      {ncrExtrasReady ? (
                        <>
                          <div>
                            <label style={labelStyle}>Disposition</label>
                            <select
                              style={inputStyle}
                              value={editRow.disposition}
                              onChange={(e) => setEditRow({ ...editRow, disposition: e.target.value })}
                            >
                              <option value="">Not set</option>
                              {DISPOSITION_OPTIONS.map((option) => (
                                <option key={option} value={option}>
                                  {option}
                                </option>
                              ))}
                            </select>
                            <div style={ncrHintStyle}>What happens to the affected item or work.</div>
                          </div>
                          <div>
                            <label style={labelStyle}>Quantity affected</label>
                            <input
                              style={inputStyle}
                              value={editRow.quantity_affected}
                              onChange={(e) => setEditRow({ ...editRow, quantity_affected: e.target.value })}
                              placeholder="For example 4 plates"
                            />
                          </div>
                          <div>
                            <label style={labelStyle}>Containment done by</label>
                            <input
                              style={inputStyle}
                              value={editRow.containment_by}
                              onChange={(e) => setEditRow({ ...editRow, containment_by: e.target.value })}
                              placeholder="Name"
                            />
                          </div>
                          <div>
                            <label style={labelStyle}>Containment done on</label>
                            <input
                              type="date"
                              style={inputStyle}
                              value={editRow.containment_on ? editRow.containment_on.slice(0, 10) : ""}
                              onChange={(e) => setEditRow({ ...editRow, containment_on: e.target.value })}
                            />
                          </div>
                        </>
                      ) : null}
                </div>
              </div>
            </WorkbenchStep>

            <WorkbenchStep stepKey="cause">
              <div style={detailSectionStyle}>
                <div style={ncrStepGridStyle}>
                  <div style={formSectionTitleStyle}>C. Root Cause</div>
                      <div>
                        <label style={labelStyle}>Root Cause Category</label>
                        <select
                          style={inputStyle}
                          value={getRootCauseCategorySelectValue(editRow.root_cause_category)}
                          onChange={(e) => {
                            const value = e.target.value;
                            setEditRow({ ...editRow, root_cause_category: value });
                            if (value !== "Other") setEditRootCauseOther("");
                          }}
                        >
                          <option value="">Select category</option>
                          {rootCauseOptions.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      </div>

                      {getRootCauseCategorySelectValue(editRow.root_cause_category) === "Other" ? (
                        <div>
                          <label style={labelStyle}>Other Root Cause Category</label>
                          <input
                            style={inputStyle}
                            value={editRootCauseOther}
                            onChange={(e) => setEditRootCauseOther(e.target.value)}
                            placeholder="Type the root cause category"
                          />
                        </div>
                      ) : null}

                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Root Cause Description</label>
                        <textarea
                          style={textareaStyle}
                          value={editRow.root_cause_description}
                          onChange={(e) =>
                            setEditRow({ ...editRow, root_cause_description: e.target.value })
                          }
                        />
                      </div>

                      {ncrExtrasReady ? (
                        <div style={{ gridColumn: "1 / -1" }}>
                          <label style={labelStyle}>Repeat of an earlier NCR?</label>
                          <input
                            style={inputStyle}
                            list="ncr-numbers"
                            value={editRow.repeat_of}
                            onChange={(e) => setEditRow({ ...editRow, repeat_of: e.target.value })}
                            placeholder="Type an NCR number, or leave empty"
                          />
                          <datalist id="ncr-numbers">
                            {ncrs
                              .filter((n) => n.id !== editRow.id && n.ncr_number)
                              .map((n) => (
                                <option key={n.id} value={n.ncr_number || ""}>
                                  {n.title || ""}
                                </option>
                              ))}
                          </datalist>
                          <div style={ncrHintStyle}>Linking repeats shows which problems keep coming back.</div>
                        </div>
                      ) : null}

                  <div style={formSectionTitleStyle}>D. Corrective Action</div>
                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Corrective Action</label>
                        <textarea
                          style={textareaStyle}
                          value={editRow.corrective_action}
                          onChange={(e) =>
                            setEditRow({ ...editRow, corrective_action: e.target.value })
                          }
                        />
                      </div>

                  <div style={formSectionTitleStyle}>E. Supplier / Client Response</div>
                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Response / Proposed Action</label>
                        <textarea
                          style={textareaStyle}
                          value={editRow.supplier_response}
                          onChange={(e) =>
                            setEditRow({ ...editRow, supplier_response: e.target.value })
                          }
                          placeholder="The supplier / client's proposed or completed action, from their returned response"
                        />
                      </div>

                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Acknowledgement / Responsible Contact</label>
                        <textarea
                          style={textareaStyle}
                          value={editRow.supplier_acknowledgement}
                          onChange={(e) =>
                            setEditRow({ ...editRow, supplier_acknowledgement: e.target.value })
                          }
                          placeholder="Who at the supplier / client acknowledged this, and their role"
                        />
                      </div>
                </div>
              </div>
                  <div style={linkedActionsPanelStyle}>
                    <div style={pdfExportHeaderStyle}>
                      <div>
                        <div style={pdfExportTitleStyle}>Linked Actions</div>
                        <div style={pdfExportSubtitleStyle}>
                          Central Action Management items linked to this NCR.
                        </div>
                      </div>
                    </div>

                    {selectedLinkedActions.length === 0 ? (
                      <div style={emptyBoardStyle}>No central actions are linked to this NCR yet.</div>
                    ) : (
                      <div style={linkedActionListStyle}>
                        {selectedLinkedActions.map((action) => (
                          <div key={action.id} style={linkedActionItemStyle}>
                            <div style={{ minWidth: 0 }}>
                              <div style={linkedActionTitleStyle}>
                                {action.action_number || "Action"} - {action.title || "Untitled action"}
                              </div>
                              <div style={linkedActionMetaStyle}>
                                Status: <strong>{action.status || "-"}</strong> | Owner:{" "}
                                <strong>{action.owner || "-"}</strong> | Due:{" "}
                                <strong>{formatDate(action.due_date)}</strong>
                              </div>
                            </div>
                            <Link
                              href={
                                action.id
                                  ? `/actions?actionId=${encodeURIComponent(action.id)}`
                                  : `/actions?action=${encodeURIComponent(action.action_number || "")}`
                              }
                              style={{ ...secondaryButtonSmall, textDecoration: "none", whiteSpace: "nowrap" }}
                            >
                              Open Linked Action
                            </Link>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
            </WorkbenchStep>

            <WorkbenchStep stepKey="verify">
              <div style={detailSectionStyle}>
                <div style={ncrStepGridStyle}>
                  <div style={formSectionTitleStyle}>Close this NCR</div>

                  <div>
                    <label style={labelStyle}>Status</label>
                    <select
                      style={inputStyle}
                      value={editRow.status}
                      onChange={(e) => setEditRow({ ...editRow, status: e.target.value })}
                      disabled={!canEditNcr}
                    >
                      {statusOptions.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Closure date</label>
                    <div style={ncrReadOnlyValueStyle}>
                      {closedAt ? formatDate(closedAt) : "Not closed yet"}
                    </div>
                  </div>

                  {ncrExtrasReady ? (
                    <>
                      <div>
                        <label style={labelStyle}>Effectiveness check</label>
                        <select
                          style={inputStyle}
                          value={editRow.effectiveness_check}
                          onChange={(e) => setEditRow({ ...editRow, effectiveness_check: e.target.value })}
                        >
                          <option value="">Not planned yet</option>
                          {EFFECTIVENESS_CHECK_OPTIONS.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                        <div style={ncrHintStyle}>Has it happened again? Decide when someone will look.</div>
                      </div>
                      <div>
                        <label style={labelStyle}>Checker</label>
                        <select
                          style={inputStyle}
                          value={editRow.effectiveness_checker}
                          onChange={(e) => setEditRow({ ...editRow, effectiveness_checker: e.target.value })}
                        >
                          <option value="">Select person</option>
                          {editOwnerOptions.map((owner) => (
                            <option key={owner} value={owner}>
                              {owner}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label style={labelStyle}>Internal hours spent (optional)</label>
                        <input
                          style={inputStyle}
                          inputMode="decimal"
                          value={editRow.internal_hours}
                          onChange={(e) => setEditRow({ ...editRow, internal_hours: e.target.value })}
                          placeholder="For example 6"
                        />
                      </div>
                      <div>
                        <label style={labelStyle}>Cost to the business (optional)</label>
                        <input
                          style={inputStyle}
                          inputMode="decimal"
                          value={editRow.cost_amount}
                          onChange={(e) => setEditRow({ ...editRow, cost_amount: e.target.value })}
                          placeholder="Rework, scrap or supplier recharge"
                        />
                      </div>
                    </>
                  ) : null}

                  {ncrEffectivenessReady ? (
                    <>
                      <div>
                        <label style={labelStyle}>Effectiveness result</label>
                        <select
                          style={inputStyle}
                          value={normaliseNcrEffectiveness(editRow.effectiveness_status)}
                          onChange={(e) => setEditRow({ ...editRow, effectiveness_status: e.target.value })}
                        >
                          {NCR_EFFECTIVENESS_RESULTS.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                        <div style={ncrHintStyle}>Did the corrective action work? Fill this in when the check has been done, usually after closing.</div>
                      </div>
                      <div>
                        <label style={labelStyle}>Date checked</label>
                        <input
                          type="date"
                          style={inputStyle}
                          value={editRow.effectiveness_review_date || ""}
                          onChange={(e) => setEditRow({ ...editRow, effectiveness_review_date: e.target.value })}
                        />
                      </div>
                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Effectiveness comments</label>
                        <textarea
                          style={{ ...inputStyle, minHeight: 84, resize: "vertical" }}
                          value={editRow.effectiveness_comments}
                          onChange={(e) => setEditRow({ ...editRow, effectiveness_comments: e.target.value })}
                          placeholder="What was checked, the evidence, and the outcome. For example: No repeat in the 90 days since closing; checked the last two audits."
                        />
                      </div>
                    </>
                  ) : null}

                  <div style={{ gridColumn: "1 / -1", ...ncrHintStyle }}>
                    {isClosed
                      ? "This NCR is closed. Set the status back to Open or In Progress and save to reopen it."
                      : missing.length === 0
                      ? "Nothing is missing. Press Close NCR to set the status to Closed and save. The closure date is stamped when you save."
                      : `Still missing: ${missingLabels.join(", ")}. You can still close the NCR, and you will be asked to confirm first.`}
                  </div>

                  <div style={{ gridColumn: "1 / -1", ...buttonRowStyle }}>
                    {isClosed ? null : (
                      <button
                        type="button"
                        style={primaryButton}
                        onClick={() => closeNcrRecord(editRow, missingLabels)}
                        disabled={saving || !canEditNcr}
                        title={canEditNcr ? "Set the status to Closed and save" : "Closing needs Edit permission for this IMS area"}
                      >
                        Close NCR
                      </button>
                    )}
                    <button
                      type="button"
                      style={isClosed ? primaryButton : secondaryButton}
                      onClick={() => void saveEdit()}
                      disabled={saving || !canEditNcr}
                    >
                      {saving ? "Saving..." : "Save Changes"}
                    </button>
                  </div>
                </div>
              </div>

                  <div style={pdfExportPanelStyle}>
                    <div style={pdfExportHeaderStyle}>
                      <div>
                        <div style={pdfExportTitleStyle}>Report Export</div>
                        <div style={pdfExportSubtitleStyle}>
                          Generate matching PDF and Word NCR forms for internal use or external supplier / client response.
                        </div>
                      </div>
                    </div>

                    <div style={pdfOptionsGridStyle}>
                      <label style={checkboxCardStyle}>
                        <input
                          type="checkbox"
                          checked={includeEvidenceListInPdf}
                          onChange={(e) => setIncludeEvidenceListInPdf(e.target.checked)}
                        />
                        <span>
                          Include evidence list
                          <small style={checkboxHintStyle}>
                            List uploaded NCR evidence without embedding files
                          </small>
                        </span>
                      </label>

                      <label style={checkboxCardStyle}>
                        <input
                          type="checkbox"
                          checked={externalFacingPdf}
                          onChange={(e) => setExternalFacingPdf(e.target.checked)}
                        />
                        <span>
                          Supplier / Client facing issue
                          <small style={checkboxHintStyle}>
                            Adjust wording for external response and acknowledgement sections
                          </small>
                        </span>
                      </label>
                    </div>

                    <div style={pdfSavedMetaStyle}>
                      {latestSavedPdf ? (
                        <>
                          <span>
                            Latest saved PDF: <strong>{formatDateTime(latestSavedPdf.generated_at)}</strong>
                          </span>
                          <span>
                            History: <strong>{selectedSavedPdfHistory.length}</strong> saved version{selectedSavedPdfHistory.length === 1 ? "" : "s"}
                          </span>
                        </>
                      ) : (
                        <span>No saved PDF yet for this NCR.</span>
                      )}
                    </div>

                    <div style={buttonRowStyle}>
                      <button
                        type="button"
                        style={{ ...secondaryButton, border: "1px solid #D0D0CE", color: "#005670" }}
                        onClick={() => void generateNcrPdf()}
                        disabled={generatingPdf || !canEditNcr}
                      >
                        {generatingPdf
                          ? "Generating PDF..."
                          : latestSavedPdf
                          ? "Regenerate PDF"
                          : "Generate / Save PDF"}
                      </button>

                      <button
                        type="button"
                        style={secondaryButton}
                        onClick={() => void generateNcrWord()}
                        disabled={generatingWord}
                      >
                        {generatingWord ? "Generating Word..." : "Generate Word Report"}
                      </button>

                      {latestSavedPdf ? (
                        <button
                          type="button"
                          style={secondaryButton}
                          onClick={() => void openSavedPdf(latestSavedPdf)}
                        >
                          Open Saved PDF
                        </button>
                      ) : null}

                      <label
                        style={{
                          ...secondaryButton,
                          opacity: importingNcrWordId === editRow.id || !canEditNcr ? 0.6 : 1,
                          cursor: importingNcrWordId === editRow.id || !canEditNcr ? "not-allowed" : "pointer",
                        }}
                      >
                        {importingNcrWordId === editRow.id ? "Reading completed Word..." : "Upload Completed Word"}
                        <input
                          type="file"
                          accept=".docx"
                          style={hiddenFileInputStyle}
                          disabled={Boolean(importingNcrWordId) || !canEditNcr}
                          onChange={(event) => void handleCompletedNcrUpload(editRow, event)}
                        />
                      </label>
                    </div>

                    {renderNcrImportPreview(editRow)}
                  </div>
            </WorkbenchStep>
          </RecordWorkbench>
          {ncrHistoryReady ? (
            <div style={detailSectionStyle}>
              <div style={formSectionTitleStyle}>History</div>
              {ncrHistory.length === 0 ? (
                <div style={emptyBoardStyle}>Nothing has been logged on this NCR yet. Changes to owner, status, severity and due date, and every reminder, appear here.</div>
              ) : (
                <div style={{ display: "grid", gap: 8 }}>
                  {ncrHistory.map((item) => (
                    <div key={item.id} style={{ borderLeft: "3px solid #005670", paddingLeft: 10 }}>
                      <div style={{ fontWeight: 700, color: "#000000" }}>
                        {item.event}
                        {item.detail ? <span style={{ fontWeight: 400, color: "#53565A" }}>: {item.detail}</span> : null}
                      </div>
                      <div style={{ fontSize: 12, color: "#53565A" }}>
                        {item.actor || "Unknown"} | {formatDateTime(item.created_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          <div style={buttonRowStyle}>
            <button
              type="button"
              style={primaryButton}
              onClick={() => void saveEdit()}
              disabled={saving || !canEditNcr}
            >
              {saving ? "Saving..." : "Save Changes"}
            </button>
            <Link
              href={buildNcrLinkedActionHref(editRow)}
              style={{ ...secondaryButton, border: "1px solid #D0D0CE", color: "#005670", textDecoration: "none" }}
            >
              Generate Linked Action
            </Link>
            <button
              type="button"
              style={{
                ...secondaryButton,
                border: "1px solid #ECECE7",
                color: "#F93822",
                background: "#ECECE7",
              }}
              onClick={() => void deleteSelected()}
              disabled={saving || !canEditNcr}
            >
              Delete
            </button>
          </div>
        </div>
      </SectionCard>
    );
  }

  // The workbook holds exactly the rows the register is showing, with the filters that produced them printed on the sheet.
  async function exportNcrRegisterExcel() {
    if (filteredRows.length === 0) {
      setMessage("There are no records to export for the current filters.");
      return;
    }
    try {
      const isNcrTab = activeLogTab === "NCR";
      const closedIncluded =
        showClosedNcrs ||
        statusFilter === "Closed" ||
        ncrQuickFilter === "Closed" ||
        ncrQuickFilter === "All" ||
        Boolean(linkedClosedMonth) ||
        Boolean(directNcrNumber) ||
        Boolean(directNcrId) ||
        search.trim().length > 0;
      const filters = [
        `Register: ${isNcrTab ? "NCR" : "CAPA"}`,
        `Year: ${yearFilter}`,
        ...(statusFilter !== "All" ? [`Status: ${statusFilter}`] : []),
        ...(isNcrTab && severityFilter !== "All" ? [`Severity: ${severityFilter}`] : []),
        ...(isNcrTab && sourceFilter !== "All" ? [`Source type: ${sourceFilter}`] : []),
        ...(projectFilter !== "All" ? [`Project: ${projectFilter}`] : []),
        ...(ncrQuickFilter ? [`Quick filter: ${ncrQuickFilter}`] : []),
        ...(isNcrTab && listView ? [`View: ${NCR_LIST_VIEWS.find((view) => view.key === listView)?.label || listView}`] : []),
        ...(showAttentionOnly ? ["Needs attention only"] : []),
        ...(linkedOverdueOnly ? ["Overdue only"] : []),
        ...(linkedDueWindow > 0 ? [`Due within ${linkedDueWindow} days`] : []),
        ...(linkedCreatedMonth ? [`Created: ${linkedCreatedMonth}`] : []),
        ...(linkedClosedMonth ? [`Closed: ${linkedClosedMonth}`] : []),
        ...(search.trim() ? [`Search: "${search.trim()}"`] : []),
        closedIncluded ? "Closed records included" : "Closed records hidden",
      ];
      const dateOrBlank = (value: string) => (value ? formatDate(value) : "");

      if (isNcrTab) {
        await downloadRegisterExcel<CombinedRow>({
          fileName: `ncr-register${projectFilter !== "All" ? `-${projectFilter.replace(/[^A-Za-z0-9._-]+/g, "-")}` : ""}-${excelDateStamp()}.xlsx`,
          sheetName: "NCR Register",
          title: "NCR Register - Enshore IMS",
          filters,
          rows: filteredRows,
          columns: [
            { header: "NCR No.", width: 14, value: (row) => row.number },
            { header: "Title", width: 40, value: (row) => row.title },
            { header: "Status", width: 13, value: (row) => row.status },
            { header: "Severity", width: 11, value: (row) => getSeverityDisplay(row.severity) },
            { header: "Source Type", width: 14, value: (row) => row.source_type },
            { header: "Project", width: 22, value: (row) => row.project },
            { header: "Area", width: 20, value: (row) => row.area },
            { header: "Owner", width: 20, value: (row) => row.owner },
            { header: "Due Date", width: 13, value: (row) => dateOrBlank(row.due_date) },
            { header: "Overdue Days", width: 12, value: (row) => (rowDueState(row) === "overdue" ? getOverdueDays(row.due_date) ?? "" : "") },
            { header: "Created", width: 13, value: (row) => dateOrBlank(row.created_at) },
            { header: "Closed On", width: 13, value: (row) => dateOrBlank(row.closed_at) },
            { header: "Description", width: 60, value: (row) => row.description },
            { header: "Containment Action", width: 50, value: (row) => row.containment_action },
            { header: "Root Cause Category", width: 24, value: (row) => row.root_cause_category },
            { header: "Root Cause Description", width: 50, value: (row) => row.root_cause_description },
            { header: "Corrective Action", width: 50, value: (row) => row.corrective_action },
            { header: "Supplier / Client Response", width: 50, value: (row) => row.supplier_response },
            { header: "Acknowledgement / Contact", width: 36, value: (row) => row.supplier_acknowledgement },
            { header: "Supplier", width: 22, value: (row) => row.supplier },
            { header: "Raised By", width: 20, value: (row) => row.raised_by },
            { header: "Disposition", width: 18, value: (row) => row.disposition },
            { header: "Quantity Affected", width: 18, value: (row) => row.quantity_affected },
            { header: "Contained By", width: 20, value: (row) => row.containment_by },
            { header: "Contained On", width: 13, value: (row) => dateOrBlank(row.containment_on) },
            { header: "Repeat Of", width: 14, value: (row) => row.repeat_of },
            { header: "Effectiveness Check", width: 20, value: (row) => row.effectiveness_check },
            { header: "Checked By", width: 20, value: (row) => row.effectiveness_checker },
            { header: "Effectiveness Result", width: 18, value: (row) => row.effectiveness_status },
            { header: "Effectiveness Checked On", width: 18, value: (row) => dateOrBlank(row.effectiveness_review_date) },
            { header: "Effectiveness Comments", width: 50, value: (row) => row.effectiveness_comments },
            { header: "Internal Hours", width: 12, value: (row) => (row.internal_hours === "" ? "" : Number(row.internal_hours)) },
            { header: "Cost", width: 12, value: (row) => (row.cost_amount === "" ? "" : Number(row.cost_amount)) },
            { header: "Age (days)", width: 11, value: (row) => ncrAgeDays(row) ?? "" },
            { header: "Last Chased", width: 13, value: (row) => dateOrBlank(lastChaseByNcr[row.id] || "") },
            { header: "Evidence Files", width: 10, value: (row) => evidenceCountMap.get(`${row.type}-${row.id}`) || 0 },
          ],
        });
      } else {
        await downloadRegisterExcel<CombinedRow>({
          fileName: `capa-register-${excelDateStamp()}.xlsx`,
          sheetName: "CAPA Register",
          title: "CAPA Register - Enshore IMS",
          filters,
          rows: filteredRows,
          columns: [
            { header: "CAPA No.", width: 14, value: (row) => row.number },
            { header: "Title", width: 40, value: (row) => row.title },
            { header: "Status", width: 13, value: (row) => row.status },
            { header: "Owner", width: 20, value: (row) => row.owner },
            { header: "Due Date", width: 13, value: (row) => dateOrBlank(row.due_date) },
            { header: "Linked NCRs", width: 24, value: (row) => row.linked_to },
            { header: "Project", width: 22, value: (row) => row.project },
            { header: "Created", width: 13, value: (row) => dateOrBlank(row.created_at) },
            { header: "Description", width: 60, value: (row) => row.description },
            { header: "Correction", width: 50, value: (row) => row.correction_description },
            { header: "Corrective Action", width: 50, value: (row) => row.corrective_action_description },
            { header: "Effectiveness Status", width: 18, value: (row) => row.effectiveness_status },
            { header: "Effectiveness Due", width: 16, value: (row) => dateOrBlank(row.effectiveness_due_date) },
            { header: "Effectiveness Reviewed", width: 18, value: (row) => dateOrBlank(row.effectiveness_review_date) },
            { header: "Effectiveness Reviewer", width: 22, value: (row) => row.effectiveness_reviewer },
            { header: "Effectiveness Comments", width: 50, value: (row) => row.effectiveness_comments },
            { header: "Evidence Files", width: 10, value: (row) => evidenceCountMap.get(`${row.type}-${row.id}`) || 0 },
          ],
        });
      }
      setMessage(`Excel export created: ${filteredRows.length} record${filteredRows.length === 1 ? "" : "s"}.`);
    } catch (error) {
      console.error(error);
      setMessage("The Excel export could not be created.");
    }
  }

  return (
    <main>
      <QualityPageHero
        label="NCR"
        title="NCR"
        description="Track nonconformances, containment, corrective actions, root cause, evidence, and saved PDF exports from one working register."
        contextCards={[
          { label: "Last Refreshed", value: refreshStamp || "-" },
          { label: "Latest Record", value: latestRecordLabel },
        ]}
      />

      <div className="ims-top-meta-row" style={topMetaRowStyle}>
        <ImsBackNav />

        <div style={statusBannerStyle}>
          <strong>Status:</strong> {message || "Ready"}
        </div>
      </div>
      <nav className="ims-tabs" style={workspaceNavStyle} aria-label="NCR workspace views" role="tablist">
        {ncrWorkspaceViews.map((view) => (
          <button
            key={view.id}
            type="button"
            role="tab"
            aria-selected={activeWorkspaceView === view.id}
            data-active={activeWorkspaceView === view.id ? "true" : "false"}
            style={activeWorkspaceView === view.id ? activeWorkspaceNavButtonStyle : workspaceNavButtonStyle}
            onClick={() => setActiveWorkspaceView(view.id)}
          >
            {view.label}
          </button>
        ))}
      </nav>

      {activeWorkspaceView === "dashboard" ? (
        <>
          <section className="quality-kpi-grid" style={statsGridStyle}>
            <QualityKpiCard title="Open Items" value={kpis.openItems} accent="#FFAD00" onClick={() => applyKpiFilter("Open")} active={ncrQuickFilter === "Open"} />
            <QualityKpiCard title="In Progress" value={kpis.inProgress} accent="#53565A" onClick={() => applyKpiFilter("In Progress")} active={ncrQuickFilter === "In Progress"} />
            <QualityKpiCard title="Closed NCRs" value={kpis.closed} accent="#005670" onClick={() => applyKpiFilter("Closed")} active={ncrQuickFilter === "Closed"} />
            <QualityKpiCard title="Overdue" value={kpis.overdue} accent="#F93822" onClick={() => applyKpiFilter("Overdue")} active={ncrQuickFilter === "Overdue"} />
            <QualityKpiCard title="Due in 7 Days" value={kpis.dueSoon} accent="#005670" onClick={() => applyKpiFilter("DueSoon")} active={ncrQuickFilter === "DueSoon"} />
            <QualityKpiCard title="Total NCRs" value={kpis.totalNcrs} accent="#63B1BC" onClick={() => applyKpiFilter("All")} active={ncrQuickFilter === "All"} />
          </section>

          <section style={dashboardPanelGridStyle}>
            <SectionCard title="NCR Story" subtitle={`Operational split for ${yearFilter}. Click a KPI above to open the matching register view.`}>
              <div style={storyGridStyle}>
                <StoryBars title="Status Split" items={ncrStatusStory} />
                <StoryBars title="Severity Mix" items={ncrSeverityStory} />
                <StoryBars title="Source Type" items={ncrSourceStory} />
                <StoryBars title="Due Date Pressure" items={ncrDueStory} />
              </div>
            </SectionCard>

            <SectionCard title="NCR Pressure" subtitle={`Counts shown for ${yearFilter}.`}>
              <div style={dashboardMetricGridStyle}>
                <div style={dashboardMetricCardStyle}>
                  <span>Open + In Progress</span>
                  <strong>{kpis.openItems + kpis.inProgress}</strong>
                </div>
                <div style={dashboardMetricCardStyle}>
                  <span>Closed</span>
                  <strong>{kpis.closed}</strong>
                </div>
                <div style={dashboardMetricCardStyle}>
                  <span>Overdue / Due Soon</span>
                  <strong>{kpis.overdue + kpis.dueSoon}</strong>
                </div>
                <div style={dashboardMetricCardStyle}>
                  <span>Closure Rate</span>
                  <strong>{ncrClosureRate}%</strong>
                </div>
              </div>
            </SectionCard>
          </section>
        </>
      ) : null}

      {activeWorkspaceView === "import" ? (
      <section style={{ marginBottom: "20px" }}>
        <SectionCard
          title="Bulk NCR Excel Import"
          subtitle="Upload an .xlsx file, preview row-level validation, then import NCRs only."
        >
          <div style={importPanelStyle}>
            <div>
              <label style={labelStyle}>Excel File</label>
              <input
                type="file"
                accept=".xlsx"
                style={inputStyle}
                onChange={(event) => void handleNcrImportFileChange(event)}
                disabled={!canCreateNcr}
              />
              <div style={mutedTextStyle}>
                First worksheet only. Evidence file references are preserved as text under Imported Evidence Reference.
              </div>
            </div>

            <div style={importActionsStyle}>
              <button
                type="button"
                style={primaryButton}
                onClick={() => void importPreviewedNcrs()}
                disabled={!canCreateNcr || !importRows.length || importHasErrors || importingNcrs}
              >
                {importingNcrs ? "Importing NCRs..." : `Import ${importValidRows.length} NCRs`}
              </button>
              <button
                type="button"
                style={secondaryButton}
                onClick={() => {
                  setImportRows([]);
                  setImportFileName("");
                  setMessage("NCR import preview cleared.");
                }}
                disabled={!importRows.length}
              >
                Clear Preview
              </button>
            </div>
          </div>

          {importRows.length ? (
            <div style={importPreviewWrapStyle}>
              <div style={tableInfoRowStyle}>
                Previewing <strong>{importRows.length}</strong> row{importRows.length === 1 ? "" : "s"}
                {importFileName ? (
                  <>
                    {" "}
                    from <strong>{importFileName}</strong>
                  </>
                ) : null}
                .{" "}
                {importHasErrors ? (
                  <span style={{ color: "#F93822", fontWeight: 800 }}>Resolve row errors before import.</span>
                ) : (
                  <span style={{ color: "#005670", fontWeight: 800 }}>Ready to import.</span>
                )}
              </div>

              <div style={importTableStyle}>
                <div style={importTableHeadStyle}>
                  <div>Row</div>
                  <div>NCR No.</div>
                  <div>Title</div>
                  <div>Project</div>
                  <div>Owner</div>
                  <div>Severity</div>
                  <div>Status</div>
                  <div>Due Date</div>
                  <div>Validation</div>
                </div>

                {importRows.map((row) => (
                  <div
                    key={`${row.rowNumber}-${row.ncr_number}`}
                    style={{
                      ...importTableRowStyle,
                      background: row.errors.length ? "#ECECE7" : "#ffffff",
                    }}
                  >
                    <div>{row.rowNumber}</div>
                    <div>{row.ncr_number}</div>
                    <div>{row.title || "-"}</div>
                    <div>{row.project || "-"}</div>
                    <div>{row.owner || "-"}</div>
                    <div>{row.severity || "-"}</div>
                    <div>{row.status || "-"}</div>
                    <div>{row.due_date || "-"}</div>
                    <div style={row.errors.length ? importErrorTextStyle : importOkTextStyle}>
                      {row.errors.length ? row.errors.join(" ") : "OK"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </SectionCard>
      </section>
      ) : null}

      {activeWorkspaceView === "create" ? (
      <section style={topGridStyle}>
          <SectionCard title="Create a New NCR" subtitle="Capture the nonconformance, containment, corrective action, root cause, ownership, due date, and evidence.">
            {activeCreateTab === "NCR" ? (
              <div style={createPanelNcrStyle}>
                <div style={detailFormGridStyle}>
                  <div style={formSectionTitleStyle}>A. Core NCR Information</div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Title</label>
                    <input
                      style={inputStyle}
                      value={newNcr.title}
                      onChange={(e) => setNewNcr({ ...newNcr, title: e.target.value })}
                      placeholder="e.g. Weld record incomplete"
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Description</label>
                    <textarea
                      style={textareaStyle}
                      value={newNcr.description}
                      onChange={(e) => setNewNcr({ ...newNcr, description: e.target.value })}
                      placeholder="Add details, evidence, impact, or context"
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Project</label>
                    <input
                      style={inputStyle}
                      value={newNcr.project}
                      onChange={(e) => setNewNcr({ ...newNcr, project: e.target.value })}
                      placeholder="Project name"
                    />
                  </div>

                  {ncrExtrasReady ? (
                    <div>
                      <label style={labelStyle}>Supplier (if applicable)</label>
                      <input
                        style={inputStyle}
                        list="ncr-suppliers"
                        value={newNcr.supplier}
                        onChange={(e) => setNewNcr({ ...newNcr, supplier: e.target.value })}
                        placeholder="Start typing a supplier"
                      />
                      <datalist id="ncr-suppliers">
                        {supplierOptions.map((name) => (
                          <option key={name} value={name} />
                        ))}
                      </datalist>
                      <div style={ncrHintStyle}>Typed once, then remembered, so supplier reports stay accurate.</div>
                    </div>
                  ) : null}

                  <div>
                    <label style={labelStyle}>Owner (a named person)</label>
                    <select
                      style={inputStyle}
                      value={newNcr.owner}
                      onChange={(e) => setNewNcr({ ...newNcr, owner: e.target.value })}
                    >
                      <option value="">Select owner</option>
                      {createOwnerOptions.map((owner) => (
                        <option key={owner} value={owner}>
                          {owner}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Severity</label>
                    <select
                      style={inputStyle}
                      value={newNcr.severity}
                      onChange={(e) => setNewNcr({ ...newNcr, severity: e.target.value })}
                    >
                      {severityOptions.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Status</label>
                    <select
                      style={inputStyle}
                      value={newNcr.status}
                      onChange={(e) => setNewNcr({ ...newNcr, status: e.target.value })}
                    >
                      {statusOptions.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Source Type</label>
                    <select
                      style={inputStyle}
                      value={newNcr.source_type}
                      onChange={(e) => setNewNcr({ ...newNcr, source_type: e.target.value })}
                    >
                      {sourceOptions.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Area</label>
                    <input
                      style={inputStyle}
                      value={newNcr.area}
                      onChange={(e) => setNewNcr({ ...newNcr, area: e.target.value })}
                      placeholder="Area / department"
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Due Date</label>
                    <input
                      type="date"
                      style={inputStyle}
                      value={newNcr.due_date}
                      onChange={(e) => setNewNcr({ ...newNcr, due_date: e.target.value })}
                    />
                    <div style={ncrHintStyle}>
                      Suggested for {newNcr.severity} severity: {DUE_DAYS_BY_SEVERITY[newNcr.severity] || 60} days.{" "}
                      <button
                        type="button"
                        style={{ background: "none", border: "none", padding: 0, color: "#005670", fontWeight: 700, cursor: "pointer" }}
                        onClick={() => setNewNcr({ ...newNcr, due_date: suggestedDueDate(newNcr.severity) })}
                      >
                        Use {formatDate(suggestedDueDate(newNcr.severity))}
                      </button>
                    </div>
                  </div>

                  <div style={formSectionTitleStyle}>B. Containment Action</div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Containment Action</label>
                    <textarea
                      style={textareaStyle}
                      value={newNcr.containment_action}
                      onChange={(e) => setNewNcr({ ...newNcr, containment_action: e.target.value })}
                      placeholder="Describe the immediate action taken to contain the nonconformance"
                    />
                  </div>

                  <div style={formSectionTitleStyle}>C. Root Cause</div>

                  <div>
                    <label style={labelStyle}>Root Cause Category</label>
                    <select
                      style={inputStyle}
                      value={getRootCauseCategorySelectValue(newNcr.root_cause_category)}
                      onChange={(e) => {
                        const value = e.target.value;
                        setNewNcr({ ...newNcr, root_cause_category: value });
                        if (value !== "Other") setNewRootCauseOther("");
                      }}
                    >
                      <option value="">Select category</option>
                      {rootCauseOptions.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </div>

                  {getRootCauseCategorySelectValue(newNcr.root_cause_category) === "Other" ? (
                    <div>
                      <label style={labelStyle}>Other Root Cause Category</label>
                      <input
                        style={inputStyle}
                        value={newRootCauseOther}
                        onChange={(e) => setNewRootCauseOther(e.target.value)}
                        placeholder="Type the root cause category"
                      />
                    </div>
                  ) : null}

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Root Cause Description</label>
                    <textarea
                      style={textareaStyle}
                      value={newNcr.root_cause_description}
                      onChange={(e) => setNewNcr({ ...newNcr, root_cause_description: e.target.value })}
                      placeholder="Describe the underlying cause of the NCR"
                    />
                  </div>

                  <div style={formSectionTitleStyle}>D. Corrective Action</div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Corrective Action</label>
                    <textarea
                      style={textareaStyle}
                      value={newNcr.corrective_action}
                      onChange={(e) => setNewNcr({ ...newNcr, corrective_action: e.target.value })}
                      placeholder="Describe the corrective action to prevent recurrence"
                    />
                  </div>

                  <div style={formSectionTitleStyle}>E. Evidence</div>

                  <div>
                    <label style={labelStyle}>Evidence Files (optional)</label>
                    <input
                      type="file"
                      multiple
                      style={inputStyle}
                      onChange={handleCreateNcrFileChange}
                      disabled={!canCreateNcr}
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Evidence Notes (optional)</label>
                    <textarea
                      style={textareaStyle}
                      value={createNcrEvidenceNotes}
                      onChange={(e) => setCreateNcrEvidenceNotes(e.target.value)}
                      placeholder="Add a note for the uploaded evidence"
                    />
                  </div>
                </div>

                <SelectedFilesList files={createNcrFiles} />

                <div style={buttonRowStyle}>
                  <button
                    type="button"
                    style={primaryButton}
                    onClick={() => void createNcr()}
                    disabled={saving || !canCreateNcr}
                  >
                    {saving ? "Saving..." : "Create NCR"}
                  </button>
                  <button
                    type="button"
                    style={secondaryButton}
                    onClick={() => {
                      setNewNcr({
                        title: "",
                        description: "",
                        containment_action: "",
                        corrective_action: "",
                        severity: "Medium",
                        status: "Open",
                        owner: "",
                        area: "",
                        due_date: "",
                        project: "",
                        source_type: "Internal",
                        supplier: "",
                        root_cause_category: "",
                        root_cause_description: "",
                      });
                      setCreateNcrFiles([]);
                      setCreateNcrEvidenceNotes("");
                      setNewRootCauseOther("");
                    }}
                  >
                    Clear
                  </button>
                </div>
              </div>
            ) : (
              <div style={createPanelCapaStyle}>
                <div style={detailFormGridStyle}>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Title</label>
                    <input
                      style={inputStyle}
                      value={newCapa.title}
                      onChange={(e) => setNewCapa({ ...newCapa, title: e.target.value })}
                      placeholder="e.g. Update inspection sign-off workflow"
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Description</label>
                    <textarea
                      style={textareaStyle}
                      value={newCapa.description}
                      onChange={(e) => setNewCapa({ ...newCapa, description: e.target.value })}
                      placeholder="Add corrective / preventive action details"
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Project</label>
                    <input
                      style={inputStyle}
                      value={newCapa.project}
                      onChange={(e) => setNewCapa({ ...newCapa, project: e.target.value })}
                      placeholder="Project name"
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Owner</label>
                    <input
                      style={inputStyle}
                      value={newCapa.owner}
                      onChange={(e) => setNewCapa({ ...newCapa, owner: e.target.value })}
                      placeholder="Owner"
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Status</label>
                    <select
                      style={inputStyle}
                      value={newCapa.status}
                      onChange={(e) => setNewCapa({ ...newCapa, status: e.target.value })}
                    >
                      {statusOptions.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Due Date</label>
                    <input
                      type="date"
                      style={inputStyle}
                      value={newCapa.due_date}
                      onChange={(e) => setNewCapa({ ...newCapa, due_date: e.target.value })}
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1", fontSize: 13, fontWeight: 700, color: "#000000" }}>
                    CAPA Action Structure
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Correction (Immediate Fix)</label>
                    <textarea
                      style={textareaStyle}
                      value={newCapa.correction_description}
                      onChange={(e) =>
                        setNewCapa({ ...newCapa, correction_description: e.target.value })
                      }
                      placeholder="Describe the immediate correction taken"
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Corrective Action (Prevent Recurrence)</label>
                    <textarea
                      style={textareaStyle}
                      value={newCapa.corrective_action_description}
                      onChange={(e) =>
                        setNewCapa({ ...newCapa, corrective_action_description: e.target.value })
                      }
                      placeholder="Describe the action preventing recurrence"
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1", fontSize: 13, fontWeight: 700, color: "#000000" }}>
                    Effectiveness Review
                  </div>

                  <div>
                    <label style={labelStyle}>Effectiveness Status</label>
                    <select
                      style={inputStyle}
                      value={newCapa.effectiveness_status}
                      onChange={(e) =>
                        setNewCapa({ ...newCapa, effectiveness_status: e.target.value })
                      }
                    >
                      {effectivenessStatusOptions.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Effectiveness Due Date (optional)</label>
                    <input
                      type="date"
                      style={inputStyle}
                      value={newCapa.effectiveness_due_date}
                      onChange={(e) =>
                        setNewCapa({ ...newCapa, effectiveness_due_date: e.target.value })
                      }
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Effectiveness Review Date</label>
                    <input
                      type="date"
                      style={inputStyle}
                      value={newCapa.effectiveness_review_date}
                      onChange={(e) =>
                        setNewCapa({ ...newCapa, effectiveness_review_date: e.target.value })
                      }
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Effectiveness Reviewer</label>
                    <input
                      style={inputStyle}
                      value={newCapa.effectiveness_reviewer}
                      onChange={(e) =>
                        setNewCapa({ ...newCapa, effectiveness_reviewer: e.target.value })
                      }
                      placeholder="Reviewer name"
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Effectiveness Comments</label>
                    <textarea
                      style={textareaStyle}
                      value={newCapa.effectiveness_comments}
                      onChange={(e) =>
                        setNewCapa({ ...newCapa, effectiveness_comments: e.target.value })
                      }
                      placeholder="Record how effectiveness was reviewed"
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Add Linked NCR</label>
                    <div style={pickerRowStyle}>
                      <select
                        style={inputStyle}
                        value={newLinkedNcrToAdd}
                        onChange={(e) => setNewLinkedNcrToAdd(e.target.value)}
                      >
                        <option value="">Select NCR</option>
                        {ncrOptions.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <button type="button" style={secondaryButton} onClick={addLinkedNcrToNewCapa}>
                        + Add
                      </button>
                    </div>
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Linked NCRs</label>
                    <div style={linkWrapStyle}>
                      {newCapaLinkedItems.length === 0 ? (
                        <span style={mutedTextStyle}>None linked</span>
                      ) : (
                        newCapaLinkedItems.map((item) => (
                          <span key={item} style={editablePillWrapStyle}>
                            <Link href={`/ncr-capa?search=${encodeURIComponent(item)}`} style={linkPillStyle}>
                              {item}
                            </Link>
                            <button
                              type="button"
                              style={pillRemoveButtonStyle}
                              onClick={() => removeLinkedNcrFromNewCapa(item)}
                            >
                              x
                            </button>
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  <div>
                    <label style={labelStyle}>Evidence Files (optional)</label>
                    <input
                      type="file"
                      multiple
                      style={inputStyle}
                      onChange={handleCreateCapaFileChange}
                      disabled={!canCreateNcr}
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Evidence Notes (optional)</label>
                    <textarea
                      style={textareaStyle}
                      value={createCapaEvidenceNotes}
                      onChange={(e) => setCreateCapaEvidenceNotes(e.target.value)}
                      placeholder="Add a note for the uploaded evidence"
                    />
                  </div>
                </div>

                <SelectedFilesList files={createCapaFiles} />

                <div style={buttonRowStyle}>
                  <button
                    type="button"
                    style={{ ...primaryButton, background: "#53565A" }}
                    onClick={() => void createCapa()}
                    disabled={saving || !canCreateNcr}
                  >
                    {saving ? "Saving..." : "Create CAPA"}
                  </button>
                  <button
                    type="button"
                    style={secondaryButton}
                    onClick={() => {
                      setNewCapa({
                        title: "",
                        description: "",
                        status: "Open",
                        owner: "",
                        due_date: "",
                        linked_to: "",
                        project: "",
                        correction_description: "",
                        corrective_action_description: "",
                        effectiveness_status: "Pending",
                        effectiveness_review_date: "",
                        effectiveness_reviewer: "",
                        effectiveness_comments: "",
                        effectiveness_due_date: "",
                      });
                      setCreateCapaFiles([]);
                      setCreateCapaEvidenceNotes("");
                      setNewLinkedNcrToAdd("");
                    }}
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
          </SectionCard>

        {false ? (
        <div style={sidePanelStackStyle}>
          <SectionCard
            title="Top 5 Raised NCRs by Severity"
            subtitle="High first, then Medium, then Low, with newest NCRs first within each severity."
          >
            {topRaisedNcrs.length === 0 ? (
              <div style={emptyBoardStyle}>No NCRs available yet.</div>
            ) : (
              <div style={compactInsightListStyle}>
                {topRaisedNcrs.map((item) => {
                  const severityLabel = getSeverityDisplay(item.severity);
                  const severityTone = getSeverityTone(severityLabel);
                  const evidenceCount = evidenceCountMap.get(`NCR-${item.id}`) || 0;
                  const matchingRow = combinedRows.find((row) => row.type === "NCR" && row.id === item.id) || null;

                  return (
                    <div key={item.id} style={compactInsightCardStyle}>
                      <div style={compactInsightHeaderStyle}>
                        <span
                          style={{
                            ...badgeStyle,
                            background: severityTone.bg,
                            color: severityTone.color,
                          }}
                        >
                          {severityLabel}
                        </span>
                        <button
                          type="button"
                          style={secondaryButtonSmall}
                          onClick={() => {
                            setActiveLogTab("NCR");
                            if (matchingRow) selectRowAndScroll(matchingRow);
                          }}
                        >
                          Quick view
                        </button>
                      </div>
                      <div style={attentionNumberStyle}>{item.ncr_number || "NCR-???"}</div>
                      <div style={attentionTitleStyle}>{item.title || "Untitled NCR"}</div>
                      <div style={compactInsightMetaLineStyle}>
                        <span>{item.owner || "No owner"}</span>
                        <span>{formatDate(item.created_at)}</span>
                      </div>
                      <div style={compactInsightMetaLineStyle}>
                        <span>{item.project || item.area || "No project / area"}</span>
                        <span>{evidenceCount} file{evidenceCount === 1 ? "" : "s"}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard title="Top 5 Upcoming CAPA Due Dates" subtitle="Overdue CAPAs first, then the nearest due dates.">
            {topUpcomingCapas.length === 0 ? (
              <div style={emptyBoardStyle}>No CAPAs available yet.</div>
            ) : (
              <div style={compactInsightListStyle}>
                {topUpcomingCapas.map((item) => {
                  const dueDate = item.due_date ? new Date(item.due_date) : null;
                  const today = new Date();
                  dueDate?.setHours(0, 0, 0, 0);
                  today.setHours(0, 0, 0, 0);
                  const dueDays = dueDate
                    ? Math.ceil((dueDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
                    : null;
                  const state = dueState(item.due_date);
                  const dueBadgeStyle =
                    state === "overdue"
                      ? { background: "#ECECE7", color: "#F93822" }
                      : state === "soon"
                      ? { background: "#ECECE7", color: "#000000" }
                      : { background: "#ECECE7", color: "#005670" };
                  const matchingRow = combinedRows.find((row) => row.type === "CAPA" && row.id === item.id) || null;

                  return (
                    <div key={item.id} style={compactInsightCardStyle}>
                      <div style={compactInsightHeaderStyle}>
                        <span style={{ ...badgeStyle, ...dueBadgeStyle }}>
                          {dueDays === null
                            ? "No due date"
                            : dueDays < 0
                            ? `Overdue by ${Math.abs(dueDays)}d`
                            : dueDays === 0
                            ? "Due today"
                            : `${dueDays}d to due`}
                        </span>
                        <button
                          type="button"
                          style={secondaryButtonSmall}
                          onClick={() => {
                            setActiveLogTab("CAPA");
                            if (matchingRow) selectRowAndScroll(matchingRow);
                          }}
                        >
                          Quick view
                        </button>
                      </div>
                      <div style={attentionNumberStyle}>{item.capa_number || "CAPA-???"}</div>
                      <div style={attentionTitleStyle}>{item.title || "Untitled CAPA"}</div>
                      <div style={compactInsightMetaLineStyle}>
                        <span>{item.owner || "No owner"}</span>
                        <span>{formatDate(item.due_date)}</span>
                      </div>
                      <div style={compactInsightMetaLineStyle}>
                        <span>{item.project || "No project"}</span>
                        <span>{item.linked_to || "No linked NCR"}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </div>
        ) : null}
      </section>
      ) : null}

      {activeWorkspaceView === "register" ? (
      <section style={workspaceGridStyle}>
        <SectionCard title="NCR Register" subtitle="Table-led working register for day-to-day review, update, evidence handling, linked actions, and PDF reporting.">
          <ImsFilterPanel
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search NCR number, title, owner, project..."
            showFilters={showRegisterFilters}
            onToggleFilters={() => setShowRegisterFilters((current) => !current)}
            actions={
              <>
                <ImsButton
                  variant={showClosedNcrs ? "secondary" : "primary"}
                  onClick={() => {
                    if (!showClosedNcrs) {
                      setShowClosedNcrs(true);
                      return;
                    }
                    setShowClosedNcrs(false);
                    if (statusFilter === "Closed") setStatusFilter("All");
                    if (ncrQuickFilter === "Closed" || ncrQuickFilter === "All") setNcrQuickFilter("");
                  }}
                  title={
                    showClosedNcrs
                      ? `Closed ${activeLogTab === "NCR" ? "NCRs" : "CAPAs"} are showing. Press to hide them.`
                      : `Closed ${activeLogTab === "NCR" ? "NCRs" : "CAPAs"} are hidden. Press to show them.`
                  }
                >
                  {showClosedNcrs ? "Hide Closed" : "Show Closed"}
                </ImsButton>
                <ImsButton variant="secondary" onClick={clearFilters}>
                  Clear Filters
                </ImsButton>
                {activeLogTab === "NCR" ? (
                  <ImsButton
                    variant="primary"
                    onClick={() => void generateFilteredNcrReport()}
                    disabled={generatingFilteredNcrReport || filteredRows.filter((row) => row.type === "NCR").length === 0}
                    title="Create a PDF of the NCRs currently shown"
                  >
                    {generatingFilteredNcrReport ? "Exporting PDF..." : "Export PDF"}
                  </ImsButton>
                ) : null}
                <ImsButton
                  variant="secondary"
                  onClick={() => void exportNcrRegisterExcel()}
                  disabled={filteredRows.length === 0}
                  title="Download an Excel workbook of the records currently shown"
                >
                  Export Excel
                </ImsButton>
              </>
            }
          >
            <div style={toolbarLabeledControlStyle}>
              <label style={toolbarLabelStyle}>Status</label>
              <select style={toolbarSelectStyle} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option>All</option>
                {statusOptions.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </div>

            {activeLogTab === "NCR" ? (
              <>
                <div style={toolbarLabeledControlStyle}>
                  <label style={toolbarLabelStyle}>Severity</label>
                  <select
                    style={toolbarSelectStyle}
                    value={severityFilter}
                    onChange={(e) => setSeverityFilter(e.target.value)}
                  >
                    <option>All</option>
                    {severityOptions.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                </div>

                <div style={toolbarLabeledControlStyle}>
                  <label style={toolbarLabelStyle}>Source Type</label>
                  <select
                    style={toolbarSelectStyle}
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value)}
                  >
                    <option>All</option>
                    {sourceOptions.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                </div>
              </>
            ) : null}

            <div style={toolbarLabeledControlStyle}>
              <label style={toolbarLabelStyle}>Year</label>
              <select style={toolbarSelectStyle} value={yearFilter} onChange={(e) => setYearFilter(e.target.value)}>
                {yearOptions.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </div>

            <div style={toolbarLabeledControlStyle}>
              <label style={toolbarLabelStyle}>Project</label>
              <select style={toolbarSelectStyle} value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
                {projectOptions.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </div>
          </ImsFilterPanel>

          {activeLogTab === "NCR" ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", margin: "0 0 10px" }}>
              <div role="group" aria-label="Register layout" style={{ display: "inline-flex", border: "1px solid #D0D0CE", borderRadius: 999, overflow: "hidden", marginRight: 6 }}>
                {([["", "List"], ["owner", "By owner"]] as const).map(([key, label]) => (
                  <button
                    key={key || "list"}
                    type="button"
                    aria-pressed={ncrGroup === key}
                    onClick={() => setNcrGroup(key)}
                    style={{ border: "none", background: ncrGroup === key ? "#005670" : "#FFFFFF", color: ncrGroup === key ? "#FFFFFF" : "#000000", padding: "6px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {NCR_LIST_VIEWS.filter((view) => view.key !== "stale" || activityReady).map((view) => {
                const active = listView === view.key;
                return (
                  <button
                    key={view.key || "all"}
                    type="button"
                    title={view.hint}
                    aria-pressed={active}
                    onClick={() => setListView(view.key)}
                    style={{
                      border: "1px solid " + (active ? "#005670" : "#D0D0CE"),
                      background: active ? "#005670" : "#FFFFFF",
                      color: active ? "#FFFFFF" : "#000000",
                      borderRadius: 999,
                      padding: "6px 12px",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {view.label}
                    {view.key ? <span style={{ marginLeft: 6, opacity: 0.8 }}>{viewCounts[view.key] ?? 0}</span> : null}
                  </button>
                );
              })}
              {activityReady && canEditNcr ? (
                <ImsButton
                  variant="secondary"
                  onClick={() => void chaseOverdueShown()}
                  disabled={bulkChasing}
                  title="Email a reminder to the named owner of each overdue NCR shown, skipping any chased in the last 7 days"
                >
                  {bulkChasing ? "Sending..." : "Chase overdue shown"}
                </ImsButton>
              ) : null}
            </div>
          ) : null}

          <div style={tableInfoRowStyle}>
            Showing <strong>{filteredRows.length}</strong> of <strong>{kpis.totalNcrs}</strong> NCR records for {yearFilter}
            {(() => {
              const hiddenClosed =
                activeLogTab === "NCR" ? kpis.closed : combinedRows.filter((row) => row.type === "CAPA" && row.status === "Closed").length;
              return !showClosedNcrs && hiddenClosed ? ` (${hiddenClosed} closed hidden)` : "";
            })()}
          </div>

          {activeLogTab === "NCR" && ncrGroup === "owner" && !loading ? (
            <NcrByOwner
              groups={ownerGroups}
              canEdit={canEditNcr}
              chaseReady={activityReady}
              chasingOwner={chasingNcrOwner}
              onChase={(ownerName) => void chaseNcrOwner(ownerName)}
              onOpenNcr={(id) => {
                const row = filteredRows.find((item) => item.id === id && item.type === "NCR");
                if (row) selectRowAndScroll(row);
              }}
            />
          ) : loading ? (
            <div style={emptyBoardStyle}>Loading NCR records...</div>
          ) : filteredRows.length === 0 ? (
            <div style={emptyBoardStyle}>No matching records found.</div>
          ) : (
            <div className="ims-register-shell" style={registerTableWrapStyle}>
              <div className="ims-register-head" style={activeLogTab === "NCR" ? { ...registerHeadStyle, gridTemplateColumns: ncrRegisterGrid } : registerHeadStyle}>
                {activeLogTab === "NCR" ? (
                  <>
                    <button type="button" style={sortableHeaderButtonStyle} onClick={() => toggleNcrSort("number")}>
                      {ncrSortLabel("number", "NCR No.")}
                    </button>
                    <div>Title</div>
                    <button type="button" style={sortableHeaderButtonStyle} onClick={() => toggleNcrSort("severity")}>
                      {ncrSortLabel("severity", "Severity")}
                    </button>
                    <div>Owner</div>
                    <button type="button" style={sortableHeaderButtonStyle} onClick={() => toggleNcrSort("due_date")}>
                      {ncrSortLabel("due_date", "Due Date")}
                    </button>
                    <button type="button" style={sortableHeaderButtonStyle} onClick={() => toggleNcrSort("status")}>
                      {ncrSortLabel("status", "Status")}
                    </button>
                    <div title="Days since the NCR was raised (to closure, if closed)">Age</div>
                    {activityReady ? <div>Last activity</div> : null}
                  </>
                ) : (
                  <>
                    <div>CAPA No.</div>
                    <div>Title</div>
                    <div>Owner</div>
                    <div>Due Date</div>
                    <div>Status</div>
                    <div>Linked NCR</div>
                  </>
                )}
              </div>

              <div style={registerBodyStyle}>
                {filteredRows.map((row) => {
                  const severityTone = getSeverityTone(getSeverityDisplay(row.severity));
                  const dueTone = rowDueState(row);
                  const dueColour = row.status === "Closed" ? "#53565A" : dueTone === "overdue" ? "#F93822" : "#000000";
                  const active = selectedRow?.id === row.id && selectedRow?.type === row.type;

                  return (
                    <button
                      className="ims-register-row"
                      aria-pressed={active}
                      data-selected={active ? "true" : "false"}
                      key={`${row.type}-${row.id}`}
                      type="button"
                      onClick={() => selectRowAndScroll(row)}
                      style={{
                        ...registerRowStyle,
                        ...(activeLogTab === "NCR" ? { gridTemplateColumns: ncrRegisterGrid } : {}),
                        background: active ? "#eef7f8" : "#ffffff",
                      }}
                    >
                      <div style={registerSimpleTextStyle}>{row.number}</div>

                      <div>
                        <div style={registerTitleStyle}>{row.title || "Untitled"}</div>
                      </div>
                      {activeLogTab === "NCR" ? (
                        <div>
                          <span
                            style={{
                              ...badgeStyle,
                              background: severityTone.bg,
                              color: severityTone.color,
                            }}
                          >
                            {getSeverityDisplay(row.severity)}
                          </span>
                        </div>
                      ) : (
                        <div style={registerSimpleTextStyle}>{row.owner || "-"}</div>
                      )}

                      {activeLogTab === "NCR" ? (
                        <div style={registerSimpleTextStyle}>
                          {row.owner || "-"}
                          {(row.status || "").trim().toLowerCase() !== "closed" && (!row.owner.trim() || /team/i.test(row.owner)) ? (
                            <span
                              title="Name one person so reminders reach someone"
                              style={{ marginLeft: 6, background: "#FFF1CC", color: "#8A5A00", fontWeight: 700, fontSize: 11, padding: "1px 6px", borderRadius: 4, whiteSpace: "nowrap" }}
                            >
                              Owner needed
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <div
                          style={{
                            ...registerSimpleTextStyle,
                            color: dueColour,
                          }}
                        >
                          {formatDate(row.due_date)}
                        </div>
                      )}

                      {activeLogTab === "NCR" ? (
                        <div
                          style={{
                            ...registerSimpleTextStyle,
                            color: dueColour,
                          }}
                        >
                          {formatDate(row.due_date)}
                        </div>
                      ) : (
                        <div>
                          <StatusPill label={row.status} tone={toneForStatus(row.status)} />
                        </div>
                      )}

                      {activeLogTab === "NCR" ? (
                        <div>
                          <StatusPill label={row.status} tone={toneForStatus(row.status)} />
                        </div>
                      ) : (
                        <div style={registerSimpleTextStyle}>{row.linked_to || "-"}</div>
                      )}

                      {activeLogTab === "NCR" ? (
                        <div style={registerSimpleTextStyle}>{(() => { const age = ncrAgeDays(row); return age === null ? "-" : `${age}d`; })()}</div>
                      ) : null}
                      {activeLogTab === "NCR" && activityReady ? (
                        <div style={registerSimpleTextStyle} title={activityByNcr[row.id] ? `${activityByNcr[row.id].event}, ${formatDate(activityByNcr[row.id].at)}` : "Nothing logged yet"}>
                          {activityByNcr[row.id] ? `${activityByNcr[row.id].event} ${daysAgoLabel(activityByNcr[row.id].at)}` : "-"}
                        </div>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </SectionCard>

        {selectedRow && editRow ? (editRow.type === "NCR" ? (
          <div ref={selectedDetailRef} style={sidePanelStackStyle}>
            {renderNcrWorkbench(editRow)}
          </div>
        ) : (
          <div ref={selectedDetailRef} style={sidePanelStackStyle}>
            <SectionCard title="Detail Panel" subtitle="Review and update the selected record.">
              <div>
                <div style={editHeaderStyle}>
                  <div>
                    <div style={detailRecordNumberStyle}>{editRow.number}</div>
                    <h3 style={detailRecordTitleStyle}>{editRow.title || "Untitled"}</h3>
                  </div>
                  <span
                    style={{
                      ...registerTagStyle,
                      background: getTypeTone(editRow.type).bg,
                      color: getTypeTone(editRow.type).color,
                      border: `1px solid ${getTypeTone(editRow.type).border}`,
                    }}
                  >
                    {editRow.type}
                  </span>
                </div>

                <div style={detailSectionStyle}>
                <div style={detailFormGridStyle}>
                  <div style={formSectionTitleStyle}>A. Core NCR Information</div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Title</label>
                    <input
                      style={inputStyle}
                      value={editRow.title}
                      onChange={(e) => setEditRow({ ...editRow, title: e.target.value })}
                    />
                  </div>

                  <div style={{ gridColumn: "1 / -1" }}>
                    <label style={labelStyle}>Description</label>
                    <textarea
                      style={textareaStyle}
                      value={editRow.description}
                      onChange={(e) => setEditRow({ ...editRow, description: e.target.value })}
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Status</label>
                    <select
                      style={inputStyle}
                      value={editRow.status}
                      onChange={(e) => setEditRow({ ...editRow, status: e.target.value })}
                    >
                      {statusOptions.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Owner</label>
                    <select
                      style={inputStyle}
                      value={editRow.owner}
                      onChange={(e) => setEditRow({ ...editRow, owner: e.target.value })}
                    >
                      <option value="">Select owner</option>
                      {editOwnerOptions.map((owner) => (
                        <option key={owner} value={owner}>
                          {owner}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Project</label>
                    <input
                      style={inputStyle}
                      value={editRow.project}
                      onChange={(e) => setEditRow({ ...editRow, project: e.target.value })}
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Due Date</label>
                    <input
                      type="date"
                      style={inputStyle}
                      value={editRow.due_date ? editRow.due_date.slice(0, 10) : ""}
                      onChange={(e) => setEditRow({ ...editRow, due_date: e.target.value })}
                    />
                  </div>


                  {editRow.type === "CAPA" && (
                    <>
                      <div style={{ gridColumn: "1 / -1", fontSize: 13, fontWeight: 700, color: "#000000" }}>
                        CAPA Action Structure
                      </div>

                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Correction (Immediate Fix)</label>
                        <textarea
                          style={textareaStyle}
                          value={editRow.correction_description}
                          onChange={(e) =>
                            setEditRow({ ...editRow, correction_description: e.target.value })
                          }
                        />
                      </div>

                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Corrective Action (Prevent Recurrence)</label>
                        <textarea
                          style={textareaStyle}
                          value={editRow.corrective_action_description}
                          onChange={(e) =>
                            setEditRow({
                              ...editRow,
                              corrective_action_description: e.target.value,
                            })
                          }
                        />
                      </div>

                      <div style={{ gridColumn: "1 / -1", fontSize: 13, fontWeight: 700, color: "#000000" }}>
                        Effectiveness Review
                      </div>

                      <div>
                        <label style={labelStyle}>Effectiveness Status</label>
                        <select
                          style={inputStyle}
                          value={editRow.effectiveness_status}
                          onChange={(e) =>
                            setEditRow({ ...editRow, effectiveness_status: e.target.value })
                          }
                        >
                          {effectivenessStatusOptions.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label style={labelStyle}>Effectiveness Due Date (optional)</label>
                        <input
                          type="date"
                          style={inputStyle}
                          value={
                            editRow.effectiveness_due_date
                              ? editRow.effectiveness_due_date.slice(0, 10)
                              : ""
                          }
                          onChange={(e) =>
                            setEditRow({ ...editRow, effectiveness_due_date: e.target.value })
                          }
                        />
                      </div>

                      <div>
                        <label style={labelStyle}>Effectiveness Review Date</label>
                        <input
                          type="date"
                          style={inputStyle}
                          value={
                            editRow.effectiveness_review_date
                              ? editRow.effectiveness_review_date.slice(0, 10)
                              : ""
                          }
                          onChange={(e) =>
                            setEditRow({
                              ...editRow,
                              effectiveness_review_date: e.target.value,
                            })
                          }
                        />
                      </div>

                      <div>
                        <label style={labelStyle}>Effectiveness Reviewer</label>
                        <input
                          style={inputStyle}
                          value={editRow.effectiveness_reviewer}
                          onChange={(e) =>
                            setEditRow({ ...editRow, effectiveness_reviewer: e.target.value })
                          }
                        />
                      </div>

                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Effectiveness Comments</label>
                        <textarea
                          style={textareaStyle}
                          value={editRow.effectiveness_comments}
                          onChange={(e) =>
                            setEditRow({ ...editRow, effectiveness_comments: e.target.value })
                          }
                        />
                      </div>

                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Add Linked NCR</label>
                        <div style={pickerRowStyle}>
                          <select
                            style={inputStyle}
                            value={editLinkedNcrToAdd}
                            onChange={(e) => setEditLinkedNcrToAdd(e.target.value)}
                          >
                            <option value="">Select NCR</option>
                            {ncrOptions.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                          <button type="button" style={secondaryButton} onClick={addLinkedNcrToEditCapa}>
                            + Add
                          </button>
                        </div>
                      </div>

                      <div style={{ gridColumn: "1 / -1" }}>
                        <label style={labelStyle}>Linked NCRs</label>
                        <div style={linkWrapStyle}>
                          {editCapaLinkedItems.length === 0 ? (
                            <span style={mutedTextStyle}>None linked</span>
                          ) : (
                            editCapaLinkedItems.map((item) => (
                              <span key={item} style={editablePillWrapStyle}>
                                <Link href={`/ncr-capa?search=${encodeURIComponent(item)}`} style={linkPillStyle}>
                                  {item}
                                </Link>
                                <button
                                  type="button"
                                  style={pillRemoveButtonStyle}
                                  onClick={() => removeLinkedNcrFromEditCapa(item)}
                                >
                                  x
                                </button>
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
                </div>



                <div style={buttonRowStyle}>
                  <button
                    type="button"
                    style={primaryButton}
                    onClick={() => void saveEdit()}
                    disabled={saving || !canEditNcr}
                  >
                    {saving ? "Saving..." : "Save Changes"}
                  </button>
                  <button
                    type="button"
                    style={secondaryButton}
                    onClick={() => {
                      setSelectedRow(null);
                      setEditRow(null);
                    }}
                  >
                    Hide Panel
                  </button>
                  <button
                    type="button"
                    style={{
                      ...secondaryButton,
                      border: "1px solid #ECECE7",
                      color: "#F93822",
                      background: "#ECECE7",
                    }}
                    onClick={() => void deleteSelected()}
                    disabled={saving || !canEditNcr}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </SectionCard>

            <SectionCard title="Evidence" subtitle="Upload, preview or remove evidence for the selected record.">
              <div>
                <div style={editHeaderStyle}>
                  <div>
                    <div style={detailRecordNumberStyle}>{selectedRow.number}</div>
                    <h3 style={detailRecordTitleStyle}>{selectedRow.title || "Untitled"}</h3>
                  </div>
                  <span
                    style={{
                      ...registerTagStyle,
                      background: getTypeTone(selectedRow.type).bg,
                      color: getTypeTone(selectedRow.type).color,
                      border: `1px solid ${getTypeTone(selectedRow.type).border}`,
                    }}
                  >
                    {selectedRow.type}
                  </span>
                </div>

                {renderEvidenceBody()}
              </div>
            </SectionCard>
          </div>
        )) : null}
      </section>
      ) : null}

      {activeWorkspaceView === "suppliers" ? (
        <section style={reportsGridStyle}>
          <SectionCard
            title="Suppliers"
            subtitle="Which suppliers raise the most NCRs, how many are still open, and what keeps going wrong. Select a supplier to see its NCRs in the register."
          >
            {supplierSummary.rows.length === 0 ? (
              <div style={emptyBoardStyle}>
                No NCRs have a supplier named yet. Add the supplier when you raise an NCR (the box remembers names you have typed before) and this page fills in.
              </div>
            ) : (
              <div className="ims-register-shell" style={registerTableWrapStyle}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr>
                      {["Supplier", "NCRs", "Open", "Overdue", "High", "Repeats", "Avg days to close", "Most common cause", "Cost"].map((heading) => (
                        <th key={heading} style={{ textAlign: "left", padding: "10px 12px", background: "#005670", color: "#FFFFFF", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.04em", whiteSpace: "nowrap" }}>
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {supplierSummary.rows.map((item) => (
                      <tr
                        key={item.name}
                        tabIndex={0}
                        style={{ cursor: "pointer", borderBottom: "1px solid #D0D0CE" }}
                        title={`Show ${item.name} NCRs in the register`}
                        onClick={() => {
                          setListView("");
                          setShowClosedNcrs(true);
                          setSearch(item.name);
                          setActiveWorkspaceView("register");
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") (event.currentTarget as HTMLElement).click();
                        }}
                      >
                        <td style={{ padding: "10px 12px", fontWeight: 800 }}>{item.name}</td>
                        <td style={{ padding: "10px 12px" }}>{item.total}</td>
                        <td style={{ padding: "10px 12px" }}>{item.open}</td>
                        <td style={{ padding: "10px 12px", color: item.overdue ? "#F93822" : "#000000", fontWeight: item.overdue ? 800 : 400 }}>{item.overdue}</td>
                        <td style={{ padding: "10px 12px" }}>{item.high}</td>
                        <td style={{ padding: "10px 12px" }}>{item.repeats}</td>
                        <td style={{ padding: "10px 12px" }}>{item.avgCloseDays === null ? "-" : item.avgCloseDays}</td>
                        <td style={{ padding: "10px 12px" }}>{item.topCause}</td>
                        <td style={{ padding: "10px 12px" }}>{item.costTotal ? item.costTotal.toLocaleString("en-GB", { maximumFractionDigits: 0 }) : "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {supplierSummary.withoutSupplier > 0 ? (
              <div style={{ ...tableInfoRowStyle, marginTop: 10 }}>
                {supplierSummary.withoutSupplier} NCR{supplierSummary.withoutSupplier === 1 ? " has" : "s have"} no supplier named, so {supplierSummary.withoutSupplier === 1 ? "it is" : "they are"} not counted here. Add the supplier on the NCR record to include {supplierSummary.withoutSupplier === 1 ? "it" : "them"}.
              </div>
            ) : null}
          </SectionCard>
        </section>
      ) : null}

      {activeWorkspaceView === "reports" ? (
        <section style={reportsGridStyle}>
          <SectionCard
            title="NCR Reports"
            subtitle="Filter the NCR register here, then generate a controlled PDF output from the visible records."
          >
            <div className="ims-filter-panel" style={reportFilterPanelStyle}>
              <div style={filterActionRowStyle}>
                <input
                  style={toolbarSearchStyle}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search NCR number, title, owner, project..."
                />
                <button
                  type="button"
                  style={showReportFilters ? secondaryButton : primaryButton}
                  onClick={() => setShowReportFilters((current) => !current)}
                >
                  {showReportFilters ? "Hide Filters" : "Show Filters"}
                </button>
              </div>

              {showReportFilters ? (
              <div className="ims-filter-panel" style={toolbarFiltersStyle}>
                <div style={toolbarLabeledControlStyle}>
                  <label style={toolbarLabelStyle}>Status</label>
                  <select style={toolbarSelectStyle} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                    <option>All</option>
                    {statusOptions.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                </div>

                <div style={toolbarLabeledControlStyle}>
                  <label style={toolbarLabelStyle}>Severity</label>
                  <select style={toolbarSelectStyle} value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
                    <option>All</option>
                    {severityOptions.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                </div>

                <div style={toolbarLabeledControlStyle}>
                  <label style={toolbarLabelStyle}>Source Type</label>
                  <select style={toolbarSelectStyle} value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                    <option>All</option>
                    {sourceOptions.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                </div>

                <div style={toolbarLabeledControlStyle}>
                  <label style={toolbarLabelStyle}>Year</label>
                  <select style={toolbarSelectStyle} value={yearFilter} onChange={(e) => setYearFilter(e.target.value)}>
                    {yearOptions.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                </div>

                <div style={toolbarLabeledControlStyle}>
                  <label style={toolbarLabelStyle}>Project</label>
                  <select style={toolbarSelectStyle} value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
                    {projectOptions.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                </div>

                <button type="button" style={toolbarButtonStyle} onClick={clearFilters}>
                  Clear Filters
                </button>
              </div>
              ) : null}
            </div>

            <div style={reportActionGridStyle}>
              <div style={reportActionCardStyle}>
                <div>
                  <div style={reportActionLabelStyle}>PDF Report Output</div>
                  <div style={reportActionHintStyle}>
                    Exports the NCR records currently controlled by the filters above.
                  </div>
                </div>
                <div style={reportActionValueStyle}>
                  {filteredRows.filter((row) => row.type === "NCR").length} NCRs
                </div>
                <button
                  type="button"
                  style={{ ...primaryButton, justifySelf: "start" }}
                  onClick={() => void generateFilteredNcrReport()}
                  disabled={generatingFilteredNcrReport || filteredRows.filter((row) => row.type === "NCR").length === 0}
                >
                  {generatingFilteredNcrReport ? "Exporting PDF..." : "Export PDF"}
                </button>
              </div>

              <div style={reportActionCardStyle}>
                <div>
                  <div style={reportActionLabelStyle}>Individual NCR Reports</div>
                  <div style={reportActionHintStyle}>
                    Select an NCR in the register to generate, save, and reopen its individual NCR PDF with evidence references.
                  </div>
                </div>
                <div style={reportActionValueStyle}>{savedPdfFiles.length} saved PDFs</div>
                <button
                  type="button"
                  style={secondaryButton}
                  onClick={() => setActiveWorkspaceView("register")}
                >
                  Open NCR Register
                </button>
              </div>
            </div>
          </SectionCard>
        </section>
      ) : null}
    </main>
  );
}

function SectionCard({
  title,
  subtitle,
  children,
  }: {
    title: string;
    subtitle?: string;
    children: ReactNode;
  }) {
    return (
      <section style={panelStyle}>
        <ModuleSectionHeader title={title} subtitle={subtitle} />
        {children}
      </section>
    );
  }

function StoryBars({ title, items }: { title: string; items: { label: string; value: number; color: string }[] }) {
  const max = Math.max(1, ...items.map((item) => item.value));

  return (
    <div style={storyCardStyle}>
      <div style={storyTitleStyle}>{title}</div>
      <div style={storyBarsStyle}>
        {items.map((item) => (
          <div key={item.label} style={storyBarRowStyle}>
            <div style={storyBarLabelStyle}>{item.label}</div>
            <div style={storyTrackStyle}>
              <div
                style={{
                  ...storyFillStyle,
                  width: `${Math.max(4, (item.value / max) * 100)}%`,
                  background: item.color,
                }}
              />
            </div>
            <div style={storyBarValueStyle}>{item.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function HeroPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "green" | "amber" | "red" | "blue";
}) {
  const tones = {
    green: { bg: "rgba(220,252,231,0.15)", border: "rgba(220,252,231,0.26)", text: "#ECECE7" },
    amber: { bg: "rgba(254,243,199,0.15)", border: "rgba(254,243,199,0.28)", text: "#ECECE7" },
    red: { bg: "rgba(254,226,226,0.15)", border: "rgba(254,226,226,0.28)", text: "#ECECE7" },
    blue: { bg: "rgba(219,234,254,0.15)", border: "rgba(219,234,254,0.28)", text: "#ECECE7" },
  };

  const colours = tones[tone];

  return (
    <div style={{ ...heroPillStyle, background: colours.bg, border: `1px solid ${colours.border}` }}>
      <div style={heroPillLabelStyle}>{label}</div>
      <div style={{ ...heroPillValueStyle, color: colours.text }}>{value}</div>
    </div>
  );
}

function HeroMetaCard({
  label,
  value,
  compact,
}: {
  label: string;
  value: string | number;
  compact?: boolean;
}) {
  return (
    <div style={heroMetaCardStyle}>
      <div style={heroMetaLabelStyle}>{label}</div>
      <div style={compact ? heroMetaCompactValueStyle : heroMetaValueStyle}>{value}</div>
    </div>
  );
}

function SelectedFilesList({ files }: { files: File[] }) {
  if (files.length === 0) {
    return <div style={{ marginTop: 12, fontSize: 13, color: "#53565A" }}>No files selected.</div>;
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
      {files.map((file, index) => (
        <div
          key={`${file.name}-${index}`}
          style={{
            display: "inline-flex",
            gap: 8,
            alignItems: "center",
            padding: "8px 10px",
            borderRadius: 999,
            background: "#ECECE7",
            color: "#005670",
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          <span>{file.name}</span>
          <span style={{ opacity: 0.8 }}>{formatFileSize(file.size)}</span>
        </div>
      ))}
    </div>
  );
}

const heroStyle: CSSProperties = {
  background: "linear-gradient(135deg, #005670 0%, #005670 64%, #63B1BC 160%)",
  color: "white",
  borderRadius: "20px",
  padding: "28px 30px",
  marginBottom: "24px",
  boxShadow: "0 10px 30px rgba(0, 86, 112, 0.14)",
  display: "flex",
  justifyContent: "space-between",
  gap: "24px",
  alignItems: "flex-start",
  flexWrap: "wrap",
};

const eyebrowStyle: CSSProperties = {
  fontSize: "12px",
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  opacity: 0.82,
  marginBottom: "10px",
};

const heroTitleStyle: CSSProperties = {
  margin: 0,
  fontSize: "34px",
  lineHeight: 1.08,
};

const heroSubtitleStyle: CSSProperties = {
  marginTop: "10px",
  marginBottom: 0,
  fontSize: "16px",
  maxWidth: "760px",
  color: "rgba(255,255,255,0.92)",
};

const heroPillGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: "12px",
  marginTop: "18px",
};

const heroPillStyle: CSSProperties = {
  borderRadius: "14px",
  padding: "12px 14px",
  minHeight: "82px",
};

const heroPillLabelStyle: CSSProperties = {
  fontSize: "12px",
  fontWeight: 700,
  color: "rgba(255,255,255,0.88)",
  marginBottom: "8px",
};

const heroPillValueStyle: CSSProperties = {
  fontSize: "26px",
  fontWeight: 800,
};

const heroMetaWrapStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(180px, 1fr))",
  gap: "12px",
  minWidth: "340px",
  flex: "1 1 340px",
};

const heroMetaCardStyle: CSSProperties = {
  background: "rgba(255,255,255,0.10)",
  border: "1px solid rgba(255,255,255,0.14)",
  borderRadius: "14px",
  padding: "14px 16px",
};

const heroMetaLabelStyle: CSSProperties = {
  fontSize: "12px",
  fontWeight: 700,
  opacity: 0.82,
  marginBottom: "6px",
};

const heroMetaValueStyle: CSSProperties = {
  fontSize: "18px",
  fontWeight: 700,
};

const heroMetaCompactValueStyle: CSSProperties = {
  fontSize: "15px",
  fontWeight: 700,
  lineHeight: 1.35,
};

const topMetaRowStyle: CSSProperties = {
  marginBottom: 20,
  display: "flex",
  justifyContent: "space-between",
  gap: 12,
  flexWrap: "wrap",
  alignItems: "center",
  background: "rgba(255,255,255,0.92)",
  border: "1px solid #D0D0CE",
  borderRadius: "14px",
  padding: "12px 14px",
  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.08)",
};

const topMetaActionsStyle: CSSProperties = {
  display: "flex",
  gap: "10px",
  flexWrap: "wrap",
  alignItems: "center",
};

const statusBannerStyle: CSSProperties = {
  background: "white",
  borderRadius: "12px",
  padding: "12px 16px",
  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.08)",
  color: "#000000",
};

const statsGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
  gap: "12px",
  marginBottom: "18px",
};

const workspaceNavStyle: CSSProperties = {
  display: "flex",
  gap: "10px",
  flexWrap: "wrap",
  marginBottom: "20px",
};

const workspaceNavButtonStyle: CSSProperties = {
  background: "#D0D0CE",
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

const activeWorkspaceNavButtonStyle: CSSProperties = {
  ...workspaceNavButtonStyle,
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

const storyGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
  gap: "14px",
};

const storyCardStyle: CSSProperties = {
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  borderRadius: "14px",
  padding: "14px",
  display: "grid",
  gap: "12px",
};

const storyTitleStyle: CSSProperties = {
  color: "#000000",
  fontSize: "14px",
  fontWeight: 800,
};

const storyBarsStyle: CSSProperties = {
  display: "grid",
  gap: "10px",
};

const storyBarRowStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "92px minmax(0, 1fr) 28px",
  gap: "10px",
  alignItems: "center",
};

const storyBarLabelStyle: CSSProperties = {
  color: "#53565A",
  fontSize: "12px",
  fontWeight: 700,
};

const storyTrackStyle: CSSProperties = {
  height: "12px",
  borderRadius: "999px",
  background: "#D0D0CE",
  overflow: "hidden",
};

const storyFillStyle: CSSProperties = {
  height: "100%",
  borderRadius: "999px",
};

const storyBarValueStyle: CSSProperties = {
  color: "#000000",
  fontSize: "13px",
  fontWeight: 900,
  textAlign: "right",
};

const dashboardMetricGridStyle: CSSProperties = {
  display: "grid",
  gap: "12px",
};

const dashboardMetricCardStyle: CSSProperties = {
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  borderRadius: "14px",
  padding: "14px",
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: "12px",
  color: "#53565A",
  fontSize: "13px",
  fontWeight: 700,
};

const topGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr",
  gap: "20px",
  marginBottom: "20px",
};

const workspaceGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr",
  gap: "20px",
  alignItems: "start",
};

const reportsGridStyle: CSSProperties = {
  display: "grid",
  gap: "16px",
  marginBottom: "20px",
};

const reportActionGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
  gap: "14px",
};

const reportFilterPanelStyle: CSSProperties = {
  display: "grid",
  gap: "12px",
  padding: "14px",
  borderRadius: "16px",
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  marginBottom: "14px",
};

const filterActionRowStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(220px, 1fr) minmax(160px, 220px)",
  gap: "10px",
  alignItems: "center",
};

const reportActionCardStyle: CSSProperties = {
  borderRadius: "16px",
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  padding: "16px",
  display: "grid",
  gap: "14px",
  alignContent: "start",
};

const reportActionLabelStyle: CSSProperties = {
  color: "#000000",
  fontSize: "15px",
  fontWeight: 800,
};

const reportActionHintStyle: CSSProperties = {
  marginTop: "6px",
  color: "#53565A",
  fontSize: "13px",
  lineHeight: 1.5,
};

const reportActionValueStyle: CSSProperties = {
  color: "#005670",
  fontSize: "22px",
  fontWeight: 900,
};

const sidePanelStackStyle: CSSProperties = {
  display: "grid",
  gap: "20px",
  alignSelf: "start",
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

const inputStyle: CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 10,
  border: "1px solid #D0D0CE",
  background: "#ffffff",
  outline: "none",
  fontSize: 14,
  color: "#000000",
  boxSizing: "border-box",
};

const toolbarSearchStyle: CSSProperties = {
  ...inputStyle,
  maxWidth: "460px",
  flex: "1 1 320px",
};

const toolbarSelectStyle: CSSProperties = {
  ...inputStyle,
  minWidth: "150px",
};

const toolbarButtonStyle: CSSProperties = {
  padding: "10px 16px",
  borderRadius: 10,
  border: "1px solid #D0D0CE",
  background: "#ffffff",
  color: "#000000",
  fontWeight: 700,
  cursor: "pointer",
  minWidth: "150px",
  height: "42px",
  alignSelf: "flex-end",
};

const toolbarLabeledControlStyle: CSSProperties = {
  display: "grid",
  gap: "4px",
  minWidth: "150px",
};

const toolbarLabelStyle: CSSProperties = {
  fontSize: "11px",
  fontWeight: 700,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  color: "#53565A",
};

const textareaStyle: CSSProperties = {
  ...inputStyle,
  minHeight: 100,
  resize: "vertical",
  fontFamily: "inherit",
};

const labelStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  color: "#53565A",
  marginBottom: 6,
  display: "block",
  letterSpacing: 0.2,
  textTransform: "uppercase",
};

const primaryButton: CSSProperties = {
  padding: "10px 16px",
  borderRadius: 10,
  border: "none",
  background: "#005670",
  color: "#ffffff",
  fontWeight: 700,
  cursor: "pointer",
};

const secondaryButton: CSSProperties = {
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

const buttonRowStyle: CSSProperties = {
  display: "flex",
  gap: "10px",
  flexWrap: "wrap",
  marginTop: "16px",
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

const quietLinkButtonStyle: CSSProperties = {
  border: "none",
  background: "transparent",
  color: "#005670",
  fontWeight: 700,
  fontSize: "13px",
  cursor: "pointer",
  padding: "6px 4px",
};

const emptyTextStyle: CSSProperties = {
  fontSize: "13px",
  color: "#53565A",
  margin: 0,
};

const importPreviewStyle: CSSProperties = {
  marginTop: "14px",
  padding: "16px",
  borderRadius: "14px",
  border: "1px solid #D0D0CE",
  background: "#ECECE7",
  display: "grid",
  gap: "14px",
};

const importPreviewHeadStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: "12px",
  flexWrap: "wrap",
};

const importComparisonStyle: CSSProperties = {
  display: "grid",
  gap: "10px",
};

const importComparisonRowStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "160px minmax(0, 1fr) minmax(0, 1fr)",
  gap: "10px",
  alignItems: "start",
  padding: "10px",
  borderRadius: "10px",
  background: "#ffffff",
  border: "1px solid #ECECE7",
};

const attentionNumberStyle: CSSProperties = {
  fontSize: 13,
  color: "#53565A",
  fontWeight: 800,
  marginBottom: 8,
};

const attentionTitleStyle: CSSProperties = {
  fontSize: 16,
  fontWeight: 800,
  color: "#000000",
  marginBottom: 8,
};

const emptyBoardStyle: CSSProperties = {
  padding: 18,
  borderRadius: 16,
  background: "#ffffff",
  border: "1px dashed #D0D0CE",
  color: "#53565A",
};

const createTabWrapStyle: CSSProperties = {
  display: "inline-flex",
  background: "#D0D0CE",
  borderRadius: 14,
  padding: 4,
  border: "1px solid #D0D0CE",
  marginBottom: 16,
};

const createTabButtonStyle: CSSProperties = {
  padding: "10px 14px",
  borderRadius: 10,
  border: "none",
  cursor: "pointer",
  fontWeight: 800,
};

const createPanelNcrStyle: CSSProperties = {
  padding: 18,
  borderRadius: 18,
  background: "#ECECE7",
  border: "1px solid #D0D0CE",
};

const createPanelCapaStyle: CSSProperties = {
  padding: 18,
  borderRadius: 18,
  background: "#ECECE7",
  border: "1px solid #ECECE7",
};

const detailFormGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "12px",
};

const detailSectionStyle: CSSProperties = {
  border: "1px solid #D0D0CE",
  borderRadius: "18px",
  padding: "18px",
  background: "linear-gradient(180deg, #ffffff 0%, #ECECE7 100%)",
  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.06)",
  minWidth: 0,
};

const formSectionTitleStyle: CSSProperties = {
  gridColumn: "1 / -1",
  fontSize: 13,
  fontWeight: 800,
  color: "#005670",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  paddingTop: 4,
};

// Fields inside a workbench step: one column on a phone, two when the form column is wide enough.
const ncrStepGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
  gap: "12px",
};

const ncrReadOnlyValueStyle: CSSProperties = {
  minHeight: 42,
  display: "flex",
  alignItems: "center",
  fontSize: 14,
  color: "#000000",
};

const ncrHintStyle: CSSProperties = {
  fontSize: 13,
  color: "#53565A",
  lineHeight: 1.45,
};

const pickerRowStyle: CSSProperties = {
  display: "flex",
  gap: "10px",
  flexWrap: "wrap",
  alignItems: "center",
};

const linkWrapStyle: CSSProperties = {
  display: "flex",
  gap: "8px",
  flexWrap: "wrap",
};

const mutedTextStyle: CSSProperties = {
  color: "#D0D0CE",
  fontSize: "13px",
};

const editablePillWrapStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  background: "#ECECE7",
  borderRadius: "999px",
  paddingRight: "6px",
};

const linkPillStyle: CSSProperties = {
  display: "inline-block",
  padding: "6px 10px",
  borderRadius: "999px",
  background: "#ECECE7",
  color: "#005670",
  fontSize: "12px",
  fontWeight: 800,
  textDecoration: "none",
};

const pillRemoveButtonStyle: CSSProperties = {
  background: "transparent",
  border: "none",
  color: "#005670",
  fontWeight: 800,
  cursor: "pointer",
  fontSize: "14px",
  lineHeight: 1,
};

const toolbarStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
  gap: "12px",
  alignItems: "end",
  marginBottom: "14px",
  padding: "12px",
  border: "1px solid #D0D0CE",
  borderRadius: "16px",
  background: "rgba(248,250,252,0.92)",
  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
};

const toolbarFiltersStyle: CSSProperties = {
  display: "flex",
  gap: "10px",
  flexWrap: "wrap",
  alignItems: "flex-end",
};

const importPanelStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  gap: "16px",
  alignItems: "end",
};

const importActionsStyle: CSSProperties = {
  display: "flex",
  gap: "10px",
  flexWrap: "wrap",
  justifyContent: "flex-end",
};

const importPreviewWrapStyle: CSSProperties = {
  marginTop: "16px",
};

const importTableStyle: CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  background: "#ffffff",
  minWidth: 960,
  fontSize: "13px",
};

const importTableHeadStyle: CSSProperties = {
  textAlign: "left",
  padding: "13px 14px",
  background: "#ECECE7",
  color: "#53565A",
  fontSize: "12px",
  fontWeight: 900,
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  borderBottom: "1px solid #D0D0CE",
  whiteSpace: "nowrap",
};

const importTableRowStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "0.5fr 0.9fr 1.8fr 1fr 1fr 0.8fr 0.9fr 0.9fr 2fr",
  gap: "10px",
  padding: "12px",
  borderBottom: "1px solid #ECECE7",
  fontSize: "12px",
  color: "#000000",
  lineHeight: 1.4,
  alignItems: "start",
};

const importErrorTextStyle: CSSProperties = {
  color: "#F93822",
  fontWeight: 700,
};

const importOkTextStyle: CSSProperties = {
  color: "#005670",
  fontWeight: 800,
};

const pdfExportPanelStyle: CSSProperties = {
  marginTop: "18px",
  padding: "16px",
  borderRadius: "18px",
  border: "1px solid #ECECE7",
  background: "linear-gradient(180deg, #ECECE7 0%, #ffffff 100%)",
  display: "grid",
  gap: "14px",
};

const pdfExportHeaderStyle: CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "12px",
};

const pdfExportTitleStyle: CSSProperties = {
  fontSize: "14px",
  fontWeight: 800,
  color: "#000000",
};

const pdfExportSubtitleStyle: CSSProperties = {
  marginTop: "4px",
  fontSize: "12.5px",
  color: "#53565A",
  lineHeight: 1.5,
};

const pdfOptionsGridStyle: CSSProperties = {
  display: "grid",
  gap: "10px",
};

const checkboxCardStyle: CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: "10px",
  padding: "10px 12px",
  borderRadius: "14px",
  border: "1px solid #D0D0CE",
  background: "#ffffff",
  fontSize: "13px",
  fontWeight: 600,
  color: "#000000",
  lineHeight: 1.4,
};

const checkboxHintStyle: CSSProperties = {
  display: "block",
  marginTop: "3px",
  fontSize: "11.5px",
  fontWeight: 500,
  color: "#53565A",
};

const pdfSavedMetaStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: "10px 18px",
  fontSize: "12.5px",
  color: "#53565A",
};

const linkedActionsPanelStyle: CSSProperties = {
  marginTop: "16px",
  padding: "14px",
  borderRadius: "16px",
  background: "#ECECE7",
  border: "1px solid #ECECE7",
};

const linkedActionListStyle: CSSProperties = {
  display: "grid",
  gap: "10px",
};

const linkedActionItemStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "12px",
  alignItems: "center",
  padding: "12px",
  borderRadius: "12px",
  background: "#ffffff",
  border: "1px solid #D0D0CE",
};

const linkedActionTitleStyle: CSSProperties = {
  fontSize: "14px",
  fontWeight: 800,
  color: "#000000",
};

const linkedActionMetaStyle: CSSProperties = {
  marginTop: "4px",
  fontSize: "12px",
  color: "#53565A",
};

const compactInsightListStyle: CSSProperties = {
  display: "grid",
  gap: "12px",
};

const compactInsightCardStyle: CSSProperties = {
  borderRadius: "16px",
  border: "1px solid #D0D0CE",
  padding: "14px",
  background: "#ECECE7",
};

const compactInsightHeaderStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "10px",
  alignItems: "center",
  marginBottom: "10px",
  flexWrap: "wrap",
};

const compactInsightMetaLineStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "10px",
  color: "#53565A",
  fontSize: "13px",
  lineHeight: 1.45,
  flexWrap: "wrap",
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

const registerHeadStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1.1fr 2.3fr 1fr 1fr 1fr 1.1fr",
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

const sortableHeaderButtonStyle: CSSProperties = {
  border: "none",
  background: "transparent",
  padding: 0,
  color: "inherit",
  font: "inherit",
  textTransform: "inherit",
  letterSpacing: "inherit",
  cursor: "pointer",
  textAlign: "left",
};

const registerBodyStyle: CSSProperties = {
  overflowY: "visible",
};

const registerRowStyle: CSSProperties = {
  width: "100%",
  textAlign: "left",
  display: "grid",
  gridTemplateColumns: "1.1fr 2.3fr 1fr 1fr 1fr 1.1fr",
  gap: "8px",
  padding: "10px",
  border: "none",
  borderBottom: "1px solid #D0D0CE",
  cursor: "pointer",
  alignItems: "start",
};

const registerTagStyle: CSSProperties = {
  padding: "6px 10px",
  borderRadius: "999px",
  fontSize: "12px",
  fontWeight: 800,
  display: "inline-block",
};

const registerTitleStyle: CSSProperties = {
  fontSize: "15px",
  fontWeight: 800,
  color: "#000000",
  marginBottom: "6px",
  lineHeight: 1.35,
};

const registerDescriptionStyle: CSSProperties = {
  fontSize: "13px",
  color: "#53565A",
  lineHeight: 1.45,
};

const registerMetaStyle: CSSProperties = {
  display: "flex",
  gap: "14px",
  flexWrap: "wrap",
  marginTop: "10px",
  fontSize: "12px",
  color: "#53565A",
};

const registerSimpleTextStyle: CSSProperties = {
  fontSize: "13px",
  color: "#000000",
  fontWeight: 700,
};

const editHeaderStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "10px",
  alignItems: "center",
  flexWrap: "wrap",
  marginBottom: "14px",
};

const detailRecordNumberStyle: CSSProperties = {
  fontSize: "13px",
  fontWeight: 800,
  color: "#53565A",
};

const detailRecordTitleStyle: CSSProperties = {
  margin: "4px 0 0 0",
  fontSize: "20px",
  color: "#000000",
};

const evidenceListStyle: CSSProperties = {
  display: "grid",
  gap: "12px",
  marginTop: "16px",
};

const evidenceItemStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "12px",
  alignItems: "flex-start",
  padding: "14px",
  borderRadius: "12px",
  background: "#ECECE7",
  border: "1px solid #D0D0CE",
};

const evidenceFileNameStyle: CSSProperties = {
  fontWeight: 700,
  color: "#000000",
  wordBreak: "break-word",
};

const evidenceMetaTextStyle: CSSProperties = {
  fontSize: "12px",
  color: "#53565A",
  marginTop: "4px",
  lineHeight: 1.45,
};

const evidenceNoteStyle: CSSProperties = {
  fontSize: "12px",
  color: "#53565A",
  marginTop: "6px",
};

const actionButtonsWrapStyle: CSSProperties = {
  display: "flex",
  gap: "8px",
  flexWrap: "wrap",
};

const badgeStyle: CSSProperties = {
  padding: "5px 10px",
  borderRadius: "999px",
  fontSize: "12px",
  fontWeight: 700,
  display: "inline-block",
  whiteSpace: "nowrap",
};
export default function NcrCapaPage() {
  return (
    <Suspense fallback={<main style={{ padding: "24px" }}>Loading NCR...</main>}>
      <NcrCapaPageContent />
    </Suspense>
  );
}
