// Editing a raised observation. Every edit is recorded (who, when, why, before and after) so the original wording is never lost.
// This file holds the rules (what can be edited, what counts as a change, what an edit must contain) so they can be tested
// without a screen or a database.

export const EDITABLE_OBSERVATION_FIELDS = [
  { key: "project", label: "Project" },
  { key: "vessel_worksite", label: "Vessel / Worksite" },
  { key: "site_location", label: "Location" },
  { key: "observation_date", label: "Date" },
  { key: "observation_time", label: "Time" },
  { key: "observation_type", label: "Type" },
  { key: "risk_level", label: "Risk / Attention" },
  { key: "title", label: "Title" },
  { key: "description", label: "Observation" },
  { key: "immediate_action", label: "Immediate Action" },
  { key: "suggested_action", label: "Suggested Action" },
] as const;

export type EditableObservationField = (typeof EDITABLE_OBSERVATION_FIELDS)[number]["key"];

export type ObservationEditChange = { field: EditableObservationField; label: string; before: string; after: string };

export type ObservationEditEntry = {
  id: string;
  observation_id: string;
  edited_at: string;
  edited_by: string | null;
  edited_by_email: string | null;
  reason: string;
  changes: ObservationEditChange[] | null;
  photo_names: string[] | null;
};

const text = (value: unknown) => String(value ?? "").replace(/\r\n?/g, "\n").trim();

// The fields whose text differs once surrounding spaces are ignored. Empty and missing are the same thing.
export function diffObservationFields(before: Partial<Record<EditableObservationField, unknown>>, after: Partial<Record<EditableObservationField, unknown>>): ObservationEditChange[] {
  return EDITABLE_OBSERVATION_FIELDS.flatMap(({ key, label }) => {
    if (!(key in after)) return [];
    const was = text(before[key]);
    const now = text(after[key]);
    return was === now ? [] : [{ field: key, label, before: was, after: now }];
  });
}

// What an edit must have before it can be saved: something changed or photos added, and a reason.
export function validateObservationEdit(input: { changes: ObservationEditChange[]; photoCount: number; reason: string }) {
  if (!input.changes.length && !input.photoCount) return "Nothing has changed yet.";
  if (!text(input.reason)) return "Add a reason for the change. It is shown in the History.";
  return null;
}

// A short version of a long value for an email or a list.
export function clipEditText(value: string, max = 240) {
  const clean = text(value).replace(/\s+/g, " ");
  if (!clean) return "(blank)";
  return clean.length <= max ? clean : `${clean.slice(0, max - 3).replace(/\s+\S*$/, "")}...`;
}

export function describeObservationEdit(entry: Pick<ObservationEditEntry, "changes" | "photo_names">) {
  const changed = entry.changes?.length || 0;
  const photos = entry.photo_names?.length || 0;
  const parts = [changed ? `${changed} detail${changed === 1 ? "" : "s"} changed` : "", photos ? `${photos} photo${photos === 1 ? "" : "s"} added` : ""].filter(Boolean);
  return parts.join(", ") || "Edited";
}

// File name safe for a storage path.
export function safeEvidenceName(name: string) {
  return (name || "evidence").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "evidence";
}
