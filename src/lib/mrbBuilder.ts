// Builds the MRB (manufacturing record book) from Inspection Records: one PDF with a cover, a clickable index, a front sheet for every
// NOI and then the NOI's actual documents, in NOI number order, each document page stamped with its MRB page number.
//
// The front sheets state facts only (what was inspected, which documents are filed, where). They never state a result such as
// "accepted", because the records themselves are the evidence for that.
//
// Nothing is left out. ZIP files are opened and everything inside is filed under the NOI. PDF files and images become pages. Any
// other file (Word, Excel...) gets a slip sheet at its place in the book and the file itself is embedded in the PDF as an
// attachment; the same files are also returned as a companion ZIP for viewers that cannot open PDF attachments.
// Only a file that cannot be fetched from storage at all is listed on the last page.

import { PDFDocument, PDFHexString, PDFName, PDFNumber, StandardFonts, degrees, rgb, type PDFPage } from "pdf-lib";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { splitNoiList } from "./inspectionNoi";
import { unzipSync, zipSync } from "fflate";

export type MrbPoint = { id: string; section_number: string; activity_description: string; intervention_type: string; noi_number?: string | null };
export type MrbFile = { id: string; file_name: string; file_path: string; file_size: number | null; uploaded_at: string; noi_numbers?: string | null };
export type MrbRecord = {
  id: string;
  noi_number: string;
  noi_description: string | null;
  point_snapshots: MrbPoint[];
  notes: string | null;
  uploaded_by_name: string | null;
  created_at: string;
  inspection_record_files: MrbFile[];
};
// For each point id: the ITP it comes from and its supplier.
export type MrbPointContext = Map<string, { itp: string; supplier: string }>;

export type MrbOptions = {
  projectLabel: string;
  records: MrbRecord[];
  context: MrbPointContext;
  issuedBy: string;
  issuedOn?: Date;
  only?: string[]; // exactly these NOIs (any mix, e.g. 005, 008, 011). When given, from and to are ignored.
  from?: string; // first NOI to include (inclusive), empty for all
  to?: string; // last NOI to include (inclusive), empty for all
  includeEmpty?: boolean; // give an NOI with no files a front sheet anyway
  loadFile: (path: string) => Promise<Uint8Array>;
  // Turns WebP, GIF or BMP into PNG bytes (browsers can; if absent such images are attached instead).
  convertImage?: (bytes: Uint8Array, ext: string) => Promise<Uint8Array | null>;
  onProgress?: (text: string) => void;
};

export type MrbResult = {
  bytes: Uint8Array;
  fileName: string;
  pages: number;
  nois: number;
  documents: number; // documents shown as pages
  attached: number; // documents embedded as attachments (Word, Excel...)
  fromZips: number; // documents that came out of ZIP files
  attachmentsZip: Uint8Array | null; // the attached files again, in NOI folders
  attachmentsZipName: string;
  missing: string[]; // files that could not be fetched from storage
  empty: string[]; // NOIs left out because they have no files
};

type Kind = "pdf" | "image" | "attached" | "missing";
type Doc = { file: MrbFile; label: string; kind: Kind; bytes?: Uint8Array; pdf?: PDFDocument; image?: { bytes: Uint8Array; png: boolean }; pages: number; start: number; fromZip?: string; attachName?: string };
type Cross = { noi: string; label: string; home: string };
type Section = { noi: string; suppliers: Set<string>; itps: Set<string>; points: MrbPoint[]; records: MrbRecord[]; docs: Doc[]; cross: Cross[]; front: number; frontPages: number; start: number; end: number };

const TEAL: [number, number, number] = [0, 86, 112];
const INK: [number, number, number] = [83, 86, 90];
const GREY: [number, number, number] = [236, 236, 231];
const LINE: [number, number, number] = [208, 208, 206];
const MM = 72 / 25.4;

// jsPDF's built-in fonts only draw Latin-1 text.
const safe = (text: unknown) => String(text ?? "").replace(/[^\x20-\x7E -ÿ]/g, "?");
const numeric = (noi: string) => { const match = /\d+/.exec(noi); return match ? parseInt(match[0], 10) : Number.MAX_SAFE_INTEGER; };
const byNoi = (a: string, b: string) => numeric(a) - numeric(b) || a.localeCompare(b);
const noiLabel = (noi: string) => `NOI-${noi}`;
const TYPE_NAMES: Record<string, string> = { W: "Witness", H: "Hold", R: "Review", A: "Approval", M: "Monitor" };
const typeText = (code: string) => String(code || "").split("/").map((letter) => TYPE_NAMES[letter] || letter).join(" / ");
const ext = (name: string) => (/\.([A-Za-z0-9]+)$/.exec(name.trim())?.[1] || "").toLowerCase();
const dateText = (iso: string | Date) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const pageRange = (a: number, b: number) => (a === b ? `${a}` : `${a}-${b}`);

type Link = { page: number; x: number; y: number; w: number; h: number; target: number };
type Part = { bytes: Uint8Array; pages: number; links: Link[] };
const bytesOf = (doc: jsPDF) => new Uint8Array(doc.output("arraybuffer") as ArrayBuffer);

// ------------------------------------------------------------------ grouping

function groupByNoi(options: MrbOptions) {
  const sections = new Map<string, Section>();
  const get = (noi: string) => {
    let section = sections.get(noi);
    if (!section) { section = { noi, suppliers: new Set(), itps: new Set(), points: [], records: [], docs: [], cross: [], front: 0, frontPages: 1, start: 0, end: 0 }; sections.set(noi, section); }
    return section;
  };
  const only = options.only && options.only.length ? new Set(options.only.map((n) => n.replace(/^NOI-?/i, "").trim())) : null;
  const inRange = (noi: string) => {
    if (only) return only.has(noi);
    const from = options.from ? numeric(options.from) : -Infinity;
    const to = options.to ? numeric(options.to) : Infinity;
    return numeric(noi) >= from && numeric(noi) <= to;
  };

  for (const record of options.records) {
    const all = splitNoiList(record.noi_number);
    const nois = all.filter(inRange);
    if (!nois.length) continue;
    for (const noi of nois) {
      const section = get(noi);
      if (!section.records.includes(record)) section.records.push(record);
      for (const point of Array.isArray(record.point_snapshots) ? record.point_snapshots : []) {
        const pointNoi = splitNoiList(point?.noi_number)[0];
        if (pointNoi ? pointNoi !== noi : all.length > 1) continue;
        const key = `${point.section_number}|${point.activity_description}|${point.intervention_type}`;
        if (!section.points.some((p) => `${p.section_number}|${p.activity_description}|${p.intervention_type}` === key)) section.points.push(point);
        const info = options.context.get(String(point.id));
        if (info?.supplier) section.suppliers.add(info.supplier);
        if (info?.itp) section.itps.add(info.itp);
      }
    }
    // A file belongs to the NOIs it is tagged for (or all of the record's NOIs). It is filed once, under the lowest of them,
    // and the others point to it, so the same pages are never repeated.
    for (const file of record.inspection_record_files || []) {
      const tagged = splitNoiList(file.noi_numbers);
      const applies = (tagged.length ? all.filter((noi) => tagged.includes(noi)) : all).filter(inRange).sort(byNoi);
      if (!applies.length) continue;
      const home = applies[0];
      get(home).docs.push({ file, label: file.file_name, kind: "attached", pages: 1, start: 0 });
      for (const other of applies.slice(1)) get(other).cross.push({ noi: other, label: file.file_name, home });
    }
  }
  const list = [...sections.values()].sort((a, b) => byNoi(a.noi, b.noi));
  for (const section of list) {
    section.points.sort((a, b) => a.section_number.localeCompare(b.section_number, undefined, { numeric: true }) || a.activity_description.localeCompare(b.activity_description));
    section.docs.sort((a, b) => String(a.file.uploaded_at).localeCompare(String(b.file.uploaded_at)) || a.label.localeCompare(b.label));
  }
  return list;
}

// ------------------------------------------------------------------ the documents themselves

const NATIVE_IMAGES = new Set(["png", "jpg", "jpeg"]);
const CONVERT_IMAGES = new Set(["webp", "gif", "bmp"]);
const JUNK = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini|~\$)/i;

// Decides what a file becomes: pages (PDF, image) or an attachment (everything else, and anything that cannot be opened).
async function classify(doc: Doc, bytes: Uint8Array, options: MrbOptions) {
  const kind = ext(doc.label);
  doc.bytes = bytes;
  doc.pages = 1;
  if (kind === "pdf") {
    try {
      const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
      if (pdf.getPageCount() > 0) { doc.kind = "pdf"; doc.pdf = pdf; doc.pages = pdf.getPageCount(); return; }
    } catch { /* attached as received below */ }
    doc.kind = "attached"; return;
  }
  let png: Uint8Array | null = null;
  if (CONVERT_IMAGES.has(kind) && options.convertImage) png = await options.convertImage(bytes, kind).catch(() => null);
  if (NATIVE_IMAGES.has(kind) || png) {
    const use = png || bytes; const isPng = png ? true : kind === "png";
    try {
      const probe = await PDFDocument.create();
      if (isPng) await probe.embedPng(use); else await probe.embedJpg(use);
      doc.kind = "image"; doc.image = { bytes: use, png: isPng }; return;
    } catch { /* attached as received below */ }
  }
  doc.kind = "attached";
}

// Opens a ZIP and returns its files as documents (nested ZIPs too). Null means it is not a readable ZIP, so it is attached as it is.
function openZip(doc: Doc, bytes: Uint8Array, depth: number): Doc[] | null {
  let entries: Record<string, Uint8Array>;
  try { entries = unzipSync(bytes); } catch { return null; }
  const names = Object.keys(entries).filter((name) => !name.endsWith("/") && !JUNK.test(name)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!names.length) return null;
  const root = doc.fromZip || doc.label;
  const result: Doc[] = [];
  for (const name of names) {
    const data = entries[name];
    const child: Doc = {
      file: { ...doc.file, id: `${doc.file.id}:${name}`, file_name: name, file_size: data.length },
      label: `${root} / ${name}`, kind: "attached", pages: 1, start: 0, fromZip: root, bytes: data,
    };
    if (ext(name) === "zip" && depth < 3) {
      const inner = openZip(child, data, depth + 1);
      if (inner) { result.push(...inner); continue; }
    }
    result.push(child);
  }
  return result;
}

async function readDocuments(sections: Section[], options: MrbOptions) {
  const missing: string[] = [];
  let done = 0; let fromZips = 0;
  const total = sections.reduce((sum, section) => sum + section.docs.length, 0);
  for (const section of sections) {
    const next: Doc[] = [];
    for (const doc of section.docs) {
      done += 1;
      options.onProgress?.(`Reading documents (${done} of ${total}): ${doc.label}`);
      let bytes: Uint8Array;
      try { bytes = await options.loadFile(doc.file.file_path); } catch { doc.kind = "missing"; doc.pages = 0; missing.push(`${noiLabel(section.noi)}: ${doc.label}`); next.push(doc); continue; }
      if (ext(doc.label) === "zip") {
        options.onProgress?.(`Opening ${doc.label}...`);
        const opened = openZip(doc, bytes, 1);
        if (opened) {
          for (const child of opened) { await classify(child, child.bytes as Uint8Array, options); next.push(child); }
          fromZips += opened.length;
          continue;
        }
      }
      await classify(doc, bytes, options);
      next.push(doc);
    }
    section.docs = next;
  }
  return { missing, fromZips };
}

// ------------------------------------------------------------------ front matter (jsPDF)

type Plan = { total: number; indexStart: number; indexPages: number; notIncludedStart: number; notIncludedPages: number };

function newDoc() { return new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" }); }
function band(doc: jsPDF, project: string, right: string) {
  const width = doc.internal.pageSize.getWidth();
  doc.setFillColor(...TEAL);
  doc.rect(0, 0, width, 14, "F");
  doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(255, 255, 255);
  doc.text(safe(`${project} | Manufacturing Record Book`), 14, 9);
  doc.text(safe(right), width - 14, 9, { align: "right" });
}
function footer(doc: jsPDF, label: string, page: number, total: number) {
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  doc.setDrawColor(...LINE); doc.line(14, height - 12, width - 14, height - 12);
  doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...INK);
  doc.text(safe(label), 14, height - 7);
  doc.text(`MRB page ${page} of ${total}`, width - 14, height - 7, { align: "right" });
}

function buildCover(options: MrbOptions, sections: Section[], total: number): Part {
  const doc = newDoc();
  const width = doc.internal.pageSize.getWidth();
  doc.setFillColor(...TEAL); doc.rect(0, 0, width, 40, "F");
  doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(255, 255, 255);
  doc.text("ENSHORE SUBSEA", 14, 22);
  doc.setTextColor(...TEAL); doc.setFontSize(28);
  doc.text("Manufacturing Record Book", 14, 78);
  doc.setFontSize(16); doc.setTextColor(...INK);
  doc.text(safe(options.projectLabel), 14, 90);

  const suppliers = [...new Set(sections.flatMap((s) => [...s.suppliers]))].sort();
  const first = sections[0]?.noi; const last = sections[sections.length - 1]?.noi;
  const rows: Array<[string, string]> = [
    ["Project", options.projectLabel],
    ["Inspections covered", first && last ? (first === last ? noiLabel(first) : `${noiLabel(first)} to ${noiLabel(last)}`) : "-"],
    ["Suppliers", suppliers.join(", ") || "-"],
    ["Issued", dateText(options.issuedOn || new Date())],
    ["Issued by", options.issuedBy || "-"],
    ["Pages", String(total)],
  ];
  autoTable(doc, {
    startY: 110, body: rows.map(([k, v]) => [safe(k), safe(v)]), theme: "plain", margin: { left: 14, right: 14 },
    styles: { fontSize: 10, cellPadding: { top: 2.2, bottom: 2.2, left: 0, right: 4 }, textColor: INK },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 48, textColor: TEAL } },
  });
  footer(doc, "Controlled record. Documents are reproduced as filed in the IMS.", 1, total);
  return { bytes: bytesOf(doc), pages: doc.getNumberOfPages(), links: [] };
}

function buildIndex(options: MrbOptions, sections: Section[], plan: Plan, front: Section[]): Part {
  const doc = newDoc();
  const links: Link[] = [];
  const body: string[][] = [];
  const targets: Array<number | null> = [];
  const kinds: Array<"noi" | "line"> = [];
  for (const section of front) {
    const suppliers = [...section.suppliers].join(", ");
    const title = section.records.map((r) => (r.noi_description || "").trim()).find(Boolean) || "";
    body.push([noiLabel(section.noi), safe([title, suppliers].filter(Boolean).join(" | ")), pageRange(section.front, section.end)]); targets.push(section.front); kinds.push("noi");
    for (const point of section.points) {
      body.push([safe(point.section_number ? `  ${point.section_number}` : "  Manual"), safe(`${point.activity_description} (${typeText(point.intervention_type)})`), String(section.front)]);
      targets.push(section.front); kinds.push("line");
    }
    for (const d of section.docs) {
      const here = d.kind !== "missing";
      body.push(["  Doc", safe(`${d.label}${d.kind === "attached" ? " (attached file)" : d.kind === "missing" ? " (could not be retrieved)" : ""}`), here ? pageRange(d.start, d.start + d.pages - 1) : "-"]);
      targets.push(here ? d.start : plan.notIncludedStart); kinds.push("line");
    }
    for (const c of section.cross) {
      const home = front.find((s) => s.noi === c.home);
      const homeDoc = home?.docs.find((d) => d.label === c.label);
      body.push(["  Doc", safe(`${c.label} (filed under ${noiLabel(c.home)})`), homeDoc && homeDoc.pages ? String(homeDoc.start) : "-"]);
      targets.push(homeDoc && homeDoc.pages ? homeDoc.start : null); kinds.push("line");
    }
  }
  autoTable(doc, {
    head: [["Reference", "Description", "MRB page"]], body, startY: 24, margin: { left: 14, right: 14, top: 22, bottom: 16 },
    theme: "plain", showHead: "everyPage",
    styles: { fontSize: 8.5, cellPadding: 1.8, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.1 } },
    headStyles: { fillColor: GREY, textColor: INK, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 30 }, 2: { cellWidth: 28, halign: "right" } },
    didParseCell: (data) => { if (data.section === "body" && kinds[data.row.index] === "noi") { data.cell.styles.fontStyle = "bold"; data.cell.styles.fillColor = [227, 238, 241]; data.cell.styles.textColor = TEAL; } },
    didDrawCell: (data) => {
      if (data.section !== "body") return;
      const target = targets[data.row.index];
      if (target) links.push({ page: doc.getCurrentPageInfo().pageNumber, x: data.cell.x, y: data.cell.y, w: data.cell.width, h: data.cell.height, target });
    },
    didDrawPage: () => { band(doc, options.projectLabel, "Index"); },
  });
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) { doc.setPage(p); footer(doc, "Index", plan.indexStart + p - 1, plan.total); }
  return { bytes: bytesOf(doc), pages, links };
}

function buildFront(options: MrbOptions, section: Section, plan: Plan, links: Link[]): Part {
  const doc = newDoc();
  const width = doc.internal.pageSize.getWidth();
  band(doc, options.projectLabel, noiLabel(section.noi));
  doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(...TEAL);
  doc.text(safe(noiLabel(section.noi)), 14, 30);

  const created = section.records.map((r) => r.created_at).sort()[0];
  const people = [...new Set(section.records.map((r) => r.uploaded_by_name).filter(Boolean))].join(", ");
  const facts: Array<[string, string]> = [
    ["Supplier", [...section.suppliers].join(", ") || "-"],
    ["ITP", [...section.itps].join(", ") || "-"],
    ["Record filed", created ? `${dateText(created)}${people ? ` by ${people}` : ""}` : "-"],
    ["Documents", section.docs.length || section.cross.length ? `${section.docs.length} filed here${section.cross.length ? `, ${section.cross.length} filed under another NOI` : ""}` : "None filed yet"],
  ];
  const notes = section.records.map((r) => (r.notes || "").trim()).filter(Boolean).join(" / ");
  if (notes) facts.push(["Notes", notes]);
  autoTable(doc, {
    startY: 36, body: facts.map(([k, v]) => [safe(k), safe(v)]), theme: "plain", margin: { left: 14, right: 14 },
    styles: { fontSize: 9.5, cellPadding: { top: 1.6, bottom: 1.6, left: 0, right: 4 }, textColor: INK },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 34, textColor: TEAL } },
  });

  const afterFacts = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 70;
  doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...TEAL);
  doc.text("Inspection points", 14, afterFacts + 9);
  autoTable(doc, {
    startY: afterFacts + 12, margin: { left: 14, right: 14, top: 22, bottom: 16 }, theme: "plain", showHead: "everyPage",
    head: [["Ref", "Activity", "Type"]],
    body: (section.points.length ? section.points : [{ section_number: "", activity_description: "No inspection points recorded", intervention_type: "" } as MrbPoint]).map((p) => [safe(p.section_number || "Manual"), safe(p.activity_description), safe(typeText(p.intervention_type))]),
    styles: { fontSize: 8.8, cellPadding: 1.8, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.1 } },
    headStyles: { fillColor: GREY, textColor: INK, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 22 }, 2: { cellWidth: 34 } },
    didDrawPage: () => { band(doc, options.projectLabel, noiLabel(section.noi)); },
  });

  const afterPoints = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120;
  const height = doc.internal.pageSize.getHeight();
  let y = afterPoints + 9;
  if (y > height - 50) { doc.addPage(); band(doc, options.projectLabel, noiLabel(section.noi)); y = 26; }
  doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...TEAL);
  doc.text("Documents", 14, y);
  const docRows: string[][] = [];
  const docTargets: Array<number | null> = [];
  for (const d of section.docs) {
    const here = d.kind !== "missing";
    docRows.push([safe(`${d.label}${d.kind === "attached" ? " (attached file)" : ""}`), ext(d.label).toUpperCase() || "FILE", here ? pageRange(d.start, d.start + d.pages - 1) : "Not retrieved"]);
    docTargets.push(here ? d.start : plan.notIncludedStart);
  }
  for (const c of section.cross) {
    docRows.push([safe(`${c.label} (filed under ${noiLabel(c.home)})`), ext(c.label).toUpperCase(), "See " + noiLabel(c.home)]);
    docTargets.push(null);
  }
  if (!docRows.length) { docRows.push(["No documents have been filed for this NOI yet.", "", ""]); docTargets.push(null); }
  autoTable(doc, {
    startY: y + 3, head: [["Document", "Format", "MRB page"]], body: docRows, margin: { left: 14, right: 14, top: 22, bottom: 16 }, theme: "plain", showHead: "everyPage",
    styles: { fontSize: 8.8, cellPadding: 1.8, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.1 } },
    headStyles: { fillColor: GREY, textColor: INK, fontStyle: "bold" },
    columnStyles: { 1: { cellWidth: 20 }, 2: { cellWidth: 30, halign: "right" } },
    didDrawCell: (data) => {
      if (data.section !== "body") return;
      const target = docTargets[data.row.index];
      if (target) links.push({ page: doc.getCurrentPageInfo().pageNumber, x: data.cell.x, y: data.cell.y, w: data.cell.width, h: data.cell.height, target });
    },
    didDrawPage: () => { band(doc, options.projectLabel, noiLabel(section.noi)); },
  });
  void width;
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) { doc.setPage(p); footer(doc, `${noiLabel(section.noi)} front sheet`, section.front + p - 1, plan.total); }
  return { bytes: bytesOf(doc), pages, links };
}

function buildNotIncluded(options: MrbOptions, plan: Plan, items: { missing: string[]; empty: string[] }): Part {
  const doc = newDoc();
  band(doc, options.projectLabel, "Not included");
  doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(...TEAL);
  doc.text("Not in this MRB", 14, 30);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...INK);
  doc.text(doc.splitTextToSize("Everything filed in the IMS for these NOIs is in this MRB except what is listed here.", 182), 14, 38);
  let y = 48;
  const section = (title: string, rows: string[]) => {
    if (!rows.length) return;
    autoTable(doc, {
      startY: y, head: [[title]], body: rows.map((r) => [safe(r)]), margin: { left: 14, right: 14, top: 22, bottom: 16 }, theme: "plain",
      styles: { fontSize: 8.8, cellPadding: 1.8, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.1 } }, headStyles: { fillColor: GREY, textColor: INK, fontStyle: "bold" },
      didDrawPage: () => { band(doc, options.projectLabel, "Not included"); },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 8;
  };
  section("Could not be retrieved from storage (check the file in Inspection Records)", items.missing);
  section("NOIs with no documents filed yet", items.empty);
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) { doc.setPage(p); footer(doc, "Not in this MRB", plan.notIncludedStart + p - 1, plan.total); }
  return { bytes: bytesOf(doc), pages, links: [] };
}

// A slip sheet stands in the book for each attached file: what it is, and where the file is held.
function buildSlips(options: MrbOptions, slips: Array<{ doc: Doc; noi: string; attachName: string; zipPath: string }>, plan: Plan): Part {
  const doc = newDoc();
  slips.forEach((slip, i) => {
    if (i > 0) doc.addPage();
    band(doc, options.projectLabel, noiLabel(slip.noi));
    doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(...TEAL);
    doc.text("Document filed as an attachment", 14, 34);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...INK);
    doc.text(doc.splitTextToSize("This document is not a PDF, so it cannot be shown as pages here. The original file is held in this MRB as follows.", 182), 14, 42);
    const size = slip.doc.bytes ? `${(slip.doc.bytes.length / 1024).toFixed(slip.doc.bytes.length > 1048576 ? 0 : 1)} KB` : "-";
    autoTable(doc, {
      startY: 56, theme: "plain", margin: { left: 14, right: 14 },
      body: [
        ["NOI", noiLabel(slip.noi)],
        ["Document", safe(slip.doc.label)],
        ["Format", ext(slip.doc.label).toUpperCase() || "FILE"],
        ["Size", size],
        ["Embedded in this PDF as", safe(slip.attachName)],
        ["Also in the attachments ZIP", safe(slip.zipPath)],
      ],
      styles: { fontSize: 10, cellPadding: { top: 2.2, bottom: 2.2, left: 0, right: 4 }, textColor: INK },
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 52, textColor: TEAL } },
    });
    const y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 110) + 10;
    doc.setFontSize(9.5); doc.setTextColor(...INK);
    doc.text(doc.splitTextToSize("To open it: in Adobe Acrobat, Foxit or Preview choose View > Show/Hide > Navigation Panes > Attachments (the paperclip) and open the file named above. If your PDF viewer does not show attachments, use the same file name in the attachments ZIP that came with this MRB.", 182), 14, y);
    footer(doc, "Attached document", slip.doc.start, plan.total);
  });
  return { bytes: bytesOf(doc), pages: doc.getNumberOfPages(), links: [] };
}

// ------------------------------------------------------------------ assembling

function stamp(page: PDFPage, text: string, font: Awaited<ReturnType<PDFDocument["embedFont"]>>) {
  const size = 7;
  const w = font.widthOfTextAtSize(text, size);
  const { width, height } = page.getSize();
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  // (Xd, Yd) is where the text starts on the page as it is viewed (bottom right); map it back to the page's own coordinates.
  const viewW = angle === 90 || angle === 270 ? height : width;
  const Xd = viewW - 10 - w; const Yd = 8;
  let x = Xd, y = Yd, rotate = 0;
  if (angle === 90) { x = width - Yd; y = Xd; rotate = 90; }
  else if (angle === 180) { x = width - Xd; y = height - Yd; rotate = 180; }
  else if (angle === 270) { x = Yd; y = height - Xd; rotate = 270; }
  page.drawText(text, { x, y, size, font, color: rgb(TEAL[0] / 255, TEAL[1] / 255, TEAL[2] / 255), rotate: degrees(rotate) });
}

function addLinks(pdf: PDFDocument, parts: Array<{ part: Part; firstPage: number }>) {
  const pages = pdf.getPages();
  const ctx = pdf.context;
  for (const { part, firstPage } of parts) {
    for (const link of part.links) {
      const page = pages[firstPage + link.page - 2];
      const target = pages[link.target - 1];
      if (!page || !target) continue;
      const height = page.getSize().height;
      const annotation = ctx.obj({
        Type: "Annot", Subtype: "Link", Border: [0, 0, 0],
        Rect: [link.x * MM, height - (link.y + link.h) * MM, (link.x + link.w) * MM, height - link.y * MM],
        Dest: [target.ref, PDFName.of("Fit")],
      });
      page.node.addAnnot(ctx.register(annotation));
    }
  }
}

type OutlineItem = { title: string; page: number; children?: OutlineItem[] };
function addOutline(pdf: PDFDocument, items: OutlineItem[]) {
  const ctx = pdf.context;
  const pages = pdf.getPages();
  const outlinesRef = ctx.nextRef();
  const build = (list: OutlineItem[], parent: ReturnType<typeof ctx.nextRef>) => {
    const refs = list.map(() => ctx.nextRef());
    list.forEach((item, i) => {
      const dict = ctx.obj({ Title: PDFHexString.fromText(safe(item.title)), Parent: parent, Dest: [pages[item.page - 1].ref, PDFName.of("Fit")] });
      if (i > 0) dict.set(PDFName.of("Prev"), refs[i - 1]);
      if (i < list.length - 1) dict.set(PDFName.of("Next"), refs[i + 1]);
      if (item.children?.length) {
        const child = build(item.children, refs[i]);
        dict.set(PDFName.of("First"), child.first); dict.set(PDFName.of("Last"), child.last); dict.set(PDFName.of("Count"), PDFNumber.of(-child.count));
      }
      ctx.assign(refs[i], dict);
    });
    return { first: refs[0], last: refs[refs.length - 1], count: list.length };
  };
  const top = build(items, outlinesRef);
  ctx.assign(outlinesRef, ctx.obj({ Type: "Outlines", First: top.first, Last: top.last, Count: top.count }));
  pdf.catalog.set(PDFName.of("Outlines"), outlinesRef);
  pdf.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
}

// ------------------------------------------------------------------ the whole build

export async function buildMrb(options: MrbOptions): Promise<MrbResult> {
  options.onProgress?.("Grouping the records by NOI...");
  const all = groupByNoi(options);
  const sections = all.filter((s) => s.docs.length > 0 || s.cross.length > 0 || options.includeEmpty);
  const empty = all.filter((s) => !sections.includes(s)).map((s) => noiLabel(s.noi));
  if (!sections.length) throw new Error("There is nothing to put in the MRB for that range: no NOIs with filed documents.");

  const { missing, fromZips } = await readDocuments(sections, options);
  const merged = sections.reduce((n, s) => n + s.docs.filter((d) => d.kind === "pdf" || d.kind === "image").length, 0);
  const attachedTotal = sections.reduce((n, s) => n + s.docs.filter((d) => d.kind === "attached").length, 0);
  const notIncluded = { missing, empty };
  const hasNotIncluded = missing.length + empty.length > 0;

  // The index and front sheets say which page everything is on, and their own length decides those pages, so lay them out until stable.
  options.onProgress?.("Laying out the index and front sheets...");
  let indexPages = 1;
  let notIncludedPages = hasNotIncluded ? 1 : 0;
  const frontPages = sections.map(() => 1);
  let plan: Plan = { total: 0, indexStart: 2, indexPages, notIncludedStart: 0, notIncludedPages };
  let index!: Part; let fronts!: Part[]; let notPart: Part | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let cursor = 2 + indexPages;
    for (const [i, section] of sections.entries()) {
      section.front = cursor; section.frontPages = frontPages[i]; cursor += frontPages[i];
      for (const d of section.docs) { d.start = cursor; cursor += d.pages; }
      section.start = section.front; section.end = cursor - 1;
    }
    plan = { total: cursor - 1 + notIncludedPages, indexStart: 2, indexPages, notIncludedStart: cursor, notIncludedPages };
    index = buildIndex(options, sections, plan, sections);
    fronts = sections.map((section) => buildFront(options, section, plan, []));
    notPart = hasNotIncluded ? buildNotIncluded(options, plan, notIncluded) : null;
    const stable = index.pages === indexPages && fronts.every((f, i) => f.pages === frontPages[i]) && (notPart?.pages || 0) === notIncludedPages;
    if (stable) break;
    indexPages = index.pages; fronts.forEach((f, i) => { frontPages[i] = f.pages; }); notIncludedPages = notPart?.pages || 0;
  }
  // front sheets collect their own link rectangles while drawing; rebuild once with a links array each
  const frontLinks: Link[][] = sections.map(() => []);
  fronts = sections.map((section, i) => buildFrontWithLinks(options, section, plan, frontLinks[i]));
  const cover = buildCover(options, sections, plan.total);

  options.onProgress?.("Putting the pages together...");
  const out = await PDFDocument.create();
  const font = await out.embedFont(StandardFonts.Helvetica);
  const append = async (bytes: Uint8Array) => {
    const src = await PDFDocument.load(bytes);
    const copied = await out.copyPages(src, src.getPageIndices());
    copied.forEach((p) => out.addPage(p));
  };
  await append(cover.bytes);
  await append(index.bytes);
  const linkParts: Array<{ part: Part; firstPage: number }> = [{ part: index, firstPage: plan.indexStart }];
  const outline: OutlineItem[] = [{ title: "Cover", page: 1 }, { title: "Index", page: plan.indexStart }];

  // Slip sheets for the attached files (numbered now that every page number is fixed).
  const slips: Array<{ doc: Doc; noi: string; attachName: string; zipPath: string }> = [];
  const mimeFor = (name: string) => ({ pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", csv: "text/csv", txt: "text/plain", msg: "application/vnd.ms-outlook", zip: "application/zip" } as Record<string, string>)[ext(name)] || "application/octet-stream";
  for (const section of sections) {
    let seq = 0;
    for (const d of section.docs) {
      if (d.kind !== "attached") continue;
      seq += 1;
      const attachName = `${section.noi}.${seq} ${d.label}`.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();
      d.attachName = attachName;
      slips.push({ doc: d, noi: section.noi, attachName, zipPath: `${noiLabel(section.noi)}/${attachName}` });
    }
  }
  const slipPart = slips.length ? buildSlips(options, slips, plan) : null;
  const slipSource = slipPart ? await PDFDocument.load(slipPart.bytes) : null;
  let slipIndex = 0;

  let n = 0;
  for (const [i, section] of sections.entries()) {
    await append(fronts[i].bytes);
    linkParts.push({ part: { ...fronts[i], links: frontLinks[i] }, firstPage: section.front });
    const children: OutlineItem[] = [{ title: "Front sheet", page: section.front }];
    for (const d of section.docs) {
      if (d.kind === "missing") continue;
      n += 1;
      options.onProgress?.(`Adding documents (${n} of ${merged + attachedTotal}): ${d.label}`);
      const label = `MRB page %PAGE% of ${plan.total} | ${noiLabel(section.noi)}`;
      if (d.kind === "pdf" && d.pdf) {
        const copied = await out.copyPages(d.pdf, d.pdf.getPageIndices());
        copied.forEach((page, k) => { out.addPage(page); stamp(page, label.replace("%PAGE%", String(d.start + k)), font); });
      } else if (d.kind === "image" && d.image) {
        const image = d.image.png ? await out.embedPng(d.image.bytes) : await out.embedJpg(d.image.bytes);
        const page = out.addPage([595.28, 841.89]);
        const scale = Math.min(515 / image.width, 740 / image.height, 1);
        const w = image.width * scale; const h = image.height * scale;
        page.drawImage(image, { x: (595.28 - w) / 2, y: (841.89 - h) / 2 + 6, width: w, height: h });
        stamp(page, label.replace("%PAGE%", String(d.start)), font);
      } else if (d.kind === "attached" && slipSource && d.bytes) {
        const [slipPage] = await out.copyPages(slipSource, [slipIndex]);
        slipIndex += 1;
        out.addPage(slipPage);
        await out.attach(d.bytes, d.attachName || d.label, { mimeType: mimeFor(d.label), description: `${noiLabel(section.noi)} | ${d.label}` });
      }
      children.push({ title: d.kind === "attached" ? `${d.label} (attached)` : d.label, page: d.start });
    }
    outline.push({ title: `${noiLabel(section.noi)}${section.suppliers.size ? ` | ${[...section.suppliers].join(", ")}` : ""}`, page: section.front, children });
  }
  if (notPart) { await append(notPart.bytes); outline.push({ title: "Not in this MRB", page: plan.notIncludedStart }); }

  addLinks(out, linkParts);
  addOutline(out, outline);
  out.setTitle(`${options.projectLabel} - Manufacturing Record Book`);
  out.setAuthor("Enshore Subsea");
  const bytes = await out.save();
  const stampDate = (options.issuedOn || new Date()).toISOString().slice(0, 10);
  const base = options.projectLabel.replace(/[^A-Za-z0-9]+/g, "-");
  let attachmentsZip: Uint8Array | null = null;
  if (slips.length) {
    options.onProgress?.("Packing the attached files into a ZIP...");
    const files: Record<string, [Uint8Array, { level: 0 }]> = {};
    for (const slip of slips) files[slip.zipPath] = [slip.doc.bytes as Uint8Array, { level: 0 }];
    attachmentsZip = zipSync(files);
  }
  return {
    bytes, fileName: `${base}-MRB-${stampDate}.pdf`, pages: out.getPageCount(),
    nois: sections.length, documents: merged, attached: attachedTotal, fromZips,
    attachmentsZip, attachmentsZipName: `${base}-MRB-attachments-${stampDate}.zip`, missing, empty,
  };
}

// buildFront collects links into the array it is given.
function buildFrontWithLinks(options: MrbOptions, section: Section, plan: Plan, links: Link[]) {
  return buildFront(options, section, plan, links);
}
