import { HTMLAttributes } from 'react';

type SkeletonProps = HTMLAttributes<HTMLDivElement>;

export function Skeleton({ className = '', ...props }: SkeletonProps) {
  return <div aria-hidden="true" className={`skeleton-bloco rounded-xl ${className}`} {...props} />;
}

export function SkeletonLinhas({
  linhas = 5,
  alturaLinha = 'h-11',
  rotulo = 'Carregando conteúdo…',
}: {
  linhas?: number;
  alturaLinha?: string;
  rotulo?: string;
}) {
  return (
    <div role="status" aria-live="polite" aria-label={rotulo} className="flex flex-col gap-2.5">
      {Array.from({ length: linhas }, (_, indice) => (
        <Skeleton key={indice} className={`w-full ${alturaLinha}`} />
      ))}
    </div>
  );
}
