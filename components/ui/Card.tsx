import { HTMLAttributes } from 'react';

type CardProps = HTMLAttributes<HTMLDivElement> & {
  interativo?: boolean;
};

export function Card({ className = '', interativo = false, ...props }: CardProps) {
  return (
    <div
      className={`rounded-2xl border border-borda bg-elevated p-5 shadow-[var(--shadow-card)] transition-[border-color,box-shadow,transform] duration-200 ${
        interativo
          ? 'hover:-translate-y-0.5 hover:border-borda-forte hover:shadow-[var(--shadow-card-hover)]'
          : ''
      } ${className}`}
      {...props}
    />
  );
}
