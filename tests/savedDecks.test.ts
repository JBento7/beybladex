// Saved decks (lib/deckFormat): structure, status, tournament compatibility, fingerprint.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deckCompatibility, deckFingerprint, normalizeDeckName, registrationOrder, savedDeckStatus, validateDeckStructure, type SavedItem } from "../src/lib/deckFormat.ts";

const bey = (id: string, blade: string, ratchet = "3-60", bit = "F") => ({ id, name: id, blade, ratchet, bit });
const it = (id: string, role: "MAIN" | "RESERVE", position: number, b = bey(id, `Blade-${id}`, `${position}-60`, `Bit${id}`)): SavedItem => ({ beybladeId: id, role, position, label: id, bey: b });

test("structure per format, no duplicates, one distinct reserve", () => {
  assert.equal(validateDeckStructure("SOLO", [{ beybladeId: "a", role: "MAIN" }]).ok, true);
  assert.equal(validateDeckStructure("THREE_ON_THREE", [{ beybladeId: "a", role: "MAIN" }, { beybladeId: "b", role: "MAIN" }]).ok, false, "2 of 3");
  assert.equal(validateDeckStructure("THREE_ON_THREE", ["a", "a", "b"].map((x) => ({ beybladeId: x, role: "MAIN" as const }))).ok, false, "same Beyblade twice");
  const p1 = (r: ("MAIN" | "RESERVE")[]) => validateDeckStructure("THREE_ON_THREE_PLUS_ONE", ["a", "b", "c", "d"].map((x, i) => ({ beybladeId: x, role: r[i] })));
  assert.equal(p1(["MAIN", "MAIN", "MAIN", "RESERVE"]).ok, true);
  assert.equal(p1(["MAIN", "MAIN", "MAIN", "MAIN"]).ok, false, "3on3 + 1 needs a reserve");
  assert.equal(validateDeckStructure("X", []).ok, false);
  assert.equal(normalizeDeckName("  Meu   deck "), "Meu deck");
  assert.equal(normalizeDeckName(""), null);
  assert.equal(normalizeDeckName("x".repeat(41)), null);
});

test("status: deleted Beyblade → needs review (never replaced)", () => {
  const ok = [it("a", "MAIN", 0), it("b", "MAIN", 1), it("c", "MAIN", 2)];
  assert.deepEqual(savedDeckStatus("THREE_ON_THREE", ok), { ready: true });
  const gone = [...ok.slice(0, 2), { beybladeId: null, role: "MAIN" as const, position: 2, label: "Dran", bey: null }];
  const st = savedDeckStatus("THREE_ON_THREE", gone);
  assert.equal(st.ready, false);
  assert.match((st as { issue: string }).issue, /Dran foi excluído/);
});

test("compatibility: exact format, no silent conversion, official parts rule reused", () => {
  const plus = [it("a", "MAIN", 0), it("b", "MAIN", 1), it("c", "MAIN", 2), it("d", "RESERVE", 3)];
  assert.equal(deckCompatibility({ format: "THREE_ON_THREE_PLUS_ONE", items: plus }, { deckType: "THREE_ON_THREE_PLUS_ONE", official: true }).ok, true);
  const r = deckCompatibility({ format: "THREE_ON_THREE_PLUS_ONE", items: plus }, { deckType: "THREE_ON_THREE", official: false });
  assert.equal(r.ok, false, "the reserve is never dropped to fit a 3on3 event");
  assert.match((r as { error: string }).error, /Este torneio exige 3 on 3\./);
  const same = [it("a", "MAIN", 0, bey("a", "Dran")), it("b", "MAIN", 1, bey("b", "Dran")), it("c", "MAIN", 2, bey("c", "Wiz"))];
  assert.equal(deckCompatibility({ format: "THREE_ON_THREE", items: same }, { deckType: "THREE_ON_THREE", official: true }).ok, false, "official: repeated parts");
  assert.equal(deckCompatibility({ format: "THREE_ON_THREE", items: same }, { deckType: "THREE_ON_THREE", official: false }).ok, true, "casual event keeps its policy");
  const gone = [it("a", "MAIN", 0), { beybladeId: null, role: "MAIN" as const, position: 1, label: "X", bey: null }, it("c", "MAIN", 2)];
  assert.match((deckCompatibility({ format: "THREE_ON_THREE", items: gone }, { deckType: "THREE_ON_THREE", official: false }) as { error: string }).error, /precisa ser revisado/);
});

test("registration order: mains by position, reserve last; fingerprint changes with parts or version", () => {
  const items = [it("d", "RESERVE", 0), it("b", "MAIN", 2), it("a", "MAIN", 1), it("c", "MAIN", 3)];
  assert.deepEqual(registrationOrder(items).map((i) => i.beybladeId), ["a", "b", "c", "d"]);
  const f1 = deckFingerprint(3, items);
  assert.equal(deckFingerprint(3, items), f1, "stable");
  assert.notEqual(deckFingerprint(4, items), f1, "new version");
  const edited = items.map((i) => (i.beybladeId === "a" ? { ...i, bey: { ...i.bey!, bit: "Rush" } } : i));
  assert.notEqual(deckFingerprint(3, edited), f1, "a Beyblade edited in the profile");
});
