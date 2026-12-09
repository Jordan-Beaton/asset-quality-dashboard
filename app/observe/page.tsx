"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, CSSProperties, FormEvent } from "react";
import { imsColours, imsInputStyle } from "../../src/components/imsTheme";
import { defaultObservationProjects } from "../../src/lib/observationProjects";
import { IMS_EVIDENCE_ACCEPT } from "../../src/lib/fileTypes";
import { compressImageForUpload, formatBytes, MAX_UPLOAD_BYTES } from "../../src/lib/imageCompress";

const reporterTypes = ["Employee", "Contractor", "Client", "Visitor", "Quick Fill"];
const observationTypes = ["Positive Observation", "Unsafe Act", "Unsafe Condition", "Environmental", "Quality / Process", "Other"];
const categories = ["People", "Equipment", "Environment", "Process", "Housekeeping", "Access / Egress", "Lifting", "Dropped Object", "PTW / Controls", "Welfare", "Other"];
const riskLevels = ["Low", "Medium", "High", "Immediate attention"];

function today() {
  return new Date().toISOString().slice(0, 10);
}

function currentTime() {
  const date = new Date();
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export default function PublicObservationPage() {
  const [reporterType, setReporterType] = useState("");
  const [message, setMessage] = useState("");
  const [submittedNumber, setSubmittedNumber] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([]);
  const [preparingPhotos, setPreparingPhotos] = useState(false);
  const [projects, setProjects] = useState<string[]>(defaultObservationProjects);
  const [vessels, setVessels] = useState<Array<{ name: string; projects: string[] }>>([]);
  const [canAddProject, setCanAddProject] = useState(false);
  const [selectedProject, setSelectedProject] = useState("");
  const [addProjectOpen, setAddProjectOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectNumber, setNewProjectNumber] = useState("");
  const [projectBusy, setProjectBusy] = useState(false);
  const [projectError, setProjectError] = useState("");

  // The project list, earlier Vessel / Worksite entries, and whether this person may add a project.
  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/hse-observations/options");
        if (!response.ok) return;
        const result = await response.json() as { projects?: string[]; vessels?: Array<{ name: string; projects: string[] }>; canAddProject?: boolean };
        if (Array.isArray(result.projects) && result.projects.length) setProjects(result.projects);
        if (Array.isArray(result.vessels)) setVessels(result.vessels);
        setCanAddProject(Boolean(result.canAddProject));
      } catch {
        // the built-in project list still works without the extra options
      }
    })();
  }, []);

  // Earlier entries for the chosen project come first in the suggestions.
  const vesselOptions = useMemo(() => {
    const forProject = vessels.filter((vessel) => selectedProject && vessel.projects.includes(selectedProject));
    const others = vessels.filter((vessel) => !forProject.includes(vessel));
    return [...forProject, ...others].map((vessel) => vessel.name);
  }, [selectedProject, vessels]);

  async function addProject() {
    if (projectBusy) return;
    setProjectBusy(true);
    setProjectError("");
    try {
      const response = await fetch("/api/hse-observations/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newProjectName, number: newProjectNumber }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; project?: string; projects?: string[] };
      if (response.status === 409 && result.project) {
        setSelectedProject(result.project);
        setProjectError(result.error || "");
        return;
      }
      if (!response.ok || !result.project) {
        setProjectError(result.error || "The project could not be added.");
        return;
      }
      if (Array.isArray(result.projects)) setProjects(result.projects);
      setSelectedProject(result.project);
      setNewProjectName("");
      setNewProjectNumber("");
      setAddProjectOpen(false);
    } catch {
      setProjectError("The project could not be added. Check your connection and try again.");
    } finally {
      setProjectBusy(false);
    }
  }

  const isQuickFill = reporterType === "Quick Fill";
  const hasSelectedReporterType = reporterType.length > 0;
  const headerText = useMemo(() => {
    if (submittedNumber) return "Observation submitted";
    return "Your observation starts here.";
  }, [submittedNumber]);

  function chooseReporterType(type: string) {
    setReporterType(type);
    if (submittedNumber) {
      setSubmittedNumber("");
      setMessage("");
    }
  }

  async function addEvidenceFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const picked = Array.from(input.files || []);
    // Let phone users take or select another photo without replacing the files already added.
    input.value = "";
    if (!picked.length) return;

    // Phone photos are shrunk first: the host refuses any submission over about 4.5 MB, which two full-size photos can exceed.
    setPreparingPhotos(true);
    const addedFiles = await Promise.all(picked.map((file) => compressImageForUpload(file)));
    setPreparingPhotos(false);

    setEvidenceFiles((current) => {
      const existing = new Set(current.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
      return [
        ...current,
        ...addedFiles.filter((file) => !existing.has(`${file.name}:${file.size}:${file.lastModified}`)),
      ];
    });
  }

  const evidenceBytes = evidenceFiles.reduce((total, file) => total + file.size, 0);
  const evidenceTooLarge = evidenceBytes > MAX_UPLOAD_BYTES;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (evidenceTooLarge) {
      setMessage(`Your photos total ${formatBytes(evidenceBytes)}, which is too large to send in one go (the limit is ${formatBytes(MAX_UPLOAD_BYTES)}). Remove one or two photos and submit again.`);
      return;
    }
    setSubmitting(true);
    setMessage("Submitting observation...");
    setSubmittedNumber("");

    try {
      const formData = new FormData(form);
      formData.set("reporter_type", reporterType);
      formData.delete("evidence");
      evidenceFiles.forEach((file) => formData.append("evidence", file, file.name));

      const response = await fetch("/api/hse-observations", {
        method: "POST",
        body: formData,
      });
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        setMessage(
          result.error ||
            (response.status === 413
              ? "Your photos are too large to send. Remove one or two photos and submit again."
              : `Observation could not be submitted (error ${response.status}). Please try again, and tell the Quality team if it keeps happening.`)
        );
        return;
      }

      setSubmittedNumber(result.observationNumber || "");
      setMessage(`Thank you. Your observation has been logged${result.observationNumber ? ` as ${result.observationNumber}` : ""}.`);
      form.reset();
      setSelectedProject("");
      setShowContact(false);
      setEvidenceFiles([]);
    } catch (error) {
      setMessage(`Observation could not be submitted: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="observe-page" style={pageStyle}>
      <section style={shellStyle}>
        <style>
          {`
            .observe-control { box-sizing: border-box; }
            .observe-control[type="date"],
            .observe-control[type="time"] {
              -webkit-appearance: none;
              appearance: none;
              display: block;
              width: 100% !important;
              min-width: 0 !important;
              max-width: 100% !important;
              text-align: left;
            }
            .observe-control[type="date"]::-webkit-date-and-time-value,
            .observe-control[type="time"]::-webkit-date-and-time-value {
              text-align: left;
              min-width: 0;
            }
            @media (max-width: 520px) {
              .ims-app-root .ims-page-container.ims-page-container--public {
                padding: 0 !important;
              }

              .observe-page {
                width: 100% !important;
                max-width: 100% !important;
                margin: 0 !important;
                padding: 12px !important;
              }

              .observe-header {
                grid-template-columns: minmax(0, 1fr) auto !important;
                justify-items: start !important;
                gap: 10px 12px !important;
                padding: 14px !important;
                border-radius: 16px !important;
              }

              .observe-logo {
                width: 142px !important;
              }

              .observe-three-rs-logo {
                width: 108px !important;
                justify-self: end !important;
              }

              .observe-header-copy {
                grid-column: 1 / -1 !important;
              }

              .observe-title {
                white-space: normal !important;
              }

              .observe-card {
                padding: 14px !important;
                border-radius: 16px !important;
              }

              body .ims-page-container.ims-page-container--public main.observe-page .observe-reporter-grid.observe-reporter-grid {
                grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
              }

              .observe-reporter-grid > button:last-child:nth-child(odd) {
                grid-column: 1 / -1;
              }

              .observe-control {
                min-width: 0 !important;
                max-width: 100% !important;
              }
            }
          `}
        </style>
        <header className="observe-header" style={headerStyle}>
          <Image className="observe-logo" src="/enshore-primary-logo-colour.svg" alt="Enshore" width={510} height={255} priority style={{ width: "170px", height: "auto" }} />
          <div className="observe-header-copy" style={headerCopyStyle}>
            <span style={eyebrowStyle}>HSE Management</span>
            <h1 className="observe-title" style={titleStyle}>{headerText}</h1>
            <p style={subtitleStyle}>Every observation helps make Enshore a safer place to work.</p>
          </div>
          <Image className="observe-three-rs-logo" src="/enshore-3rs-primary-rgb.jpg" alt="Recognise, Report, Resolve" width={1889} height={712} priority style={{ width: "145px", height: "auto" }} />
        </header>

        {message ? (
          <div style={submittedNumber ? successStyle : statusStyle}>
            <strong>{submittedNumber ? "Logged:" : "Status:"}</strong> {message}
          </div>
        ) : null}

        <section className="observe-card" style={cardStyle}>
            <h2 style={sectionTitleStyle}>Who is submitting?</h2>
            <div className="observe-reporter-grid" style={choiceGridStyle}>
              {reporterTypes.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => chooseReporterType(type)}
                  style={reporterType === type ? activeChoiceStyle : choiceStyle}
                >
                  {type}
                </button>
              ))}
            </div>
            {!hasSelectedReporterType ? (
              <p style={helperTextStyle}>Choose the route that best describes you. The form will open after selection.</p>
            ) : null}
        </section>

        {hasSelectedReporterType ? (
        <form onSubmit={handleSubmit} style={formStyle}>
          <section className="observe-card" style={cardStyle}>
            <div style={formHeaderRowStyle}>
              <h2 style={sectionTitleStyle}>Contact Details</h2>
              <button
                type="button"
                onClick={() => {
                  setReporterType("");
                  setSubmittedNumber("");
                  setMessage("");
                }}
                style={smallGhostButtonStyle}
              >
                Change
              </button>
            </div>
            <input type="hidden" name="reporter_type" value={reporterType} />
            {!isQuickFill ? (
              <div style={responsiveGridStyle}>
                <Field label="Name">
                  <input className="observe-control" name="reporter_name" style={inputStyle} placeholder="Your name" />
                </Field>
                <Field label="Company">
                  <input className="observe-control" name="reporter_company" style={inputStyle} placeholder="Company / organisation" />
                </Field>
              </div>
            ) : null}
            <button type="button" onClick={() => setShowContact((value) => !value)} style={ghostButtonStyle}>
              {showContact ? "Hide optional contact details" : "Add optional contact details"}
            </button>
            {showContact ? (
              <Field label="Contact details">
                <input className="observe-control" name="reporter_contact" style={inputStyle} placeholder="Phone or email if HSE needs to follow up" />
              </Field>
            ) : null}
          </section>

          <section className="observe-card" style={cardStyle}>
            <h2 style={sectionTitleStyle}>Observation details</h2>
            <div style={responsiveGridStyle}>
              <div style={fieldStyle}>
                <label htmlFor="observe-project" style={labelStyle}>Project</label>
                <div style={projectRowStyle}>
                  <select id="observe-project" className="observe-control" name="project" style={{ ...inputStyle, flex: 1, minWidth: 0 }} value={selectedProject} onChange={(event) => setSelectedProject(event.target.value)}>
                    <option value="">Select project</option>
                    {projects.map((project) => <option key={project} value={project}>{project}</option>)}
                  </select>
                  {canAddProject ? (
                    <button type="button" aria-label="Add a project" title="Add a project to the list" aria-expanded={addProjectOpen} onClick={() => { setAddProjectOpen((value) => !value); setProjectError(""); }} style={addProjectButtonStyle}>+</button>
                  ) : null}
                </div>
              </div>
              {addProjectOpen && canAddProject ? (
                  <div style={{ ...addProjectPanelStyle, gridColumn: "1 / -1" }}>
                    <div style={responsiveGridStyle}>
                      <label style={fieldStyle}>
                        <span style={labelStyle}>Project name</span>
                        <input className="observe-control" style={inputStyle} value={newProjectName} maxLength={60} onChange={(event) => setNewProjectName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void addProject(); } }} placeholder="e.g. Hornsea" />
                      </label>
                      <label style={fieldStyle}>
                        <span style={labelStyle}>Project number (optional)</span>
                        <input className="observe-control" style={inputStyle} value={newProjectNumber} maxLength={24} onChange={(event) => setNewProjectNumber(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void addProject(); } }} placeholder="e.g. ENS26-018" />
                      </label>
                    </div>
                    {projectError ? <span style={{ color: "#F93822", fontSize: "13px", fontWeight: 800 }}>{projectError}</span> : null}
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <button type="button" onClick={() => void addProject()} disabled={projectBusy || newProjectName.trim().length < 2} style={{ ...smallGhostButtonStyle, opacity: projectBusy || newProjectName.trim().length < 2 ? 0.6 : 1 }}>{projectBusy ? "Adding..." : "Add project"}</button>
                      <button type="button" onClick={() => { setAddProjectOpen(false); setProjectError(""); }} style={smallGhostButtonStyle}>Cancel</button>
                    </div>
                  </div>
              ) : null}
              <Field label="Vessel / worksite">
                <input className="observe-control" name="vessel_worksite" list="observe-vessels" autoComplete="off" maxLength={80} style={inputStyle} placeholder="Vessel name or worksite" />
                <datalist id="observe-vessels">
                  {vesselOptions.map((name) => <option key={name} value={name} />)}
                </datalist>
              </Field>
              <Field label="Exact location">
                <input className="observe-control" name="site_location" style={inputStyle} placeholder="Area, deck, room, workshop, yard..." />
              </Field>
              <Field label="Date">
                <input className="observe-control" type="date" name="observation_date" defaultValue={today()} style={inputStyle} />
              </Field>
              <Field label="Time">
                <input className="observe-control" type="time" name="observation_time" defaultValue={currentTime()} style={inputStyle} />
              </Field>
              <Field label="Observation type">
                <select className="observe-control" name="observation_type" style={inputStyle} defaultValue="Unsafe Condition">
                  {observationTypes.map((type) => <option key={type}>{type}</option>)}
                </select>
              </Field>
              <Field label="Category">
                <select className="observe-control" name="category" style={inputStyle} defaultValue="">
                  <option value="">Select category</option>
                  {categories.map((category) => <option key={category}>{category}</option>)}
                </select>
              </Field>
              <Field label="Risk / attention level">
                <select className="observe-control" name="risk_level" style={inputStyle} defaultValue="">
                  <option value="">Select level</option>
                  {riskLevels.map((level) => <option key={level}>{level}</option>)}
                </select>
              </Field>
              <Field label="Short title">
                <input className="observe-control" name="title" style={inputStyle} placeholder="Short summary" />
              </Field>
            </div>
            <Field label="What was observed?">
              <textarea className="observe-control" name="description" required style={textareaStyle} placeholder="Describe what happened, what you saw, or what could be improved." />
            </Field>
            <Field label="Immediate action taken">
              <textarea className="observe-control" name="immediate_action" style={textareaStyle} placeholder="What was done straight away, if anything?" />
            </Field>
            <Field label="Suggested action">
              <textarea className="observe-control" name="suggested_action" style={textareaStyle} placeholder="Suggested fix or follow-up action." />
            </Field>
          </section>

          <section className="observe-card" style={cardStyle}>
            <h2 style={sectionTitleStyle}>Photos or supporting evidence</h2>
            <p style={helperTextStyle}>Optional. Add several photos or files, including one at a time from your phone camera.</p>
            <input className="observe-control" type="file" multiple accept={IMS_EVIDENCE_ACCEPT} style={fileInputStyle} onChange={(event) => void addEvidenceFiles(event)} />
            {preparingPhotos ? <p style={helperTextStyle} aria-live="polite">Preparing your photos...</p> : null}
            {evidenceFiles.length ? (
              <div style={selectedEvidenceListStyle} aria-live="polite">
                <strong>{evidenceFiles.length} attachment{evidenceFiles.length === 1 ? "" : "s"} ready to upload ({formatBytes(evidenceBytes)})</strong>
                {evidenceTooLarge ? <span style={{ color: "#B3200F", fontWeight: 800 }}>That is too large to send in one go. Remove one or two photos.</span> : null}
                {evidenceFiles.map((file, index) => (
                  <div key={`${file.name}:${file.size}:${file.lastModified}`} style={selectedEvidenceItemStyle}>
                    <span style={selectedEvidenceNameStyle}>{file.name} <span style={{ color: "#53565A" }}>({formatBytes(file.size)})</span></span>
                    <button
                      type="button"
                      style={removeEvidenceButtonStyle}
                      onClick={() => setEvidenceFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}
                      aria-label={`Remove ${file.name}`}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          <button
            type="submit"
            disabled={submitting || preparingPhotos || Boolean(submittedNumber)}
            style={{
              ...submitButtonStyle,
              opacity: submitting ? 0.7 : 1,
              background: submittedNumber ? "#005670" : submitButtonStyle.background,
              cursor: submitting || submittedNumber ? "default" : "pointer",
            }}
          >
            {submitting ? "Submitting..." : submittedNumber ? `Submitted${submittedNumber ? ` - ${submittedNumber}` : ""}` : "Submit Observation"}
          </button>
        </form>
        ) : null}
      </section>
    </main>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={fieldStyle}>
      <span style={labelStyle}>{label}</span>
      {children}
    </label>
  );
}

const pageStyle: CSSProperties = {
  minHeight: "100vh",
  margin: "-28px -24px -36px",
  padding: "16px",
  background: "linear-gradient(180deg, #ECECE7 0%, #ECECE7 48%, #ECECE7 100%)",
  boxSizing: "border-box",
};

const shellStyle: CSSProperties = {
  maxWidth: "860px",
  margin: "0 auto",
  display: "grid",
  gap: "14px",
};

const headerStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "auto minmax(0, 1fr) auto",
  gap: "16px",
  alignItems: "center",
  padding: "18px",
  borderRadius: "22px",
  background: "#ffffff",
  border: "1px solid #D0D0CE",
  boxShadow: "0 14px 32px rgba(15, 23, 42, 0.08)",
};

const headerCopyStyle: CSSProperties = { minWidth: 0 };
const eyebrowStyle: CSSProperties = { color: "#63B1BC", fontSize: "12px", fontWeight: 900, letterSpacing: "0.08em" };
const titleStyle: CSSProperties = {
  margin: "4px 0",
  fontSize: "clamp(18px, 3.2vw, 28px)",
  color: imsColours.ink,
  lineHeight: 1.05,
  fontWeight: 800,
  whiteSpace: "nowrap",
};
const subtitleStyle: CSSProperties = { margin: 0, color: imsColours.slate, lineHeight: 1.45, fontSize: "14px" };
const formStyle: CSSProperties = { display: "grid", gap: "14px" };
const cardStyle: CSSProperties = { background: "#ffffff", borderRadius: "18px", border: "1px solid #D0D0CE", boxShadow: "0 1px 3px rgba(15,23,42,0.08)", padding: "16px", display: "grid", gap: "12px" };
const sectionTitleStyle: CSSProperties = { margin: 0, color: imsColours.ink, fontSize: "18px", fontWeight: 900 };
const choiceGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(126px, 1fr))", gap: "9px" };
const choiceStyle: CSSProperties = { border: "1px solid #D0D0CE", borderRadius: "12px", background: imsColours.page, color: imsColours.ink, minHeight: "46px", fontWeight: 900, cursor: "pointer" };
const activeChoiceStyle: CSSProperties = { ...choiceStyle, background: imsColours.brand, borderColor: imsColours.brand, color: "#ffffff" };
const responsiveGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" };
const fieldStyle: CSSProperties = { display: "grid", gap: "6px", gridTemplateColumns: "minmax(0, 1fr)", minWidth: 0 };
const labelStyle: CSSProperties = { color: "#53565A", fontSize: "12px", fontWeight: 900, textTransform: "uppercase", letterSpacing: "0.04em" };
const inputStyle: CSSProperties = { ...imsInputStyle, minHeight: "48px", fontSize: "16px" };
const textareaStyle: CSSProperties = { ...inputStyle, minHeight: "106px", resize: "vertical", lineHeight: 1.45 };
const fileInputStyle: CSSProperties = { ...inputStyle, padding: "12px" };
const selectedEvidenceListStyle: CSSProperties = { display: "grid", gap: "8px", color: imsColours.ink, fontSize: "13px" };
const selectedEvidenceItemStyle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", padding: "9px 10px", border: "1px solid #D0D0CE", borderRadius: "10px", background: "#ECECE7" };
const selectedEvidenceNameStyle: CSSProperties = { minWidth: 0, overflowWrap: "anywhere" };
const removeEvidenceButtonStyle: CSSProperties = { flex: "0 0 auto", minHeight: "36px", padding: "7px 10px", border: `1px solid ${imsColours.brandBorder}`, borderRadius: "9px", background: "#ffffff", color: imsColours.brandDark, fontWeight: 800, cursor: "pointer" };
const helperTextStyle: CSSProperties = { margin: 0, color: imsColours.slate, fontSize: "13px", lineHeight: 1.45 };
const ghostButtonStyle: CSSProperties = { border: `1px solid ${imsColours.brandBorder}`, background: imsColours.brandSoft, color: imsColours.brandDark, minHeight: "44px", borderRadius: "12px", fontWeight: 900, cursor: "pointer" };
const formHeaderRowStyle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" };
const projectRowStyle: CSSProperties = { display: "flex", gap: "8px", alignItems: "stretch" };
const addProjectButtonStyle: CSSProperties = { border: `1px solid ${imsColours.brandBorder}`, background: imsColours.brandSoft, color: imsColours.brandDark, minWidth: "48px", minHeight: "48px", borderRadius: "12px", fontSize: "24px", lineHeight: 1, fontWeight: 900, cursor: "pointer" };
const addProjectPanelStyle: CSSProperties = { display: "grid", gap: "10px", padding: "12px", border: `1px solid ${imsColours.brandBorder}`, borderRadius: "12px", background: imsColours.brandSoft };
const smallGhostButtonStyle: CSSProperties = { ...ghostButtonStyle, minHeight: "36px", padding: "8px 12px" };
const submitButtonStyle: CSSProperties = { border: "none", borderRadius: "14px", minHeight: "56px", background: imsColours.brand, color: "#ffffff", fontSize: "17px", fontWeight: 900, cursor: "pointer", boxShadow: "0 16px 30px rgba(0,86,112,0.24)" };
const statusStyle: CSSProperties = { borderRadius: "14px", background: imsColours.panel, border: "1px solid #D0D0CE", padding: "13px 14px", color: imsColours.ink, boxShadow: "0 1px 3px rgba(15,23,42,0.08)" };
const successStyle: CSSProperties = { ...statusStyle, background: "#ECECE7", borderColor: "#ECECE7", color: "#005670" };
