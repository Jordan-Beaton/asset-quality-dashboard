// Shrinks a phone photo before it is uploaded. A phone photo is often 2 to 4 MB; the host refuses any request over about 4.5 MB,
// so two photos together could stop an observation from saving at all. A 1600 pixel JPEG is plenty to see a hazard and is
// usually a few hundred KB. Anything that is not a photo, or cannot be shrunk, is returned untouched.

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // keep clear of the 4.5 MB host limit
const SHRINK_ABOVE = 500 * 1024;

type Options = { maxEdge?: number; quality?: number };

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The size to draw at: the long edge becomes maxEdge, never enlarged. */
export function scaledSize(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const ratio = maxEdge / longest;
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

export async function compressImageForUpload(file: File, options: Options = {}): Promise<File> {
  const { maxEdge = 1600, quality = 0.8 } = options;
  try {
    if (!file.type.startsWith("image/") || file.type === "image/gif" || file.type === "image/svg+xml") return file;
    if (file.size <= SHRINK_ABOVE) return file;
    if (typeof document === "undefined" || typeof createImageBitmap !== "function") return file;

    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
    const { width, height } = scaledSize(bitmap.width, bitmap.height, maxEdge);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();

    const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return file;
  }
}
