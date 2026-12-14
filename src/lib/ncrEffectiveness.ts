// The effectiveness review on an NCR: did the corrective action work? It is recorded after the NCR is closed,
// so nothing here ever blocks closing. The text below is what the NCR report prints.

export const NCR_EFFECTIVENESS_RESULTS = ["Pending", "Effective", "Not Effective"] as const;
export type NcrEffectivenessResult = (typeof NCR_EFFECTIVENESS_RESULTS)[number];

export function normaliseNcrEffectiveness(value: string | null | undefined): NcrEffectivenessResult {
  const text = (value || "").trim().toLowerCase();
  if (text === "effective") return "Effective";
  if (text === "not effective") return "Not Effective";
  return "Pending";
}

function readableDate(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Europe/London" });
}

export type NcrEffectivenessInput = {
  result: string | null | undefined;
  checkedOn: string | null | undefined;
  checker: string | null | undefined;
  comments: string | null | undefined;
};

// Empty while nothing has been recorded, so a report never prints a blank "Pending" box.
export function ncrEffectivenessText(input: NcrEffectivenessInput) {
  const result = normaliseNcrEffectiveness(input.result);
  const comments = (input.comments || "").replace(/\r\n?/g, "\n").trim();
  const checkedOn = readableDate(input.checkedOn);
  const checker = (input.checker || "").trim();
  if (result === "Pending" && !comments && !checkedOn) return "";
  return [`Result: ${result}`, checkedOn ? `Checked on: ${checkedOn}` : "", checker ? `Checked by: ${checker}` : "", comments]
    .filter(Boolean)
    .join("\n");
}
