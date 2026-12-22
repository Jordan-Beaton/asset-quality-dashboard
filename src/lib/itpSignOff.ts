// Rules for signing off internal ITP steps. Kept apart from the screen and the database so they can be tested.

export type SignState = "Not started" | "Passed" | "Problem" | "N/A";
export type SignAction = "Passed" | "Problem" | "N/A" | "Reopened";

export type SignableStep = {
  id: string;
  position: number;
  step_number: string | null;
  point_kind: string;
  assigned_to: string | null;
  state: string;
  signed_by_name?: string | null;
  signed_at?: string | null;
  sign_note?: string | null;
  no_evidence?: boolean | null;
  past_hold?: boolean | null;
};

export type QueuedSignOff = {
  id: string;
  stepId: string;
  runId: string;
  action: SignAction;
  note: string;
  byName: string;
  byEmail: string;
  at: string;
  noEvidence: boolean;
  pastHold: boolean;
};

export const isSettled = (state: string) => state === "Passed" || state === "N/A";

// Hold points earlier in the checklist that have not been released. Signing past them is allowed, but warned and recorded.
export function openHoldsBefore<T extends SignableStep>(steps: T[], step: SignableStep): T[] {
  return steps.filter((other) => other.position < step.position && other.point_kind === "hold" && !isSettled(other.state));
}

// The checklist as it will be once the sign-offs still waiting on this device have been sent.
export function applyQueued<T extends SignableStep>(steps: T[], queue: QueuedSignOff[]): T[] {
  const ordered = [...queue].sort((a, b) => a.at.localeCompare(b.at));
  return steps.map((step) =>
    ordered.filter((item) => item.stepId === step.id).reduce<T>((current, item) => ({ ...current, ...stepFieldsFor(item) }), step),
  );
}

// What a sign-off writes onto the step. Reopening clears the signature; the history keeps it.
export function stepFieldsFor(item: Pick<QueuedSignOff, "action" | "note" | "byName" | "byEmail" | "at" | "noEvidence" | "pastHold">) {
  if (item.action === "Reopened") {
    return { state: "Not started", signed_by_name: null, signed_by_email: null, signed_at: null, sign_note: null, no_evidence: false, past_hold: false };
  }
  return { state: item.action, signed_by_name: item.byName, signed_by_email: item.byEmail, signed_at: item.at, sign_note: item.note || null, no_evidence: item.noEvidence, past_hold: item.pastHold };
}

const nameKey = (value: string | null | undefined) => (value || "").trim().toLowerCase();

export function stepsFor<T extends SignableStep>(steps: T[], person: string, everyone: boolean) {
  return everyone || !nameKey(person) ? steps : steps.filter((step) => nameKey(step.assigned_to) === nameKey(person));
}

// The step to move to after signing one: the next unsettled step further down the list, else the first unsettled one.
export function nextOpenStep<T extends SignableStep>(steps: T[], after: SignableStep): T | null {
  const open = steps.filter((step) => step.state === "Not started" && step.id !== after.id);
  return open.find((step) => step.position > after.position) || open[0] || null;
}
