// VAR paisagem: progressive compaction of a player column (docs/VAR-PAISAGEM.md).
// Pure, no imports (tests/camDensity.test.ts). The SAME thresholds are used by
// the CSS container queries in globals.css (@container pcol) — keep in sync —
// and by the diagnostics, which report the level from the measured height.
// Decided by the column's own height in CSS pixels, never by the device model,
// the physical resolution or the screenshot size.

export const DENSITY_STEPS = [
  { level: 1, maxHeight: 440, does: "margens e espaçamentos menores; botões de 48 px" },
  { level: 2, maxHeight: 380, does: "identificação compacta; textos de apoio ocultos (nome e pontos mantidos); botões de 44 px" },
  { level: 3, maxHeight: 320, does: "nome do jogador em 1 linha (toque mostra completo)" },
] as const;

/** 0 = comfortable … 3 = most compact (below that, the buttons area scrolls). */
export function densityFor(columnHeight: number): 0 | 1 | 2 | 3 {
  let lvl: 0 | 1 | 2 | 3 = 0;
  for (const s of DENSITY_STEPS) if (columnHeight <= s.maxHeight) lvl = s.level;
  return lvl;
}

/** Text the browser enlarged on its own (font boosting / text scaling), from a computed vs declared size. */
export function textScale(computedPx: number, declaredPx: number): number {
  if (!computedPx || !declaredPx) return 1;
  return Math.round((computedPx / declaredPx) * 100) / 100;
}
