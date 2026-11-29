import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import type { Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import Navbar from "@/components/Navbar";
import AutoRefresh from "@/components/AutoRefresh";
import { Suspense } from "react";
import RememberJudgePage from "./RememberJudgePage";
import { isJudgeAccount, judgeCommunity } from "@/lib/judgeAccount";
import { actorOf } from "@/lib/matchAccess";
import { decideMatchOp } from "@/lib/matchPolicy";
import { matchPhaseLabel } from "@/lib/matchLabel";
import { groupByArena } from "@/lib/judgeArenas";
import { DISPLAY_MODE_LABEL, effectiveDisplayMode } from "@/lib/displayMode";
import {
  arenaCards, arenaLabel, judgeHref, judgeReturnFor, legacyRedirect, parseArena, parseTab, tournamentKind,
  type ArenaSel, type JudgeTab,
} from "@/lib/judgeNav";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Juiz" };

// Judge area (docs/JUIZ-TELAO.md §5), one step at a time:
//   /juiz                       → active tournaments (tabs Oficiais/BeyEncontros/Teste)
//   /juiz?torneio=ID            → that tournament's arenas, with counters
//   /juiz?torneio=ID&arena=2    → that arena's matches → "Arbitrar"
// Each step loads only its own data, and access is checked HERE on every
// request (tournament visibility + lib/matchPolicy per match): the URL is just
// a selection. Nothing is opened, started or recorded by navigating; the
// scoreboard opens only on "Arbitrar"/"Continuar arbitragem" and comes back
// to the same arena when closed (?voltar=).

type SP = { aba?: string; torneio?: string; arena?: string };

export default async function JudgeHome(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams;
  const legacy = legacyRedirect(sp);
  if (legacy) redirect(legacy); // old "?arena=<torneio>~<n>" links
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/juiz");

  const tab = parseTab(sp.aba);
  const tournamentId = typeof sp.torneio === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sp.torneio) ? sp.torneio : null;
  const arenaSel = tournamentId ? parseArena(sp.arena) : null;
  const email = session.user.email;
  const community = isJudgeAccount(email) ? judgeCommunity(email) : session.user.homeCommunity ?? "lbl";
  // Which events this account may see in the judge area (unchanged rule).
  const visible: Prisma.TournamentWhereInput = { OR: [{ communitySlug: community }, { isPartnership: true }, { isTest: true }, { isOfficial: false }] };

  return (
    <div className="min-h-screen bg-[#0f0f0f]">
      <Navbar />
      {/* Re-renders this same URL when data changes: the selection is kept. */}
      <AutoRefresh url="/api/tournaments/version" intervalMs={10000} />
      <Suspense fallback={null}><RememberJudgePage /></Suspense>
      <main className="max-w-2xl mx-auto px-4 py-6">
        {!tournamentId
          ? <TournamentsStep tab={tab} community={community} visible={visible} />
          : <TournamentStep tab={tab} tournamentId={tournamentId} arena={arenaSel} visible={visible} session={session} />}
      </main>
    </div>
  );
}

// ── Step 1: tournaments ──
async function TournamentsStep({ tab, community, visible }: { tab: JudgeTab; community: string; visible: Prisma.TournamentWhereInput }) {
  const all = await prisma.tournament.findMany({
    where: { status: { in: ["IN_PROGRESS", "REGISTRATION"] }, ...visible },
    select: { id: true, name: true, status: true, isTest: true, isOfficial: true, isPartnership: true, communitySlug: true, displayMode: true, _count: { select: { participants: true } } },
    orderBy: { createdAt: "desc" },
  });
  const tabOf = (t: (typeof all)[number]): JudgeTab | null =>
    t.isTest ? "teste" : !t.isOfficial ? "beyencontro" : t.communitySlug === community || t.isPartnership ? "oficial" : null;
  const inTab = (k: JudgeTab) => all.filter((t) => tabOf(t) === k);
  const running = inTab(tab).filter((t) => t.status === "IN_PROGRESS");
  const waiting = inTab(tab).filter((t) => t.status === "REGISTRATION");
  const TABS: { key: JudgeTab; label: string; empty: string }[] = [
    { key: "oficial", label: "Oficiais", empty: "Nenhum torneio oficial em andamento agora." },
    { key: "beyencontro", label: "BeyEncontros", empty: "Nenhum BeyEncontro em andamento agora." },
    { key: "teste", label: "Teste", empty: "Nenhum torneio de teste em andamento." },
  ];
  return (
    <>
      <Crumbs items={[{ label: "Torneios" }]} />
      <h1 className="text-xl font-bold text-white mb-1">Torneios ativos</h1>
      <p className="text-gray-500 text-sm mb-4">Escolha o torneio, depois a arena e a partida. O placar só abre quando você tocar em Arbitrar.</p>
      <div className="flex gap-2 mb-5" role="tablist" aria-label="Tipo de torneio">
        {TABS.map((x) => (
          <Link key={x.key} href={judgeHref({ tab: x.key })} role="tab" aria-selected={tab === x.key}
            className={`flex-1 text-center min-h-[44px] inline-flex items-center justify-center px-1 rounded-xl text-sm font-bold ${tab === x.key ? "bg-[var(--accent)] text-black" : "bg-card text-gray-400 border border-line"}`}>
            {x.label} ({inTab(x.key).filter((t) => t.status === "IN_PROGRESS").length})
          </Link>
        ))}
      </div>
      {running.length === 0 ? (
        <Empty text={TABS.find((x) => x.key === tab)!.empty} action={{ href: judgeHref({ tab }), label: "Atualizar" }} />
      ) : (
        <ul className="flex flex-col gap-3">
          {running.map((t) => (
            <li key={t.id} className="rounded-2xl border border-line bg-card p-4">
              <div className="text-lg font-black text-white break-words">{t.name}</div>
              <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] font-bold">
                <Chip>{(t.communitySlug ?? "—").toUpperCase()}</Chip>
                <Chip>{tournamentKind(t)}</Chip>
                <Chip tone="ok">● Em andamento</Chip>
                <ModeChip mode={t.displayMode} />
              </div>
              <div className="mt-1 text-xs text-gray-500">{t._count.participants} jogadores</div>
              <Link href={judgeHref({ tab, tournamentId: t.id })} className="mt-3 w-full min-h-[48px] inline-flex items-center justify-center rounded-xl bg-brand-red text-white font-bold">
                Ver arenas<span className="sr-only"> · {t.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <section className="mt-8" aria-labelledby="aguardando">
          <h2 id="aguardando" className="text-sm font-bold text-gray-400 mb-1">Aguardando início</h2>
          <p className="text-xs text-gray-600 mb-3">A arbitragem é liberada quando o organizador iniciar.</p>
          <ul className="flex flex-col gap-2">
            {waiting.map((t) => (
              <li key={t.id} className="p-3 rounded-xl bg-card border border-line opacity-70">
                <div className="text-gray-300 font-semibold text-sm break-words">{t.name}</div>
                <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] font-bold">
                  <Chip>{(t.communitySlug ?? "—").toUpperCase()}</Chip><Chip>{tournamentKind(t)}</Chip><Chip tone="wait">◐ Inscrições</Chip><ModeChip mode={t.displayMode} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

// ── Steps 2 and 3: one tournament (its arenas, or one arena's matches) ──
async function TournamentStep({ tab, tournamentId, arena, visible, session }: {
  tab: JudgeTab; tournamentId: string; arena: ArenaSel | null; visible: Prisma.TournamentWhereInput;
  session: NonNullable<Awaited<ReturnType<typeof getServerSession<typeof authOptions>>>>;
}) {
  const back = { href: judgeHref({ tab }), label: "← Voltar aos torneios" };
  const t = await prisma.tournament.findFirst({
    where: { id: tournamentId, ...visible },
    select: { id: true, name: true, status: true, arenas: true, displayMode: true, format: true, swissRounds: true, organizerId: true, isOfficial: true, isTest: true, communitySlug: true, isPartnership: true, judgingMode: true },
  });
  if (!t) {
    return (<><Crumbs items={[{ label: "Torneios", href: back.href }]} /><Empty text="Você não tem acesso a este torneio, ou ele não existe." action={back} /></>);
  }
  const crumbs = [{ label: "Torneios", href: back.href }, { label: t.name, href: arena != null ? judgeHref({ tab, tournamentId: t.id }) : undefined }, ...(arena != null ? [{ label: arenaLabel(arena) }] : [])];
  if (t.status === "FINISHED") return (<><Crumbs items={crumbs} /><Title t={t} arena={arena} /><Empty text="Este torneio foi encerrado." action={back} /></>);
  if (t.status !== "IN_PROGRESS") return (<><Crumbs items={crumbs} /><Title t={t} arena={arena} /><Empty text="Este torneio ainda não começou: a arbitragem é liberada quando o organizador iniciar." action={back} /></>);

  // Matches of THIS tournament (and of this arena, at step 3), filtered by the
  // same permission the scoring API enforces. Counters use exactly this list.
  const actor = actorOf(session);
  const me = session.user.id;
  const [rows, entry] = await Promise.all([
    prisma.match.findMany({
      where: {
        tournamentId: t.id, status: { in: ["IN_PROGRESS", "PENDING"] },
        ...(arena === "sem" ? { arena: null } : typeof arena === "number" ? { arena } : {}),
      },
      select: {
        id: true, tournamentId: true, status: true, round: true, arena: true, slot: true, judgeId: true, onAirAt: true, isThirdPlace: true, player1Id: true, player2Id: true,
        player1: { select: { name: true, bladerName: true } }, player2: { select: { name: true, bladerName: true } },
        judge: { select: { name: true, bladerName: true } },
      },
      orderBy: [{ round: "asc" }, { slot: "asc" }, { arena: "asc" }, { createdAt: "asc" }],
      take: 400,
    }),
    prisma.tournamentParticipant.findFirst({ where: { userId: me, tournamentId: t.id, approved: { not: false } }, select: { id: true } }),
  ]);
  const playable = rows.filter((m) => m.player1Id !== m.player2Id && decideMatchOp(actor, { judgeId: m.judgeId, player1Id: m.player1Id, player2Id: m.player2Id, tournament: t, actorIsParticipant: !!entry }, "score").allowed);
  const groups = groupByArena(playable.map((m) => ({ ...m, tournamentName: t.name })), me);

  if (arena == null) {
    const cards = arenaCards(t.arenas, groups.map((g) => ({ arena: g.arena, live: g.live, waiting: g.waiting })));
    return (
      <>
        <Crumbs items={crumbs} />
        <Link href={back.href} className="inline-flex items-center min-h-[44px] px-4 mb-3 rounded-xl border border-line bg-card text-gray-200 font-bold text-sm">{back.label}</Link>
        <Title t={t} arena={null} />
        {cards.length === 0 ? <Empty text="Nenhuma partida disponível neste torneio." action={back} /> : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {cards.map((c) => {
              const none = c.live + c.waiting === 0;
              return (
                <li key={String(c.arena)} className="rounded-2xl border border-line bg-card p-4">
                  <div className="text-2xl font-black text-white">{arenaLabel(c.arena)}</div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm font-bold">
                    <span className={c.live ? "text-green-300" : "text-gray-500"}>{c.live ? "● " : "○ "}{c.live} em andamento</span>
                    <span className={c.waiting ? "text-amber-200" : "text-gray-500"}>{c.waiting ? "◐ " : "○ "}{c.waiting} aguardando</span>
                  </div>
                  {none && <div className="mt-1 text-xs text-gray-500">Sem partidas disponíveis</div>}
                  <Link href={judgeHref({ tab, tournamentId: t.id, arena: c.arena })} className={`mt-3 w-full min-h-[48px] inline-flex items-center justify-center rounded-xl font-bold ${none ? "border border-line text-gray-300" : "bg-brand-red text-white"}`}>
                    Ver partidas<span className="sr-only"> · {arenaLabel(c.arena)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </>
    );
  }

  const g = groups[0] ?? null; // only this arena's matches were loaded
  const backArenas = { href: judgeHref({ tab, tournamentId: t.id }), label: "← Voltar às arenas" };
  const returnTo = judgeReturnFor(t.id, arena === "sem" ? null : arena, tab);
  const onAir = (m: { onAirAt: Date | null }) => !!m.onAirAt && Date.now() - m.onAirAt.getTime() < 25000;
  return (
    <>
      <Crumbs items={crumbs} />
      <Link href={backArenas.href} className="inline-flex items-center min-h-[44px] px-4 mb-3 rounded-xl border border-line bg-card text-gray-200 font-bold text-sm">{backArenas.label}</Link>
      <Title t={t} arena={arena} />
      {g && <p className="text-sm font-bold mb-3"><span className="text-green-300">● {g.live} em andamento</span> <span className="text-gray-500">·</span> <span className="text-amber-200">◐ {g.waiting} aguardando</span></p>}
      {!g ? <Empty text="Nenhuma partida disponível nesta arena." action={backArenas} /> : (
        <>
          {g.mine.length > 0 && <MatchGroup title="Minhas partidas atribuídas" rows={g.mine} me={me} onAir={onAir} t={t} returnTo={returnTo} highlight />}
          {g.others.length > 0 && <MatchGroup title="Outras partidas que posso arbitrar" rows={g.others} me={me} onAir={onAir} t={t} returnTo={returnTo} />}
        </>
      )}
    </>
  );
}

type T = { id: string; name: string; displayMode: string | null; format: string; swissRounds: number | null };
function Title({ t, arena }: { t: T; arena: ArenaSel | null }) {
  return (
    <div className="mb-3">
      <h1 className="text-2xl font-black text-white break-words">{arena != null ? `${t.name} · ${arenaLabel(arena)}` : t.name}</h1>
      <div className="mt-1"><ModeChip mode={t.displayMode} /></div>
    </div>
  );
}

function Crumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Localização" className="mb-3 text-xs text-gray-400">
      <ol className="flex flex-wrap items-center gap-1">
        {items.map((it, i) => (
          <li key={i} className="flex items-center gap-1 min-w-0">
            {i > 0 && <span aria-hidden="true">›</span>}
            {it.href ? <Link href={it.href} className="underline underline-offset-2 min-h-[32px] inline-flex items-center truncate max-w-[14rem]">{it.label}</Link>
              : <span aria-current={i === items.length - 1 ? "page" : undefined} className="text-gray-200 font-bold truncate max-w-[14rem]">{it.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Empty({ text, action }: { text: string; action?: { href: string; label: string } }) {
  return (
    <div className="text-center text-gray-400 py-10 border border-line rounded-2xl">
      {text}
      {action && <div className="mt-3"><Link href={action.href} className="inline-flex min-h-[44px] items-center px-4 rounded-xl border border-line text-gray-200 font-bold">{action.label}</Link></div>}
    </div>
  );
}

function Chip({ children, tone }: { children: React.ReactNode; tone?: "ok" | "wait" }) {
  return <span className={`px-2 py-0.5 rounded-full border ${tone === "ok" ? "border-green-500/40 text-green-300" : tone === "wait" ? "border-amber-500/40 text-amber-200" : "border-line text-gray-300"}`}>{children}</span>;
}
function ModeChip({ mode }: { mode: string | null }) {
  const m = effectiveDisplayMode(mode);
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${m === "ARENA" ? "border-sky-500/40 text-sky-200" : "border-emerald-500/40 text-emerald-200"}`}>
      <span aria-hidden="true">{m === "ARENA" ? "📺" : "📱"}</span>{DISPLAY_MODE_LABEL[m]}
    </span>
  );
}

type JudgeMatchRow = {
  id: string; tournamentId: string; status: string; round: number; arena: number | null; judgeId: string | null; onAirAt: Date | null; isThirdPlace: boolean;
  player1: { name: string; bladerName: string | null }; player2: { name: string; bladerName: string | null };
  judge: { name: string; bladerName: string | null } | null;
};

function MatchGroup({ title, rows, me, onAir, t, returnTo, highlight = false }: { title: string; rows: JudgeMatchRow[]; me: string; onAir: (m: JudgeMatchRow) => boolean; t: T; returnTo: string; highlight?: boolean }) {
  return (
    <div className="mb-4">
      <h2 className="text-sm font-bold text-gray-300 mb-2">{title}</h2>
      <ul className="flex flex-col gap-2">
        {rows.map((m) => {
          const live = m.status === "IN_PROGRESS";
          const otherJudgeOpen = onAir(m) && m.judgeId !== me && m.judgeId !== null;
          const situation = live ? (onAir(m) ? "Em andamento · placar aberto" : "Em andamento") : otherJudgeOpen ? "Placar aberto por outro juiz" : m.judgeId ? "Aguardando chamada" : "Aguardando juiz";
          return (
            <li key={m.id} className={`rounded-2xl border p-3 ${highlight ? "border-[var(--accent)] bg-card" : "border-line bg-card"}`}>
              <div className="text-xs text-gray-400">{matchPhaseLabel({ format: t.format, round: m.round, swissRounds: t.swissRounds, isThirdPlace: m.isThirdPlace })}</div>
              <div className="mt-1 text-base font-bold text-white break-words">
                {m.player1.bladerName || m.player1.name} <span className="text-gray-500">×</span> {m.player2.bladerName || m.player2.name}
              </div>
              {m.judge && <div className="text-xs text-gray-400 mt-0.5">Juiz: {m.judge.bladerName || m.judge.name}{m.judgeId === me ? " (você)" : ""}</div>}
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className={`text-xs font-bold ${live ? "text-green-300" : "text-gray-400"}`}>{live ? "● " : "○ "}{situation}</span>
                <Link
                  href={`/tournaments/${m.tournamentId}?aba=partidas&placar=${m.id}&voltar=${encodeURIComponent(returnTo)}`}
                  className="shrink-0 min-h-[44px] inline-flex items-center px-4 rounded-xl bg-brand-red text-white font-bold text-sm"
                >
                  {live && m.judgeId === me ? "Continuar arbitragem" : "Arbitrar"}
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
