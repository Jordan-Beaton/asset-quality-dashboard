// Reading an inspection and test plan (Word or Excel) into steps that can be signed off.
// Layouts differ between Enshore and client templates, so nothing here depends on one of them: the header rows are found
// from where the numbered activities start, columns are matched by their headings, and the party columns are the ones
// filled with control codes. The person uploading confirms what was read before anything is created.

export type ItpTable = { name: string; heading: string; rows: string[][] };

export type ItpPointKind = "hold" | "witness" | "review" | "monitor" | "notify" | "none";

export const ITP_POINT_KINDS: Array<{ value: ItpPointKind; label: string }> = [
  { value: "hold", label: "Hold" },
  { value: "witness", label: "Witness" },
  { value: "review", label: "Review" },
  { value: "monitor", label: "Monitor / surveillance" },
  { value: "notify", label: "Notification only" },
  { value: "none", label: "Nothing required" },
];

export type ItpStep = {
  stage: string;
  number: string;
  activity: string;
  method: string;
  location: string;
  role: string;
  timing: string;
  acceptance: string;
  reference: string;
  record: string;
  codes: Record<string, string>;
};

export type ItpReadResult = { steps: ItpStep[]; parties: string[]; codes: string[] };

const STEP_NUMBER = /^\d+(\.\d+)+\.?$/;
const STAGE_NUMBER = /^\d+\.?$/;
const CODE_PART = "(HP|WP|MP|RP|SP|H|W|R|M|A|N|I|S)";
const CODE_CELL = new RegExp(`^(N\\/A|-|–|—|${CODE_PART}(\\s*[\\/+,&]\\s*${CODE_PART})*)$`, "i");

const flat = (value: string) => (value || "").replace(/\s+/g, " ").trim();
const lines = (value: string) => (value || "").split("\n").map(flat).filter(Boolean);

function decodeEntities(value: string) {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&");
}

// Tables from the HTML that mammoth makes of a Word document. A merged cell's text is repeated into every square it covers,
// so columns line up. The last heading before a table is kept as its stage name.
export function tablesFromHtml(html: string): ItpTable[] {
  const tables: ItpTable[] = [];
  const tokens = html.split(/(<[^>]+>)/);
  let depth = 0;
  let grid: string[][] = [];
  let rowIndex = -1;
  let column = 0;
  let cell: { text: string; colspan: number; rowspan: number } | null = null;
  let heading = "";
  let headingText: string | null = null;

  const place = () => {
    if (!cell || rowIndex < 0) return;
    while (grid[rowIndex][column] !== undefined) column += 1;
    const text = cell.text.split("\n").map(flat).filter(Boolean).join("\n");
    for (let r = 0; r < cell.rowspan; r += 1) {
      grid[rowIndex + r] = grid[rowIndex + r] || [];
      for (let c = 0; c < cell.colspan; c += 1) grid[rowIndex + r][column + c] = text;
    }
    column += cell.colspan;
    cell = null;
  };

  for (const token of tokens) {
    if (!token) continue;
    if (token.startsWith("<")) {
      const closing = token.startsWith("</");
      const tag = (/^<\/?\s*([a-zA-Z0-9]+)/.exec(token)?.[1] || "").toLowerCase();
      if (tag === "table") {
        if (!closing) {
          depth += 1;
          if (depth === 1) {
            grid = [];
            rowIndex = -1;
          }
        } else {
          depth -= 1;
          if (depth === 0) {
            const rows = Array.from(grid, (row) => Array.from(row || [], (value) => value ?? ""));
            tables.push({ name: `Table ${tables.length + 1}`, heading, rows });
          }
        }
      } else if (depth === 1 && tag === "tr" && !closing) {
        rowIndex += 1;
        column = 0;
        grid[rowIndex] = grid[rowIndex] || [];
      } else if (depth === 1 && (tag === "td" || tag === "th")) {
        if (!closing) {
          cell = { text: "", colspan: Number(/colspan="(\d+)"/.exec(token)?.[1] || 1), rowspan: Number(/rowspan="(\d+)"/.exec(token)?.[1] || 1) };
        } else {
          place();
        }
      } else if (depth === 0 && /^h[1-6]$/.test(tag)) {
        if (!closing) headingText = "";
        else {
          if (headingText && flat(headingText)) heading = flat(headingText);
          headingText = null;
        }
      } else if (cell && (tag === "br" || (closing && (tag === "p" || tag === "li")))) {
        cell.text += "\n";
      }
    } else {
      const text = decodeEntities(token);
      if (cell) cell.text += text;
      else if (headingText !== null) headingText += text;
    }
  }
  return tables;
}

// A spreadsheet's cells with merged ranges filled in, limited to a sensible width.
export function tableFromSheet(name: string, cells: unknown[][], merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = []): ItpTable {
  const limit = 60;
  const rows = cells.map((row) => Array.from({ length: Math.min(row?.length || 0, limit) }, (_, c) => String(row[c] ?? "").replace(/\r\n?/g, "\n").trim()));
  for (const merge of merges) {
    const value = rows[merge.s.r]?.[merge.s.c] || "";
    if (!value) continue;
    for (let r = merge.s.r; r <= Math.min(merge.e.r, merge.s.r + 40); r += 1) {
      for (let c = merge.s.c; c <= Math.min(merge.e.c, limit - 1); c += 1) {
        rows[r] = rows[r] || [];
        while (rows[r].length < c) rows[r].push("");
        rows[r][c] = value;
      }
    }
  }
  return { name, heading: "", rows: Array.from(rows, (row) => row || []) };
}

function findNumberColumn(rows: string[][]) {
  const counts = new Map<number, number>();
  rows.forEach((row) => {
    for (let c = 0; c < Math.min(row.length, 4); c += 1) if (STEP_NUMBER.test(flat(row[c]))) counts.set(c, (counts.get(c) || 0) + 1);
  });
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? -1;
}

type Field = "activity" | "method" | "location" | "role" | "timing" | "acceptance" | "record" | "reference";

// Order matters: each column is taken once.
const FIELD_PATTERNS: Array<[Field, RegExp]> = [
  ["acceptance", /acceptance|criteria/i],
  ["method", /\bhow\b|qc process|method/i],
  ["location", /\bwhere\b|location/i],
  ["role", /\bwho\b|function|responsib/i],
  ["timing", /timing|frequency|\bwhen\b/i],
  ["record", /verifying|record|deliverable|certifying/i],
  ["activity", /activity|description/i],
  ["reference", /reference|procedure|standard|controlling|requirement/i],
  ["reference", /document/i],
];

export function readItpTables(tables: ItpTable[]): ItpReadResult {
  const steps: ItpStep[] = [];
  const parties: string[] = [];
  const codes = new Set<string>();

  for (const table of tables) {
    const { rows } = table;
    const numberColumn = findNumberColumn(rows);
    if (numberColumn < 0) continue;
    const firstStep = rows.findIndex((row) => STEP_NUMBER.test(flat(row[numberColumn])));

    // Header rows: the two rows above the first activity, stepping over any stage title rows in between.
    const headerRows: number[] = [];
    for (let r = firstStep - 1; r >= 0 && headerRows.length < 2; r -= 1) {
      const row = rows[r];
      if (!row.some((value) => flat(value))) continue;
      if (STAGE_NUMBER.test(flat(row[numberColumn]))) continue;
      headerRows.unshift(r);
    }
    if (!headerRows.length) continue;
    const width = Math.max(...rows.map((row) => row.length));
    const nearest = (c: number) => flat(rows[headerRows[headerRows.length - 1]][c] || "");
    const combined = (c: number) => [...new Set(headerRows.map((r) => flat(rows[r][c] || "")).filter(Boolean))].join(" ");

    const dataRows = rows.slice(firstStep).filter((row) => STEP_NUMBER.test(flat(row[numberColumn])));
    const partyColumns: Array<{ column: number; name: string }> = [];
    for (let c = 0; c < width; c += 1) {
      if (c === numberColumn) continue;
      const values = dataRows.map((row) => flat(row[c] || "")).filter(Boolean);
      if (!values.length || values.length < dataRows.length * 0.5) continue;
      if (values.filter((value) => CODE_CELL.test(value)).length < values.length * 0.8) continue;
      const name = nearest(c) || combined(c) || `Party ${partyColumns.length + 1}`;
      partyColumns.push({ column: c, name });
    }
    if (!partyColumns.length) continue;

    const used = new Set<number>([numberColumn, ...partyColumns.map((party) => party.column)]);
    const columns: Partial<Record<Field, number[]>> = {};
    for (const [field, pattern] of FIELD_PATTERNS) {
      for (let c = 0; c < width; c += 1) {
        if (used.has(c)) continue;
        const label = nearest(c) || combined(c);
        if (!pattern.test(label)) continue;
        if (columns[field]?.length && field !== "reference") break;
        columns[field] = [...(columns[field] || []), c];
        used.add(c);
        if (field !== "reference") break;
      }
    }
    if (!columns.activity) continue;

    partyColumns.forEach((party) => {
      if (!parties.includes(party.name)) parties.push(party.name);
    });

    let stage = table.heading;
    // A stage title row can sit just above the first activity, inside the header area.
    for (let r = headerRows[headerRows.length - 1] + 1; r < rows.length; r += 1) {
      const row = rows[r];
      const number = flat(row[numberColumn] || "");
      const read = (field: Field) => [...new Set((columns[field] || []).map((c) => (row[c] || "").trim()).filter(Boolean))].join("\n");
      if (STAGE_NUMBER.test(number)) {
        const title = flat(read("activity"));
        if (title) stage = `${number.replace(/\.$/, "")}. ${title}`;
        continue;
      }
      if (!STEP_NUMBER.test(number)) continue;
      const activity = flat(read("activity"));
      if (!activity) continue;
      let role = lines(read("role"));
      let timing = flat(read("timing"));
      // Some templates put "who" and "how often" in one cell, on separate lines.
      if (!columns.timing && role.length > 1) {
        timing = role.slice(1).join(" ");
        role = [role[0]];
      }
      const stepCodes: Record<string, string> = {};
      partyColumns.forEach((party) => {
        const code = flat(row[party.column] || "").toUpperCase();
        if (!code) return;
        stepCodes[party.name] = code;
        codes.add(code);
      });
      steps.push({
        stage,
        number: number.replace(/\.$/, ""),
        activity,
        method: flat(read("method")),
        location: flat(read("location")),
        role: role.join(" "),
        timing,
        acceptance: flat(read("acceptance")),
        reference: flat(read("reference")),
        record: flat(read("record").replace(/\bRecord:\s*$/i, "")),
        codes: stepCodes,
      });
    }
  }
  return { steps, parties, codes: [...codes] };
}

export function guessPointKind(code: string): ItpPointKind {
  // "N/A" must be caught first, or its slash would split it into N and A.
  if ((code || "").trim().toUpperCase() === "N/A") return "none";
  const parts = (code || "").toUpperCase().split(/[\/+,&]/).map((part) => part.trim());
  const has = (...options: string[]) => parts.some((part) => options.includes(part));
  if (has("HP", "H")) return "hold";
  if (has("WP", "W")) return "witness";
  if (has("RP", "R", "A")) return "review";
  if (has("MP", "M", "SP", "S")) return "monitor";
  if (has("N")) return "notify";
  return "none";
}

// The column that looks like Enshore's own.
export function guessOwnParty(parties: string[]) {
  return parties.find((party) => /enshore|\bens\b/i.test(party)) || "";
}

export const needsReconfirm = (step: Pick<ItpStep, "timing">) => /re-?confirm/i.test(step.timing);

// The rows to store for one run. A later run of the same ITP can re-confirm steps the plan says were proven on the first.
export function buildRunSteps(input: {
  steps: ItpStep[];
  ownParty: string;
  kinds: Record<string, ItpPointKind>;
  assignees: Record<string, string>;
  runIndex: number;
}) {
  return input.steps.map((step, index) => ({
    position: index + 1,
    stage: step.stage,
    step_number: step.number,
    activity: step.activity,
    method: step.method,
    location: step.location,
    role: step.role,
    timing: step.timing,
    acceptance: step.acceptance,
    reference: step.reference,
    record_required: step.record,
    party_codes: step.codes,
    point_kind: input.kinds[step.codes[input.ownParty] || ""] || guessPointKind(step.codes[input.ownParty] || ""),
    assigned_to: input.assignees[step.role] || null,
    reconfirm: input.runIndex > 0 && needsReconfirm(step),
  }));
}

// ---------- Revisions ----------

export type ComparableStep = { number: string; activity: string; acceptance: string; code: string };

export type ItpRevisionChanges = { added: string[]; removed: string[]; changed: string[]; unchanged: number };

const sameText = (a: string, b: string) => flat(a).toLowerCase() === flat(b).toLowerCase();

// What a new revision does to the steps, matched by activity number: wording, acceptance or Enshore's code count as a change.
export function compareRevisions(before: ComparableStep[], after: ComparableStep[]): ItpRevisionChanges {
  const old = new Map(before.map((step) => [step.number, step]));
  const result: ItpRevisionChanges = { added: [], removed: [], changed: [], unchanged: 0 };
  for (const step of after) {
    const previous = old.get(step.number);
    if (!previous) result.added.push(step.number);
    else if (!sameText(previous.activity, step.activity) || !sameText(previous.acceptance, step.acceptance) || !sameText(previous.code, step.code)) result.changed.push(step.number);
    else result.unchanged += 1;
    old.delete(step.number);
  }
  result.removed = [...old.keys()];
  return result;
}
