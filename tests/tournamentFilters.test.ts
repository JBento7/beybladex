// Tournament list tabs (lib/tournamentFilters): "Ativos" and "Passados".
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStatus, statusParam, tabOfStatus } from "../src/lib/listTabs.ts";

test("Ativos is the default; Passados = finished; old links keep working", () => {
  assert.equal(parseStatus(undefined), "ativos");
  assert.equal(parseStatus("todos"), "ativos", "old ?status=todos opens Ativos");
  assert.equal(parseStatus("passados"), "anteriores");
  assert.equal(parseStatus("anteriores"), "anteriores");
  assert.equal(parseStatus("proximos"), "proximos");
  assert.equal(parseStatus("x"), "ativos");
  assert.equal(tabOfStatus("anteriores"), "passados");
  assert.equal(tabOfStatus("andamento"), "ativos");
  assert.equal(statusParam("anteriores"), "passados");
});
