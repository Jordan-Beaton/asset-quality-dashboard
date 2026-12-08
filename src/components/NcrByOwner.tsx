"use client";

import type { CSSProperties } from "react";
import { daysPastDue } from "../lib/ncrChase";
import type { NcrOwnerGroup } from "../lib/ncrOwnerView";

type Props = {
  groups: NcrOwnerGroup[];
  canEdit: boolean;
  chaseReady: boolean;
  chasingOwner: string;
  onChase: (ownerName: string) => void;
  onOpenNcr: (ncrId: string) => void;
};

const pill = (bg: string, color: string): CSSProperties => ({ display: "inline-block", fontSize: 11, fontWeight: 800, padding: "2px 8px", borderRadius: 999, marginLeft: 6, background: bg, color });
const smallBtn: CSSProperties = { font: "inherit", fontSize: 12, fontWeight: 700, border: "none", borderRadius: 8, padding: "6px 12px", cursor: "pointer", background: "#005670", color: "#FFFFFF" };

export default function NcrByOwner({ groups, canEdit, chaseReady, chasingOwner, onChase, onOpenNcr }: Props) {
  const now = new Date();
  if (groups.length === 0) return <div style={{ padding: 16, color: "#53565A" }}>No open NCRs match the filters.</div>;
  return (
    <div>
      {groups.map((group, index) => (
        <div key={group.owner} style={{ borderTop: index ? "1px solid #D0D0CE" : "none", padding: "10px 0" }}>
          <div style={{ display: "flex", gap: 10, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
            <div>
              <strong>{group.owner}</strong> <span style={{ color: "#53565A", fontSize: 12 }}>{group.ncrs.length} open</span>
              {!group.named ? <span style={pill("#FFF1CC", "#8A5A00")}>Owner needed</span> : null}
              {group.late.length ? (
                <>
                  <span style={pill("#FDE3DF", "#B3200F")}>{group.late.length} overdue</span>
                  <span style={pill("#FFF1CC", "#8A5A00")}>worst {group.worstDays} days</span>
                </>
              ) : (
                <span style={pill("#EEF7F8", "#005670")}>none overdue</span>
              )}
              {group.high ? <span style={pill("#F93822", "#FFFFFF")}>{group.high} High</span> : null}
            </div>
            {chaseReady && canEdit && group.named && group.late.length > 0 ? (
              <button
                type="button"
                style={{ ...smallBtn, opacity: group.chasable.length === 0 || chasingOwner ? 0.5 : 1 }}
                disabled={group.chasable.length === 0 || Boolean(chasingOwner)}
                onClick={() => onChase(group.owner)}
                title={
                  group.chasable.length === 0
                    ? "All of this person's overdue NCRs were chased in the last 7 days."
                    : `Email ${group.owner} one reminder listing ${group.chasable.length} overdue NCR${group.chasable.length === 1 ? "" : "s"}`
                }
              >
                {chasingOwner === group.owner ? "Sending..." : "Chase"}
              </button>
            ) : null}
          </div>
          <details>
            <summary style={{ cursor: "pointer", color: "#005670", fontSize: 12, fontWeight: 700 }}>Show {group.ncrs.length} NCR{group.ncrs.length === 1 ? "" : "s"}</summary>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 6 }}>
                <thead>
                  <tr>
                    {["NCR", "Title", "Severity", "Due", "Status"].map((h) => (
                      <th key={h} style={{ textAlign: "left", padding: "6px 8px", fontSize: 11, textTransform: "uppercase", color: "#53565A" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {group.ncrs.map((ncr) => {
                    const days = daysPastDue(ncr.due_date ? ncr.due_date.slice(0, 10) : null, now);
                    return (
                      <tr key={ncr.id} style={{ borderTop: "1px solid #D0D0CE" }}>
                        <td style={{ padding: "6px 8px", fontWeight: 800 }}>
                          <button type="button" onClick={() => onOpenNcr(ncr.id)} style={{ font: "inherit", fontWeight: 800, background: "none", border: "none", padding: 0, color: "#005670", cursor: "pointer" }}>
                            {ncr.number}
                          </button>
                        </td>
                        <td style={{ padding: "6px 8px" }}>{ncr.title}</td>
                        <td style={{ padding: "6px 8px" }}>{ncr.severity}</td>
                        <td style={{ padding: "6px 8px" }}>
                          {ncr.due_date ? new Date(ncr.due_date).toLocaleDateString("en-GB") : "-"}{" "}
                          {days !== null && days > 0 ? <span style={{ color: "#B3200F", fontSize: 12 }}>{days} days late</span> : null}
                        </td>
                        <td style={{ padding: "6px 8px" }}>{ncr.status}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      ))}
    </div>
  );
}
