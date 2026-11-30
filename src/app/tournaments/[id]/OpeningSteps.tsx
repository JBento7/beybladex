"use client";

// Scoreboard opening (docs/ABERTURA-PLACAR.md): "1 de 2 · VAR" then
// "2 de 2 · Lados dos jogadores". Shown over the scoreboard until both are
// answered; nothing here starts a battle, a recording or an Arena command.
// The camera is turned on only by "Sim, ativar VAR" / "Continuar com VAR".

import { useEffect, useRef } from "react";
import { stepLabel, type VarStep } from "@/lib/openingSteps";
import { VAR_ORIENT_LABEL, type VarOrient } from "@/lib/varOrientation";

type P = { id: string; name: string; bladerName?: string | null };
export type VarPhase = "ask" | "orient" | "preparing" | "ready" | "error";

export default function OpeningSteps(props: {
  step: "var" | "sides";
  total: number;
  varKind: Exclude<VarStep, null>;
  varPhase: VarPhase;
  cameraMessage: string | null;
  stream: MediaStream | null;
  onYes: () => void;
  /** Retrato or paisagem (both are full VAR); the last choice on this device is marked. */
  onOrient: (o: VarOrient) => void;
  savedOrient: VarOrient | null;
  onNo: () => void;
  onRetry: () => void;
  onFraming: () => void;
  onVarDone: () => void;
  player1: P; player2: P;
  pick: string | null; onPick: (id: string) => void;
  busy: boolean; error: string | null; blocked: boolean;
  onSave: () => void; onBack: (() => void) | null;
  judgeOnly: boolean; maxSets: number;
}) {
  const { step, total } = props;
  const btn = "w-full min-h-[56px] rounded-xl text-lg font-black px-4";
  return (
    <div className="fixed inset-0 z-[58] bg-app/95 backdrop-blur-sm overflow-y-auto overscroll-contain flex" role="dialog" aria-modal="true" aria-labelledby="abertura-titulo">
      <div className="m-auto w-full max-w-md [@media(max-height:500px)]:max-w-2xl px-4 py-5 [@media(max-height:500px)]:py-2 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-xs font-black tracking-wide text-brand-yellow">{stepLabel(step, total)}</span>
          {total > 1 && (
            <span className="flex gap-1" aria-hidden="true">
              <span className="w-6 h-1.5 rounded-full bg-brand-yellow" />
              <span className={`w-6 h-1.5 rounded-full ${step === "sides" ? "bg-brand-yellow" : "bg-line"}`} />
            </span>
          )}
        </div>
        {step === "var" ? <VarStepView {...props} btn={btn} /> : <SidesStepView {...props} btn={btn} />}
        <p className="mt-4 text-[12px] text-gray-400 text-center">Responder não inicia a batalha nem a gravação.</p>
      </div>
    </div>
  );
}

function VarStepView({ varKind, varPhase, cameraMessage, stream, onYes, onNo, onRetry, onFraming, onVarDone, onOrient, savedOrient, btn }: Parameters<typeof OpeningSteps>[0] & { btn: string }) {
  if (varPhase === "orient") {
    return (
      <section>
        <h2 id="abertura-titulo" className="text-2xl [@media(max-height:500px)]:text-xl font-black text-white">Como você vai segurar o aparelho?</h2>
        <p className="mt-1 text-sm text-gray-300">As duas opções gravam e mostram o replay completo. A tela não troca sozinha se o aparelho girar.</p>
        <div className="mt-4 grid grid-cols-2 gap-3" role="group" aria-label="Orientação do VAR">
          {(["retrato", "paisagem"] as const).map((o) => (
            <button key={o} type="button" onClick={() => onOrient(o)}
              className={`min-h-[44px] rounded-xl border-2 p-3 text-left ${savedOrient === o ? "border-brand-yellow bg-brand-yellow/10" : "border-line bg-field"}`}>
              <OrientSketch o={o} />
              <span className="mt-2 block text-lg font-black text-white">{VAR_ORIENT_LABEL[o].title}</span>
              <span className="block text-[12px] text-gray-300 leading-tight">{VAR_ORIENT_LABEL[o].desc}</span>
              {savedOrient === o && <span className="mt-1 block text-[11px] font-bold text-brand-yellow">Usada da última vez</span>}
            </button>
          ))}
        </div>
        <button type="button" onClick={onNo} className="mt-3 w-full min-h-[44px] rounded-xl border border-line text-gray-200 font-bold">Não, continuar sem VAR</button>
      </section>
    );
  }
  return (
    <section>
      <h2 id="abertura-titulo" className="text-2xl [@media(max-height:500px)]:text-xl font-black text-white">
        {varKind === "resume" ? "Esta partida estava com o VAR ligado." : "Deseja usar o VAR nesta partida?"}
      </h2>
      <p className="mt-1 text-sm text-gray-300">
        {varKind === "resume"
          ? "Por segurança, a câmera só volta a ligar quando você tocar."
          : "O VAR grava cada batalha neste aparelho para rever o lance. Vale com ou sem telão."}
      </p>
      {varPhase === "ask" && (
        <div className="mt-5 grid gap-3">
          <button type="button" onClick={onYes} className={`${btn} bg-brand-yellow text-black`}>{varKind === "resume" ? "Continuar com VAR" : "Sim, ativar VAR"}</button>
          <button type="button" onClick={onNo} className={`${btn} border-2 border-line text-gray-100`}>{varKind === "resume" ? "Continuar sem VAR" : "Não, continuar sem VAR"}</button>
        </div>
      )}
      {varPhase === "preparing" && (
        <div className="mt-5 rounded-xl border border-line bg-card p-4 text-center" role="status">
          <p className="font-bold text-gray-100">◐ Preparando a câmera…</p>
          <p className="text-xs text-gray-400 mt-1">Se o navegador perguntar, permita o uso da câmera.</p>
          <button type="button" onClick={onNo} className="mt-3 min-h-[44px] px-4 rounded-lg border border-line text-sm font-bold text-gray-200">Continuar sem VAR</button>
        </div>
      )}
      {varPhase === "error" && (
        <div className="mt-5 rounded-xl border border-amber-500/50 bg-amber-900/20 p-4" role="alert">
          <p className="font-bold text-amber-100">Não foi possível ligar a câmera.</p>
          {cameraMessage && <p className="text-sm text-gray-200 mt-1">{cameraMessage}</p>}
          <div className="mt-3 grid gap-2">
            <button type="button" onClick={onRetry} className="min-h-[48px] rounded-xl bg-brand-yellow text-black font-black">Tentar novamente</button>
            <button type="button" onClick={onNo} className="min-h-[48px] rounded-xl border border-line text-gray-100 font-bold">Continuar sem VAR</button>
          </div>
        </div>
      )}
      {varPhase === "ready" && (
        <div className="mt-5 rounded-xl border border-green-500/40 bg-card p-3">
          <p className="font-bold text-green-300">● Câmera pronta. A gravação começa só ao iniciar a batalha.</p>
          <LivePreview stream={stream} />
          <div className="mt-3 grid gap-2">
            <button type="button" onClick={onFraming} className="min-h-[48px] rounded-xl border border-line text-gray-100 font-bold">Conferir enquadramento</button>
            <button type="button" onClick={onVarDone} className="min-h-[52px] rounded-xl bg-brand-yellow text-black font-black">Continuar →</button>
            <button type="button" onClick={onNo} className="min-h-[44px] rounded-xl text-sm text-gray-300 underline underline-offset-2">Continuar sem VAR</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Miniature of each layout: camera (blue) and the two players' columns. */
function OrientSketch({ o }: { o: VarOrient }) {
  const cam = <div className="rounded-sm bg-[#38BDF8]/70 grid place-items-center text-[9px] font-bold text-black">câmera</div>;
  const col = (c: string) => <div className="rounded-sm" style={{ background: c }} />;
  return o === "retrato" ? (
    <div aria-hidden="true" className="mx-auto w-[46px] h-[78px] rounded-md border-2 border-gray-400 p-1 grid grid-rows-[1fr_1.2fr] gap-1">
      {cam}<div className="grid grid-cols-2 gap-1">{col("#38BDF8aa")}{col("#F5B700aa")}</div>
    </div>
  ) : (
    <div aria-hidden="true" className="mx-auto w-[96px] h-[52px] rounded-md border-2 border-gray-400 p-1 grid grid-cols-[1fr_2fr_1fr] gap-1">
      {col("#38BDF8aa")}{cam}{col("#F5B700aa")}
    </div>
  );
}

function LivePreview({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { const v = ref.current; if (v && stream && v.srcObject !== stream) { v.srcObject = stream; void v.play().catch(() => undefined); } }, [stream]);
  if (!stream) return null;
  return <video ref={ref} muted playsInline aria-label="Prévia da câmera" className="mt-2 w-full max-h-[32vh] [@media(max-height:500px)]:max-h-[38vh] object-contain rounded-lg bg-black" />;
}

function SidesStepView({ player1, player2, pick, onPick, busy, error, blocked, onSave, onBack, judgeOnly, maxSets, btn }: Parameters<typeof OpeningSteps>[0] & { btn: string }) {
  const nm = (p: P) => p.bladerName || p.name;
  const picked = pick === player1.id ? player1 : pick === player2.id ? player2 : null;
  const other = picked ? (picked.id === player1.id ? player2 : player1) : null;
  return (
    <section>
      <h2 id="abertura-titulo" className="text-2xl [@media(max-height:500px)]:text-xl font-black text-white">Quem ficará no lado B?</h2>
      <p className="mt-1 text-sm text-gray-300">O outro jogador fica automaticamente no <b className="text-white">X Side</b>.</p>
      <div className="mt-4 grid grid-cols-2 gap-3 [@media(max-height:500px)]:mt-2" role="group" aria-label="Jogador do B Side">
        {[player1, player2].map((pl) => (
          <button key={pl.id} type="button" onClick={() => onPick(pl.id)} aria-pressed={pick === pl.id} disabled={busy}
            className={`min-h-[72px] [@media(max-height:500px)]:min-h-[56px] rounded-xl border-2 px-3 py-3 [@media(max-height:500px)]:py-2 text-left transition-colors ${pick === pl.id ? "border-[#00aaff] bg-[#00aaff]/20" : "border-line bg-field"}`}>
            <span className="block text-xs font-black tracking-widest text-[#00aaff]">{pick === pl.id ? "B SIDE ✓" : "B SIDE?"}</span>
            <span className="block text-lg font-black text-white break-words leading-tight">{nm(pl)}</span>
          </button>
        ))}
      </div>
      {picked && other && (
        <div className="mt-3 [@media(max-height:500px)]:mt-2 rounded-lg border border-line p-3 [@media(max-height:500px)]:p-2" aria-label="Prévia dos lados">
          <div className="text-xs text-gray-400 text-center mb-1">Prévia — como você verá, de frente para os jogadores:</div>
          <div className="grid grid-cols-2 gap-2 text-center">
            <div><div className="text-xs font-black text-brand-yellow">X SIDE</div><div className="font-bold text-white break-words">{nm(other)}</div><div className="text-[11px] text-gray-500">à sua esquerda</div></div>
            <div><div className="text-xs font-black text-[#00aaff]">B SIDE</div><div className="font-bold text-white break-words">{nm(picked)}</div><div className="text-[11px] text-gray-500">à sua direita</div></div>
          </div>
          <p className="mt-1 text-[11px] text-gray-400 text-center">
            {judgeOnly ? "Somente placar do juiz: vale para o seu painel." : "No telão o B Side aparece à esquerda; no seu painel, à direita."}
            {maxSets > 1 ? " Os lados trocam a cada set." : ""}
          </p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-700 bg-red-900/30 px-3 py-2 text-sm text-red-200">{error}</p>}
      <div className="mt-4 grid gap-2">
        <button type="button" onClick={onSave} disabled={!pick || busy || blocked} className={`${btn} bg-brand-yellow text-black disabled:opacity-50`}>
          {busy ? "Salvando…" : error ? "Tentar novamente" : "Confirmar lados"}
        </button>
        {onBack && <button type="button" onClick={onBack} disabled={busy} className="min-h-[44px] rounded-xl border border-line text-gray-200 font-bold">← Voltar ao VAR</button>}
      </div>
    </section>
  );
}
