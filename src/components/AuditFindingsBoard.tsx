"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { FINDING_BANDS, findingBand, summariseFindings, type BoardFinding, type FindingBand } from "../lib/auditFindingsBoard";
import { daysPastDue, nextChaseAllowed } from "../lib/ncrChase";

type Props = {
  findings: BoardFinding[];
  canEdit: boolean;
  /** Chase is only offered once the finding history table exists. */
  chaseReady: boolean;
  /** Latest Chase per owner (lower case name), as an ISO time. */
  lastChaseByOwner: Record<string, string>;
  chasingOwner: string;
  onChase: (ownerName: string) => void;
};

const cardStyle: CSSProperties = { background: "#FFFFFF", border: "1px solid #D0D0CE", borderRadius: 14, padding: "16px 18px", marginBottom: 14, boxShadow: "0 1px 3px rgba(0, 0, 0, 0.06)" };
const pill = (bg: string, color: string): CSSProperties => ({ display: "inline-block", fontSize: 11, fontWeight: 800, padding: "2px 8px", borderRadius: 999, marginLeft: 6, background: bg, color });
const chipBtn = (active: boolean): CSSProperties => ({
  font: "inherit",
  fontSize: 12,
  fontWeight: 700,
  border: `1px solid ${active ? "#005670" : "#D0D0CE"}`,
  background: active ? "#005670" : "#FFFFFF",
  color: active ? "#FFFFFF" : "#000000",
  borderRadius: 999,
  padding: "5px 12px",
  cursor: "pointer",
});
const smallBtn: CSSProperties = { font: "inherit", fontSize: 12, fontWeight: 700, border: "none", borderRadius: 8, padding: "6px 12px", cursor: "pointer", background: "#005670", color: "#FFFFFF" };

const bandTone: Record<FindingBand, string> = { late30: "#B3200F", late: "#B3200F", soon: "#8A5A00", later: "#1E6B3A", nodate: "#53565A" };

export default function AuditFindingsBoard({ findings, canEdit, chaseReady, lastChaseByOwner, chasingOwner, onChase }: Props) {
  const [band, setBand] = useState<FindingBand | "all">("all");
  const [category, setCategory] = useState("All");
  const now = new Date();

  const summary = useMemo(() => summariseFindings(findings), [findings]);
  const visible = useMemo(
    () => findings.filter((f) => (band === "all" || findingBand(f) === band) && (category === "All" || f.category === category)),
    [findings, band, category]
  );
  const groups = useMemo(() => summariseFindings(visible).owners, [visible]);

  return (
    <section aria-label="Findings closure board" style={{ marginBottom: 14 }}>
      <div style={{ ...cardStyle, fontSize: 16, lineHeight: 1.5, color: "#000000" }}>{summary.story}</div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginBottom: 14 }}>
        {[{ key: "all" as const, label: "All open", count: summary.total }, ...FINDING_BANDS.map((b) => ({ key: b.key, label: b.label, count: summary.bandCounts[b.key] }))]
          .filter((item) => item.key !== "nodate" || item.count > 0)
          .map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={band === item.key}
              onClick={() => setBand(item.key)}
              style={{ textAlign: "left", font: "inherit", cursor: "pointer", background: "#FFFFFF", border: band === item.key ? "2px solid #005670" : "1px solid #D0D0CE", borderRadius: 12, padding: "10px 12px", color: "#000000" }}
            >
              <span style={{ display: "block", fontSize: 26, fontWeight: 800, lineHeight: 1.1, color: item.key === "all" ? "#000000" : bandTone[item.key] }}>{item.count}</span>
              <span style={{ fontSize: 12, color: "#53565A" }}>{item.label}</span>
            </button>
          ))}
      </div>

      <div style={cardStyle}>
        <h3 style={{ margin: "0 0 4px", fontSize: 16, color: "#005670" }}>By owner</h3>
        <p style={{ margin: "0 0 10px", fontSize: 13, color: "#53565A" }}>
          Who owns the open findings. Chase sends one email listing all of an owner&apos;s overdue findings, at most once every 7 days. Nothing repeats automatically.
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          {["All", "Major", "Minor", "OFI", "OBS"].map((c) => (
            <button key={c} type="button" aria-pressed={category === c} style={chipBtn(category === c)} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
        </div>

        {groups.length === 0 ? <p style={{ margin: 0, color: "#53565A" }}>Nothing matches.</p> : null}
        {groups.map((group, index) => {
          const last = lastChaseByOwner[group.owner.toLowerCase()];
          const wait = nextChaseAllowed(last, now);
          const named = group.owner !== "No owner named";
          return (
            <div key={group.owner} style={{ borderTop: index ? "1px solid #D0D0CE" : "none", padding: "10px 0" }}>
              <div style={{ display: "flex", gap: 10, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
                <div>
                  <strong>{group.owner}</strong> <span style={{ color: "#53565A", fontSize: 12 }}>{group.findings.length} open</span>
                  {group.late.length ? (
                    <>
                      <span style={pill("#FDE3DF", "#B3200F")}>{group.late.length} overdue</span>
                      <span style={pill("#FFF1CC", "#8A5A00")}>worst {group.worstDays} days</span>
                    </>
                  ) : (
                    <span style={pill("#EEF7F8", "#005670")}>none overdue</span>
                  )}
                  {group.majors ? <span style={pill("#F93822", "#FFFFFF")}>{group.majors} Major</span> : null}
                  {last ? <span style={{ fontSize: 12, color: "#53565A", marginLeft: 8 }}>chased {Math.max(0, Math.floor((now.getTime() - new Date(last).getTime()) / 86400000))}d ago</span> : null}
                </div>
                {chaseReady && canEdit && named && group.late.length > 0 ? (
                  <button
                    type="button"
                    style={{ ...smallBtn, opacity: wait || chasingOwner ? 0.5 : 1 }}
                    disabled={Boolean(wait) || Boolean(chasingOwner)}
                    title={wait ? `Chased in the last 7 days. Possible again from ${wait.toLocaleDateString("en-GB")}.` : `Email ${group.owner} about ${group.late.length} overdue finding${group.late.length === 1 ? "" : "s"}`}
                    onClick={() => onChase(group.owner)}
                  >
                    {chasingOwner === group.owner ? "Sending..." : "Chase"}
                  </button>
                ) : null}
              </div>
              <details>
                <summary style={{ cursor: "pointer", color: "#005670", fontSize: 12, fontWeight: 700 }}>Show {group.findings.length} finding{group.findings.length === 1 ? "" : "s"}</summary>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 6 }}>
                    <thead>
                      <tr>
                        {["Audit", "Ref", "Type", "Due", "Status"].map((h) => (
                          <th key={h} style={{ textAlign: "left", padding: "6px 8px", fontSize: 11, textTransform: "uppercase", color: "#53565A" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {group.findings.map((f) => {
                        const days = daysPastDue(f.due_date || null, now);
                        return (
                          <tr key={f.id} style={{ borderTop: "1px solid #D0D0CE" }}>
                            <td style={{ padding: "6px 8px" }}>{f.audit_number}</td>
                            <td style={{ padding: "6px 8px" }}>{f.reference}</td>
                            <td style={{ padding: "6px 8px" }}>{f.category}</td>
                            <td style={{ padding: "6px 8px" }}>
                              {f.due_date ? new Date(f.due_date).toLocaleDateString("en-GB") : "-"}{" "}
                              {days !== null && days > 0 ? <span style={{ color: "#B3200F", fontSize: 12 }}>{days} days late</span> : null}
                            </td>
                            <td style={{ padding: "6px 8px" }}>{f.status}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </details>
            </div>
          );
        })}
      </div>

      {summary.similarNames.length > 0 || summary.sharedReferences > 0 ? (
        <div style={{ ...cardStyle, background: "#FFF1CC", border: "1px solid #FFAD00", fontSize: 13 }}>
          <strong>Tidy-ups worth doing</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {summary.similarNames.map(([a, b]) => (
              <li key={a + b}>
                &ldquo;{a}&rdquo; and &ldquo;{b}&rdquo; look like one person with two spellings. Pick one name from the People register so reminders reach them.
              </li>
            ))}
            {summary.sharedReferences > 0 ? <li>{summary.sharedReferences} finding reference{summary.sharedReferences === 1 ? " is" : "s are"} used on more than one audit, so quote the audit number with the reference.</li> : null}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
