export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { loadOwnDeck } from "@/lib/savedDecks";

/** PUT { deckId | null } — the featured deck (at most one; shown on the public profile). */
export async function PUT(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { deckId?: unknown } | null;
  const deckId = typeof body?.deckId === "string" ? body.deckId : null;
  if (deckId && !(await loadOwnDeck(session.user.id, deckId))) return NextResponse.json({ error: "Deck não encontrado" }, { status: 404 });
  // the old featured columns are superseded by the saved deck: cleared so the
  // legacy migration never resurrects a deck the player replaced
  await prisma.user.update({ where: { id: session.user.id }, data: { featuredDeckId: deckId, featuredBey1: null, featuredBey2: null, featuredBey3: null } });
  return NextResponse.json({ ok: true, featuredDeckId: deckId });
}
