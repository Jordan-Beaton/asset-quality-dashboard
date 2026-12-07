import { getProject, setRegisteredProjects } from "../../src/lib/projectRegistry";
import { RESERVED_PROJECT_KEYS, cleanParts, slugifyProjectName } from "../../src/lib/projectList";
import { check, section } from "./harness";

section("Project names and codes (a new project must show as typed)");
setRegisteredProjects([]);
check("before the list is known a name is worked out from the key", getProject("celtic-interconnector").label, "Celtic Interconnector");
setRegisteredProjects([{ key: "mog-2", name: "MOG 2", mocPrefix: "MOG" }, { key: "hvdc-link", name: "HVDC Link", mocPrefix: "HVDC" }]);
check("a registered name is used as typed", getProject("mog-2").label, "MOG 2");
check("an acronym is not title-cased", getProject("hvdc-link").label, "HVDC Link");
check("the short code is the MOC prefix", getProject("hvdc-link").abbreviation, "HVDC");
check("a new project has no fixed scope list (typed instead)", getProject("mog-2").scopeOptions, []);
check("a new project gets the standard tabs", getProject("mog-2").tabs.includes("itp-sign-off") && getProject("mog-2").tabs.includes("moc") && !getProject("mog-2").tabs.includes("reports"), true);
check("Wadden Sea keeps its own settings", [getProject("wadden-sea").abbreviation, getProject("wadden-sea").scopeOptions, getProject("wadden-sea").tabs.includes("reports")], ["WSP", ["Trencher", "Barge"], true]);
check("Baltic Power keeps its own settings", [getProject("baltic-power").abbreviation, getProject("baltic-power").label], ["BLP", "Baltic Power"]);
setRegisteredProjects([]);

section("Adding a project: key and parts");
check("key from a name", slugifyProjectName("MOG 2"), "mog-2");
check("key drops accents and punctuation", slugifyProjectName("  Côte d'Azur / Phase 1! "), "cote-d-azur-phase-1");
check("key is limited to 48 characters", slugifyProjectName("a".repeat(80)).length, 48);
check("reserved keys cannot clash with fixed pages", [RESERVED_PROJECT_KEYS.has("inspections"), RESERVED_PROJECT_KEYS.has("itp-sign-off-action"), RESERVED_PROJECT_KEYS.has("mog-2")], [true, true, false]);
check("parts are tidied, upper-cased and de-duplicated", cleanParts("ba3, LW2 ,ba3,all,, lw4"), ["BA3", "LW2", "LW4"]);
check("parts accept an array and a limit of twenty", cleanParts(Array.from({ length: 30 }, (_, i) => `P${i}`)).length, 20);
