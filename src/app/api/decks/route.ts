export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { DECK_INCLUDE, listOwnDecks, toView } from "@/lib/savedDecks";
import { parseDeckWrite } from "@/lib/savedDeckWrite";

// GET  /api/decks[?cursor=…][&tournamentId=…] — the player's own decks (paged);
//      with tournamentId, each deck says if it fits that event (and why not).
// POST /api/decks — create { name, format, items: [{ beybladeId, role }] }.
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  let tournament: { deckType: string; official: boolean } | undefined;
  const tid = sp.get("tournamentId");
  if (tid) {
    const t = await prisma.tournament.findUnique({ where: { id: tid }, select: { deckType: true, isOfficial: true } });
    if (!t) return NextResponse.json({ error: "Torneio não encontrado" }, { status: 404 });
    tournament = { deckType: t.deckType, official: t.isOfficial };
  }
  return NextResponse.json(await listOwnDecks(session.user.id, { cursor: sp.get("cursor"), tournament }));
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const parsed = await parseDeckWrite(session.user.id, await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const d = parsed.data;
  const deck = await prisma.savedDeck.create({
    data: { userId: session.user.id, name: d.name, format: d.format, items: { create: d.items } },
    include: DECK_INCLUDE,
  });
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { featuredDeckId: true } });
  return NextResponse.json(toView(deck, user?.featuredDeckId ?? null), { status: 201 });
}
