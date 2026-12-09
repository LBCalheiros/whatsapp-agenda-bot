'use client';

import { useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { estaFresco, executarGetDeduplicado, inscreverNoCache, obterDoCache } from '@/lib/cacheApi';

type Estado<T> =
  { status: 'carregando' } | { status: 'erro'; mensagem: string } | { status: 'sucesso'; dados: T };

function estadoInicial<T>(caminho: string | null): Estado<T> {
  if (!caminho) return { status: 'carregando' };
  const emCache = obterDoCache<T>(caminho);
  if (emCache) {
    return { status: 'sucesso', dados: emCache.dados };
  }
  return { status: 'carregando' };
}

export function useApiPolling<T>(caminho: string | null, intervaloMs: number): Estado<T> {
  const [estado, setEstado] = useState<Estado<T>>(() => estadoInicial<T>(caminho));

  useEffect(() => {
    if (!caminho) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- limpa estado obsoleto quando o polling é desativado (caminho=null)
      setEstado({ status: 'carregando' });
      return;
    }

    const caminhoSeguro = caminho;
    let ativo = true;

    const emCache = obterDoCache<T>(caminhoSeguro);
    if (emCache) {
      setEstado({ status: 'sucesso', dados: emCache.dados });
    } else {
      setEstado({ status: 'carregando' });
    }

    async function buscar(opcoes: { silencioso: boolean; forcar: boolean }) {
      if (!opcoes.silencioso && !obterDoCache<T>(caminhoSeguro)) {
        setEstado({ status: 'carregando' });
      }

      if (!opcoes.forcar && estaFresco(caminhoSeguro)) {
        return;
      }

      try {
        const dados = await executarGetDeduplicado<T>(
          caminhoSeguro,
          () => apiFetch<T>(caminhoSeguro),
          { forcar: opcoes.forcar },
        );

        if (ativo) {
          setEstado({ status: 'sucesso', dados });
        }
      } catch (error) {
        if (!ativo) return;

        if (opcoes.silencioso && obterDoCache<T>(caminhoSeguro)) {
          return;
        }

        const mensagem = error instanceof ApiError ? error.message : 'Erro inesperado';
        setEstado({ status: 'erro', mensagem });
      }
    }

    void buscar({ silencioso: Boolean(emCache), forcar: false });

    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void buscar({ silencioso: true, forcar: true });
    }, intervaloMs);

    function aoMudarVisibilidade() {
      if (!document.hidden && ativo) {
        void buscar({ silencioso: true, forcar: false });
      }
    }

    document.addEventListener('visibilitychange', aoMudarVisibilidade);

    const cancelarInscricao = inscreverNoCache(caminhoSeguro, (evento) => {
      if (!ativo) return;
      if (evento.tipo === 'atualizado') {
        setEstado({ status: 'sucesso', dados: evento.dados as T });
      } else {
        void buscar({ silencioso: true, forcar: true });
      }
    });

    return () => {
      ativo = false;
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
      cancelarInscricao();
    };
  }, [caminho, intervaloMs]);

  return estado;
}
