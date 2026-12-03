"use client";

// "Meus decks" (docs/DECKS.md): the player's saved decks — create, edit,
// duplicate, delete, featured. Private (only the featured one is public).
// Every rule is re-checked by the server (/api/decks); the client only guides.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import DeckCard, { comboParts, type DeckViewClient } from "@/components/decks/DeckCard";
import { LineBadge } from "@/components/LineBadge";
import { DECK_DESCRIPTION, DECK_LABEL_FULL, DECK_NAME_MAX, DECK_TYPES, deckSlots, normalizeDeckName, type DeckBey, type DeckTypeValue } from "@/lib/deckFormat";

type Bey = DeckBey & { id: string; name: string };
const EMPTY = "Você ainda não criou decks. Organize seus Beyblades para se inscrever mais rápido.";

export default function SavedDecksManager() {
  const router = useRouter();
  const [decks, setDecks] = useState<DeckViewClient[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [beys, setBeys] = useState<Bey[]>([]);
  const [editing, setEditing] = useState<DeckViewClient | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(async (more?: string | null) => {
    setLoadErr(false);
    try {
      const r = await fetch(`/api/decks${more ? `?cursor=${encodeURIComponent(more)}` : ""}`, { cache: "no-store" });
      if (!r.ok) throw new Error();
      const d = (await r.json()) as { decks: DeckViewClient[]; nextCursor: string | null };
      setDecks((cur) => (more && cur ? [...cur, ...d.decks.filter((x) => !cur.some((c) => c.id === x.id))] : d.decks));
      setCursor(d.nextCursor);
    } catch { setLoadErr(true); }
  }, []);
  useEffect(() => {
    void load();
    fetch("/api/beyblades", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])).then((b) => setBeys(Array.isArray(b) ? b : [])).catch(() => setBeys([]));
  }, [load]);

  const act = async (key: string, fn: () => Promise<Response>, okText: string) => {
    if (busy) return;
    setBusy(key); setMsg(null);
    try {
      const r = await fn();
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ text: d.error || "Não foi possível concluir. Tente novamente.", ok: false }); return; }
      setMsg({ text: okText, ok: true });
      await load();
      router.refresh(); // the featured block above follows
    } catch { setMsg({ text: "Sem conexão. Tente novamente.", ok: false }); }
    finally { setBusy(null); }
  };
  const remove = (d: DeckViewClient) => {
    const text = d.featured
      ? `Excluir “${d.name}”? Ele é o seu deck destaque: o perfil fica sem destaque até você escolher outro. Os Beyblades e as inscrições já feitas não mudam.`
      : `Excluir “${d.name}”? Os Beyblades continuam cadastrados e as inscrições já feitas não mudam.`;
    if (!window.confirm(text)) return;
    void act(`del-${d.id}`, () => fetch(`/api/decks/${d.id}`, { method: "DELETE" }), d.featured ? "Deck excluído. Seu perfil está sem deck destaque." : "Deck excluído.");
  };

  return (
    <section id="meus-decks" aria-labelledby="meus-decks-t" className="bg-card border border-line rounded-xl p-4 sm:p-6 scroll-mt-24">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
        <div>
          <h2 id="meus-decks-t" className="text-lg font-bold text-white">Meus decks</h2>
          <p className="text-xs text-gray-400">Privados — só o deck destaque aparece no seu perfil público.</p>
        </div>
        <button type="button" onClick={() => setEditing("new")} disabled={!beys.length} title={!beys.length ? "Cadastre Beyblades abaixo primeiro" : undefined}
          className="min-h-[44px] px-4 rounded-lg bg-brand-red text-white font-bold disabled:opacity-40">+ Criar deck</button>
      </div>
      {msg && <p role="status" className={`mb-3 text-sm ${msg.ok ? "text-green-300" : "text-red-300"}`}>{msg.text}</p>}
      {loadErr ? (
        <div role="alert" className="text-center py-6"><p className="text-sm text-amber-200">Não foi possível carregar seus decks.</p><button type="button" onClick={() => void load()} className="mt-2 min-h-[44px] px-4 rounded-lg border border-line text-gray-100 font-bold">Tentar novamente</button></div>
      ) : decks === null ? (
        <p className="text-sm text-gray-400 py-6 text-center" role="status">Carregando decks…</p>
      ) : decks.length === 0 ? (
        <p className="text-sm text-gray-300 py-6 text-center">{EMPTY}</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {decks.map((d) => (
              <DeckCard key={d.id} deck={d} highlight={d.featured}>
                <div className="mt-auto grid grid-cols-2 gap-1.5">
                  <button type="button" onClick={() => setEditing(d)} disabled={!!busy} className="min-h-[44px] rounded-lg border border-line text-sm font-bold text-gray-100">Editar</button>
                  <button type="button" onClick={() => void act(`dup-${d.id}`, () => fetch(`/api/decks/${d.id}/duplicate`, { method: "POST" }), "Deck duplicado.")} disabled={!!busy} className="min-h-[44px] rounded-lg border border-line text-sm font-bold text-gray-100">Duplicar</button>
                  {d.featured
                    ? <button type="button" onClick={() => void act(`feat-${d.id}`, () => fetch("/api/decks/featured", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deckId: null }) }), "Destaque removido do perfil.")} disabled={!!busy} className="min-h-[44px] rounded-lg border border-brand-yellow/50 text-sm font-bold text-brand-yellow">Remover destaque</button>
                    : <button type="button" onClick={() => void act(`feat-${d.id}`, () => fetch("/api/decks/featured", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deckId: d.id }) }), `“${d.name}” agora é o seu deck destaque.`)} disabled={!!busy} className="min-h-[44px] rounded-lg border border-line text-sm font-bold text-gray-100">★ Definir destaque</button>}
                  <button type="button" onClick={() => remove(d)} disabled={!!busy} className="min-h-[44px] rounded-lg border border-red-500/40 text-sm font-bold text-red-200">Excluir</button>
                </div>
              </DeckCard>
            ))}
          </div>
          {cursor && <div className="mt-3 text-center"><button type="button" onClick={() => void load(cursor)} className="min-h-[44px] px-4 rounded-lg border border-line text-gray-100 font-bold">Carregar mais decks</button></div>}
        </>
      )}
      {editing && (
        <DeckEditor
          beys={beys}
          deck={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (text) => { setEditing(null); setMsg({ text, ok: true }); await load(); router.refresh(); }}
        />
      )}
    </section>
  );
}

/** Create / edit one deck. Saved order is for organization only (not the battle order). */
export function DeckEditor({ beys, deck, onClose, onSaved, initial }: {
  beys: Bey[];
  deck: DeckViewClient | null;
  onClose: () => void;
  onSaved: (text: string, saved: DeckViewClient) => void | Promise<void>;
  /** "Salvar como novo deck" from a registration: prefilled, never linked to the registration. */
  initial?: { format: DeckTypeValue; main: string[]; reserve: string | null; name?: string };
}) {
  const [step, setStep] = useState<1 | 2>(deck || initial ? 2 : 1);
  const [name, setName] = useState(deck?.name ?? initial?.name ?? "");
  const [format, setFormat] = useState<DeckTypeValue>((deck?.format as DeckTypeValue) ?? initial?.format ?? "THREE_ON_THREE");
  const [main, setMain] = useState<string[]>(() => (deck ? deck.items.filter((i) => i.role === "MAIN" && i.beybladeId).sort((a, b) => a.position - b.position).map((i) => i.beybladeId!) : initial?.main ?? []));
  const [reserve, setReserve] = useState<string | null>(() => (deck ? deck.items.find((i) => i.role === "RESERVE")?.beybladeId ?? null : initial?.reserve ?? null));
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const slots = deckSlots(format);
  const owned = new Set(beys.map((b) => b.id));
  // a Beyblade deleted from the profile can't stay selected
  const mainOk = main.filter((id) => owned.has(id));
  const reserveOk = reserve && owned.has(reserve) ? reserve : null;
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? beys.filter((b) => `${b.name} ${comboParts(b)}`.toLowerCase().includes(s)) : beys;
  }, [beys, q]);
  const changeFormat = (f: DeckTypeValue) => { setFormat(f); const s = deckSlots(f); setMain((m) => m.slice(0, s.main)); if (!s.reserve) setReserve(null); };
  const toggle = (id: string) => {
    setErr(null);
    if (mainOk.includes(id)) { setMain(mainOk.filter((x) => x !== id)); return; }
    if (reserveOk === id) { setReserve(null); return; }
    if (mainOk.length < slots.main) { setMain([...mainOk, id]); return; }
    if (slots.reserve && !reserveOk) { setReserve(id); return; }
    if (slots.main === 1) setMain([id]); // Solo: tapping another one swaps it
  };
  const makeReserve = (id: string) => { if (!reserveOk) { setReserve(id); setMain(mainOk.filter((x) => x !== id)); } else { setMain(mainOk.map((x) => (x === id ? reserveOk : x))); setReserve(id); } };
  const cleanName = normalizeDeckName(name);
  const missing = !cleanName ? "Dê um nome ao deck." : mainOk.length < slots.main ? (slots.main - mainOk.length > 1 ? `Escolha ${slots.main - mainOk.length} Beyblades principais.` : "Escolha 1 Beyblade principal.") : slots.reserve && !reserveOk ? "Escolha a reserva." : null;

  const save = async () => {
    if (lock.current || missing) return;
    lock.current = true; setSaving(true); setErr(null);
    const items = [...mainOk.map((id) => ({ beybladeId: id, role: "MAIN" })), ...(reserveOk ? [{ beybladeId: reserveOk, role: "RESERVE" }] : [])];
    try {
      const r = await fetch(deck ? `/api/decks/${deck.id}` : "/api/decks", {
        method: deck ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: cleanName, format, items, ...(deck ? { expectedVersion: deck.version } : {}) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(d.error || "Não foi possível salvar. Sua seleção foi mantida."); return; }
      await onSaved(deck ? "Deck atualizado. Inscrições já feitas mantêm a composição registrada." : "Deck criado.", d as DeckViewClient);
    } catch { setErr("Sem conexão. Sua seleção foi mantida — tente de novo."); }
    finally { lock.current = false; setSaving(false); }
  };

  const counter = slots.reserve
    ? `${mainOk.length} de ${slots.main} principais · ${reserveOk ? 1 : 0} de 1 reserva`
    : `${mainOk.length} de ${slots.main} selecionado${slots.main > 1 ? "s" : ""}`;
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="deck-editor-t">
      <div className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col bg-card border border-line sm:rounded-2xl rounded-t-2xl">
        <div className="flex items-center gap-2 p-4 border-b border-line">
          <h2 id="deck-editor-t" className="flex-1 text-lg font-bold text-white">{deck ? "Editar deck" : "Criar deck"} <span className="text-xs text-gray-400 font-normal">· etapa {step} de 2</span></h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="min-h-[44px] min-w-[44px] text-gray-300 text-xl">✕</button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          {step === 1 ? (
            <div className="grid gap-4">
              <label className="grid gap-1 text-sm font-semibold text-gray-200">Nome do deck
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={DECK_NAME_MAX} placeholder="Ex.: Ataque oficial" className="min-h-[44px] rounded-lg bg-field border border-line px-3 text-white font-normal" />
              </label>
              <fieldset className="grid gap-2">
                <legend className="text-sm font-semibold text-gray-200 mb-1">Formato</legend>
                {DECK_TYPES.map((f) => (
                  <button key={f} type="button" onClick={() => changeFormat(f)} aria-pressed={format === f}
                    className={`min-h-[44px] text-left rounded-lg border px-3 py-2 ${format === f ? "border-brand-yellow bg-brand-yellow/10" : "border-line bg-field"}`}>
                    <b className="block text-white text-sm">{DECK_LABEL_FULL[f]}</b>
                    <span className="block text-xs text-gray-400">{f === "THREE_ON_THREE_PLUS_ONE" ? "3 principais e 1 reserva." : DECK_DESCRIPTION[f]}</span>
                  </button>
                ))}
              </fieldset>
            </div>
          ) : (
            <div className="grid gap-3">
              <p className="text-sm font-bold" aria-live="polite" style={{ color: missing ? "#f0a500" : "#22c55e" }}>{counter}</p>
              <p className="text-xs text-gray-400">A ordem aqui é só para organizar — não substitui a ordem de batalha pedida na arbitragem. Um Beyblade pode estar em vários decks.</p>
              {(mainOk.length > 0 || reserveOk) && (
                <ol className="grid gap-1.5" aria-label="Selecionados">
                  {[...mainOk.map((id) => ({ id, role: "MAIN" as const })), ...(reserveOk ? [{ id: reserveOk, role: "RESERVE" as const }] : [])].map(({ id, role }, k) => {
                    const b = beys.find((x) => x.id === id);
                    return (
                      <li key={id} className={`flex items-center gap-2 rounded-lg border px-2 py-1 ${role === "RESERVE" ? "border-[#38BDF8]/60" : "border-brand-yellow/50"}`}>
                        <span className="text-xs font-black w-14 shrink-0 text-gray-300">{role === "RESERVE" ? "RESERVA" : `Bey ${k + 1}`}</span>
                        <span className="flex-1 min-w-0 truncate text-sm text-white">{b?.name ?? "—"}</span>
                        {slots.reserve > 0 && role === "MAIN" && <button type="button" onClick={() => makeReserve(id)} className="min-h-[44px] px-2 text-xs font-bold text-[#38BDF8]">Tornar reserva</button>}
                        <button type="button" onClick={() => toggle(id)} aria-label={`Remover ${b?.name ?? ""}`} className="min-h-[44px] min-w-[44px] text-gray-400">✕</button>
                      </li>
                    );
                  })}
                </ol>
              )}
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar Beyblade ou peça" aria-label="Buscar Beyblade" className="min-h-[44px] rounded-lg bg-field border border-line px-3 text-white" />
              <ul className="grid gap-1.5">
                {filtered.map((b) => {
                  const sel = mainOk.includes(b.id) || reserveOk === b.id;
                  const full = !sel && mainOk.length >= slots.main && (!slots.reserve || !!reserveOk) && slots.main > 1;
                  return (
                    <li key={b.id}>
                      <button type="button" onClick={() => toggle(b.id)} aria-pressed={sel} disabled={full}
                        className={`w-full min-h-[52px] text-left rounded-lg border px-3 py-2 disabled:opacity-40 ${sel ? "border-brand-yellow bg-brand-yellow/10" : "border-line bg-field"}`}>
                        <span className="flex items-center gap-2">
                          <span aria-hidden="true" className={`w-4 h-4 rounded-full border-2 shrink-0 ${sel ? "border-brand-yellow bg-brand-yellow" : "border-gray-600"}`} />
                          <span className="min-w-0 flex-1">
                            <b className={`block text-sm truncate ${sel ? "text-brand-yellow" : "text-white"}`}>{b.name}{reserveOk === b.id ? " · reserva" : ""}</b>
                            <span className="flex items-center gap-1.5 min-w-0">{b.beyLine && <LineBadge line={b.beyLine} />}<span className="text-xs text-gray-400 truncate">{comboParts(b)}</span></span>
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
                {!filtered.length && <li className="text-sm text-gray-400 text-center py-3">Nenhum Beyblade encontrado.</li>}
              </ul>
            </div>
          )}
          {err && <p role="alert" className="mt-3 rounded-lg border border-red-700 bg-red-900/30 px-3 py-2 text-sm text-red-200">{err}</p>}
        </div>
        <div className="p-4 border-t border-line grid gap-1.5">
          {step === 1 ? (
            <button type="button" onClick={() => setStep(2)} disabled={!cleanName} className="min-h-[48px] rounded-xl bg-brand-yellow text-black font-black disabled:opacity-40">{cleanName ? "Escolher Beyblades →" : "Dê um nome ao deck"}</button>
          ) : (
            <>
              <button type="button" onClick={save} disabled={!!missing || saving} className="min-h-[48px] rounded-xl bg-brand-yellow text-black font-black disabled:opacity-40">{saving ? "Salvando…" : missing ?? "Salvar deck"}</button>
              <button type="button" onClick={() => setStep(1)} className="min-h-[44px] rounded-xl border border-line text-gray-200 font-bold">← Nome e formato</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
