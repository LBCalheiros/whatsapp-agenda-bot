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
    primario:
      'bg-acento text-acento-tinta shadow-xs hover:bg-acento-hover hover:shadow-[var(--shadow-accent-glow)] active:scale-[0.97]',
    secundario:
      'border border-borda bg-elevated text-tinta shadow-2xs hover:border-borda-forte hover:bg-subtle active:scale-[0.97]',
    perigo:
      'border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-ink)] hover:brightness-95 dark:hover:brightness-110 active:scale-[0.97]',
    fantasma: 'text-tinta-secundaria hover:bg-subtle hover:text-tinta active:scale-[0.97]',
  };

  const estilosTamanho: Record<NonNullable<ButtonProps['tamanho']>, string> = {
    sm: 'min-h-[36px] rounded-[11px] px-3.5 py-1.5 text-xs font-semibold',
    md: 'min-h-[42px] rounded-xl px-4.5 py-2 text-sm font-semibold',
  };

  return (
    <button
      type={type}
      className={`foco-visivel inline-flex cursor-pointer items-center justify-center gap-2 transition-[background-color,border-color,color,transform,box-shadow,opacity] duration-150 ease-out disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${estilosTamanho[tamanho]} ${estilosVariante[variante]} ${className}`}
      {...props}
    />
  );
}
