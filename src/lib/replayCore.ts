// Local replay of the match scoreboard (docs/REPLAY-LOCAL.md), for whoever
// may operate that scoreboard (same authorization as scoring): the pure rules — which
// recording format, quality presets, limits, storage advice, clip labels,
// cleanup selection and camera error messages. No imports, no browser APIs:
// unit-tested directly by Node (tests/replayCore.test.ts). The videos never
// leave the device; nothing here talks to the network.

/** Clip situation, as stored with the video on the device. */
export type ClipStatus = "RECORDING" | "AVAILABLE" | "KEPT" | "INTERRUPTED";

export const CLIP_STATUS_LABEL: Record<ClipStatus, string> = {
  RECORDING: "Gravando",
  AVAILABLE: "Disponível",
  KEPT: "Mantido para revisão",
  INTERRUPTED: "Interrompido",
};

/** Everything stored about a clip besides the video data. Never credentials. */
export type ClipMeta = {
  id: string;
  /** Account that made the recording. */
  ownerId: string;
  /** This device/browser (random id kept locally); absent on older clips. */
  deviceId?: string;
  tournamentId: string;
  matchId: string;
  setNumber: number;
  battle: number;
  /** 1 for the battle's first clip; a later start of the SAME battle (e.g. a
   *  recount after "Parar gravação") is take 2, 3… — never a silent duplicate. */
  take: number;
  /** Attempt of the battle (1 = first launch; +1 after each Reduel). */
  attempt?: number;
  /** Older versions: "saved/shared" in one field. Kept as read-only history. */
  exportedAt?: number | null;
  /** "Baixar vídeo": the download was REQUESTED (the browser doesn't confirm it finished). */
  downloadRequestedAt?: number | null;
  /** "Compartilhar": the native share sheet reported completion (cancel is not). */
  sharedAt?: number | null;
  /** "Tentativa anulada — Reduel": the launch was repeated (kept for review). */
  voided?: boolean;
  /** What the camera REPORTED when the clip started (docs/CAMERA-ARENA.md):
   *  effective size, frame rate, zoom, torch, and the framing setup id. */
  capture?: CaptureMeta | null;
  createdAt: number;
  durationMs: number;
  sizeBytes: number;
  mimeType: string;
  status: ClipStatus;
  /** Why the clip ended early, when it did. */
  endReason?: "limit" | "interrupted" | "camera" | "storage" | "left" | null;
  chunks: number;
};

// Order matters: MP4/H.264 first (Safari/iOS play it everywhere, and so does
// Chrome on recent versions), then WebM. "" lets the browser pick.
export const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1",
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
] as const;

/** First format this browser can record, or "" (browser default). Never a
 *  fixed format that part of the devices can't produce. */
export function pickRecorderMime(isTypeSupported: ((t: string) => boolean) | null | undefined): string {
  if (typeof isTypeSupported !== "function") return "";
  for (const t of MIME_CANDIDATES) {
    try { if (isTypeSupported(t)) return t; } catch { /* some browsers throw */ }
  }
  return "";
}

/** Short file kind for display ("MP4", "WebM"). */
export function formatLabel(mime: string): string {
  if (/mp4/i.test(mime)) return "MP4";
  if (/webm/i.test(mime)) return "WebM";
  return mime ? mime.split(";")[0] : "—";
}

export type QualityKey = "low" | "medium" | "high";
export const QUALITY: Record<QualityKey, { label: string; width: number; height: number; fps: number; bitsPerSecond: number }> = {
  low: { label: "Econômica (480p)", width: 854, height: 480, fps: 30, bitsPerSecond: 1_200_000 },
  medium: { label: "Padrão (720p)", width: 1280, height: 720, fps: 30, bitsPerSecond: 2_500_000 },
  high: { label: "Alta (1080p)", width: 1920, height: 1080, fps: 30, bitsPerSecond: 5_000_000 },
};
export const DEFAULT_QUALITY: QualityKey = "medium";
export function parseQuality(v: unknown): QualityKey {
  return v === "low" || v === "medium" || v === "high" ? v : DEFAULT_QUALITY;
}

/** Safety limit per clip: a Beyblade battle takes seconds; this only stops a
 *  forgotten recording from filling the device. */
export const MAX_CLIP_MS = 3 * 60 * 1000;
/** Data is handed to storage in blocks of this length (never the whole clip in memory). */
export const CHUNK_MS = 1000;

/** Rough size of a full-length clip at a quality (for the space check). */
export function estimatedClipBytes(q: QualityKey, ms = MAX_CLIP_MS): number {
  return Math.ceil((QUALITY[q].bitsPerSecond / 8) * (ms / 1000));
}

/**
 * Storage advice before a recording, from navigator.storage.estimate():
 *  "unknown" — the browser doesn't tell; "full" — not even one full clip
 *  fits; "low" — fewer than 5 full clips fit; "ok" otherwise.
 */
export function storageAdvice(est: { usage?: number; quota?: number } | null | undefined, clipBytes: number): "ok" | "low" | "full" | "unknown" {
  if (!est || typeof est.quota !== "number" || typeof est.usage !== "number" || est.quota <= 0) return "unknown";
  const free = est.quota - est.usage;
  if (free < clipBytes) return "full";
  if (free < clipBytes * 5) return "low";
  return "ok";
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 KB";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2).replace(".", ",")} GB`;
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function clipLabel(c: Pick<ClipMeta, "setNumber" | "battle" | "take"> & Partial<Pick<ClipMeta, "attempt" | "voided">>): string {
  const attempt = c.attempt && c.attempt > 1 ? ` · tentativa ${c.attempt}` : "";
  return `Set ${c.setNumber} · Batalha ${c.battle}${attempt}${c.take > 1 ? ` (tomada ${c.take})` : ""}${c.voided ? " · Tentativa anulada — Reduel" : ""}`;
}

/** Can the recorder pause/resume? Otherwise "pause" closes the clip and
 *  "resume" starts a continuation (next take) of the same battle attempt. */
export function canPauseRecorder(r: { pause?: unknown; resume?: unknown } | null | undefined): boolean {
  return !!r && typeof r.pause === "function" && typeof r.resume === "function";
}

/** Recorded (not paused) time of a clip. */
export function activeMs(r: { startedAt: number; pausedTotal: number; pausedAt: number | null }, now: number): number {
  return Math.max(0, now - r.startedAt - r.pausedTotal - (r.pausedAt != null ? now - r.pausedAt : 0));
}

/** Battle identity used to tie a clip to the battle being started. */
export const battleId = (setNumber: number, battle: number) => `${setNumber}:${battle}`;

/** Next take number for a battle, from the clips already stored for it. */
export function nextTake(clips: Pick<ClipMeta, "matchId" | "setNumber" | "battle" | "take">[], matchId: string, setNumber: number, battle: number): number {
  const same = clips.filter((c) => c.matchId === matchId && c.setNumber === setNumber && c.battle === battle);
  return same.length ? Math.max(...same.map((c) => c.take)) + 1 : 1;
}

/** Clips that belong to this account (never another account's on a shared device). */
export function ownClips<T extends Pick<ClipMeta, "ownerId">>(clips: T[], ownerId: string | null | undefined): T[] {
  if (!ownerId) return [];
  return clips.filter((c) => c.ownerId === ownerId);
}

/** Listed only for the account that recorded it, on the device that recorded it. */
export function visibleTo(c: Pick<ClipMeta, "ownerId" | "deviceId">, ownerId: string | null | undefined, deviceId: string | null | undefined): boolean {
  if (!ownerId || c.ownerId !== ownerId) return false;
  return !c.deviceId || !deviceId || c.deviceId === deviceId;
}

/**
 * A clip left as RECORDING by a page that was closed: it can't be finished.
 * With data it becomes INTERRUPTED (what was stored may play, or may not);
 * without data it is removed.
 */
export function recoverAction(c: Pick<ClipMeta, "status" | "chunks">): "keep" | "interrupt" | "delete" {
  if (c.status !== "RECORDING") return "keep";
  return c.chunks > 0 ? "interrupt" : "delete";
}

/**
 * Pre-selection for "Limpar gravações antigas": clips older than `days`,
 * oldest first. Clips kept for review are never pre-selected (the user has
 * to tick them explicitly) and are never removed silently.
 */
export function cleanupPreselect(clips: Pick<ClipMeta, "id" | "createdAt" | "status">[], now: number, days = 1): string[] {
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  return clips
    .filter((c) => c.status !== "KEPT" && c.status !== "RECORDING" && c.createdAt < cutoff)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((c) => c.id);
}

export const totalBytes = (clips: Pick<ClipMeta, "sizeBytes">[]) => clips.reduce((n, c) => n + (c.sizeBytes || 0), 0);

/** getUserMedia / MediaRecorder error → what the user reads. Arbitration
 *  always continues (the camera is optional). */
export function cameraErrorMessage(e: unknown): string {
  const name = (e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "") || "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Permissão da câmera negada. Libere a câmera nas configurações do navegador para este site, ou continue sem câmera.";
    case "NotFoundError":
    case "OverconstrainedError":
    case "DevicesNotFoundError":
      return "Nenhuma câmera disponível neste aparelho (ou a câmera escolhida não existe mais).";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "A câmera está ocupada por outro aplicativo ou não pôde ser aberta. Feche o outro aplicativo e tente de novo.";
    case "NotSupportedError":
    case "UNSUPPORTED":
      return "Este navegador não permite gravar vídeo da câmera. A arbitragem continua normalmente, sem replay.";
    case "QuotaExceededError":
      return "Sem espaço no armazenamento deste navegador para gravar. Apague gravações antigas ou continue sem câmera.";
    default:
      return "Não foi possível iniciar a câmera. Tente de novo ou continue sem câmera.";
  }
}

/** Seek steps offered in the player — seconds, never "frames": the device
 *  doesn't guarantee frame-accurate seeking. */
export const SEEK_STEPS = [-1, -0.2, 0.2, 1] as const;
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2] as const;
export const speedLabel = (s: number) => `${String(s).replace(".", ",")}×`;
const SPEED_WORD: Record<string, string> = { "0.25": "câmera lenta", "0.5": "lento", "0.75": "um pouco lento", "1": "normal", "1.5": "rápido", "2": "acelerado" };
/** "0,25× — câmera lenta", "1× — normal", "2× — acelerado". */
export const speedLabelLong = (s: number) => `${speedLabel(s)}${SPEED_WORD[String(s)] ? ` — ${SPEED_WORD[String(s)]}` : ""}`;

/** What the camera / file REPORTED (docs/VAR.md §orientação). Never assumed. */
export type CaptureMeta = {
  width: number | null; height: number | null; frameRate: number | null; zoom: number | null; torch: boolean | null; configId: string | null;
  /** screen.orientation.type when the clip started / ended. */
  orientation?: string | null; orientationEnd?: string | null;
  /** Live preview element size after loadedmetadata. */
  previewWidth?: number | null; previewHeight?: number | null;
  /** Camera size (getSettings) when the clip ended. */
  endWidth?: number | null; endHeight?: number | null;
  /** videoWidth/videoHeight of the SAVED file, measured when it was opened. */
  fileWidth?: number | null; fileHeight?: number | null;
};

export type Shape = "horizontal" | "vertical" | "quadrado" | "desconhecido";
export function shapeOf(w: number | null | undefined, h: number | null | undefined): Shape {
  if (!w || !h) return "desconhecido";
  return w > h ? "horizontal" : h > w ? "vertical" : "quadrado";
}

/**
 * Why a clip looks the way it does — kept apart: the CAMERA output (start/end),
 * the SAVED file as the player decodes it, and the screen orientation. A file
 * whose shape differs from the camera's means the player applied rotation
 * metadata. Nothing here rotates anything.
 */
export function orientationVerdict(c: CaptureMeta | null | undefined): { file: Shape; camera: Shape; note: string } {
  const camera = shapeOf(c?.width, c?.height);
  const file = shapeOf(c?.fileWidth, c?.fileHeight);
  let note = "";
  if (camera === "vertical") note = "A câmera entregou imagem vertical (celular em pé ou página em retrato quando o trecho começou).";
  else if (c?.endWidth && c?.endHeight && shapeOf(c.endWidth, c.endHeight) !== camera && camera !== "desconhecido") note = "A orientação da câmera mudou durante o trecho.";
  else if (file !== "desconhecido" && camera !== "desconhecido" && file !== camera) note = "O reprodutor aplicou metadados de rotação do arquivo.";
  else if (file === "horizontal") note = "Arquivo horizontal.";
  return { file, camera, note };
}

/** "Gravando 00:12" style clock (minutes always two digits). */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

// ── Export (docs/VAR.md §8): "Baixar vídeo" and "Compartilhar" are separate ──
// The ORIGINAL local file, never converted. A download goes where the browser
// puts it (usually Downloads); the web can't place it in the Galeria.

/** Extension of the REAL format (never rename WebM to MP4). */
export function extensionFor(mime: string | null | undefined): string {
  const base = String(mime ?? "").split(";")[0].trim().toLowerCase();
  if (base === "video/mp4") return "mp4";
  if (base === "video/webm") return "webm";
  if (base === "video/quicktime") return "mov";
  if (base === "video/x-matroska") return "mkv";
  return "webm"; // MediaRecorder default in Chromium/Firefox
}
const slug = (s: string) =>
  String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "Torneio";

/** LBL_Torneio_Set1_Batalha3_Tentativa1.webm */
export function exportFileName(tournamentName: string | null | undefined, c: Pick<ClipMeta, "setNumber" | "battle" | "attempt" | "take" | "mimeType" | "voided">): string {
  const take = c.take > 1 ? `_Tomada${c.take}` : "";
  const voided = c.voided ? "_Anulada" : "";
  return `LBL_${slug(tournamentName ?? "Torneio")}_Set${c.setNumber}_Batalha${c.battle}_Tentativa${c.attempt ?? 1}${take}${voided}.${extensionFor(c.mimeType)}`;
}

/**
 * Only finished, playable clips can be exported: never one still recording
 * or without data; an interrupted one only after it was opened and decoded
 * (its file size was measured by the player).
 */
export function exportable(c: Pick<ClipMeta, "status" | "chunks" | "sizeBytes" | "capture">): { ok: boolean; reason?: string } {
  if (c.status === "RECORDING") return { ok: false, reason: "Ainda gravando." };
  if (!c.chunks || !c.sizeBytes) return { ok: false, reason: "Sem vídeo gravado." };
  if (c.status === "INTERRUPTED" && !c.capture?.fileWidth) return { ok: false, reason: "Trecho interrompido: abra-o primeiro para conferir se ele toca." };
  return { ok: true };
}

export type ExportResult = "shared" | "download_started" | "cancelled" | "needs_tap" | "failed";
export const EXPORT_MESSAGE: Record<ExportResult, string> = {
  shared: "Compartilhamento concluído pelo aparelho.",
  download_started: "Download iniciado. Confira Downloads ou Meus Arquivos.",
  cancelled: "Compartilhamento cancelado. Nada foi enviado.",
  needs_tap: "Vídeo pronto: toque no botão de novo.",
  failed: "Não foi possível exportar o vídeo.",
};
/** Only a known result is recorded: a requested download or a completed share. */
export const exportSucceeded = (r: ExportResult) => r === "shared" || r === "download_started";
export type ExportKind = "download" | "share";
/** Metadata to record for a result (null: nothing to record — cancel, failure, waiting for a tap). */
export function exportMark(r: ExportResult, now: number): { downloadRequestedAt?: number; sharedAt?: number } | null {
  return r === "download_started" ? { downloadRequestedAt: now } : r === "shared" ? { sharedAt: now } : null;
}
/** The Galeria may not list some formats; the file still plays in a compatible app. */
export function galleryNote(mime: string | null | undefined): string | null {
  const ext = extensionFor(mime);
  if (ext === "mp4" || ext === "mov") return null;
  return `Arquivo ${ext.toUpperCase()} original: algumas Galerias não mostram este formato. Ele abre no navegador ou em apps compatíveis (por exemplo, VLC).`;
}
/** History line shown on a clip (what is known, nothing more). */
export function exportHistory(c: Pick<ClipMeta, "downloadRequestedAt" | "sharedAt" | "exportedAt">, fmt: (t: number) => string): string[] {
  const out: string[] = [];
  if (c.downloadRequestedAt) out.push(`Download solicitado às ${fmt(c.downloadRequestedAt)}`);
  if (c.sharedAt) out.push(`Compartilhado às ${fmt(c.sharedAt)}`);
  if (!out.length && c.exportedAt) out.push(`Exportado às ${fmt(c.exportedAt)} (versão anterior)`);
  return out;
}


// ── Past tournaments: "Vídeos do VAR" (docs/TORNEIOS-PASSADOS.md) ──
export type LocalClipState = "ok" | "unavailable";
/**
 * A clip is playable only when its metadata says it finished with video AND
 * the blocks are really on this device. Missing/incomplete → "unavailable"
 * (never "deleted": an empty answer proves nothing about other devices).
 */
export function localClipState(c: { status: ClipStatus; chunks: number; sizeBytes: number }, storedChunks: number | undefined): LocalClipState {
  if (c.status === "RECORDING") return "unavailable";
  if (!c.chunks || !c.sizeBytes || storedChunks == null || storedChunks < c.chunks) return "unavailable";
  return "ok";
}

/** Clips kept for review first, then newest; optionally one match only. */
export function libraryList<T extends { matchId: string; status: ClipStatus; createdAt: number }>(clips: T[], matchId?: string | null): T[] {
  return clips
    .filter((c) => !matchId || c.matchId === matchId)
    .sort((a, b) => Number(b.status === "KEPT") - Number(a.status === "KEPT") || b.createdAt - a.createdAt);
}

/** Tags shown on a clip: Reduel (annulled attempt or a later attempt) and interrupted recordings. */
export function clipTags(c: { voided?: boolean; attempt?: number; status: ClipStatus; endReason?: string | null }): string[] {
  const out: string[] = [];
  if (c.voided) out.push("Reduel · tentativa anulada");
  else if ((c.attempt ?? 1) > 1) out.push("Após Reduel");
  if (c.status === "INTERRUPTED" || (c.endReason && c.endReason !== "limit")) out.push("Gravação interrompida");
  if (c.status === "KEPT") out.push("Conferir depois");
  return out;
}

export const VAR_LIBRARY_TEXT = {
  intro: "Os vídeos do VAR ficam somente no aparelho e navegador em que foram gravados.",
  empty: "Nenhum vídeo deste torneio foi encontrado neste dispositivo. Se você gravou em outro aparelho ou navegador, acesse por ele.",
  emptyMatch: "Nenhum vídeo desta partida foi encontrado neste dispositivo. Se você gravou em outro aparelho ou navegador, acesse por ele.",
  unavailable: "Este vídeo não está disponível para reprodução.",
  loading: "Carregando vídeos…",
  failed: "Não foi possível acessar o armazenamento deste navegador.",
  noAccount: "Entre com a conta que fez as gravações para ver os vídeos deste aparelho.",
  storage: "Limpar os dados do site ou ações de armazenamento do navegador podem remover estes arquivos. Cópias que você salvou no celular não são afetadas.",
} as const;
