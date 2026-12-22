import { applyQueued, nextOpenStep, openHoldsBefore, stepFieldsFor, stepsFor, type QueuedSignOff, type SignableStep } from "../../src/lib/itpSignOff";
import { check, section } from "./harness";

const step = (id: string, position: number, over: Partial<SignableStep> = {}): SignableStep => ({ id, position, step_number: `1.${position}`, point_kind: "review", assigned_to: null, state: "Not started", ...over });
const steps = [step("a", 1, { point_kind: "hold" }), step("b", 2, { assigned_to: "Jordan Beaton" }), step("c", 3, { point_kind: "hold" }), step("d", 4)];
const queued = (over: Partial<QueuedSignOff>): QueuedSignOff => ({ id: "q", stepId: "a", runId: "r", action: "Passed", note: "", byName: "J", byEmail: "j@x.com", at: "2026-12-22T10:00:00Z", noEvidence: false, pastHold: false, ...over });

section("ITP sign-off: holds");
check("unreleased holds earlier in the list are reported", openHoldsBefore(steps, steps[3]).map((s) => s.id), ["a", "c"]);
check("a released or not-applicable hold no longer counts", openHoldsBefore(applyQueued(steps, [queued({})]), steps[3]).map((s) => s.id), ["c"]);
check("a hold with a problem still counts", openHoldsBefore(applyQueued(steps, [queued({ action: "Problem" })]), steps[1]).map((s) => s.id), ["a"]);
check("the first step has nothing before it", openHoldsBefore(steps, steps[0]).length, 0);

section("ITP sign-off: waiting to send");
const after = applyQueued(steps, [queued({ id: "2", action: "Reopened", at: "2026-12-22T11:00:00Z" }), queued({ id: "1" })]);
check("queued items are applied oldest first", after[0].state, "Not started");
check("reopening clears the signature", stepFieldsFor(queued({ action: "Reopened" })).signed_by_name, null);
check("other steps are untouched", after[1].state, "Not started");

section("ITP sign-off: lists");
check("my steps are those assigned to me, ignoring case", stepsFor(steps, "jordan beaton", false).map((s) => s.id), ["b"]);
check("all steps can be shown", stepsFor(steps, "jordan beaton", true).length, 4);
check("after signing, the next open step follows", nextOpenStep(steps, steps[1])?.id, "c");
check("at the end it wraps to the first open one", nextOpenStep(steps, steps[3])?.id, "a");
check("nothing open means none", nextOpenStep([step("a", 1, { state: "Passed" })], step("z", 9)), null);
