// Scoreboard opening steps (docs/ABERTURA-PLACAR.md): "1 de 2 · VAR" and
// "2 de 2 · Lados dos jogadores", before "Iniciar batalha" is offered.
// Pure, no imports (unit-tested by Node: tests/openingSteps.test.ts).
// Answering never starts a battle, a recording or a command to the Arena.

export type VarPref = "on" | "off" | null;
/** Per match AND device (localStorage): restoring it never turns the camera on. */
export const varPrefKey = (matchId: string) => `lbl:var:partida:${matchId}`;
export function parseVarPref(v: unknown): VarPref {
  return v === "on" || v === "off" ? v : null;
}

export type VarStep = "ask" | "resume" | null;
export type OpeningPlan = { varStep: VarStep; sidesStep: boolean };

/**
 * What to ask when the scoreboard opens:
 *  - first preparation (no battle yet, no saved choice): "Deseja usar o VAR?";
 *  - saved "on" and the camera is off: "Continuar com VAR / sem VAR" (explicit tap);
 *  - saved "off", camera already live, or an older match under way: no VAR question;
 *  - B side only while sides are missing AND no battle was played (the server
 *    rules for changing sides later stay as they are).
 */
export function openingPlan(s: { finished: boolean; battlesPlayed: boolean; sidesSet: boolean; varPref: VarPref; cameraLive: boolean }): OpeningPlan {
  if (s.finished) return { varStep: null, sidesStep: false };
  const varStep: VarStep = s.cameraLive ? null : s.varPref === "on" ? "resume" : s.varPref === "off" ? null : s.battlesPlayed ? null : "ask";
  return { varStep, sidesStep: !s.sidesSet && !s.battlesPlayed };
}

/** Progress label: numbered only when both steps are part of this opening. */
export function stepLabel(step: "var" | "sides", total: number): string {
  const name = step === "var" ? "VAR" : "Lados dos jogadores";
  return total > 1 ? `${step === "var" ? 1 : 2} de 2 · ${name}` : name;
}
