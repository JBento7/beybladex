"use client";

// Local replay storage (docs/REPLAY-LOCAL.md): IndexedDB on THIS device only.
// Each clip is tied to the account that recorded it, the match and this
// device (a random local id); another user opening the same scoreboard on
// another device never receives these videos.
// Videos are never sent anywhere and never go to localStorage. A clip is
// stored as its metadata (lib/replayCore.ClipMeta — no credentials, no
// tokens) plus its video in blocks of ~1 s, written as they are recorded,
// so a long clip is never held whole in memory and a page that dies keeps
// what was already written.

import { visibleTo, type ClipMeta } from "@/lib/replayCore";

const DB_NAME = "lbl-replays";
// v2: camera setup per account+camera, arena reference photo.
// v3: index clips by account + tournament (past tournaments' "Vídeos do VAR").
// Upgrades only ADD stores/indexes: no clip or video block is ever removed.
const DB_VERSION = 3;
const CAMCFG = "camConfig";
const REFS = "arenaRefs";
const CLIPS = "clips";
const CHUNKS = "chunks";

export class StorageFullError extends Error {
  name = "QuotaExceededError";
}

let dbPromise: Promise<IDBDatabase> | null = null;

// Random id of this browser on this device — identification only, never a credential.
const DEVICE_KEY = "lbl:replay:dispositivo";
let deviceIdMem: string | null = null;
export function localDeviceId(): string {
  if (deviceIdMem) return deviceIdMem;
  const fresh = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  try {
    deviceIdMem = localStorage.getItem(DEVICE_KEY) || fresh();
    localStorage.setItem(DEVICE_KEY, deviceIdMem);
  } catch { deviceIdMem = deviceIdMem ?? fresh(); }
  return deviceIdMem;
}

export function replayStorageSupported(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (!replayStorageSupported()) { reject(new Error("IndexedDB indisponível")); return; }
    let req: IDBOpenDBRequest;
    try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      const clips = db.objectStoreNames.contains(CLIPS) ? req.transaction!.objectStore(CLIPS) : db.createObjectStore(CLIPS, { keyPath: "id" });
      if (!clips.indexNames.contains("owner")) clips.createIndex("owner", "ownerId");
      if (!clips.indexNames.contains("owner_match")) clips.createIndex("owner_match", ["ownerId", "matchId"]);
      if (!clips.indexNames.contains("owner_tournament")) clips.createIndex("owner_tournament", ["ownerId", "tournamentId"]);
      if (!db.objectStoreNames.contains(CHUNKS)) db.createObjectStore(CHUNKS, { keyPath: ["clipId", "seq"] });
      if (!db.objectStoreNames.contains(CAMCFG)) db.createObjectStore(CAMCFG, { keyPath: "key" });
      if (!db.objectStoreNames.contains(REFS)) db.createObjectStore(REFS, { keyPath: "key" });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error); };
    req.onblocked = () => { dbPromise = null; reject(new Error("Armazenamento local bloqueado por outra aba.")); };
  });
  // A failed open (thrown, refused, blocked) is never cached: "Tentar novamente" opens again.
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

const isQuota = (e: unknown) => !!e && typeof e === "object" && "name" in e && /Quota/i.test(String((e as { name: unknown }).name));

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(isQuota(tx.error) ? new StorageFullError("Sem espaço") : tx.error ?? new Error("Transação cancelada"));
    tx.onerror = () => { /* onabort follows */ };
  });
}
function reqP<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}
const chunkRange = (clipId: string) => IDBKeyRange.bound([clipId, 0], [clipId, Number.MAX_SAFE_INTEGER]);

export async function putClip(meta: ClipMeta): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(CLIPS, "readwrite");
  tx.objectStore(CLIPS).put(meta);
  await txDone(tx);
}

export async function getClip(id: string): Promise<ClipMeta | null> {
  const db = await openDb();
  return ((await reqP(db.transaction(CLIPS).objectStore(CLIPS).get(id))) as ClipMeta | undefined) ?? null;
}

export async function updateClip(id: string, patch: Partial<ClipMeta>): Promise<ClipMeta | null> {
  const db = await openDb();
  const tx = db.transaction(CLIPS, "readwrite");
  const store = tx.objectStore(CLIPS);
  const cur = (await reqP(store.get(id))) as ClipMeta | undefined;
  let next: ClipMeta | null = null;
  if (cur) { next = { ...cur, ...patch, id: cur.id, ownerId: cur.ownerId }; store.put(next); }
  await txDone(tx);
  return next;
}

/** Appends one block of video and updates the clip's size/count in the SAME transaction. */
export async function addChunk(clipId: string, seq: number, data: Blob): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([CHUNKS, CLIPS], "readwrite");
  tx.objectStore(CHUNKS).put({ clipId, seq, data });
  const clips = tx.objectStore(CLIPS);
  const cur = (await reqP(clips.get(clipId))) as ClipMeta | undefined;
  if (cur) clips.put({ ...cur, sizeBytes: (cur.sizeBytes || 0) + data.size, chunks: Math.max(cur.chunks || 0, seq + 1) });
  await txDone(tx);
}

/** The whole clip as one Blob (only when the user opens the replay). */
export async function getClipBlob(meta: ClipMeta): Promise<Blob> {
  const db = await openDb();
  const rows = (await reqP(db.transaction(CHUNKS).objectStore(CHUNKS).getAll(chunkRange(meta.id)))) as { seq: number; data: Blob }[];
  rows.sort((a, b) => a.seq - b.seq);
  return new Blob(rows.map((r) => r.data), { type: meta.mimeType || rows[0]?.data.type || "video/webm" });
}

/** Clips of this account on this device (optionally of one match), newest first. */
export async function listClips(ownerId: string, matchId?: string): Promise<ClipMeta[]> {
  if (!ownerId) return [];
  const db = await openDb();
  const store = db.transaction(CLIPS).objectStore(CLIPS);
  const rows = (matchId
    ? await reqP(store.index("owner_match").getAll([ownerId, matchId]))
    : await reqP(store.index("owner").getAll(ownerId))) as ClipMeta[];
  const device = localDeviceId();
  return rows.filter((c) => visibleTo(c, ownerId, device)).sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Metadata only (no video is read) of this account's clips of one tournament
 * on this device, newest first. Never another account's: the index is keyed
 * by the account, and visibleTo also checks the device.
 */
export async function listClipsByTournament(ownerId: string, tournamentId: string): Promise<ClipMeta[]> {
  if (!ownerId || !tournamentId) return [];
  const db = await openDb();
  const rows = (await reqP(db.transaction(CLIPS).objectStore(CLIPS).index("owner_tournament").getAll([ownerId, tournamentId]))) as ClipMeta[];
  const device = localDeviceId();
  return rows.filter((c) => visibleTo(c, ownerId, device)).sort((a, b) => b.createdAt - a.createdAt);
}

/** How many video blocks are really stored for each clip (counts keys; never reads a video). */
export async function storedChunkCounts(ids: string[]): Promise<Record<string, number>> {
  if (!ids.length) return {};
  const db = await openDb();
  const store = db.transaction(CHUNKS).objectStore(CHUNKS);
  const out: Record<string, number> = {};
  await Promise.all(ids.map(async (id) => { out[id] = await reqP(store.count(chunkRange(id))); }));
  return out;
}

/** Deletes clips and their video blocks for good. */
export async function deleteClips(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await openDb();
  const tx = db.transaction([CLIPS, CHUNKS], "readwrite");
  for (const id of ids) {
    tx.objectStore(CLIPS).delete(id);
    tx.objectStore(CHUNKS).delete(chunkRange(id));
  }
  await txDone(tx);
}

export async function storageEstimate(): Promise<{ usage?: number; quota?: number } | null> {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
    const e = await navigator.storage.estimate();
    return { usage: e.usage, quota: e.quota };
  } catch { return null; }
}

/** Asks the browser to keep this site's data under storage pressure (best effort, no prompt on most browsers). */
export async function requestPersistence(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}

// ── Camera setup (docs/CAMERA-ARENA.md): per account, this device and camera ──
// Preferences only — never credentials. Restoring them never turns on the
// camera or the torch; the framing always needs a new visual confirmation.
export type CamConfig = {
  key: string;
  ownerId: string;
  cameraId: string;
  /** Camera name: browsers may renew deviceIds, the label helps find it again. */
  cameraLabel?: string;
  quality?: string;
  torchPref?: "off" | "on" | "auto";
  /** Selection (with margin) in normalized coordinates of the frame, at `zoom`. */
  box?: { x0: number; y0: number; x1: number; y1: number } | null;
  /** The selection as drawn (without margin). */
  raw?: { x0: number; y0: number; x1: number; y1: number } | null;
  margin?: number;
  zoom?: number | null;
  focusMode?: string | null;
  focusDistance?: number | null;
  exposureCompensation?: number | null;
  /** Frame size and orientation when the framing was confirmed. */
  frame?: { width: number; height: number; landscape: boolean } | null;
  configId?: string;
  savedAt: number;
};
export const camConfigKey = (ownerId: string, cameraId: string) => `${ownerId}|${localDeviceId()}|${cameraId || "default"}`;

/** Saved setup of this account on this device: same camera id, else same
 *  camera name, else the most recent one (always re-confirmed on screen). */
export async function loadCamConfig(ownerId: string, cameraId: string, cameraLabel?: string): Promise<CamConfig | null> {
  if (!ownerId) return null;
  const db = await openDb();
  const prefix = `${ownerId}|${localDeviceId()}|`;
  const rows = ((await reqP(db.transaction(CAMCFG).objectStore(CAMCFG).getAll())) as CamConfig[]).filter((c) => c.ownerId === ownerId && c.key.startsWith(prefix));
  return rows.find((c) => c.key === camConfigKey(ownerId, cameraId))
    ?? (cameraLabel ? rows.find((c) => c.cameraLabel === cameraLabel) : undefined)
    ?? rows.sort((a, b) => b.savedAt - a.savedAt)[0]
    ?? null;
}
export async function saveCamConfig(c: Omit<CamConfig, "key" | "savedAt">): Promise<void> {
  if (!c.ownerId) return;
  const db = await openDb();
  const tx = db.transaction(CAMCFG, "readwrite");
  tx.objectStore(CAMCFG).put({ ...c, key: camConfigKey(c.ownerId, c.cameraId), savedAt: Date.now() });
  await txDone(tx);
}

/** Reference photo of the arena (cropped), per account and device. */
export type ArenaRef = { key: string; ownerId: string; image: Blob; crop: { x0: number; y0: number; x1: number; y1: number }; signature: number[]; source: "user" | "example"; savedAt: number };
const refKey = (ownerId: string) => `${ownerId}|${localDeviceId()}`;
export async function loadArenaRef(ownerId: string): Promise<ArenaRef | null> {
  if (!ownerId) return null;
  const db = await openDb();
  const row = (await reqP(db.transaction(REFS).objectStore(REFS).get(refKey(ownerId)))) as ArenaRef | undefined;
  return row && row.ownerId === ownerId ? row : null;
}
export async function saveArenaRef(r: Omit<ArenaRef, "key" | "savedAt">): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(REFS, "readwrite");
  tx.objectStore(REFS).put({ ...r, key: refKey(r.ownerId), savedAt: Date.now() });
  await txDone(tx);
}
export async function deleteArenaRef(ownerId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(REFS, "readwrite");
  tx.objectStore(REFS).delete(refKey(ownerId));
  await txDone(tx);
}
