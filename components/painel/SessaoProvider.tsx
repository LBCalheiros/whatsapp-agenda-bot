'use client';

import { createContext, useContext } from 'react';

export type SessaoCliente = {
  usuarioId: number;
  role: 'gerente' | 'funcionario';
  profissionalId: number | null;
  escopoSessao: string;
};

const SessaoContext = createContext<SessaoCliente | null>(null);

export function SessaoProvider({
  sessao,
  children,
}: {
  sessao: SessaoCliente;
  children: React.ReactNode;
}) {
  return <SessaoContext.Provider value={sessao}>{children}</SessaoContext.Provider>;
}

export function useSessao(): SessaoCliente {
  const ctx = useContext(SessaoContext);
  if (!ctx) {
    throw new Error('useSessao deve ser usado dentro de SessaoProvider');
  }
  return ctx;
}
