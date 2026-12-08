"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { carriedToNextYear, planState, summarisePlan, auditsForYear, type PlanAudit, type PlanState } from "../lib/auditPlan";
import { summariseFindings, type BoardFinding } from "../lib/auditFindingsBoard";
import { nextChaseAllowed } from "../lib/ncrChase";

export type DashboardKpi = "held" | "overdue" | "findings" | "major";

type Props = {
  audits: PlanAudit[];
  year: number;
  canEdit: boolean;
  openFindings: BoardFinding[];
  findingsByType: Array<{ name: string; open: number; closed: number }>;
  topProblems: Array<{ name: string; findings: number; riskScore: number; auditNumbers: string[]; frequency: string }>;
  chaseReady: boolean;
  lastChaseByOwner: Record<string, string>;
  chasingOwner: string;
  onKpi: (kpi: DashboardKpi) => void;
  onOpenAudit: (auditId: string) => void;
  onMarkComplete: (auditId: string) => void;
  onSetMonth: (auditId: string, month: string) => void;
  onRemove: (auditId: string) => void;
  onOpenFindings: () => void;
  onChase: (ownerName: string) => void;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const tile: CSSProperties = { background: "#FFFFFF", border: "1px solid #D0D0CE", borderRadius: 14, padding: "14px 16px", display: "flex", flexDirection: "column", minWidth: 0, boxShadow: "0 1px 3px rgba(0, 0, 0, 0.06)" };
const panel: CSSProperties = { ...tile, height: 320 };
const panelTitle: CSSProperties = { margin: "0 0 8px", fontSize: 12, fontWeight: 800, letterSpacing: "0.05em", textTransform: "uppercase", color: "#005670" };
const rowGrid: CSSProperties = { display: "grid", gap: 14, marginBottom: 14, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))" };
const kpiGrid: CSSProperties = { ...rowGrid, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))" };
const listRow: CSSProperties = { display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", borderTop: "1px solid #D0D0CE", padding: "8px 0", fontSize: 13 };
const smallBtn = (alt = false): CSSProperties => ({ font: "inherit", fontSize: 12, fontWeight: 700, border: "none", borderRadius: 8, padding: "6px 11px", cursor: "pointer", whiteSpace: "nowrap", background: alt ? "#EEF7F8" : "#005670", color: alt ? "#005670" : "#FFFFFF" });
const linkBtn: CSSProperties = { font: "inherit", fontSize: 12, fontWeight: 700, color: "#005670", background: "none", border: "none", padding: "8px 0 0", cursor: "pointer", textAlign: "left" };
const selectStyle: CSSProperties = { font: "inherit", fontSize: 12, border: "1px solid #D0D0CE", borderRadius: 8, padding: "5px 8px", background: "#FFFFFF", color: "#000000", maxWidth: 150 };
const pill = (bg: string, color: string): CSSProperties => ({ fontSize: 11, fontWeight: 800, padding: "1px 8px", borderRadius: 999, marginLeft: 6, background: bg, color });

const segColour: Record<Exclude<PlanState, "cancelled">, CSSProperties> = {
  held: { background: "#005670" },
  flag: { background: "#FFAD00" },
  over: { background: "#F93822" },
  progress: { background: "#63B1BC" },
  plan: { background: "#FFFFFF", border: "1px dashed #53565A" },
};

function Kpi({ value, label, tone, onClick }: { value: string; label: string; tone: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} style={{ ...tile, height: 96, justifyContent: "center", textAlign: "left", font: "inherit", cursor: "pointer" }} title={`Open: ${label}`}>
      <span style={{ fontSize: 28, fontWeight: 800, lineHeight: 1.05, color: tone }}>{value}</span>
      <span style={{ fontSize: 12, color: "#53565A" }}>{label}</span>
    </button>
  );
}

export default function AuditDashboard(props: Props) {
  const { audits, year, canEdit, openFindings, findingsByType, topProblems } = props;
  const today = new Date();
  const [showAll, setShowAll] = useState(false);
  const [showTop, setShowTop] = useState(false);

  const plan = useMemo(() => summarisePlan(audits, year, today), [audits, year]); // eslint-disable-line react-hooks/exhaustive-deps
  const board = useMemo(() => summariseFindings(openFindings, today), [openFindings]); // eslint-disable-line react-hooks/exhaustive-deps
  const inYear = auditsForYear(audits, year).filter((audit) => planState(audit, today) !== "cancelled");
  const carried = carriedToNextYear(audits, year);

  const monthOptions = [
    ...Array.from({ length: 12 }, (_, i) => ({ key: `${year}-${String(i + 1).padStart(2, "0")}`, label: `${MONTHS[i]} ${year}` })),
    ...Array.from({ length: 12 }, (_, i) => ({ key: `${year + 1}-${String(i + 1).padStart(2, "0")}`, label: `${MONTHS[i]} ${year + 1} (next year)` })),
  ];

  const perMonth = MONTHS.map((_, i) => {
    const key = `${year}-${String(i + 1).padStart(2, "0")}`;
    const list = inYear.filter((audit) => audit.audit_month === key);
    const counts = (["held", "flag", "over", "progress", "plan"] as const).map((state) => ({ state, n: list.filter((audit) => planState(audit, today) === state).length })).filter((c) => c.n > 0);
    return { key, list, counts };
  });
  const maxInMonth = Math.max(1, ...perMonth.map((m) => m.list.length));
  const thisMonthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const shown = showAll ? plan.decisions : plan.decisions.slice(0, 5);
  const lateOwners = board.owners.filter((owner) => owner.late.length > 0);
  const maxType = Math.max(1, ...findingsByType.map((t) => t.open + t.closed));
  const story = `${plan.held} of ${plan.total} audits held. ${plan.overdue} overdue${plan.toDoThisMonth ? `, ${plan.toDoThisMonth} to do this month` : ""}${plan.noMonth ? `, ${plan.noMonth} with no month` : ""}. ${board.total} findings open, ${board.late} overdue${board.late ? ` across ${board.lateOwners} ${board.lateOwners === 1 ? "person" : "people"}` : ""}.`;

  return (
    <section aria-label="Audits dashboard">
      <p style={{ margin: "0 0 14px", fontSize: 16, color: "#000000", lineHeight: 1.5 }}>{story}</p>

      <div style={kpiGrid}>
        <Kpi value={`${plan.held} of ${plan.total}`} label={`audits held in ${year}`} tone="#1E6B3A" onClick={() => props.onKpi("held")} />
        <Kpi value={String(plan.overdue + plan.flagged)} label="audits overdue or to update" tone="#8A5A00" onClick={() => props.onKpi("overdue")} />
        <Kpi value={String(board.late)} label="findings overdue" tone="#B3200F" onClick={() => props.onKpi("findings")} />
        <Kpi value={String(board.majors)} label="Major findings open" tone="#000000" onClick={() => props.onKpi("major")} />
      </div>

      <div style={rowGrid}>
        <div style={panel}>
          <h3 style={panelTitle}>{year} programme by month</h3>
          <div style={{ flex: 1, minHeight: 0 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(12, 1fr)", gap: 4, alignItems: "end", height: 200 }}>
              {perMonth.map((month, i) => (
                <div key={month.key} style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "stretch", gap: 2, height: "100%", fontSize: 11, textAlign: "center", color: "#53565A" }}>
                  {month.counts.map((c) => (
                    <div key={c.state} title={`${c.n} ${c.state === "flag" ? "held, status to update" : c.state === "over" ? "overdue" : c.state === "held" ? "held" : c.state === "progress" ? "in progress" : "planned"}`} style={{ borderRadius: 3, height: (c.n / maxInMonth) * 150, ...segColour[c.state as Exclude<PlanState, "cancelled">] }} />
                  ))}
                  <div style={{ fontWeight: 800, color: "#000000" }}>{month.list.length || ""}</div>
                  <div style={{ fontWeight: month.key === thisMonthKey ? 800 : 400, color: month.key === thisMonthKey ? "#005670" : "#53565A" }}>{MONTHS[i]}</div>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 11, color: "#53565A", marginTop: 8 }}>
              <span><i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2, background: "#005670", marginRight: 4 }} />Held</span>
              <span><i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2, background: "#FFAD00", marginRight: 4 }} />Held, status to update</span>
              <span><i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2, background: "#F93822", marginRight: 4 }} />Overdue</span>
              <span><i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2, background: "#FFFFFF", border: "1px dashed #53565A", marginRight: 4 }} />Planned</span>
            </div>
            {carried.length > 0 ? <div style={{ fontSize: 12, color: "#53565A", marginTop: 6 }}>{carried.length} audit{carried.length === 1 ? "" : "s"} carried over to {year + 1}.</div> : null}
          </div>
        </div>

        <div style={panel}>
          <h3 style={panelTitle}>Needs a decision</h3>
          <div style={{ flex: 1, overflow: "auto", minHeight: 0 }}>
            {plan.decisions.length === 0 ? <p style={{ margin: 0, color: "#53565A" }}>Nothing needs a decision.</p> : null}
            {shown.map((decision, index) => (
              <div key={index} style={{ ...listRow, borderTop: index ? "1px solid #D0D0CE" : "none", alignItems: "flex-start" }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  {decision.kind === "this-month" ? (
                    <strong>{decision.audits.length} audits planned this month</strong>
                  ) : (
                    <button type="button" onClick={() => props.onOpenAudit(decision.audit.id)} style={{ font: "inherit", fontWeight: 800, background: "none", border: "none", padding: 0, color: "#005670", cursor: "pointer", textAlign: "left" }}>
                      {decision.audit.audit_number} {decision.audit.title}
                    </button>
                  )}
                  <div style={{ fontSize: 12, color: "#53565A" }}>{decision.kind === "this-month" ? decision.audits.map((a) => a.title).join(", ") + ". Realistic in the time left?" : decision.text}</div>
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
                  {decision.kind === "mark-complete" ? (
                    <button type="button" style={smallBtn()} disabled={!canEdit} onClick={() => props.onMarkComplete(decision.audit.id)}>Mark complete</button>
                  ) : null}
                  {decision.kind === "reschedule" || decision.kind === "no-month" ? (
                    <>
                      <select
                        style={selectStyle}
                        disabled={!canEdit}
                        aria-label={`Month for ${decision.audit.audit_number}`}
                        value=""
                        onChange={(event) => event.target.value && props.onSetMonth(decision.audit.id, event.target.value)}
                      >
                        <option value="">{decision.kind === "reschedule" ? "Reschedule..." : "Schedule or carry over..."}</option>
                        {monthOptions.map((month) => (
                          <option key={month.key} value={month.key}>{month.label}</option>
                        ))}
                      </select>
                      <button type="button" style={smallBtn(true)} disabled={!canEdit} onClick={() => props.onRemove(decision.audit.id)} title="Set to Cancelled and take it out of the programme totals">
                        Remove
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
          {plan.decisions.length > 5 ? (
            <button type="button" style={linkBtn} onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Show fewer" : `Show all ${plan.decisions.length}`}
            </button>
          ) : null}
        </div>
      </div>

      <div style={rowGrid}>
        <div style={panel}>
          <h3 style={panelTitle}>Late findings by owner</h3>
          <div style={{ flex: 1, overflow: "auto", minHeight: 0 }}>
            {lateOwners.length === 0 ? <p style={{ margin: 0, color: "#53565A" }}>No findings are overdue.</p> : null}
            {lateOwners.slice(0, 6).map((owner, index) => {
              const last = props.lastChaseByOwner[owner.owner.toLowerCase()];
              const wait = nextChaseAllowed(last, today);
              const named = owner.owner !== "No owner named";
              return (
                <div key={owner.owner} style={{ ...listRow, borderTop: index ? "1px solid #D0D0CE" : "none" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong>{owner.owner}</strong>
                    <span style={pill("#FDE3DF", "#B3200F")}>{owner.late.length} overdue</span>
                    <span style={pill("#FFF1CC", "#8A5A00")}>worst {owner.worstDays}d</span>
                    <div style={{ height: 8, borderRadius: 4, background: "#ECECE7", overflow: "hidden", display: "flex", marginTop: 6 }} aria-hidden="true">
                      <div style={{ width: `${(owner.late.length / owner.findings.length) * 100}%`, background: "#F93822" }} />
                      <div style={{ flex: 1, background: "#005670" }} />
                    </div>
                  </div>
                  {props.chaseReady && canEdit && named ? (
                    <button type="button" style={{ ...smallBtn(), opacity: wait || props.chasingOwner ? 0.5 : 1 }} disabled={Boolean(wait) || Boolean(props.chasingOwner)} onClick={() => props.onChase(owner.owner)} title={wait ? `Chased in the last 7 days. Possible again from ${wait.toLocaleDateString("en-GB")}.` : `Email ${owner.owner} one reminder listing their overdue findings`}>
                      {props.chasingOwner === owner.owner ? "Sending..." : "Chase"}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
          <button type="button" style={linkBtn} onClick={props.onOpenFindings}>Open the full findings board</button>
        </div>

        <div style={panel}>
          <h3 style={panelTitle}>{showTop ? "Top 5 problem audits and areas" : "Findings by audit type"}</h3>
          <div style={{ flex: 1, overflow: "auto", minHeight: 0 }}>
            {showTop ? (
              topProblems.length === 0 ? (
                <p style={{ margin: 0, color: "#53565A" }}>No audit findings available yet.</p>
              ) : (
                topProblems.map((item, index) => (
                  <div key={item.name} style={{ ...listRow, borderTop: index ? "1px solid #D0D0CE" : "none" }}>
                    <div style={{ minWidth: 0 }}>
                      <strong>#{index + 1} {item.name}</strong>
                      <div style={{ fontSize: 12, color: "#53565A" }}>{item.findings} findings, risk {item.riskScore}, {item.auditNumbers.join(", ")}</div>
                    </div>
                    <span style={pill(item.frequency === "Increase" ? "#FDE3DF" : "#ECECE7", item.frequency === "Increase" ? "#B3200F" : "#000000")}>{item.frequency}</span>
                  </div>
                ))
              )
            ) : (
              findingsByType.map((type, index) => (
                <div key={type.name} style={{ ...listRow, display: "block", borderTop: index ? "1px solid #D0D0CE" : "none" }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <strong>{type.name}</strong>
                    <span style={{ fontSize: 12, color: "#53565A" }}>{type.open} open, {type.closed} closed</span>
                  </div>
                  <div style={{ height: 8, borderRadius: 4, background: "#ECECE7", overflow: "hidden", display: "flex", marginTop: 6 }} aria-hidden="true">
                    <div style={{ width: `${(type.open / maxType) * 100}%`, background: "#FFAD00" }} />
                    <div style={{ width: `${(type.closed / maxType) * 100}%`, background: "#005670" }} />
                  </div>
                </div>
              ))
            )}
          </div>
          <button type="button" style={linkBtn} onClick={() => setShowTop((v) => !v)}>
            {showTop ? "Back to findings by audit type" : "Show the top 5 problem audits"}
          </button>
        </div>
      </div>
    </section>
  );
}
