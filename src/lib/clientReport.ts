// The client report for one observation and the actions raised from it.
// This file only works out WHAT the report says. The PDF and Word files are drawn from it,
// so the two always agree and the wording rules can be tested without making a document.

export type ClientReportObservation = {
  observation_number: string;
  title: string | null;
  description: string | null;
  immediate_action: string | null;
  reporter_name: string | null;
  reporter_company: string | null;
  project: string | null;
  vessel_worksite?: string | null;
  site_location: string | null;
  observation_date: string | null;
  observation_time: string | null;
  observation_type: string | null;
  risk_level: string | null;
  status: string | null;
  created_at: string | null;
  // Optional one-line learning for the client. Only present once the database column exists.
  key_message?: string | null;
};

export type ClientReportAction = {
  id: string;
  action_number: string | null;
  title: string | null;
  description?: string | null;
  owner: string | null;
  status: string | null;
  priority: string | null;
  due_date: string | null;
  close_out_comments?: string | null;
};

export type ClientReportFile = {
  id: string;
  file_name: string;
  file_path: string;
  file_size: number | null;
  content_type: string | null;
};

export type ReportActionStatus = "Closed" | "In Progress" | "Open";

export type ClientReportActionRow = {
  id: string;
  reference: string;
  title: string;
  description: string;
  owner: string;
  priority: string;
  dueDate: string;
  status: ReportActionStatus;
  closed: boolean;
  closeOut: string;
  files: ClientReportFile[];
  // Closed with nothing attached. Shown as a plain note on the report, never a block.
  noEvidence: boolean;
};

export type ClientReportModel = {
  reference: string;
  title: string;
  stage: "interim" | "final";
  stageLabel: "Interim" | "Final";
  type: string;
  risk: string;
  riskIsHigh: boolean;
  project: string;
  vesselWorksite: string;
  location: string;
  observedOn: string;
  reportedBy: string;
  loggedOn: string;
  description: string;
  immediateActions: string[];
  summaryWhatWeSaw: string;
  summaryWhatWeDid: string;
  keyMessage: string;
  actions: ClientReportActionRow[];
  total: number;
  closedCount: number;
  openCount: number;
  openReferences: string[];
  observationFiles: ClientReportFile[];
  progressText: string;
  stageNote: string;
};

const ACTION_REF = /^ACT\s*-\s*(\d+)/i;

export function normaliseActionStatus(value: string | null | undefined): ReportActionStatus {
  const text = (value || "").trim().toLowerCase();
  if (text === "closed" || text === "complete" || text === "completed") return "Closed";
  if (text === "in progress" || text === "in-progress") return "In Progress";
  return "Open";
}

function actionOrder(reference: string) {
  const match = ACTION_REF.exec(reference);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function clean(value: string | null | undefined) {
  return (value || "").replace(/\r\n?/g, "\n").trim();
}

export function formatReportDate(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
}

// "1, Stop Work was called..." and "2. Both people..." and plain lines all become separate steps without their numbers.
export function splitSteps(value: string | null | undefined) {
  const text = clean(value);
  if (!text) return [];
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const numbered = lines.filter((line) => /^\d+\s*[.,)]\s*\S/.test(line)).length;
  if (numbered >= 2 || (lines.length > 1 && numbered === lines.length)) {
    return lines.map((line) => line.replace(/^\d+\s*[.,)]\s*/, "").trim()).filter(Boolean);
  }
  return lines;
}

// A short version for the front page: whole sentences while they fit, otherwise cut at a word with "...".
export function shortText(value: string | null | undefined, max: number) {
  const text = clean(value).replace(/\s+/g, " ");
  if (text.length <= max) return text;
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) || [];
  let out = "";
  for (const sentence of sentences) {
    if ((out + sentence).trim().length > max) break;
    out += sentence;
  }
  if (out.trim().length >= max * 0.5) return out.trim();
  const cut = text.slice(0, max - 3);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:]+$/, "")}...`;
}

export function isEmbeddableImage(file: Pick<ClientReportFile, "file_name" | "content_type">) {
  const type = (file.content_type || "").toLowerCase();
  if (type) return type === "image/jpeg" || type === "image/jpg" || type === "image/png";
  return /\.(jpe?g|png)$/i.test(file.file_name);
}

export function buildClientReport(input: {
  observation: ClientReportObservation;
  actions: ClientReportAction[];
  observationFiles?: ClientReportFile[];
  // Files attached to actions, keyed by the action's id.
  actionFiles?: Record<string, ClientReportFile[]>;
}): ClientReportModel {
  const { observation } = input;
  const rows: ClientReportActionRow[] = [...input.actions]
    .sort((a, b) => actionOrder(a.action_number || "") - actionOrder(b.action_number || "") || (a.action_number || "").localeCompare(b.action_number || ""))
    .map((action) => {
      const status = normaliseActionStatus(action.status);
      const files = input.actionFiles?.[action.id] || [];
      return {
        id: action.id,
        reference: action.action_number || "Action",
        title: clean(action.title).replace(/[\s:]+$/, "") || "Untitled action",
        description: clean(action.description),
        owner: clean(action.owner) || "Not assigned",
        priority: clean(action.priority) || "-",
        dueDate: formatReportDate(action.due_date),
        status,
        closed: status === "Closed",
        closeOut: clean(action.close_out_comments),
        files,
        noEvidence: status === "Closed" && files.length === 0,
      };
    });

  const closedCount = rows.filter((row) => row.closed).length;
  const openCount = rows.length - closedCount;
  const stage = rows.length > 0 && openCount === 0 ? "final" : "interim";
  const risk = clean(observation.risk_level) || "Not set";
  const description = clean(observation.description);
  const immediateActions = splitSteps(observation.immediate_action);
  const openReferences = rows.filter((row) => !row.closed).map((row) => row.reference);

  return {
    reference: observation.observation_number,
    title: clean(observation.title) || "Untitled observation",
    stage,
    stageLabel: stage === "final" ? "Final" : "Interim",
    type: clean(observation.observation_type) || "Observation",
    risk,
    riskIsHigh: ["high", "immediate attention"].includes(risk.toLowerCase()),
    project: clean(observation.project) || "-",
    vesselWorksite: clean(observation.vessel_worksite) || "-",
    location: clean(observation.site_location) || "-",
    observedOn: `${formatReportDate(observation.observation_date || observation.created_at)}${clean(observation.observation_time) ? `, ${clean(observation.observation_time)}` : ""}`,
    reportedBy: [clean(observation.reporter_name), clean(observation.reporter_company)].filter(Boolean).join(", ") || "Not provided",
    loggedOn: formatReportDate(observation.created_at),
    description,
    immediateActions,
    summaryWhatWeSaw: shortText(description, 340),
    summaryWhatWeDid: shortText(immediateActions.join(" "), 340),
    keyMessage: clean(observation.key_message),
    actions: rows,
    total: rows.length,
    closedCount,
    openCount,
    openReferences,
    observationFiles: input.observationFiles || [],
    progressText: rows.length ? `${closedCount} of ${rows.length} corrective action${rows.length === 1 ? "" : "s"} closed` : "No corrective actions linked",
    stageNote: stage === "final"
      ? "Final report. All corrective actions are closed."
      : rows.length
        ? `Interim report. ${openCount} corrective action${openCount === 1 ? " is" : "s are"} still open (${openReferences.join(", ")}).`
        : "Interim report. No corrective actions are linked yet.",
  };
}

export function clientReportFileName(model: Pick<ClientReportModel, "reference" | "stageLabel">, extension: "pdf" | "docx") {
  const ref = model.reference.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "Observation";
  return `${ref}-Client-Report-${model.stageLabel}.${extension}`;
}
