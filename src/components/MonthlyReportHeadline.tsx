"use client";

import type { CSSProperties } from "react";
import type { FigureRow } from "../lib/monthlyReportFigures";

type Props = {
  monthLabel: string;
  heroText: string;
  score: number;
  scoreTarget: number;
  targetStage: string;
  rows: FigureRow[];
  /** Why last month is blank, or where this month's figures come from. */
  basisNote: string;
};

const trendColour = (trend: FigureRow["trend"]) => (trend === "better" ? "#1E6B3A" : trend === "worse" ? "#B3200F" : "#53565A");
const targetColour = (state: FigureRow["targetState"]) => (state === "hit" ? "#1E6B3A" : state === "miss" ? "#B3200F" : "#53565A");

export function MonthlyReportHeadline({ monthLabel, heroText, score, scoreTarget, targetStage, rows, basisNote }: Props) {
  return (
    <section style={{ display: "grid", gap: "16px", marginBottom: "20px" }} aria-label={`Headline figures for ${monthLabel}`}>
      <div style={heroStyle}>
        <div>
          <p style={{ margin: 0, fontSize: "18px", fontWeight: 800, lineHeight: 1.4, maxWidth: "62ch" }}>{heroText}</p>
          <p style={{ margin: "8px 0 0", fontSize: "12px", opacity: 0.88 }}>Worked out from the same figures as Quality Overview.</p>
        </div>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: "44px", fontWeight: 900, lineHeight: 1 }}>{score}</div>
          <div style={{ fontSize: "12px", opacity: 0.9 }}>Control score<br />Target {scoreTarget} ({targetStage})</div>
        </div>
      </div>

      <div style={cardStyle}>
        <div style={cardHeadStyle}>Headline figures <span style={{ fontWeight: 600, color: "#53565A" }}>{basisNote}</span></div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "560px" }}>
            <thead>
              <tr>
                <th style={thStyle}>Measure</th>
                <th style={{ ...thStyle, textAlign: "right" }}>This month</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Last month</th>
                <th style={{ ...thStyle, textAlign: "right" }}>Change</th>
                <th style={thStyle}>Target</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td style={tdStyle}>{row.label}</td>
                  <td style={{ ...tdStyle, textAlign: "right", fontWeight: 800 }}>{row.value}</td>
                  <td style={{ ...tdStyle, textAlign: "right" }}>{row.last}</td>
                  <td style={{ ...tdStyle, textAlign: "right", fontWeight: 800, color: trendColour(row.trend) }}>{row.change}</td>
                  <td style={{ ...tdStyle, color: targetColour(row.targetState), fontWeight: row.targetState === "none" ? 400 : 800 }}>{row.target}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

const heroStyle: CSSProperties = {
  background: "#005670",
  color: "#FFFFFF",
  borderRadius: "16px",
  padding: "20px 24px",
  display: "flex",
  flexWrap: "wrap",
  gap: "20px",
  alignItems: "center",
  justifyContent: "space-between",
};

const cardStyle: CSSProperties = { border: "1px solid #D0D0CE", borderRadius: "14px", overflow: "hidden", background: "#FFFFFF" };
const cardHeadStyle: CSSProperties = { padding: "12px 16px", background: "#EEF7F8", fontWeight: 900, color: "#005670", display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "baseline" };
const thStyle: CSSProperties = { padding: "10px 16px", textAlign: "left", fontSize: "11px", letterSpacing: "0.06em", textTransform: "uppercase", color: "#53565A", fontWeight: 900 };
const tdStyle: CSSProperties = { padding: "10px 16px", borderTop: "1px solid #D0D0CE", fontVariantNumeric: "tabular-nums" };
