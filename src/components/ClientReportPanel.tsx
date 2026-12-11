"use client";

import { useEffect, useMemo, useState } from "react";
import { ImsButton } from "./ImsPrimitives";
import { supabase } from "../lib/supabase";
import { openOrSaveBlob, saveBlobAsFile } from "../lib/fileOpen";
import {
  buildClientReport,
  clientReportFileName,
  isEmbeddableImage,
  type ClientReportAction,
  type ClientReportFile,
  type ClientReportObservation,
} from "../lib/clientReport";
import { renderLinkDiagram } from "../lib/clientReportDiagram";
import { loadReportImages } from "../lib/clientReportImages";

const BUCKET = "quality-evidence";

type Props = {
  observation: ClientReportObservation;
  actions: ClientReportAction[];
  observationFiles: ClientReportFile[];
  onClose: () => void;
};

async function signedUrl(path: string) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
  return error || !data?.signedUrl ? null : data.signedUrl;
}

async function logoDataUrl() {
  try {
    const response = await fetch("/enshore-primary-logo-colour.png");
    if (!response.ok) return undefined;
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

function dataUrlBytes(dataUrl: string) {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function preparedByName() {
  try {
    const { data } = await supabase.auth.getUser();
    const email = data.user?.email || "";
    if (!email) return "";
    // Name and job title both come from People Management (the title is the Role field there).
    const { data: person } = await supabase.from("people").select("name,role").ilike("email", email).maybeSingle();
    const name = ((person?.name as string | undefined) || "").trim();
    const title = ((person?.role as string | undefined) || "").trim();
    return name ? (title ? `${name}, ${title}` : name) : "";
  } catch {
    return "";
  }
}

export function ClientReportPanel({ observation, actions, observationFiles, onClose }: Props) {
  const [actionFiles, setActionFiles] = useState<Record<string, ClientReportFile[]>>({});
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [busy, setBusy] = useState<"" | "pdf" | "word">("");
  const [notice, setNotice] = useState("");

  const actionIds = useMemo(() => actions.map((action) => action.id).filter(Boolean), [actions]);
  const actionKey = actionIds.join(",");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoadingFiles(true);
      if (!actionIds.length) {
        setActionFiles({});
        setLoadingFiles(false);
        return;
      }
      const { data, error } = await supabase
        .from("evidence_files")
        .select("id,record_id,file_name,file_path,file_size,content_type")
        .eq("record_type", "ACTION")
        .in("record_id", actionIds)
        .order("uploaded_at", { ascending: true });
      if (cancelled) return;
      if (error) {
        setNotice(`Action evidence could not be read: ${error.message}`);
        setLoadingFiles(false);
        return;
      }
      const grouped: Record<string, ClientReportFile[]> = {};
      (data || []).forEach((row) => {
        const key = String(row.record_id);
        grouped[key] = [...(grouped[key] || []), { id: String(row.id), file_name: String(row.file_name), file_path: String(row.file_path), file_size: (row.file_size as number | null) ?? null, content_type: (row.content_type as string | null) ?? null }];
      });
      setActionFiles(grouped);
      setLoadingFiles(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionKey]);

  const model = useMemo(
    () => buildClientReport({ observation, actions, observationFiles, actionFiles }),
    [observation, actions, observationFiles, actionFiles],
  );

  const allFiles = useMemo(() => [...model.observationFiles, ...model.actions.flatMap((row) => row.files)], [model]);
  const photoCount = allFiles.filter(isEmbeddableImage).length;
  const otherCount = allFiles.length - photoCount;
  const missingEvidence = model.actions.filter((row) => row.noEvidence);

  async function generate(kind: "pdf" | "word") {
    setBusy(kind);
    setNotice(kind === "pdf" ? "Creating the PDF, including photos..." : "Creating the Word file, including photos...");
    try {
      const [images, logo, preparedBy] = await Promise.all([loadReportImages(allFiles, signedUrl), logoDataUrl(), preparedByName()]);
      const diagram = renderLinkDiagram(model);
      if (kind === "pdf") {
        const { createClientReportPdf } = await import("../lib/clientReportPdf");
        const pdf = createClientReportPdf(model, { logo, diagram, images, preparedBy });
        // Opens in a new tab so it can be read straight away and saved from there; saves to the device if the browser blocks the tab.
        openOrSaveBlob(pdf.output("blob"), clientReportFileName(model, "pdf"));
      } else {
        const { createClientReportWord } = await import("../lib/clientReportWord");
        const wordImages = Object.fromEntries(Object.entries(images).map(([id, image]) => [id, { bytes: image.bytes, width: image.width, height: image.height }]));
        const blob = await createClientReportWord(model, {
          logo: logo ? { bytes: dataUrlBytes(logo), type: logo.startsWith("data:image/png") ? "png" : "jpg" } : null,
          diagram: diagram ? { bytes: dataUrlBytes(diagram.dataUrl), width: diagram.width, height: diagram.height } : null,
          images: wordImages,
          preparedBy,
        });
        saveBlobAsFile(blob, clientReportFileName(model, "docx"));
      }
      const skipped = photoCount - Object.keys(images).length;
      setNotice(`${model.stageLabel} report created for ${model.reference}.${skipped > 0 ? ` ${skipped} photo${skipped === 1 ? "" : "s"} could not be read and ${skipped === 1 ? "was" : "were"} left out.` : ""}`);
    } catch (error) {
      setNotice(error instanceof Error ? `The report could not be created: ${error.message}` : "The report could not be created.");
    } finally {
      setBusy("");
    }
  }

  const chip = (text: string, tone: "ok" | "warn" | "neutral") => (
    <span style={{ display: "inline-block", padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, background: tone === "ok" ? "#E4F1E8" : tone === "warn" ? "#FFF1CC" : "#E6E6E1", color: tone === "ok" ? "#1E6B3A" : tone === "warn" ? "#8A5A00" : "#53565A" }}>{text}</span>
  );

  return (
    <section aria-label="Client report" style={{ marginTop: 16, border: "1px solid #d0d0ce", borderRadius: 12, padding: 18, background: "#fff", display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 18 }}>Client Report</h3>
          <p style={{ margin: "4px 0 0", color: "#53565a", fontSize: 14, maxWidth: 640 }}>
            One document joining {model.reference} to the actions raised from it. It leaves out internal review notes, so it can go to the client or be shared inside the company.
          </p>
        </div>
        <ImsButton variant="secondary" onClick={onClose}>Hide</ImsButton>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {chip(`${model.stageLabel} report`, model.stage === "final" ? "ok" : "warn")}
        {chip(model.progressText, model.stage === "final" ? "ok" : "neutral")}
        {loadingFiles ? chip("Checking evidence...", "neutral") : chip(`${photoCount} photo${photoCount === 1 ? "" : "s"}${otherCount ? `, ${otherCount} other file${otherCount === 1 ? "" : "s"}` : ""} attached`, "neutral")}
      </div>

      <p style={{ margin: 0, fontSize: 14 }}>{model.stageNote}</p>
      {missingEvidence.length ? (
        <p style={{ margin: 0, fontSize: 14, color: "#8A5A00" }}>
          No evidence is attached to {missingEvidence.map((row) => row.reference).join(", ")}. The report will say so. You can still create it, or add evidence to the action first.
        </p>
      ) : null}
      <div style={{ fontSize: 14 }}>
        <strong>Key message: </strong>
        {model.keyMessage ? model.keyMessage : <span style={{ color: "#53565a" }}>none set. Add one in the Close-out step if you want it on the front page.</span>}
      </div>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <ImsButton onClick={() => void generate("pdf")} disabled={Boolean(busy) || loadingFiles}>{busy === "pdf" ? "Creating PDF..." : "View PDF"}</ImsButton>
        <ImsButton variant="secondary" onClick={() => void generate("word")} disabled={Boolean(busy) || loadingFiles}>{busy === "word" ? "Creating Word file..." : "Download Word"}</ImsButton>
      </div>
      {notice ? <p role="status" style={{ margin: 0, fontSize: 13, color: "#53565a" }}>{notice}</p> : null}
    </section>
  );
}
