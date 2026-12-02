"use client";

// "Modo câmera" do placar (docs/MODO-CAMERA.md): building blocks of the
// landscape layout — player columns on the sides, live camera / replay in the
// middle, a compact menu. They only DISPLAY state and call back: scoring,
// sides, recording, Reduel and permissions stay in ScoreModal and its hooks
// (the recorder lives above this layout, so switching layout never recreates
// it or the MediaStream).

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FINISH_TYPE_POINTS } from "@/lib/scoring";
import { FINISH_GUIDE, finishAria, misslaunchHint } from "@/lib/finishGuide";
import { DENSITY_STEPS, densityFor, textScale } from "@/lib/camDensity";
import { VAR_ORIENT_LABEL, canChangeOrientation, type VarOrient } from "@/lib/varOrientation";
import { QUALITY, formatBytes, formatDuration, type QualityKey } from "@/lib/replayCore";
import { LIGHT_MESSAGE, containRect, toElement } from "@/lib/cameraFraming";
import type { ReplayRecorder } from "@/lib/client/useReplayRecorder";
import type { CameraControls } from "@/lib/client/useCameraControls";
import type { FinishType } from "@prisma/client";
import { diagnosticsText, type LayoutPref } from "@/lib/screenLayout";
import type { ScreenState } from "@/lib/client/useScreen";
import { diagEntries, diagText, subscribeDiag } from "@/lib/client/diagLog";
import { useSyncExternalStore } from "react";

export const FINISHES: { type: FinishType; label: string }[] = [
  { type: "SPIN_FINISH", label: "Spin" },
  { type: "OVER_FINISH", label: "Over" },
  { type: "BURST_FINISH", label: "Burst" },
  { type: "EXTREME_FINISH", label: "Xtreme" },
];

export function PlayerColumn({
  playerId, name, color, side, sideLabel, points, setsWon, setsToWin, goal, onScore, disabled, blockedNote, flash, align, opponentName, confirmedText = null,
}: {
  /** For the Misslaunch explanation (who erred, who receives the point). */
  opponentName: string;
  /** "✓ +2 Over" for a moment after the server confirmed a point for THIS player. */
  confirmedText?: string | null;
  playerId: string;
  name: string;
  color: string;
  side: "B" | "X" | null;
  sideLabel: string;
  points: number;
  setsWon: number;
  setsToWin: number;
  goal: string;
  onScore: (playerId: string, type: FinishType) => void;
  disabled: boolean;
  blockedNote?: string | null;
  flash: boolean;
  align: "left" | "right";
}) {
  // VAR paisagem (docs/VAR-PAISAGEM.md): ONE column of finishes, never a 2×2
  // grid. The column compacts itself by ITS OWN height (CSS container queries,
  // lib/camDensity); the buttons area scrolls only as a last resort, with a
  // "mais" hint, while name, points and sets stay visible.
  const [full, setFull] = useState(false);
  const btnsRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = btnsRef.current;
    if (!el) return;
    // only when a meaningful part is hidden (a few px of a visible button is not "more")
    const check = () => setMore(el.scrollHeight - el.clientHeight - el.scrollTop > 12);
    check();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    ro?.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    return () => { ro?.disconnect(); el.removeEventListener("scroll", check); };
  }, []);
  const right = align === "right";
  const sets = Array.from({ length: setsToWin }).map((_, i) => (i < setsWon ? "●" : "○")).join("");
  const goalNum = goal.match(/\d+/)?.[0];
  return (
    <section
      aria-label={`${name}, ${sideLabel}`}
      className={`lbl-cam-col relative min-h-0 min-w-0 flex flex-col rounded-xl border bg-card overflow-hidden transition-shadow ${flash || confirmedText ? "shadow-[0_0_0_3px_var(--pc)]" : ""}`}
      style={{ borderColor: color, ["--pc" as string]: color }}
    >
      {/* identification: fixed height (2-line name reserved on both sides) so buttons line up */}
      <div className={`lbl-cam-id relative shrink-0 border-t-4 ${right ? "lbl-cam-id--r text-right" : ""}`} style={{ borderTopColor: color }}>
        <button type="button" onClick={() => setFull(true)} title={name} aria-expanded={full} aria-label={`${name} — mostrar nome completo`}
          className={`lbl-cam-name w-full min-w-0 text-white flex items-center ${right ? "justify-end text-right" : "text-left"}`}>
          {/* the button keeps the 44 px target; the inner text does the 2-line cut */}
          <span className="lbl-cam-nametext min-w-0"><span aria-hidden="true" className="inline-block w-2.5 h-2.5 rounded-full align-middle mx-1" style={{ background: color }} />{name}</span>
        </button>
        <span className="lbl-cam-pts font-black tabular-nums text-white" aria-label={`${points} pontos no set`}>{points}</span>
        <span className="lbl-cam-meta min-w-0 leading-tight">
          <span className={`lbl-cam-side ${side === "B" ? "text-[#38BDF8]" : side === "X" ? "text-brand-yellow" : "text-gray-400"}`}>{sideLabel}</span>
          <span className="lbl-cam-sets text-gray-300"><span className="lbl-cam-setsword">Sets </span><b className="tabular-nums text-white">{setsWon}</b> <span aria-hidden="true">{sets}</span>{goalNum && <span className="lbl-cam-goalshort text-gray-400"> · meta {goalNum}</span>}</span>
        </span>
        <div className="lbl-cam-goal text-gray-400">{goal}</div>
        {/* confirmation overlays the identification: nothing below moves */}
        {confirmedText && <div role="status" className={`absolute bottom-1 ${right ? "left-1" : "right-1"} rounded-md px-2 py-0.5 text-sm font-black text-black shadow`} style={{ background: color }}>✓ {confirmedText}</div>}
      </div>
      {full && (
        <div role="dialog" aria-label="Nome completo" className="absolute inset-x-1 top-1 z-20 rounded-lg border border-line bg-[#0B0F14]/95 p-2 shadow-xl">
          <p className="text-base font-extrabold text-white break-words">{name}</p>
          <p className="text-xs text-gray-300">{sideLabel} · {points} pontos no set · Sets {setsWon}</p>
          <button type="button" onClick={() => setFull(false)} className="mt-1 min-h-[44px] w-full rounded-lg border border-line text-sm font-bold text-gray-100">Fechar</button>
        </div>
      )}
      <div ref={btnsRef} className="lbl-cam-btns flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col">
        {FINISHES.map(({ type }) => {
          const g = FINISH_GUIDE[type as keyof typeof FINISH_GUIDE];
          return (
            <button
              key={type} type="button" disabled={disabled} onClick={() => onScore(playerId, type)}
              aria-label={finishAria(type, FINISH_TYPE_POINTS[type], name)}
              className={`lbl-cam-fin w-full rounded-lg border-2 bg-[#0B0F14] px-2 flex flex-col justify-center active:brightness-150 disabled:opacity-40 ${right ? "items-end text-right" : "items-start text-left"}`}
              style={{ borderColor: color }}
            >
              <span className="lbl-cam-label font-black text-white leading-tight whitespace-nowrap">{g.label} <span style={{ color }}>· +{FINISH_TYPE_POINTS[type]}</span></span>
              <span className="lbl-cam-hint text-gray-400 leading-tight max-w-full truncate">{g.hint}</span>
            </button>
          );
        })}
        <div className="lbl-cam-miss">
          <button
            type="button" disabled={disabled} onClick={() => onScore(playerId, "MISSLAUNCH")}
            aria-label={finishAria("MISSLAUNCH", FINISH_TYPE_POINTS.MISSLAUNCH, name, opponentName)}
            title={misslaunchHint(name, opponentName, FINISH_TYPE_POINTS.MISSLAUNCH)}
            className={`lbl-cam-fin w-full rounded-lg border bg-card px-2 flex flex-col justify-center disabled:opacity-40 ${right ? "items-end text-right" : "items-start text-left"}`}
            style={{ borderColor: `${color}66` }}
          >
            <span className="lbl-cam-label font-bold text-gray-200 leading-tight whitespace-nowrap">Misslaunch <span style={{ color }}>· +{FINISH_TYPE_POINTS.MISSLAUNCH}</span></span>
            <span className="lbl-miss-full text-gray-400 leading-tight">{misslaunchHint(name, opponentName, FINISH_TYPE_POINTS.MISSLAUNCH)}</span>
            <span className="lbl-miss-short text-gray-400 leading-tight max-w-full truncate">erro do adversário → +{FINISH_TYPE_POINTS.MISSLAUNCH} para {name.split(/\s+/)[0]}</span>
          </button>
        </div>
        {/* redundant with the bar's "Iniciar batalha": hidden when the column is compact */}
        {blockedNote && <p className="lbl-cam-blocked text-[12px] text-gray-400" role="status">{blockedNote}</p>}
      </div>
      {/* small tag in the corner opposite to the button texts, never over them */}
      {more && <div aria-hidden="true" className={`lbl-cam-more pointer-events-none absolute bottom-1 ${right ? "left-1" : "right-1"} rounded-full border border-line bg-black/85 px-1.5 text-[11px] leading-5 text-gray-200`}>▾ mais</div>}
    </section>
  );
}

/** Live LOCAL image of the camera (same stream as the recorder, never restarted). */
export function CameraLive({ r, cam, guides, hidden, onEnable, children }: {
  r: ReplayRecorder; cam: CameraControls; guides: boolean; hidden?: boolean; onEnable: () => void; children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const [rect, setRect] = useState({ x: 0, y: 0, w: 0, h: 0 });
  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    v.srcObject = r.stream;
    if (r.stream) void v.play().catch(() => undefined);
    const measure = () => { if (box.current) setRect(containRect(v.videoWidth, v.videoHeight, box.current.clientWidth, box.current.clientHeight)); };
    v.onloadedmetadata = measure; v.onresize = measure;
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => { ro.disconnect(); v.onloadedmetadata = null; v.onresize = null; };
  }, [r.stream]);

  const rec = r.status === "recording", paused = r.status === "paused";
  const f = cam.framing;
  const guideBox = guides && f && rect.w > 0 ? toElement(f.box, rect) : null;
  const guideOk = cam.status === "confirmed";
  return (
    <div ref={box} className="relative w-full h-full min-h-0 bg-black rounded-xl overflow-hidden">
      <video ref={vid} muted playsInline autoPlay aria-label="Imagem ao vivo da câmera (local)" className={`absolute inset-0 w-full h-full object-contain ${hidden || !r.stream ? "invisible" : ""}`} />
      {!r.stream && !hidden && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
          <span aria-hidden="true" className="text-4xl">📷</span>
          {r.status === "starting" ? <p className="text-sm text-amber-200" role="status">Abrindo câmera… (o navegador pode pedir permissão)</p> : (
            <>
              <p className="text-base font-bold text-white">VAR desligado</p>
              {r.status === "error" && r.message && <p role="alert" className="text-xs text-red-200 max-w-sm">{r.message}</p>}
              <p className="text-xs text-gray-300 max-w-sm">Opcional · vídeos só neste aparelho.</p>
              <button type="button" onClick={onEnable} className="min-h-[44px] px-4 rounded-lg bg-brand-yellow text-black font-black">Ativar VAR</button>
            </>
          )}
        </div>
      )}
      {r.stream && !hidden && (
        <>
          {/* overlays on the screen only — never in the saved video */}
          <span className="absolute top-2 left-2 rounded-md bg-black/60 px-2 py-0.5 text-[12px] font-bold text-white" title="Imagem local da câmera — não é transmissão">● AO VIVO <span className="sr-only">(imagem local, não é transmissão)</span></span>
          {rec && <span role="status" className="absolute top-2 right-2 rounded-md bg-[#EF4444] px-2 py-0.5 text-[12px] font-black text-white tabular-nums">● REC {formatDuration(r.elapsed)}</span>}
          {paused && <span role="status" className="absolute top-2 right-2 rounded-md bg-[#F59E0B] px-2 py-0.5 text-[12px] font-black text-black">❚❚ GRAVAÇÃO PAUSADA</span>}
          {(cam.settings?.height ?? 0) > (cam.settings?.width ?? 0) && <span role="status" className="absolute bottom-2 left-2 rounded-md bg-black/70 px-2 py-0.5 text-[12px] font-bold text-amber-200">⚠ Câmera na vertical: deite o celular</span>}
          {guideBox && (
            <div aria-hidden="true" className="absolute border-2 pointer-events-none" style={{ ...guideBox, borderColor: guideOk ? "#22C55E" : "#F59E0B", borderStyle: guideOk ? "solid" : "dashed" }}>
              <span className="absolute -top-5 left-0 text-[11px] font-bold px-1 rounded" style={{ background: guideOk ? "#22C55E" : "#F59E0B", color: "#000" }}>{guideOk ? "Enquadramento confirmado" : "Confira o enquadramento"}</span>
            </div>
          )}
        </>
      )}
      {children}
    </div>
  );
}

/**
 * VAR "Ajustes" — everything technical, out of the main screen: camera,
 * quality, framing (assisted arena identification, zoom, focus), automatic
 * torch, preview/guide, layout, full screen, storage and diagnostics.
 * Rendered inside the scoreboard portal (inside the full-screen tree).
 */
export function VarSettings({ r, cam, onClose, onSetup, onDiagnostics, onVideos, pref, onPref, fullscreen, guides, onGuides, preview, onPreview, onPanel, onRestoreView, onResetLayout, extra, orient, onOrient, onDisableVar }: {
  /** VAR orientation chosen by the operator (lib/varOrientation): changes only between recordings. */
  orient?: VarOrient | null; onOrient?: (o: VarOrient) => void;
  /** Turning the camera off here also turns the VAR off for this match (standard scoreboard). */
  onDisableVar?: () => void;
  r: ReplayRecorder; cam: CameraControls; onClose: () => void; onSetup: () => void; onDiagnostics: () => void; onVideos: () => void;
  pref: LayoutPref; onPref: (p: LayoutPref) => void; fullscreen: { on: boolean; toggle: () => void };
  guides?: boolean; onGuides?: (v: boolean) => void; preview?: boolean; onPreview?: (v: boolean) => void; onPanel?: () => void;
  onRestoreView?: () => void; onResetLayout?: () => void; extra?: ReactNode;
}) {
  const busy = r.status === "recording" || r.status === "paused" || r.status === "finalizing";
  const row = "min-h-[44px] rounded-lg border border-line text-left px-3 text-sm text-gray-100 disabled:opacity-40";
  return (
    <div role="dialog" aria-label="Ajustes do VAR" className="fixed right-2 top-2 bottom-2 z-[70] w-[min(360px,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-xl border border-line bg-[#151B23] p-3 grid gap-2 content-start text-sm shadow-xl">
      <div className="flex items-center justify-between"><b className="text-white">⚙ Ajustes do VAR</b><button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] text-gray-300" aria-label="Fechar ajustes">✕</button></div>
      {busy && <p className="text-xs text-amber-200">Durante a batalha a câmera não muda (o site não mexe em zoom, enquadramento nem qualidade).</p>}

      <b className="text-xs text-gray-400 mt-1">Câmera</b>
      {!r.stream ? (
        <button type="button" onClick={() => { void r.enableCamera(); onClose(); }} disabled={r.status === "starting"} className={row}>📷 Ativar VAR (sem modo câmera)</button>
      ) : (
        <>
          {r.devices.length > 1 && (
            <label className="grid gap-1 text-xs text-gray-300">Câmera
              <select value={r.deviceId} disabled={busy} onChange={(e) => r.selectDevice(e.target.value)} className="min-h-[44px] rounded-lg bg-field border border-line px-2 text-sm">{r.devices.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select>
            </label>
          )}
          <label className="grid gap-1 text-xs text-gray-300">Qualidade
            <select value={r.quality} disabled={busy} onChange={(e) => r.setQuality(e.target.value as QualityKey)} className="min-h-[44px] rounded-lg bg-field border border-line px-2 text-sm">{(Object.keys(QUALITY) as QualityKey[]).map((k) => <option key={k} value={k}>{QUALITY[k].label}</option>)}</select>
          </label>
          <button type="button" disabled={busy} onClick={() => { onSetup(); onClose(); }} className={row}>🎯 Enquadramento, identificação da arena, zoom e foco</button>
          {onPreview && <label className="min-h-[44px] flex items-center gap-2 px-1"><input type="checkbox" checked={!!preview} onChange={(e) => onPreview(e.target.checked)} className="w-5 h-5" /> Mostrar prévia da câmera</label>}
          {onGuides && <label className="min-h-[44px] flex items-center gap-2 px-1"><input type="checkbox" checked={!!guides} onChange={(e) => onGuides(e.target.checked)} className="w-5 h-5" /> Mostrar guia de enquadramento</label>}
          <div className="text-xs text-gray-300">
            Iluminação: {cam.light.mean == null ? "medida em “Enquadramento”" : LIGHT_MESSAGE[cam.light.verdict]}
            {cam.caps?.torch && (
              <div className="mt-1 grid grid-cols-3 gap-1" role="radiogroup" aria-label="Lanterna">
                {(["off", "on", "auto"] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={cam.torchMode === m} onClick={() => cam.setTorchMode(m)} className={`min-h-[44px] rounded-lg border font-bold ${cam.torchMode === m ? "border-brand-yellow text-brand-yellow" : "border-line text-gray-200"}`}>{m === "off" ? "Desligada" : m === "on" ? "Ligada" : "Automática"}</button>
                ))}
              </div>
            )}
          </div>
          <button type="button" disabled={busy} onClick={() => { if (onDisableVar) onDisableVar(); else void r.disableCamera(); onClose(); }} className={row}>Desativar VAR (desligar câmera)</button>
        </>
      )}

      {onOrient && (
        <>
          <b className="text-xs text-gray-400 mt-1">Orientação do VAR</b>
          <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Orientação do VAR">
            {(["retrato", "paisagem"] as const).map((o) => (
              <button key={o} type="button" role="radio" aria-checked={orient === o} disabled={!canChangeOrientation(busy).ok} onClick={() => { onOrient(o); onClose(); }}
                className={`min-h-[44px] rounded-lg border font-bold disabled:opacity-40 ${orient === o ? "border-brand-yellow text-brand-yellow" : "border-line text-gray-200"}`}>{o === "retrato" ? "▯ " : "▭ "}{VAR_ORIENT_LABEL[o].title}</button>
            ))}
          </div>
          <p className="text-[11px] text-gray-400">{busy ? canChangeOrientation(true).reason : "Câmera, vídeos e pontos são mantidos. O vídeo gravado não é girado nem recortado."}</p>
        </>
      )}

      <details className="rounded-lg border border-line px-2">
        <summary className="min-h-[44px] flex items-center cursor-pointer text-sm text-gray-100">❔ Ajuda da pontuação</summary>
        <ul className="pb-2 text-xs text-gray-300 grid gap-1">
          {(["SPIN_FINISH", "OVER_FINISH", "BURST_FINISH", "EXTREME_FINISH"] as const).map((t) => (
            <li key={t}><b className="text-white">{FINISH_GUIDE[t].label} · +{FINISH_TYPE_POINTS[t]}</b> — {FINISH_GUIDE[t].hint}</li>
          ))}
          <li><b className="text-white">Misslaunch · +{FINISH_TYPE_POINTS.MISSLAUNCH}</b> — o adversário errou o lançamento: o ponto vai para o jogador da coluna em que o botão foi tocado.</li>
        </ul>
      </details>

      <b className="text-xs text-gray-400 mt-1">Tela</b>
      <button type="button" onClick={() => { fullscreen.toggle(); onClose(); }} className={row}>{fullscreen.on ? "⤡ Sair da tela cheia" : "⛶ Tela cheia"}</button>
      {onPanel && <button type="button" onClick={() => { onPanel(); onClose(); }} className={row}>Painel da partida (lados, ordem, Beyblades)</button>}
      <LayoutChoice pref={pref} onPref={(p) => { onPref(p); onClose(); }} />
      {onResetLayout && <button type="button" onClick={() => { onResetLayout(); onClose(); }} className={row}>↺ Restaurar preferência de layout (automático)</button>}
      {onRestoreView && <button type="button" onClick={() => { onRestoreView(); onClose(); }} className={row}>🧯 Restaurar visualização (fecha camadas, sai da tela cheia, mantém a partida)</button>}

      <b className="text-xs text-gray-400 mt-1">Vídeos e armazenamento</b>
      <button type="button" onClick={() => { onVideos(); onClose(); }} className={row}>🎞 Vídeos do VAR (rever, manter, descartar, limpar antigos)</button>
      <p className="text-xs text-gray-400">{r.storage?.usage != null ? `${formatBytes(r.storage.usage)} usados${r.storage.quota ? ` de ${formatBytes(r.storage.quota)}` : ""}` : "Espaço: estimativa indisponível"} · vídeos só neste aparelho.</p>
      <button type="button" onClick={() => { onDiagnostics(); onClose(); }} className={row}>🛈 Diagnóstico (tela e vídeo)</button>
      {extra}
    </div>
  );
}

/** Layout preference: automatic (lying down = camera mode), always camera, always standard. */
export function LayoutChoice({ pref, onPref }: { pref: LayoutPref; onPref: (p: LayoutPref) => void }) {
  const opts: [LayoutPref, string][] = [["auto", "Automático (deitado = modo câmera)"], ["camera", "Sempre modo câmera"], ["padrao", "Sempre layout padrão"]];
  return (
    <div role="radiogroup" aria-label="Layout do placar" className="grid gap-1">
      <span className="text-xs text-gray-400">Layout do placar</span>
      {opts.map(([k, label]) => (
        <button key={k} type="button" role="radio" aria-checked={pref === k} onClick={() => onPref(k)}
          className={`min-h-[44px] rounded-lg border text-left px-3 text-sm ${pref === k ? "border-brand-yellow text-brand-yellow" : "border-line text-gray-200"}`}>
          {pref === k ? "● " : "○ "}{label}
        </button>
      ))}
    </div>
  );
}

/** "Diagnóstico de tela": technical facts to find which step failed; copyable, no personal data. */
/**
 * VAR layout measured in CSS pixels (never the physical resolution): window,
 * visual viewport, text size, header/bar heights and, per player column, the
 * height available, the compaction level and whether the buttons scroll.
 */
export function camLayoutText(): string {
  if (typeof document === "undefined") return "";
  const q = (sel: string) => document.querySelector<HTMLElement>(sel);
  const h = (el: HTMLElement | null) => (el ? Math.round(el.getBoundingClientRect().height) : null);
  const w = (el: HTMLElement | null) => (el ? Math.round(el.getBoundingClientRect().width) : null);
  const root = document.documentElement;
  const rootPx = parseFloat(getComputedStyle(root).fontSize) || 16;
  const vv = window.visualViewport;
  const cam = q(".lbl-cam");
  const lines = [
    "Layout do VAR (pixels CSS — não usa a resolução física):",
    `Janela: ${innerWidth} × ${innerHeight} · visualViewport: ${vv ? `${Math.round(vv.width)} × ${Math.round(vv.height)} (escala ${Math.round(vv.scale * 100) / 100})` : "indisponível"} · tela cheia: ${document.fullscreenElement ? "sim" : "não"}`,
    `Texto: fonte base ${rootPx}px (padrão 16px → ${textScale(rootPx, 16)}×) · devicePixelRatio ${window.devicePixelRatio} (informativo)`,
    `Arranjo: ${cam ? (cam.className.match(/lbl-cam--\w+/)?.[0]?.replace("lbl-cam--", "") ?? "automático") : "placar sem câmera"} · cabeçalho ${h(q(".lbl-cam-head")) ?? "—"}px · câmera ${w(q(".lbl-cam-center")) ?? "—"}×${h(q(".lbl-cam-center")) ?? "—"}px · barra inferior ${h(q(".lbl-cam-actions")) ?? "—"}px`,
  ];
  for (const [label, sel] of [["Jogador esquerdo", ".lbl-cam-left"], ["Jogador direito", ".lbl-cam-right"]] as const) {
    const col = q(`${sel} .lbl-cam-col`);
    if (!col) continue;
    const btns = col.querySelector<HTMLElement>(".lbl-cam-btns");
    const name = col.querySelector<HTMLElement>(".lbl-cam-name");
    const colH = h(col) ?? 0;
    const lvl = densityFor(colH);
    const nameScale = name ? textScale(parseFloat(getComputedStyle(name).fontSize), rootPx) : 1;
    lines.push(`${label}: coluna ${w(col)}×${colH}px · identificação ${h(col.querySelector(".lbl-cam-id"))}px · botões ${btns?.clientHeight ?? "—"}px de ${btns?.scrollHeight ?? "—"}px${btns && btns.scrollHeight > btns.clientHeight + 1 ? " (rolagem interna)" : ""} · compactação nível ${lvl}${lvl ? ` (${DENSITY_STEPS[lvl - 1].does})` : ""}${nameScale !== 1 ? ` · nome ampliado pelo navegador ${nameScale}×` : ""}`);
  }
  return lines.join("\n");
}

export function ScreenDiagnostics({ screen: sc, layout, pref, onClose, onRestore, varText, forced, physical }: { screen: ScreenState; layout: string; pref: LayoutPref; onClose: () => void; onRestore?: () => void; varText?: string; forced?: boolean; physical?: string | null }) {
  const [copied, setCopied] = useState<string | null>(null);
  const entries = useSyncExternalStore(subscribeDiag, diagEntries, diagEntries);
  const summary = sc.info ? diagnosticsText(sc.info, { layout, pref, version: process.env.NEXT_PUBLIC_APP_VERSION ?? "local", lastError: sc.lastError, userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "", forced, physical }) : "Lendo…";
  const [layoutText] = useState(() => camLayoutText()); // measured when the panel opens
  const text = `${summary}${layoutText ? `\n\n${layoutText}` : ""}${varText ? `\n\n${varText}` : ""}\n\nHistórico (${entries.length} eventos):\n${diagText()}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied("Copiado."); }
    catch { setCopied("Não foi possível copiar automaticamente: selecione o texto e copie."); }
  };
  return (
    <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-2" role="dialog" aria-modal="true" aria-label="Diagnóstico de tela">
      <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-xl border border-line bg-[#151B23] p-3 grid gap-2">
        <div className="flex items-center gap-2"><b className="flex-1 text-white">Diagnóstico de tela</b><button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] text-gray-300" aria-label="Fechar diagnóstico">✕</button></div>
        <p className="text-xs text-gray-400">Atualiza ao girar, redimensionar, entrar/sair da tela cheia e voltar ao app. Não inclui senhas, tokens nem dados pessoais.</p>
        <pre className="whitespace-pre-wrap break-words text-[12px] text-gray-100 bg-black/40 rounded-lg p-2 select-text max-h-[45dvh] overflow-y-auto">{text}</pre>
        <button type="button" onClick={copy} className="min-h-[44px] rounded-lg bg-brand-yellow text-black font-bold">Copiar diagnóstico</button>
        {onRestore && (
          <button type="button" onClick={onRestore} className="min-h-[44px] rounded-lg border border-line text-gray-100 font-bold">
            Restaurar visualização padrão
          </button>
        )}
        {onRestore && <p className="text-[11px] text-gray-400">Volta ao placar padrão nesta sessão, fecha menus/camadas, sai da tela cheia e mantém a partida aberta (nada é recarregado nem apagado).</p>}
        {copied && <p role="status" className="text-xs text-gray-300">{copied}</p>}
      </div>
    </div>
  );
}
