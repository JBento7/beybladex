"use client";

// Local replay UI inside the match scoreboard (docs/REPLAY-LOCAL.md), for
// whoever may operate it: camera bar with a
// collapsible preview, replay player, the match's recordings list, cleanup
// and the end-of-match summary. Everything plays from THIS device's storage
// (works offline) and nothing here changes points, undoes launches or starts
// a battle.

import { useEffect, useRef, useState } from "react";
import {
  CLIP_STATUS_LABEL, SPEEDS, cleanupPreselect, clipLabel, clock, estimatedClipBytes, formatBytes, formatDuration,
  formatLabel, shapeOf, speedLabelLong, storageAdvice, totalBytes, type ClipMeta,
} from "@/lib/replayCore";
import { exitFullscreen, isFs, requestFullscreen } from "@/lib/client/fullscreen";
import { EXPORT_MESSAGE, exportFileName, exportHistory, exportMark, exportable, galleryNote, type ExportKind, type ExportResult } from "@/lib/replayCore";
import { canShareFile, canShareType, downloadFile, prepareFile, shareFile, tapStillActive, type PreparedFile } from "@/lib/client/clipExport";
import type { ReplayRecorder } from "@/lib/client/useReplayRecorder";
import type { CameraControls } from "@/lib/client/useCameraControls";

/**
 * What the player and the export buttons ("Baixar vídeo" / "Compartilhar") need from storage. The live
 * scoreboard passes its recorder; a past tournament's "Vídeos do VAR" passes
 * a read-only library (useLocalClipLibrary) with no camera at all.
 */
export type ClipOps = Pick<ReplayRecorder, "blobOf" | "noteFileDims" | "markKept" | "deleteMany" | "markExported">;

const recs = (n: number) => (n === 1 ? "a gravação" : `as ${n} gravações`);
const STORAGE_MSG = "Os vídeos ficam no armazenamento deste navegador. Limpar os dados do site ou ações do navegador podem removê-los.";

function Preview({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.srcObject = stream;
    if (stream) void v.play().catch(() => undefined);
    return () => { v.srcObject = null; };
  }, [stream]);
  return <video ref={ref} muted playsInline autoPlay aria-label="Prévia da câmera" className="w-full max-h-44 rounded-lg bg-black object-contain" />;
}

/** Short VAR status (details only on demand). */
function VarStatus({ r }: { r: ReplayRecorder }) {
  const space = storageAdvice(r.storage, estimatedClipBytes(r.quality));
  const last = r.clips.find((c) => c.id === r.lastClipId);
  const base = "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-bold";
  if (r.status === "recording") return <span role="status" className={`${base} border-red-500/60 bg-red-900/30 text-red-200`}><span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-red-500" />Gravando {clock(r.elapsed)}</span>;
  if (r.status === "paused") return <span role="status" className={`${base} border-amber-500/60 text-amber-200`}>❚❚ Gravação pausada</span>;
  if (r.status === "finalizing") return <span role="status" className={`${base} border-amber-500/50 text-amber-200`}>◐ Salvando…</span>;
  if (space === "full") return <span role="status" className={`${base} border-red-500/60 text-red-200`}>⚠ Sem espaço para gravar</span>;
  if (r.status === "saved") return <span role="status" className={`${base} border-green-500/50 text-green-300`}>✓ {last?.voided ? "Tentativa anulada salva" : last?.status === "INTERRUPTED" ? "Trecho interrompido salvo" : "Vídeo salvo"}</span>;
  return <span role="status" className={`${base} border-green-500/40 text-green-300`}>● Câmera pronta</span>;
}

/** "Lanterna ligada / desligada" — the APPLIED state (aria-pressed), only when the camera has a torch. */
export function TorchButton({ cam, className = "" }: { cam?: CameraControls; className?: string }) {
  if (!cam?.caps?.torch) return null;
  return (
    <button type="button" onClick={() => void cam.setTorch(!cam.torchOn)} aria-pressed={!!cam.torchOn}
      className={`min-h-[44px] px-3 rounded-lg border text-sm font-bold ${cam.torchOn ? "border-brand-yellow text-brand-yellow" : "border-line text-gray-200"} ${className}`}>
      🔦 {cam.torchOn ? "Lanterna ligada" : "Lanterna desligada"}
    </button>
  );
}

/** Error short line + "Ver detalhes". */
function Details({ text }: { text: string | null }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <span className="text-xs">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="underline min-h-[44px] px-1 text-gray-300">{open ? "Ocultar detalhes" : "Ver detalhes"}</button>
      {open && <span className="block mt-1 text-gray-300">{text}</span>}
    </span>
  );
}

/**
 * VAR in the standard scoreboard: only "Modo câmera", "Lanterna" (if any),
 * "Vídeos" and "Ajustes" up front; everything technical lives in Ajustes.
 * Pause/Reduel/review appear only when they apply.
 */
export function ReplayBar({ r, cam, onCameraMode, onVideos, onSettings, onReviewLast, onReviewSegment, onReduel, showPreview }: {
  r: ReplayRecorder;
  cam?: CameraControls;
  onCameraMode: () => void;
  onVideos: () => void;
  onSettings: () => void;
  onReviewLast: () => void;
  /** Paused: close the local file, then play it (never an unfinished file). */
  onReviewSegment?: () => void;
  /** Paused during a battle: offer "Reduel — repetir lançamento". */
  onReduel?: () => void;
  showPreview: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>) => { if (busy) return; setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const n = r.clips.length;
  const btn = "min-h-[44px] px-3 rounded-lg text-sm font-bold";
  const common = (
    <>
      <button type="button" onClick={onVideos} className={`${btn} border border-line text-gray-200`}>🎞 Vídeos{n ? ` (${n})` : ""}</button>
      <button type="button" onClick={onSettings} className={`${btn} border border-line text-gray-200`}>⚙ Ajustes</button>
    </>
  );
  if (r.status === "off" || r.status === "starting" || r.status === "error") {
    return (
      <div className="mb-2 rounded-xl border border-line bg-[#151B23] px-2.5 py-2 flex flex-wrap items-center gap-2">
        <b className="text-sm text-white mr-1">VAR</b>
        <button type="button" onClick={onCameraMode} disabled={r.status === "starting"} className={`${btn} bg-brand-yellow text-black font-black disabled:opacity-50`}>📷 {r.status === "starting" ? "Abrindo câmera…" : "Modo câmera"}</button>
        {common}
        {r.status === "error" && (
          <span role="alert" className="basis-full text-sm text-red-200">⚠ A câmera não abriu. <Details text={r.message} /></span>
        )}
      </div>
    );
  }
  return (
    <div className="mb-2 rounded-xl border border-line bg-[#151B23] px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-sm text-white">VAR</b>
        <VarStatus r={r} />
        {r.status === "recording" && (
          <>
            <button type="button" disabled={busy} onClick={() => act(() => r.pause())} className={`${btn} bg-[#F59E0B] text-black`}>❚❚ Pausar</button>
            <button type="button" disabled={busy} onClick={() => act(() => r.stopRecording())} className={`${btn} border border-line text-gray-300`}>■ Parar</button>
          </>
        )}
        {r.status === "paused" && (
          <>
            <button type="button" disabled={busy} onClick={() => act(() => r.resume())} className={`${btn} border border-red-500/60 text-red-100`}>● Retomar</button>
            {onReviewSegment && <button type="button" disabled={busy} onClick={onReviewSegment} className={`${btn} bg-brand-yellow text-black`}>▶ Rever</button>}
            {onReduel && <button type="button" disabled={busy} onClick={onReduel} className={`${btn} border border-[#38BDF8]/70 text-[#38BDF8]`}>↺ Reduel</button>}
          </>
        )}
        {r.status === "saved" && r.lastClipId && <button type="button" onClick={onReviewLast} className={`${btn} bg-brand-yellow text-black`}>▶ Rever lance</button>}
        <TorchButton cam={cam} />
        {common}
        {cam?.status === "needs_check" && <span className="text-xs text-amber-200">⚠ Confira o enquadramento</span>}
      </div>
      {(r.message || r.notice || cam?.notice) && (
        <p role="status" className="mt-1 text-xs text-amber-100">
          ⚠ {r.message ? "Falha de gravação." : "Aviso do VAR."} <Details text={[r.message, r.notice, cam?.notice].filter(Boolean).join(" ")} />
          <button type="button" className="underline min-h-[44px] px-1" onClick={() => { r.dismissNotice(); cam?.dismissNotice(); if (r.message) r.dismissMessage(); }}>ok</button>
        </p>
      )}
      {showPreview && <div className="mt-2"><Preview stream={r.stream} /></div>}
    </div>
  );
}

/**
 * Export of ONE clip's original file (docs/VAR.md §8), two separate actions:
 *  - "⬇ Baixar vídeo" (main): a download only — never the share sheet;
 *  - "Compartilhar" (secondary): the native share sheet, only when supported.
 * The file is read once; if the browser needs a new tap after reading it,
 * "Vídeo pronto — baixar/compartilhar" uses the SAME prepared file. The VAR
 * copy is never removed here except by "Já conferi o arquivo — descartar
 * cópia do VAR" (with confirmation).
 */
export function SaveToPhone({ clip, r, tournamentName, onDiscarded, compact = false, showDiscard = true }: {
  clip: ClipMeta; r: ClipOps; tournamentName: string | null; onDiscarded?: () => void; compact?: boolean;
  /** false inside the player: its menu already has its own discard. */
  showDiscard?: boolean;
}) {
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const [waiting, setWaiting] = useState<ExportKind | null>(null); // prepared, needs a fresh tap
  const [msg, setMsg] = useState<{ text: string; tone: "ok" | "info" | "warn" } | null>(null);
  const [done, setDone] = useState<{ download?: number; share?: number }>({});
  const prep = useRef<PreparedFile | null>(null);
  const lock = useRef(false);
  const can = exportable(clip);
  const name = exportFileName(tournamentName, clip);
  const [shareOk, setShareOk] = useState(false);
  useEffect(() => { setShareOk(canShareType(name, clip.mimeType)); }, [name, clip.mimeType]);
  const note = galleryNote(clip.mimeType);
  const btn = `min-h-[44px] ${compact ? "px-3 text-sm" : "px-4 text-sm"} rounded-lg font-bold disabled:opacity-40`;
  const hhmm = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  const finish = async (res: ExportResult) => {
    const mark = exportMark(res, Date.now());
    if (mark) {
      setDone((d) => ({ ...d, ...(mark.downloadRequestedAt ? { download: mark.downloadRequestedAt } : {}), ...(mark.sharedAt ? { share: mark.sharedAt } : {}) }));
      await r.markExported(clip.id, mark);
    }
    setMsg({ text: EXPORT_MESSAGE[res], tone: res === "shared" || res === "download_started" ? "ok" : res === "cancelled" ? "info" : "warn" });
  };
  const run = async (kind: ExportKind, p: PreparedFile) => {
    if (kind === "download") return downloadFile(p);
    if (!canShareFile(p)) return "failed" as const;
    return shareFile(p, name);
  };
  const act = async (kind: ExportKind) => {
    if (lock.current || !can.ok) return;
    lock.current = true; setBusy(kind); setMsg(null);
    try {
      if (waiting === kind && prep.current) { // second tap: same file, no new preparation
        setWaiting(null);
        const res = await run(kind, prep.current);
        if (res === "needs_tap") { setWaiting(kind); setMsg({ text: EXPORT_MESSAGE.needs_tap, tone: "info" }); } else await finish(res);
        return;
      }
      if (!prep.current) {
        setMsg({ text: "Preparando vídeo…", tone: "info" });
        const blob = await r.blobOf(clip);
        if (!blob.size) { setMsg({ text: EXPORT_MESSAGE.failed, tone: "warn" }); return; }
        prep.current = prepareFile(blob, name, clip.mimeType);
      }
      // Reading the file can outlast the tap: then ask for one more tap instead of failing.
      if (!tapStillActive()) { setWaiting(kind); setMsg({ text: kind === "download" ? "Vídeo pronto — toque em “Vídeo pronto — baixar”." : "Vídeo pronto — toque em “Vídeo pronto — compartilhar”.", tone: "info" }); return; }
      const res = await run(kind, prep.current);
      if (res === "needs_tap") { setWaiting(kind); setMsg({ text: EXPORT_MESSAGE.needs_tap, tone: "info" }); } else await finish(res);
    } catch { setMsg({ text: EXPORT_MESSAGE.failed, tone: "warn" }); }
    finally { lock.current = false; setBusy(null); }
  };
  const discard = async () => {
    if (!window.confirm("Descartar a cópia do VAR? Remove só a gravação guardada pelo site neste aparelho. O arquivo baixado ou compartilhado não é apagado — confira antes se ele abre.")) return;
    await r.deleteMany([clip.id]);
    onDiscarded?.();
  };
  const history = exportHistory({ downloadRequestedAt: done.download ?? clip.downloadRequestedAt, sharedAt: done.share ?? clip.sharedAt, exportedAt: clip.exportedAt }, hhmm);
  const exportedSomehow = history.length > 0;

  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => act("download")} disabled={!can.ok || busy !== null} title={can.reason}
          className={`${btn} ${waiting === "download" ? "bg-brand-yellow text-black" : "bg-[#38BDF8] text-black"}`}>
          {busy === "download" ? "◐ Preparando…" : waiting === "download" ? "Vídeo pronto — baixar" : "⬇ Baixar vídeo"}
        </button>
        {shareOk && (
          <button type="button" onClick={() => act("share")} disabled={!can.ok || busy !== null}
            className={`${btn} border ${waiting === "share" ? "border-brand-yellow text-brand-yellow" : "border-[#38BDF8]/70 text-[#38BDF8]"}`}>
            {busy === "share" ? "◐ Preparando…" : waiting === "share" ? "Vídeo pronto — compartilhar" : "Compartilhar"}
          </button>
        )}
      </div>
      {!can.ok && <span className="text-[12px] text-gray-400">{can.reason}</span>}
      {msg && <span role="status" className={`text-[12px] ${msg.tone === "ok" ? "text-green-300" : msg.tone === "warn" ? "text-amber-200" : "text-gray-300"}`}>{msg.text}{msg.tone === "ok" ? " O vídeo continua no VAR." : ""}</span>}
      {history.length > 0 && <span className="text-[12px] text-gray-400">{history.join(" · ")}</span>}
      {note && can.ok && <span className="text-[11px] text-gray-500">{note}</span>}
      {exportedSomehow && showDiscard && (
        <button type="button" onClick={discard} className={`${btn} justify-self-start border border-red-500/50 text-red-200 text-left`}>Já conferi o arquivo — descartar cópia do VAR</button>
      )}
    </div>
  );
}

/** Framing needs a new check before the next recording (device moved/rotated, other camera). */
export function FramingCheckPrompt({ reason, onCheck, onAnyway, onWithout }: { reason: string; onCheck: () => void; onAnyway: () => void; onWithout: () => void }) {
  return (
    <div role="alert" className="mb-3 rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-3 text-sm text-amber-100">
      <div className="font-bold">Confira o enquadramento antes de gravar</div>
      <div className="mt-0.5">{reason} As gravações anteriores continuam salvas.</div>
      <div className="mt-2 grid gap-2">
        <button type="button" onClick={onCheck} className="min-h-[48px] rounded-lg bg-brand-yellow text-black font-black">Conferir enquadramento</button>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onAnyway} className="min-h-[44px] rounded-lg border border-amber-400/60 font-bold">Gravar assim mesmo</button>
          <button type="button" onClick={onWithout} className="min-h-[44px] rounded-lg border border-line font-bold text-gray-200">Iniciar sem gravação</button>
        </div>
      </div>
    </div>
  );
}

/** Start of a battle when the camera failed: warn, never block the match. */
export function CameraStartPrompt({ message, onWithout, onRetry, onCancel }: { message: string; onWithout: () => void; onRetry: () => void; onCancel: () => void }) {
  return (
    <div role="alert" className="mb-3 rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-3 text-sm text-amber-100">
      <div className="font-bold">Não foi possível iniciar a gravação</div>
      <div className="mt-0.5">{message}</div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={onWithout} className="min-h-[48px] rounded-lg bg-[#22c55e] text-black font-black">Iniciar sem gravação</button>
        <button type="button" onClick={onRetry} className="min-h-[48px] rounded-lg border border-amber-400/60 font-bold">Tentar de novo</button>
      </div>
      <button type="button" onClick={onCancel} className="mt-2 w-full min-h-[40px] text-xs text-gray-300 underline">Continuar sem câmera nesta partida</button>
    </div>
  );
}

/**
 * "VAR · REPLAY". inline = in the camera-mode centre; modal = over the
 * standard scoreboard. "Tela cheia" enlarges the WHOLE player (video +
 * controls) inside the same tree — the scoreboard portal on <html> — and asks
 * the single controller for browser full screen; the <video> is never
 * remounted, so time, speed and play state are kept. The file is shown as it
 * is (object-fit: contain, black bars): no rotation is assumed.
 */
export function ReplayPlayer({ clip, r, onClose, inline = false, tournamentName = null, closeLabel = "● Voltar ao vivo", confirmDiscard = false, title }: {
  clip: ClipMeta; r: ClipOps; matchTitle?: string; onClose: () => void;
  inline?: boolean; tournamentName?: string | null;
  /** "Fechar" when reviewing a past tournament (there is no live match to go back to). */
  closeLabel?: string;
  /** Ask before discarding (history review). */
  confirmDiscard?: boolean;
  /** Extra line in the header, e.g. the players. */
  title?: string;
}) {
  const vRef = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState<number>(clip.durationMs > 0 ? clip.durationMs / 1000 : 0);
  const [speed, setSpeed] = useState<number>(1);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const weEnteredFs = useRef(false);

  // The temporary playback URL exists only while the player is open.
  const blobOf = r.blobOf;
  useEffect(() => {
    let u: string | null = null;
    let cancelled = false;
    blobOf(clip).then((b) => {
      if (cancelled) return;
      if (!b.size) { setLoadErr("Este trecho não tem vídeo gravado."); return; }
      u = URL.createObjectURL(b);
      setUrl(u);
    }).catch(() => { if (!cancelled) setLoadErr("Não foi possível abrir o vídeo deste aparelho."); });
    return () => { cancelled = true; if (u) URL.revokeObjectURL(u); };
  }, [clip, blobOf]);
  // leaving the player: give back only the full screen it took
  useEffect(() => () => { if (weEnteredFs.current) void exitFullscreen("usuario"); }, []);

  const v = () => vRef.current;
  const noteFileDims = r.noteFileDims;
  const onMeta = () => {
    const el = v();
    if (!el) return;
    setDims({ w: el.videoWidth, h: el.videoHeight });
    void noteFileDims(clip, el.videoWidth, el.videoHeight); // diagnostics: size of the SAVED file
    // Recorded WebM often has no duration in its header: find the end once, then back to 0.
    if (!Number.isFinite(el.duration) || el.duration <= 0) {
      const fix = () => { el.removeEventListener("timeupdate", fix); if (Number.isFinite(el.duration) && el.duration > 0) setDur(el.duration); el.currentTime = 0; };
      el.addEventListener("timeupdate", fix);
      el.currentTime = 1e7;
    } else setDur(el.duration);
    el.playbackRate = speed;
  };
  const ready = !!url && Number.isFinite(dur) && dur > 0;
  const seek = (to: number) => { const el = v(); if (!el || !ready) return; el.currentTime = Math.min(Math.max(0, to), dur); setT(el.currentTime); };
  const toggle = () => { const el = v(); if (!el) return; if (el.paused) void el.play().catch(() => undefined); else el.pause(); };
  const setRate = (x: number) => { setSpeed(x); const el = v(); if (el) el.playbackRate = x; }; // same file, same position
  const toggleExpand = async () => {
    if (expanded) {
      setExpanded(false);
      if (weEnteredFs.current) { weEnteredFs.current = false; await exitFullscreen("usuario"); }
      return;
    }
    setExpanded(true); // the player is enlarged even if the browser refuses full screen
    if (!isFs()) { await requestFullscreen("usuario"); weEnteredFs.current = isFs(); }
  };
  const close = () => { v()?.pause(); onClose(); };
  const discard = async () => {
    if (confirmDiscard && !window.confirm("Descartar este vídeo do VAR? Remove só o arquivo guardado neste aparelho; a partida não muda e cópias já salvas no celular não são apagadas.")) return;
    setBusy(true); v()?.pause(); try { await r.deleteMany([clip.id]); } finally { setBusy(false); onClose(); } };
  const keep = async () => { setBusy(true); try { await r.markKept(clip.id, clip.status !== "KEPT"); } finally { setBusy(false); onClose(); } };

  const shape = dims ? shapeOf(dims.w, dims.h) : "desconhecido";
  const info = `Set ${clip.setNumber} · Batalha ${clip.battle} · Tentativa ${clip.attempt ?? 1}`;

  // ── "Ampliar": Ajustar (whole frame, default) / Zoom (display only; the file
  // and the export are never changed). Pinch + drag on the picture.
  const [zoomMode, setZoomMode] = useState(false);
  const [zv, setZv] = useState({ k: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ d: number; k: number; cx: number; cy: number; x: number; y: number } | null>(null);
  const resetZoom = () => setZv({ k: 1, x: 0, y: 0 });
  const onPtrDown = (e: React.PointerEvent) => {
    if (!zoomMode || (e.target as HTMLElement).closest("button")) return; // zoom buttons keep their taps
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ps = [...pts.current.values()];
    const cx = ps.reduce((q, p) => q + p.x, 0) / ps.length, cy = ps.reduce((q, p) => q + p.y, 0) / ps.length;
    const d = ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0;
    gesture.current = { d, k: zv.k, cx, cy, x: zv.x, y: zv.y };
  };
  const onPtrMove = (e: React.PointerEvent) => {
    if (!zoomMode || !pts.current.has(e.pointerId) || !gesture.current) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current, ps = [...pts.current.values()];
    const cx = ps.reduce((q, p) => q + p.x, 0) / ps.length, cy = ps.reduce((q, p) => q + p.y, 0) / ps.length;
    const k = ps.length > 1 && g.d > 0 ? Math.min(5, Math.max(1, g.k * (Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) / g.d))) : g.k;
    setZv({ k, x: g.x + (cx - g.cx), y: g.y + (cy - g.cy) });
  };
  const onPtrUp = (e: React.PointerEvent) => { pts.current.delete(e.pointerId); gesture.current = null; if (pts.current.size) onPtrDown(e); };
  const stepZoom = (f: number) => setZv((z) => ({ ...z, k: Math.min(5, Math.max(1, z.k * f)) }));

  const [menu, setMenu] = useState(false);
  const root = expanded
    // full player (video + controls) on the whole screen, safe areas respected
    ? "fixed inset-0 z-[80] w-full h-screen h-[100dvh]"
    : inline ? "absolute inset-0 z-20" : "fixed inset-0 z-[60] h-screen h-[100dvh]";
  const sb = "min-h-[44px] min-w-[44px] px-1.5 rounded-lg border border-line text-sm font-bold text-white disabled:opacity-40 shrink-0";
  return (
    <div className={`${root} bg-black flex flex-col overflow-hidden pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]`} role="dialog" aria-modal={!inline || expanded} aria-label="VAR · Replay">
      {/* 1. compact header: one line */}
      <div className="shrink-0 h-11 flex items-center gap-1.5 px-1.5 mt-[env(safe-area-inset-top)] bg-[#151B23] border-b border-line">
        <b className="text-sm font-black tracking-wide text-[#38BDF8] whitespace-nowrap">VAR · REPLAY</b>
        <span className="min-w-0 truncate text-[12px] text-gray-300 lbl-rp-info">
          {title ? `${title} · ` : ""}{info}{shape === "vertical" ? " · vídeo vertical" : ""}
        </span>
        {zoomMode && <span className="min-w-0 truncate text-[11px] text-amber-200">zoom: parte da imagem pode ficar fora da tela</span>}
        <span className="flex-1" />
        <button type="button" onClick={toggleExpand} aria-pressed={expanded} aria-label={expanded ? "Sair da tela cheia" : "Tela cheia"} className={sb}>{expanded ? "⤡" : "⛶"}<span className="hidden sm:inline ml-1">{expanded ? "Sair" : "Tela cheia"}</span></button>
        <button type="button" onClick={close} className="shrink-0 min-h-[44px] px-2.5 rounded-lg bg-brand-yellow text-black text-sm font-black whitespace-nowrap">{closeLabel}</button>
      </div>

      {/* 2. flexible video area: all the remaining height */}
      <div className="relative flex-1 min-h-0 min-w-0 bg-black overflow-hidden touch-none"
        onPointerDown={onPtrDown} onPointerMove={onPtrMove} onPointerUp={onPtrUp} onPointerCancel={onPtrUp}>
        {loadErr ? <p className="absolute inset-0 grid place-items-center text-red-300 text-sm px-4 text-center">{loadErr}</p> : url ? (
          <video
            ref={vRef} src={url} playsInline muted preload="auto"
            className="absolute inset-0 w-full h-full object-contain"
            style={zoomMode ? { transform: `translate(${zv.x}px, ${zv.y}px) scale(${zv.k})`, transformOrigin: "center" } : undefined}
            onLoadedMetadata={onMeta} onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
            onError={() => setLoadErr(clip.status === "INTERRUPTED" ? "Este trecho foi interrompido e o vídeo ficou incompleto: este navegador não consegue reproduzi-lo." : "Este navegador não consegue reproduzir este vídeo.")}
          />
        ) : <p className="absolute inset-0 grid place-items-center text-gray-400 text-sm">Carregando vídeo…</p>}
        {menu && (
          <div role="dialog" aria-label="Opções do replay" className="absolute right-1 top-1 bottom-1 z-10 w-[min(340px,calc(100%-8px))] overflow-y-auto overscroll-contain rounded-xl border border-line bg-[#151B23] p-2 grid gap-1.5 content-start shadow-xl">
            <div className="flex gap-1.5">
              <button type="button" onClick={() => seek(t - 1)} disabled={!ready} className={`${sb} flex-1`}>−1 s</button>
              <button type="button" onClick={() => seek(t + 1)} disabled={!ready} className={`${sb} flex-1`}>+1 s</button>
            </div>
            <button type="button" onClick={keep} disabled={busy} className={`${sb} text-left px-3`}>{clip.status === "KEPT" ? "Deixar de manter" : "Manter vídeo para conferir depois"}</button>
            <SaveToPhone clip={{ ...clip, capture: { ...(clip.capture ?? { width: null, height: null, frameRate: null, zoom: null, torch: null, configId: null }), ...(dims ? { fileWidth: dims.w, fileHeight: dims.h } : {}) } }} r={r} tournamentName={tournamentName} onDiscarded={onClose} compact showDiscard={false} />
            <button type="button" onClick={discard} disabled={busy} className="min-h-[44px] px-3 rounded-lg border border-green-500/60 text-sm font-bold text-green-200 text-left">✓ Tudo certo — descartar vídeo</button>
            <details className="text-[12px] text-gray-300">
              <summary className="min-h-[44px] flex items-center cursor-pointer font-bold">Informações</summary>
              <p>{info}{clip.voided ? " · anulada (Reduel)" : ""}{clip.status === "INTERRUPTED" ? " · interrompido" : ""}</p>
              <p>Arquivo: {dims ? `${dims.w}×${dims.h} (${shapeOf(dims.w, dims.h)})` : "—"} · {clip.mimeType}</p>
            </details>
            <details className="text-[12px] text-gray-300">
              <summary className="min-h-[44px] flex items-center cursor-pointer font-bold">Ajuda</summary>
              <p>Câmera lenta repete os quadros gravados (não cria detalhes). Os passos de 0,2 s e 1 s são aproximados, não quadro a quadro. “Ampliar” só aproxima a imagem na tela: o arquivo e o vídeo salvo não mudam. O replay não altera o placar.</p>
            </details>
          </div>
        )}
        {zoomMode && (
          <div className="absolute right-1 top-1 flex gap-1">
            <button type="button" onClick={() => stepZoom(1.25)} aria-label="Aproximar" className={`${sb} bg-black/60`}>＋</button>
            <button type="button" onClick={() => stepZoom(0.8)} aria-label="Afastar" className={`${sb} bg-black/60`}>－</button>
            <button type="button" onClick={resetZoom} className={`${sb} bg-black/60 text-xs`}>Restaurar enquadramento</button>
          </div>
        )}
      </div>

      {/* 3. compact controls: two lines at most */}
      <div className="shrink-0 relative px-1.5 pt-0.5 pb-[max(0.25rem,env(safe-area-inset-bottom))] bg-[#151B23] border-t border-line">
        <div className="flex items-center gap-2 text-[12px] text-gray-200 h-8">
          <span className="tabular-nums">{formatDuration(t * 1000)}</span>
          <input type="range" min={0} max={ready ? dur : 0} step={0.01} value={ready ? Math.min(t, dur) : 0} onChange={(e) => seek(Number(e.target.value))}
            aria-label="Barra de progresso" className="flex-1 min-w-0 accent-brand-yellow h-8 touch-pan-x" disabled={!ready} />
          <span className="tabular-nums">{ready ? formatDuration(dur * 1000) : "--:--"}</span>
        </div>
        <div className="flex flex-nowrap items-center gap-1 overflow-x-auto">
          <button type="button" onClick={() => seek(t - 0.2)} disabled={!ready} aria-label="Voltar 0,2 segundo" className={sb}>−0,2s</button>
          <button type="button" onClick={toggle} disabled={!url} aria-label={playing ? "Pausar" : "Reproduzir"} className="shrink-0 min-h-[44px] min-w-[64px] rounded-lg bg-brand-yellow text-black text-lg font-black">{playing ? "❚❚" : "▶"}</button>
          <button type="button" onClick={() => seek(t + 0.2)} disabled={!ready} aria-label="Avançar 0,2 segundo" className={sb}>+0,2s</button>
          <select value={speed} onChange={(e) => setRate(Number(e.target.value))} aria-label="Velocidade de reprodução" title={speedLabelLong(speed)}
            className="shrink-0 min-h-[44px] max-w-[9.5rem] rounded-lg bg-[#1E2733] border border-brand-yellow/60 text-brand-yellow font-bold px-1.5 text-sm">
            {SPEEDS.map((x) => <option key={x} value={x}>{speedLabelLong(x)}</option>)}
          </select>
          <button type="button" onClick={() => { setZoomMode((z) => !z); resetZoom(); }} aria-pressed={zoomMode} className={sb}>{zoomMode ? "Ajustar" : "🔍 Ampliar"}</button>
          <span className="flex-1" />
          <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label="Mais opções do replay" className={`${sb} px-3`}>⋯</button>
        </div>
      </div>
    </div>
  );
}

function ClipRow({ c, r, onReview, tournamentName }: { c: ClipMeta; r: ReplayRecorder; onReview: (c: ClipMeta) => void; tournamentName: string | null }) {
  const [busy, setBusy] = useState(false);
  const recording = c.status === "RECORDING";
  return (
    <li className="rounded-lg border border-line bg-card px-3 py-2">
      <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <b className="text-white">{clipLabel(c)}</b>
        <span className={`text-xs ${c.status === "KEPT" ? "text-brand-yellow" : c.status === "INTERRUPTED" ? "text-amber-300" : recording ? "text-red-300" : "text-gray-400"}`}>{CLIP_STATUS_LABEL[c.status]}</span>
      </div>
      <div className="text-xs text-gray-400">
        {new Date(c.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} · {formatDuration(c.durationMs)} · {formatBytes(c.sizeBytes)} · {formatLabel(c.mimeType)}
      </div>
      {!recording && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => onReview(c)} className="min-h-[40px] px-3 rounded-lg bg-brand-yellow text-black text-sm font-bold">Rever</button>
          <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await r.markKept(c.id, c.status !== "KEPT"); } finally { setBusy(false); } }} className="min-h-[40px] px-3 rounded-lg border border-line text-sm text-gray-200">
            {c.status === "KEPT" ? "Deixar de manter" : "Manter para conferir depois"}
          </button>
          <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await r.deleteMany([c.id]); } finally { setBusy(false); } }} className="min-h-[44px] px-3 rounded-lg border border-red-500/40 text-sm text-red-200">Descartar</button>
          <div className="basis-full"><SaveToPhone clip={c} r={r} tournamentName={tournamentName} compact /></div>
        </div>
      )}
    </li>
  );
}

export function MatchRecordings({ r, onReview, open, onToggle, tournamentName = null }: { r: ReplayRecorder; onReview: (c: ClipMeta) => void; open: boolean; onToggle: (o: boolean) => void; tournamentName?: string | null }) {
  const [cleanup, setCleanup] = useState(false);
  const list = r.clips;
  const deleteAll = async () => {
    const kept = list.filter((c) => c.status === "KEPT").length;
    if (!window.confirm(`Apagar ${recs(list.length)} desta partida deste aparelho?${kept ? ` ${kept === 1 ? "1 está marcada" : `${kept} estão marcadas`} para revisão.` : ""} Não dá para desfazer.`)) return;
    await r.deleteMany(list.map((c) => c.id));
  };
  return (
    <section className="mt-3 rounded-xl border border-line" aria-label="Vídeos do VAR">
      <button type="button" onClick={() => onToggle(!open)} aria-expanded={open} className="w-full min-h-[48px] px-3 flex items-center gap-2 text-left">
        <span className="flex-1 text-sm font-bold text-gray-100">🎞 Vídeos do VAR ({list.length}{list.length ? ` · ${formatBytes(totalBytes(list))}` : ""})</span>
        <span aria-hidden="true" className="text-gray-400">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="px-3 pb-3">
          {list.length === 0 ? <p className="text-sm text-gray-400">Nenhum vídeo do VAR desta partida neste aparelho.</p> : (
            <ul className="grid gap-2">{list.map((c) => <ClipRow key={c.id} c={c} r={r} onReview={onReview} tournamentName={tournamentName} />)}</ul>
          )}
          <p className="mt-2 text-[11px] text-gray-500">
            {STORAGE_MSG} Uma gravação em andamento quando a página ou o navegador é fechado pode não ser recuperada.
            {r.storage?.usage != null ? ` Espaço usado por este site: ${formatBytes(r.storage.usage)}${r.storage.quota ? ` de ${formatBytes(r.storage.quota)}` : ""}.` : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {list.length > 0 && <button type="button" onClick={deleteAll} className="min-h-[44px] px-3 rounded-lg border border-red-500/40 text-sm text-red-200">Apagar vídeos desta partida</button>}
            <button type="button" onClick={() => setCleanup(true)} className="min-h-[44px] px-3 rounded-lg border border-line text-sm text-gray-200">Limpar vídeos antigos</button>
          </div>
        </div>
      )}
      {cleanup && <CleanupDialog r={r} onClose={() => setCleanup(false)} />}
    </section>
  );
}

function CleanupDialog({ r, onClose }: { r: ReplayRecorder; onClose: () => void }) {
  const [all, setAll] = useState<ClipMeta[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const listAllOwn = r.listAllOwn;
  useEffect(() => {
    let off = false;
    listAllOwn().then((l) => { if (off) return; setAll(l); setSel(new Set(cleanupPreselect(l, Date.now()))); }).catch(() => setAll([]));
    return () => { off = true; };
  }, [listAllOwn]);
  const chosen = (all ?? []).filter((c) => sel.has(c.id));
  const apply = async () => {
    const kept = chosen.filter((c) => c.status === "KEPT").length;
    if (!window.confirm(`Apagar ${chosen.length === 1 ? "1 gravação" : `${chosen.length} gravações`} (${formatBytes(totalBytes(chosen))}) deste aparelho?${kept ? ` Inclui ${kept} ${kept === 1 ? "marcada" : "marcadas"} para revisão.` : ""}`)) return;
    setBusy(true);
    try { await r.deleteMany(chosen.map((c) => c.id)); onClose(); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[60] bg-black/80 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label="Limpar vídeos antigos">
      <div className="w-full max-w-lg max-h-[85vh] flex flex-col bg-app border border-line rounded-t-2xl sm:rounded-2xl">
        <div className="px-4 py-3 border-b border-line">
          <div className="font-bold text-white">Limpar vídeos antigos</div>
          <p className="text-xs text-gray-400">Todas as gravações da sua conta neste aparelho. As de mais de 1 dia já vêm marcadas; as mantidas para revisão nunca vêm marcadas.</p>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2">
          {all === null ? <p className="text-sm text-gray-400">Carregando…</p> : all.length === 0 ? <p className="text-sm text-gray-400">Nenhuma gravação.</p> : (
            <ul className="grid gap-1.5">
              {all.map((c) => (
                <li key={c.id}>
                  <label className="flex items-center gap-2 min-h-[44px] text-sm">
                    <input type="checkbox" checked={sel.has(c.id)} disabled={c.status === "RECORDING"} onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n; })} className="w-5 h-5" />
                    <span className="flex-1 min-w-0">
                      <span className="text-white">{clipLabel(c)}</span>{" "}
                      <span className="text-xs text-gray-400">{new Date(c.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · {formatBytes(c.sizeBytes)}</span>
                      {c.status === "KEPT" && <span className="ml-1 text-xs text-brand-yellow">mantido para revisão</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="px-4 py-3 border-t border-line flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 min-h-[48px] rounded-lg border border-line font-bold text-gray-200">Cancelar</button>
          <button type="button" onClick={apply} disabled={busy || chosen.length === 0} className="flex-[2] min-h-[48px] rounded-lg bg-red-600 text-white font-bold disabled:opacity-40">Apagar selecionadas ({chosen.length})</button>
        </div>
      </div>
    </div>
  );
}

/** Match over: what stays on the device, and what to do with it. Nothing is deleted automatically. */
export function MatchEndRecordings({ r, onReviewAll }: { r: ReplayRecorder; onReviewAll: () => void }) {
  const [dismissed, setDismissed] = useState(false);
  const list = r.clips.filter((c) => c.status !== "RECORDING");
  if (!list.length || dismissed) return null;
  const deleteAll = async () => {
    if (!window.confirm(`Apagar ${recs(list.length)} desta partida deste aparelho? Não dá para desfazer.`)) return;
    await r.deleteMany(list.map((c) => c.id));
  };
  return (
    <div className="mt-4 rounded-xl border border-line bg-card px-3 py-3 text-left">
      <div className="text-sm font-bold text-white">🎞 {list.length} {list.length === 1 ? "vídeo local" : "vídeos locais"} desta partida · {formatBytes(totalBytes(list))}</div>
      <p className="text-xs text-gray-400 mt-0.5">{STORAGE_MSG}</p>
      <div className="mt-2 grid gap-2">
        <button type="button" onClick={onReviewAll} className="min-h-[44px] rounded-lg bg-brand-yellow text-black font-bold">Revisar gravações</button>
        <button type="button" onClick={deleteAll} className="min-h-[44px] rounded-lg border border-red-500/40 text-red-200 font-bold">Apagar vídeos desta partida</button>
        <button type="button" onClick={() => setDismissed(true)} className="min-h-[44px] rounded-lg border border-line text-gray-200 font-bold">Manter neste aparelho</button>
      </div>
    </div>
  );
}
