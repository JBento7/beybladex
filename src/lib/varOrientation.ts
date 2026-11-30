// VAR orientation chosen by the operator (docs/PLACAR-CLAREZA.md §2).
// Pure, no imports (tests/varOrientation.test.ts).
//  - "retrato": camera on top, players and scoring below;
//  - "paisagem": camera in the centre, players on the sides.
// Both are full VAR (recording + replay). The choice is NEVER changed because
// the device rotated; it changes only from the opening step or "Ajustes",
// between recordings. The recorded file is never rotated or cropped.

export type VarOrient = "retrato" | "paisagem";
export const VAR_ORIENT_KEY = "lbl:var:orientacao";

export function parseVarOrient(v: unknown): VarOrient | null {
  return v === "retrato" || v === "paisagem" ? v : null;
}

export const VAR_ORIENT_LABEL: Record<VarOrient, { title: string; desc: string }> = {
  retrato: { title: "Retrato", desc: "Câmera acima; jogadores e pontuação abaixo." },
  paisagem: { title: "Paisagem", desc: "Câmera no centro; jogadores e pontuação nas laterais." },
};

/**
 * How to draw the chosen orientation in the area the browser gives.
 *  - retrato: always stacked (also if the phone is lying down — it just scrolls);
 *  - paisagem: three columns when the area is horizontal; a vertical area
 *    can't fit three usable columns, so it stays stacked ONLY until the device
 *    is turned, with an instruction. The preference itself never changes.
 */
export function varArrangement(orient: VarOrient, areaLandscape: boolean): { arrangement: "retrato" | "paisagem"; hint: string | null } {
  if (orient === "retrato") return { arrangement: "retrato", hint: areaLandscape ? "VAR em retrato: segure o aparelho em pé." : null };
  return areaLandscape
    ? { arrangement: "paisagem", hint: null }
    : { arrangement: "retrato", hint: "VAR em paisagem: deite o aparelho (ative a rotação automática). Até lá, a tela fica empilhada." };
}

/** The orientation can change only between recordings. */
export function canChangeOrientation(recordingOrPaused: boolean): { ok: boolean; reason?: string } {
  return recordingOrPaused ? { ok: false, reason: "Disponível entre gravações: pare ou finalize a gravação atual." } : { ok: true };
}
