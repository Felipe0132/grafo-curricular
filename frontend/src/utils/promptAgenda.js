import { DIAS, SLOT_INDEX, TIME_SLOTS, getTurma } from './horariosEngine.js'
import { codigoCurto } from './formatters.js'

const SLOT_BY_ID = Object.fromEntries(TIME_SLOTS.map((s) => [s.id, s]))

const DIA_COMPLETO = {
  Segunda: 'Segunda-feira',
  Terça: 'Terça-feira',
  Quarta: 'Quarta-feira',
  Quinta: 'Quinta-feira',
  Sexta: 'Sexta-feira',
  Sábado: 'Sábado',
}

function unirSlotsConsecutivos(slots) {
  const ordenados = [...new Set(slots)]
    .filter((s) => SLOT_BY_ID[s])
    .sort((a, b) => SLOT_INDEX[a] - SLOT_INDEX[b])

  if (ordenados.length === 0) return []

  const faixas = []
  let inicio = ordenados[0]
  let fim = ordenados[0]

  for (let i = 1; i < ordenados.length; i++) {
    const atual = ordenados[i]
    if (SLOT_INDEX[atual] === SLOT_INDEX[fim] + 1) {
      fim = atual
    } else {
      faixas.push({ inicio, fim })
      inicio = atual
      fim = atual
    }
  }
  faixas.push({ inicio, fim })
  return faixas
}

export function gerarPromptAgenda({
  periodoAtual,
  regular,
  selecionadas,
  ofertasByCodigo,
  analise,
  nomeArquivo,
  curso = null,
  dias = DIAS,
}) {
  const nomeCurso = curso?.nome || 'Engenharia de Computação'
  const sigla = curso?.sigla || 'COM2023'
  const codigos = Object.keys(selecionadas || {}).filter((c) => ofertasByCodigo[c])
  const eventosPorDia = Object.fromEntries(dias.map((d) => [d, []]))

  for (const codigo of codigos) {
    const oferta = ofertasByCodigo[codigo]
    const turma = getTurma(oferta, selecionadas[codigo])
    if (!turma) continue

    const porDia = {}
    for (const enc of turma.encontros) {
      if (!porDia[enc.dia]) {
        porDia[enc.dia] = { slots: [], salas: new Set(), profs: new Set() }
      }
      for (const s of enc.slots) porDia[enc.dia].slots.push(s)
      if (enc.sala) porDia[enc.dia].salas.add(enc.sala)
      if (enc.professor) porDia[enc.dia].profs.add(enc.professor)
    }

    for (const [dia, dados] of Object.entries(porDia)) {
      if (!eventosPorDia[dia]) continue
      const faixas = unirSlotsConsecutivos(dados.slots)
      for (const fx of faixas) {
        const sIni = SLOT_BY_ID[fx.inicio]
        const sFim = SLOT_BY_ID[fx.fim]
        const codigoSlot = fx.inicio === fx.fim ? fx.inicio : `${fx.inicio}–${fx.fim}`
        eventosPorDia[dia].push({
          sortIdx: SLOT_INDEX[fx.inicio],
          horario: `${sIni.inicio} às ${sFim.fim} (${codigoSlot})`,
          nome: oferta.nome,
          sigla: oferta.sigla,
          codigo: codigoCurto(codigo),
          grupo: turma.grupo !== 'Única' ? turma.grupo : null,
          origem: turma.isFlex ? 'FLEX' : null,
          salas: [...dados.salas],
          profs: [...dados.profs],
        })
      }
    }
  }

  const linhas = [
    'Você é um assistente de organização de agendas. Cadastre as minhas aulas semanais abaixo na minha agenda (ex.: Google Calendar / Outlook / Apple Calendar) como eventos recorrentes toda semana.',
    '',
    'Configurações:',
    '- Fuso horário: America/Sao_Paulo (Horário de Brasília).',
    '- Recorrência: semanal, durante todo o semestre letivo (se eu ainda não informei a data de início e fim do semestre, me pergunte antes de criar).',
    '- Título de cada evento: Nome da disciplina (adicione o grupo, quando houver).',
    '- Local: Sala informada + " · UFCIMG Campus Divinópolis".',
    '- Descrição: inclua código da disciplina, sigla e nome do professor.',
    '- Lembrete: 15 minutos antes de cada aula.',
    '',
    `Resumo da grade: ${nomeCurso} (${sigla}) · ${periodoAtual}º período (${regular ? 'Regular' : 'Irregular'}) · ${analise?.totalDisciplinas ?? codigos.length} disciplina(s) · ${analise?.totalHorasSemestre ?? 0}h semestrais${nomeArquivo ? ` · Fonte: ${nomeArquivo}` : ''}.`,
    '',
    'Horários por dia da semana:',
  ]

  for (const dia of dias) {
    const lista = eventosPorDia[dia].sort((a, b) => a.sortIdx - b.sortIdx)
    linhas.push('')
    linhas.push(`### ${DIA_COMPLETO[dia] || dia}`)
    if (lista.length === 0) {
      linhas.push('- Sem aulas.')
      continue
    }
    for (const ev of lista) {
      const extras = [
        ev.grupo,
        ev.origem,
        ev.salas.length > 0 ? `Sala ${ev.salas.join('/')}` : null,
        ev.profs.length > 0 ? `Prof. ${ev.profs.join(', ')}` : null,
        `Código: ${ev.codigo}`,
      ].filter(Boolean)
      linhas.push(`- ${ev.horario} — ${ev.nome}${extras.length ? ` | ${extras.join(' | ')}` : ''}`)
    }
  }

  if (analise?.paresConflito?.length > 0) {
    linhas.push('')
    linhas.push('Atenção — conflitos de horário presentes nesta seleção:')
    for (const par of analise.paresConflito) {
      linhas.push(`- ${par.aSigla} × ${par.bSigla} (${par.ocorrencias.join(', ')})`)
    }
  }

  linhas.push('')
  linhas.push('Ao terminar, me confirme a lista de eventos criados (ou peça a data de início/término do semestre caso precise).')

  return linhas.join('\n')
}
