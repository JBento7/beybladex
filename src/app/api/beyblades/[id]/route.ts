export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ensureBeyParts } from "@/lib/ensureBeyParts";

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  const beyblade = await prisma.beyblade.findUnique({
    where: { id: params.id },
  });

  if (!beyblade || beyblade.userId !== session.user.id) {
    return NextResponse.json({ error: "Não encontrado" }, { status: 404 });
  }

  const { name, beyLine, blade, ratchet, bit, lockChip, metalBlade, assistBlade, overBlade, hiddenFromCommunity } = await req.json();

  const data: Record<string, unknown> = {};

  if (name !== undefined) {
    if (!name.trim()) {
      return NextResponse.json({ error: "O apelido do combo é obrigatório" }, { status: 400 });
    }
    data.name = name.trim();
    data.beyLine = beyLine || null;
    data.blade = blade?.trim() || null;
    data.ratchet = ratchet?.trim() || null;
    data.bit = bit?.trim() || null;
    data.lockChip = lockChip?.trim() || null;
    data.metalBlade = metalBlade?.trim() || null;
    data.assistBlade = assistBlade?.trim() || null;
    data.overBlade = overBlade?.trim() || null;
  }

  if (hiddenFromCommunity !== undefined) {
    data.hiddenFromCommunity = !!hiddenFromCommunity;
  }

  const updated = await prisma.beyblade.update({
    where: { id: params.id },
    data,
  });

  if (name !== undefined) {
    await ensureBeyParts(beyLine, { blade, ratchet, bit, lockChip, metalBlade, assistBlade, overBlade });
  }

  // Saved decks follow the Beyblade (same record); registrations keep their copy (docs/DECKS.md).
  const decksAffected = await prisma.savedDeckItem.count({ where: { beybladeId: params.id } }).catch(() => 0);
  return NextResponse.json({ ...updated, decksAffected });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  const beyblade = await prisma.beyblade.findUnique({
    where: { id: params.id },
  });

  if (!beyblade || beyblade.userId !== session.user.id) {
    return NextResponse.json({ error: "Não encontrado" }, { status: 404 });
  }

  // Block deletion if this beyblade is registered in any active tournament
  const activeParticipation = await prisma.tournamentParticipant.findFirst({
    where: {
      OR: [
        { beyblade1: params.id },
        { beyblade2: params.id },
        { beyblade3: params.id },
        { beyblade4: params.id },
      ],
      tournament: { status: { in: ["REGISTRATION", "IN_PROGRESS"] } },
    },
    select: { tournament: { select: { name: true } } },
  });
  if (activeParticipation) {
    return NextResponse.json(
      { error: `Este combo está cadastrado no torneio "${activeParticipation.tournament.name}" e não pode ser removido enquanto o torneio estiver ativo.` },
      { status: 400 }
    );
  }

  // Saved decks that used it keep a placeholder (name) and show "Precisa de revisão":
  // nothing is replaced automatically, and past tournaments keep their copy.
  const decksAffected = await prisma.savedDeckItem.count({ where: { beybladeId: params.id } }).catch(() => 0);
  await prisma.beyblade.delete({ where: { id: params.id } });

  return NextResponse.json({ ok: true, decksAffected });
}
