export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { DECK_INCLUDE, loadOwnDeck, toView } from "@/lib/savedDecks";
import { parseDeckWrite } from "@/lib/savedDeckWrite";

// One saved deck of the signed-in player. Another account's id → 404 (never
// "forbidden", so ids reveal nothing). Edits need the version being edited.
type P = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, props: P) {
  const { id } = await props.params;
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const deck = await loadOwnDeck(session.user.id, id);
  if (!deck) return NextResponse.json({ error: "Deck não encontrado" }, { status: 404 });
  const u = await prisma.user.findUnique({ where: { id: session.user.id }, select: { featuredDeckId: true } });
  return NextResponse.json(toView(deck, u?.featuredDeckId ?? null));
}

export async function PATCH(req: NextRequest, props: P) {
  const { id } = await props.params;
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const current = await loadOwnDeck(session.user.id, id);
  if (!current) return NextResponse.json({ error: "Deck não encontrado" }, { status: 404 });
  const expected = Number((body as { expectedVersion?: unknown } | null)?.expectedVersion);
  if (Number.isFinite(expected) && expected !== current.version) {
    return NextResponse.json({ error: "Este deck foi alterado em outra tela. Confira a versão atual antes de salvar.", code: "VERSION", deck: toView(current, null) }, { status: 409 });
  }
  const parsed = await parseDeckWrite(session.user.id, body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const d = parsed.data;
  const updated = await prisma.$transaction(async (tx) => {
    // guarded by owner + version: a concurrent edit makes this match nothing
    const n = await tx.savedDeck.updateMany({ where: { id, userId: session.user.id, version: current.version }, data: { name: d.name, format: d.format, version: { increment: 1 } } });
    if (n.count !== 1) return null;
    await tx.savedDeckItem.deleteMany({ where: { deckId: id } });
    await tx.savedDeckItem.createMany({ data: d.items.map((i) => ({ ...i, deckId: id })) });
    return tx.savedDeck.findUnique({ where: { id }, include: DECK_INCLUDE });
  });
  if (!updated) return NextResponse.json({ error: "Este deck foi alterado em outra tela. Recarregue e tente de novo.", code: "VERSION" }, { status: 409 });
  const u = await prisma.user.findUnique({ where: { id: session.user.id }, select: { featuredDeckId: true } });
  return NextResponse.json(toView(updated, u?.featuredDeckId ?? null));
}

/** Removes the deck and its items only — never the Beyblades, never a registration. */
export async function DELETE(_req: NextRequest, props: P) {
  const { id } = await props.params;
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const deck = await loadOwnDeck(session.user.id, id);
  if (!deck) return NextResponse.json({ error: "Deck não encontrado" }, { status: 404 });
  const wasFeatured = await prisma.$transaction(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: session.user.id }, select: { featuredDeckId: true } });
    const feat = u?.featuredDeckId === id;
    // the old featured columns were already copied into a saved deck: clear
    // them so the legacy migration never brings a deleted deck back
    if (feat) await tx.user.update({ where: { id: session.user.id }, data: { featuredDeckId: null, featuredBey1: null, featuredBey2: null, featuredBey3: null } });
    await tx.savedDeck.delete({ where: { id } });
    return feat;
  });
  return NextResponse.json({ ok: true, wasFeatured });
}
