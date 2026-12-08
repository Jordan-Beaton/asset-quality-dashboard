"use client";

import type { CSSProperties } from "react";
import { auditsForYear, planState, summarisePlan, type PlanAudit, type PlanState } from "../lib/auditPlan";

type Props = {
  audits: PlanAudit[];
  year: number;
  canEdit: boolean;
  onOpen: (auditId: string) => void;
  onMarkComplete: (auditId: string) => void;
  onSetMonth: (auditId: string, month: string) => void;
};

const chipStyles: Record<Exclude<PlanState, "cancelled">, CSSProperties> = {
  held: { background: "#EEF7F8", color: "#005670", border: "1px solid #63B1BC" },
  flag: { background: "#FFF1CC", color: "#8A5A00", border: "1px solid #FFAD00" },
  over: { background: "#FDE3DF", color: "#B3200F", border: "1px solid #F93822" },
  progress: { background: "#EEF7F8", color: "#000000", border: "1px solid #005670" },
  plan: { background: "#FFFFFF", color: "#000000", border: "1px dashed #53565A" },
};

const chipBase: CSSProperties = {
  display: "block",
  width: "100%",
  textAlign: "left",
  font: "inherit",
  fontSize: 11,
  lineHeight: 1.25,
  borderRadius: 6,
  padding: "5px 7px",
  marginBottom: 5,
  cursor: "pointer",
};

const cardStyle: CSSProperties = { background: "#FFFFFF", border: "1px solid #D0D0CE", borderRadius: 14, padding: "16px 18px", marginBottom: 14, boxShadow: "0 1px 3px rgba(0, 0, 0, 0.06)" };
const headingStyle: CSSProperties = { margin: "0 0 4px", fontSize: 16, color: "#005670" };
const subStyle: CSSProperties = { margin: "0 0 10px", fontSize: 13, color: "#53565A" };
const smallBtn: CSSProperties = { font: "inherit", fontSize: 12, fontWeight: 700, border: "none", borderRadius: 8, padding: "6px 12px", cursor: "pointer", background: "#005670", color: "#FFFFFF" };
const selectStyle: CSSProperties = { font: "inherit", fontSize: 12, border: "1px solid #D0D0CE", borderRadius: 8, padding: "5px 8px", background: "#FFFFFF", color: "#000000" };

const monthLabel = (year: number, month: number) => new Date(year, month - 1, 1).toLocaleDateString("en-GB", { month: "short" });

function Bar({ value, total }: { value: number; total: number }) {
  return (
    <div style={{ height: 8, borderRadius: 4, background: "#ECECE7", overflow: "hidden", minWidth: 70 }} aria-hidden="true">
      <div style={{ width: `${total ? Math.round((value / total) * 100) : 0}%`, height: "100%", background: "#005670" }} />
    </div>
  );
}

export default function AuditYearPlanner({ audits, year, canEdit, onOpen, onMarkComplete, onSetMonth }: Props) {
  const today = new Date();
  const summary = summarisePlan(audits, year, today);
  const inYear = auditsForYear(audits, year).filter((audit) => planState(audit, today) !== "cancelled");
  const thisMonthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const monthOptions = Array.from({ length: 12 }, (_, index) => ({ key: `${year}-${String(index + 1).padStart(2, "0")}`, label: `${monthLabel(year, index + 1)} ${year}` }));

  return (
    <section aria-label={`${year} audit programme plan`}>
      <div style={{ ...cardStyle, fontSize: 16, lineHeight: 1.5, color: "#000000" }}>{summary.story}</div>

      <div style={cardStyle}>
        <h3 style={headingStyle}>{year} programme by month</h3>
        <p style={subStyle}>Select an audit to open it. Dashed = still to do, blue = held, amber = held but still marked overdue, red = overdue.</p>
        <div style={{ overflowX: "auto" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(12, minmax(118px, 1fr))", gap: 6, minWidth: 1450 }}>
            {monthOptions.map((month, index) => {
              const list = inYear.filter((audit) => audit.audit_month === month.key);
              const held = list.filter((audit) => ["held", "flag"].includes(planState(audit, today))).length;
              const isNow = month.key === thisMonthKey;
              return (
                <div key={month.key} style={{ background: isNow ? "#EEF7F8" : "#F4F8F8", border: isNow ? "2px solid #005670" : "1px solid #D0D0CE", borderRadius: 8, padding: 6, minHeight: 110 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 800, color: "#000000" }}>
                    <span>{monthLabel(year, index + 1)}</span>
                    <span style={{ color: "#53565A", fontWeight: 600 }}>{list.length ? `${held}/${list.length}` : ""}</span>
                  </div>
                  <div style={{ fontSize: 11, color: "#53565A", marginBottom: 5 }}>{isNow ? "this month" : ""}</div>
                  {list.map((audit) => {
                    const state = planState(audit, today) as Exclude<PlanState, "cancelled">;
                    return (
                      <button key={audit.id} type="button" onClick={() => onOpen(audit.id)} title={`${audit.audit_number} ${audit.title}`} style={{ ...chipBase, ...chipStyles[state] }}>
                        <strong style={{ display: "block" }}>{audit.audit_number}</strong>
                        {audit.title.length > 26 ? `${audit.title.slice(0, 25)}...` : audit.title}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 14 }}>
        <div style={cardStyle}>
          <h3 style={headingStyle}>Needs a decision</h3>
          <p style={subStyle}>Only audits where something has to change. Anything on track stays out of the way.</p>
          {summary.decisions.length === 0 ? (
            <p style={{ margin: 0, color: "#53565A" }}>Nothing needs a decision.</p>
          ) : (
            <div style={{ display: "grid", gap: 0 }}>
              {summary.decisions.map((decision, index) => (
                <div key={index} style={{ display: "flex", gap: 10, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", borderTop: index ? "1px solid #D0D0CE" : "none", padding: "9px 0" }}>
                  <div style={{ minWidth: 0, flex: "1 1 220px" }}>
                    {decision.kind === "this-month" ? (
                      <strong>{decision.audits.map((audit) => audit.title).join(", ")}</strong>
                    ) : (
                      <button type="button" onClick={() => onOpen(decision.audit.id)} style={{ font: "inherit", fontWeight: 800, background: "none", border: "none", padding: 0, color: "#005670", cursor: "pointer", textAlign: "left" }}>
                        {decision.audit.audit_number} {decision.audit.title}
                      </button>
                    )}
                    <div style={{ fontSize: 12, color: "#53565A" }}>{decision.text}</div>
                  </div>
                  {decision.kind === "mark-complete" ? (
                    <button type="button" style={smallBtn} disabled={!canEdit} onClick={() => onMarkComplete(decision.audit.id)} title={canEdit ? "Set this audit to Completed" : "Needs Edit permission for this IMS area"}>
                      Mark complete
                    </button>
                  ) : null}
                  {decision.kind === "reschedule" || decision.kind === "no-month" ? (
                    <select
                      style={selectStyle}
                      disabled={!canEdit}
                      aria-label={`Month for ${decision.audit.audit_number}`}
                      value=""
                      onChange={(event) => event.target.value && onSetMonth(decision.audit.id, event.target.value)}
                    >
                      <option value="">{decision.kind === "reschedule" ? "Reschedule..." : "Schedule..."}</option>
                      {monthOptions.map((month) => (
                        <option key={month.key} value={month.key}>
                          {month.label}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <div style={cardStyle}>
            <h3 style={headingStyle}>Who is leading what</h3>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <tbody>
                {summary.byLead.map((row) => (
                  <tr key={row.name} style={{ borderTop: "1px solid #D0D0CE" }}>
                    <td style={{ padding: "6px 4px" }}>{row.name}</td>
                    <td style={{ padding: "6px 4px", whiteSpace: "nowrap" }}>{row.held} of {row.total}</td>
                    <td style={{ padding: "6px 4px", width: "35%" }}><Bar value={row.held} total={row.total} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={cardStyle}>
            <h3 style={headingStyle}>By audit type</h3>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <tbody>
                {summary.byType.map((row) => (
                  <tr key={row.name} style={{ borderTop: "1px solid #D0D0CE" }}>
                    <td style={{ padding: "6px 4px" }}>{row.name}</td>
                    <td style={{ padding: "6px 4px", whiteSpace: "nowrap" }}>{row.held} of {row.total}</td>
                    <td style={{ padding: "6px 4px", width: "35%" }}><Bar value={row.held} total={row.total} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
