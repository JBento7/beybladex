export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { denyOutsideCommunity } from "@/lib/communityScope";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/observability";

// ORGANIZER-only: duplicate a tournament as a TEST event — same settings, same
// players, no results. Lets you rehearse the whole flow (start, Swiss rounds and
// byes, PRONTOS, countdown, knockout, ranking) against a realistic field without
// touching the real event or the global ranking.
//
// Deliberately NOT copied: matches, sets, points, placements and ranking points.
// The clone starts clean in REGISTRATION so it can be started for real.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  { const denied = await denyOutsideCommunity(session, { tournamentId: params.id }); if (denied) return denied; }
  if (!session || session.user.role !== "ORGANIZER") {
    return NextResponse.json({ error: "Não autorizado" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const customName = typeof body?.name === "string" && body.name.trim() ? body.name.trim() : null;

  try {
    const src = await prisma.tournament.findUnique({
      where: { id: params.id },
      include: {
        participants: {
          where: { approved: { not: false } },
          select: { userId: true, beyblade1: true, beyblade2: true, beyblade3: true, beyblade4: true, deckSnapshot: true, deckSnapshotAt: true, deckSource: true, deckSourceId: true, deckSourceVersion: true },
        },
        judges: { select: { userId: true } },
      },
    });
    if (!src) return NextResponse.json({ error: "Torneio não encontrado" }, { status: 404 });
    if (src.participants.length < 2) {
      return NextResponse.json({ error: "O torneio de origem tem menos de 2 participantes aprovados." }, { status: 400 });
    }

    const clone = await prisma.tournament.create({
      data: {
        name: customName ?? `[TESTE] ${src.name}`,
        description: src.description,
        format: src.format,
        // A test event: never official, never counted in the global ranking.
        isTest: true,
        isOfficial: false,
        // Same league and ranking scope, so the rehearsal runs on the right
        // telões and its community-scoped admins can manage it.
        communitySlug: src.communitySlug,
        isPartnership: src.isPartnership,
        // Kept so the rehearsal shows the real (doubled) ranking points.
        doubleRankingPoints: src.doubleRankingPoints,
        status: "REGISTRATION",
        organizerId: session.user.id,
        maxParticipants: src.maxParticipants,
        startDate: src.startDate,
        deckType: src.deckType,
        arenas: src.arenas,
        setsToWin: src.setsToWin,
        pointsToWinSet: src.pointsToWinSet,
        qualifiers: src.qualifiers,
        // Single day; the knockout rules ("day2" columns) are kept as they are.
        isMultiDay: false,
        day2Date: null,
        day2SetsToWin: src.day2SetsToWin,
        day2PointsToWinSet: src.day2PointsToWinSet,
        location: src.location,
        venueName: src.venueName,
        address: src.address,
        regulation: src.regulation,
        prize: src.prize,
        // No entry fee on a test event, so registrations don't need approval.
        entryFee: null,
      },
      select: { id: true, name: true },
    });

    // Same field, approved and with a clean slate (no points, no placement).
    await prisma.tournamentParticipant.createMany({
      data: src.participants.map((p) => ({
        tournamentId: clone.id,
        userId: p.userId,
        beyblade1: p.beyblade1,
        beyblade2: p.beyblade2,
        beyblade3: p.beyblade3,
        // 3on3 + 1 reserva: the same 4 and the snapshot "as registered".
        beyblade4: p.beyblade4,
        deckSnapshot: p.deckSnapshot ?? undefined,
        deckSnapshotAt: p.deckSnapshotAt,
        deckSource: p.deckSource, deckSourceId: p.deckSourceId, deckSourceVersion: p.deckSourceVersion,
        approved: true,
      })),
      skipDuplicates: true,
    });

    // Keep the same judges so judging permissions behave like the real event.
    if (src.judges.length) {
      await prisma.tournamentJudge.createMany({
        data: src.judges.map((j) => ({ tournamentId: clone.id, userId: j.userId })),
        skipDuplicates: true,
      });
    }

    return NextResponse.json({
      ok: true,
      id: clone.id,
      name: clone.name,
      participants: src.participants.length,
      judges: src.judges.length,
      arenas: src.arenas ?? 1,
      qualifiers: src.qualifiers,
    });
  } catch (err) {
    console.error("[clone-as-test]", err);
    return errorResponse("/api/admin/tournaments/[id]/clone-as-test", err, "Erro ao duplicar. Tente novamente.");
  }
}
