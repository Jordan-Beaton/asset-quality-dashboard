"use client";

// The phone screen for signing off an internal ITP: my steps, one step per screen, photo, Pass.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { supabase } from "../lib/supabase";
import { compressImageForUpload } from "../lib/imageCompress";
import { applyQueued, nextOpenStep, openHoldsBefore, stepsFor, type SignAction, type SignableStep } from "../lib/itpSignOff";
import { queueSignOff, queuedSignOffs, sendQueuedSignOffs, sendSignOff, type QueueEntry } from "../lib/itpOfflineQueue";

type Step = SignableStep & { stage: string | null; activity: string; method: string | null; acceptance: string | null; record_required: string | null; role: string | null; party_codes: Record<string, string> | null; reconfirm: boolean };
type Saved = { title: string; runLabel: string; steps: Step[]; me: { name: string; email: string } };

const brand = "#005670";
const page: CSSProperties = { maxWidth: 480, margin: "0 auto", minHeight: "100vh", background: "#FFFFFF", display: "flex", flexDirection: "column", color: "#000000", fontSize: 15, lineHeight: 1.45 };
const top: CSSProperties = { background: brand, color: "#FFFFFF", padding: "12px 16px", position: "sticky", top: 0 };
const body: CSSProperties = { padding: 16, display: "flex", flexDirection: "column", gap: 12 };
const button: CSSProperties = { width: "100%", borderRadius: 12, border: `2px solid ${brand}`, background: brand, color: "#FFFFFF", fontWeight: 800, fontSize: 16, padding: 14, cursor: "pointer", fontFamily: "inherit" };
const secondary: CSSProperties = { ...button, background: "#FFFFFF", color: brand };
const link: CSSProperties = { background: "none", border: "none", padding: 0, color: brand, fontWeight: 800, fontSize: 15, cursor: "pointer", textAlign: "left", fontFamily: "inherit" };
const card: CSSProperties = { border: "1px solid #D0D0CE", borderRadius: 12, padding: 12, background: "#FFFFFF", textAlign: "left", width: "100%", cursor: "pointer", fontFamily: "inherit", fontSize: 15 };
const hold: CSSProperties = { background: "#FDE3DF", color: "#B3200F", borderRadius: 10, padding: "10px 12px", fontWeight: 800 };
const note: CSSProperties = { background: "#ECECE7", borderRadius: 10, padding: "10px 12px" };
const muted: CSSProperties = { color: "#53565A", fontSize: 13 };

const POINT: Record<string, { label: string; style: CSSProperties }> = {
  hold: { label: "Hold point", style: { background: "#FDE3DF", color: "#B3200F" } },
  witness: { label: "Witness point", style: { background: "#FFF1CC", color: "#8A5A00" } },
  review: { label: "Review", style: { background: "#EEF7F8", color: brand } },
};

function chip(text: string, style: CSSProperties) {
  return <span style={{ ...style, display: "inline-block", borderRadius: 999, padding: "2px 9px", fontSize: 12, fontWeight: 800, marginRight: 6 }}>{text}</span>;
}

function stateChip(step: Step) {
  if (step.state === "Passed") return chip("Signed", { background: "#E4F1E8", color: "#1E6B3A" });
  if (step.state === "Problem") return chip("Problem", { background: "#FDE3DF", color: "#B3200F" });
  if (step.state === "N/A") return chip("N/A", { background: "#E6E6E1", color: "#53565A" });
  const point = POINT[step.point_kind];
  return point ? chip(point.label, point.style) : null;
}

const newId = () => crypto.randomUUID();

export function ItpFieldSignOff() {
  const [runId, setRunId] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [online, setOnline] = useState(true);
  const [current, setCurrent] = useState("");
  const [everyone, setEveryone] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [asking, setAsking] = useState<"" | "Problem" | "N/A" | "Reopened">("");
  const [reason, setReason] = useState("");
  const [flash, setFlash] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (id: string) => {
    const key = `ims-itp-run-${id}`;
    try {
      const { data: run, error } = await supabase.from("internal_itp_runs").select("label,itp_id").eq("id", id).maybeSingle();
      if (error || !run) throw new Error(error?.message || "That checklist was not found.");
      const [itpRes, stepRes, userRes] = await Promise.all([
        supabase.from("internal_itps").select("title").eq("id", run.itp_id).maybeSingle(),
        supabase.from("internal_itp_run_steps").select("*").eq("run_id", id).order("position", { ascending: true }),
        supabase.auth.getUser(),
      ]);
      if (stepRes.error) throw new Error(stepRes.error.message);
      const email = userRes.data.user?.email || "";
      const { data: person } = email ? await supabase.from("people").select("name").ilike("email", email).maybeSingle() : { data: null };
      const next: Saved = { title: String(itpRes.data?.title || "ITP"), runLabel: String(run.label), steps: (stepRes.data || []) as Step[], me: { name: (person?.name as string | undefined) || email, email } };
      setSaved(next);
      setProblem("");
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // storage full or blocked: the screen still works while there is signal
      }
    } catch (error) {
      const kept = window.localStorage.getItem(key);
      if (kept) setSaved(JSON.parse(kept) as Saved);
      else setProblem(navigator.onLine ? (error as Error).message : "No signal, and this checklist has not been opened on this phone before. Open it once with signal.");
    }
  }, []);

  const sync = useCallback(
    async (id: string) => {
      try {
        const result = await sendQueuedSignOffs();
        setQueue(await queuedSignOffs());
        if (result.error) setFlash(`Saved on this phone. Sending failed, will try again: ${result.error}`);
        if (result.sent) await load(id);
      } catch {
        setFlash("This phone's storage could not be read.");
      }
    },
    [load],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("run") || "";
    setRunId(id);
    setCurrent(params.get("step") || "");
    setOnline(navigator.onLine);
    if (!id) {
      setProblem("No checklist chosen. Open this screen from the Internal ITP page.");
      return;
    }
    void queuedSignOffs().then(setQueue).catch(() => undefined);
    void load(id).then(() => sync(id));
    const up = () => {
      setOnline(true);
      void sync(id);
    };
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    const timer = window.setInterval(() => {
      if (navigator.onLine) void queuedSignOffs().then((waiting) => (waiting.length ? sync(id) : undefined));
    }, 30_000);
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .register("/itp-sw.js", { scope: "/projects/internal-itp/sign" })
        .then(() => navigator.serviceWorker.ready)
        .then((registration) => {
          const loaded = performance.getEntriesByType("resource").map((entry) => entry.name).filter((name) => name.includes("/_next/static/"));
          registration.active?.postMessage({ cache: ["/projects/internal-itp/sign", ...loaded] });
        })
        .catch(() => undefined);
    }
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      window.clearInterval(timer);
    };
  }, [load, sync]);

  const steps = useMemo(() => (saved ? applyQueued(saved.steps, queue.filter((item) => item.runId === runId)) : []), [saved, queue, runId]);
  const mine = useMemo(() => (saved ? stepsFor(steps, saved.me.name, false) : []), [steps, saved]);
  // With nothing assigned to this person, everything is shown rather than an empty screen.
  const list = everyone || !mine.length ? steps : mine;
  const step = steps.find((item) => item.id === current) || null;
  const holds = step ? openHoldsBefore(steps, step) : [];
  const waiting = queue.filter((item) => item.runId === runId).length;
  const signed = steps.filter((item) => item.state === "Passed" || item.state === "N/A").length;

  function openStep(id: string) {
    setCurrent(id);
    setFiles([]);
    setAsking("");
    setReason("");
    window.scrollTo(0, 0);
  }

  async function sign(action: SignAction, text = "", reconfirm = false) {
    if (!step || !saved || busy) return;
    const noEvidence = action === "Passed" && !files.length && !reconfirm;
    if (noEvidence && !window.confirm("No photo or file is attached. Sign it anyway? It will be recorded as signed without evidence.")) return;
    const pastHold = action === "Passed" && holds.length > 0;
    if (pastHold && !window.confirm(`Hold point ${holds.map((item) => item.step_number).join(", ")} has not been released. Sign anyway? It will be recorded as signed past a hold.`)) return;
    setBusy(true);
    try {
      const attached = await Promise.all(
        files.map(async (file) => {
          const small = await compressImageForUpload(file);
          return { id: newId(), name: small.name, type: small.type, data: await small.arrayBuffer() };
        }),
      );
      const entry: QueueEntry = { id: newId(), stepId: step.id, runId, action, note: text.trim(), byName: saved.me.name, byEmail: saved.me.email, at: new Date().toISOString(), noEvidence, pastHold, files: attached };
      let stored = true;
      try {
        await queueSignOff(entry);
        setQueue(await queuedSignOffs());
      } catch (storageProblem) {
        // The phone will not keep it. With signal, send it straight away instead of losing it.
        if (!navigator.onLine) throw storageProblem;
        stored = false;
        await sendSignOff(entry);
        await load(runId);
      }
      const word = action === "Passed" ? "signed" : action === "Reopened" ? "reopened" : action === "N/A" ? "marked N/A" : "recorded as a problem";
      setFlash(`Step ${step.step_number} ${word}${navigator.onLine ? "." : ", saved on this phone. It will send when there is signal."}`);
      const next = action === "Passed" || action === "N/A" ? nextOpenStep(list, step) : null;
      openStep(next?.id || "");
      if (stored && navigator.onLine) void sync(runId);
      if (!stored) setFlash(`Step ${step.step_number} ${word} and sent. This phone would not keep a copy, so do not sign with no signal on it.`);
    } catch (error) {
      setFlash(`Not saved: ${(error as Error)?.message || "this phone would not store it"}. Keep this screen open and try again.`);
    } finally {
      setBusy(false);
    }
  }

  // A laptop has no camera button worth the name, so the wording follows the device.
  const touch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

  return (
    <main style={page}>
      <header style={top}>
        <div style={{ fontSize: 13, opacity: 0.9 }}>{saved ? `${saved.title} · ${saved.runLabel}` : "Internal ITP"}</div>
        <div style={{ fontWeight: 800, fontSize: 18 }}>{step ? `Step ${step.step_number}` : "Sign-off"}</div>
      </header>

      {!online || waiting ? (
        <div style={{ background: "#FFF1CC", color: "#8A5A00", fontWeight: 800, fontSize: 13, padding: "8px 16px" }}>
          {!online ? "No signal. " : ""}
          {waiting ? `${waiting} saved on this phone, waiting to send.` : "You can still sign off."}
        </div>
      ) : null}

      <div style={body}>
        {flash ? <div role="status" style={{ background: "#E4F1E8", color: "#1E6B3A", borderRadius: 10, padding: "10px 12px", fontWeight: 700 }}>{flash}</div> : null}
        {problem ? <div style={hold}>{problem}</div> : null}
        {!saved && !problem ? <div style={muted}>Loading...</div> : null}

        {saved && !step ? (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <strong>{everyone || !mine.length ? "All steps" : "My steps"}</strong>
              {mine.length ? <button type="button" style={link} onClick={() => setEveryone((value) => !value)}>{everyone ? "Show my steps" : "Show all steps"}</button> : null}
            </div>
            <div style={muted}>{signed} of {steps.length} signed off on this checklist.</div>
            {list.map((item, index) => (
              <div key={item.id} style={{ display: "contents" }}>
                {item.stage && item.stage !== list[index - 1]?.stage ? <div style={{ ...muted, fontWeight: 800, marginTop: 6 }}>{item.stage}</div> : null}
                <button type="button" style={{ ...card, opacity: item.state === "Passed" || item.state === "N/A" ? 0.65 : 1 }} onClick={() => openStep(item.id)}>
                  {stateChip(item)}
                  <div><strong>{item.step_number}</strong> {item.activity}</div>
                </button>
              </div>
            ))}
            <a href="/projects/internal-itp" style={{ ...link, textDecoration: "none" }}>Back to the IMS</a>
          </>
        ) : null}

        {saved && step ? (
          <>
            <button type="button" style={link} onClick={() => openStep("")}>‹ All my steps</button>
            <strong style={{ fontSize: 17 }}>{step.activity}</strong>
            <div>{stateChip(step)}</div>
            {step.point_kind === "hold" && step.state === "Not started" ? <div style={hold}>HOLD POINT: work should not carry on until this is signed.</div> : null}
            {holds.length && step.state === "Not started" ? <div style={hold}>Hold {holds.map((item) => item.step_number).join(", ")} earlier in this checklist has not been released.</div> : null}
            {step.acceptance ? <div style={note}><strong>Pass if:</strong> {step.acceptance}</div> : null}
            {step.method ? <div style={muted}><strong>How:</strong> {step.method}</div> : null}
            {step.record_required ? <div style={muted}><strong>Record needed:</strong> {step.record_required}</div> : null}

            {asking ? (
              <>
                <label style={{ display: "grid", gap: 6, fontWeight: 800 }}>
                  {asking === "Problem" ? "What is wrong?" : asking === "N/A" ? "Why does it not apply?" : "Why is it being reopened?"}
                  <textarea style={{ fontFamily: "inherit", fontSize: 16, minHeight: 90, borderRadius: 10, border: "1px solid #D0D0CE", padding: 10 }} value={reason} onChange={(event) => setReason(event.target.value)} />
                </label>
                <button type="button" style={{ ...button, opacity: reason.trim() ? 1 : 0.4 }} disabled={!reason.trim() || busy} onClick={() => void sign(asking, reason)}>
                  {asking === "Problem" ? "Record the problem" : asking === "N/A" ? "Mark N/A" : "Reopen step"}
                </button>
                <button type="button" style={link} onClick={() => setAsking("")}>Cancel</button>
              </>
            ) : step.state === "Passed" || step.state === "N/A" ? (
              <>
                <div style={note}>
                  {step.state === "Passed" ? "Signed" : "Marked N/A"} by <strong>{step.signed_by_name}</strong>
                  {step.signed_at ? ` on ${new Date(step.signed_at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}
                  {step.sign_note ? <div>{step.sign_note}</div> : null}
                  {step.no_evidence ? <div>Signed without evidence.</div> : null}
                  {step.past_hold ? <div>Signed past a hold.</div> : null}
                </div>
                <button type="button" style={secondary} onClick={() => { setAsking("Reopened"); setReason(""); }}>Reopen this step</button>
              </>
            ) : (
              <>
                {step.state === "Problem" ? <div style={hold}>Problem recorded by {step.signed_by_name}: {step.sign_note}. Raise an NCR if needed, then pass the step once it is put right.</div> : null}
                {files.map((file, index) => (
                  <div key={`${file.name}-${index}`} style={{ display: "flex", justifyContent: "space-between", gap: 10, ...muted }}>
                    <span>{file.name}</span>
                    <button type="button" style={link} onClick={() => setFiles((all) => all.filter((_, position) => position !== index))}>Remove</button>
                  </div>
                ))}
                <label style={{ ...secondary, borderStyle: "dashed", textAlign: "center", boxSizing: "border-box", display: "block" }}>
                  {files.length ? "+ Another photo" : touch ? "Take photo" : "Add photo"}
                  <input type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(event) => { const picked = Array.from(event.target.files || []); setFiles((all) => [...all, ...picked]); event.target.value = ""; }} />
                </label>
                <label style={{ ...link, display: "block", textAlign: "center" }}>
                  Attach a file instead
                  <input type="file" multiple style={{ display: "none" }} onChange={(event) => { const picked = Array.from(event.target.files || []); setFiles((all) => [...all, ...picked]); event.target.value = ""; }} />
                </label>
                {step.reconfirm ? <button type="button" style={button} disabled={busy} onClick={() => void sign("Passed", "Re-confirmed. Evidence is on the first run.", true)}>Re-confirm from first run</button> : null}
                <button type="button" style={step.reconfirm ? secondary : button} disabled={busy} onClick={() => void sign("Passed")}>{busy ? "Saving..." : "Pass"}</button>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <button type="button" style={secondary} onClick={() => { setAsking("Problem"); setReason(""); }}>Problem</button>
                  <button type="button" style={secondary} onClick={() => { setAsking("N/A"); setReason(""); }}>N/A</button>
                </div>
              </>
            )}
            {step.party_codes ? <div style={muted}>Parties: {Object.entries(step.party_codes).map(([party, code]) => `${party} ${code}`).join(" · ")}</div> : null}
          </>
        ) : null}
      </div>
    </main>
  );
}
