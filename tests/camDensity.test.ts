// VAR paisagem compaction levels (lib/camDensity) — mirror of the CSS container queries.
import { test } from "node:test";
import assert from "node:assert/strict";
import { densityFor, textScale } from "../src/lib/camDensity.ts";

test("levels come from the column height in CSS px, never from the device", () => {
  assert.equal(densityFor(520), 0);
  assert.equal(densityFor(441), 0);
  assert.equal(densityFor(440), 1);
  assert.equal(densityFor(381), 1);
  assert.equal(densityFor(380), 2);
  assert.equal(densityFor(320), 3);
  assert.equal(densityFor(200), 3, "below: the buttons area scrolls (no 2×2 grid)");
});

test("text enlarged by the browser is reported, not hidden", () => {
  assert.equal(textScale(20, 16), 1.25);
  assert.equal(textScale(16, 16), 1);
  assert.equal(textScale(0, 16), 1);
});
