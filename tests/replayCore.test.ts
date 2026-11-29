// Local replay rules (lib/replayCore): format detection, storage advice,
// labels, account isolation, recovery after a closed page, cleanup.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  battleId, cameraErrorMessage, cleanupPreselect, clipLabel, estimatedClipBytes, formatBytes, formatDuration, formatLabel,
  nextTake, ownClips, visibleTo, parseQuality, pickRecorderMime, recoverAction, speedLabel, storageAdvice, totalBytes,
} from "../src/lib/replayCore.ts";

test("format: first supported candidate, never a fixed format", () => {
  assert.equal(pickRecorderMime((t) => t.startsWith("video/webm")), "video/webm;codecs=vp9");
  assert.equal(pickRecorderMime((t) => t === "video/mp4"), "video/mp4");
  assert.equal(pickRecorderMime(() => false), "", "browser default");
  assert.equal(pickRecorderMime(undefined), "", "old Safari without isTypeSupported");
  assert.equal(pickRecorderMime(() => { throw new Error("x"); }), "");
  assert.equal(formatLabel("video/webm;codecs=vp8"), "WebM");
  assert.equal(formatLabel("video/mp4"), "MP4");
});

test("storage advice and sizes", () => {
  const clip = estimatedClipBytes("medium");
  assert.ok(clip > 50_000_000 && clip < 60_000_000, "3 min at 2.5 Mbps ≈ 56 MB");
  assert.equal(storageAdvice(undefined, clip), "unknown");
  assert.equal(storageAdvice({ usage: 0, quota: clip - 1 }, clip), "full");
  assert.equal(storageAdvice({ usage: 0, quota: clip * 3 }, clip), "low");
  assert.equal(storageAdvice({ usage: 0, quota: clip * 50 }, clip), "ok");
  assert.equal(formatBytes(0), "0 KB");
  assert.equal(formatBytes(1536 * 1024), "1,5 MB");
  assert.equal(formatDuration(65_400), "1:05");
  assert.equal(totalBytes([{ sizeBytes: 10 }, { sizeBytes: 5 }]), 15);
  assert.equal(parseQuality("x"), "medium");
});

test("labels, takes and battle identity", () => {
  assert.equal(clipLabel({ setNumber: 2, battle: 3, take: 1 }), "Set 2 · Batalha 3");
  assert.equal(clipLabel({ setNumber: 1, battle: 1, take: 2 }), "Set 1 · Batalha 1 (tomada 2)");
  assert.equal(battleId(1, 4), "1:4");
  const clips = [{ matchId: "m", setNumber: 1, battle: 1, take: 1 }, { matchId: "m", setNumber: 1, battle: 2, take: 1 }];
  assert.equal(nextTake(clips, "m", 1, 1), 2);
  assert.equal(nextTake(clips, "m", 1, 3), 1);
  assert.equal(nextTake(clips, "other", 1, 1), 1);
  assert.equal(speedLabel(0.25), "0,25×");
});

test("account isolation and recovery after a closed page", () => {
  const clips = [{ ownerId: "a" }, { ownerId: "b" }, { ownerId: "a" }];
  assert.equal(ownClips(clips, "a").length, 2);
  assert.deepEqual(ownClips(clips, null), [], "no account → nothing listed");
  // Tied to the account AND the device that recorded it.
  assert.equal(visibleTo({ ownerId: "a", deviceId: "d1" }, "a", "d1"), true);
  assert.equal(visibleTo({ ownerId: "a", deviceId: "d1" }, "a", "d2"), false, "same account, other device");
  assert.equal(visibleTo({ ownerId: "a", deviceId: "d1" }, "b", "d1"), false, "other account, same device");
  assert.equal(visibleTo({ ownerId: "a" }, "a", "d1"), true, "older clip without device id");
  assert.equal(recoverAction({ status: "RECORDING", chunks: 3 }), "interrupt");
  assert.equal(recoverAction({ status: "RECORDING", chunks: 0 }), "delete");
  assert.equal(recoverAction({ status: "KEPT", chunks: 3 }), "keep");
});

test("cleanup never pre-selects clips kept for review", () => {
  const now = Date.parse("2026-11-14T12:00:00Z");
  const day = 86_400_000;
  const clips = [
    { id: "old2", createdAt: now - 3 * day, status: "AVAILABLE" as const },
    { id: "old1", createdAt: now - 5 * day, status: "INTERRUPTED" as const },
    { id: "kept", createdAt: now - 9 * day, status: "KEPT" as const },
    { id: "new", createdAt: now - 1000, status: "AVAILABLE" as const },
  ];
  assert.deepEqual(cleanupPreselect(clips, now), ["old1", "old2"], "oldest first, kept excluded, recent excluded");
});

test("camera errors map to plain messages", () => {
  assert.match(cameraErrorMessage({ name: "NotAllowedError" }), /negada/);
  assert.match(cameraErrorMessage({ name: "NotFoundError" }), /Nenhuma câmera/);
  assert.match(cameraErrorMessage({ name: "NotReadableError" }), /ocupada/);
  assert.match(cameraErrorMessage({ name: "UNSUPPORTED" }), /não permite/);
  assert.match(cameraErrorMessage({ name: "QuotaExceededError" }), /espaço/);
  assert.match(cameraErrorMessage(new Error("x")), /Não foi possível/);
});

test("VAR: speeds with words, clock, orientation kept apart (no assumed rotation)", async () => {
  const { SPEEDS, speedLabelLong, clock, orientationVerdict } = await import("../src/lib/replayCore.ts");
  assert.deepEqual([...SPEEDS], [0.25, 0.5, 0.75, 1, 1.5, 2]);
  assert.equal(speedLabelLong(0.25), "0,25× — câmera lenta");
  assert.equal(speedLabelLong(1), "1× — normal");
  assert.equal(speedLabelLong(2), "2× — acelerado");
  assert.equal(clock(12_000), "00:12");
  const base = { frameRate: 30, zoom: null, torch: null, configId: null };
  assert.equal(orientationVerdict({ ...base, width: 720, height: 1280 }).camera, "vertical");
  assert.match(orientationVerdict({ ...base, width: 720, height: 1280 }).note, /vertical/);
  assert.match(orientationVerdict({ ...base, width: 1280, height: 720, endWidth: 720, endHeight: 1280 }).note, /mudou durante/);
  assert.match(orientationVerdict({ ...base, width: 1280, height: 720, fileWidth: 720, fileHeight: 1280 }).note, /metadados de rotação/);
  assert.equal(orientationVerdict({ ...base, width: 1280, height: 720, fileWidth: 1280, fileHeight: 720 }).file, "horizontal");
  assert.equal(orientationVerdict(null).file, "desconhecido", "old clips: nothing assumed");
});

test("VAR export: organized name, real extension, only finished playable clips", async () => {
  const { exportFileName, extensionFor, exportable, exportSucceeded } = await import("../src/lib/replayCore.ts");
  const c = { setNumber: 1, battle: 3, attempt: 1, take: 1, mimeType: "video/webm;codecs=vp9", voided: false };
  assert.equal(exportFileName("Copa Hells – Edição Ação!", c), "LBL_Copa-Hells-Edicao-Acao_Set1_Batalha3_Tentativa1.webm");
  assert.equal(extensionFor("video/mp4;codecs=avc1"), "mp4", "MP4 stays .mp4");
  assert.equal(extensionFor("video/webm"), "webm", "WebM is never renamed to .mp4");
  assert.match(exportFileName(null, { ...c, take: 2, voided: true, mimeType: "video/mp4" }), /^LBL_Torneio_Set1_Batalha3_Tentativa1_Tomada2_Anulada\.mp4$/);
  const ok = { status: "AVAILABLE" as const, chunks: 3, sizeBytes: 1000, capture: null };
  assert.equal(exportable(ok).ok, true);
  assert.equal(exportable({ ...ok, status: "RECORDING" as const }).ok, false);
  assert.equal(exportable({ ...ok, chunks: 0 }).ok, false);
  assert.equal(exportable({ ...ok, status: "INTERRUPTED" as const }).ok, false, "interrupted: must be opened first");
  assert.equal(exportable({ ...ok, status: "INTERRUPTED" as const, capture: { width: 1, height: 1, frameRate: null, zoom: null, torch: null, configId: null, fileWidth: 640, fileHeight: 360 } }).ok, true);
  assert.equal(exportSucceeded("cancelled"), false, "a cancelled share is not an export");
  assert.equal(exportSucceeded("download_started"), true);
});

test("past tournaments: local clip state, list order and tags (no assumption of deletion)", async () => {
  const { localClipState, libraryList, clipTags, VAR_LIBRARY_TEXT } = await import("../src/lib/replayCore.ts");
  const c = { status: "AVAILABLE" as const, chunks: 3, sizeBytes: 900 };
  assert.equal(localClipState(c, 3), "ok");
  assert.equal(localClipState(c, 2), "unavailable", "blocks missing");
  assert.equal(localClipState(c, undefined), "unavailable");
  assert.equal(localClipState({ ...c, chunks: 0 }, 0), "unavailable", "metadata without video");
  assert.equal(localClipState({ ...c, status: "RECORDING" as const }, 3), "unavailable");
  const clips = [
    { id: "a", matchId: "m1", status: "AVAILABLE" as const, createdAt: 3 },
    { id: "b", matchId: "m2", status: "KEPT" as const, createdAt: 1 },
    { id: "c", matchId: "m1", status: "INTERRUPTED" as const, createdAt: 2 },
  ];
  assert.deepEqual(libraryList(clips).map((x) => x.id), ["b", "a", "c"], "kept for review first, then newest");
  assert.deepEqual(libraryList(clips, "m1").map((x) => x.id), ["a", "c"]);
  assert.deepEqual(clipTags({ voided: true, attempt: 1, status: "KEPT" }), ["Reduel · tentativa anulada", "Conferir depois"]);
  assert.deepEqual(clipTags({ attempt: 2, status: "INTERRUPTED", endReason: "interrupted" }), ["Após Reduel", "Gravação interrompida"]);
  assert.deepEqual(clipTags({ status: "AVAILABLE", endReason: "limit" }), []);
  assert.doesNotMatch(VAR_LIBRARY_TEXT.empty, /apagad/, "an empty answer never claims the video was deleted");
});

test("VAR export: download and share are separate, only known results recorded", async () => {
  const { EXPORT_MESSAGE, exportMark, galleryNote, exportHistory } = await import("../src/lib/replayCore.ts");
  assert.equal(EXPORT_MESSAGE.download_started, "Download iniciado. Confira Downloads ou Meus Arquivos.");
  for (const m of Object.values(EXPORT_MESSAGE)) assert.doesNotMatch(m, /Galeria|salvo com sucesso/i, "never claims the Galeria or a finished save");
  assert.deepEqual(exportMark("download_started", 5), { downloadRequestedAt: 5 }, "a download is only 'requested'");
  assert.deepEqual(exportMark("shared", 6), { sharedAt: 6 });
  assert.equal(exportMark("cancelled", 7), null, "cancel is not a success");
  assert.equal(exportMark("needs_tap", 7), null);
  assert.equal(exportMark("failed", 7), null);
  assert.equal(galleryNote("video/mp4;codecs=avc1"), null);
  assert.match(galleryNote("video/webm;codecs=vp9")!, /WEBM.*Galerias/);
  const fmt = (t: number) => String(t);
  assert.deepEqual(exportHistory({ downloadRequestedAt: 1, sharedAt: 2 }, fmt), ["Download solicitado às 1", "Compartilhado às 2"]);
  assert.deepEqual(exportHistory({ exportedAt: 3 }, fmt), ["Exportado às 3 (versão anterior)"], "older clips keep their history");
  assert.deepEqual(exportHistory({}, fmt), []);
});
