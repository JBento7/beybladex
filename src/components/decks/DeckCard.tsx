"use client";

// One saved deck (docs/DECKS.md): name, format, Beyblades with picture and
// parts, the reserve, the featured tag and whether it is ready to use.
// Shared by "Meus decks" (profile) and the tournament registration.

import type { ReactNode } from "react";
import { LineBadge } from "@/components/LineBadge";
import { DECK_LABEL_SHORT, parseDeckType, type DeckBey, type DeckCheck, type DeckStatus, type SavedItem } from "@/lib/deckFormat";

export type DeckViewClient = {
  id: string; name: string; format: string; version: number; updatedAt: string;
  items: (SavedItem & { img?: string | null })[]; status: DeckStatus; featured: boolean; fingerprint: string; compat?: DeckCheck;
};

export function comboParts(b: DeckBey | null | undefined): string {
  if (!b) return "";
  const cx = b.beyLine === "CX" || b.beyLine === "CX_EXPAND";
  return (cx ? [b.lockChip, b.metalBlade, b.assistBlade, b.overBlade, b.ratchet, b.bit] : [b.blade, b.ratchet, b.bit]).filter(Boolean).join(" / ");
}

export function DeckItems({ items, compact = false }: { items: DeckViewClient["items"]; compact?: boolean }) {
  const ordered = [...items].sort((a, b) => (a.role === b.role ? a.position - b.position : a.role === "MAIN" ? -1 : 1));
  return (
    <ul className="grid gap-1.5">
      {ordered.map((i, k) => {
        const gone = !i.beybladeId || i.bey === null;
        return (
          <li key={`${i.beybladeId ?? "x"}-${k}`} className={`flex items-center gap-2.5 rounded-lg border px-2 py-1.5 ${i.role === "RESERVE" ? "border-[#38BDF8]/50 bg-[#38BDF8]/5" : "border-line bg-field"} ${gone ? "opacity-70" : ""}`}>
            <span className="w-10 h-10 shrink-0 rounded-md bg-black/40 grid place-items-center overflow-hidden">
              {i.img ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={i.img} alt="" className="max-w-full max-h-full object-contain" loading="lazy" />
              ) : <span aria-hidden="true" className="text-gray-600 text-lg">◎</span>}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 min-w-0">
                <b className={`text-sm truncate ${gone ? "text-amber-200 line-through" : "text-white"}`}>{i.label}</b>
                {i.role === "RESERVE" && <span className="shrink-0 text-[10px] font-black px-1.5 py-0.5 rounded bg-[#38BDF8] text-black">RESERVA</span>}
              </span>
              {gone ? <span className="block text-[11px] text-amber-200">Excluído do cadastro</span> : !compact && (
                <span className="flex items-center gap-1.5 min-w-0 mt-0.5">
                  {i.bey?.beyLine && <LineBadge line={i.bey.beyLine} />}
                  <span className="text-[11px] text-gray-400 truncate">{comboParts(i.bey)}</span>
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export default function DeckCard({ deck, children, highlight = false }: { deck: DeckViewClient; children?: ReactNode; highlight?: boolean }) {
  const f = parseDeckType(deck.format);
  return (
    <article className={`rounded-xl border bg-card p-3 flex flex-col gap-2 min-w-0 ${highlight ? "border-brand-yellow/70" : "border-line"}`} aria-label={`Deck ${deck.name}`}>
      <div className="flex items-start gap-2 min-w-0">
        <h3 className="flex-1 min-w-0 text-base font-black text-white break-words">{deck.name}</h3>
        {deck.featured && <span className="shrink-0 text-[10px] font-black bg-brand-yellow text-black px-2 py-0.5 rounded-full tracking-wider">★ DESTAQUE</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
        <span className="px-2 py-0.5 rounded-full border border-line text-gray-200">{f ? DECK_LABEL_SHORT[f] : deck.format}</span>
        {deck.status.ready
          ? <span className="px-2 py-0.5 rounded-full border border-green-500/40 text-green-300">✓ Pronto para usar</span>
          : <span className="px-2 py-0.5 rounded-full border border-amber-500/50 text-amber-200">⚠ Precisa de revisão</span>}
      </div>
      {!deck.status.ready && <p className="text-xs text-amber-200">{deck.status.issue}</p>}
      <DeckItems items={deck.items} />
      {children}
    </article>
  );
}
