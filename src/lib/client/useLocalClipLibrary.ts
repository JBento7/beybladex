"use client";

// Read-only access to THIS device's VAR clips of one tournament
// (docs/TORNEIOS-PASSADOS.md). No camera, no recorder, nothing sent to the
// server: metadata is listed first (one query + one key count per clip,
// only on open/retry/after a change — never per render); the video itself is
// read only when the user plays or exports it.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ClipMeta } from "@/lib/replayCore";
import { deleteClips, getClipBlob, listClipsByTournament, replayStorageSupported, storedChunkCounts, updateClip } from "@/lib/client/replayStore";

export type LibraryPhase = "loading" | "ready" | "error" | "unsupported" | "noAccount";

export function useLocalClipLibrary(ownerId: string | null, tournamentId: string) {
  const [phase, setPhase] = useState<LibraryPhase>("loading");
  const [clips, setClips] = useState<ClipMeta[]>([]);
  const [stored, setStored] = useState<Record<string, number>>({});
  const seq = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    if (!ownerId) { setPhase("noAccount"); setClips([]); return; }
    if (!replayStorageSupported()) { setPhase("unsupported"); setClips([]); return; }
    setPhase("loading");
    try {
      const list = await listClipsByTournament(ownerId, tournamentId);
      const counts = await storedChunkCounts(list.map((c) => c.id));
      if (my !== seq.current) return;
      setClips(list); setStored(counts); setPhase("ready");
    } catch {
      if (my === seq.current) setPhase("error");
    }
  }, [ownerId, tournamentId]);

  useEffect(() => { void load(); }, [load]);

  // Only this account's clips are ever touched (they are the only ones listed).
  // Read through a ref so the operations below keep ONE identity: the player
  // reloads its video whenever blobOf changes, so it must never change.
  const clipsRef = useRef<ClipMeta[]>([]);
  useEffect(() => { clipsRef.current = clips; }, [clips]);
  const patch = (id: string, p: Partial<ClipMeta>) => setClips((cs) => cs.map((c) => (c.id === id ? { ...c, ...p } : c)));

  const ops = useMemo(() => ({
    blobOf: getClipBlob,
    noteFileDims: async (clip: ClipMeta, w: number, h: number) => {
      if (!w || !h || (clip.capture?.fileWidth === w && clip.capture?.fileHeight === h)) return;
      const capture = { ...(clip.capture ?? { width: null, height: null, frameRate: null, zoom: null, torch: null, configId: null }), fileWidth: w, fileHeight: h };
      try { await updateClip(clip.id, { capture }); patch(clip.id, { capture }); } catch { /* diagnostics only */ }
    },
    markExported: async (id: string) => {
      const exportedAt = Date.now();
      try { await updateClip(id, { exportedAt }); patch(id, { exportedAt }); } catch { /* informational */ }
    },
    markKept: async (id: string, kept: boolean) => {
      const status = kept ? "KEPT" as const : "AVAILABLE" as const;
      await updateClip(id, { status }); patch(id, { status });
    },
    /** Removes only these local files and their metadata. Never the match, never exported copies. */
    deleteMany: async (ids: string[]) => {
      const mine = ids.filter((id) => clipsRef.current.some((c) => c.id === id));
      await deleteClips(mine);
      setClips((cs) => cs.filter((c) => !mine.includes(c.id)));
    },
  }), []);

  return { phase, clips, stored, reload: load, ops };
}
