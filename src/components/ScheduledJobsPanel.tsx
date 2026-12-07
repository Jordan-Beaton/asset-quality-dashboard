"use client";

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { ImsPanel } from "./ImsPrimitives";

type Run = { id: string; job: string; trigger: string; started_at: string; ok: boolean; outcome: string | null };
type Job = { name: string; title: string; description: string; schedule: string; runnable: boolean; runs: Run[] };
type Data = { setupMissing: boolean; canRun: boolean; alerts: string[]; problems: Array<{ job: string; text: string }>; jobs: Job[] };

const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const TRIGGER: Record<string, string> = { supabase: "Supabase schedule", vercel: "Vercel schedule", manual: "Run now", unknown: "Unknown caller" };

// Admin / Settings, Scheduled Jobs: every scheduled job, when it last ran and what happened, with a warning if one is late or failed.
export function ScheduledJobsPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [alertText, setAlertText] = useState("");
  const [alertDirty, setAlertDirty] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/jobs", { cache: "no-store" });
      const body = (await response.json().catch(() => ({}))) as Data & { error?: string };
      if (!response.ok) throw new Error(body.error || "Could not load the scheduled jobs.");
      setData(body); setError("");
      setAlertText((current) => (alertDirty ? current : body.alerts.join("\n")));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load the scheduled jobs.");
    }
  }, [alertDirty]);
  useEffect(() => { void load(); }, [load]);

  async function runNow(job: Job) {
    setBusy(job.name); setNote(null);
    try {
      const response = await fetch(`/api/jobs/${job.name}`, { method: "POST" });
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; outcome?: string; error?: string };
      if (!response.ok) throw new Error(body.error || body.outcome || "That did not work.");
      setNote({ tone: body.ok === false ? "bad" : "ok", text: `${job.title}: ${body.outcome || "done"}` });
      await load();
    } catch (failure) {
      setNote({ tone: "bad", text: failure instanceof Error ? failure.message : "That did not work." });
    } finally {
      setBusy("");
    }
  }

  async function testAlert() {
    setBusy("test"); setNote(null);
    try {
      const response = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "test-alert" }) });
      const body = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!response.ok) throw new Error(body.error || "That did not work.");
      setNote({ tone: "ok", text: body.message || "Sent." });
    } catch (failure) {
      setNote({ tone: "bad", text: failure instanceof Error ? failure.message : "That did not work." });
    } finally {
      setBusy("");
    }
  }

  async function saveAlerts() {
    setBusy("alerts"); setNote(null);
    try {
      const emails = alertText.split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean);
      const response = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "save-alerts", emails }) });
      const body = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!response.ok) throw new Error(body.error || "That did not work.");
      setNote({ tone: "ok", text: body.message || "Saved." });
      setAlertDirty(false);
      await load();
    } catch (failure) {
      setNote({ tone: "bad", text: failure instanceof Error ? failure.message : "That did not work." });
    } finally {
      setBusy("");
    }
  }

  if (error) return <ImsPanel title="Scheduled Jobs" subtitle="Everything the IMS does on a timer."><p style={{ ...muted, color: "#F93822", fontWeight: 800 }}>{error}</p></ImsPanel>;
  if (!data) return <ImsPanel title="Scheduled Jobs" subtitle="Everything the IMS does on a timer."><p style={muted}>Loading...</p></ImsPanel>;

  return (
    <ImsPanel title="Scheduled Jobs" subtitle="Everything the IMS does on a timer: when each last ran, what happened, and a warning if one is late or failed.">
      {data.setupMissing ? (
        <p style={{ ...muted, color: "#F93822", fontWeight: 800 }}>The job log needs its one-off database setup first: run <code>scripts/sql/ims_jobs.sql</code> in the Supabase SQL editor, then refresh. The jobs themselves keep running as normal in the meantime.</p>
      ) : null}
      {data.problems.length ? (
        <div role="alert" style={alertBox}>
          <strong>{data.problems.length === 1 ? "A job needs attention" : `${data.problems.length} jobs need attention`}</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{data.problems.map((problem) => <li key={`${problem.job}${problem.text}`}><strong>{data.jobs.find((job) => job.name === problem.job)?.title || problem.job}</strong>: {problem.text}</li>)}</ul>
        </div>
      ) : data.setupMissing ? null : <p style={{ ...muted, fontWeight: 800, color: "#005670" }}>All jobs are on schedule.</p>}
      {note ? <p role="status" style={{ ...muted, fontWeight: 800, color: note.tone === "ok" ? "#005670" : "#F93822" }}>{note.text}</p> : null}

      <div style={{ display: "grid", gap: 12 }}>
        {data.jobs.map((job) => {
          const latest = job.runs[0];
          const problem = data.problems.find((item) => item.job === job.name);
          const status = problem ? { text: "Needs attention", style: pillBad } : latest ? { text: "On schedule", style: pillGood } : { text: "Not run yet", style: pillNeutral };
          return (
            <div key={job.name} style={jobCard}>
              <div style={jobHead}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 900, color: "#000000" }}>{job.title} <span style={status.style}>{status.text}</span></div>
                  <div style={muted}>{job.description}</div>
                  <div style={{ ...muted, marginTop: 4 }}><strong>Schedule:</strong> {job.schedule}</div>
                </div>
                {job.runnable && data.canRun ? <button type="button" style={runButton} disabled={busy !== ""} onClick={() => void runNow(job)}>{busy === job.name ? "Running..." : "Run now"}</button> : null}
              </div>
              <div style={{ ...muted, marginTop: 8 }}>
                {latest ? <><strong>Last run:</strong> {when(latest.started_at)} ({TRIGGER[latest.trigger] || latest.trigger}). {latest.ok ? "" : <span style={{ color: "#F93822", fontWeight: 800 }}>Failed. </span>}{latest.outcome}</> : "No run has been recorded yet."}
              </div>
              {job.runs.length > 1 ? (
                <details style={{ marginTop: 6 }}>
                  <summary style={{ ...muted, cursor: "pointer", fontWeight: 800 }}>Earlier runs</summary>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18, ...muted }}>
                    {job.runs.slice(1).map((run) => <li key={run.id}>{when(run.started_at)} ({TRIGGER[run.trigger] || run.trigger}): {run.ok ? "" : "Failed. "}{run.outcome}</li>)}
                  </ul>
                </details>
              ) : null}
            </div>
          );
        })}
      </div>

      <div style={{ ...jobCard, marginTop: 14 }}>
        <label htmlFor="job-alert-emails" style={{ fontWeight: 900, color: "#000000" }}>Who is emailed when a job needs attention</label>
        <div style={muted}>One email address per line. The watchdog checks every day at 14:30 and sends one email a day for the same problem. Leave empty for no emails; the warning above still shows.</div>
        <textarea id="job-alert-emails" rows={3} value={alertText} disabled={!data.canRun} onChange={(event) => { setAlertText(event.target.value); setAlertDirty(true); }} placeholder="name@enshoresubsea.com" style={textarea} />
        {data.canRun ? (
          <div style={{ display: "flex", gap: 9, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" style={runButton} disabled={busy !== "" || !alertDirty} onClick={() => void saveAlerts()}>{busy === "alerts" ? "Saving..." : "Save"}</button>
            <button type="button" style={testButton} disabled={busy !== ""} onClick={() => void testAlert()}>{busy === "test" ? "Sending..." : "Send a test alert to me"}</button>
            <span style={muted}>A test goes only to you, never to the list.</span>
          </div>
        ) : <div style={muted}>Only an Admin can change this list.</div>}
      </div>
    </ImsPanel>
  );
}

const muted: CSSProperties = { margin: 0, fontSize: 13, lineHeight: 1.5, color: "#53565A" };
const alertBox: CSSProperties = { border: "1px solid #F93822", borderRadius: 12, padding: "10px 14px", color: "#000000", background: "#ffffff", fontSize: 13, lineHeight: 1.5 };
const jobCard: CSSProperties = { border: "1px solid #D0D0CE", borderRadius: 14, padding: "12px 14px", background: "#ffffff", display: "grid", gap: 6 };
const jobHead: CSSProperties = { display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap", alignItems: "flex-start" };
const pill: CSSProperties = { display: "inline-block", marginLeft: 8, padding: "2px 9px", borderRadius: 99, fontSize: 11, fontWeight: 800, verticalAlign: "middle" };
const pillGood: CSSProperties = { ...pill, background: "#ECECE7", color: "#005670" };
const pillNeutral: CSSProperties = { ...pill, background: "#ECECE7", color: "#53565A" };
const pillBad: CSSProperties = { ...pill, background: "#F93822", color: "#ffffff" };
const runButton: CSSProperties = { padding: "9px 15px", border: 0, borderRadius: 10, background: "#005670", color: "#ffffff", fontWeight: 800, cursor: "pointer" };
const testButton: CSSProperties = { ...runButton, background: "#D0D0CE", color: "#000000" };
const textarea: CSSProperties = { padding: "10px 12px", borderRadius: 10, border: "1px solid #D0D0CE", background: "#ffffff", color: "#000000", fontFamily: "inherit", fontSize: 14, boxSizing: "border-box", width: "100%", maxWidth: 520, resize: "vertical" };
