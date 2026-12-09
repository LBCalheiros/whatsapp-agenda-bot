'use client';

import { useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { estaFresco, executarGetDeduplicado, inscreverNoCache, obterDoCache } from '@/lib/cacheApi';

type Estado<T> =
  { status: 'carregando' } | { status: 'erro'; mensagem: string } | { status: 'sucesso'; dados: T };

function estadoInicial<T>(caminho: string): Estado<T> {
  const emCache = obterDoCache<T>(caminho);
  if (emCache) {
    return { status: 'sucesso', dados: emCache.dados };
  }
  return { status: 'carregando' };
}

export function useApi<T>(caminho: string): Estado<T> {
  const [estado, setEstado] = useState<Estado<T>>(() => estadoInicial<T>(caminho));

  useEffect(() => {
    let ativo = true;

    const emCache = obterDoCache<T>(caminho);
    if (emCache) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- exibe imediatamente o dado em cache de memória ao trocar de rota/aba
      setEstado({ status: 'sucesso', dados: emCache.dados });
    } else {
      setEstado({ status: 'carregando' });
    }

    function revalidar(forcar = false) {
      if (!forcar && estaFresco(caminho)) return;

      executarGetDeduplicado<T>(caminho, () => apiFetch<T>(caminho), { forcar })
        .then((dados) => {
          if (ativo) setEstado({ status: 'sucesso', dados });
        })
        .catch((error: unknown) => {
          if (!ativo) return;
          if (obterDoCache<T>(caminho)) return;
          const mensagem = error instanceof ApiError ? error.message : 'Erro inesperado';
          setEstado({ status: 'erro', mensagem });
        });
    }

    revalidar(false);

    const cancelarInscricao = inscreverNoCache(caminho, (evento) => {
      if (!ativo) return;
      if (evento.tipo === 'atualizado') {
        setEstado({ status: 'sucesso', dados: evento.dados as T });
      } else {
        revalidar(true);
      }
    });

    return () => {
      ativo = false;
      cancelarInscricao();
    };
  }, [caminho]);

  return estado;
}
