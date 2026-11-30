// Scoring panel wording (lib/finishGuide) — values always passed in from the rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FINISH_GUIDE, finishAria, finishButtonText, lastLaunchShort, misslaunchHint, scoredText } from "../src/lib/finishGuide.ts";

test("finish buttons: name, value from the rules and what it means", () => {
  assert.equal(finishButtonText("SPIN_FINISH", 1), "Spin · +1");
  assert.equal(finishButtonText("EXTREME_FINISH", 3), "Xtreme · +3");
  assert.equal(finishButtonText("OVER_FINISH", 5), "Over · +5", "the value is whatever the rules say");
  assert.equal(FINISH_GUIDE.SPIN_FINISH.hint, "Parou de girar");
  assert.equal(FINISH_GUIDE.OVER_FINISH.hint, "Saiu da arena");
  assert.equal(FINISH_GUIDE.BURST_FINISH.hint, "Desmontou");
  assert.equal(FINISH_GUIDE.EXTREME_FINISH.hint, "Saída pela zona Xtreme");
});

test("misslaunch says who erred and who receives the point", () => {
  assert.equal(misslaunchHint("Dominic", "Ana", 1), "Erro de lançamento de Ana → +1 para Dominic");
  assert.equal(finishAria("MISSLAUNCH", 1, "Dominic", "Ana"), "+1 Misslaunch para Dominic — erro de lançamento de Ana");
  assert.equal(finishAria("OVER_FINISH", 2, "Dominic"), "+2 Over para Dominic — saiu da arena");
});

test("feedback and undo name the player and the finish", () => {
  assert.equal(scoredText("Dominic", "OVER_FINISH", 2), "+2 Over para Dominic");
  assert.equal(lastLaunchShort("Dominic", "OVER_FINISH", 2), "Dominic · Over · +2");
});
