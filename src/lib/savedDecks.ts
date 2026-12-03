// Saved decks — server side (docs/DECKS.md). Every read/write is scoped to
// the owner: another account's deck is simply "not found". Rules (structure,
// status, compatibility, fingerprint) live in lib/deckFormat.
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { DECK_BEY_SELECT } from "./deckRegistration";
import { deckCompatibility, deckFingerprint, savedDeckStatus, type DeckBey, type DeckCheck, type DeckRole, type DeckStatus, type SavedItem } from "./deckFormat";

export const DECK_INCLUDE = {
  items: { orderBy: { position: "asc" }, include: { beyblade: { select: DECK_BEY_SELECT } } },
} satisfies Prisma.SavedDeckInclude;
type DeckRow = Prisma.SavedDeckGetPayload<{ include: typeof DECK_INCLUDE }>;

export type DeckView = {
  id: string; name: string; format: string; version: number; updatedAt: string;
  items: (SavedItem & { img?: string | null })[]; status: DeckStatus; featured: boolean; fingerprint: string;
  compat?: DeckCheck;
};

export function itemsOf(d: DeckRow): SavedItem[] {
  return d.items.map((i) => ({
    beybladeId: i.beybladeId, role: (i.role === "RESERVE" ? "RESERVE" : "MAIN") as DeckRole, position: i.position, label: i.beyblade?.name ?? i.label,
    bey: i.beybladeId ? ((i.beyblade as DeckBey | null) ?? null) : null,
  }));
}

export function toView(d: DeckRow, featuredId: string | null, tournament?: { deckType: string; official: boolean }): DeckView {
  const items = itemsOf(d);
  return {
    id: d.id, name: d.name, format: d.format, version: d.version, updatedAt: d.updatedAt.toISOString(),
    items, status: savedDeckStatus(d.format, items), featured: d.id === featuredId, fingerprint: deckFingerprint(d.version, items),
    ...(tournament ? { compat: deckCompatibility({ format: d.format, items }, tournament) } : {}),
  };
}

export async function loadOwnDeck(userId: string, id: string) {
  if (!userId || !id) return null;
  return prisma.savedDeck.findFirst({ where: { id, userId }, include: DECK_INCLUDE });
}

/**
 * Old featured deck (User.featuredBey1..3) → saved deck "Meu deck destaque".
 * Idempotent (deterministic id `feat_<user>`, items skip duplicates, the user
 * row is only set while still empty): safe to call on every request. Only
 * Beyblades that still exist and belong to the player are copied; the format
 * comes from how many slots were filled, so a deleted or repeated Beyblade
 * leaves it "precisa de revisão" — never a ready deck made up.
 */
export async function ensureLegacyFeatured(userId: string): Promise<void> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { featuredDeckId: true, featuredBey1: true, featuredBey2: true, featuredBey3: true } });
  if (!u || u.featuredDeckId) return;
  const slots = [u.featuredBey1, u.featuredBey2, u.featuredBey3].filter((x): x is string => !!x);
  if (!slots.length) return;
  const owned = await prisma.beyblade.findMany({ where: { id: { in: slots }, userId }, select: { id: true, name: true } });
  if (!owned.length) return;
  const id = `feat_${userId}`;
  await prisma.$transaction(async (tx) => {
    const exists = await tx.savedDeck.findUnique({ where: { id }, select: { id: true } });
    if (exists) { await tx.user.updateMany({ where: { id: userId, featuredDeckId: null }, data: { featuredDeckId: id } }); return; }
    if (!exists) await tx.savedDeck.create({ data: { id, userId, name: "Meu deck destaque", format: slots.length === 1 ? "SOLO" : "THREE_ON_THREE" } });
    await tx.savedDeckItem.createMany({
      data: slots.map((bid, i) => ({ bid, i })).filter(({ bid }) => owned.some((o) => o.id === bid)).map(({ bid, i }) => ({ id: `${id}_${i + 1}`, deckId: id, beybladeId: bid, label: owned.find((o) => o.id === bid)!.name, position: i, role: "MAIN" })),
      skipDuplicates: true,
    });
    await tx.user.updateMany({ where: { id: userId, featuredDeckId: null }, data: { featuredDeckId: id } });
  });
}

export const DECK_PAGE = 20;
export async function listOwnDecks(userId: string, opts: { cursor?: string | null; tournament?: { deckType: string; official: boolean } } = {}) {
  await ensureLegacyFeatured(userId);
  const [user, rows] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { featuredDeckId: true } }),
    prisma.savedDeck.findMany({
      where: { userId }, include: DECK_INCLUDE, orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: DECK_PAGE + 1, ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
    }),
  ]);
  const featuredId = user?.featuredDeckId ?? null;
  const page = rows.slice(0, DECK_PAGE).map((d) => toView(d, featuredId, opts.tournament));
  await attachImages(page);
  // the featured deck first on the first page
  if (!opts.cursor) page.sort((a, b) => Number(b.featured) - Number(a.featured));
  return { decks: page, nextCursor: rows.length > DECK_PAGE ? rows[DECK_PAGE - 1].id : null, featuredId };
}

/** Blade picture of each Beyblade (same parts catalog the profile uses); null when unknown. */
export async function attachImages(decks: DeckView[]): Promise<void> {
  const names = new Set<string>();
  for (const d of decks) for (const i of d.items) { const n = i.bey?.metalBlade || i.bey?.blade; if (n) names.add(n); }
  if (!names.size) return;
  const parts = await prisma.beyPart.findMany({ where: { name: { in: [...names] }, category: { in: ["BLADE", "MAIN_BLADE"] }, imageUrl: { not: null } }, select: { name: true, imageUrl: true } });
  const img = new Map(parts.map((p) => [p.name, p.imageUrl]));
  for (const d of decks) for (const i of d.items) i.img = img.get(i.bey?.metalBlade || i.bey?.blade || "") ?? null;
}
