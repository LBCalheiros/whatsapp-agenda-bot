import { HTMLAttributes } from 'react';

export type TomBadge = 'neutro' | 'acento' | 'sucesso' | 'info' | 'aviso' | 'perigo';

type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  tom?: TomBadge;
  pulsante?: boolean;
};

const ESTILOS_TOM: Record<TomBadge, string> = {
  neutro: 'border-borda bg-subtle text-tinta-secundaria',
  acento: 'border-transparent bg-acento-suave text-acento-suave-tinta',
  sucesso:
    'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-ink)]',
  info: 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-ink)]',
  aviso:
    'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-ink)]',
  perigo:
    'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-ink)]',
};

export function Badge({
  tom = 'neutro',
  pulsante = false,
  className = '',
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${ESTILOS_TOM[tom]} ${className}`}
      {...props}
    >
      {pulsante && (
        <span
          aria-hidden="true"
          className="animate-ponto-vivo h-1.5 w-1.5 rounded-full bg-current"
        />
      )}
      {children}
    </span>
  );
}
