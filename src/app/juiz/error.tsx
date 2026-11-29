"use client";

import Link from "next/link";

// A failed step of the judge area: try again without losing the selection (same URL).
export default function JudgeError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="max-w-2xl mx-auto px-4 py-10 text-center">
      <p className="text-gray-200 font-bold">Não foi possível carregar esta etapa.</p>
      <p className="text-sm text-gray-400 mt-1">Verifique a conexão e tente de novo.</p>
      <div className="mt-4 flex justify-center gap-2">
        <button type="button" onClick={reset} className="min-h-[44px] px-4 rounded-xl bg-brand-red text-white font-bold">Tentar novamente</button>
        <Link href="/juiz" className="min-h-[44px] inline-flex items-center px-4 rounded-xl border border-line text-gray-200 font-bold">Torneios</Link>
      </div>
    </main>
  );
}
