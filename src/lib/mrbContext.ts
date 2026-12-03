// For the MRB: which ITP and supplier each inspection point belongs to. A point is a row of the NOI register (or a manual inspection).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { MrbPointContext, MrbRecord } from "./mrbBuilder";

const chunked = (values: string[], size = 80) => {
  const out: string[][] = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
};

export async function loadMrbContext(supabase: SupabaseClient, projectKey: string, records: MrbRecord[]): Promise<MrbPointContext> {
  const ids = new Set<string>();
  records.forEach((record) => (Array.isArray(record.point_snapshots) ? record.point_snapshots : []).forEach((point) => { if (point?.id) ids.add(String(point.id)); }));
  const pointIds = [...ids].filter((id) => !id.startsWith("manual-"));
  const manualIds = [...ids].filter((id) => id.startsWith("manual-")).map((id) => id.slice(7));

  const { data: itps } = await supabase.from("project_itps").select("id,document_number,title,supplier").eq("project_key", projectKey);
  const itpById = new Map((itps || []).map((itp: { id: string; document_number: string | null; title: string | null; supplier: string | null }) => [String(itp.id), itp]));
  const itpByNumber = new Map((itps || []).map((itp: { document_number: string | null; title: string | null; supplier: string | null }) => [String(itp.document_number || "").trim().toLowerCase(), itp]));
  const label = (itp?: { document_number: string | null; title: string | null }) => (itp ? [itp.document_number, itp.title].filter(Boolean).join(" ") : "");

  const context: MrbPointContext = new Map();
  for (const part of chunked(pointIds)) {
    const { data } = await supabase.from("project_noi_points").select("id,itp_id").in("id", part);
    (data || []).forEach((row: { id: string; itp_id: string | null }) => {
      const itp = itpById.get(String(row.itp_id));
      context.set(String(row.id), { itp: label(itp), supplier: String(itp?.supplier || "").trim() });
    });
  }
  for (const part of chunked(manualIds)) {
    const { data } = await supabase.from("project_manual_inspections").select("id,itp_reference,supplier").in("id", part);
    (data || []).forEach((row: { id: string; itp_reference: string | null; supplier: string | null }) => {
      const itp = itpByNumber.get(String(row.itp_reference || "").trim().toLowerCase());
      context.set(`manual-${row.id}`, { itp: label(itp) || String(row.itp_reference || "").trim(), supplier: String(itp?.supplier || row.supplier || "").trim() });
    });
  }
  return context;
}

// WebP, GIF and BMP pictures cannot go into a PDF as they are; the browser redraws them as PNG.
export async function convertImageToPng(bytes: Uint8Array, ext: string): Promise<Uint8Array | null> {
  const type = ext === "gif" ? "image/gif" : ext === "bmp" ? "image/bmp" : "image/webp";
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width; canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "#ffffff"; context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
