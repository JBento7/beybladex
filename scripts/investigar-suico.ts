/*
 * Investigação SOMENTE LEITURA de um torneio suíço (docs/INVESTIGACAO-SUICO.md).
 *
 *   DATABASE_URL=<conexão de LEITURA> npx tsx scripts/investigar-suico.ts --liga lbm --data 2026-11-29
 *   DATABASE_URL=<conexão de LEITURA> npx tsx scripts/investigar-suico.ts --torneio <id> [--saida pasta] [--deploys deploys.txt]
 *
 * - Todas as consultas rodam numa transação `SET TRANSACTION READ ONLY`: o
 *   próprio Postgres recusa qualquer escrita. Nada é recalculado no banco.
 * - Sem --torneio: lista os torneios da liga na data (America/Sao_Paulo) e para.
 *   Com um único candidato, continua com ele.
 * - Saída (pasta local, nunca enviada a lugar nenhum):
 *     evidencias.json  — cópia dos registros do torneio (contém nomes: guarde com cuidado)
 *     relatorio.md     — linha do tempo, pareamento rodada a rodada, byes/W.O.,
 *                        pontos/sets, classificação, mata-mata, concorrência
 * - Não imprime credenciais. Os cálculos usam as MESMAS funções do sistema
 *   (lib/swiss, lib/standings), sobre os registros originais, só em memória.
 */
import { PrismaClient, type Prisma } from "@prisma/client";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { auditSwiss, pairSwissRound, swissRoundCount, validateCut, seededFirstRound, SWISS_RULES_VERSION } from "../src/lib/swiss";
import { computeSwissStandings, computeSwissFinalPlacement, comparePlacements, type StandingsMatch } from "../src/lib/standings";

// ── argumentos ──
const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const LIGA = (arg("liga") ?? "lbm").toLowerCase();
const DATA = arg("data");
const TORNEIO = arg("torneio");
const SAIDA = arg("saida");
const DEPLOYS = arg("deploys");
if (!process.env.DATABASE_URL) { console.error("Defina DATABASE_URL (de preferência um usuário somente leitura)."); process.exit(2); }
if (!TORNEIO && !DATA) { console.error("Use --data AAAA-MM-DD (e --liga) ou --torneio <id>."); process.exit(2); }

const prisma = new PrismaClient();
const BRT = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");
const dayRange = (d: string) => { const s = new Date(`${d}T00:00:00-03:00`); return { gte: s, lt: new Date(s.getTime() + 86_400_000) }; };

type Tx = Prisma.TransactionClient;

async function readOnly<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    return fn(tx);
  }, { timeout: 180_000, maxWait: 30_000 });
}

async function findCandidates(tx: Tx) {
  const r = dayRange(DATA!);
  return tx.tournament.findMany({
    where: {
      OR: [{ communitySlug: LIGA }, { isPartnership: true }],
      AND: [{ OR: [{ startDate: r }, { matches: { some: { createdAt: r } } }] }],
    },
    select: { id: true, name: true, status: true, format: true, startDate: true, communitySlug: true, isPartnership: true, isTest: true, organizer: { select: { name: true } }, _count: { select: { participants: true, matches: true } } },
    orderBy: { startDate: "asc" },
  });
}

async function load(tx: Tx, id: string) {
  const tournament = await tx.tournament.findUnique({ where: { id }, include: { organizer: { select: { id: true, name: true } } } });
  if (!tournament) return null;
  const [participants, matches, sets, points, participations, roundLogs, adminActions, auditLogs, judges, reduels] = await Promise.all([
    tx.tournamentParticipant.findMany({ where: { tournamentId: id }, include: { user: { select: { id: true, name: true, bladerName: true, isGuest: true } } }, orderBy: { createdAt: "asc" } }),
    tx.match.findMany({ where: { tournamentId: id }, orderBy: [{ round: "asc" }, { createdAt: "asc" }, { id: "asc" }] }),
    tx.matchSet.findMany({ where: { match: { tournamentId: id } }, orderBy: [{ matchId: "asc" }, { setNumber: "asc" }] }),
    tx.matchPoint.findMany({ where: { match: { tournamentId: id } }, select: { id: true, matchId: true, userId: true, finishType: true, points: true, setId: true, actionId: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
    tx.roundParticipation.findMany({ where: { tournamentId: id }, orderBy: [{ round: "asc" }, { createdAt: "asc" }] }),
    tx.swissRoundLog.findMany({ where: { tournamentId: id }, orderBy: { round: "asc" } }),
    tx.tournamentAdminAction.findMany({ where: { tournamentId: id }, orderBy: { createdAt: "asc" } }),
    tx.matchAuditLog.findMany({ where: { tournamentId: id }, orderBy: { createdAt: "asc" } }),
    tx.tournamentJudge.findMany({ where: { tournamentId: id }, include: { user: { select: { id: true, name: true, bladerName: true } } } }),
    tx.matchReduel.findMany({ where: { tournamentId: id }, orderBy: { createdAt: "asc" } }),
  ]);
  // Players who appear in matches but are no longer participants (removed).
  const known = new Set(participants.map((p) => p.userId));
  const extraIds = [...new Set(matches.flatMap((m) => [m.player1Id, m.player2Id]))].filter((u) => !known.has(u));
  const extraUsers = extraIds.length ? await tx.user.findMany({ where: { id: { in: extraIds } }, select: { id: true, name: true, bladerName: true, isGuest: true } }) : [];
  return { tournament, participants, matches, sets, points, participations, roundLogs, adminActions, auditLogs, judges, reduels, extraUsers };
}

type Data = NonNullable<Awaited<ReturnType<typeof load>>>;

// ── análise (somente memória) ──
function analyze(d: Data, deploys: { at: Date; label: string }[]) {
  const t = d.tournament;
  const name = new Map<string, string>();
  for (const p of d.participants) name.set(p.userId, p.user.bladerName || p.user.name);
  for (const u of d.extraUsers) name.set(u.id, `${u.bladerName || u.name} (não é mais participante)`);
  const nm = (id: string | null | undefined) => (id ? name.get(id) ?? id : "—");
  const ptsByMatch = new Map<string, { userId: string; points: number }[]>();
  for (const p of d.points) { const l = ptsByMatch.get(p.matchId) ?? []; l.push({ userId: p.userId, points: p.points }); ptsByMatch.set(p.matchId, l); }
  const sm: (StandingsMatch & { id: string; createdAt: Date; updatedAt: Date })[] = d.matches.map((m) => ({ id: m.id, round: m.round, status: m.status, player1Id: m.player1Id, player2Id: m.player2Id, winnerId: m.winnerId, isWalkover: m.isWalkover, isThirdPlace: m.isThirdPlace, points: ptsByMatch.get(m.id) ?? [], createdAt: m.createdAt, updatedAt: m.updatedAt }));

  const r1 = d.matches.filter((m) => m.round === 1);
  const r1Field = new Set(r1.flatMap((m) => [m.player1Id, m.player2Id])).size;
  const approvedNow = d.participants.filter((p) => p.approved !== false).map((p) => p.userId);
  const swissRounds = t.swissRounds ?? swissRoundCount(r1Field || approvedNow.length);
  const roundsPlayed = [...new Set(d.matches.map((m) => m.round))].sort((a, b) => a - b);
  const swissPlayed = roundsPlayed.filter((r) => r <= swissRounds);
  const findings: { sev: "comprovado" | "inferência" | "indeterminado"; area: string; text: string }[] = [];
  const add = (sev: (typeof findings)[number]["sev"], area: string, text: string) => findings.push({ sev, area, text });

  // Configuração
  if (!t.swissRounds) add("comprovado", "rodadas", "O número de rodadas suíças não está congelado no torneio (swissRounds vazio).");
  if (t.swissRounds && r1Field && t.swissRounds !== swissRoundCount(r1Field)) add("comprovado", "rodadas", `Rodadas congeladas (${t.swissRounds}) diferem de ceil(log2(${r1Field} jogadores da rodada 1)) = ${swissRoundCount(r1Field)}. Verificar se foi configuração manual.`);
  if (approvedNow.length !== r1Field && r1Field) add("comprovado", "participantes", `Aprovados hoje: ${approvedNow.length}; jogadores na rodada 1: ${r1Field}. Houve entrada tardia, remoção ou desaprovação depois do início.`);
  const cut = validateCut(t.qualifiers, approvedNow.length);
  if (cut.mode === "error") add("comprovado", "corte", `Corte inválido para o número atual de aprovados: ${cut.message}`);
  if (t.qualifiers && r1Field && validateCut(t.qualifiers, r1Field).mode !== cut.mode) add("comprovado", "corte", `O tipo de corte muda conforme a contagem de participantes (rodada 1: ${validateCut(t.qualifiers, r1Field).mode}; hoje: ${cut.mode}). O avanço usa a contagem ATUAL.`);

  // Integridade (mesma auditoria do sistema)
  const issues = auditSwiss({ matches: d.matches, swissRounds, participants: approvedNow, tournamentStatus: t.status, qualifiers: t.qualifiers });
  for (const i of issues) add("comprovado", `integridade (${i.severity})`, `${i.message}${i.userId ? ` Jogador: ${nm(i.userId)}.` : ""}${i.matchIds.length ? ` Partidas: ${i.matchIds.join(", ")}.` : ""}`);

  // Pareamento rodada a rodada
  const pairingRows: string[] = [];
  for (const r of swissPlayed) {
    const before = sm.filter((m) => m.round < r && m.round <= swissRounds);
    const inRound = d.matches.filter((m) => m.round === r);
    const roundPlayers = [...new Set(inRound.flatMap((m) => [m.player1Id, m.player2Id]))];
    const rows = computeSwissStandings(roundPlayers, before, swissRounds, name);
    const ptsBefore = new Map(rows.map((x) => [x.userId, x.swissPoints]));
    const opp = new Map<string, Set<string>>();
    const byes = new Map<string, number>();
    for (const m of before) {
      if (m.player1Id === m.player2Id) { if (m.isWalkover) byes.set(m.player1Id, (byes.get(m.player1Id) ?? 0) + 1); continue; }
      for (const [a, b] of [[m.player1Id, m.player2Id], [m.player2Id, m.player1Id]]) { if (!opp.has(a)) opp.set(a, new Set()); opp.get(a)!.add(b); }
    }
    // Was a rematch-free round possible for THIS group of players?
    let altNoRematch: boolean | null = null;
    const hasRematch = inRound.some((m) => m.player1Id !== m.player2Id && opp.get(m.player1Id)?.has(m.player2Id));
    if (hasRematch) {
      const res = pairSwissRound({ players: rows.map((x) => ({ id: x.userId, points: x.swissPoints })), opponents: opp, byeCounts: byes, round: r, seed: 1, nodeBudget: 300_000 });
      altNoRematch = res.status === "ok" ? res.rematches.length === 0 : res.status === "impossible" ? false : null;
    }
    const nPlayers = roundPlayers.length;
    const byesHere = inRound.filter((m) => m.player1Id === m.player2Id);
    if (nPlayers % 2 === 0 && byesHere.length) add("comprovado", "bye", `Rodada ${r}: bye com número PAR de jogadores na rodada (${nPlayers}).`);
    if (nPlayers % 2 === 1 && byesHere.length !== 1) add("comprovado", "bye", `Rodada ${r}: ${byesHere.length} byes com ${nPlayers} jogadores (esperado 1).`);
    const gen = inRound.map((m) => m.createdAt.getTime());
    const spreadS = gen.length ? (Math.max(...gen) - Math.min(...gen)) / 1000 : 0;
    if (spreadS > 5) add("comprovado", "geração", `Rodada ${r}: partidas criadas em momentos diferentes (intervalo de ${Math.round(spreadS)} s) — geração em mais de uma etapa (reparo, inserção manual ou segunda geração).`);
    const logs = d.roundLogs.filter((l) => l.round === r);
    if (r <= swissRounds && !logs.length) add("comprovado", "geração", `Rodada ${r}: sem registro em SwissRoundLog (gerada por caminho antigo/manual ou antes da versão ${SWISS_RULES_VERSION}).`);
    const prevDone = d.matches.filter((m) => m.round === r - 1).map((m) => m.updatedAt.getTime());
    if (r > 1 && prevDone.length && gen.length && Math.min(...gen) < Math.max(...prevDone) - 1000) {
      add("inferência", "avanço", `Rodada ${r} foi criada (${BRT(new Date(Math.min(...gen)))}) antes da última atualização de uma partida da rodada ${r - 1} (${BRT(new Date(Math.max(...prevDone)))}): resultado alterado depois de gerar a rodada seguinte, ou rodada gerada com partida ainda aberta.`);
    }
    for (const m of inRound) {
      const bye = m.player1Id === m.player2Id;
      const occ: string[] = [];
      if (bye) {
        if ((byes.get(m.player1Id) ?? 0) > 0) {
          const someoneWithout = roundPlayers.some((u) => u !== m.player1Id && !(byes.get(u) ?? 0));
          occ.push(someoneWithout ? "bye repetido (havia jogador sem bye — verificar se o restante era pareável)" : "bye repetido (todos já tinham bye)");
        }
        if (!m.isWalkover) occ.push("autopartida SEM marcação de bye");
        if ((ptsByMatch.get(m.id) ?? []).length) occ.push("bye com pontos de batalha registrados");
      } else {
        const a = ptsBefore.get(m.player1Id) ?? 0, b = ptsBefore.get(m.player2Id) ?? 0;
        if (a !== b) occ.push(`cruzamento de grupo (${a} × ${b})`);
        if (opp.get(m.player1Id)?.has(m.player2Id)) occ.push(altNoRematch === true ? "REENCONTRO evitável (existia rodada sem reencontro)" : altNoRematch === false ? "reencontro inevitável" : "reencontro (alternativa não determinada)");
        if (m.isWalkover) occ.push("W.O.");
      }
      if (m.status !== "FINISHED") occ.push(`status ${m.status}`);
      pairingRows.push(`| ${r} | ${nm(m.player1Id)} | ${bye ? "Bye" : nm(m.player2Id)} | ${ptsBefore.get(m.player1Id) ?? 0}${bye ? "" : ` × ${ptsBefore.get(m.player2Id) ?? 0}`} | ${occ.join("; ") || "—"} | ${m.id} · criada ${BRT(m.createdAt)} |`);
    }
    for (const p of approvedNow) {
      if (roundPlayers.includes(p)) continue;
      const later = d.matches.some((m) => m.round > r && m.round <= swissRounds && (m.player1Id === p || m.player2Id === p));
      const earlier = d.matches.some((m) => m.round < r && (m.player1Id === p || m.player2Id === p));
      add(earlier || later ? "comprovado" : "inferência", "participação", `Rodada ${r}: ${nm(p)} (aprovado hoje) não jogou${later && !earlier ? " — entrou depois (entrada tardia?)" : earlier && !later ? " — saiu depois de jogar (desistência/ausência?)" : earlier && later ? " — ausente só nesta rodada" : ""}.`);
    }
  }

  // Pontos, sets e vencedores
  const pointRows: string[] = [];
  const setsByMatch = new Map<string, typeof d.sets>();
  for (const s of d.sets) { const l = setsByMatch.get(s.matchId) ?? []; l.push(s); setsByMatch.set(s.matchId, l); }
  for (const m of d.matches) {
    if (m.player1Id === m.player2Id) continue;
    const target = m.setsToWin ?? t.setsToWin;
    const goal = m.pointsToWinSet ?? t.pointsToWinSet;
    const sets = setsByMatch.get(m.id) ?? [];
    const pts = d.points.filter((p) => p.matchId === m.id);
    const notes: string[] = [];
    for (const s of sets) {
      const sp = pts.filter((p) => p.setId === s.id);
      const a = sp.filter((p) => p.userId === m.player1Id).reduce((x, p) => x + p.points, 0);
      const b = sp.filter((p) => p.userId === m.player2Id).reduce((x, p) => x + p.points, 0);
      if (sp.length && (a !== s.player1Points || b !== s.player2Points)) notes.push(`set ${s.setNumber}: placar gravado ${s.player1Points}-${s.player2Points}, soma dos lançamentos ${a}-${b}`);
      if (s.status === "FINISHED" && !m.isWalkover) {
        const w = s.player1Points > s.player2Points ? m.player1Id : s.player2Points > s.player1Points ? m.player2Id : null;
        if (s.winnerId && w && s.winnerId !== w) notes.push(`set ${s.setNumber}: vencedor gravado não é quem fez mais pontos`);
        if (Math.max(s.player1Points, s.player2Points) < goal) notes.push(`set ${s.setNumber}: encerrado abaixo da meta (${s.player1Points}-${s.player2Points}, meta ${goal})`);
        if (Math.min(s.player1Points, s.player2Points) >= goal) notes.push(`set ${s.setNumber}: os dois lados na meta ou acima (${s.player1Points}-${s.player2Points})`);
      }
    }
    const won1 = sets.filter((s) => s.winnerId === m.player1Id).length, won2 = sets.filter((s) => s.winnerId === m.player2Id).length;
    if (m.status === "FINISHED" && !m.isWalkover) {
      const expect = won1 >= target ? m.player1Id : won2 >= target ? m.player2Id : null;
      if (!expect) notes.push(`encerrada sem ${target} sets para ninguém (${won1}×${won2})`);
      else if (m.winnerId !== expect) notes.push(`vencedor gravado (${nm(m.winnerId)}) incompatível com os sets (${won1}×${won2})`);
    }
    if (pts.some((p) => !p.setId)) notes.push(`${pts.filter((p) => !p.setId).length} lançamento(s) sem set associado`);
    // Possible duplicates: same player/finish/points/set within 3 s and no distinct action id.
    // (compared with EVERY earlier launch of the match, not only the adjacent one:
    // the opponent's launch often sits between the original and the copy)
    for (let i = 1; i < pts.length; i++) {
      const b = pts[i];
      const a = pts.slice(0, i).find((x) => x.userId === b.userId && x.finishType === b.finishType && x.points === b.points && x.setId === b.setId && b.createdAt.getTime() - x.createdAt.getTime() < 3000);
      if (a) notes.push(`possível lançamento duplicado ${BRT(b.createdAt)} (${a.actionId && b.actionId ? "ids de ação distintos: dois toques ou dois aparelhos" : "sem id de ação: reenvio sem proteção"})`);
    }
    if (m.status === "FINISHED") {
      const after = pts.filter((p) => p.createdAt.getTime() > m.updatedAt.getTime() + 1000);
      if (after.length) notes.push(`${after.length} lançamento(s) depois da última atualização da partida`);
      const next = d.matches.filter((x) => x.round === m.round + 1).map((x) => x.createdAt.getTime());
      if (next.length) {
        const late = pts.filter((p) => p.createdAt.getTime() > Math.min(...next));
        if (late.length) notes.push(`${late.length} lançamento(s) registrados DEPOIS da geração da rodada ${m.round + 1}`);
      }
    }
    const red = d.reduels.filter((x) => x.matchId === m.id);
    if (red.length) notes.push(`${red.length} Reduel(s)`);
    if (notes.length) {
      pointRows.push(`| ${m.round} | ${nm(m.player1Id)} × ${nm(m.player2Id)} | ${won1}×${won2} | ${nm(m.winnerId)}${m.isWalkover ? " (W.O.)" : ""} | ${notes.join("; ")} | ${m.id} |`);
      for (const n of notes) if (!/Reduel\(s\)$/.test(n)) add("comprovado", "pontos/sets", `Rodada ${m.round}, ${nm(m.player1Id)} × ${nm(m.player2Id)}: ${n}.`);
    }
  }

  // Classificação
  const finalRows = computeSwissStandings(approvedNow, sm, swissRounds, name);
  const placements = computeSwissFinalPlacement(approvedNow, sm, swissRounds, name);
  const div = comparePlacements(d.participants.map((p) => ({ userId: p.userId, placement: p.placement })), placements, finalRows);
  for (const x of div) add("comprovado", "classificação", `${nm(x.userId)}: colocação gravada ${x.storedPlace}, recalculada ${x.recalculatedPlace} (${x.reason === "empate" ? "empate completo: só o desempate difere" : "os resultados registrados hoje levam a outra ordem"}).`);
  for (const p of d.participants) {
    const row = finalRows.find((r) => r.userId === p.userId);
    if (row && p.totalPoints !== row.swissPoints) add("comprovado", "totais", `${nm(p.userId)}: total gravado ${p.totalPoints}, recalculado ${row.swissPoints} pontos suíços.`);
  }

  // Mata-mata
  const ko = d.matches.filter((m) => m.round > swissRounds);
  const koRows: string[] = [];
  if (ko.length) {
    const first = Math.min(...ko.filter((m) => !m.isThirdPlace).map((m) => m.round));
    const firstMatches = ko.filter((m) => m.round === first && !m.isThirdPlace);
    const swissOnly = sm.filter((m) => m.round <= swissRounds);
    const atCut = computeSwissStandings(approvedNow, swissOnly, swissRounds, name);
    const n = new Set(firstMatches.flatMap((m) => [m.player1Id, m.player2Id])).size;
    const expectedTop = atCut.slice(0, n).map((r) => r.userId);
    const actual = new Set(firstMatches.flatMap((m) => [m.player1Id, m.player2Id]));
    const missing = expectedTop.filter((u) => !actual.has(u));
    if (missing.length) add("comprovado", "mata-mata", `Pela classificação suíça recalculada, deveriam estar no mata-mata: ${missing.map(nm).join(", ")}; entraram: ${[...actual].filter((u) => !expectedTop.includes(u)).map(nm).join(", ")}.`);
    const exp = seededFirstRound(expectedTop).map((p) => `${p.bracketPos}:${[p.player1Id, p.player2Id].sort().join("-")}`).sort();
    const got = firstMatches.map((m) => `${m.bracketPos}:${[m.player1Id, m.player2Id].sort().join("-")}`).sort();
    if (!missing.length && exp.join() !== got.join()) add("comprovado", "mata-mata", "Os confrontos da primeira rodada do mata-mata não seguem o seeding da classificação suíça recalculada (1×N, …).");
    const koRounds = [...new Set(ko.map((m) => m.round))];
    for (const r of koRounds) {
      const rm = ko.filter((m) => m.round === r);
      const c = rm.map((m) => m.createdAt.getTime());
      if (c.length && (Math.max(...c) - Math.min(...c)) / 1000 > 5) add("comprovado", "mata-mata", `Rodada ${r} do mata-mata criada em mais de uma etapa.`);
      for (const m of rm) koRows.push(`| ${r}${m.isThirdPlace ? " (3º)" : ""} | ${nm(m.player1Id)} | ${m.player1Id === m.player2Id ? "Avanço automático" : nm(m.player2Id)} | ${m.status} | ${nm(m.winnerId)} | ${m.id} |`);
    }
    const final = ko.filter((m) => !m.isThirdPlace).sort((a, b) => b.round - a.round)[0];
    // Official correction (lib/officialResult): an explicit, audited order by an admin.
    const official = t.officialResult as { order?: string[]; reason?: string; at?: string } | null;
    if (final?.winnerId && official?.order?.[0] && official.order[0] !== final.winnerId) add("comprovado", "resultado", `Correção oficial registrada (${official.at ?? "sem data"}: ${official.reason ?? "sem motivo"}) põe ${nm(official.order[0])} em 1º; o vencedor da final foi ${nm(final.winnerId)}.`);
    const storedFirst = d.participants.find((p) => p.placement === 1)?.userId;
    if (final?.status === "FINISHED" && final.winnerId && storedFirst && storedFirst !== final.winnerId && !official?.order) {
      const swissLeader = atCut[0]?.userId;
      add("comprovado", "resultado", `Colocação gravada em 1º (${nm(storedFirst)}) não é o vencedor da final (${nm(final.winnerId)})${storedFirst === swissLeader ? " — é o líder do suíço (campeão substituído pelo líder)" : ""}.`);
    }
  } else if (t.qualifiers && swissPlayed.length >= swissRounds && t.status === "FINISHED") {
    add("comprovado", "mata-mata", `Torneio finalizado com corte top ${t.qualifiers} configurado, mas sem nenhuma partida de mata-mata.`);
  }

  // Linha do tempo (só eventos registrados)
  const tl: { at: Date; what: string; src: string }[] = [];
  for (const p of d.participants) tl.push({ at: p.createdAt, what: `Inscrição de ${nm(p.userId)}${p.approved === false ? " (não aprovado hoje)" : ""}`, src: "TournamentParticipant.createdAt" });
  for (const r of roundsPlayed) {
    const rm = d.matches.filter((m) => m.round === r);
    tl.push({ at: new Date(Math.min(...rm.map((m) => m.createdAt.getTime()))), what: `Rodada ${r}${r > swissRounds ? " (mata-mata)" : ""} gerada: ${rm.length} partida(s)`, src: "Match.createdAt" });
  }
  for (const l of d.roundLogs) tl.push({ at: l.createdAt, what: `Registro de geração da rodada ${l.round} (regras ${l.rulesVersion}, bye ${nm(l.byeUserId)}, cruzamentos ${l.crossings}${l.exceptionReason ? `, exceção: ${l.exceptionReason}` : ""})`, src: "SwissRoundLog" });
  for (const m of d.matches) if (m.status === "FINISHED" && m.player1Id !== m.player2Id) tl.push({ at: m.updatedAt, what: `Última atualização de ${nm(m.player1Id)} × ${nm(m.player2Id)} (R${m.round}) — vencedor ${nm(m.winnerId)}${m.isWalkover ? " por W.O." : ""}`, src: "Match.updatedAt (inferido como encerramento)" });
  for (const a of d.adminActions) tl.push({ at: a.createdAt, what: `Ação administrativa ${a.kind}: ${a.reason}`, src: "TournamentAdminAction" });
  for (const a of d.auditLogs) tl.push({ at: a.createdAt, what: `Auditoria de partida ${a.op} (${a.actorRole}) em ${a.matchId}`, src: "MatchAuditLog" });
  for (const r of d.reduels) tl.push({ at: r.createdAt, what: `Reduel set ${r.setNumber}, batalha ${r.battle}, tentativa ${r.attempt} em ${r.matchId}`, src: "MatchReduel" });
  for (const x of deploys) tl.push({ at: x.at, what: `Deploy: ${x.label}`, src: "git/Vercel (informado)" });
  tl.sort((a, b) => a.at.getTime() - b.at.getTime());
  const evStart = d.matches.length ? Math.min(...d.matches.map((m) => m.createdAt.getTime())) : 0;
  const evEnd = d.matches.length ? Math.max(...d.matches.map((m) => m.updatedAt.getTime())) : 0;
  const deploysDuring = deploys.filter((x) => x.at.getTime() >= evStart && x.at.getTime() <= evEnd);
  if (deploysDuring.length) add("comprovado", "infraestrutura", `${deploysDuring.length} deploy(s) entre a primeira partida e a última atualização: ${deploysDuring.map((x) => `${BRT(x.at)} ${x.label}`).join(" | ")}. Verificar nos logs da Vercel se houve erro nessas janelas.`);

  return { swissRounds, r1Field, approvedNow, roundsPlayed, swissPlayed, findings, pairingRows, pointRows, koRows, finalRows, tl, nm };
}

function report(d: Data, a: ReturnType<typeof analyze>): string {
  const t = d.tournament;
  const L: string[] = [];
  L.push(`# Investigação do suíço — ${t.name}`, "", `Gerado em ${BRT(new Date())} por scripts/investigar-suico.ts (somente leitura).`, "");
  L.push("## 1. Torneio", "", "| Campo | Valor |", "| --- | --- |");
  const rows: [string, string][] = [
    ["ID", t.id], ["Nome", t.name], ["Organizador", t.organizer?.name ?? "—"], ["Liga", `${t.communitySlug}${t.isPartnership ? " (parceria)" : ""}`],
    ["Formato", t.format], ["Status atual", t.status], ["Início (startDate)", BRT(t.startDate)], ["Criado em", BRT(t.createdAt)],
    ["Inscritos (total)", String(d.participants.length)], ["Aprovados hoje", String(a.approvedNow.length)], ["Jogadores na rodada 1", String(a.r1Field)],
    ["Rodadas suíças (congeladas)", String(t.swissRounds ?? "não congelado")], ["Rodadas suíças realizadas", a.swissPlayed.join(", ") || "—"],
    ["Corte (classificados)", String(t.qualifiers ?? "sem mata-mata")], ["Sets / pontos por set", `${t.setsToWin} / ${t.pointsToWinSet}`],
    ["Mata-mata (sets/pontos)", `${t.day2SetsToWin ?? "—"} / ${t.day2PointsToWinSet ?? "—"}`], ["Arbitragem / telão", `${t.judgingMode} / ${t.displayMode}`],
    ["Versão das regras", `${t.rulesVersion ?? "—"} (código atual: ${SWISS_RULES_VERSION})`], ["Oficial / teste / pontuação dobrada", `${t.isOfficial} / ${t.isTest} / ${t.doubleRankingPoints}`],
  ];
  for (const [k, v] of rows) L.push(`| ${k} | ${String(v).replace(/\|/g, "/")} |`);
  L.push("", "## 2. Ocorrências encontradas", "", "Classificação: **comprovado** (lido nos registros), **inferência** (deduzido de horários) ou **indeterminado**.", "");
  if (!a.findings.length) L.push("Nenhuma inconsistência detectada pelas verificações automáticas. Isso não exclui um problema de exibição ou de condução — compare com o relato da organização.");
  for (const f of a.findings) L.push(`- **${f.sev}** · ${f.area}: ${f.text}`);
  L.push("", "## 3. Linha do tempo (America/Sao_Paulo)", "", "| Quando | Evento | Fonte |", "| --- | --- | --- |");
  for (const e of a.tl) L.push(`| ${BRT(e.at)} | ${e.what.replace(/\|/g, "/")} | ${e.src} |`);
  L.push("", "Limites: a hora de aprovação/remoção de participantes não é registrada (só a inscrição); o encerramento de partida é inferido de `updatedAt`, que também muda em correções.", "");
  L.push("## 4. Pareamento rodada a rodada", "", "Pontos antes = pontos suíços dos dois jogadores antes da rodada (mesma função do sistema).", "", "| Rodada | Jogador A | Jogador B/Bye | Pontos antes | Ocorrência | Evidência |", "| --- | --- | --- | --- | --- | --- |", ...a.pairingRows);
  L.push("", "## 5. Pontos, sets e vencedores (só partidas com observação)", "", "| Rodada | Partida | Sets | Vencedor | Observação | ID |", "| --- | --- | --- | --- | --- | --- |", ...(a.pointRows.length ? a.pointRows : ["| — | — | — | — | nenhuma divergência | — |"]));
  L.push("", "Finalizações que passam da meta do set são normais e não são marcadas.", "");
  L.push("## 6. Classificação suíça recalculada (registros atuais)", "", "| # | Jogador | Pts suíços | V | D | Byes | Batalha | Saldo | Total gravado | Colocação gravada |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  a.finalRows.forEach((r, i) => { const p = d.participants.find((x) => x.userId === r.userId); L.push(`| ${i + 1} | ${a.nm(r.userId)} | ${r.swissPoints} | ${r.wins} | ${r.losses} | ${r.byes} | ${r.battlePoints} | ${r.balance} | ${p?.totalPoints ?? "—"} | ${p?.placement ?? "—"} |`); });
  if (a.koRows.length) L.push("", "## 7. Mata-mata", "", "| Rodada | Jogador A | Jogador B | Status | Vencedor | ID |", "| --- | --- | --- | --- | --- | --- |", ...a.koRows);
  L.push("", "## 8. O que esta ferramenta não determina", "",
    "- O sintoma relatado pela organização (rodada, jogadores, resultado esperado) — necessário para confirmar a causa.",
    "- Logs da Vercel/Supabase (erros, timeouts, conexões) nas janelas da linha do tempo.",
    "- Se um reencontro ou cruzamento foi decisão administrativa fora do sistema.",
    "- Como a organização deve retificar o resultado esportivo: isso não decorre só da correção do software.");
  return L.join("\n") + "\n";
}

function loadDeploys(): { at: Date; label: string }[] {
  try {
    if (DEPLOYS && existsSync(DEPLOYS)) {
      return readFileSync(DEPLOYS, "utf8").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [at, ...rest] = l.split(/\s+/); return { at: new Date(at), label: rest.join(" ") }; }).filter((x) => !Number.isNaN(x.at.getTime()));
    }
    const out = execFileSync("git", ["log", "--since=2026-01-01", "--format=%cI %h %s"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return out.split("\n").filter(Boolean).map((l) => { const [at, ...rest] = l.split(" "); return { at: new Date(at), label: `${rest.join(" ")} (horário do commit; confirmar na Vercel)` }; });
  } catch { return []; }
}

(async () => {
  let id = TORNEIO;
  if (!id) {
    const c = await readOnly(findCandidates);
    console.log(`Torneios ${LIGA.toUpperCase()} em ${DATA} (America/Sao_Paulo): ${c.length}`);
    for (const x of c) console.log(`- ${x.id} · ${x.name} · ${x.status} · ${x.format} · início ${BRT(x.startDate)} · org. ${x.organizer?.name ?? "—"} · ${x._count.participants} inscritos · ${x._count.matches} partidas${x.isTest ? " · TESTE" : ""}`);
    if (c.length !== 1) { console.log(c.length ? "\nMais de um candidato: confirme o torneio afetado e rode de novo com --torneio <id>." : "\nNenhum torneio encontrado: confira a data, a liga ou use --torneio."); await prisma.$disconnect(); return; }
    id = c[0].id;
  }
  const d = await readOnly((tx) => load(tx, id!));
  if (!d) { console.error("Torneio não encontrado."); process.exit(1); }
  const a = analyze(d, loadDeploys());
  const dir = SAIDA ?? join("investigacao", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "evidencias.json"), JSON.stringify(d, null, 2));
  writeFileSync(join(dir, "relatorio.md"), report(d, a));
  console.log(`\n${d.tournament.name} (${id}): ${a.findings.length} ocorrência(s). Arquivos em ${dir}/ (evidencias.json, relatorio.md).`);
  for (const f of a.findings.slice(0, 15)) console.log(`- [${f.sev}] ${f.area}`);
  await prisma.$disconnect();
})().catch(async (e) => { console.error("Falha:", e instanceof Error ? e.message.split("\n")[0] : e); await prisma.$disconnect(); process.exit(1); });
