// Tournament list filters kept in the URL (?status=&liga=&q=). Plain module so
// both the server page and the client list can import the parsers.
import { COMMUNITY_LIST } from "./communities";

export { STATUS_FILTER_KEYS, parseStatus, statusParam, tabOfStatus, type ListTab, type StatusFilter } from "./listTabs";

export function parseLiga(v: string | undefined | null): string {
  return v && COMMUNITY_LIST.some((c) => c.slug === v) ? v : "todas";
}
