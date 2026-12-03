// Validation of a deck being saved (server): name, format, structure and
// ownership of every Beyblade. Never trusts the client.
import { prisma } from "./prisma";
import { normalizeDeckName, parseDeckType, validateDeckStructure, type DeckRole, type SavedItemInput } from "./deckFormat";

export type DeckWrite = { name: string; format: string; items: { beybladeId: string; label: string; position: number; role: DeckRole }[] };

export async function parseDeckWrite(userId: string, body: unknown): Promise<{ ok: true; data: DeckWrite } | { ok: false; status: number; error: string }> {
  const b = (body ?? {}) as { name?: unknown; format?: unknown; items?: unknown };
  const name = normalizeDeckName(b.name);
  if (!name) return { ok: false, status: 400, error: "Dê um nome ao deck (1 a 40 caracteres)." };
  const format = parseDeckType(b.format);
  if (!format) return { ok: false, status: 400, error: "Formato de deck inválido." };
  const raw = Array.isArray(b.items) ? b.items : [];
  const items: SavedItemInput[] = raw.map((x) => {
    const o = (x ?? {}) as { beybladeId?: unknown; role?: unknown };
    return { beybladeId: typeof o.beybladeId === "string" && o.beybladeId ? o.beybladeId : null, role: o.role === "RESERVE" ? "RESERVE" : "MAIN" };
  });
  const s = validateDeckStructure(format, items);
  if (!s.ok) return { ok: false, status: 400, error: s.error };
  const ids = items.map((i) => i.beybladeId!) ;
  const owned = await prisma.beyblade.findMany({ where: { id: { in: ids }, userId }, select: { id: true, name: true } });
  if (owned.length !== ids.length) return { ok: false, status: 400, error: "Você só pode usar Beyblades cadastrados na sua conta." };
  return { ok: true, data: { name, format, items: items.map((i, position) => ({ beybladeId: i.beybladeId!, label: owned.find((o) => o.id === i.beybladeId)!.name, position, role: i.role })) } };
}
