export function LoadingState({ texto = 'Carregando…' }: { texto?: string }) {
  const rotulo = texto.endsWith('...') ? `${texto.slice(0, -3)}…` : texto;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2.5 py-10 text-sm text-tinta-suave"
    >
      <span
        aria-hidden="true"
        className="h-4 w-4 animate-spin rounded-full border-2 border-borda-forte border-t-acento"
      />
      <span>{rotulo}</span>
    </div>
  );
}
