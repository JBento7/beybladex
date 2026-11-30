// VAR orientation (lib/varOrientation): explicit, never switched by rotation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canChangeOrientation, parseVarOrient, varArrangement } from "../src/lib/varOrientation.ts";

test("retrato stays retrato whatever the device does", () => {
  assert.deepEqual(varArrangement("retrato", false), { arrangement: "retrato", hint: null });
  const lying = varArrangement("retrato", true);
  assert.equal(lying.arrangement, "retrato", "rotating never switches the chosen layout");
  assert.match(lying.hint!, /em pé/);
});

test("paisagem: three columns when horizontal; instruction (not a switch) when vertical", () => {
  assert.deepEqual(varArrangement("paisagem", true), { arrangement: "paisagem", hint: null });
  const up = varArrangement("paisagem", false);
  assert.match(up.hint!, /deite o aparelho/);
});

test("preference parsing and change only between recordings", () => {
  assert.equal(parseVarOrient("retrato"), "retrato");
  assert.equal(parseVarOrient("x"), null);
  assert.equal(canChangeOrientation(false).ok, true);
  assert.equal(canChangeOrientation(true).ok, false);
});
