// Placar layout choice from the page AREA (not sensors / window.screen) and
// the diagnostics text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseLayout, describeError, diagnosticsText, isLandscapeArea, parseLayoutPref } from "../src/lib/screenLayout.ts";

test("layout follows the area the browser gives the page", () => {
  assert.equal(isLandscapeArea(844, 390), true);
  assert.equal(isLandscapeArea(390, 844), false);
  assert.equal(isLandscapeArea(500, 500), false);
  assert.equal(chooseLayout("auto", true), "camera", "phone lying down → camera layout, even below desktop breakpoints");
  assert.equal(chooseLayout("auto", false), "padrao");
  assert.equal(chooseLayout("camera", false), "camera", "forced camera layout keeps its portrait version");
  assert.equal(chooseLayout("padrao", true), "padrao", "explicit choice respected");
  assert.equal(parseLayoutPref(null), "auto");
  assert.equal(parseLayoutPref("camera"), "camera");
});

test("diagnostics: technical facts only, errors named", () => {
  const t = diagnosticsText(
    { innerWidth: 390, innerHeight: 844, visualWidth: 390, visualHeight: 800, mqLandscape: false, orientationType: "portrait-primary", orientationAngle: 0, fullscreenElement: null, canFullscreen: true, canLock: false, standalone: true },
    { layout: "padrao", pref: "auto", version: "abc1234", lastError: "NotSupportedError: lock() not available", userAgent: "UA" },
  );
  assert.match(t, /390 × 844 → vertical/);
  assert.match(t, /screen.orientation.lock disponível: não/);
  assert.match(t, /standalone\): sim/);
  assert.match(t, /NotSupportedError/);
  assert.doesNotMatch(t, /token|senha|@/i);
  assert.equal(describeError({ name: "NotAllowedError", message: "denied" }), "NotAllowedError: denied");
});

test("diagnostic history never keeps e-mails, tokens or query strings", async () => {
  const { sanitizeDiag } = await import("../src/lib/client/diagLog.ts");
  const s = sanitizeDiag("falha em https://lbl.app/api/x?token=abc#y de juiz1@lbl.juiz senha=123");
  assert.doesNotMatch(s, /abc|juiz1@|123|\?token/);
  assert.match(s, /https:\/\/lbl\.app\/api\/x/);
  assert.ok(sanitizeDiag("x".repeat(500)).length <= 160);
});

test("browser from the user agent and physical position (explanation only)", async () => {
  const { browserOf, physicalPosition } = await import("../src/lib/screenLayout.ts");
  const sam = browserOf("Mozilla/5.0 (Linux; Android 13; SM-G781B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36");
  assert.equal(sam.browser, "Samsung Internet"); assert.equal(sam.version, "23.0"); assert.equal(sam.android, "13");
  const chr = browserOf("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36");
  assert.equal(chr.browser, "Chrome"); assert.match(chr.android ?? "", /oculto/);
  assert.equal(browserOf("Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36").browser, "WebView (app)");
  assert.equal(physicalPosition(5, 85), "deitado");
  assert.equal(physicalPosition(80, 3), "em pé");
  assert.equal(physicalPosition(2, 4), "plano");
  assert.equal(physicalPosition(null, 10), null);
});
