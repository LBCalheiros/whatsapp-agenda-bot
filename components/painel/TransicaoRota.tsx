'use client';

import { usePathname } from 'next/navigation';

export function TransicaoRota({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div key={pathname} className="animate-entrar mx-auto w-full max-w-7xl">
      {children}
    </div>
  );
}
