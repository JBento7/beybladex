// Judge area navigation (docs/JUIZ-TELAO.md §5): Início → Torneios ativos →
// Arenas do torneio → Partidas da arena → Arbitrar. The selection lives in the
// URL (/juiz, /juiz?torneio=ID, /juiz?torneio=ID&arena=2), so the browser Back
// button, the automatic refresh and the way back from the scoreboard keep it.
// Pure, no imports: unit-tested by Node (tests/judgeNav.test.ts). The URL is
// only a selection — every page checks access on the server.

export type JudgeTab = "oficial" | "beyencontro" | "teste";
export type ArenaSel = number | "sem";

export function parseTab(v: unknown): JudgeTab {
  return v === "teste" ? "teste" : v === "beyencontro" ? "beyencontro" : "oficial";
}

/** "2" → 2, "sem" → "sem" (matches without an arena); anything else → null. */
export function parseArena(v: unknown): ArenaSel | null {
  if (v === "sem") return "sem";
  if (typeof v === "string" && /^\d{1,3}$/.test(v)) { const n = Number(v); return n >= 1 ? n : null; }
  return null;
}

/** Old links: /juiz?arena=<tournamentId>~<n|sem> → new ?torneio=…&arena=… */
export function legacyRedirect(params: { aba?: string; torneio?: string; arena?: string }): string | null {
  const a = params.arena;
  if (!a || !a.includes("~") || params.torneio) return null;
  const [tid, ar] = a.split("~");
  if (!tid || !/^[A-Za-z0-9_-]{1,64}$/.test(tid)) return judgeHref({ tab: parseTab(params.aba) });
  return judgeHref({ tab: parseTab(params.aba), tournamentId: tid, arena: parseArena(ar ?? "") ?? undefined });
}

export function judgeHref(s: { tab?: JudgeTab; tournamentId?: string | null; arena?: ArenaSel | null }): string {
  const q: string[] = [];
  if (s.tab && s.tab !== "oficial") q.push(`aba=${s.tab}`);
  if (s.tournamentId) {
    q.push(`torneio=${encodeURIComponent(s.tournamentId)}`);
    if (s.arena != null) q.push(`arena=${s.arena}`);
  }
  return q.length ? `/juiz?${q.join("&")}` : "/juiz";
}

/** Where the scoreboard returns when closed: the matches of the same arena. */
export function judgeReturnFor(tournamentId: string, arena: number | null | undefined, tab?: JudgeTab): string {
  return judgeHref({ tab, tournamentId, arena: arena != null && arena >= 1 ? arena : "sem" });
}

/** sessionStorage key: the judge-area page last on screen in this tab. */
export const JUDGE_LAST_PAGE_KEY = "lbl-judge-last-page";

/** Closing the scoreboard: step back in history when it was opened from that very page. */
export function closeAction(returnTo: string | null, lastJudgePage: string | null): "back" | "replace" | "refresh" {
  if (!returnTo) return "refresh";
  return lastJudgePage === returnTo ? "back" : "replace";
}

/** Only a judge-area path is accepted as a way back (no other site, no other page). */
export function safeJudgeReturn(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 300) return null;
  if (!/^\/juiz(\?[A-Za-z0-9_=&%.~-]*)?$/.test(raw)) return null;
  return raw;
}

export type TournamentKind = "Oficial" | "BeyEncontro" | "Teste";
export function tournamentKind(t: { isTest: boolean; isOfficial: boolean }): TournamentKind {
  return t.isTest ? "Teste" : t.isOfficial ? "Oficial" : "BeyEncontro";
}

export type ArenaCount = { arena: ArenaSel; live: number; waiting: number };
/**
 * Arena cards of ONE tournament: every configured arena (1..arenas), plus any
 * other number a match uses, numerically; "Sem arena definida" last when some
 * match has no arena. Counts come from the matches the user may operate.
 */
export function arenaCards(configured: number | null | undefined, counts: { arena: number | null; live: number; waiting: number }[]): ArenaCount[] {
  const map = new Map<ArenaSel, ArenaCount>();
  for (let i = 1; i <= Math.max(0, Math.min(configured ?? 0, 64)); i++) map.set(i, { arena: i, live: 0, waiting: 0 });
  for (const c of counts) {
    const key: ArenaSel = c.arena != null && c.arena >= 1 ? c.arena : "sem";
    const cur = map.get(key) ?? { arena: key, live: 0, waiting: 0 };
    map.set(key, { arena: key, live: cur.live + c.live, waiting: cur.waiting + c.waiting });
  }
  const list = [...map.values()];
  return [...list.filter((a) => a.arena !== "sem").sort((a, b) => (a.arena as number) - (b.arena as number)), ...list.filter((a) => a.arena === "sem")];
}

export const arenaLabel = (a: ArenaSel) => (a === "sem" ? "Sem arena definida" : `Arena ${a}`);
