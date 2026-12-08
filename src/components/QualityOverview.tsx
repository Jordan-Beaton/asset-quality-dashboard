"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { HOW_COUNTED, type QualityOverview as Overview, type Tone } from "../lib/qualityOverview";

type Props = {
  overview: Overview;
  year: number;
  isLoading: boolean;
  canChase: boolean;
  onChased: () => void;
};

const TONE: Record<Tone, string> = { bad: "#B3200F", warn: "#8A5A00", ok: "#1E6B3A", neutral: "#000000" };
const BAR: Record<Tone, string> = { bad: "#F93822", warn: "#FFAD00", ok: "#005670", neutral: "#53565A" };

const card: CSSProperties = { background: "#FFFFFF", border: "1px solid #D0D0CE", borderRadius: 14, padding: "16px 18px", minWidth: 0, boxShadow: "0 1px 3px rgba(0, 0, 0, 0.06)" };
const grid2: CSSProperties = { display: "grid", gap: 14, marginBottom: 14, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))" };
const h2: CSSProperties = { margin: "0 0 4px", fontSize: 16, color: "#005670" };
const sub: CSSProperties = { margin: "0 0 10px", fontSize: 13, color: "#53565A" };
const smallBtn: CSSProperties = { font: "inherit", fontSize: 12, fontWeight: 700, border: "none", borderRadius: 8, padding: "6px 12px", cursor: "pointer", background: "#EEF7F8", color: "#005670", whiteSpace: "nowrap", textDecoration: "none", display: "inline-block" };

function Bar({ parts }: { parts: Array<{ width: number; colour: string }> }) {
  return (
    <div style={{ display: "flex", height: 14, borderRadius: 4, overflow: "hidden", background: "#ECECE7" }} aria-hidden="true">
      {parts.map((p, i) => (
        <div key={i} style={{ width: `${p.width}%`, background: p.colour }} />
      ))}
    </div>
  );
}

export default function QualityOverview({ overview, year, isLoading, canChase, onChased }: Props) {
  const [message, setMessage] = useState("");
  const [chasingId, setChasingId] = useState("");
  const dash = (value: string | number) => (isLoading ? "-" : value);
  const scoreColour = overview.score >= overview.scoreTarget ? "#005670" : overview.score >= 50 ? "#FFAD00" : "#F93822";
  const maxOwner = Math.max(1, ...overview.owners.map((o) => o.open));
  const shownOwners = overview.owners.slice(0, 4);
  const restOwners = overview.owners.slice(4);

  async function chase(item: Overview["stuck"][number]) {
    if (!window.confirm(`Email a reminder about ${item.number} to ${item.owner}?`)) return;
    setChasingId(item.id);
    try {
      const response = await fetch("/api/ncr-chase", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ncrId: item.id }) });
      const result = (await response.json().catch(() => ({}))) as { error?: string; ownerName?: string };
      if (!response.ok) alert(result.error || "The reminder could not be sent.");
      else {
        setMessage(`Reminder emailed to ${result.ownerName || item.owner} about ${item.number}.`);
        onChased();
      }
    } catch {
      alert("The reminder could not be sent. Check your connection and try again.");
    } finally {
      setChasingId("");
    }
  }

  return (
    <section aria-label="Quality overview">
      <div style={{ ...card, background: "#005670", border: "1px solid #005670", marginBottom: 14, display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ minWidth: 0, flex: "1 1 420px" }}>
          <h2 style={{ margin: 0, fontSize: 21, lineHeight: 1.3, color: "#FFFFFF", textWrap: "balance" }}>{isLoading ? "Loading the quality position..." : overview.headline}</h2>
          <div style={{ color: "#EEF7F8", opacity: 0.9, marginTop: 6, fontSize: 13 }}>Quality Management, reporting year {year}</div>
        </div>
        <Link href="/reports" style={{ ...smallBtn, background: "#FFFFFF", color: "#005670", padding: "9px 16px", fontSize: 13 }}>Open the monthly report</Link>
      </div>

      <div style={{ display: "grid", gap: 14, marginBottom: 14, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))" }}>
        <div style={{ ...card, display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 96, height: 96, borderRadius: "50%", flex: "none", display: "grid", placeItems: "center", background: `conic-gradient(${scoreColour} ${overview.score * 3.6}deg, #ECECE7 0deg)` }}>
            <div style={{ width: 72, height: 72, borderRadius: "50%", background: "#FFFFFF", display: "grid", placeItems: "center", fontSize: 26, fontWeight: 800 }}>{dash(overview.score)}</div>
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, color: "#005670" }}>Control score</h3>
            <div style={{ fontWeight: 800, color: overview.score >= overview.scoreTarget ? "#1E6B3A" : "#8A5A00" }}>{overview.score >= overview.scoreTarget ? "On track" : "Needs attention"}</div>
            <div style={{ fontSize: 12, color: "#53565A" }}>Target {overview.scoreTarget} by {overview.targetStage}, then {overview.scoreFinalTarget}+</div>
          </div>
        </div>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))" }}>
          {overview.kpis.map((kpi) => (
            <Link key={kpi.key} href={kpi.href} style={{ ...card, padding: "12px 14px", textDecoration: "none", color: "inherit", display: "block" }}>
              <span style={{ display: "block", fontSize: 12, color: "#53565A" }}>{kpi.label}</span>
              <strong style={{ display: "block", fontSize: 26, lineHeight: 1.15, color: TONE[kpi.tone] }}>{dash(kpi.value)}</strong>
              <span style={{ fontSize: 12, color: "#53565A" }}>{isLoading ? "" : kpi.detail}</span>
            </Link>
          ))}
        </div>
      </div>

      <details style={{ ...card, padding: "10px 16px", marginBottom: 14 }}>
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>How every number is counted</summary>
        <p style={{ margin: "8px 0 0", color: "#53565A", fontSize: 13 }}>{HOW_COUNTED}</p>
        {overview.allDepartmentDocsOverdue !== overview.hseqDocsOverdue ? (
          <p style={{ margin: "8px 0 0", color: "#53565A", fontSize: 13 }}>
            Documents: {overview.hseqDocsOverdue} HSEQ documents are overdue for review; across every department the figure is {overview.allDepartmentDocsOverdue}.
          </p>
        ) : null}
      </details>

      <div style={grid2}>
        <div style={card}>
          <h3 style={h2}>Where the pressure is</h3>
          <p style={sub}>Share of open items that are overdue. Select an area to open it.</p>
          {overview.pressure.map((row) => (
            <Link key={row.key} href={row.href} style={{ display: "grid", gridTemplateColumns: "120px 1fr 48px", gap: 10, alignItems: "center", padding: "7px 0", fontSize: 13, textDecoration: "none", color: "inherit" }}>
              <span>{row.label}</span>
              <Bar parts={[{ width: row.share, colour: BAR[row.tone] }]} />
              <strong style={{ textAlign: "right", color: TONE[row.tone] }} title={`${row.overdue} of ${row.base}`}>{dash(`${row.share}%`)}</strong>
            </Link>
          ))}
        </div>

        <div style={card}>
          <h3 style={h2}>Who is carrying the open NCRs</h3>
          <p style={sub}>{overview.openNcrs} open NCRs by owner</p>
          {shownOwners.map((o) => (
            <div key={o.owner} style={{ display: "grid", gridTemplateColumns: "150px 1fr 28px", gap: 10, alignItems: "center", padding: "6px 0", fontSize: 13 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={o.owner}>{o.owner}</span>
              <Bar parts={[{ width: (o.open / maxOwner) * 100, colour: o.team ? "#FFAD00" : "#005670" }]} />
              <strong style={{ textAlign: "right" }}>{dash(o.open)}</strong>
            </div>
          ))}
          {restOwners.length ? (
            <div style={{ display: "grid", gridTemplateColumns: "150px 1fr 28px", gap: 10, alignItems: "center", padding: "6px 0", fontSize: 13 }}>
              <span>{restOwners.length} others</span>
              <Bar parts={[{ width: (restOwners.reduce((s, o) => s + o.open, 0) / maxOwner) * 100, colour: "#63B1BC" }]} />
              <strong style={{ textAlign: "right" }}>{restOwners.reduce((s, o) => s + o.open, 0)}</strong>
            </div>
          ) : null}
          {overview.teamOwned > 0 ? (
            <div style={{ background: "#FFF1CC", color: "#000000", borderRadius: 10, padding: "10px 12px", fontSize: 13, marginTop: 8 }}>
              <strong>{overview.teamOwned} NCR{overview.teamOwned === 1 ? " has" : "s have"} a team or no one as owner, not a person.</strong>{" "}
              <Link href="/ncr-capa?view=register&group=owner" style={{ color: "#005670", fontWeight: 700 }}>See them by owner</Link>
            </div>
          ) : null}
        </div>
      </div>

      <div style={grid2}>
        <div style={card}>
          <h3 style={h2}>How old are the open items?</h3>
          <p style={sub}>Days past due</p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12, color: "#53565A", marginBottom: 8 }}>
            {[["Not due", "#005670"], ["1 to 30", "#FFAD00"], ["31 to 90", "#FF9C8E"], ["Over 90", "#F93822"]].map(([label, colour]) => (
              <span key={label}><i style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: colour, marginRight: 5 }} />{label}</span>
            ))}
          </div>
          {overview.ageing.map((row) => {
            const total = Math.max(1, row.open);
            return (
              <div key={row.label} style={{ marginBottom: 10, fontSize: 13 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}><span>{row.label}</span><span style={{ color: "#53565A" }}>{row.open} open</span></div>
                <Bar parts={[
                  { width: (row.buckets.notDue / total) * 100, colour: "#005670" },
                  { width: (row.buckets.d1to30 / total) * 100, colour: "#FFAD00" },
                  { width: (row.buckets.d31to90 / total) * 100, colour: "#FF9C8E" },
                  { width: (row.buckets.over90 / total) * 100, colour: "#F93822" },
                ]} />
              </div>
            );
          })}
        </div>

        <div style={card}>
          <h3 style={h2}>Control health against target</h3>
          <p style={sub}>Black marker = the next target ({overview.targetStage}). The final target is in brackets.</p>
          {overview.targets.map((t) => (
            <div key={t.key} style={{ display: "grid", gridTemplateColumns: "120px 1fr 46px", gap: 10, alignItems: "center", padding: "7px 0", fontSize: 13 }}>
              <span>{t.label}</span>
              <div style={{ position: "relative", height: 12, background: "#ECECE7", borderRadius: 6 }}>
                <div style={{ width: `${Math.min(100, t.value)}%`, height: "100%", borderRadius: 6, background: t.met ? "#005670" : "#FFAD00" }} />
                <div style={{ position: "absolute", top: -3, left: `${Math.min(100, t.target)}%`, width: 2, height: 18, background: "#000000" }} title={`Target ${t.direction === "atMost" ? "at most " : ""}${t.target}% (final ${t.finalTarget}%)`} />
              </div>
              <strong style={{ textAlign: "right", color: t.met ? "#1E6B3A" : "#8A5A00" }}>{dash(`${t.value}%`)}</strong>
            </div>
          ))}
          <p style={{ margin: "8px 0 0", fontSize: 12, color: "#53565A" }}>
            {overview.targets.map((t) => `${t.label} ${t.direction === "atMost" ? "at most " : ""}${t.target}% (${t.finalTarget}%)`).join(". ")}.
          </p>
        </div>
      </div>

      <div style={{ ...card, marginBottom: 14 }}>
        <h3 style={h2}>Decide this week</h3>
        <p style={sub}>The oldest overdue items. Chase emails the owner, at most once every 7 days per item, and is logged on the record.</p>
        {message ? <div style={{ background: "#EEF7F8", borderRadius: 10, padding: "8px 12px", fontSize: 13, marginBottom: 8 }}>{message}</div> : null}
        {overview.stuck.length === 0 ? (
          <p style={{ margin: 0, color: "#53565A" }}>Nothing is overdue.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr>
                  {["Record", "What", "Owner", "Past due", ""].map((h) => (
                    <th key={h} style={{ textAlign: "left", padding: "6px 8px", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.04em", color: "#53565A", borderBottom: "1px solid #D0D0CE" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {overview.stuck.map((item) => {
                  const named = item.owner !== "No owner named" && !/\bteam\b/i.test(item.owner);
                  return (
                    <tr key={`${item.kind}-${item.id}`} style={{ borderBottom: "1px solid #D0D0CE" }}>
                      <td style={{ padding: "8px", fontWeight: 800, whiteSpace: "nowrap" }}>{item.number}</td>
                      <td style={{ padding: "8px" }}>{item.title}</td>
                      <td style={{ padding: "8px" }}>{item.owner}</td>
                      <td style={{ padding: "8px", whiteSpace: "nowrap" }}><span style={{ background: "#FDE3DF", color: "#B3200F", fontWeight: 800, fontSize: 11, padding: "2px 8px", borderRadius: 999 }}>{item.daysLate} days</span></td>
                      <td style={{ padding: "8px", whiteSpace: "nowrap" }}>
                        {item.kind === "NCR" && named && canChase ? (
                          <button type="button" style={{ ...smallBtn, opacity: chasingId ? 0.5 : 1 }} disabled={Boolean(chasingId)} onClick={() => void chase(item)} title={`Email ${item.owner} a reminder`}>
                            {chasingId === item.id ? "Sending..." : "Chase"}
                          </button>
                        ) : null}{" "}
                        <Link href={item.href} style={smallBtn}>Open</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
