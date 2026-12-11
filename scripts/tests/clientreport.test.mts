import {
  buildClientReport,
  clientReportFileName,
  isEmbeddableImage,
  normaliseActionStatus,
  shortText,
  splitSteps,
  type ClientReportAction,
  type ClientReportObservation,
} from "../../src/lib/clientReport";
import { check, ok, section } from "./harness";

const observation: ClientReportObservation = {
  observation_number: "OBS-292",
  title: "Workers observed working near/ under a suspended load.",
  description: "On 2 December 2026, two personnel were observed in the drop zone. Had the load shifted they could have been crushed. No injuries were sustained.",
  immediate_action: "1, Stop Work was called, and the lifting activity was suspended.\n2, Both people were moved out of the drop zone.\n3, The task was reassessed.",
  reporter_name: "Les Middleton",
  reporter_company: "Enshore Subsea",
  project: "Wadden Sea: ENS25-012",
  vessel_worksite: "Dynpap (Poland)",
  site_location: "Trencher assembly site",
  observation_date: "2026-12-02",
  observation_time: "12:00",
  observation_type: "Unsafe Act",
  risk_level: "Immediate attention",
  status: "New",
  created_at: "2026-12-10T16:29:00Z",
};

const action = (id: string, ref: string, title: string, status: string, owner = "Les Middleton"): ClientReportAction => ({
  id, action_number: ref, title, owner, status, priority: "Medium", due_date: "2026-12-10", description: null, close_out_comments: null,
});

const actions = [
  action("a6", "ACT-386", "Procedural compliance", "Open", "Leigh Bradley"),
  action("a2", "ACT-382", "Stop work Initiation", "Closed"),
  action("a5", "ACT-385", "Safety Moment:", "Closed"),
  action("a4", "ACT-384", "Personnel briefing", "Closed"),
];

section("Client report: stage and counts");
const interim = buildClientReport({ observation, actions });
check("one open action makes it an interim report", interim.stage, "interim");
check("actions are listed in number order", interim.actions.map((row) => row.reference), ["ACT-382", "ACT-384", "ACT-385", "ACT-386"]);
check("closed and open are counted", [interim.closedCount, interim.openCount, interim.total], [3, 1, 4]);
check("the open action is named", interim.openReferences, ["ACT-386"]);
check("progress reads plainly", interim.progressText, "3 of 4 corrective actions closed");
check("the stage note says what is outstanding", interim.stageNote, "Interim report. 1 corrective action is still open (ACT-386).");
const final = buildClientReport({ observation, actions: actions.map((a) => ({ ...a, status: "Closed" })) });
check("all closed makes it final", [final.stage, final.stageLabel], ["final", "Final"]);
const none = buildClientReport({ observation, actions: [] });
check("no actions at all is never final", none.stage, "interim");
check("no actions says so", none.progressText, "No corrective actions linked");

section("Client report: wording");
check("a trailing colon is dropped from an action title", interim.actions.find((row) => row.reference === "ACT-385")?.title, "Safety Moment");
check("risk is flagged as high for immediate attention", interim.riskIsHigh, true);
check("observed date and time are combined", interim.observedOn, "2 Dec 2026, 12:00");
check("reporter and company are combined", interim.reportedBy, "Les Middleton, Enshore Subsea");
check("immediate actions lose their numbering", interim.immediateActions[0], "Stop Work was called, and the lifting activity was suspended.");
check("three immediate actions", interim.immediateActions.length, 3);
check("a blank key message stays blank", interim.keyMessage, "");
check("a key message is carried through", buildClientReport({ observation: { ...observation, key_message: "  Stay out of the drop zone.  " }, actions }).keyMessage, "Stay out of the drop zone.");
check("status words are normalised", [normaliseActionStatus("closed"), normaliseActionStatus("In Progress"), normaliseActionStatus(null)], ["Closed", "In Progress", "Open"]);

section("Client report: text helpers");
check("plain lines stay as separate steps", splitSteps("Stop work\nMove people"), ["Stop work", "Move people"]);
check("a single sentence is one step", splitSteps("Stop work."), ["Stop work."]);
check("short text is untouched", shortText("Short one.", 100), "Short one.");
const long = "First sentence here. Second sentence goes on for a while longer than the limit allows for sure.";
check("long text keeps whole sentences that fit", shortText(long, 40), "First sentence here.");
ok("a long single sentence is cut with an ellipsis", shortText("word ".repeat(100), 50).endsWith("..."));
ok("the cut never exceeds the limit", shortText("word ".repeat(100), 50).length <= 50);

section("Client report: evidence");
const files = {
  a2: [{ id: "f1", file_name: "board.jpg", file_path: "x/board.jpg", file_size: 100, content_type: "image/jpeg" }],
};
const withFiles = buildClientReport({ observation, actions, actionFiles: files });
check("a closed action with a file is not flagged", withFiles.actions.find((row) => row.reference === "ACT-382")?.noEvidence, false);
check("a closed action with no file is flagged", withFiles.actions.find((row) => row.reference === "ACT-384")?.noEvidence, true);
check("an open action is never flagged", withFiles.actions.find((row) => row.reference === "ACT-386")?.noEvidence, false);
check("jpeg and png can be embedded", [isEmbeddableImage({ file_name: "a.JPG", content_type: null }), isEmbeddableImage({ file_name: "a.png", content_type: "image/png" })], [true, true]);
check("pdf and heic are listed, not embedded", [isEmbeddableImage({ file_name: "a.pdf", content_type: "application/pdf" }), isEmbeddableImage({ file_name: "a.heic", content_type: "image/heic" })], [false, false]);

section("Client report: file names");
check("pdf name carries the stage", clientReportFileName(interim, "pdf"), "OBS-292-Client-Report-Interim.pdf");
check("word name carries the stage", clientReportFileName(final, "docx"), "OBS-292-Client-Report-Final.docx");
