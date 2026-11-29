"use client";

// "Salvar no celular" (docs/VAR.md §8): hands the ORIGINAL local file to the
// device — native share sheet when files can be shared, otherwise a download.
// Nothing is re-recorded, converted or uploaded; the destination (Galeria,
// Downloads, WhatsApp…) is chosen by the device, so the result reported is
// only what the browser tells us.

import type { ExportResult } from "@/lib/replayCore";

export type PreparedFile = { file: File; blob: Blob; name: string };

export function prepareFile(blob: Blob, name: string, mime: string): PreparedFile {
  const type = (mime || blob.type || "video/webm").split(";")[0];
  return { file: new File([blob], name, { type }), blob, name };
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

/** Download fallback: the browser saves the original file (usually in Downloads). */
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
