import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { exportColours, exportTypography } from "./exportTheme";
import { isEmbeddableImage, type ClientReportFile, type ClientReportModel } from "./clientReport";

export type ClientReportWordImage = { bytes: Uint8Array; width: number; height: number };
export type ClientReportWordDiagram = { bytes: Uint8Array; width: number; height: number };

export type ClientReportWordOptions = {
  logo?: { bytes: Uint8Array; type: "png" | "jpg" } | null;
  diagram?: ClientReportWordDiagram | null;
  images?: Record<string, ClientReportWordImage>;
  preparedBy?: string;
  issuedOn?: string;
};

const FONT = exportTypography.wordFont;
const PAGE_WIDTH = 9638; // A4 with 20 mm margins, in twentieths of a point
const GREEN = "1E6B3A";
const GREEN_BG = "E4F1E8";
const AMBER = "8A5A00";
const AMBER_BG = "FFF1CC";

function run(text: string, options: { bold?: boolean; size?: number; color?: string; italics?: boolean } = {}) {
  return new TextRun({ text, font: FONT, bold: options.bold, italics: options.italics, size: options.size ?? 21, color: options.color ?? exportColours.ink });
}

// One Paragraph per line: Word does not turn "\n" inside a run into a line break.
function lines(text: string, options: { size?: number; color?: string; spacingAfter?: number } = {}) {
  const parts = (text || "-").replace(/\r\n?/g, "\n").split("\n");
  return parts.map((part) => new Paragraph({ spacing: { after: options.spacingAfter ?? 80 }, children: [run(part, options)] }));
}

function heading(number: string, text: string) {
  return new Paragraph({
    spacing: { before: 280, after: 120 },
    keepNext: true,
    border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: exportColours.brand, space: 2 } },
    children: [run(`${number}  ${text}`, { bold: true, size: 24, color: exportColours.brand })],
  });
}

function label(text: string) {
  return run(text.toUpperCase(), { bold: true, size: 15, color: exportColours.muted });
}

const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" } as const;
const hair = { style: BorderStyle.SINGLE, size: 4, color: exportColours.border } as const;

function cell(children: Paragraph[], width: number, options: { fill?: string; borders?: boolean } = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    shading: options.fill ? { type: ShadingType.CLEAR, fill: options.fill, color: "auto" } : undefined,
    margins: { top: 70, bottom: 70, left: 100, right: 100 },
    borders: options.borders === false
      ? { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder }
      : { top: hair, bottom: hair, left: hair, right: hair },
    children,
  });
}

function scaled(width: number, height: number, maxWidth: number, maxHeight: number) {
  const ratio = Math.min(maxWidth / width, maxHeight / height, 1);
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

export async function createClientReportWord(model: ClientReportModel, options: ClientReportWordOptions = {}) {
  const images = options.images || {};
  const issuedOn = options.issuedOn || new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
  const body: Array<Paragraph | Table> = [];

  // Header row: logo left, title right
  const logoCell = options.logo
    ? [new Paragraph({ children: [new ImageRun({ data: options.logo.bytes, type: options.logo.type, transformation: { width: 120, height: 60 } })] })]
    : [new Paragraph({ children: [run("ENSHORE", { bold: true, size: 28, color: exportColours.brand })] })];
  body.push(
    new Table({
      width: { size: PAGE_WIDTH, type: WidthType.DXA },
      columnWidths: [3000, PAGE_WIDTH - 3000],
      rows: [
        new TableRow({
          children: [
            cell(logoCell, 3000, { borders: false }),
            cell(
              [
                new Paragraph({ alignment: AlignmentType.RIGHT, children: [run("Observation & Corrective Action Report", { bold: true, size: 28, color: exportColours.brand })] }),
                new Paragraph({ alignment: AlignmentType.RIGHT, children: [run(`${model.reference}  |  ${model.project}  |  Issued ${issuedOn}`, { size: 17, color: exportColours.muted })] }),
              ],
              PAGE_WIDTH - 3000,
              { borders: false },
            ),
          ],
        }),
      ],
    }),
  );
  body.push(new Paragraph({ spacing: { after: 120 }, border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: exportColours.brand, space: 1 } }, children: [] }));

  // Banner
  body.push(
    new Table({
      width: { size: PAGE_WIDTH, type: WidthType.DXA },
      columnWidths: [PAGE_WIDTH / 2, PAGE_WIDTH / 2],
      rows: [
        new TableRow({
          children: [
            cell([new Paragraph({ children: [run(`SAFETY OBSERVATION  |  ${model.type.toUpperCase()}`, { bold: true, size: 17, color: "FFFFFF" })] })], PAGE_WIDTH / 2, { fill: exportColours.danger, borders: false }),
            cell([new Paragraph({ alignment: AlignmentType.RIGHT, children: [run(model.risk, { bold: true, size: 17, color: "FFFFFF" })] })], PAGE_WIDTH / 2, { fill: exportColours.danger, borders: false }),
          ],
        }),
      ],
    }),
  );
  body.push(new Paragraph({ spacing: { before: 200, after: 60 }, children: [run(model.title, { bold: true, size: 38 })] }));
  const sub = [model.location, model.vesselWorksite, model.observedOn, `Reported by ${model.reportedBy}`].filter((part) => part && part !== "-").join("  |  ");
  body.push(new Paragraph({ spacing: { after: 160 }, children: [run(sub, { size: 18, color: exportColours.muted })] }));

  // Four boxes
  const boxWidth = Math.floor(PAGE_WIDTH / 4);
  const boxes: Array<[string, string, string?]> = [
    ["Type", model.type],
    ["Risk / attention", model.risk, model.riskIsHigh ? "FDE3DF" : undefined],
    ["Actions closed", model.total ? `${model.closedCount} of ${model.total}` : "None linked"],
    ["Report status", model.stageLabel],
  ];
  body.push(
    new Table({
      width: { size: boxWidth * 4, type: WidthType.DXA },
      columnWidths: [boxWidth, boxWidth, boxWidth, boxWidth],
      rows: [
        new TableRow({
          children: boxes.map(([name, value, fill]) =>
            cell([new Paragraph({ children: [label(name)] }), new Paragraph({ spacing: { before: 40 }, children: [run(value, { bold: true, size: 22 })] })], boxWidth, { fill }),
          ),
        }),
      ],
    }),
  );

  body.push(new Paragraph({ spacing: { before: 240, after: 100 }, keepNext: true, children: [label("From observation to corrective actions")] }));
  if (options.diagram) {
    const size = scaled(options.diagram.width, options.diagram.height, 600, 420);
    body.push(new Paragraph({ children: [new ImageRun({ data: options.diagram.bytes, type: "png", transformation: size })] }));
  } else {
    body.push(...lines(model.progressText));
  }

  body.push(
    new Table({
      width: { size: PAGE_WIDTH, type: WidthType.DXA },
      columnWidths: [PAGE_WIDTH / 2, PAGE_WIDTH / 2],
      rows: [
        new TableRow({
          children: [
            cell([new Paragraph({ children: [label("What we saw")] }), ...lines(model.summaryWhatWeSaw, { size: 19 })], PAGE_WIDTH / 2, { borders: false }),
            cell([new Paragraph({ children: [label("What we did straight away")] }), ...lines(model.summaryWhatWeDid, { size: 19 })], PAGE_WIDTH / 2, { borders: false }),
          ],
        }),
      ],
    }),
  );

  if (model.keyMessage) {
    body.push(
      new Table({
        width: { size: PAGE_WIDTH, type: WidthType.DXA },
        columnWidths: [PAGE_WIDTH],
        rows: [new TableRow({ children: [cell([new Paragraph({ children: [label("Key message")] }), ...lines(model.keyMessage, { size: 20 })], PAGE_WIDTH, { fill: "EEF7F8", borders: false })] })],
      }),
    );
  }

  // Record details
  body.push(new Paragraph({ pageBreakBefore: true, children: [] }));
  body.push(heading("1", "Record details"));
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
  const factWidth = Math.floor(PAGE_WIDTH / 3);
  const factRows: TableRow[] = [];
  for (let index = 0; index < facts.length; index += 3) {
    factRows.push(
      new TableRow({
        children: facts.slice(index, index + 3).map(([name, value]) =>
          cell([new Paragraph({ children: [label(name)] }), new Paragraph({ spacing: { before: 30 }, children: [run(value, { bold: true, size: 20 })] })], factWidth, { borders: false }),
        ),
      }),
    );
  }
  body.push(new Table({ width: { size: factWidth * 3, type: WidthType.DXA }, columnWidths: [factWidth, factWidth, factWidth], rows: factRows }));

  body.push(heading("2", "What was observed"));
  body.push(...lines(model.description, { spacingAfter: 100 }));
  body.push(heading("3", "Immediate action taken"));
  if (model.immediateActions.length) {
    model.immediateActions.forEach((step, index) => {
      body.push(new Paragraph({ spacing: { after: 80 }, indent: { left: 360, hanging: 360 }, children: [run(`${index + 1}.  `, { bold: true, color: exportColours.brand }), run(step)] }));
    });
  } else {
    body.push(...lines("No immediate action was recorded.", { color: exportColours.muted }));
  }

  // Register
  body.push(heading("4", "Corrective action register"));
  if (model.actions.length) {
    const widths = [1100, 3900, 1600, 1250, 900, 888];
    const head = ["Ref", "Action and close-out", "Owner", "Due", "Priority", "Status"];
    body.push(
      new Table({
        width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
        columnWidths: widths,
        rows: [
          new TableRow({
            tableHeader: true,
            children: head.map((text, index) => cell([new Paragraph({ children: [run(text, { bold: true, size: 17, color: "FFFFFF" })] })], widths[index], { fill: exportColours.brand })),
          }),
          ...model.actions.map(
            (row) =>
              new TableRow({
                cantSplit: true,
                children: [
                  cell([new Paragraph({ children: [run(row.reference, { bold: true, size: 18, color: exportColours.brand })] })], widths[0]),
                  cell(
                    [
                      new Paragraph({ children: [run(row.title, { bold: true, size: 19 })] }),
                      ...(row.description && row.description !== row.title ? [new Paragraph({ children: [run(row.description, { size: 17, color: exportColours.muted })] })] : []),
                      ...(row.closeOut ? [new Paragraph({ children: [run(`Closed out: ${row.closeOut}`, { size: 17, color: exportColours.muted })] })] : []),
                    ],
                    widths[1],
                  ),
                  cell([new Paragraph({ children: [run(row.owner, { size: 18 })] })], widths[2]),
                  cell([new Paragraph({ children: [run(row.dueDate, { size: 18 })] })], widths[3]),
                  cell([new Paragraph({ children: [run(row.priority, { size: 18, bold: row.priority.toLowerCase() === "high", color: row.priority.toLowerCase() === "high" ? "B3200F" : exportColours.ink })] })], widths[4]),
                  cell([new Paragraph({ children: [run(row.status, { bold: true, size: 18, color: row.closed ? GREEN : AMBER })] })], widths[5], { fill: row.closed ? GREEN_BG : AMBER_BG }),
                ],
              }),
          ),
        ],
      }),
    );
  } else {
    body.push(...lines("No corrective actions are linked to this observation.", { color: exportColours.muted }));
  }
  body.push(
    new Table({
      width: { size: PAGE_WIDTH, type: WidthType.DXA },
      columnWidths: [PAGE_WIDTH],
      rows: [new TableRow({ children: [cell([new Paragraph({ children: [run(model.stageNote, { bold: true, size: 19, color: model.stage === "final" ? GREEN : AMBER })] })], PAGE_WIDTH, { fill: model.stage === "final" ? GREEN_BG : AMBER_BG, borders: false })] })],
    }),
  );

  // Evidence
  body.push(heading("5", "Evidence"));
  const groups: Array<{ label: string; files: ClientReportFile[]; note?: string }> = [];
  if (model.observationFiles.length) groups.push({ label: `${model.reference} observation`, files: model.observationFiles });
  model.actions.forEach((row) => {
    if (row.files.length) groups.push({ label: `${row.reference} ${row.title}`, files: row.files });
    else if (row.noEvidence) groups.push({ label: `${row.reference} ${row.title}`, files: [], note: "Closed with no evidence attached." });
  });
  if (!groups.length) body.push(...lines("No files are attached to this observation or its actions.", { color: exportColours.muted }));
  groups.forEach((group) => {
    body.push(new Paragraph({ spacing: { before: 140, after: 60 }, keepNext: true, children: [run(group.label, { bold: true })] }));
    if (group.note) {
      body.push(...lines(group.note, { color: exportColours.muted, size: 18 }));
      return;
    }
    group.files.forEach((file) => {
      const image = images[file.id];
      if (isEmbeddableImage(file) && image) {
        const size = scaled(image.width, image.height, 400, 300);
        body.push(new Paragraph({ keepNext: true, spacing: { after: 40 }, children: [new ImageRun({ data: image.bytes, type: "jpg", transformation: size })] }));
        body.push(new Paragraph({ spacing: { after: 120 }, children: [run(file.file_name, { size: 15, color: exportColours.muted })] }));
      } else {
        body.push(...lines(`File: ${file.file_name} (listed only, not shown in this report)`, { color: exportColours.muted, size: 18 }));
      }
    });
  });

  // Sign-off
  body.push(heading("6", "Sign-off"));
  const signWidth = Math.floor(PAGE_WIDTH / 3);
  const signs: Array<[string, string]> = [
    [options.preparedBy || "", "Prepared by, HSE"],
    ["", "Reviewed by, Enshore Quality"],
    ["", "Client acknowledgement"],
  ];
  body.push(
    new Table({
      width: { size: signWidth * 3, type: WidthType.DXA },
      columnWidths: [signWidth, signWidth, signWidth],
      rows: [
        new TableRow({
          cantSplit: true,
          children: signs.map(([name, role]) =>
            new TableCell({
              width: { size: signWidth, type: WidthType.DXA },
              margins: { top: 500, bottom: 60, left: 80, right: 160 },
              borders: { top: { style: BorderStyle.SINGLE, size: 8, color: exportColours.ink }, bottom: noBorder, left: noBorder, right: noBorder },
              children: [
                ...(name ? [new Paragraph({ children: [run(name, { bold: true, size: 19 })] })] : []),
                new Paragraph({ children: [run(role, { size: 16, color: exportColours.muted })] }),
              ],
            }),
          ),
        }),
      ],
    }),
  );

  const document = new Document({
    creator: "Enshore IMS",
    title: `${model.reference} ${model.stageLabel} client report`,
    styles: { default: { document: { run: { font: FONT, size: 21 } } } },
    sections: [
      {
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                children: [
                  run(`Enshore Subsea  |  HSE Management  |  ${model.reference}  |  ${model.stageLabel} report      Page `, { size: 15, color: exportColours.muted }),
                  new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 15, color: exportColours.muted }),
                  run(" of ", { size: 15, color: exportColours.muted }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT, size: 15, color: exportColours.muted }),
                ],
              }),
            ],
          }),
        },
        children: body,
      },
    ],
  });
  return Packer.toBlob(document);
}
