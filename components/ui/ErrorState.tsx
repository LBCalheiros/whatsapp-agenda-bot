// Ícone obtido via better-icons: ph:warning-circle-duotone
export function ErrorState({ mensagem }: { mensagem: string }) {
  return (
    <div
      role="alert"
      aria-live="polite"
      className="animate-painel flex items-start gap-2.5 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-ink)]"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 256 256"
        fill="none"
        className="mt-0.5 h-[18px] w-[18px] shrink-0"
      >
        <g fill="currentColor">
          <path d="M224 128a96 96 0 1 1-96-96a96 96 0 0 1 96 96" opacity=".2" />
          <path d="M128 24a104 104 0 1 0 104 104A104.11 104.11 0 0 0 128 24m0 192a88 88 0 1 1 88-88a88.1 88.1 0 0 1-88 88m-8-80V80a8 8 0 0 1 16 0v56a8 8 0 0 1-16 0m20 36a12 12 0 1 1-12-12a12 12 0 0 1 12 12" />
        </g>
      </svg>
      <span className="min-w-0 break-words">{mensagem}</span>
    </div>
  );
}
