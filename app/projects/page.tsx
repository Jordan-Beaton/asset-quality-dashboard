"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { ImsTopMetaRow } from "../../src/components/ImsPrimitives";
import { QualityPageHero } from "../../src/components/QualityPageHero";
import { AddProjectPanel } from "../../src/components/AddProjectPanel";
import { useImsPermissions } from "../../src/components/ImsPermissions";
import { getProject } from "../../src/lib/projectRegistry";
import { useProjectRegistry } from "../../src/lib/useProjectRegistry";

// Descriptions for the projects that have their own tailored dashboards. Any other project gets the standard one.
const KNOWN_BLURBS: Record<string, string> = {
  "wadden-sea": "ITP control, monthly report annexes, audit reporting, and the 8-week inspection lookahead.",
  "baltic-power": "ITP control, NOI planning, and evidence-based phase sign-off with external approval.",
};
const STANDARD_BLURB = "ITP control, NOI planning, the MOC register, and evidence-based phase sign-off.";

export default function ProjectsPage() {
  const { projects } = useProjectRegistry();
  const permissions = useImsPermissions();

  return (
    <main style={page}>
      <QualityPageHero
        label="Master Module"
        title="Project Management"
        description="Project-specific quality controls, document registers, reporting annexes, and delivery intelligence in one workspace."
      />
      <ImsTopMetaRow backHref="/home" backLabel="Back to IMS Home" status={<><strong>Status:</strong> Project Management ready.</>} />
      <section style={section}>
        <div>
          <div style={kicker}>Active projects</div>
          <h2 style={heading}>Project workspaces</h2>
        </div>
        <div className="ims-ws-split">
          <div className="ims-ws-list" role="list" style={list}>
            <div className="ims-ws-head" style={listHead}>
              <span>Code</span>
              <span>Workspace</span>
              <span>What it covers</span>
              <span />
            </div>
            {projects.map((project) => (
              <Link key={project.key} href={`/projects/${project.key}`} className="ims-ws-row" role="listitem" style={row}>
                <span style={code}>{getProject(project.key).abbreviation}</span>
                <strong style={rowTitle}>{project.key === "wadden-sea" ? "Wadden Sea Project" : project.name}</strong>
                <span className="ims-ws-what" style={what}>{KNOWN_BLURBS[project.key] || STANDARD_BLURB}</span>
                <span style={cta}>Open →</span>
              </Link>
            ))}
          </div>
          <Link href="/inspections" className="ims-ws-cross" style={crossPanel}>
            <div>
              <div style={kicker}>All projects</div>
              <strong style={crossTitle}>Overall Inspections</strong>
              <p style={crossCopy}>Cross-project 8-week lookahead of who is covering what, including manual entries, fully filterable for client-ready exports.</p>
            </div>
            <span style={cta}>Open Overall Inspections →</span>
          </Link>
        </div>
      </section>
      {permissions.isAdmin ? <AddProjectPanel /> : null}
    </main>
  );
}

const page: CSSProperties = { display: "grid", gap: 20 };
const section: CSSProperties = { background: "#fff", border: "1px solid #D0D0CE", borderRadius: 20, padding: 20, display: "grid", gap: 14 };
const kicker: CSSProperties = { color: "#005670", textTransform: "uppercase", letterSpacing: ".1em", fontWeight: 900, fontSize: 12 };
const heading: CSSProperties = { margin: "4px 0 0", color: "#53565A", fontSize: 22 };
const list: CSSProperties = { border: "1px solid #D0D0CE", borderRadius: 12, overflow: "hidden", alignSelf: "start" };
const listHead: CSSProperties = { padding: "8px 14px", background: "#ECECE7", color: "#53565A", fontSize: 11, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase" };
const row: CSSProperties = { padding: "10px 14px", borderTop: "1px solid #D0D0CE", textDecoration: "none", color: "inherit" };
const code: CSSProperties = { color: "#53565A", fontWeight: 900, letterSpacing: ".1em", fontSize: 12 };
const rowTitle: CSSProperties = { color: "#53565A", fontSize: 15 };
const what: CSSProperties = { color: "#53565A", fontSize: 13, lineHeight: 1.45, minWidth: 0 };
const cta: CSSProperties = { color: "#005670", fontWeight: 900, fontSize: 13, whiteSpace: "nowrap" };
const crossPanel: CSSProperties = { border: "1px dashed #005670", borderRadius: 14, padding: "16px 18px", background: "#ECECE7", textDecoration: "none", color: "inherit", display: "grid", alignContent: "space-between", gap: 12 };
const crossTitle: CSSProperties = { display: "block", margin: "5px 0 0", fontSize: 17, color: "#53565A" };
const crossCopy: CSSProperties = { margin: "6px 0 0", color: "#53565A", fontSize: 13, lineHeight: 1.5 };
