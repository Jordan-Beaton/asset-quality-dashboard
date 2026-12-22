// Sign-offs made on a phone are saved on the phone first (with their photos), then sent. With no signal they wait in the
// phone's own storage and go when it returns. Browser only.
import { supabase } from "./supabase";
import { safeEvidenceName } from "./observationEdits";
import { stepFieldsFor, type QueuedSignOff } from "./itpSignOff";

// Photos are kept as plain bytes: some phones (iPhones especially) refuse to store a picture or file object.
export type QueuedFile = { id: string; name: string; type: string; data: ArrayBuffer };
export type QueueEntry = QueuedSignOff & { files: QueuedFile[] };

const DB = "ims-itp";
const STORE = "signoffs";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const request = work(transaction.objectStore(STORE));
    transaction.oncomplete = () => {
      db.close();
      resolve(request.result);
    };
    // The reason is on the request while the error is still travelling up; the transaction only has it once aborted.
    transaction.onabort = () => {
      db.close();
      reject(new Error(request.error?.message || transaction.error?.message || request.error?.name || transaction.error?.name || "the phone's storage refused it"));
    };
  });
}

export const queueSignOff = (entry: QueueEntry) => run("readwrite", (store) => store.put(entry));
export const queuedSignOffs = () => run<QueueEntry[]>("readonly", (store) => store.getAll() as IDBRequest<QueueEntry[]>);
const remove = (id: string) => run("readwrite", (store) => store.delete(id));

const alreadyThere = (error: { code?: string; message?: string } | null) => Boolean(error && (error.code === "23505" || /already exists|duplicate/i.test(error.message || "")));

// Also used on its own when the phone will not store a sign-off but there is signal.
export async function sendSignOff(entry: QueueEntry) {
  for (const file of entry.files) {
    const path = `internal-itp/evidence/${entry.stepId}/${file.id}-${safeEvidenceName(file.name)}`;
    const blob = new Blob([file.data], { type: file.type || "application/octet-stream" });
    const upload = await supabase.storage.from("project-documents").upload(path, blob, { upsert: false, contentType: file.type || undefined });
    if (upload.error && !alreadyThere(upload.error)) throw upload.error;
    const { error } = await supabase.from("internal_itp_step_files").insert({ id: file.id, step_id: entry.stepId, file_name: file.name, file_path: path, file_size: blob.size, content_type: file.type || null, uploaded_by: entry.byName });
    if (error && !alreadyThere(error)) throw error;
  }
  const { error: eventError } = await supabase.from("internal_itp_step_events").insert({ id: entry.id, step_id: entry.stepId, action: entry.action, note: entry.note || null, by_name: entry.byName, by_email: entry.byEmail, happened_at: entry.at, no_evidence: entry.noEvidence, past_hold: entry.pastHold });
  if (eventError && !alreadyThere(eventError)) throw eventError;
  const { error: stepError } = await supabase.from("internal_itp_run_steps").update({ ...stepFieldsFor(entry), updated_at: new Date().toISOString() }).eq("id", entry.stepId);
  if (stepError) throw stepError;
}

let sending: Promise<{ sent: number; left: number; error: string }> | null = null;

// Sends everything waiting, oldest first. Stops at the first failure so the order is kept; it is retried later.
export function sendQueuedSignOffs() {
  if (sending) return sending;
  sending = (async () => {
    let sent = 0;
    let error = "";
    const waiting = (await queuedSignOffs()).sort((a, b) => a.at.localeCompare(b.at));
    for (const entry of waiting) {
      if (!navigator.onLine) break;
      try {
        await sendSignOff(entry);
        await remove(entry.id);
        sent += 1;
      } catch (problem) {
        error = (problem as { message?: string })?.message || "Could not send";
        break;
      }
    }
    return { sent, left: (await queuedSignOffs()).length, error };
  })().finally(() => {
    sending = null;
  });
  return sending;
}
