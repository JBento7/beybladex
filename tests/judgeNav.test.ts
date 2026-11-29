// Judge navigation: URL per step, old links, safe way back, arena cards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { arenaCards, judgeHref, judgeReturnFor, legacyRedirect, parseArena, safeJudgeReturn, tournamentKind } from "../src/lib/judgeNav.ts";

test("URLs per step and parsing", () => {
  assert.equal(judgeHref({}), "/juiz");
  assert.equal(judgeHref({ tab: "teste", tournamentId: "t1" }), "/juiz?aba=teste&torneio=t1");
  assert.equal(judgeHref({ tournamentId: "t1", arena: 2 }), "/juiz?torneio=t1&arena=2");
  assert.equal(judgeReturnFor("t1", null), "/juiz?torneio=t1&arena=sem");
  assert.equal(parseArena("2"), 2);
  assert.equal(parseArena("sem"), "sem");
  assert.equal(parseArena("0"), null);
  assert.equal(parseArena("2; drop"), null);
});

test("old links are redirected safely", () => {
  assert.equal(legacyRedirect({ arena: "t1~3" }), "/juiz?torneio=t1&arena=3");
  assert.equal(legacyRedirect({ arena: "t1~sem", aba: "teste" }), "/juiz?aba=teste&torneio=t1&arena=sem");
  assert.equal(legacyRedirect({ arena: "2" }), null, "new format untouched");
  assert.equal(legacyRedirect({ arena: "<x>~1" }), "/juiz");
});

test("the scoreboard only returns into the judge area", () => {
  assert.equal(safeJudgeReturn("/juiz?torneio=t1&arena=2"), "/juiz?torneio=t1&arena=2");
  assert.equal(safeJudgeReturn("/juiz"), "/juiz");
  assert.equal(safeJudgeReturn("https://evil.example/juiz"), null);
  assert.equal(safeJudgeReturn("//evil.example"), null);
  assert.equal(safeJudgeReturn("/admin"), null);
  assert.equal(safeJudgeReturn("/juiz?x=<script>"), null);
});

test("arena cards: configured + used, numeric order, 'sem arena' last; kinds", () => {
  const cards = arenaCards(3, [{ arena: 2, live: 1, waiting: 2 }, { arena: null, live: 0, waiting: 1 }, { arena: 5, live: 0, waiting: 1 }]);
  assert.deepEqual(cards.map((c) => c.arena), [1, 2, 3, 5, "sem"]);
  assert.deepEqual(cards[1], { arena: 2, live: 1, waiting: 2 });
  assert.deepEqual(cards[0], { arena: 1, live: 0, waiting: 0 }, "configured arena without matches is shown");
  assert.equal(tournamentKind({ isTest: true, isOfficial: true }), "Teste");
  assert.equal(tournamentKind({ isTest: false, isOfficial: false }), "BeyEncontro");
});

test("closing the scoreboard: back when opened from that page, else replace, never push", async () => {
  const { closeAction } = await import("../src/lib/judgeNav.ts");
  assert.equal(closeAction("/juiz?torneio=t&arena=1", "/juiz?torneio=t&arena=1"), "back");
  assert.equal(closeAction("/juiz?torneio=t&arena=1", "/juiz?torneio=t&arena=2"), "replace", "opened from another place (link, reload)");
  assert.equal(closeAction("/juiz?torneio=t&arena=1", null), "replace", "no storage");
  assert.equal(closeAction(null, "/juiz"), "refresh", "not opened from the judge area");
});
