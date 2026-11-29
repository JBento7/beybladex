// Shown while moving between steps of the judge area (tournaments → arenas → matches).
export default function Loading() {
  return (
    <main className="max-w-2xl mx-auto px-4 py-6" aria-busy="true">
      <p className="text-sm text-gray-400 mb-3" role="status">Carregando…</p>
      <div className="grid gap-3">
        {[0, 1, 2].map((i) => <div key={i} className="h-28 rounded-2xl border border-line bg-card animate-pulse" />)}
      </div>
    </main>
  );
}
