export function LoadingState({ texto = 'Carregando…' }: { texto?: string }) {
  const rotulo = texto.endsWith('...') ? `${texto.slice(0, -3)}…` : texto;

  return (
    <div
      role="status"
      aria-live="polite"
      className="animate-painel flex items-center justify-center py-8"
    >
      <div className="inline-flex items-center gap-2.5 rounded-full border border-borda/80 bg-elevated px-4 py-2 text-xs font-medium text-tinta-suave shadow-2xs">
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-borda-forte border-t-acento"
        />
        <span>{rotulo}</span>
      </div>
    </div>
  );
}
