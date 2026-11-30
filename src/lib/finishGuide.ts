// Scoring panel wording (docs/PLACAR-CLAREZA.md). Pure, no imports
// (tests/finishGuide.test.ts). The POINT VALUES are never defined here: they
// always come from the system rules (lib/scoring FINISH_TYPE_POINTS) and are
// passed in by the caller.

export type FinishKey = "SPIN_FINISH" | "OVER_FINISH" | "BURST_FINISH" | "EXTREME_FINISH" | "MISSLAUNCH";

export const FINISH_GUIDE: Record<FinishKey, { label: string; hint: string }> = {
  SPIN_FINISH: { label: "Spin", hint: "Parou de girar" },
  OVER_FINISH: { label: "Over", hint: "Saiu da arena" },
  BURST_FINISH: { label: "Burst", hint: "Desmontou" },
  EXTREME_FINISH: { label: "Xtreme", hint: "Saída pela zona Xtreme" },
  MISSLAUNCH: { label: "Misslaunch", hint: "Erro de lançamento do adversário" },
};

const g = (t: string) => FINISH_GUIDE[t as FinishKey] ?? { label: t, hint: "" };

/** "Spin · +1" */
export function finishButtonText(type: string, points: number): string {
  return `${g(type).label} · +${points}`;
}

/** Misslaunch button explanation: who erred, who receives the point. */
export function misslaunchHint(scorerName: string, opponentName: string, points: number): string {
  return `Erro de lançamento de ${opponentName} → +${points} para ${scorerName}`;
}

/** Accessible name of a finish button: "+2 Over para Dominic — saiu da arena". */
export function finishAria(type: string, points: number, scorerName: string, opponentName?: string): string {
  const base = `+${points} ${g(type).label} para ${scorerName}`;
  if (type === "MISSLAUNCH" && opponentName) return `${base} — erro de lançamento de ${opponentName}`;
  const h = g(type).hint;
  return h ? `${base} — ${h.toLowerCase()}` : base;
}

/** Feedback after the server confirmed: "+2 Over para Dominic". */
export function scoredText(name: string, type: string, points: number): string {
  return `+${points} ${g(type).label} para ${name}`;
}

/** Last launch, next to "Desfazer": "Dominic · Over · +2". */
export function lastLaunchShort(name: string, type: string, points: number): string {
  return `${name} · ${g(type).label} · +${points}`;
}
