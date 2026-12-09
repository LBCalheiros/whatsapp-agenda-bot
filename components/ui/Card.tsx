import { HTMLAttributes } from 'react';

type CardProps = HTMLAttributes<HTMLDivElement> & {
  interativo?: boolean;
};

export function Card({ className = '', interativo = false, ...props }: CardProps) {
  return (
    <div
      className={`rounded-[22px] border border-borda/90 bg-elevated p-5 shadow-[var(--shadow-card)] transition-[border-color,box-shadow,transform] duration-200 ease-out ${
        interativo
          ? 'hover:-translate-y-0.5 hover:border-borda-forte hover:shadow-[var(--shadow-card-hover)] active:scale-[0.99]'
          : ''
      } ${className}`}
      {...props}
    />
  );
}
