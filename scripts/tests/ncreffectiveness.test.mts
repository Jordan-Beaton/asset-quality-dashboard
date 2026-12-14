import { ncrEffectivenessText, normaliseNcrEffectiveness } from "../../src/lib/ncrEffectiveness";
import { check, section } from "./harness";

section("NCR effectiveness review");
check("blank means pending", normaliseNcrEffectiveness(""), "Pending");
check("results are matched without caring about case", [normaliseNcrEffectiveness("effective"), normaliseNcrEffectiveness(" NOT EFFECTIVE ")], ["Effective", "Not Effective"]);
check("anything unknown stays pending", normaliseNcrEffectiveness("done"), "Pending");
check("nothing recorded prints nothing", ncrEffectivenessText({ result: "", checkedOn: "", checker: "", comments: "" }), "");
check("a pending result with no notes prints nothing", ncrEffectivenessText({ result: "Pending", checkedOn: null, checker: "Jordan Beaton", comments: null }), "");
check(
  "a full review prints result, date, checker and comments",
  ncrEffectivenessText({ result: "Effective", checkedOn: "2026-12-14", checker: "Jordan Beaton", comments: "No repeat in 90 days.\nChecked audit records." }),
  "Result: Effective\nChecked on: 14 Dec 2026\nChecked by: Jordan Beaton\nNo repeat in 90 days.\nChecked audit records.",
);
check("comments alone are enough to print", ncrEffectivenessText({ result: "", checkedOn: "", checker: "", comments: "Under review" }), "Result: Pending\nUnder review");
