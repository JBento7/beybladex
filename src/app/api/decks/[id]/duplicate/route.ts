export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { DECK_INCLUDE, loadOwnDeck, toView } from "@/lib/savedDecks";
import { DECK_NAME_MAX } from "@/lib/deckFormat";

/** "Duplicar": a new deck with the same Beyblades (deleted ones stay out — the copy then needs review too). */
export async function POST(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const src = await loadOwnDeck(session.user.id, id);
  if (!src) return NextResponse.json({ error: "Deck não encontrado" }, { status: 404 });
  const name = `Cópia de ${src.name}`.slice(0, DECK_NAME_MAX);
  const copy = await prisma.savedDeck.create({
    data: {
      userId: session.user.id, name, format: src.format,
      items: { create: src.items.filter((i) => i.beybladeId).map((i) => ({ beybladeId: i.beybladeId, label: i.beyblade?.name ?? i.label, position: i.position, role: i.role })) },
    },
    include: DECK_INCLUDE,
  });
  return NextResponse.json(toView(copy, null), { status: 201 });
}
