import { clipEditText, describeObservationEdit, diffObservationFields, safeEvidenceName, validateObservationEdit } from "../../src/lib/observationEdits";
import { check, ok, section } from "./harness";

const before = { project: "Baltic Power: ENS26-017", site_location: "Trencher site", description: "Line one.\r\nLine two.", title: "Load", vessel_worksite: null, risk_level: "High" };

section("Observation edits: what counts as a change");
check("only differing fields are reported, with their labels", diffObservationFields(before, { project: "Wadden Sea: ENS25-012", site_location: "Trencher site" }).map((c) => [c.field, c.label, c.before, c.after]), [["project", "Project", "Baltic Power: ENS26-017", "Wadden Sea: ENS25-012"]]);
check("spaces and line-ending differences are not changes", diffObservationFields(before, { description: "  Line one.\nLine two.  ", title: " Load " }), []);
check("empty and missing are the same", diffObservationFields(before, { vessel_worksite: "" }), []);
check("clearing a value is a change", diffObservationFields(before, { risk_level: "" }).map((c) => [c.before, c.after]), [["High", ""]]);
check("fields that are not editable are ignored", diffObservationFields(before, { reporter_name: "Someone else" } as never), []);
check("changes come back in screen order", diffObservationFields(before, { title: "New", project: "X" }).map((c) => c.field), ["project", "title"]);

section("Observation edits: what must be filled in");
const one = diffObservationFields(before, { title: "New title" });
check("a change with a reason can be saved", validateObservationEdit({ changes: one, photoCount: 0, reason: "Typo" }), null);
check("a reason is required", validateObservationEdit({ changes: one, photoCount: 0, reason: "  " }), "Add a reason for the change. It is shown in the History.");
check("photos alone need a reason too", validateObservationEdit({ changes: [], photoCount: 2, reason: "" }), "Add a reason for the change. It is shown in the History.");
check("photos with a reason can be saved", validateObservationEdit({ changes: [], photoCount: 2, reason: "Extra photos" }), null);
check("an empty edit is refused", validateObservationEdit({ changes: [], photoCount: 0, reason: "x" }), "Nothing has changed yet.");

section("Observation edits: wording");
check("a blank value reads as (blank)", clipEditText("  "), "(blank)");
check("short text is kept", clipEditText("Short"), "Short");
ok("long text is clipped with an ellipsis", clipEditText("word ".repeat(100), 50).endsWith("..."));
ok("the clip stays within the limit", clipEditText("word ".repeat(100), 50).length <= 50);
check("an edit is described plainly", [describeObservationEdit({ changes: one, photo_names: ["a.jpg", "b.jpg"] }), describeObservationEdit({ changes: [], photo_names: ["a.jpg"] }), describeObservationEdit({ changes: one, photo_names: null })], ["1 detail changed, 2 photos added", "1 photo added", "1 detail changed"]);
check("file names are made safe", safeEvidenceName("Site photo (1).JPG"), "Site-photo-1-.JPG");
