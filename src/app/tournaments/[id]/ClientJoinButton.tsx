"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { LineBadge } from "@/components/LineBadge";
import { checkRegisteredDeck, deckLabel, findDuplicateParts, hasMatchTrio, normalizeDeckName, parseDeckType, PLUS_ONE_PARTS_RULE, registeredDeckSize, registrationOrder, validTrios } from "@/lib/deckFormat";
import DeckCard, { DeckItems, type DeckViewClient } from "@/components/decks/DeckCard";
import { DoubleRankingBadge, DOUBLE_POINTS_DESC } from "@/components/tournament/DoubleRankingPoints";

interface Beyblade {
  id: string;
  name: string;
  blade: string | null;
  ratchet: string | null;
  bit: string | null;
  lockChip: string | null;
  metalBlade: string | null;
  beyLine: string | null;
}

export default function ClientJoinButton({
  tournamentId,
  deckType = "SOLO",
  isOfficial = false,
  doubleRankingPoints = false,
}: {
  tournamentId: string;
  deckType?: string;
  isOfficial?: boolean;
  /** "Pontuação dobrada": shown in the dialog before the confirmation. */
  doubleRankingPoints?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [beyblades, setBeyblades] = useState<Beyblade[]>([]);
  const [loadingBB, setLoadingBB] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  // Saved decks (docs/DECKS.md): "Usar deck salvo" or "Escolher Beyblades cadastrados"
  const [decks, setDecks] = useState<DeckViewClient[]>([]);
  const [deckStep, setDeckStep] = useState<"how" | "saved" | "confirm" | "manual">("how");
  const [chosen, setChosen] = useState<DeckViewClient | null>(null);
  const [changedNote, setChangedNote] = useState<string | null>(null);
  const [saveAsDeck, setSaveAsDeck] = useState(false);
  const [newDeckName, setNewDeckName] = useState("");
  const router = useRouter();

  const required = registeredDeckSize(deckType);
  const plusOne = hasMatchTrio(deckType);

  useEffect(() => {
    if (!showModal) return;
    setLoadingBB(true);
    setLoadError(false);
    setErr(null);
    setSelected([]);
    setDeckStep("how");
    setChosen(null); setChangedNote(null); setSaveAsDeck(false); setNewDeckName("");

    Promise.all([
      fetch("/api/beyblades").then((r) => { if (!r.ok) throw new Error(); return r.json(); }),
      fetch(`/api/decks?tournamentId=${encodeURIComponent(tournamentId)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : { decks: [] })).catch(() => ({ decks: [] })),
    ])
      .then(([bbData, deckData]) => {
        const bbs: Beyblade[] = Array.isArray(bbData) ? bbData : [];
        setBeyblades(bbs);
        // compatible first (the featured one leading), then the others with their reason
        const list: DeckViewClient[] = Array.isArray(deckData?.decks) ? deckData.decks : [];
        list.sort((a, b) => Number(!!b.compat?.ok) - Number(!!a.compat?.ok) || Number(b.featured) - Number(a.featured));
        setDecks(list);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoadingBB(false));
  }, [showModal, tournamentId]);

  function toggleSelect(id: string) {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= required) return required === 1 ? [id] : prev;
      return [...prev, id];
    });
  }

  /** "Usar deck salvo": the server reloads the deck and checks the previewed version. */
  async function joinWithDeck(d: DeckViewClient) {
    if (loading) return;
    setErr(null); setChangedNote(null); setLoading(true);
    try {
      const res = await fetch(`/api/tournaments/${tournamentId}/join`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ savedDeckId: d.id, deckFingerprint: d.fingerprint }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok || data.alreadyRegistered) { setShowModal(false); router.refresh(); return; }
      if (data.code === "DECK_CHANGED" && data.deck) {
        // show the CURRENT composition for a new confirmation
        setChosen(data.deck); setDecks((ds) => ds.map((x) => (x.id === data.deck.id ? data.deck : x)));
        setChangedNote(data.error);
        return;
      }
      setErr(data.error || "Não foi possível concluir a inscrição. Tente novamente.");
      if (data.code === "FULL" || data.code === "DEADLINE" || data.code === "CLOSED") router.refresh();
    } catch {
      setErr("Sem conexão. Verifique a internet e tente novamente — sua escolha foi mantida.");
    } finally { setLoading(false); }
  }

  async function handleJoin(ids: string[]) {
    if (ids.length !== required) {
      setErr(`Selecione exatamente ${required} combo${required > 1 ? "s" : ""}.`);
      return;
    }
    // Client-side guard (the server checks again): count, distinct and, in
    // official events, the parts rule of the deck format (lib/deckFormat).
    {
      const check = checkRegisteredDeck(deckType, ids.map((id) => beyblades.find((b) => b.id === id) ?? { id }), isOfficial);
      if (!check.ok) { setErr(check.error); return; }
    }
    if (loading) return; // a second tap while sending must not register twice
    setErr(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/tournaments/${tournamentId}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ beybladeIds: ids }),
      });
      if (res.ok) {
        // "Também salvar como novo deck": only by explicit choice, after the registration.
        const deckName = normalizeDeckName(newDeckName);
        if (saveAsDeck && deckName) {
          const f = parseDeckType(deckType) ?? "SOLO";
          const items = ids.map((id, k) => ({ beybladeId: id, role: f === "THREE_ON_THREE_PLUS_ONE" && k === 3 ? "RESERVE" : "MAIN" }));
          await fetch("/api/decks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: deckName, format: f, items }) }).catch(() => undefined);
        }
        // The page re-renders with a permanent "Você está inscrito" card (the
        // confirmation doesn't depend on a temporary toast).
        setShowModal(false);
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        if (data.alreadyRegistered) {
          // A retry/double tap: the first attempt already registered — show the page state.
          setShowModal(false);
          router.refresh();
          return;
        }
        setErr(data.error || "Não foi possível concluir a inscrição. Tente novamente.");
        if (data.code === "FULL" || data.code === "DEADLINE" || data.code === "CLOSED") router.refresh();
      }
    } catch {
      setErr("Sem conexão. Verifique a internet e tente novamente — sua seleção foi mantida.");
    } finally {
      setLoading(false);
    }
  }

  function comboParts(b: Beyblade) {
    const isCX = b.beyLine === "CX" || b.beyLine === "CX_EXPAND";
    if (isCX) return [b.lockChip, b.metalBlade].filter(Boolean).join(" / ");
    return [b.blade, b.ratchet, b.bit].filter(Boolean).join(" / ");
  }

  const compatible = decks.filter((d) => d.compat?.ok);
  const fromDeck = (d: DeckViewClient) => registrationOrder(d.items).map((i) => i.beybladeId).filter(Boolean) as string[];

  // Live parts warning for official tournaments. 3on3 + 1 reserva: the rule
  // is about the active trio, so the 4 may share parts as long as at least
  // one trio of 3 is valid.
  const selectedBeys = beyblades.filter((b) => selected.includes(b.id));
  const liveDupes = isOfficial && !plusOne && selected.length > 1 ? findDuplicateParts(selectedBeys) : [];
  const liveTrios = plusOne && selected.length === 4 ? validTrios(selectedBeys, isOfficial).length : null;
  const noValidTrio = liveTrios === 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setShowModal(true)}
        className="inline-flex items-center justify-center min-h-12 px-5 rounded-ctl bg-brand-red hover:bg-brand-red-hover text-white text-small font-semibold transition-colors duration-150"
      >
        Inscrever-se
      </button>

      {showModal && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Inscrição no torneio"
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-line rounded-2xl p-6 w-full max-w-md max-h-[80vh] flex flex-col"
          >
            <div className="flex items-start justify-between gap-2 mb-1">
              <h2 className="text-lg font-bold text-white">Inscrição no Torneio</h2>
              <button onClick={() => setShowModal(false)} aria-label="Fechar" className="text-gray-400 hover:text-white text-2xl leading-none p-1 -m-1 flex-shrink-0">✕</button>
            </div>
            {doubleRankingPoints && (
              <p className="mb-3 flex flex-wrap items-center gap-2 text-xs text-gray-300">
                <DoubleRankingBadge /> {DOUBLE_POINTS_DESC}
              </p>
            )}

            {loadingBB ? (
              <p className="text-gray-500 text-sm text-center py-8">Carregando combos...</p>
            ) : loadError ? (
              <div className="text-center py-6">
                <p className="text-red-400 text-sm mb-2">Erro ao carregar seus combos.</p>
                <button onClick={() => setShowModal(false)} className="text-brand-yellow text-sm underline">
                  Fechar e tentar novamente
                </button>
              </div>
            ) : deckStep === "how" ? (
              /* ── How to choose ── */
              <div className="flex flex-col gap-3">
                <p className="text-base font-bold text-white">Como deseja selecionar seus Beyblades?</p>
                <p className="text-xs text-gray-400 -mt-2">Este torneio usa o formato <b className="text-gray-200">{deckLabel(deckType, true)}</b>.</p>
                <button type="button" onClick={() => { setDeckStep("saved"); setErr(null); }}
                  className="min-h-[64px] text-left rounded-xl border border-brand-yellow/50 bg-brand-yellow/5 px-4 py-3">
                  <b className="block text-white">Usar deck salvo</b>
                  <span className="block text-xs text-gray-300">{decks.length === 0 ? "Você ainda não tem decks salvos." : `${compatible.length} de ${decks.length} compatível${compatible.length === 1 ? "" : "is"} com este torneio`}</span>
                </button>
                <button type="button" onClick={() => { setDeckStep("manual"); setSelected([]); setErr(null); }}
                  className="min-h-[64px] text-left rounded-xl border border-line bg-field px-4 py-3">
                  <b className="block text-white">Escolher Beyblades cadastrados</b>
                  <span className="block text-xs text-gray-300">Monte a composição só para esta inscrição.</span>
                </button>
              </div>
            ) : deckStep === "saved" ? (
              /* ── Saved decks with compatibility ── */
              <div className="flex flex-col flex-1 min-h-0">
                <p className="text-sm text-gray-300 mb-2">Escolha um deck compatível. Nada é confirmado antes da próxima tela.</p>
                <div className="flex-1 overflow-y-auto grid gap-2 mb-3">
                  {decks.length === 0 && <p className="text-sm text-gray-400 text-center py-4">Você ainda não criou decks. <a href="/profile#meus-decks" className="underline text-brand-yellow">Criar em Meus decks</a></p>}
                  {decks.map((d) => {
                    const ok = !!d.compat?.ok;
                    return (
                      <DeckCard key={d.id} deck={d} highlight={ok && d.featured}>
                        {ok ? (
                          <button type="button" onClick={() => { setChosen(d); setChangedNote(null); setDeckStep("confirm"); setErr(null); }} className="min-h-[44px] rounded-lg bg-brand-yellow text-black font-bold">Selecionar este deck</button>
                        ) : (
                          <p className="text-xs text-amber-200 rounded-lg border border-amber-500/40 px-2 py-1.5" role="note">Indisponível: {d.compat && !d.compat.ok ? d.compat.error : "não compatível."}</p>
                        )}
                      </DeckCard>
                    );
                  })}
                </div>
                {decks.length > 0 && compatible.length === 0 && <p className="text-xs text-gray-300 mb-2">Nenhum deck salvo serve para este torneio. Monte a composição manualmente.</p>}
                <div className="flex gap-2">
                  <button type="button" onClick={() => setDeckStep("how")} className="min-h-[44px] px-3 rounded-xl bg-field text-gray-300 font-semibold text-sm">← Voltar</button>
                  <button type="button" onClick={() => { setDeckStep("manual"); setSelected([]); }} className="flex-1 min-h-[44px] rounded-xl border border-line text-gray-100 font-bold text-sm">Montar manualmente</button>
                </div>
              </div>
            ) : deckStep === "confirm" && chosen ? (
              /* ── Confirm the composition ── */
              <div className="flex flex-col flex-1 min-h-0">
                <p className="text-sm font-bold text-white mb-1">{chosen.name}</p>
                {changedNote && <p role="alert" className="mb-2 rounded-lg border border-amber-500/50 bg-amber-900/20 px-3 py-2 text-sm text-amber-100">{changedNote}</p>}
                <div className="flex-1 overflow-y-auto mb-3"><DeckItems items={chosen.items} /></div>
                <p className="mb-3 text-xs text-gray-300 rounded-lg bg-field px-3 py-2">Esta composição será registrada para o torneio. Alterações futuras no deck do perfil não mudam esta inscrição.</p>
                {plusOne && <p className="mb-3 text-[11px] text-gray-400">No 3on3 + 1, a reserva do deck é inscrita como 4ª Beyblade; em cada confronto você continua escolhendo as 3 ativas.</p>}
                {err && <div role="alert" className="mb-3 text-sm px-3 py-2 rounded-lg bg-danger-bg border border-danger/40 text-danger">{err}</div>}
                <button type="button" onClick={() => joinWithDeck(chosen)} disabled={loading} className="min-h-[48px] rounded-xl bg-brand-yellow text-black font-black disabled:opacity-50">{loading ? "Inscrevendo..." : "Confirmar inscrição"}</button>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => { setDeckStep("saved"); setChangedNote(null); setErr(null); }} className="min-h-[44px] rounded-xl border border-line text-gray-100 font-bold text-sm">Trocar deck</button>
                  <button type="button" onClick={() => { setSelected(fromDeck(chosen).filter((id) => beyblades.some((b) => b.id === id))); setDeckStep("manual"); setErr(null); }} className="min-h-[44px] rounded-xl border border-line text-gray-100 font-bold text-sm">Ajustar só aqui</button>
                </div>
              </div>
            ) : (
              /* ── Manual selection ── */
              <div className="flex flex-col flex-1 min-h-0">
                <p className="text-sm text-gray-400 mb-2">
                  {plusOne
                    ? "Selecione 4 Beyblades — 3 serão usadas por confronto e 1 ficará como reserva."
                    : required === 3
                      ? "Selecione exatamente 3 combos do seu repertório."
                      : "Selecione 1 combo do seu repertório."}
                </p>
                {plusOne && (
                  <p className="text-sm font-bold mb-3" aria-live="polite" style={{ color: selected.length === 4 ? "#22c55e" : "#f0a500" }}>
                    {selected.length} de 4 selecionadas
                    <span className="font-normal text-xs text-gray-400"> · a reserva é escolhida em cada confronto, não agora</span>
                  </p>
                )}
                {plusOne && beyblades.length > 0 && beyblades.length < 4 && (
                  <div role="alert" className="mb-3 text-xs px-3 py-2 rounded-lg bg-yellow-900/20 border border-yellow-600/40 text-yellow-300">
                    Você tem {beyblades.length} Beyblade(s) no repertório — este formato exige 4.{" "}
                    <a href={`/profile?voltar=${encodeURIComponent(`/tournaments/${tournamentId}`)}`} className="underline font-semibold">Cadastrar Beyblades</a>
                  </div>
                )}

                {err && (
                  <div role="alert" className="mb-3 text-sm px-3 py-2 rounded-lg bg-danger-bg border border-danger/40 text-danger">
                    {err}
                  </div>
                )}

                {liveDupes.length > 0 && (
                  <div className="mb-3 text-xs px-3 py-2 rounded-lg bg-yellow-900/20 border border-yellow-600/40 text-yellow-400">
                    ⚠️ Peças repetidas no deck: <span className="font-bold">{liveDupes.join(", ")}</span>
                  </div>
                )}

                {noValidTrio && (
                  <div role="alert" className="mb-3 text-xs px-3 py-2 rounded-lg bg-yellow-900/20 border border-yellow-600/40 text-yellow-400">
                    ⚠️ Nenhum trio entre estas 4 é válido (peças repetidas). Troque pelo menos uma.
                  </div>
                )}
                {plusOne && liveTrios != null && liveTrios > 0 && isOfficial && (
                  <div className="mb-3 text-xs px-3 py-2 rounded-lg bg-field border border-line text-gray-300">
                    {liveTrios} de 4 trios possíveis respeitam a regra de peças.
                  </div>
                )}
                {isOfficial && required > 1 && (
                  <div className="mb-3 text-xs text-gray-400 bg-field rounded-lg px-3 py-2">
                    {plusOne ? PLUS_ONE_PARTS_RULE : "Torneio oficial — as 3 beyblades não podem compartilhar nenhuma peça (blade, ratchet, bit)."}
                  </div>
                )}

                <div className="flex-1 overflow-y-auto space-y-2 mb-4">
                  {beyblades.length === 0 ? (
                    <div className="text-center py-6">
                      <p className="text-gray-400 text-sm">Você não tem combos cadastrados.</p>
                      <a href={`/profile?voltar=${encodeURIComponent(`/tournaments/${tournamentId}`)}`} className="text-brand-yellow text-sm underline mt-1 inline-block">
                        Cadastrar combos no perfil →
                      </a>
                    </div>
                  ) : (
                    beyblades.map((b) => {
                      const isSelected = selected.includes(b.id);
                      const parts = comboParts(b);
                      return (
                        <button
                          key={b.id}
                          type="button"
                          aria-pressed={isSelected}
                          disabled={!isSelected && required > 1 && selected.length >= required}
                          onClick={() => toggleSelect(b.id)}
                          className={`w-full text-left p-3 min-h-[52px] rounded-xl border transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                            isSelected
                              ? "border-brand-yellow bg-brand-yellow/10"
                              : "border-line bg-field hover:border-gray-600"
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div className={`w-4 h-4 rounded-full border-2 flex-shrink-0 ${
                              isSelected ? "border-brand-yellow bg-brand-yellow" : "border-gray-600"
                            }`} />
                            <div className="flex-1 min-w-0">
                              <div className={`font-semibold text-sm truncate ${isSelected ? "text-brand-yellow" : "text-white"}`}>
                                {b.name}
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                {b.beyLine && <LineBadge line={b.beyLine} />}
                                {parts && <span className="text-xs text-gray-500 truncate">{parts}</span>}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {selected.length === required && (
                  <div className="mb-3 rounded-lg border border-line px-3 py-2">
                    <label className="flex items-center gap-2 text-sm text-gray-200 min-h-[44px]">
                      <input type="checkbox" checked={saveAsDeck} onChange={(e) => setSaveAsDeck(e.target.checked)} className="w-5 h-5" />
                      Também salvar esta composição como um novo deck
                    </label>
                    {saveAsDeck && <input value={newDeckName} onChange={(e) => setNewDeckName(e.target.value)} maxLength={40} placeholder="Nome do novo deck" aria-label="Nome do novo deck" className="mt-1 w-full min-h-[44px] rounded-lg bg-field border border-line px-3 text-white" />}
                    <p className="text-[11px] text-gray-400 mt-1">O deck salvo que você escolheu antes não é alterado.</p>
                  </div>
                )}
                <div className="flex gap-3">
                  <button
                    onClick={() => { setDeckStep("how"); setErr(null); }}
                    className="flex-shrink-0 min-h-[44px] bg-field hover:bg-hover text-gray-300 font-semibold px-3 py-2.5 rounded-xl transition-colors text-sm"
                  >
                    ← Voltar
                  </button>
                  <button
                    onClick={() => handleJoin(selected)}
                    disabled={loading || selected.length !== required || liveDupes.length > 0 || noValidTrio}
                    className="flex-1 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-bold py-2.5 rounded-xl transition-colors"
                  >
                    {loading ? "Inscrevendo..." : `Confirmar (${selected.length}/${required})`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
