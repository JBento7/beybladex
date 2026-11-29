"use client";

// "Vídeos do VAR" of a tournament — REVIEW ONLY (docs/TORNEIOS-PASSADOS.md).
// Lists the clips this account recorded ON THIS DEVICE for this tournament
// (IndexedDB), with the existing player and "Baixar vídeo" / "Compartilhar". It never
// opens the scoreboard, turns on a camera, records, changes a score, talks to
// the Arena screen or starts a Reduel, and never sends a video anywhere.

import { useEffect, useMemo, useState } from "react";
import { useLocalClipLibrary } from "@/lib/client/useLocalClipLibrary";
import { VAR_LIBRARY_TEXT as TXT, clipTags, formatDuration, libraryList, localClipState, type ClipMeta } from "@/lib/replayCore";
import { ReplayPlayer, SaveToPhone } from "./ReplayUI";

export type VarMatchInfo = { id: string; players: string; arena: number | null; phase: string };

export default function VarLibrary({ tournamentId, tournamentName, ownerId, matches, initialMatch = null }: {
  tournamentId: string; tournamentName: string; ownerId: string | null; matches: VarMatchInfo[]; initialMatch?: string | null;
}) {
  const lib = useLocalClipLibrary(ownerId, tournamentId);
  const [matchId, setMatchId] = useState<string | null>(initialMatch && matches.some((m) => m.id === initialMatch) ? initialMatch : null);
  const [playing, setPlaying] = useState<ClipMeta | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const byId = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);

  // Keep the chosen match in the URL (?aba=var&partida=…), without navigating.
  useEffect(() => {
    try {
      const u = new URL(window.location.href);
      if (matchId) u.searchParams.set("partida", matchId); else u.searchParams.delete("partida");
      if (u.href !== window.location.href) window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
    } catch { /* ignore */ }
  }, [matchId]);

  const list = libraryList(lib.clips, matchId);
  const perMatch = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of lib.clips) n.set(c.matchId, (n.get(c.matchId) ?? 0) + 1);
    return n;
  }, [lib.clips]);
  const selected = matchId ? byId.get(matchId) : null;
  const options = matches.filter((m) => perMatch.has(m.id) || m.id === matchId);

  const discard = async (c: ClipMeta) => {
    if (!window.confirm("Descartar este vídeo do VAR? Remove só o arquivo guardado neste aparelho; a partida não muda e cópias já salvas no celular não são apagadas.")) return;
    setBusy(c.id);
    try { await lib.ops.deleteMany([c.id]); } catch { window.alert("Não foi possível descartar agora. Tente novamente."); } finally { setBusy(null); }
  };
  const discardAll = async () => {
    const n = list.length;
    if (!n) return;
    const where = selected ? `desta partida (${selected.players})` : "deste torneio";
    if (!window.confirm(`Descartar ${n} vídeo${n === 1 ? "" : "s"} do VAR ${where} neste aparelho? As partidas não mudam e cópias já salvas no celular não são apagadas.`)) return;
    setBusy("all");
    try { await lib.ops.deleteMany(list.map((c) => c.id)); } catch { window.alert("Não foi possível descartar agora. Tente novamente."); } finally { setBusy(null); }
  };
  const keep = async (c: ClipMeta) => {
    setBusy(c.id);
    try { await lib.ops.markKept(c.id, c.status !== "KEPT"); } catch { /* shown unchanged */ } finally { setBusy(null); }
  };

  return (
    <section id="videos-var" aria-labelledby="videos-var-titulo" className="bg-gray-900 border border-gray-800 rounded-xl p-4 sm:p-6 scroll-mt-24">
      <h3 id="videos-var-titulo" className="text-lg font-bold text-white">Vídeos do VAR</h3>
      <p className="mt-1 rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-3 py-2 text-sm text-gray-100">{TXT.intro}</p>
      <p className="mt-1 text-xs text-gray-400">Somente consulta: rever um vídeo não abre o placar, não liga a câmera e não altera a partida.</p>

      {lib.phase === "ready" && lib.clips.length > 0 && (
        <div className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div>
            <label htmlFor="var-partida" className="block text-sm font-semibold text-gray-200 mb-1">Partida</label>
            <select id="var-partida" value={matchId ?? ""} onChange={(e) => setMatchId(e.target.value || null)}
              className="w-full min-h-[44px] rounded-lg bg-[#1E2733] border border-line px-2 text-sm text-gray-100">
              <option value="">Todas as partidas ({lib.clips.length})</option>
              {options.map((m) => <option key={m.id} value={m.id}>{m.phase} · {m.players}{m.arena ? ` · Arena ${m.arena}` : ""} ({perMatch.get(m.id) ?? 0})</option>)}
            </select>
          </div>
          {list.length > 1 && (
            <button type="button" onClick={discardAll} disabled={busy !== null} className="min-h-[44px] px-3 rounded-lg border border-red-500/40 text-sm font-bold text-red-200 disabled:opacity-40">
              Descartar {list.length} vídeos listados
            </button>
          )}
        </div>
      )}

      <div className="mt-4" aria-live="polite">
        {lib.phase === "loading" && <p className="text-sm text-gray-300 py-6 text-center" role="status">{TXT.loading}</p>}
        {lib.phase === "noAccount" && <p className="text-sm text-gray-300 py-6 text-center">{TXT.noAccount}</p>}
        {lib.phase === "unsupported" && <p className="text-sm text-gray-300 py-6 text-center">Este navegador não oferece armazenamento local de vídeos.</p>}
        {lib.phase === "error" && (
          <div role="alert" className="py-6 text-center">
            <p className="text-sm text-amber-200">{TXT.failed}</p>
            <p className="text-xs text-gray-400 mt-1">Pode ser uma janela privada, outra aba atualizando o site ou falta de espaço. Isso não significa que os vídeos foram apagados.</p>
            <button type="button" onClick={() => void lib.reload()} className="mt-3 min-h-[44px] px-4 rounded-lg bg-brand-red text-white font-bold">Tentar novamente</button>
          </div>
        )}
        {lib.phase === "ready" && list.length === 0 && (
          <p className="text-sm text-gray-300 py-6 text-center">{selected ? TXT.emptyMatch : TXT.empty}</p>
        )}
        {lib.phase === "ready" && list.length > 0 && (
          <>
            <p className="text-xs text-gray-400 mb-2">{list.length} vídeo{list.length === 1 ? "" : "s"} encontrado{list.length === 1 ? "" : "s"} neste aparelho{selected ? " para esta partida" : ""} (contagem local, não do servidor).</p>
            <ul className="grid gap-2">
              {list.map((c) => {
                const m = byId.get(c.matchId);
                const ok = localClipState(c, lib.stored[c.id]) === "ok";
                const tags = clipTags(c);
                return (
                  <li key={c.id} className={`rounded-lg border px-3 py-2 ${c.status === "KEPT" ? "border-brand-yellow/60" : "border-line"} bg-card`}>
                    <div className="text-sm font-bold text-white break-words">{m?.players ?? "Partida deste torneio"}</div>
                    <div className="text-xs text-gray-300">
                      {m?.phase ? `${m.phase} · ` : ""}{m?.arena ? `Arena ${m.arena} · ` : ""}Set {c.setNumber} · Batalha {c.battle} · Tentativa {c.attempt ?? 1}{c.take > 1 ? ` · tomada ${c.take}` : ""}
                    </div>
                    <div className="text-xs text-gray-400">
                      {new Date(c.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })} · {formatDuration(c.durationMs)}
                    </div>
                    {tags.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {tags.map((t) => <span key={t} className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${t === "Conferir depois" ? "border-brand-yellow/60 text-brand-yellow" : t.startsWith("Reduel") || t === "Após Reduel" ? "border-sky-500/50 text-sky-200" : "border-amber-500/50 text-amber-200"}`}>{t}</span>)}
                      </div>
                    )}
                    {!ok && <p className="mt-1 text-xs text-amber-200">{TXT.unavailable}</p>}
                    <div className="mt-2 flex flex-wrap gap-2 items-start">
                      <button type="button" onClick={() => setPlaying(c)} disabled={!ok} className="min-h-[44px] px-4 rounded-lg bg-brand-yellow text-black text-sm font-bold disabled:opacity-40">▶ Rever</button>
                      {ok && <SaveToPhone clip={c} r={lib.ops} tournamentName={tournamentName} compact />}
                      <button type="button" onClick={() => keep(c)} disabled={busy !== null || !ok} className="min-h-[44px] px-3 rounded-lg border border-line text-sm text-gray-200 disabled:opacity-40">
                        {c.status === "KEPT" ? "Deixar de marcar" : "Conferir depois"}
                      </button>
                      <button type="button" onClick={() => discard(c)} disabled={busy !== null} className="min-h-[44px] px-3 rounded-lg border border-red-500/40 text-sm text-red-200 disabled:opacity-40">Descartar</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      <p className="mt-4 text-xs text-gray-400">{TXT.storage}</p>

      {playing && (
        <ReplayPlayer
          clip={playing}
          r={lib.ops}
          tournamentName={tournamentName}
          title={byId.get(playing.matchId)?.players}
          closeLabel="✕ Fechar"
          confirmDiscard
          onClose={() => setPlaying(null)}
        />
      )}
    </section>
  );
}
