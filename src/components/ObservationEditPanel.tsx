"use client";

import { useEffect, useMemo, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { ImsButton } from "./ImsPrimitives";
import { imsColours, imsInputStyle } from "./imsTheme";
import {
  EDITABLE_OBSERVATION_FIELDS,
  describeObservationEdit,
  diffObservationFields,
  type EditableObservationField,
  type ObservationEditEntry,
} from "../lib/observationEdits";

export type EditableObservation = Partial<Record<EditableObservationField, string | null>> & { observation_number: string };

const observationTypes = ["Positive Observation", "Unsafe Act", "Unsafe Condition", "Environmental", "Quality / Process", "Other"];
const riskLevels = ["Low", "Medium", "High", "Immediate attention"];

const formGrid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px 20px" };
const wide: CSSProperties = { gridColumn: "1 / -1" };
const labelStyle: CSSProperties = { display: "block", marginBottom: 5, fontSize: 12, fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", color: imsColours.muted };
const wasStyle: CSSProperties = { marginTop: 4, fontSize: 12, color: imsColours.muted };
const changedStyle: CSSProperties = { borderColor: imsColours.brand, boxShadow: "0 0 0 2px #EEF7F8" };

function FormField({ label, changedFrom, children, style }: { label: string; changedFrom?: string | null; children: ReactNode; style?: CSSProperties }) {
  return (
    <div style={style}>
      <label style={labelStyle}>{label}</label>
      {children}
      {changedFrom !== undefined && changedFrom !== null ? (
        <div style={wasStyle}>was <s style={{ color: imsColours.dangerBright }}>{changedFrom || "(blank)"}</s></div>
      ) : null}
    </div>
  );
}

// The editing form for the Card step. It only collects the new values, any photos and the reason; saving is done by the page.
export function ObservationEditForm({
  record,
  onSave,
  onCancel,
  saving,
}: {
  record: EditableObservation;
  onSave: (values: Partial<Record<EditableObservationField, string>>, files: File[], reason: string) => Promise<boolean>;
  onCancel: () => void;
  saving: boolean;
}) {
  const initial = useMemo(() => {
    const values: Partial<Record<EditableObservationField, string>> = {};
    EDITABLE_OBSERVATION_FIELDS.forEach(({ key }) => {
      values[key] = String(record[key] ?? "");
    });
    return values;
  }, [record]);
  const [values, setValues] = useState(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [reason, setReason] = useState("");
  const [projects, setProjects] = useState<string[]>([]);
  const [vessels, setVessels] = useState<string[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/hse-observations/options");
        if (!response.ok) return;
        const json = (await response.json()) as { projects?: string[]; vessels?: Array<{ name: string }> };
        if (cancelled) return;
        setProjects(json.projects || []);
        setVessels((json.vessels || []).map((vessel) => vessel.name));
      } catch {
        // the current value is always offered, so editing still works without the list
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const changes = useMemo(() => diffObservationFields(initial, values), [initial, values]);
  const changedKeys = new Set(changes.map((change) => change.field));
  const was = (key: EditableObservationField) => (changedKeys.has(key) ? initial[key] ?? "" : undefined);
  const set = (key: EditableObservationField, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const withCurrent = (options: string[], current: string | undefined) => (current && !options.includes(current) ? [current, ...options] : options);
  const style = (key: EditableObservationField): CSSProperties => ({ ...imsInputStyle, ...(changedKeys.has(key) ? changedStyle : {}) });

  async function save() {
    setError("");
    const ok = await onSave(values, files, reason);
    if (!ok) setError("Not saved. See the message at the top of the page.");
  }

  return (
    <div>
      <div style={formGrid}>
        <FormField label="Project" changedFrom={was("project")}>
          <select style={style("project")} value={values.project || ""} onChange={(event) => set("project", event.target.value)}>
            <option value="">Not set</option>
            {withCurrent(projects, initial.project).map((project) => <option key={project} value={project}>{project}</option>)}
          </select>
        </FormField>
        <FormField label="Vessel / Worksite" changedFrom={was("vessel_worksite")}>
          <input style={style("vessel_worksite")} list="obs-edit-vessels" value={values.vessel_worksite || ""} onChange={(event) => set("vessel_worksite", event.target.value)} />
          <datalist id="obs-edit-vessels">{vessels.map((vessel) => <option key={vessel} value={vessel} />)}</datalist>
        </FormField>
        <FormField label="Location" changedFrom={was("site_location")}>
          <input style={style("site_location")} value={values.site_location || ""} onChange={(event) => set("site_location", event.target.value)} />
        </FormField>
        <FormField label="Date" changedFrom={was("observation_date")}>
          <input type="date" style={style("observation_date")} value={values.observation_date || ""} onChange={(event) => set("observation_date", event.target.value)} />
        </FormField>
        <FormField label="Time" changedFrom={was("observation_time")}>
          <input style={style("observation_time")} placeholder="For example 12:00" value={values.observation_time || ""} onChange={(event) => set("observation_time", event.target.value)} />
        </FormField>
        <FormField label="Type" changedFrom={was("observation_type")}>
          <select style={style("observation_type")} value={values.observation_type || ""} onChange={(event) => set("observation_type", event.target.value)}>
            {withCurrent(observationTypes, initial.observation_type).map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
        </FormField>
        <FormField label="Risk / Attention" changedFrom={was("risk_level")}>
          <select style={style("risk_level")} value={values.risk_level || ""} onChange={(event) => set("risk_level", event.target.value)}>
            <option value="">Not set</option>
            {withCurrent(riskLevels, initial.risk_level).map((risk) => <option key={risk} value={risk}>{risk}</option>)}
          </select>
        </FormField>
        <FormField label="Title" changedFrom={was("title")} style={wide}>
          <input style={style("title")} value={values.title || ""} onChange={(event) => set("title", event.target.value)} />
        </FormField>
        <FormField label="Observation" changedFrom={was("description")} style={wide}>
          <textarea style={{ ...style("description"), minHeight: 110, resize: "vertical" }} value={values.description || ""} onChange={(event) => set("description", event.target.value)} />
          <div style={wasStyle}>The original wording is kept in the History.</div>
        </FormField>
        <FormField label="Immediate Action" changedFrom={was("immediate_action")} style={wide}>
          <textarea style={{ ...style("immediate_action"), minHeight: 80, resize: "vertical" }} value={values.immediate_action || ""} onChange={(event) => set("immediate_action", event.target.value)} />
        </FormField>
        <FormField label="Suggested Action" changedFrom={was("suggested_action")} style={wide}>
          <textarea style={{ ...style("suggested_action"), minHeight: 80, resize: "vertical" }} value={values.suggested_action || ""} onChange={(event) => set("suggested_action", event.target.value)} />
        </FormField>
        <div style={wide}>
          <label style={labelStyle}>Add photos or files</label>
          <input
            type="file"
            multiple
            accept="image/*,application/pdf"
            onChange={(event) => {
              const picked = Array.from(event.target.files || []);
              if (picked.length) setFiles((current) => [...current, ...picked]);
              event.target.value = "";
            }}
          />
          {files.length ? (
            <div style={{ marginTop: 8, display: "grid", gap: 4 }}>
              {files.map((file, index) => (
                <div key={`${file.name}-${index}`} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13 }}>
                  <span>{file.name}</span>
                  <button type="button" onClick={() => setFiles((current) => current.filter((_, position) => position !== index))} style={{ background: "none", border: "none", color: imsColours.brand, fontWeight: 700, cursor: "pointer", padding: 0 }}>Remove</button>
                </div>
              ))}
            </div>
          ) : null}
          <div style={wasStyle}>Photos are shrunk first so they upload on a phone signal.</div>
        </div>
        <FormField label="Reason for the change (required)" style={wide}>
          <textarea
            style={{ ...imsInputStyle, minHeight: 64, resize: "vertical" }}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="For example: wrong project selected; wording tidied at the reporter's request"
          />
          <div style={wasStyle}>Shown in the History, and in the email sent to whoever submitted the observation.</div>
        </FormField>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginTop: 16 }}>
        <ImsButton onClick={() => void save()} disabled={saving || (!changes.length && !files.length)}>{saving ? "Saving..." : "Save changes"}</ImsButton>
        <ImsButton variant="secondary" onClick={onCancel} disabled={saving}>Cancel</ImsButton>
        <span style={{ fontSize: 13, color: imsColours.muted }}>
          {changes.length || files.length ? `${changes.length} detail${changes.length === 1 ? "" : "s"} changed${files.length ? `, ${files.length} file${files.length === 1 ? "" : "s"} to add` : ""}` : "Nothing changed yet."}
        </span>
      </div>
      {error ? <div role="alert" style={{ marginTop: 8, color: imsColours.dangerBright, fontSize: 13, fontWeight: 700 }}>{error}</div> : null}
    </div>
  );
}

function formatWhen(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// Every edit, newest first, with the before and after wording one click away.
export function ObservationEditHistory({ entries }: { entries: ObservationEditEntry[] }) {
  if (!entries.length) return null;
  return (
    <div className="ims-doc" aria-label="Edit history" style={{ marginTop: 14 }}>
      <div className="ims-doc__title">Edits</div>
      {entries.map((entry) => (
        <div key={entry.id} style={{ padding: "10px 12px", borderTop: "1px solid #D0D0CE" }}>
          <div style={{ fontWeight: 800 }}>{formatWhen(entry.edited_at)}</div>
          <div style={{ fontSize: 13, color: imsColours.muted }}>{entry.edited_by || entry.edited_by_email || "Someone"} · {describeObservationEdit(entry)}</div>
          <div style={{ fontSize: 13, marginTop: 4 }}><strong>Reason:</strong> {entry.reason}</div>
          {entry.changes?.length || entry.photo_names?.length ? (
            <details style={{ marginTop: 6 }}>
              <summary style={{ cursor: "pointer", fontWeight: 700, color: imsColours.brand }}>View changes</summary>
              <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
                {(entry.changes || []).map((change) => (
                  <div key={change.field} style={{ background: "#ECECE7", borderRadius: 8, padding: "8px 10px", fontSize: 13 }}>
                    <div style={{ fontWeight: 800, marginBottom: 2 }}>{change.label}</div>
                    <div style={{ color: imsColours.muted, textDecoration: "line-through", whiteSpace: "pre-wrap" }}>{change.before || "(blank)"}</div>
                    <div style={{ fontWeight: 700, whiteSpace: "pre-wrap" }}>{change.after || "(blank)"}</div>
                  </div>
                ))}
                {entry.photo_names?.length ? <div style={{ fontSize: 13 }}>Added: {entry.photo_names.join(", ")}</div> : null}
              </div>
            </details>
          ) : null}
        </div>
      ))}
    </div>
  );
}
