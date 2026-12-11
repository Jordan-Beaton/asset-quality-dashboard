// Brings evidence photos into the client report. Browser only.
// Photos are shrunk first so the finished PDF or Word file stays small enough to email to a client.
import { isEmbeddableImage, type ClientReportFile } from "./clientReport";

export type ReportImage = { dataUrl: string; width: number; height: number; bytes: Uint8Array };

const MAX_EDGE = 1100;
const QUALITY = 0.8;

function decodeDataUrl(dataUrl: string) {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function loadReportImage(url: string): Promise<ReportImage | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    const ratio = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const dataUrl = canvas.toDataURL("image/jpeg", QUALITY);
    return { dataUrl, width, height, bytes: decodeDataUrl(dataUrl) };
  } catch {
    return null;
  }
}

// Loads every photo among the given files. A photo that cannot be read is skipped, never fatal.
export async function loadReportImages(
  files: ClientReportFile[],
  signedUrl: (path: string) => Promise<string | null>,
): Promise<Record<string, ReportImage>> {
  const images: Record<string, ReportImage> = {};
  await Promise.all(
    files.filter(isEmbeddableImage).map(async (file) => {
      const url = await signedUrl(file.file_path);
      if (!url) return;
      const image = await loadReportImage(url);
      if (image) images[file.id] = image;
    }),
  );
  return images;
}
