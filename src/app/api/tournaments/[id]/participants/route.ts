export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { denyOutsideCommunity } from "@/lib/communityScope";
import { prisma } from "@/lib/prisma";
import { randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { ADMIN_SOURCE, DECK_BEY_SELECT, deckColumns, prepareDeck } from "@/lib/deckRegistration";
import type { DeckBey } from "@/lib/deckFormat";
import { hasMatchTrio, registeredDeckSize, registeredIds, registrationComplete } from "@/lib/deckFormat";
import { auditAdminAction } from "@/lib/adminAudit";

// POST — admin adds a registered player OR a guest to a tournament
// Registered: { userId, beybladeIds?: string[] }
// Guest:      { guestName, guestBeyblades?: string[] }
//
// Guests are stored as "shadow users" (isGuest=true) so that matches,
// scoring and standings — which all reference real user IDs — work
// unchanged. Their beyblades are created as real Beyblade records.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions);
    { const denied = await denyOutsideCommunity(session, { tournamentId: params.id }); if (denied) return denied; }
    if (!session || session.user.role !== "ORGANIZER") {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    let body: {
      userId?: string;
      beybladeIds?: string[];
      guestName?: string;
      guestBeyblades?: string[];
    } = {};
    try { body = await req.json(); } catch { /* empty body */ }

    const isGuest = !body.userId && !!body.guestName?.trim();

    const tournament = await prisma.tournament.findUnique({
      where: { id: params.id },
      include: { _count: { select: { participants: true } } },
    });
    if (!tournament) return NextResponse.json({ error: "Torneio não encontrado" }, { status: 404 });
    if (tournament.status === "FINISHED") {
      return NextResponse.json({ error: "Torneio já finalizado" }, { status: 400 });
    }
    if (tournament.status === "IN_PROGRESS" && tournament.isOfficial) {
      return NextResponse.json(
        { error: "Não é possível adicionar participantes após o início de um torneio oficial." },
        { status: 400 }
      );
    }
    if (tournament.maxParticipants && tournament._count.participants >= tournament.maxParticipants) {
      return NextResponse.json({ error: "Torneio está cheio" }, { status: 400 });
    }

    // ── GUEST PATH ──────────────────────────────────────────────────────────
    if (isGuest) {
      const guestName = body.guestName!.trim();
      const guestBeyblades = Array.isArray(body.guestBeyblades)
        ? body.guestBeyblades.map((s) => s.trim()).filter(Boolean)
        : [];

      const required = registeredDeckSize(tournament.deckType);
      if (guestBeyblades.length > 0 && guestBeyblades.length !== required) {
        return NextResponse.json(
          { error: `Informe exatamente ${required} beyblade(s) para o convidado ou deixe em branco.` },
          { status: 400 }
        );
      }

      const participant = await prisma.$transaction(async (tx) => {
        // Create the shadow user
        const shadowUser = await tx.user.create({
          data: {
            name: guestName,
            email: `guest_${randomBytes(12).toString("hex")}@guest.local`,
            password: randomBytes(24).toString("hex"),
            isGuest: true,
          },
        });

        // Create their beyblades as real records (so per-beyblade stats work)
        const createdBeys = [];
        for (const name of guestBeyblades) {
          createdBeys.push(await tx.beyblade.create({ data: { userId: shadowUser.id, name } }));
        }

        return tx.tournamentParticipant.create({
          data: {
            tournamentId: params.id,
            userId: shadowUser.id,
            ...(createdBeys.length ? deckColumns(createdBeys) : {}),
            ...ADMIN_SOURCE,
          },
          include: { user: { select: { id: true, name: true, isGuest: true } } },
        });
      });

      return NextResponse.json(participant, { status: 201 });
    }

    // ── REGISTERED USER PATH ────────────────────────────────────────────────
    const { userId, beybladeIds = [] } = body;
    if (!userId) return NextResponse.json({ error: "userId ou guestName é obrigatório" }, { status: 400 });

    const [user, existing] = await Promise.all([
      prisma.user.findFirst({ where: { id: userId, deleted: false }, select: { id: true } }),
      prisma.tournamentParticipant.findUnique({
        where: { tournamentId_userId: { tournamentId: params.id, userId } },
      }),
    ]);

    if (!user) return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 });
    if (existing) return NextResponse.json({ error: "Jogador já inscrito" }, { status: 409 });
    // 3on3 + 1 reserva: no deck yet (completed later) or exactly 4 owned,
    // distinct, with a valid trio in official events (lib/deckFormat). Other
    // formats keep accepting a partial deck, as before.
    let deckData: Record<string, unknown> = {};
    if (hasMatchTrio(tournament.deckType)) {
      const deck = await prepareDeck({ deckType: tournament.deckType, official: tournament.isOfficial, ownerId: userId, ids: beybladeIds, allowEmpty: true });
      if (!deck.ok) return NextResponse.json({ error: deck.error, duplicateParts: deck.duplicateParts }, { status: deck.status });
      deckData = { ...(deck.columns ?? {}), ...ADMIN_SOURCE };
    } else {
      const ids = Array.isArray(beybladeIds) ? beybladeIds.filter(Boolean) : [];
      const owned = ids.length > 0 ? await prisma.beyblade.findMany({ where: { id: { in: ids }, userId }, select: DECK_BEY_SELECT }) : [];
      if (ids.length > 0 && owned.length !== ids.length) {
        return NextResponse.json({ error: "Algumas beyblades não pertencem ao jogador" }, { status: 400 });
      }
      // same copy of the composition as a player's own registration (a partial deck is still allowed here)
      deckData = ids.length ? { ...deckColumns(ids.map((id) => owned.find((b) => b.id === id)!) as DeckBey[]), ...ADMIN_SOURCE } : { ...ADMIN_SOURCE };
    }

    const participant = await prisma.tournamentParticipant.create({
      data: {
        tournamentId: params.id,
        userId,
        ...deckData,
      },
      include: { user: { select: { id: true, name: true, isGuest: true } } },
    });

    return NextResponse.json(participant, { status: 201 });
  } catch (err) {
    console.error("[participants POST]", err);
    return NextResponse.json({ error: "Erro no servidor" }, { status: 500 });
  }
}

// PATCH — admin edits a participant.
// Combos:  { userId, beybladeIds?: string[] } / { userId, guestBeyblades?: string[] }
//          — only while the tournament is in REGISTRATION (combos lock once it starts).
// Status flags: { userId, hasPaid?: boolean, beybladeInspected?: boolean }
//          — payment/inspection checkboxes, editable any time before FINISHED.
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions);
    { const denied = await denyOutsideCommunity(session, { tournamentId: params.id }); if (denied) return denied; }
    if (!session || session.user.role !== "ORGANIZER") {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    let body: {
      userId?: string;
      beybladeIds?: string[];
      guestBeyblades?: string[];
      hasPaid?: boolean;
      beybladeInspected?: boolean;
      approved?: boolean;
      reason?: string;
    } = {};
    try { body = await req.json(); } catch { /* empty body */ }

    const { userId } = body;
    if (!userId) return NextResponse.json({ error: "userId é obrigatório" }, { status: 400 });

    const tournament = await prisma.tournament.findUnique({ where: { id: params.id } });
    if (!tournament) return NextResponse.json({ error: "Torneio não encontrado" }, { status: 404 });
    if (tournament.status === "FINISHED") {
      return NextResponse.json({ error: "Torneio já finalizado" }, { status: 400 });
    }

    // ── STATUS FLAGS PATH (payment / inspection / approval) ──────────────────
    if (typeof body.hasPaid === "boolean" || typeof body.beybladeInspected === "boolean" || typeof body.approved === "boolean") {
      const participant = await prisma.tournamentParticipant.findUnique({
        where: { tournamentId_userId: { tournamentId: params.id, userId } },
      });
      if (!participant) {
        return NextResponse.json({ error: "Participante não encontrado" }, { status: 404 });
      }

      // 3on3 + 1 reserva: an incomplete deck (≠ 4) can't be marked inspected
      // or approved as complete.
      if (hasMatchTrio(tournament.deckType) && (body.beybladeInspected === true || body.approved === true) && !registrationComplete(tournament.deckType, participant)) {
        return NextResponse.json({ error: `Deck incompleto: ${registeredIds(participant).length} de 4 Beyblades. Complete o deck antes de inspecionar ou aprovar.` }, { status: 400 });
      }
      const data: { hasPaid?: boolean; beybladeInspected?: boolean; approved?: boolean } = {};
      if (typeof body.hasPaid === "boolean") data.hasPaid = body.hasPaid;
      if (typeof body.beybladeInspected === "boolean") data.beybladeInspected = body.beybladeInspected;
      if (typeof body.approved === "boolean") {
        data.approved = body.approved;
        // Approving a paid registration implies the payment was confirmed.
        if (body.approved) data.hasPaid = true;
      }

      const updated = await prisma.tournamentParticipant.update({
        where: { id: participant.id },
        data,
      });

      return NextResponse.json(updated);
    }

    // ── COMBO EDIT PATH ──────────────────────────────────────────────────────
    if (tournament.status !== "REGISTRATION") {
      return NextResponse.json(
        { error: "As beyblades só podem ser editadas enquanto o torneio está em inscrições." },
        { status: 400 }
      );
    }

    const [participant, user] = await Promise.all([
      prisma.tournamentParticipant.findUnique({
        where: { tournamentId_userId: { tournamentId: params.id, userId } },
      }),
      prisma.user.findUnique({ where: { id: userId }, select: { id: true, isGuest: true } }),
    ]);
    if (!participant || !user) {
      return NextResponse.json({ error: "Participante não encontrado" }, { status: 404 });
    }

    // ── GUEST PATH ──────────────────────────────────────────────────────────
    if (user.isGuest) {
      const guestBeyblades = Array.isArray(body.guestBeyblades)
        ? body.guestBeyblades.map((s) => s.trim()).filter(Boolean)
        : [];

      const required = registeredDeckSize(tournament.deckType);
      if (guestBeyblades.length > 0 && guestBeyblades.length !== required) {
        return NextResponse.json(
          { error: `Informe exatamente ${required} beyblade(s) para o convidado ou deixe em branco.` },
          { status: 400 }
        );
      }

      const oldIds = registeredIds(participant);

      const updated = await prisma.$transaction(async (tx) => {
        const createdBeys = [];
        for (const name of guestBeyblades) {
          createdBeys.push(await tx.beyblade.create({ data: { userId, name } }));
        }

        const result = await tx.tournamentParticipant.update({
          where: { id: participant.id },
          data: createdBeys.length ? deckColumns(createdBeys) : { beyblade1: null, beyblade2: null, beyblade3: null, beyblade4: null, deckSnapshot: Prisma.DbNull, deckSnapshotAt: null },
        });

        if (oldIds.length > 0) {
          await tx.matchPoint.updateMany({ where: { beybladeId: { in: oldIds } }, data: { beybladeId: null } });
          await tx.beyblade.deleteMany({ where: { id: { in: oldIds } } });
        }

        return result;
      });

      return NextResponse.json(updated);
    }

    // ── REGISTERED USER PATH ────────────────────────────────────────────────
    if (hasMatchTrio(tournament.deckType)) {
      // Organization correcting a 4-Beyblade deck: permission (ORGANIZER in
      // scope, checked above), mandatory reason, before/after in the audit.
      // Only during registration, so no match trio exists yet to revalidate.
      const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
      if (!reason) return NextResponse.json({ error: "Informe o motivo da correção do deck." }, { status: 400 });
      const deck = await prepareDeck({ deckType: tournament.deckType, official: tournament.isOfficial, ownerId: userId, ids: body.beybladeIds, allowEmpty: true });
      if (!deck.ok) return NextResponse.json({ error: deck.error, duplicateParts: deck.duplicateParts }, { status: deck.status });
      const before = registeredIds(participant);
      const cols = deck.columns ?? { beyblade1: null, beyblade2: null, beyblade3: null, beyblade4: null, deckSnapshot: Prisma.DbNull, deckSnapshotAt: null };
      const after = deck.columns ? registeredIds(deck.columns) : [];
      const updated = await prisma.tournamentParticipant.update({
        where: { id: participant.id },
        data: { ...cols, ...ADMIN_SOURCE, ...(before.join() !== after.join() ? { beybladeInspected: false } : {}) },
      });
      await auditAdminAction({ kind: "DECK_CORRECTION", session, tournamentId: params.id, reason, before: { userId, beyblades: before }, after: { userId, beyblades: after } });
      return NextResponse.json(updated);
    }

    const ids = Array.isArray(body.beybladeIds) ? body.beybladeIds.filter(Boolean) : [];

    if (new Set(ids).size !== ids.length) {
      return NextResponse.json({ error: "Não é possível selecionar o mesmo combo mais de uma vez." }, { status: 400 });
    }

    const owned = ids.length > 0
      ? await prisma.beyblade.findMany({ where: { id: { in: ids }, userId }, select: DECK_BEY_SELECT })
      : [];
    if (owned.length !== ids.length) {
      return NextResponse.json({ error: "Algumas beyblades não pertencem ao jogador" }, { status: 400 });
    }

    // the copy of the composition follows the correction (it used to keep the old snapshot)
    const updated = await prisma.tournamentParticipant.update({
      where: { id: participant.id },
      data: ids.length
        ? { ...deckColumns(ids.map((id) => owned.find((b) => b.id === id)!) as DeckBey[]), ...ADMIN_SOURCE }
        : { beyblade1: null, beyblade2: null, beyblade3: null, beyblade4: null, deckSnapshot: Prisma.DbNull, deckSnapshotAt: null, ...ADMIN_SOURCE },
    });

    return NextResponse.json(updated);
  } catch (err) {
    console.error("[participants PATCH]", err);
    return NextResponse.json({ error: "Erro no servidor" }, { status: 500 });
  }
}

// DELETE — admin removes a player from a tournament (only if no matches played).
// For guests (shadow users) the user record and their beyblades are cleaned up.
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await getServerSession(authOptions);
    { const denied = await denyOutsideCommunity(session, { tournamentId: params.id }); if (denied) return denied; }
    if (!session || session.user.role !== "ORGANIZER") {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    let body: { userId?: string } = {};
    try { body = await req.json(); } catch { /* empty body */ }

    const { userId } = body;
    if (!userId) return NextResponse.json({ error: "userId é obrigatório" }, { status: 400 });

    const playedMatches = await prisma.match.count({
      where: {
        tournamentId: params.id,
        status: { not: "PENDING" },
        OR: [{ player1Id: userId }, { player2Id: userId }],
      },
    });
    if (playedMatches > 0) {
      return NextResponse.json(
        { error: "Não é possível remover um jogador que já disputou partidas." },
        { status: 400 }
      );
    }

    await prisma.tournamentParticipant.deleteMany({
      where: { tournamentId: params.id, userId },
    });

    // Clean up shadow guest user if it's no longer used anywhere
    const guest = await prisma.user.findFirst({
      where: { id: userId, isGuest: true },
      select: { id: true },
    });
    if (guest) {
      const stillParticipating = await prisma.tournamentParticipant.count({
        where: { userId },
      });
      if (stillParticipating === 0) {
        await prisma.matchPoint.deleteMany({ where: { userId } });
        await prisma.beyblade.deleteMany({ where: { userId } });
        await prisma.user.delete({ where: { id: userId } });
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[participants DELETE]", err);
    return NextResponse.json({ error: "Erro no servidor" }, { status: 500 });
  }
}
