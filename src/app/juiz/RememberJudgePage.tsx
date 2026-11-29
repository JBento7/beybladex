"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { JUDGE_LAST_PAGE_KEY } from "@/lib/judgeNav";

// Remembers (this tab only) which judge-area page is on screen. When the
// scoreboard opened from it is closed, ScoreModal steps BACK in history to it
// instead of pushing a copy, so the browser Back button keeps working normally.
export default function RememberJudgePage() {
  const path = usePathname();
  const q = useSearchParams().toString();
  useEffect(() => {
    try { sessionStorage.setItem(JUDGE_LAST_PAGE_KEY, q ? `${path}?${q}` : path); } catch { /* private mode: falls back to replace */ }
  }, [path, q]);
  return null;
}
