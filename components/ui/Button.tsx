import { ButtonHTMLAttributes } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: 'primario' | 'secundario' | 'perigo' | 'fantasma';
  tamanho?: 'sm' | 'md';
};

export function Button({
  variante = 'primario',
  tamanho = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  const estilosVariante: Record<NonNullable<ButtonProps['variante']>, string> = {
    primario: 'bg-acento text-acento-tinta shadow-xs hover:bg-acento-hover active:scale-[0.98]',
    secundario:
      'border border-borda bg-elevated text-tinta hover:border-borda-forte hover:bg-subtle active:scale-[0.98]',
    perigo:
      'border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-ink)] hover:brightness-95 dark:hover:brightness-110 active:scale-[0.98]',
    fantasma: 'text-tinta-secundaria hover:bg-subtle hover:text-tinta active:scale-[0.98]',
  };

  const estilosTamanho: Record<NonNullable<ButtonProps['tamanho']>, string> = {
    sm: 'min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold',
    md: 'min-h-[40px] rounded-[10px] px-4 py-2 text-sm font-semibold',
  };

  return (
    <button
      type={type}
      className={`foco-visivel inline-flex cursor-pointer items-center justify-center gap-2 transition-[background-color,border-color,color,transform,box-shadow,opacity] duration-150 disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${estilosTamanho[tamanho]} ${estilosVariante[variante]} ${className}`}
      {...props}
    />
  );
}
