import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { exportRgb } from "./exportTheme";
import { isEmbeddableImage, type ClientReportFile, type ClientReportModel } from "./clientReport";
import { printable } from "./observationReportPdf";

export type ClientReportPdfImage = { dataUrl: string; width: number; height: number };

export type ClientReportPdfOptions = {
  // Enshore logo as a data URL. The header still renders without it.
  logo?: string;
  // The "observation to corrective actions" picture, from clientReportDiagram.
  diagram?: ClientReportPdfImage | null;
  // Photos keyed by evidence file id, already shrunk.
  images?: Record<string, ClientReportPdfImage>;
  preparedBy?: string;
  issuedOn?: string;
};

const LOGO_RATIO = 2040 / 1020;
const MARGIN = 14;
const GREEN: [number, number, number] = [30, 107, 58];
const GREEN_BG: [number, number, number] = [228, 241, 232];
const AMBER: [number, number, number] = [138, 90, 0];
const AMBER_BG: [number, number, number] = [255, 241, 204];
const TINT: [number, number, number] = [238, 247, 248];
const RED_BG: [number, number, number] = [253, 227, 223];

export function createClientReportPdf(model: ClientReportModel, options: ClientReportPdfOptions = {}) {
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - MARGIN * 2;
  const bottomLimit = pageHeight - 18;
  const issuedOn = options.issuedOn || new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
  const images = options.images || {};
  let y = 0;

  const setText = (size: number, bold = false, colour: readonly number[] = exportRgb.ink) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    pdf.setTextColor(colour[0], colour[1], colour[2]);
  };

  function drawLogo(height: number) {
    if (options.logo) {
      const format = options.logo.startsWith("data:image/png") ? "PNG" : "JPEG";
      try {
        pdf.addImage(options.logo, format, MARGIN, 8, height * LOGO_RATIO, height);
        return;
      } catch {
        // fall through to the text mark
      }
    }
    setText(12, true, exportRgb.brand);
    pdf.text("ENSHORE", MARGIN, 8 + height * 0.6);
  }

  function header(title: string, sub: string, logoHeight: number) {
    drawLogo(logoHeight);
    setText(13, true, exportRgb.brand);
    pdf.text(printable(title), pageWidth - MARGIN, 14, { align: "right" });
    setText(8, false, exportRgb.muted);
    pdf.text(printable(sub), pageWidth - MARGIN, 19, { align: "right" });
    pdf.setDrawColor(...exportRgb.brand);
    pdf.setLineWidth(0.9);
    pdf.line(MARGIN, 8 + logoHeight + 3, pageWidth - MARGIN, 8 + logoHeight + 3);
    y = 8 + logoHeight + 9;
  }

  function newPage(title: string, sub: string) {
    pdf.addPage();
    header(title, sub, 12);
  }

  function ensure(height: number, title = `${model.reference} - continued`, sub = model.title) {
    if (y + height <= bottomLimit) return;
    newPage(title, sub);
  }

  function heading(number: string, text: string) {
    ensure(16);
    setText(11, true, exportRgb.brand);
    pdf.text(`${number}  ${text}`, MARGIN, y);
    pdf.setDrawColor(...exportRgb.brand);
    pdf.setLineWidth(0.5);
    pdf.line(MARGIN, y + 1.8, pageWidth - MARGIN, y + 1.8);
    y += 7.5;
  }

  function smallHeading(text: string, x = MARGIN) {
    setText(7.5, true, exportRgb.brand);
    pdf.text(text.toUpperCase(), x, y, { charSpace: 0.3 });
  }

  // Text that runs across pages a line at a time, so a long observation is never cut off.
  function paragraph(text: string, size = 9.5, colour: readonly number[] = exportRgb.ink, x = MARGIN, width = contentWidth) {
    const lineHeight = size * 0.5;
    setText(size, false, colour);
    const lines = pdf.splitTextToSize(printable(text) || "-", width) as string[];
    lines.forEach((line) => {
      ensure(lineHeight + 1);
      setText(size, false, colour);
      pdf.text(line, x, y);
      y += lineHeight;
    });
    y += 1.5;
  }

  function chip(text: string, x: number, baseline: number, fill: readonly number[], ink: readonly number[]) {
    setText(7.5, true, ink);
    const width = pdf.getTextWidth(text) + 5;
    pdf.setFillColor(fill[0], fill[1], fill[2]);
    pdf.roundedRect(x, baseline - 3.6, width, 5.2, 2.6, 2.6, "F");
    pdf.text(text, x + 2.5, baseline);
    return width;
  }

  // ---------- Page 1: summary ----------
  header("Observation & Corrective Action Report", `${model.reference}  |  ${printable(model.project)}  |  Issued ${issuedOn}`, 15);

  pdf.setFillColor(...exportRgb.danger);
  pdf.roundedRect(MARGIN, y, contentWidth, 8, 1.5, 1.5, "F");
  setText(8, true, exportRgb.white);
  pdf.text(`SAFETY OBSERVATION  |  ${printable(model.type).toUpperCase()}`, MARGIN + 4, y + 5.2, { charSpace: 0.3 });
  setText(8, true, exportRgb.white);
  pdf.text(printable(model.risk), pageWidth - MARGIN - 4, y + 5.2, { align: "right" });
  y += 15;

  setText(18, true, exportRgb.ink);
  const titleLines = pdf.splitTextToSize(printable(model.title), contentWidth) as string[];
  pdf.text(titleLines, MARGIN, y);
  y += titleLines.length * 7.6;
  setText(8.5, false, exportRgb.muted);
  const sub = [model.location, model.vesselWorksite, model.observedOn, `Reported by ${model.reportedBy}`].filter((part) => part && part !== "-").join("  |  ");
  const subLines = pdf.splitTextToSize(printable(sub), contentWidth) as string[];
  pdf.text(subLines, MARGIN, y);
  y += subLines.length * 4 + 4;

  // Four boxes: type, risk, actions closed, report status
  const boxGap = 3;
  const boxWidth = (contentWidth - boxGap * 3) / 4;
  const boxes: Array<{ label: string; value: string; hot?: boolean; ok?: boolean }> = [
    { label: "Type", value: model.type },
    { label: "Risk / attention", value: model.risk, hot: model.riskIsHigh },
    { label: "Actions closed", value: model.total ? `${model.closedCount} of ${model.total}` : "None linked", ok: model.stage === "final" },
    { label: "Report status", value: model.stageLabel, ok: model.stage === "final" },
  ];
  boxes.forEach((box, index) => {
    const x = MARGIN + index * (boxWidth + boxGap);
    if (box.hot) pdf.setFillColor(...RED_BG);
    else pdf.setFillColor(255, 255, 255);
    const edge = box.hot ? [241, 185, 179] : exportRgb.border;
    pdf.setDrawColor(edge[0], edge[1], edge[2]);
    pdf.setLineWidth(0.3);
    pdf.roundedRect(x, y, boxWidth, 15, 2, 2, box.hot ? "FD" : "S");
    setText(6.5, true, exportRgb.muted);
    pdf.text(box.label.toUpperCase(), x + 3, y + 5, { charSpace: 0.25 });
    setText(10.5, true, box.hot ? ([179, 32, 15] as const) : box.ok ? GREEN : exportRgb.ink);
    const valueLines = pdf.splitTextToSize(printable(box.value), boxWidth - 6) as string[];
    pdf.text(valueLines[0] || "", x + 3, y + 11.2);
  });
  y += 22;

  setText(8, true, exportRgb.brand);
  pdf.text("FROM OBSERVATION TO CORRECTIVE ACTIONS", MARGIN, y, { charSpace: 0.3 });
  y += 4;
  if (options.diagram) {
    const drawWidth = contentWidth;
    const drawHeight = Math.min((options.diagram.height / options.diagram.width) * drawWidth, 92);
    const fitWidth = (options.diagram.width / options.diagram.height) * drawHeight;
    ensure(drawHeight + 6);
    pdf.setDrawColor(...exportRgb.border);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(MARGIN, y, contentWidth, drawHeight + 6, 2, 2, "S");
    try {
      pdf.addImage(options.diagram.dataUrl, "PNG", MARGIN + (contentWidth - Math.min(fitWidth, drawWidth - 6)) / 2, y + 3, Math.min(fitWidth, drawWidth - 6), drawHeight);
    } catch {
      // the table on page 3 still lists every action
    }
    y += drawHeight + 12;
  } else {
    setText(9, false, exportRgb.muted);
    pdf.text(printable(model.progressText), MARGIN, y + 4);
    y += 10;
  }

  // What we saw / what we did, side by side
  const colWidth = (contentWidth - 8) / 2;
  const colTop = y;
  const columnLines = (text: string) => {
    setText(9, false, exportRgb.ink);
    return pdf.splitTextToSize(printable(text) || "-", colWidth) as string[];
  };
  const seenLines = columnLines(model.summaryWhatWeSaw);
  const didLines = columnLines(model.summaryWhatWeDid);
  const colHeight = Math.max(seenLines.length, didLines.length) * 4.5 + 7;
  ensure(colHeight + 4);
  const top = y === colTop ? colTop : y;
  setText(7.5, true, exportRgb.brand);
  pdf.text("WHAT WE SAW", MARGIN, top, { charSpace: 0.3 });
  pdf.text("WHAT WE DID STRAIGHT AWAY", MARGIN + colWidth + 8, top, { charSpace: 0.3 });
  setText(9, false, exportRgb.ink);
  pdf.text(seenLines, MARGIN, top + 5);
  pdf.text(didLines, MARGIN + colWidth + 8, top + 5);
  y = top + colHeight + 3;

  if (model.keyMessage) {
    const keyLines = pdf.splitTextToSize(printable(model.keyMessage), contentWidth - 20) as string[];
    const keyHeight = keyLines.length * 4.6 + 10;
    ensure(keyHeight + 2);
    pdf.setFillColor(...TINT);
    pdf.roundedRect(MARGIN, y, contentWidth, keyHeight, 2, 2, "F");
    pdf.setFillColor(...exportRgb.brand);
    pdf.circle(MARGIN + 6.5, y + keyHeight / 2, 3.2, "F");
    setText(10, true, exportRgb.white);
    pdf.text("!", MARGIN + 6.5, y + keyHeight / 2 + 1.5, { align: "center" });
    setText(7, true, exportRgb.brand);
    pdf.text("KEY MESSAGE", MARGIN + 13, y + 5, { charSpace: 0.3 });
    setText(9.5, false, exportRgb.ink);
    pdf.text(keyLines, MARGIN + 13, y + 10);
    y += keyHeight + 4;
  }

  // ---------- Page 2: observation detail ----------
  newPage(`${model.reference} - Observation detail`, printable(model.project));
  heading("1", "Record details");
  const facts: Array<[string, string]> = [
    ["Observation ref", model.reference],
    ["Type", model.type],
    ["Risk / attention", model.risk],
    ["Project", model.project],
    ["Vessel / worksite", model.vesselWorksite],
    ["Location", model.location],
    ["Date of observation", model.observedOn],
    ["Reported by", model.reportedBy],
    ["Logged in IMS", model.loggedOn],
  ];
  const factWidth = contentWidth / 3;
  facts.forEach(([label, value], index) => {
    const column = index % 3;
    if (column === 0 && index > 0) y += 12;
    const x = MARGIN + column * factWidth;
    setText(6.5, true, exportRgb.muted);
    pdf.text(label.toUpperCase(), x, y, { charSpace: 0.25 });
    setText(9, true, exportRgb.ink);
    const lines = pdf.splitTextToSize(printable(value) || "-", factWidth - 5) as string[];
    pdf.text(lines.slice(0, 2), x, y + 4.4);
    pdf.setDrawColor(...exportRgb.border);
    pdf.setLineWidth(0.15);
    pdf.line(x, y + 9, x + factWidth - 4, y + 9);
  });
  y += 20;

  heading("2", "What was observed");
  paragraph(model.description);
  y += 3;

  heading("3", "Immediate action taken");
  if (model.immediateActions.length) {
    model.immediateActions.forEach((step, index) => {
      const lines = pdf.splitTextToSize(printable(step), contentWidth - 8) as string[];
      ensure(lines.length * 4.7 + 2);
      setText(9.5, true, exportRgb.brand);
      pdf.text(`${index + 1}.`, MARGIN, y);
      setText(9.5, false, exportRgb.ink);
      lines.forEach((line) => {
        pdf.text(line, MARGIN + 7, y);
        y += 4.7;
      });
      y += 1.2;
    });
  } else {
    paragraph("No immediate action was recorded.", 9.5, exportRgb.muted);
  }

  // ---------- Page 3: actions, evidence, sign-off ----------
  newPage(`${model.reference} - Corrective actions`, model.progressText);
  heading("4", "Corrective action register");
  if (model.actions.length) {
    autoTable(pdf, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, top: 22, bottom: 20 },
      theme: "grid",
      rowPageBreak: "avoid",
      head: [["Ref", "Action and close-out", "Owner", "Due", "Priority", "Status"]],
      body: model.actions.map((row) => [
        printable(row.reference),
        [printable(row.title), printable(row.description) && printable(row.description) !== printable(row.title) ? printable(row.description) : "", row.closeOut ? `Closed out: ${printable(row.closeOut)}` : ""].filter(Boolean).join("\n"),
        printable(row.owner),
        row.dueDate,
        printable(row.priority),
        row.status,
      ]),
      styles: { font: "helvetica", fontSize: 8.2, cellPadding: 2.2, textColor: [...exportRgb.ink], lineColor: [...exportRgb.border], lineWidth: 0.15, valign: "top", overflow: "linebreak" },
      headStyles: { fillColor: [...exportRgb.brand], textColor: [...exportRgb.white], fontStyle: "bold", fontSize: 7.5 },
      columnStyles: { 0: { cellWidth: 19, fontStyle: "bold", textColor: [...exportRgb.brand] }, 1: { cellWidth: "auto" }, 2: { cellWidth: 28 }, 3: { cellWidth: 22 }, 4: { cellWidth: 17 }, 5: { cellWidth: 20, fontStyle: "bold" } },
      didParseCell: (data) => {
        if (data.section !== "body") return;
        if (data.column.index === 5) {
          const closed = String(data.cell.raw) === "Closed";
          data.cell.styles.fillColor = closed ? [...GREEN_BG] : [...AMBER_BG];
          data.cell.styles.textColor = closed ? [...GREEN] : [...AMBER];
        }
        if (data.column.index === 4 && String(data.cell.raw).toLowerCase() === "high") {
          data.cell.styles.textColor = [179, 32, 15];
          data.cell.styles.fontStyle = "bold";
        }
        if (data.column.index === 1 && data.cell.raw) {
          const text = String(data.cell.raw);
          // the action title is the first line; the rest is lighter detail
          data.cell.text = text.split("\n");
        }
      },
    });
    y = ((pdf as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 6;
  } else {
    paragraph("No corrective actions are linked to this observation.", 9.5, exportRgb.muted);
  }

  ensure(14);
  pdf.setFillColor(...(model.stage === "final" ? GREEN_BG : AMBER_BG));
  pdf.roundedRect(MARGIN, y, contentWidth, 9, 2, 2, "F");
  setText(9, true, model.stage === "final" ? GREEN : AMBER);
  pdf.text(printable(model.stageNote), MARGIN + 4, y + 5.8);
  y += 15;

  heading("5", "Evidence");
  const evidenceGroups: Array<{ label: string; files: ClientReportFile[]; note?: string }> = [];
  if (model.observationFiles.length) evidenceGroups.push({ label: `${model.reference} observation`, files: model.observationFiles });
  model.actions.forEach((row) => {
    if (row.files.length) evidenceGroups.push({ label: `${row.reference} ${row.title}`, files: row.files });
    else if (row.noEvidence) evidenceGroups.push({ label: `${row.reference} ${row.title}`, files: [], note: "Closed with no evidence attached." });
  });
  if (!evidenceGroups.length) {
    paragraph("No files are attached to this observation or its actions.", 9, exportRgb.muted);
  }
  evidenceGroups.forEach((group) => {
    ensure(12);
    setText(9, true, exportRgb.ink);
    pdf.text(printable(group.label), MARGIN, y);
    y += 5;
    if (group.note) {
      paragraph(group.note, 8.5, exportRgb.muted);
      return;
    }
    const pictures = group.files.filter((file) => isEmbeddableImage(file) && images[file.id]);
    const others = group.files.filter((file) => !pictures.includes(file));
    const cell = (contentWidth - 6) / 2;
    for (let start = 0; start < pictures.length; start += 2) {
      const row = pictures.slice(start, start + 2);
      const heights = row.map((file) => Math.min((images[file.id].height / images[file.id].width) * cell, 62));
      const rowHeight = Math.max(...heights) + 6;
      ensure(rowHeight);
      row.forEach((file, index) => {
        const image = images[file.id];
        const drawHeight = heights[index];
        const drawWidth = Math.min((image.width / image.height) * drawHeight, cell);
        const x = MARGIN + index * (cell + 6);
        pdf.setDrawColor(...exportRgb.border);
        pdf.setLineWidth(0.2);
        pdf.rect(x, y, drawWidth, drawHeight, "S");
        try {
          pdf.addImage(image.dataUrl, "JPEG", x, y, drawWidth, drawHeight);
        } catch {
          // a photo that cannot be drawn is skipped
        }
        setText(7, false, exportRgb.muted);
        pdf.text(printable(file.file_name), x, y + drawHeight + 3.6, { maxWidth: cell });
      });
      y += rowHeight + 2;
    }
    others.forEach((file) => {
      paragraph(`File: ${file.file_name} (listed only, not shown in this report)`, 8.5, exportRgb.muted);
    });
    y += 2;
  });

  ensure(34);
  heading("6", "Sign-off");
  const signWidth = (contentWidth - 12) / 3;
  const signs: Array<[string, string]> = [
    [options.preparedBy || "", "Prepared by, HSE"],
    ["", "Reviewed by, Enshore Quality"],
    ["", "Client acknowledgement"],
  ];
  y += 10;
  signs.forEach(([name, role], index) => {
    const x = MARGIN + index * (signWidth + 6);
    pdf.setDrawColor(...exportRgb.ink);
    pdf.setLineWidth(0.4);
    pdf.line(x, y, x + signWidth, y);
    if (name) {
      setText(9, true, exportRgb.ink);
      pdf.text(printable(name), x, y + 4.6);
      setText(7.5, false, exportRgb.muted);
      pdf.text(role, x, y + 9);
    } else {
      setText(7.5, false, exportRgb.muted);
      pdf.text(role, x, y + 4.6);
    }
  });

  // Footer on every page
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    pdf.setPage(page);
    pdf.setDrawColor(...exportRgb.border);
    pdf.setLineWidth(0.25);
    pdf.line(MARGIN, pageHeight - 12, pageWidth - MARGIN, pageHeight - 12);
    setText(7.5, false, exportRgb.muted);
    pdf.text(`Enshore Subsea  |  HSE Management  |  ${model.reference}  |  ${model.stageLabel} report`, MARGIN, pageHeight - 7.5);
    pdf.text(`Page ${page} of ${pages}`, pageWidth - MARGIN, pageHeight - 7.5, { align: "right" });
  }
  return pdf;
}
