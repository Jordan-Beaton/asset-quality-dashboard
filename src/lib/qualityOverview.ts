// The Quality Dashboard Overview: ONE place that defines every number, so the dashboard, its drill-downs and the monthly
// report can agree. Pure functions (no database, no screen) so they can be tested.
import { daysPastDue } from "./ncrChase";

export type QNcr = { id: string; ncr_number: string | null; title: string | null; severity?: string | null; status: string | null; owner: string | null; due_date?: string | null; created_at?: string | null };
export type QAction = { id: string; action_number: string | null; title: string | null; department: string | null; source?: string | null; owner: string | null; status: string | null; due_date: string | null; created_at?: string | null };
export type QFinding = { id: string; audit_id: string; reference?: string | null; category: string | null; status: string | null; due_date?: string | null };
export type QAudit = { id: string; audit_number: string | null; title: string | null; status: string | null; audit_date: string | null; audit_month: string | null; created_at?: string | null };
export type QDocument = { department_owner: string | null; status: string | null; review_approval_status: string | null; next_review_date: string | null };
export type QMoc = { change_type: string | null; status: string | null; temporary_valid_to: string | null; created_at: string | null; updated_at?: string | null };

export type QualityOverviewInput = {
  ncrs: QNcr[];
  actions: QAction[];
  findings: QFinding[];
  audits: QAudit[];
  documents: QDocument[];
  mocs: QMoc[];
  year: number;
  now?: Date;
};

const norm = (value: string | null | undefined) => (value || "").trim().toLowerCase();
export const isClosedLike = (status: string | null | undefined) => ["closed", "complete", "completed"].includes(norm(status));
const pct = (part: number, total: number) => (total <= 0 ? 0 : Math.round((part / total) * 100));
const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Quality action = department Quality, plus HSEQ-department actions raised from an NCR, audit finding or MOC. */
export function isQualityAction(item: Pick<QAction, "department" | "source">) {
  const department = norm(item.department);
  if (department === "quality") return true;
  return department === "hseq" && new Set(["ncr/capa", "audit finding", "moc"]).has(norm(item.source));
}

/** Days past the due date: above 0 is overdue. Null when there is no due date. */
const late = (due: string | null | undefined, now: Date) => daysPastDue(due ? due.slice(0, 10) : null, now);
const isOverdue = (closed: boolean, due: string | null | undefined, now: Date) => !closed && (late(due, now) ?? 0) > 0;

const inYear = (value: string | null | undefined, year: number) => {
  if (!value) return true;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? true : d.getFullYear() === year;
};

// ---- Targets, stepping down in stages (a two-person Quality team cannot chase every item by hand).
export type TargetStage = { label: string; score: number; ncrOverdueMax: number; ncrClosure: number; findingsClosed: number; docsInDate: number; actionsOverdueMax: number };
const STAGES: TargetStage[] = [
  { label: "end February 2027", score: 65, ncrOverdueMax: 40, ncrClosure: 55, findingsClosed: 70, docsInDate: 93, actionsOverdueMax: 5 },
  { label: "end June 2027", score: 75, ncrOverdueMax: 20, ncrClosure: 70, findingsClosed: 80, docsInDate: 95, actionsOverdueMax: 5 },
  { label: "steady state", score: 80, ncrOverdueMax: 10, ncrClosure: 80, findingsClosed: 85, docsInDate: 95, actionsOverdueMax: 5 },
];
export const FINAL_TARGETS = STAGES[2];
export function currentTargets(now: Date = new Date()): TargetStage {
  const t = now.getTime();
  if (t < new Date("2027-03-01T00:00:00Z").getTime()) return STAGES[0];
  if (t < new Date("2027-07-01T00:00:00Z").getTime()) return STAGES[1];
  return STAGES[2];
}

export const HOW_COUNTED =
  "Quality action = department Quality, plus HSEQ-department actions raised from an NCR, audit finding or MOC. Overdue = open and past its due date; closed records are never overdue. Documents overdue = HSEQ documents past their next review date (the figure for every department is shown beside it). Closure = closed of raised in the reporting year. Control score = NCR closure 30%, audit finding closure 30%, MOC closure 20%, Quality action pressure 20%; a measure with nothing raised this year is left out and its weight shared across the rest.";

export type Tone = "bad" | "warn" | "ok" | "neutral";
export type OverviewKpi = { key: string; label: string; value: string; detail: string; tone: Tone; href: string };
export type PressureRow = { key: string; label: string; overdue: number; base: number; share: number; tone: Tone; href: string };
export type AgeingRow = { label: string; open: number; buckets: { notDue: number; d1to30: number; d31to90: number; over90: number } };
export type OwnerRow = { owner: string; open: number; late: number; team: boolean };
export type TargetRow = { key: string; label: string; value: number; target: number; direction: "atLeast" | "atMost"; finalTarget: number; met: boolean };
export type StuckItem = { kind: "NCR" | "Action" | "Finding"; id: string; number: string; title: string; owner: string; daysLate: number; href: string };

export type QualityOverview = {
  score: number;
  scoreTarget: number;
  scoreFinalTarget: number;
  targetStage: string;
  headline: string;
  kpis: OverviewKpi[];
  pressure: PressureRow[];
  owners: OwnerRow[];
  teamOwned: number;
  openNcrs: number;
  ageing: AgeingRow[];
  targets: TargetRow[];
  stuck: StuckItem[];
  allDepartmentDocsOverdue: number;
  hseqDocsOverdue: number;
  openActions: number;
  openFindings: number;
  openMocs: number;
  expiredTempMocs: number;
};

const href = (path: string, params: Record<string, string>) => `${path}?${new URLSearchParams(params).toString()}`;

function bucketise(rows: Array<{ closed: boolean; due: string | null | undefined }>, now: Date) {
  const b = { notDue: 0, d1to30: 0, d31to90: 0, over90: 0 };
  for (const r of rows) {
    if (r.closed) continue;
    const days = late(r.due, now) ?? 0;
    if (days <= 0) b.notDue += 1;
    else if (days <= 30) b.d1to30 += 1;
    else if (days <= 90) b.d31to90 += 1;
    else b.over90 += 1;
  }
  return b;
}

export function buildQualityOverview(input: QualityOverviewInput): QualityOverview {
  const now = input.now || new Date();
  const year = input.year;

  const ncrs = input.ncrs.filter((n) => inYear(n.created_at, year));
  const actions = input.actions.filter((a) => inYear(a.created_at || a.due_date, year)).filter(isQualityAction);
  const audits = input.audits.filter((a) => inYear(a.audit_date || (a.audit_month ? `${a.audit_month}-01` : a.created_at), year));
  const auditIds = new Set(audits.map((a) => a.id));
  const findings = input.findings.filter((f) => auditIds.has(f.audit_id));
  const mocs = input.mocs.filter((m) => inYear(m.created_at || m.updated_at, year));
  const hseqDocs = input.documents.filter((d) => (d.department_owner || "").trim() === "HSEQ");

  const docOverdue = (d: QDocument) => (late(d.next_review_date, now) ?? 0) > 0;
  const hseqDocsOverdue = hseqDocs.filter(docOverdue).length;
  const allDepartmentDocsOverdue = input.documents.filter(docOverdue).length;

  const openNcrList = ncrs.filter((n) => !isClosedLike(n.status));
  const overdueNcrList = openNcrList.filter((n) => isOverdue(false, n.due_date, now));
  const openActionList = actions.filter((a) => !isClosedLike(a.status));
  const overdueActionList = openActionList.filter((a) => isOverdue(false, a.due_date, now));
  const openFindingList = findings.filter((f) => !isClosedLike(f.status));
  const overdueFindingList = openFindingList.filter((f) => isOverdue(false, f.due_date, now));
  const majors = openFindingList.filter((f) => norm(f.category) === "major").length;
  const openMocs = mocs.filter((m) => norm(m.status) !== "closed").length;
  const expiredTempMocs = mocs.filter((m) => m.change_type === "Temporary" && norm(m.status) !== "closed" && (late(m.temporary_valid_to, now) ?? 0) > 0).length;

  // Same reading as the Audits dashboard: a Planned audit whose date or month has passed is overdue, and an audit still marked
  // Overdue whose date has passed with findings recorded was held, so it is not counted as overdue.
  const findingsByAudit = new Map<string, number>();
  for (const f of findings) findingsByAudit.set(f.audit_id, (findingsByAudit.get(f.audit_id) || 0) + 1);
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const auditState = (a: QAudit): "held" | "overdue" | "todo" | "cancelled" | "update" => {
    const status = norm(a.status);
    if (status === "cancelled") return "cancelled";
    if (status === "completed") return "held";
    const date = a.audit_date ? new Date(a.audit_date) : null;
    const datePassed = Boolean(date && !Number.isNaN(date.getTime()) && new Date(date.getFullYear(), date.getMonth(), date.getDate()) < today0);
    if (status === "overdue") return datePassed && (findingsByAudit.get(a.id) || 0) > 0 ? "update" : "overdue";
    if (datePassed) return "overdue";
    const m = a.audit_month ? a.audit_month.match(/^(\d{4})-(\d{2})$/) : null;
    if (!a.audit_date && m && new Date(Number(m[1]), Number(m[2]) - 1, 1) < monthStart) return "overdue";
    return "todo";
  };
  const auditActive = audits.filter((a) => auditState(a) !== "cancelled");
  const auditOverdue = auditActive.filter((a) => auditState(a) === "overdue").length;
  const auditRemaining = auditActive.filter((a) => ["todo", "overdue"].includes(auditState(a))).length;
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const monthAudits = auditActive.filter((a) => a.audit_month === monthKey);
  const monthHeld = monthAudits.filter((a) => ["held", "update"].includes(auditState(a))).length;

  // ---- control score: same weights as the page has always used
  const ncrClosure = pct(ncrs.filter((n) => isClosedLike(n.status)).length, ncrs.length);
  const findingClosure = pct(findings.filter((f) => isClosedLike(f.status)).length, findings.length);
  const mocClosure = pct(mocs.filter((m) => norm(m.status) === "closed").length, mocs.length);
  const actionPressure = openActionList.length ? pct(Math.max(openActionList.length - overdueActionList.length, 0), openActionList.length) : 100;
  const components = [
    { value: ncrClosure, weight: 0.3, has: ncrs.length > 0 },
    { value: findingClosure, weight: 0.3, has: findings.length > 0 },
    { value: mocClosure, weight: 0.2, has: mocs.length > 0 },
    { value: actionPressure, weight: 0.2, has: true },
  ].filter((c) => c.has);
  const weight = components.reduce((s, c) => s + c.weight, 0);
  const score = weight ? clamp(components.reduce((s, c) => s + c.value * c.weight, 0) / weight) : 0;
  const stage = currentTargets(now);

  // ---- pressure by area: share of open items that are overdue
  const toneFor = (share: number): Tone => (share >= 40 ? "bad" : share >= 10 ? "warn" : "ok");
  const pressureRaw = [
    { key: "ncr", label: "NCRs", overdue: overdueNcrList.length, base: openNcrList.length, href: href("/ncr-capa", { view: "register", list: "overdue" }), noun: "Late NCRs", of: "open" },
    { key: "findings", label: "Audit findings", overdue: overdueFindingList.length, base: openFindingList.length, href: href("/audits", { tab: "findings", view: "open-findings" }), noun: "Overdue audit findings", of: "open" },
    { key: "audits", label: "Audits", overdue: auditOverdue, base: auditRemaining, href: href("/audits", { tab: "dashboard" }), noun: "Overdue audits", of: "still to do" },
    { key: "docs", label: "HSEQ documents", overdue: hseqDocsOverdue, base: hseqDocs.length, href: href("/documents", { review: "Overdue" }), noun: "Documents past their review date", of: "HSEQ documents" },
    { key: "actions", label: "Quality actions", overdue: overdueActionList.length, base: openActionList.length, href: href("/actions", { view: "register", department: "Quality", status: "Open" }), noun: "Overdue Quality actions", of: "open" },
  ];
  const pressure: PressureRow[] = pressureRaw.map((p) => ({ key: p.key, label: p.label, overdue: p.overdue, base: p.base, share: pct(p.overdue, p.base), tone: toneFor(pct(p.overdue, p.base)), href: p.href }));

  // ---- the biggest drag, in a sentence
  const drag = pressureRaw
    .filter((p) => p.overdue >= 3 && p.base > 0)
    .sort((a, b) => pct(b.overdue, b.base) - pct(a.overdue, a.base) || b.overdue - a.overdue)[0];
  const scoreWord = score >= stage.score ? "on track" : "below the current target";
  const headline = drag
    ? `Quality control is at ${score} out of 100 (${scoreWord}). ${drag.noun} are the main drag: ${drag.overdue} of ${drag.base} ${drag.of} ${plural(drag.overdue, "is", "are")} past due.`
    : `Quality control is at ${score} out of 100 (${scoreWord}). Nothing significant is overdue.`;

  // ---- who carries the open NCRs
  const byOwner = new Map<string, QNcr[]>();
  for (const n of openNcrList) {
    const key = (n.owner || "").trim() || "No owner named";
    byOwner.set(key, [...(byOwner.get(key) || []), n]);
  }
  const owners: OwnerRow[] = Array.from(byOwner.entries())
    .map(([owner, list]) => ({ owner, open: list.length, late: list.filter((n) => isOverdue(false, n.due_date, now)).length, team: owner === "No owner named" || /\bteam\b/i.test(owner) }))
    .sort((a, b) => b.open - a.open || a.owner.localeCompare(b.owner));
  const teamOwned = owners.filter((o) => o.team).reduce((s, o) => s + o.open, 0);

  // ---- ageing
  const ageing: AgeingRow[] = [
    { label: "NCRs", open: openNcrList.length, buckets: bucketise(ncrs.map((n) => ({ closed: isClosedLike(n.status), due: n.due_date })), now) },
    { label: "Quality actions", open: openActionList.length, buckets: bucketise(actions.map((a) => ({ closed: isClosedLike(a.status), due: a.due_date })), now) },
    { label: "Audit findings", open: openFindingList.length, buckets: bucketise(findings.map((f) => ({ closed: isClosedLike(f.status), due: f.due_date })), now) },
  ];

  // ---- control health against target (marker = the next target; the final target is in the text)
  const docsInDate = hseqDocs.length ? pct(hseqDocs.length - hseqDocsOverdue, hseqDocs.length) : 100;
  const targets: TargetRow[] = [
    { key: "ncrClosure", label: "NCR closure", value: ncrClosure, target: stage.ncrClosure, direction: "atLeast", finalTarget: FINAL_TARGETS.ncrClosure, met: ncrClosure >= stage.ncrClosure },
    { key: "ncrOverdue", label: "NCRs overdue", value: pct(overdueNcrList.length, openNcrList.length), target: stage.ncrOverdueMax, direction: "atMost", finalTarget: FINAL_TARGETS.ncrOverdueMax, met: pct(overdueNcrList.length, openNcrList.length) <= stage.ncrOverdueMax },
    { key: "findingClosure", label: "Finding closure", value: findingClosure, target: stage.findingsClosed, direction: "atLeast", finalTarget: FINAL_TARGETS.findingsClosed, met: findingClosure >= stage.findingsClosed },
    { key: "docs", label: "Docs in date", value: docsInDate, target: stage.docsInDate, direction: "atLeast", finalTarget: FINAL_TARGETS.docsInDate, met: docsInDate >= stage.docsInDate },
    { key: "actionsOverdue", label: "Actions overdue", value: pct(overdueActionList.length, openActionList.length), target: stage.actionsOverdueMax, direction: "atMost", finalTarget: FINAL_TARGETS.actionsOverdueMax, met: pct(overdueActionList.length, openActionList.length) <= stage.actionsOverdueMax },
  ];

  // ---- decide this week: the oldest overdue items
  const stuck: StuckItem[] = [
    ...overdueNcrList.map((n) => ({ kind: "NCR" as const, id: n.id, number: n.ncr_number || "NCR", title: n.title || "", owner: (n.owner || "").trim() || "No owner named", daysLate: late(n.due_date, now) ?? 0, href: href("/ncr-capa", { view: "register", selected: n.id }) })),
    ...overdueActionList.map((a) => ({ kind: "Action" as const, id: a.id, number: a.action_number || "Action", title: a.title || "", owner: (a.owner || "").trim() || "No owner named", daysLate: late(a.due_date, now) ?? 0, href: href("/actions", { view: "register", selected: a.id }) })),
  ]
    .sort((a, b) => b.daysLate - a.daysLate || a.number.localeCompare(b.number))
    .slice(0, 8);

  const oldestAction = Math.max(0, ...overdueActionList.map((a) => late(a.due_date, now) ?? 0));
  const kpis: OverviewKpi[] = [
    { key: "ncr", label: "Overdue NCRs", value: String(overdueNcrList.length), detail: `of ${openNcrList.length} open (${pct(overdueNcrList.length, openNcrList.length)}%). Target ${stage.ncrOverdueMax}% or less`, tone: toneFor(pct(overdueNcrList.length, openNcrList.length)), href: href("/ncr-capa", { view: "register", list: "overdue" }) },
    { key: "actions", label: "Open Quality actions", value: String(openActionList.length), detail: overdueActionList.length ? `${overdueActionList.length} overdue, oldest ${oldestAction} days` : "None overdue", tone: overdueActionList.length ? "warn" : "ok", href: href("/actions", { view: "register", department: "Quality", status: "Open" }) },
    { key: "findings", label: "Open audit findings", value: String(openFindingList.length), detail: `${overdueFindingList.length} overdue. ${findings.length - openFindingList.length} closed. ${majors} major`, tone: overdueFindingList.length ? "warn" : "ok", href: href("/audits", { tab: "findings", view: "open-findings" }) },
    { key: "docs", label: "HSEQ documents overdue", value: String(hseqDocsOverdue), detail: `${docsInDate}% in date. All departments: ${allDepartmentDocsOverdue}`, tone: hseqDocsOverdue ? "bad" : "ok", href: href("/documents", { review: "Overdue" }) },
    { key: "audits", label: "Audits this month", value: `${monthHeld} / ${monthAudits.length}`, detail: `${monthAudits.length - monthHeld} still to do. ${auditOverdue} overdue overall`, tone: auditOverdue ? "warn" : "neutral", href: href("/audits", { month: monthKey }) },
    { key: "mocs", label: "Temporary MOCs expired", value: String(expiredTempMocs), detail: `${openMocs} MOCs open`, tone: expiredTempMocs ? "bad" : "ok", href: href("/moc", { attention: "open" }) },
  ];

  return { score, scoreTarget: stage.score, scoreFinalTarget: FINAL_TARGETS.score, targetStage: stage.label, headline, kpis, pressure, owners, teamOwned, openNcrs: openNcrList.length, ageing, targets, stuck, allDepartmentDocsOverdue, hseqDocsOverdue, openActions: openActionList.length, openFindings: openFindingList.length, openMocs, expiredTempMocs };
}
