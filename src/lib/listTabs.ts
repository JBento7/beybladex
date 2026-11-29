// Tournament list tabs. Pure, no imports (unit-tested by Node: tests/tournamentFilters.test.ts).
// Two tabs (docs/TORNEIOS-PASSADOS.md): "Ativos" (not finished: in progress,
// sign-ups, drafts the viewer may see — sub-filters below) and "Passados"
// (FINISHED, ?status=passados). "todos" stays in the counts only; old
// ?status=todos links open "Ativos".
export type StatusFilter = "todos" | "ativos" | "proximos" | "inscricoes" | "andamento" | "anteriores";
export const STATUS_FILTER_KEYS: StatusFilter[] = ["ativos", "proximos", "inscricoes", "andamento", "anteriores"];
export type ListTab = "ativos" | "passados";

export function parseStatus(v: string | undefined | null): StatusFilter {
  if (v === "passados") return "anteriores";
  return STATUS_FILTER_KEYS.includes(v as StatusFilter) ? (v as StatusFilter) : "ativos";
}
export const tabOfStatus = (s: StatusFilter): ListTab => (s === "anteriores" ? "passados" : "ativos");
/** URL value: "passados" for the past tab, the key otherwise ("ativos" is the default, omitted). */
export const statusParam = (s: StatusFilter): string => (s === "anteriores" ? "passados" : s);
