"use client";

// VAR export (docs/VAR.md §8): two SEPARATE actions on the ORIGINAL local file.
//  - "Baixar vídeo" → downloadFile(): an <a download>; the browser decides
//    where it goes (usually Downloads) and never confirms it finished.
//  - "Compartilhar" → shareFile(): the native share sheet, only when the
//    browser can share this kind of file.
// Nothing is re-recorded, converted or uploaded.

import type { ExportResult } from "@/lib/replayCore";

export type PreparedFile = { file: File; blob: Blob; name: string };

export function prepareFile(blob: Blob, name: string, mime: string): PreparedFile {
  const type = (mime || blob.type || "video/webm").split(";")[0];
  return { file: new File([blob], name, { type }), blob, name };
}

/** Before reading the video: can this browser share a file of this type at all? */
export function canShareType(name: string, mime: string): boolean {
  try {
    const n = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (typeof navigator.share !== "function" || typeof n.canShare !== "function") return false;
    return n.canShare({ files: [new File([], name, { type: (mime || "video/webm").split(";")[0] })] });
  } catch { return false; }
}

/** Is the tap that started the action still usable (downloads/share need one)? Unknown → true. */
export function tapStillActive(): boolean {
  const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  return ua ? ua.isActive : true;
}

export function canShareFile(p: PreparedFile): boolean {
  try {
    const n = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    return typeof navigator.share === "function" && typeof n.canShare === "function" && n.canShare({ files: [p.file] });
  } catch { return false; }
}

/** Native share. Cancelled by the user → "cancelled". A browser that wants a fresh tap → "needs_tap". */
export async function shareFile(p: PreparedFile, title: string): Promise<ExportResult> {
  try {
    await navigator.share({ files: [p.file], title });
    return "shared";
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === "AbortError") return "cancelled";
    if (name === "NotAllowedError") return "needs_tap"; // the user activation expired while the file was read
    return "failed";
  }
}

/** "Baixar vídeo": the browser saves the original file where it saves downloads. Never opens the share sheet. */
export function downloadFile(p: PreparedFile): ExportResult {
  try {
    const url = URL.createObjectURL(p.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = p.name;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // released once the browser took it
    return "download_started";
  } catch {
    return "failed";
  }
}
