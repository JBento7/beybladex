// Saved decks (docs/DECKS.md): legacy featured migration (idempotent), owner
// isolation, deleted Beyblade → review, registration copy independent of the deck.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/lib/prisma";
import { ensureLegacyFeatured, listOwnDecks, loadOwnDeck, toView } from "../../src/lib/savedDecks";
import { claimRegistrationSpot } from "../../src/lib/registration-service";
import { deckColumns, registeredDeck } from "../../src/lib/deckRegistration";
import { registrationOrder } from "../../src/lib/deckFormat";

after(async () => { await prisma.$disconnect(); });
const s = `Deck${Date.now()}`;
const user = (n: string) => prisma.user.create({ data: { name: n, email: `${s}-${n}@it.test`, password: "x" } });
const bey = (userId: string, name: string, blade: string) => prisma.beyblade.create({ data: { userId, name, blade, ratchet: `${name}-60`, bit: `B${name}` } });

test("legacy featured deck → 'Meu deck destaque', idempotent, incomplete stays in review", async () => {
  const a = await user("a"); const b1 = await bey(a.id, "Dran", "DranSword"); const b2 = await bey(a.id, "Wiz", "WizardRod");
  await prisma.user.update({ where: { id: a.id }, data: { featuredBey1: b1.id, featuredBey2: b2.id, featuredBey3: "deleted-id" } });
  await ensureLegacyFeatured(a.id); await ensureLegacyFeatured(a.id);
  const decks = await prisma.savedDeck.findMany({ where: { userId: a.id }, include: { items: true } });
  assert.equal(decks.length, 1, "no duplicate on a second run");
  assert.equal(decks[0].name, "Meu deck destaque");
  assert.equal(decks[0].items.length, 2);
  const view = toView((await loadOwnDeck(a.id, decks[0].id))!, decks[0].id);
  assert.equal(view.status.ready, false, "3 slots, 2 left → needs review (never made ready)");
  const u = await prisma.user.findUnique({ where: { id: a.id } });
  assert.equal(u?.featuredDeckId, decks[0].id);
  assert.equal(u?.featuredBey1, b1.id, "old columns preserved");
});

test("a deck of another account is never found; listing is per owner", async () => {
  const a = await user("own"); const x = await user("other");
  const b = await bey(a.id, "Phoenix", "PhoenixWing");
  const d = await prisma.savedDeck.create({ data: { userId: a.id, name: "Solo", format: "SOLO", items: { create: [{ beybladeId: b.id, label: b.name, position: 0, role: "MAIN" }] } } });
  assert.equal(await loadOwnDeck(x.id, d.id), null);
  assert.equal((await listOwnDecks(x.id)).decks.length, 0);
  assert.equal((await listOwnDecks(a.id)).decks.length, 1);
});

test("deleting a Beyblade leaves the deck in review; the same Beyblade can be in two decks", async () => {
  const a = await user("del");
  const bs = await Promise.all(["K", "L", "M"].map((n, i) => bey(a.id, n, `Blade${n}${i}`)));
  const mk = (name: string) => prisma.savedDeck.create({ data: { userId: a.id, name, format: "THREE_ON_THREE", items: { create: bs.map((b, i) => ({ beybladeId: b.id, label: b.name, position: i, role: "MAIN" })) } } });
  const d1 = await mk("Um"); const d2 = await mk("Dois");
  assert.equal(await prisma.savedDeckItem.count({ where: { beybladeId: bs[0].id } }), 2, "same Beyblade in two decks");
  await prisma.beyblade.delete({ where: { id: bs[0].id } });
  for (const d of [d1, d2]) {
    const v = toView((await loadOwnDeck(a.id, d.id))!, null, { deckType: "THREE_ON_THREE", official: false });
    assert.equal(v.status.ready, false);
    assert.equal(v.compat?.ok, false, "can't be used for a new registration");
    assert.equal(v.items.length, 3, "the slot stays (name kept), never replaced");
  }
});

test("registration copy: editing/deleting the deck or the Beyblade never changes it", async () => {
  const org = await user("org"); const p = await user("player");
  const t = await prisma.tournament.create({ data: { name: `${s} T`, format: "SWISS", status: "REGISTRATION", organizerId: org.id, deckType: "THREE_ON_THREE" } });
  const bs = await Promise.all(["P", "Q", "R"].map((n, i) => bey(p.id, n, `B${n}${i}`)));
  const d = await prisma.savedDeck.create({ data: { userId: p.id, name: "Oficial", format: "THREE_ON_THREE", items: { create: bs.map((b, i) => ({ beybladeId: b.id, label: b.name, position: i, role: "MAIN" })) } } });
  const view = toView((await loadOwnDeck(p.id, d.id))!, null);
  const beys = registrationOrder(view.items).map((i) => i.bey!);
  const r = await claimRegistrationSpot(t.id, p.id, { ...deckColumns(beys), approved: true, deckSource: "SAVED", deckSourceId: d.id, deckSourceVersion: d.version });
  assert.equal(r.ok, true);
  const again = await claimRegistrationSpot(t.id, p.id, { ...deckColumns(beys), approved: true });
  assert.equal(again.ok, false, "a resend never creates a second registration");
  // later: Beyblade edited and the deck deleted
  await prisma.beyblade.update({ where: { id: bs[0].id }, data: { blade: "Mudou" } });
  await prisma.savedDeck.delete({ where: { id: d.id } });
  const part = await prisma.tournamentParticipant.findUnique({ where: { tournamentId_userId: { tournamentId: t.id, userId: p.id } } });
  assert.equal(part?.deckSource, "SAVED");
  assert.equal(part?.deckSourceVersion, 1);
  const reg = await registeredDeck(part!);
  assert.equal(reg[0].blade, "BP0", "the registered copy keeps the parts as registered");
  assert.deepEqual(reg.map((b) => b.id), bs.map((b) => b.id));
});
