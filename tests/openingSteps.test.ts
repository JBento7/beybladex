// Scoreboard opening steps (lib/openingSteps).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openingPlan, parseVarPref, stepLabel, varPrefKey } from "../src/lib/openingSteps.ts";

const base = { finished: false, battlesPlayed: false, sidesSet: false, varPref: null, cameraLive: false } as const;

test("first preparation asks VAR, then B side", () => {
  assert.deepEqual(openingPlan(base), { varStep: "ask", sidesStep: true });
  assert.equal(stepLabel("var", 2), "1 de 2 · VAR");
  assert.equal(stepLabel("sides", 2), "2 de 2 · Lados dos jogadores");
  assert.equal(stepLabel("sides", 1), "Lados dos jogadores");
});

test("reopening: sides kept, VAR choice restored without turning the camera on", () => {
  assert.deepEqual(openingPlan({ ...base, sidesSet: true, varPref: "on" }), { varStep: "resume", sidesStep: false }, "asks to continue with/without VAR");
  assert.deepEqual(openingPlan({ ...base, sidesSet: true, varPref: "off" }), { varStep: null, sidesStep: false }, "no question at all");
  assert.deepEqual(openingPlan({ ...base, sidesSet: true, varPref: "on", cameraLive: true }), { varStep: null, sidesStep: false });
  assert.deepEqual(openingPlan({ ...base, varPref: "off" }), { varStep: null, sidesStep: true }, "VAR answered, sides still missing");
});

test("matches under way or finished are not interrupted", () => {
  assert.deepEqual(openingPlan({ ...base, battlesPlayed: true }), { varStep: null, sidesStep: false }, "older match without sides: existing safe-moment chooser");
  assert.deepEqual(openingPlan({ ...base, finished: true, varPref: "on" }), { varStep: null, sidesStep: false });
});

test("preference parsing", () => {
  assert.equal(parseVarPref("on"), "on");
  assert.equal(parseVarPref("x"), null);
  assert.equal(varPrefKey("m1"), "lbl:var:partida:m1");
});
