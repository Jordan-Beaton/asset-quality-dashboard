"use client";

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { supabase } from "../lib/supabase";

type Settings = { enabled: boolean; recipients: Array<{ email: string; name?: string }>; last_sent_at: string | null; last_status: string | null; updated_by: string | null; last_checked_at?: string | null; last_check_note?: string | null };

const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "");

// Automatic weekly email of the eight-week lookahead (PDF plus a short summary), sent every Wednesday at midday UK time.
export function LookaheadEmailCard({ projectKey = "wadden-sea" }: { projectKey?: string }) {
  const [loaded, setLoaded] = useState(false);
  const [setupMissing, setSetupMissing] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "test" | "send">("");
  const [confirmSend, setConfirmSend] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  async function load() {
    const { data, error } = await supabase.from("project_lookahead_email_settings").select("*").eq("project_key", projectKey).maybeSingle();
    if (error) { setSetupMissing(true); setLoaded(true); return; }
    const row = (data || { enabled: false, recipients: [], last_sent_at: null, last_status: null, updated_by: null }) as Settings;
    setSettings(row);
    setEnabled(Boolean(row.enabled));
    setText((Array.isArray(row.recipients) ? row.recipients : []).map((r) => r.email).join("\n"));
    setLoaded(true);
  }
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const recipients = text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).map((email) => ({ email }));
  const dirty = settings ? enabled !== settings.enabled || recipients.map((r) => r.email.toLowerCase()).join("|") !== (settings.recipients || []).map((r) => r.email.toLowerCase()).join("|") : false;

  async function post(action: "save" | "test" | "send") {
    setBusy(action);
    setNote(null);
    try {
      const response = await fetch("/api/projects/lookahead-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, projectKey, enabled, recipients }),
      });
      const result = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!response.ok) throw new Error(result.error || "That did not work.");
      setNote({ tone: "ok", text: result.message || "Done." });
      if (action === "save" || action === "send") await load();
    } catch (error) {
      setNote({ tone: "bad", text: error instanceof Error ? error.message : "That did not work." });
    } finally {
      setBusy("");
      setConfirmSend(false);
    }
  }

  return (
    <div style={card}>
      <div style={head}>
        <div>
          <h3 style={title}>Weekly email to the client</h3>
          <p style={sub}>Sends this eight-week lookahead as a PDF with a short summary, every Wednesday at midday UK time. When nothing is planned it says so. Client-visible items only.</p>
        </div>
        {loaded && !setupMissing ? (
          <label style={switchLabel}>
            <input id="lookahead-email-enabled" type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} style={{ accentColor: "#005670", width: 18, height: 18 }} />
            <span>{enabled ? "On" : "Off"}</span>
          </label>
        ) : null}
      </div>

      {!loaded ? <p style={sub}>Loading…</p> : setupMissing ? (
        <p style={{ ...sub, color: "#F93822" }}>This needs its one-off database setup first: run <code>scripts/sql/project_lookahead_email.sql</code> in the Supabase SQL editor, then refresh.</p>
      ) : (
        <>
          <label style={field} htmlFor="lookahead-email-recipients">
            <span>Recipients (one email address per line)</span>
            <textarea id="lookahead-email-recipients" value={text} onChange={(event) => setText(event.target.value)} rows={4} placeholder="name@client.com" style={textarea} />
          </label>
          <div style={row}>
            <button type="button" style={primary} disabled={busy !== "" || !dirty} onClick={() => void post("save")}>{busy === "save" ? "Saving…" : "Save"}</button>
            <button type="button" style={secondary} disabled={busy !== "" || dirty} title={dirty ? "Save your changes first" : undefined} onClick={() => void post("test")}>{busy === "test" ? "Sending…" : "Send a test to me"}</button>
            <span style={small}>A test goes only to you, never to the recipients.</span>
          </div>
          <div style={row}>
            {confirmSend ? (
              <>
                <span style={{ ...small, fontWeight: 800, color: "#000000" }}>Send the real email to {recipients.length} recipient{recipients.length === 1 ? "" : "s"} now?</span>
                <button type="button" style={primary} disabled={busy !== ""} onClick={() => void post("send")}>{busy === "send" ? "Sending…" : "Yes, send now"}</button>
                <button type="button" style={secondary} disabled={busy !== ""} onClick={() => setConfirmSend(false)}>Cancel</button>
              </>
            ) : (
              <button type="button" style={secondary} disabled={busy !== "" || dirty || !recipients.length} title={dirty ? "Save your changes first" : undefined} onClick={() => setConfirmSend(true)}>Send now to the recipients</button>
            )}
            <span style={small}>Use this if the Wednesday email did not go out. It sends the real email to everyone listed.</span>
          </div>
          {note ? <p role="status" style={{ ...small, marginTop: 10, color: note.tone === "ok" ? "#005670" : "#F93822", fontWeight: 800 }}>{note.text}</p> : null}
          {settings?.last_status ? <p style={{ ...small, marginTop: 10 }}>Last send{settings.last_sent_at ? ` (${when(settings.last_sent_at)})` : ""}: {settings.last_status}</p> : null}
          {settings?.last_checked_at ? <p style={{ ...small, marginTop: 6 }}>Last schedule check ({when(settings.last_checked_at)}): {settings.last_check_note || "ran"}</p> : <p style={{ ...small, marginTop: 6 }}>The schedule has not checked in yet.</p>}
        </>
      )}
    </div>
  );
}

const card: CSSProperties = { marginTop: 16, padding: 16, border: "1px solid #D0D0CE", borderRadius: 14, background: "#ECECE7", color: "#53565A" };
const head: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 14, flexWrap: "wrap", marginBottom: 12 };
const title: CSSProperties = { margin: 0, fontSize: 16, color: "#000000" };
const sub: CSSProperties = { margin: "5px 0 0", fontSize: 13, lineHeight: 1.5, maxWidth: 680 };
const switchLabel: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 900, color: "#005670", fontSize: 14 };
const field: CSSProperties = { display: "grid", gap: 6, fontSize: 13, fontWeight: 800 };
const textarea: CSSProperties = { padding: "10px 12px", borderRadius: 10, border: "1px solid #D0D0CE", background: "#ffffff", color: "#000000", fontFamily: "inherit", fontSize: 14, boxSizing: "border-box", width: "100%", maxWidth: 520, resize: "vertical" };
const row: CSSProperties = { display: "flex", gap: 9, flexWrap: "wrap", alignItems: "center", marginTop: 12 };
const primary: CSSProperties = { padding: "10px 15px", border: 0, borderRadius: 10, background: "#005670", color: "#ffffff", fontWeight: 800, cursor: "pointer" };
const secondary: CSSProperties = { ...primary, background: "#D0D0CE", color: "#000000" };
const small: CSSProperties = { fontSize: 12, margin: 0 };
