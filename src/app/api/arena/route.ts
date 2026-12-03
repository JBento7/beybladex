export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createHash } from "crypto";
import { arenaIdentity, arenaMatchWhere } from "@/lib/arenaIdentity";
import { withObservability } from "@/lib/observability";
import { usesBattleDeck } from "@/lib/deckFormat";
import { matchPhaseLabel } from "@/lib/matchLabel";
import { latestVersions } from "@/lib/layoutStore";
import { beyPiecesOf, mainBladeName, type BeyLike, type PiecesData } from "@/lib/beyArt";
import { scoreboardSideOf, sideOfPlayer } from "@/lib/matchSides";

// The telão polls this several times a minute per display, but between points
// (and while an arena sits idle) the payload is byte-for-byte identical. Tag
// each response and answer an unchanged one with a bodiless 304, which is the
// difference between re-sending the whole scoreboard and sending nothing.
// `Cache-Control: no-cache` — store it, but always revalidate — is what makes
// the browser send If-None-Match; the client needs no changes, because fetch
// transparently resolves a 304 with the cached body.
function jsonWithEtag(req: NextRequest, payload: unknown) {
  const body = JSON.stringify(payload);
  const etag = `W/"${createHash("sha1").update(body).digest("base64")}"`;
  const headers = { ETag: etag, "Cache-Control": "no-cache" };
  if (req.headers.get("if-none-match") === etag) {
    return new NextResponse(null, { status: 304, headers });
  }
  return new NextResponse(body, {
    status: 200,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

// Small in-memory cache for BeyPart image lookups. The telão polls this endpoint
// constantly and resolves the same part names by case-insensitive match every
// time (a query that can't use an index). Parts/images change rarely, so caching
// the name→imageUrl resolution per server instance for a couple of minutes cuts
// a large number of repeated queries. Trade-off: an edited part image can take
// up to CACHE_TTL_MS to appear on the telão.
const CACHE_TTL_MS = 120_000;
const partImageCache = new Map<string, { url: string | null; at: number }>();
async function lookupPartImage(categories: string[], rawName: string | null): Promise<string | null> {
  if (!rawName) return null;
  const n = rawName.trim();
  if (!n) return null;
  const key = `${categories.join(",")}|${n.toLowerCase()}`;
  const hit = partImageCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.url;
  let url: string | null = null;
  try {
    const part = await prisma.beyPart.findFirst({
      where: {
        category: { in: categories as never },
        imageUrl: { not: null },
        OR: [{ name: { equals: n, mode: "insensitive" } }, { fullName: { equals: n, mode: "insensitive" } }],
      },
      select: { imageUrl: true },
    });
    url = part?.imageUrl ?? null;
  } catch {
    url = null;
  }
  partImageCache.set(key, { url, at: Date.now() });
  return url;
}

// Returns the live scoreboard for one arena. The arena number comes from the
// logged-in arena user's email (arena{N}@lbl.arena); an ORGANIZER may preview
// any arena via ?n=N.
async function getHandler(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const { arena: arenaNum, community } = arenaIdentity(
    session.user.email,
    session.user.role,
    req.nextUrl.searchParams.get("n"),
    req.nextUrl.searchParams.get("c")
  );

  if (!arenaNum || Number.isNaN(arenaNum)) {
    return NextResponse.json({ error: "Arena não identificada", arena: null }, { status: 400 });
  }

  const include = {
    player1: { select: { id: true, name: true, bladerName: true, avatarUrl: true } },
    player2: { select: { id: true, name: true, bladerName: true, avatarUrl: true } },
    tournament: { select: { name: true, setsToWin: true, pointsToWinSet: true, deckType: true, location: true, venueName: true, isTest: true, format: true, swissRounds: true } },
    sets: { orderBy: { setNumber: "asc" as const }, include: { points: { select: { id: true } } } },
  };

  // Match this arena. In a single-arena tournament matches may be arena 1 or
  // (defensively) null, so arena 1 also picks up null-arena matches.
  // Scoped to this arena's community, so LBL and LBM running at the same time
  // never see each other's matches on their telões.
  const arenaWhere = arenaMatchWhere(arenaNum, community);

  // How long a just-finished match remains available as the winner screen. The
  // telão decides how long to SHOW it (5s from when it first sees it); this only
  // has to outlast the poll interval so the display never misses it.
  const FINISHED_WINDOW_MS = 9000;

  // Upcoming matches for this arena, in play order.
  async function loadQueue() {
    try {
      const ups = await prisma.match.findMany({
        where: { ...arenaWhere, status: "PENDING", tournament: { status: "IN_PROGRESS" } },
        orderBy: [{ round: "asc" }, { slot: "asc" }, { bracketPos: "asc" }, { createdAt: "asc" }],
        take: 12,
        select: {
          id: true,
          player1Id: true,
          player2Id: true,
          round: true,
          judgeId: true,
          isThirdPlace: true,
          tournament: { select: { format: true, swissRounds: true } },
          player1: { select: { name: true, bladerName: true, avatarUrl: true } },
          player2: { select: { name: true, bladerName: true, avatarUrl: true } },
        },
      });
      return ups
        .filter((m) => m.player1Id !== m.player2Id)
        .map((m) => ({
          id: m.id,
          round: m.round,
          phase: matchPhaseLabel({ format: m.tournament.format, round: m.round, swissRounds: m.tournament.swissRounds, isThirdPlace: m.isThirdPlace }),
          // What the telão can honestly say about it: a judge is assigned
          // (waiting to be called) or not yet.
          waiting: m.judgeId ? "Aguardando chamada" : "Aguardando juiz",
          player1: m.player1.bladerName || m.player1.name,
          player2: m.player2.bladerName || m.player2.name,
          p1Avatar: m.player1.avatarUrl ?? null,
          p2Avatar: m.player2.avatarUrl ?? null,
        }));
    } catch {
      return [];
    }
  }
  // A match only shows while a judge keeps the scoreboard open (heartbeat every
  // 3s). If no heartbeat lands within this window, the arena goes to "aguardando".
  const ONAIR_WINDOW_MS = 25000;
  const onAirSince = new Date(Date.now() - ONAIR_WINDOW_MS);

  // Fetch every candidate for this arena in ONE round trip and choose in JS.
  // This used to walk 3 statuses × 2 tournament tiers with a separate query
  // each, so landing on a just-finished match cost four sequential round trips
  // (each carrying the full include) before the winner screen could be built —
  // which is exactly the transition where latency is most visible.
  async function loadCandidates() {
    const recentlyFinished = new Date(Date.now() - FINISHED_WINDOW_MS);
    try {
      return await prisma.match.findMany({
        where: {
          ...arenaWhere,
          OR: [
            { status: "IN_PROGRESS", onAirAt: { gte: onAirSince } },
            { status: "PENDING", onAirAt: { gte: onAirSince } },
            { status: "FINISHED", updatedAt: { gte: recentlyFinished } },
          ],
        },
        include,
        take: 24,
      });
    } catch {
      // onAirAt/updatedAt may be missing pre-migration — degrade gracefully.
      return prisma.match.findMany({ where: arenaWhere, include, take: 24 });
    }
  }
  const candidates = (await loadCandidates()).filter((m) => m.player1Id !== m.player2Id);
  type MatchRow = (typeof candidates)[number] | null;

  // Preference: live in-progress → just-finished (winner screen) → next pending;
  // and within each, a real tournament before a test one.
  const byStatus = (status: "IN_PROGRESS" | "FINISHED" | "PENDING") => {
    const rows = candidates.filter((m) => m.status === status);
    rows.sort((a, b) =>
      status === "PENDING"
        ? a.createdAt.getTime() - b.createdAt.getTime()
        : status === "FINISHED"
          ? b.updatedAt.getTime() - a.updatedAt.getTime()
          : b.createdAt.getTime() - a.createdAt.getTime()
    );
    return rows.find((m) => !m.tournament.isTest) ?? rows[0] ?? null;
  };

  let matchRow: MatchRow = null;
  let phase: "live" | "finished" | "pending" = "pending";
  for (const pass of [
    { status: "IN_PROGRESS" as const, phase: "live" as const },
    { status: "FINISHED" as const, phase: "finished" as const },
    { status: "PENDING" as const, phase: "pending" as const },
  ]) {
    const found = byStatus(pass.status);
    if (found) {
      matchRow = found;
      phase = pass.phase;
      break;
    }
  }
  const live = phase === "live";

  if (!matchRow) {
    // Nothing is on-air for this arena. Instead of just "aguardando", show the
    // queue of upcoming matches assigned to this arena (in play order).
    const queue = await loadQueue();

    const [inProgressTournaments, matchesThisArena] = await Promise.all([
      prisma.tournament.count({ where: { status: "IN_PROGRESS", communitySlug: community } }),
      prisma.match.count({ where: { ...arenaWhere, tournament: { status: "IN_PROGRESS" } } }),
    ]);
    return jsonWithEtag(req, {
      arena: arenaNum,
      // Published layout versions: the telão reloads its layout when they change.
      layout: await latestVersions(),
      status: "idle",
      match: null,
      queue,
      debug: { inProgressTournaments, matchesThisArena },
    });
  }

  // Non-null alias so the async resolver closures below keep the narrowing
  // (TypeScript widens `match` back to nullable inside nested functions).
  const match = matchRow;
  const setsToWin = (match as { setsToWin?: number | null }).setsToWin ?? match.tournament.setsToWin;
  const pointsToWinSet = (match as { pointsToWinSet?: number | null }).pointsToWinSet ?? match.tournament.pointsToWinSet;
  const maxSets = setsToWin * 2 - 1;
  const isDeck = usesBattleDeck(match.tournament.deckType);

  const sets = match.sets.map((s) => ({
    setNumber: s.setNumber,
    player1Points: s.player1Points,
    player2Points: s.player2Points,
    winnerId: s.winnerId,
    status: s.status,
  }));
  const p1Sets = sets.filter((s) => s.winnerId === match.player1Id).length;
  const p2Sets = sets.filter((s) => s.winnerId === match.player2Id).length;
  // Total battle points scored across the whole match (for the winner screen).
  const p1TotalPoints = sets.reduce((s, x) => s + x.player1Points, 0);
  const p2TotalPoints = sets.reduce((s, x) => s + x.player2Points, 0);
  const currentSet = match.sets.find((s) => s.status === "IN_PROGRESS") ?? null;
  const currentSetBattleCount = currentSet ? currentSet.points.length : 0;
  const completedSets = sets.filter((s) => s.status === "FINISHED").length;
  const currentSetNum = currentSet?.setNumber ?? completedSets + 1;

  // Resolve the image of a blade part name (from BeyParts), if any. Matching is
  // lenient: case-insensitive, and by name OR fullName, so a bey auto-links to
  // its part's image even when the name is written slightly differently.
  const bladeImage = (bladeName: string | null) =>
    lookupPartImage(["BLADE", "MAIN_BLADE", "OVER_BLADE"], bladeName);
  // Image of any BeyPart by category + name (lenient match).
  const partImage = (category: string, name: string | null) =>
    lookupPartImage([category], name);
  // The player's REAL pieces, by format (lib/beyArt): CX 3 pieces, CX Expand
  // 4 (+ over blade), BX/UX the blade art. Never demonstration images.
  type BeyPieces = PiecesData | null;
  const beyPieces = (b: BeyLike | null): Promise<BeyPieces> => beyPiecesOf(b, partImage);

  // Shared types/helpers for the parallel resolvers below.
  type FinishCounts = { SPIN: number; BURST: number; OVER: number; EXTREME: number };
  type FinishSet = { setNumber: number; counts: FinishCounts };
  type HistRow = { side: "p1" | "p2"; finish: "S" | "KO" | "B" | "X"; points: number };
  const emptyCounts = (): FinishCounts => ({ SPIN: 0, BURST: 0, OVER: 0, EXTREME: 0 });
  const comboOf = (b: { blade?: string | null; ratchet?: string | null; bit?: string | null } | null) =>
    b ? [b.blade, b.ratchet, b.bit].filter(Boolean).join(" ") || null : null;
  const beySelect = { id: true, name: true, beyLine: true, blade: true, ratchet: true, bit: true, lockChip: true, metalBlade: true, assistBlade: true, overBlade: true } as const;
  type ScreenBey = { id: string; name: string; beyLine: string | null; blade: string | null; ratchet: string | null; bit: string | null; lockChip: string | null; metalBlade: string | null; assistBlade: string | null; overBlade: string | null };
  // The telão shows the composition REGISTERED for this tournament (the copy in
  // TournamentParticipant.deckSnapshot, docs/DECKS.md) — a later profile edit
  // never changes it. Legacy registrations without a copy read the live record.
  let regSnap: Map<string, ScreenBey> | null = null;
  async function registeredCopies(): Promise<Map<string, ScreenBey>> {
    if (regSnap) return regSnap;
    const rows = await prisma.tournamentParticipant.findMany({
      where: { tournamentId: match.tournamentId, userId: { in: [match.player1Id, match.player2Id] } },
      select: { deckSnapshot: true },
    });
    regSnap = new Map();
    for (const r of rows) for (const b of (Array.isArray(r.deckSnapshot) ? r.deckSnapshot : []) as ScreenBey[]) if (b?.id) regSnap.set(b.id, b);
    return regSnap;
  }
  async function beysById(ids: string[]): Promise<ScreenBey[]> {
    const snap = await registeredCopies();
    const fromSnap = ids.map((id) => snap.get(id)).filter((b): b is ScreenBey => !!b);
    const missing = ids.filter((id) => !snap.has(id));
    const live = missing.length ? await prisma.beyblade.findMany({ where: { id: { in: missing } }, select: beySelect }) : [];
    return [...fromSnap, ...live];
  }

  // (A) 3on3/solo: active beyblade name + combo + blade photo for the current battle.
  async function resolveBeys() {
    let p1ActiveBey: string | null = null, p2ActiveBey: string | null = null;
    let p1Combo: string | null = null, p2Combo: string | null = null;
    let p1BeyImg: string | null = null, p2BeyImg: string | null = null;
    let p1BeyPieces: BeyPieces = null, p2BeyPieces: BeyPieces = null;
    if (isDeck) {
      try {
        const cycleIndex = Math.floor(currentSetBattleCount / 3);
        const pos = currentSetBattleCount % 3;
        const orders = await prisma.matchDeckOrder.findMany({
          where: { matchId: match.id, setNumber: currentSetNum, cycleIndex },
        });
        const beyIds = orders.flatMap((o) => [o.bey1Id, o.bey2Id, o.bey3Id]);
        const beys = beyIds.length ? await beysById(beyIds) : [];
        const beyOf = (id: string) => beys.find((b) => b.id === id) ?? null;
        const o1 = orders.find((o) => o.userId === match.player1Id);
        const o2 = orders.find((o) => o.userId === match.player2Id);
        const b1 = o1 ? beyOf([o1.bey1Id, o1.bey2Id, o1.bey3Id][pos]) : null;
        const b2 = o2 ? beyOf([o2.bey1Id, o2.bey2Id, o2.bey3Id][pos]) : null;
        p1ActiveBey = b1?.name ?? null;
        p2ActiveBey = b2?.name ?? null;
        p1Combo = comboOf(b1);
        p2Combo = comboOf(b2);
        [p1BeyImg, p2BeyImg, p1BeyPieces, p2BeyPieces] = await Promise.all([
          bladeImage(mainBladeName(b1)), bladeImage(mainBladeName(b2)), beyPieces(b1), beyPieces(b2),
        ]);
      } catch {
        /* deck order table may be missing */
      }
    } else {
      // Solo: show each player's beyblade — the one they've been scoring with in
      // this match, falling back to their first registered bey.
      try {
        const [pts, parts] = await Promise.all([
          prisma.matchPoint.findMany({
            where: { matchId: match.id, beybladeId: { not: null } },
            orderBy: { createdAt: "desc" },
            select: { userId: true, beybladeId: true },
          }),
          prisma.tournamentParticipant.findMany({
            where: { tournamentId: match.tournamentId, userId: { in: [match.player1Id, match.player2Id] } },
            select: { userId: true, beyblade1: true },
          }),
        ]);
        const latestBeyId = (userId: string) => pts.find((p) => p.userId === userId)?.beybladeId ?? null;
        const registeredBeyId = (userId: string) => parts.find((p) => p.userId === userId)?.beyblade1 ?? null;
        async function soloBey(userId: string) {
          // Priority: the bey scored with → the bey selected for the tournament →
          // the player's first registered bey.
          const chosenId = latestBeyId(userId) || registeredBeyId(userId);
          if (chosenId) {
            const [b] = await beysById([chosenId]);
            if (b) return b;
          }
          return prisma.beyblade.findFirst({
            where: { userId, hiddenFromCommunity: false },
            orderBy: { createdAt: "asc" },
            select: beySelect,
          });
        }
        const [b1, b2] = await Promise.all([soloBey(match.player1Id), soloBey(match.player2Id)]);
        p1ActiveBey = b1?.name ?? null;
        p2ActiveBey = b2?.name ?? null;
        p1Combo = comboOf(b1);
        p2Combo = comboOf(b2);
        [p1BeyImg, p2BeyImg, p1BeyPieces, p2BeyPieces] = await Promise.all([
          bladeImage(mainBladeName(b1)), bladeImage(mainBladeName(b2)), beyPieces(b1), beyPieces(b2),
        ]);
      } catch {
        /* beyblade table issue — leave photos empty */
      }
    }
    return { p1ActiveBey, p2ActiveBey, p1Combo, p2Combo, p1BeyImg, p2BeyImg, p1BeyPieces, p2BeyPieces };
  }

  // (B) Finish-type counts (match total + per set) AND the current set's ordered
  // battle history — all derived from ONE query over this match's points.
  async function resolvePoints() {
    const p1Finishes = emptyCounts(), p2Finishes = emptyCounts();
    let p1FinishesBySet: FinishSet[] = [], p2FinishesBySet: FinishSet[] = [];
    const history: HistRow[] = [];
    try {
      const setNumById = new Map(match.sets.map((s) => [s.id, s.setNumber]));
      const pts = await prisma.matchPoint.findMany({
        where: { matchId: match.id },
        orderBy: { createdAt: "asc" },
        select: { userId: true, finishType: true, setId: true },
      });
      const keyOf: Record<string, keyof FinishCounts> = { SPIN_FINISH: "SPIN", BURST_FINISH: "BURST", OVER_FINISH: "OVER", EXTREME_FINISH: "EXTREME" };
      const histOf: Record<string, { k: HistRow["finish"]; p: number }> = {
        SPIN_FINISH: { k: "S", p: 1 }, OVER_FINISH: { k: "KO", p: 2 }, BURST_FINISH: { k: "B", p: 2 }, EXTREME_FINISH: { k: "X", p: 3 },
      };
      const bySet1 = new Map<number, FinishCounts>();
      const bySet2 = new Map<number, FinishCounts>();
      for (const p of pts) {
        const isP1 = p.userId === match.player1Id;
        const isP2 = p.userId === match.player2Id;
        const k = keyOf[p.finishType];
        if (k && (isP1 || isP2)) {
          // Legacy points without setId fall back to the current set number.
          const sn = (p.setId ? setNumById.get(p.setId) : undefined) ?? currentSetNum;
          const flat = isP1 ? p1Finishes : p2Finishes;
          const bucket = isP1 ? bySet1 : bySet2;
          flat[k]++;
          if (!bucket.has(sn)) bucket.set(sn, emptyCounts());
          bucket.get(sn)![k]++;
        }
        // Current-set history (already ordered by createdAt asc).
        if (currentSet && p.setId === currentSet.id) {
          const f = histOf[p.finishType];
          if (f && (isP1 || isP2)) history.push({ side: isP1 ? "p1" : "p2", finish: f.k, points: f.p });
        }
      }
      const toArr = (m: Map<number, FinishCounts>): FinishSet[] =>
        [...m.entries()].sort((a, b) => a[0] - b[0]).map(([setNumber, counts]) => ({ setNumber, counts }));
      p1FinishesBySet = toArr(bySet1);
      p2FinishesBySet = toArr(bySet2);
    } catch {
      /* ignore */
    }
    return { p1Finishes, p2Finishes, p1FinishesBySet, p2FinishesBySet, history };
  }

  // (C) Match number within its round.
  async function resolveMatchNumber() {
    try {
      const roundMatchesRaw = await prisma.match.findMany({
        where: { tournamentId: match.tournamentId, round: match.round },
        orderBy: [{ bracketPos: "asc" }, { slot: "asc" }, { arena: "asc" }, { createdAt: "asc" }],
        select: { id: true, player1Id: true, player2Id: true, isThirdPlace: true },
      });
      // Byes (self-matches) aren't played, so they don't count in "PARTIDA x/y".
      const roundMatches = roundMatchesRaw.filter((m) => m.player1Id !== m.player2Id);
      const idx = roundMatches.findIndex((m) => m.id === match.id);
      return { matchNumber: idx >= 0 ? idx + 1 : 0, matchesTotal: roundMatches.length, roundSize: roundMatches.filter((m) => !m.isThirdPlace).length };
    } catch {
      return { matchNumber: 0, matchesTotal: 0, roundSize: 0 };
    }
  }

  // Run the three independent resolvers concurrently instead of in series.
  // The winner screen hands over to "próximas partidas", so the queue is fetched
  // alongside the rest rather than after it — a serial query here would land
  // exactly on the end-of-match transition, where latency is most visible.
  const [beyR, ptsR, mnR, queueAfter] = await Promise.all([
    resolveBeys(),
    resolvePoints(),
    resolveMatchNumber(),
    phase === "finished" ? loadQueue() : Promise.resolve(undefined),
  ]);
  const { p1ActiveBey, p2ActiveBey, p1Combo, p2Combo, p1BeyImg, p2BeyImg, p1BeyPieces, p2BeyPieces } = beyR;
  const { p1Finishes, p2Finishes, p1FinishesBySet, p2FinishesBySet, history } = ptsR;
  const { matchNumber, matchesTotal, roundSize } = mnR;

  // Winner screen deck: each player's beyblades. Each slot carries either a
  // single blade image or the 3 stacked CX pieces. In 3-on-3 that's the 3 beys
  // from their latest deck order; in solo it's their single bey.
  type DeckSlot = { img: string | null; pieces: BeyPieces };
  const emptySlot: DeckSlot = { img: null, pieces: null };
  const BEY_FALLBACK = "/bey-removebg-preview.png"; // generic bey when art is missing
  const matchId = match.id;
  async function deckImages(userId: string): Promise<DeckSlot[]> {
    try {
      const order = await prisma.matchDeckOrder.findFirst({
        where: { matchId, userId },
        orderBy: [{ setNumber: "desc" }, { cycleIndex: "desc" }],
      });
      if (!order) return [];
      const ids = [order.bey1Id, order.bey2Id, order.bey3Id];
      const beys = await beysById(ids);
      return Promise.all(ids.map(async (id) => {
        const b = beys.find((x) => x.id === id) ?? null;
        const [img, pieces] = await Promise.all([bladeImage(mainBladeName(b)), beyPieces(b)]);
        const hasPieces = !!(pieces && (pieces.lock || pieces.metal || pieces.assist || pieces.over));
        // Every deck bey shows something: real art, CX pieces, or a fallback.
        return { img: hasPieces ? null : (img || (b ? BEY_FALLBACK : null)), pieces };
      }));
    } catch {
      return [];
    }
  }
  let p1Deck: DeckSlot[] = [];
  let p2Deck: DeckSlot[] = [];
  // Only needed for the winner screen — skip during live/pending to save queries.
  if (phase === "finished") {
    if (isDeck) {
      [p1Deck, p2Deck] = await Promise.all([deckImages(match.player1Id), deckImages(match.player2Id)]);
    } else {
      // Solo: the single bey goes in the middle deck slot (centered).
      const soloSlot = (img: string | null, pieces: BeyPieces): DeckSlot => {
        const hasPieces = !!(pieces && (pieces.lock || pieces.metal || pieces.assist || pieces.over));
        return { img: hasPieces ? null : (img || BEY_FALLBACK), pieces };
      };
      p1Deck = [emptySlot, soloSlot(p1BeyImg, p1BeyPieces), emptySlot];
      p2Deck = [emptySlot, soloSlot(p2BeyImg, p2BeyPieces), emptySlot];
    }
  }

  // Countdown signal from the judge (plays the 3-2-1 video on this display).
  // Key is unique per press (match id + timestamp) so consecutive battles — and
  // different matches that share a battle label like "1:0" — each replay.
  let countdown: { key: string; elapsedMs: number } | null = null;
  if (match.countdownAt) {
    const ts = new Date(match.countdownAt).getTime();
    const elapsed = Date.now() - ts;
    if (elapsed >= 0 && elapsed < 7000) {
      countdown = { key: `${match.id}:${ts}`, elapsedMs: elapsed };
    }
  }

  // Stadium sides: the player on the B side is shown on the LEFT, the X side on
  // the RIGHT. In multi-set matches the players swap sides every set; in a
  // single-set match they keep the same side.
  const xId = (match as { xSidePlayerId?: string | null }).xSidePlayerId ?? null;
  let leftIsP1 = true; // default (no sides chosen): player1 left, player2 right
  if (xId) {
    const bId = xId === match.player1Id ? match.player2Id : match.player1Id;
    const swap = maxSets > 1 && currentSetNum % 2 === 0; // set 2/4/... are swapped
    const leftId = swap ? xId : bId; // base: B side left, X side right
    leftIsP1 = leftId === match.player1Id;
  }
  function lr<T>(a: T, b: T): [T, T] {
    return leftIsP1 ? [a, b] : [b, a];
  }

  const leftId = leftIsP1 ? match.player1Id : match.player2Id;
  // Stadium side shown on each half (null until the judge picks sides).
  // B / X of each player IN THIS SET (lib/matchSides): the left half is the
  // B side, the right half the X side, whoever stands there after a swap.
  const sideOf = (id: string): "B" | "X" | null => sideOfPlayer({ player1Id: match.player1Id, player2Id: match.player2Id, xSidePlayerId: xId, maxSets }, id, currentSetNum);
  const winnerSide: "p1" | "p2" | null =
    phase === "finished" ? (match.winnerId === leftId ? "p1" : "p2") : null;
  // Side the WINNER was shown on in the last set played (by player id and the
  // real side mapping): the winner screen's CX reuses that side's sizes.
  const winnerScoreboardSide: "L" | "R" | null = phase === "finished" && match.winnerId
    ? scoreboardSideOf({ player1Id: match.player1Id, player2Id: match.player2Id, xSidePlayerId: xId, maxSets }, match.winnerId, match.sets)
    : null;

  const [player1, player2] = lr(match.player1.bladerName || match.player1.name, match.player2.bladerName || match.player2.name);
  const [p1Avatar, p2Avatar] = lr(match.player1.avatarUrl ?? null, match.player2.avatarUrl ?? null);
  const [oP1Sets, oP2Sets] = lr(p1Sets, p2Sets);
  const [oP1Points, oP2Points] = lr(currentSet?.player1Points ?? 0, currentSet?.player2Points ?? 0);
  const [oP1ActiveBey, oP2ActiveBey] = lr(p1ActiveBey, p2ActiveBey);
  const [oP1Combo, oP2Combo] = lr(p1Combo, p2Combo);
  const [oP1BeyImg, oP2BeyImg] = lr(p1BeyImg, p2BeyImg);
  const [oP1BeyPieces, oP2BeyPieces] = lr(p1BeyPieces, p2BeyPieces);
  const [oP1Finishes, oP2Finishes] = lr(p1Finishes, p2Finishes);
  const [oP1FinishesBySet, oP2FinishesBySet] = lr(p1FinishesBySet, p2FinishesBySet);
  const [oP1TotalPoints, oP2TotalPoints] = lr(p1TotalPoints, p2TotalPoints);
  const [oP1Deck, oP2Deck] = lr(p1Deck, p2Deck);
  const [oP1Id, oP2Id] = lr(match.player1Id, match.player2Id);
  const outHistory = leftIsP1 ? history : history.map((h) => ({ ...h, side: h.side === "p1" ? "p2" : "p1" }));

  return jsonWithEtag(req, {
    arena: arenaNum,
    layout: await latestVersions(),
    status: phase,
    // Identity + version of what is on screen: the telão drops local-link
    // updates for another match and any update older than this version.
    matchId: match.id,
    scoreVersion: match.scoreVersion,
    phase: matchPhaseLabel({ format: match.tournament.format, round: match.round, swissRounds: match.tournament.swissRounds, isThirdPlace: match.isThirdPlace, roundSize }),
    sides: { left: sideOf(leftId), right: sideOf(leftId === match.player1Id ? match.player2Id : match.player1Id) },
    queue: queueAfter,
    winnerSide,
    winnerScoreboardSide,
    tournamentName: match.tournament.name,
    location: match.tournament.venueName || match.tournament.location || null,
    matchNumber,
    matchesTotal,
    round: match.round,
    countdown,
    history: outHistory,
    match: {
      player1,
      player2,
      p1Id: oP1Id,
      p2Id: oP2Id,
      p1Avatar,
      p2Avatar,
      p1Sets: oP1Sets,
      p2Sets: oP2Sets,
      setsToWin,
      pointsToWinSet,
      maxSets,
      currentSetNum,
      p1Points: oP1Points,
      p2Points: oP2Points,
      sets,
      isDeck,
      currentSetBattleCount,
      p1ActiveBey: oP1ActiveBey,
      p2ActiveBey: oP2ActiveBey,
      p1Combo: oP1Combo,
      p2Combo: oP2Combo,
      p1BeyImg: oP1BeyImg,
      p2BeyImg: oP2BeyImg,
      p1BeyPieces: oP1BeyPieces,
      p2BeyPieces: oP2BeyPieces,
      p1Finishes: oP1Finishes,
      p2Finishes: oP2Finishes,
      p1FinishesBySet: oP1FinishesBySet,
      p2FinishesBySet: oP2FinishesBySet,
      p1TotalPoints: oP1TotalPoints,
      p2TotalPoints: oP2TotalPoints,
      p1Deck: oP1Deck,
      p2Deck: oP2Deck,
    },
  });
}

export const GET = withObservability("/api/arena", getHandler, { logSuccess: "slow" });
