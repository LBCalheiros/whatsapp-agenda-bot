import { pool } from '@/infra/database';
import { formatarDataHora, paraHorarioLocal, paraInstanteReal } from '@/infra/data';

export type TipoAvisoAgendamento =
  | 'conflito_horario'
  | 'margem_intervalo'
  | 'colisao_bloqueio'
  | 'fora_expediente'
  | 'servico_inativo'
  | 'profissional_inativo'
  | 'profissional_sem_servico';

export type SeveridadeAviso = 'perigo' | 'aviso';

export type LinkAviso = {
  rotulo: string;
  href: string;
};

export type AvisoAgendamentoFuturo = {
  id: string;
  tipo: TipoAvisoAgendamento;
  severidade: SeveridadeAviso;
  titulo: string;
  descricao: string;
  agendamentoId: number;
  dataHora: string;
  clienteNome: string | null;
  clienteTelefone: string;
  profissionalId: number;
  profissionalNome: string;
  servicoId: number;
  servicoNome: string;
  links: LinkAviso[];
};

export type AgendamentoParaAviso = {
  id: number;
  data_hora: string;
  duracao_minutos: number;
  intervalo_minutos: number;
  status: string;
  cliente_id: number;
  cliente_nome: string | null;
  cliente_telefone: string;
  profissional_id: number;
  profissional_nome: string;
  profissional_ativo: boolean;
  servico_id: number;
  servico_nome: string;
  servico_ativo: boolean;
  servico_intervalo_minutos: number;
  profissional_atende_servico: boolean;
};

export type RegraParaAviso = {
  profissional_id: number;
  dia_semana: number;
  horario_inicio: string;
  horario_fim: string;
};

export type BloqueioParaAviso = {
  id: number;
  profissional_id: number;
  inicio: string;
  fim: string;
  motivo: string | null;
};

const JANELA_CONTEXTO_ANTERIOR_MS = 24 * 60 * 60 * 1000;
const STATUS_ATIVOS = new Set(['agendado', 'confirmado']);

function formatarHoraBRT(data: Date): string {
  return data.toLocaleTimeString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function linkAbrirAgendamento(agendamentoId: number): LinkAviso {
  return {
    rotulo: 'Abrir agendamento',
    href: `/painel/agenda?aba=proximos&agendamento=${agendamentoId}`,
  };
}

function criarAvisoBase(
  id: string,
  tipo: TipoAvisoAgendamento,
  severidade: SeveridadeAviso,
  titulo: string,
  descricao: string,
  alvo: AgendamentoParaAviso,
  links: LinkAviso[],
): AvisoAgendamentoFuturo {
  return {
    id,
    tipo,
    severidade,
    titulo,
    descricao,
    agendamentoId: alvo.id,
    dataHora: alvo.data_hora,
    clienteNome: alvo.cliente_nome,
    clienteTelefone: alvo.cliente_telefone,
    profissionalId: alvo.profissional_id,
    profissionalNome: alvo.profissional_nome,
    servicoId: alvo.servico_id,
    servicoNome: alvo.servico_nome,
    links,
  };
}

export function avaliarAvisosAgendamentosFuturos(
  dados: {
    agendamentos: AgendamentoParaAviso[];
    regras: RegraParaAviso[];
    bloqueios: BloqueioParaAviso[];
  },
  agora: Date = new Date(),
): AvisoAgendamentoFuturo[] {
  const agoraMs = agora.getTime();
  const avisos: AvisoAgendamentoFuturo[] = [];

  const ativos = dados.agendamentos
    .filter((a) => STATUS_ATIVOS.has(a.status))
    .slice()
    .sort((a, b) => {
      const diff = new Date(a.data_hora).getTime() - new Date(b.data_hora).getTime();
      return diff !== 0 ? diff : a.id - b.id;
    });

  const porProfissional = new Map<number, AgendamentoParaAviso[]>();
  for (const agendamento of ativos) {
    const lista = porProfissional.get(agendamento.profissional_id) ?? [];
    lista.push(agendamento);
    porProfissional.set(agendamento.profissional_id, lista);
  }

  for (const grupo of porProfissional.values()) {
    for (let i = 0; i < grupo.length; i += 1) {
      const anterior = grupo[i];
      const anteriorInicio = new Date(anterior.data_hora);
      const anteriorInicioMs = anteriorInicio.getTime();
      const anteriorFimMs = anteriorInicioMs + Math.max(0, anterior.duracao_minutos) * 60_000;
      const margemExigidaMin = Math.max(0, anterior.servico_intervalo_minutos ?? 0);
      const limiteMargemMs = anteriorFimMs + margemExigidaMin * 60_000;

      for (let j = i + 1; j < grupo.length; j += 1) {
        const proximo = grupo[j];
        const proximoInicio = new Date(proximo.data_hora);
        const proximoInicioMs = proximoInicio.getTime();

        if (proximoInicioMs >= limiteMargemMs) {
          break;
        }

        // Nunca gera avisos quando o agendamento seguinte ja ficou no passado.
        if (proximoInicioMs < agoraMs) {
          continue;
        }

        const anteriorEhFuturo = anteriorInicioMs >= agoraMs;
        const alvo = anteriorEhFuturo ? anterior : proximo;
        const nomeAnterior = anterior.cliente_nome ?? anterior.cliente_telefone;
        const nomeProximo = proximo.cliente_nome ?? proximo.cliente_telefone;

        if (anteriorFimMs > proximoInicioMs) {
          const titulo = anteriorEhFuturo
            ? 'Conflito de horário com próximo atendimento'
            : 'Conflito de horário com atendimento em andamento';
          const descricao = anteriorEhFuturo
            ? `${formatarHoraBRT(anteriorInicio)} (${anterior.servico_nome}, ${anterior.duracao_minutos} min) invade o início de ${nomeProximo} às ${formatarHoraBRT(proximoInicio)}.`
            : `Atendimento anterior (${nomeAnterior}, às ${formatarHoraBRT(anteriorInicio)}) invade este horário das ${formatarHoraBRT(proximoInicio)}.`;

          avisos.push(
            criarAvisoBase(
              `conflito_horario-${anterior.id}-${proximo.id}`,
              'conflito_horario',
              'perigo',
              titulo,
              descricao,
              alvo,
              [linkAbrirAgendamento(alvo.id)],
            ),
          );
          continue;
        }

        if (margemExigidaMin > 0) {
          const folgaMinutos = Math.floor((proximoInicioMs - anteriorFimMs) / 60_000);
          if (folgaMinutos < margemExigidaMin) {
            avisos.push(
              criarAvisoBase(
                `margem_intervalo-${anterior.id}-${proximo.id}`,
                'margem_intervalo',
                'aviso',
                'Margem menor que o intervalo configurado',
                `Folga de ${folgaMinutos} min entre ${formatarHoraBRT(anteriorInicio)} e ${formatarHoraBRT(proximoInicio)}, abaixo dos ${margemExigidaMin} min de ${anterior.servico_nome}.`,
                alvo,
                [
                  linkAbrirAgendamento(alvo.id),
                  { rotulo: 'Ver serviços', href: '/painel/servicos' },
                ],
              ),
            );
          }
        }
      }
    }
  }

  const regrasPorProfDia = new Map<string, RegraParaAviso>();
  for (const regra of dados.regras) {
    regrasPorProfDia.set(`${regra.profissional_id}:${regra.dia_semana}`, regra);
  }

  const bloqueiosPorProf = new Map<number, BloqueioParaAviso[]>();
  for (const bloqueio of dados.bloqueios) {
    const lista = bloqueiosPorProf.get(bloqueio.profissional_id) ?? [];
    lista.push(bloqueio);
    bloqueiosPorProf.set(bloqueio.profissional_id, lista);
  }
  for (const lista of bloqueiosPorProf.values()) {
    lista.sort((a, b) => {
      const diff = new Date(a.inicio).getTime() - new Date(b.inicio).getTime();
      return diff !== 0 ? diff : a.id - b.id;
    });
  }

  for (const agendamento of ativos) {
    const inicio = new Date(agendamento.data_hora);
    const inicioMs = inicio.getTime();
    if (inicioMs < agoraMs) {
      continue;
    }

    const fim = new Date(inicioMs + Math.max(0, agendamento.duracao_minutos) * 60_000);
    const fimMs = fim.getTime();

    const bloqueiosProf = bloqueiosPorProf.get(agendamento.profissional_id) ?? [];
    const bloqueioColisao = bloqueiosProf.find((b) => {
      const bInicioMs = new Date(b.inicio).getTime();
      const bFimMs = new Date(b.fim).getTime();
      return inicioMs < bFimMs && fimMs > bInicioMs;
    });

    if (bloqueioColisao) {
      const inicioBloqueio = formatarDataHora(new Date(bloqueioColisao.inicio));
      const fimBloqueio = formatarDataHora(new Date(bloqueioColisao.fim));
      avisos.push(
        criarAvisoBase(
          `colisao_bloqueio-${agendamento.id}`,
          'colisao_bloqueio',
          'perigo',
          'Agendamento em horário bloqueado',
          `Colide com bloqueio de ${inicioBloqueio} até ${fimBloqueio}${bloqueioColisao.motivo ? ` (${bloqueioColisao.motivo})` : ''}.`,
          agendamento,
          [
            linkAbrirAgendamento(agendamento.id),
            { rotulo: 'Ver bloqueios', href: '/painel/disponibilidade' },
          ],
        ),
      );
    }

    const inicioLocal = paraHorarioLocal(inicio);
    const diaSemana = inicioLocal.getUTCDay();
    const regra = regrasPorProfDia.get(`${agendamento.profissional_id}:${diaSemana}`);

    if (!regra) {
      avisos.push(
        criarAvisoBase(
          `fora_expediente-${agendamento.id}`,
          'fora_expediente',
          'aviso',
          'Fora do expediente configurado',
          `${agendamento.profissional_nome} não possui expediente configurado para este dia da semana.`,
          agendamento,
          [
            linkAbrirAgendamento(agendamento.id),
            { rotulo: 'Ver expediente', href: '/painel/disponibilidade' },
          ],
        ),
      );
    } else {
      const [horaIni, minIni] = regra.horario_inicio.split(':').map(Number);
      const [horaFim, minFim] = regra.horario_fim.split(':').map(Number);

      const inicioExpLocal = new Date(inicioLocal);
      inicioExpLocal.setUTCHours(horaIni, minIni, 0, 0);
      const fimExpLocal = new Date(inicioLocal);
      fimExpLocal.setUTCHours(horaFim, minFim, 0, 0);

      const inicioExpMs = paraInstanteReal(inicioExpLocal).getTime();
      const fimExpMs = paraInstanteReal(fimExpLocal).getTime();

      if (inicioMs < inicioExpMs || fimMs > fimExpMs) {
        avisos.push(
          criarAvisoBase(
            `fora_expediente-${agendamento.id}`,
            'fora_expediente',
            'aviso',
            'Fora do expediente configurado',
            `Horário (${formatarHoraBRT(inicio)} às ${formatarHoraBRT(fim)}) ultrapassa o expediente de ${regra.horario_inicio.slice(0, 5)} às ${regra.horario_fim.slice(0, 5)}.`,
            agendamento,
            [
              linkAbrirAgendamento(agendamento.id),
              { rotulo: 'Ver expediente', href: '/painel/disponibilidade' },
            ],
          ),
        );
      }
    }

    if (!agendamento.profissional_ativo) {
      avisos.push(
        criarAvisoBase(
          `profissional_inativo-${agendamento.id}`,
          'profissional_inativo',
          'perigo',
          'Profissional desativado',
          `${agendamento.profissional_nome} está inativo no cadastro de equipe.`,
          agendamento,
          [
            linkAbrirAgendamento(agendamento.id),
            { rotulo: 'Ver profissionais', href: '/painel/profissionais' },
          ],
        ),
      );
    }

    if (!agendamento.servico_ativo) {
      avisos.push(
        criarAvisoBase(
          `servico_inativo-${agendamento.id}`,
          'servico_inativo',
          'aviso',
          'Serviço desativado',
          `O serviço ${agendamento.servico_nome} está inativo no catálogo.`,
          agendamento,
          [
            linkAbrirAgendamento(agendamento.id),
            { rotulo: 'Ver serviços', href: '/painel/servicos' },
          ],
        ),
      );
    }

    if (
      agendamento.profissional_ativo &&
      agendamento.servico_ativo &&
      !agendamento.profissional_atende_servico
    ) {
      avisos.push(
        criarAvisoBase(
          `profissional_sem_servico-${agendamento.id}`,
          'profissional_sem_servico',
          'aviso',
          'Profissional desvinculado do serviço',
          `${agendamento.profissional_nome} não está mais vinculado ao serviço ${agendamento.servico_nome}.`,
          agendamento,
          [
            linkAbrirAgendamento(agendamento.id),
            { rotulo: 'Ver profissionais', href: '/painel/profissionais' },
          ],
        ),
      );
    }
  }

  const pesoSeveridade: Record<SeveridadeAviso, number> = {
    perigo: 0,
    aviso: 1,
  };

  return avisos.sort((a, b) => {
    const diffData = new Date(a.dataHora).getTime() - new Date(b.dataHora).getTime();
    if (diffData !== 0) return diffData;
    const diffSev = pesoSeveridade[a.severidade] - pesoSeveridade[b.severidade];
    if (diffSev !== 0) return diffSev;
    if (a.agendamentoId !== b.agendamentoId) return a.agendamentoId - b.agendamentoId;
    return a.id.localeCompare(b.id);
  });
}

export async function listarAvisosDashboard(
  agora: Date = new Date(),
): Promise<AvisoAgendamentoFuturo[]> {
  const inicioContexto = new Date(agora.getTime() - JANELA_CONTEXTO_ANTERIOR_MS);

  const { rows: agendamentos } = await pool.query<AgendamentoParaAviso>(
    `SELECT
       a.id,
       a.data_hora,
       a.duracao_minutos,
       a.intervalo_minutos,
       a.status,
       a.cliente_id,
       c.nome AS cliente_nome,
       c.telefone AS cliente_telefone,
       a.profissional_id,
       p.nome AS profissional_nome,
       p.ativo AS profissional_ativo,
       a.servico_id,
       s.nome AS servico_nome,
       s.ativo AS servico_ativo,
       s.intervalo_minutos AS servico_intervalo_minutos,
       EXISTS (
         SELECT 1
         FROM profissional_servicos ps
         WHERE ps.profissional_id = a.profissional_id
           AND ps.servico_id = a.servico_id
       ) AS profissional_atende_servico
     FROM agendamentos a
     JOIN clientes c ON c.id = a.cliente_id
     JOIN profissionais p ON p.id = a.profissional_id
     JOIN servicos s ON s.id = a.servico_id
     WHERE a.status IN ('agendado', 'confirmado')
       AND a.data_hora >= $1
     ORDER BY a.data_hora ASC, a.id ASC`,
    [inicioContexto],
  );

  const agoraMs = agora.getTime();
  const temFuturo = agendamentos.some((a) => new Date(a.data_hora).getTime() >= agoraMs);
  if (!temFuturo) {
    return [];
  }

  const profissionalIds = Array.from(new Set(agendamentos.map((a) => a.profissional_id)));

  const [{ rows: regras }, { rows: bloqueios }] = await Promise.all([
    pool.query<RegraParaAviso>(
      `SELECT profissional_id, dia_semana, horario_inicio, horario_fim
       FROM regras_disponibilidade
       WHERE profissional_id = ANY($1::int[])`,
      [profissionalIds],
    ),
    pool.query<BloqueioParaAviso>(
      `SELECT id, profissional_id, inicio, fim, motivo
       FROM indisponibilidades
       WHERE profissional_id = ANY($1::int[])
         AND fim > $2
       ORDER BY inicio ASC, id ASC`,
      [profissionalIds, agora],
    ),
  ]);

  return avaliarAvisosAgendamentosFuturos({ agendamentos, regras, bloqueios }, agora);
}
