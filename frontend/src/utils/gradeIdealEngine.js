import { DIAS_COM_SABADO, SLOT_INDEX, getTurmasPrincipais } from './horariosEngine.js'
import { calcularCaminhoCriticoRestante, simularFormatura } from './planejadorFormatura.js'

const SLOTS_POR_DIA = 15 // 6M + 5T + 4N
const DIA_INDEX = Object.fromEntries(DIAS_COM_SABADO.map((d, i) => [d, i]))

export function turmaParaBitmask(turma) {
  let mask = 0n
  if (!turma) return mask
  for (const enc of turma.encontros || []) {
    const dIdx = DIA_INDEX[enc.dia]
    if (dIdx === undefined) continue
    for (const slot of enc.slots || []) {
      const sIdx = SLOT_INDEX[slot]
      if (sIdx === undefined) continue
      const bitPos = BigInt(dIdx * SLOTS_POR_DIA + sIdx)
      mask |= 1n << bitPos
    }
  }
  return mask
}

export function turmaRespeitaTurnos(turma, turnosPermitidos) {
  if (!turma) return false
  const allowSet = new Set(turnosPermitidos || ['M', 'T', 'N'])
  for (const enc of turma.encontros || []) {
    for (const slot of enc.slots || []) {
      const turno = slot.slice(-1)
      if (!allowSet.has(turno)) return false
    }
  }
  return true
}

export function turmaRespeitaDias(turma, diasEvitar) {
  if (!diasEvitar || diasEvitar.length === 0) return true
  const avoidSet = new Set(diasEvitar)
  for (const enc of turma.encontros || []) {
    if (avoidSet.has(enc.dia)) return false
  }
  return true
}

export function calcularMetricasErgonomicas(mask) {
  let janelas = 0
  let diasComAula = 0

  for (let d = 0; d < DIAS_COM_SABADO.length; d++) {
    let primeiro = -1
    let ultimo = -1
    let ocupados = 0
    for (let s = 0; s < SLOTS_POR_DIA; s++) {
      const bitPos = BigInt(d * SLOTS_POR_DIA + s)
      if ((mask & (1n << bitPos)) !== 0n) {
        if (primeiro === -1) primeiro = s
        ultimo = s
        ocupados++
      }
    }
    if (ocupados > 0) {
      diasComAula++
      janelas += Math.max(0, (ultimo - primeiro + 1) - ocupados)
    }
  }

  return { janelas, diasComAula }
}

function obterCoRequisitosMutuosElegiveis(item, itemsPorCodigo, aprovadasSet) {
  const res = []
  for (const cr of item.corequisitos || []) {
    if (!cr.mutuo) continue
    if (aprovadasSet.has(cr.codigo)) continue
    if (itemsPorCodigo[cr.codigo]?.elegivel) res.push(cr.codigo)
  }
  return res
}

function calcularPrioridadeUnidade({
  itens,
  slackPorCodigo,
  chObrigatoriaFaltante,
  chOptativaFaltante,
  semestresRestantes,
  objetivo,
}) {
  let score = 0
  const motivos = []

  const semRest = Math.max(1, semestresRestantes || 1)
  const pressaoOpt = chOptativaFaltante > 0 ? chOptativaFaltante / semRest : 0

  let temCritica = false
  let temDependencia = false
  let temPeriodoAtual = false
  let temOptativa = false
  let temAdiantamento = false

  for (const item of itens) {
    const slack = item.natureza === 'obrigatoria' ? (slackPorCodigo[item.codigo] ?? 99) : 99
    const blocking = item.metricas?.blocking_factor || 0
    const crit = item.metricas?.score_criticidade || 0
    const ch = item.carga_horaria || 60

    if (item.natureza === 'obrigatoria' && slack === 0) {
      temCritica = true
      score += objetivo === 'formatura' ? 1400 : 1000
    }

    if (item.categoria === 'dependencia') {
      temDependencia = true
      score += 620 + blocking * 12 + crit * 1.5
    } else if (item.categoria === 'periodo_atual') {
      temPeriodoAtual = true
      score += (chObrigatoriaFaltante > 0 ? 420 : 150) + crit * 2.5 + blocking * 6
    } else if (item.categoria === 'optativa') {
      temOptativa = true
      if (chOptativaFaltante <= 0) {
        score += 10
      } else {
        const multOpt = objetivo === 'optativas' ? 4.2 : objetivo === 'formatura' ? 1.1 : 2.1
        const bonusDeficit = Math.min(450, pressaoOpt * multOpt)
        score += 160 + bonusDeficit + (ch >= 60 ? 30 : 0)
      }
    } else if (item.categoria === 'adiantamento') {
      temAdiantamento = true
      const multAd = objetivo === 'formatura' ? 1.45 : 1.0
      score += (chObrigatoriaFaltante > 0 ? 180 * multAd : 40) + crit * 1.6 + blocking * 7
    }
  }

  if (temCritica) motivos.push('Caminho crítico')
  if (temDependencia) motivos.push('Pendência')
  if (temPeriodoAtual && !temDependencia) motivos.push('Seu período')
  if (temOptativa) {
    const chOpt = itens.reduce((acc, i) => acc + (i.natureza === 'optativa' ? i.carga_horaria || 0 : 0), 0)
    motivos.push(chOptativaFaltante > 0 ? `+${chOpt}h optativa` : 'Optativa (meta já batida)')
  }
  if (temAdiantamento) motivos.push('Adiantamento')

  return {
    prioridade: Math.round(score),
    motivoPrincipal: motivos[0] || 'Elegível',
    motivos,
  }
}

function construirUnidades({
  grafo,
  elegibilidade,
  aprovadasSet,
  turnosPermitidos,
  diasEvitar,
  excluidasSet,
  incluirOptativas,
  incluirAdiantamento,
  slackPorCodigo,
  chObrigatoriaFaltante,
  chOptativaFaltante,
  semestresRestantes,
  objetivo,
  fixadasSet,
}) {
  const nodesByCode = Object.fromEntries((grafo?.nodes || []).map((n) => [n.codigo, n]))
  const itemsPorCodigo = elegibilidade.itemsPorCodigo
  const usados = new Set()
  const unidades = []

  const elegiveisOrdenadas = [...(elegibilidade.todasElegiveis || [])]

  for (const item of elegiveisOrdenadas) {
    if (usados.has(item.codigo)) continue
    if (excluidasSet.has(item.codigo)) continue

    const isFixada = fixadasSet.has(item.codigo)
    if (!isFixada) {
      if (item.categoria === 'optativa' && !incluirOptativas) continue
      if (item.categoria === 'adiantamento' && !incluirAdiantamento) continue
    }

    // Agrupa co-requisitos mútuos pendentes em uma única unidade indivisível
    const grupoCodigos = [item.codigo]
    const fila = [item.codigo]
    let parValido = true
    usados.add(item.codigo)

    while (fila.length > 0) {
      const atual = fila.shift()
      const obj = itemsPorCodigo[atual]
      if (!obj) continue
      const mutuos = obterCoRequisitosMutuosElegiveis(obj, itemsPorCodigo, aprovadasSet)
      for (const m of mutuos) {
        if (excluidasSet.has(m)) {
          parValido = false
        } else if (!usados.has(m)) {
          usados.add(m)
          grupoCodigos.push(m)
          fila.push(m)
        }
      }
      // Também verifica se algum outro nó obrigatório do grafo declara `atual` como mútuo e não está aprovado/elegível
      const nodeAtual = nodesByCode[atual]
      for (const cm of nodeAtual?.corequisitos_mutuos || []) {
        if (!aprovadasSet.has(cm.codigo) && !itemsPorCodigo[cm.codigo]?.elegivel) {
          parValido = false
        }
      }
    }

    if (!parValido) continue

    const itens = grupoCodigos.map((c) => ({
      ...itemsPorCodigo[c],
      metricas: nodesByCode[c]?.metricas || null,
    }))

    // Gera todas as combinações livres de conflito de turmas do grupo
    const turmasPorItem = itens.map((it) => {
      const principais = getTurmasPrincipais(it)
      const lista = principais.length > 0 ? principais : it.turmas || []
      return lista
        .filter((t) => turmaRespeitaTurnos(t, turnosPermitidos) && turmaRespeitaDias(t, diasEvitar))
        .map((t) => ({ turma: t, mask: turmaParaBitmask(t) }))
    })

    if (turmasPorItem.some((arr) => arr.length === 0)) continue

    const opcoesTurmas = []
    const combinar = (idx, maskAcc, escolhidas) => {
      if (idx === turmasPorItem.length) {
        opcoesTurmas.push({
          mask: maskAcc,
          selecao: Object.fromEntries(escolhidas.map((e) => [e.codigo, e.turma])),
        })
        return
      }
      for (const cand of turmasPorItem[idx]) {
        if ((maskAcc & cand.mask) !== 0n) continue
        escolhidas.push({ codigo: itens[idx].codigo, turma: cand.turma })
        combinar(idx + 1, maskAcc | cand.mask, escolhidas)
        escolhidas.pop()
      }
    }
    combinar(0, 0n, [])

    if (opcoesTurmas.length === 0) continue

    // Ordena opções de turma por menor quantidade de janelas próprias
    opcoesTurmas.sort((a, b) => {
      const ea = calcularMetricasErgonomicas(a.mask)
      const eb = calcularMetricasErgonomicas(b.mask)
      return ea.janelas - eb.janelas || ea.diasComAula - eb.diasComAula
    })

    const cargaHoraria = itens.reduce((acc, it) => acc + (it.carga_horaria || 60), 0)
    const chObrig = itens.reduce((acc, it) => acc + (it.natureza === 'obrigatoria' ? it.carga_horaria || 0 : 0), 0)
    const chOpt = itens.reduce((acc, it) => acc + (it.natureza === 'optativa' ? it.carga_horaria || 0 : 0), 0)
    const { prioridade, motivoPrincipal, motivos } = calcularPrioridadeUnidade({
      itens,
      slackPorCodigo,
      chObrigatoriaFaltante,
      chOptativaFaltante,
      semestresRestantes,
      objetivo,
    })

    const ehFixada = grupoCodigos.some((c) => fixadasSet.has(c))

    unidades.push({
      id: grupoCodigos.join('+'),
      codigos: grupoCodigos,
      itens,
      cargaHoraria,
      chObrig,
      chOpt,
      qtdDisciplinas: itens.length,
      opcoesTurmas: opcoesTurmas.slice(0, 4), // limita explosão combinatória preservando melhores opções
      prioridade,
      motivoPrincipal,
      motivos,
      ehFixada,
      densidade: prioridade / Math.max(15, cargaHoraria),
    })
  }

  return unidades
}

export function montarGradesIdeais({
  grafo,
  elegibilidade,
  aprovadasSet = new Set(),
  chObrigatoriaFaltante = 0,
  chOptativaFaltante = 0,
  semestreAtual = '2026.2',
  opcoes = {},
}) {
  const {
    objetivo = 'equilibrada',
    metaHoras = 360,
    maxDisciplinas = 7,
    turnosPermitidos = ['M', 'T', 'N'],
    diasEvitar = [],
    fixadas = [],
    excluidas = [],
    incluirOptativas = true,
    incluirAdiantamento = true,
  } = opcoes

  const fixadasSet = new Set(fixadas || [])
  const excluidasSet = new Set(excluidas || [])

  const cc = calcularCaminhoCriticoRestante({
    grafo,
    aprovadasSet,
    semestreInicial: semestreAtual,
    ofertaParImpar: true,
  })
  const semestresRestantes = Math.max(1, cc.semestresMinimosPeloGrafo)

  const todasUnidades = construirUnidades({
    grafo,
    elegibilidade,
    aprovadasSet,
    turnosPermitidos,
    diasEvitar,
    excluidasSet,
    incluirOptativas,
    incluirAdiantamento,
    slackPorCodigo: cc.slackPorCodigo,
    chObrigatoriaFaltante,
    chOptativaFaltante,
    semestresRestantes,
    objetivo,
    fixadasSet,
  })

  // Separar fixadas e verificar se são compatíveis entre si
  const unidadesFixadas = todasUnidades.filter((u) => u.ehFixada)
  const candidatas = todasUnidades
    .filter((u) => !u.ehFixada)
    .sort((a, b) => b.prioridade - a.prioridade || b.densidade - a.densidade)

  let maskBase = 0n
  let horasBase = 0
  let qtdBase = 0
  let scoreBase = 0
  const baseEscolhidas = []

  // Checa se há conflito entre as matérias fixadas
  const encontrarBaseFixada = (idx, maskAcc, escolhidas) => {
    if (idx === unidadesFixadas.length) {
      maskBase = maskAcc
      for (const e of escolhidas) baseEscolhidas.push(e)
      return true
    }
    const u = unidadesFixadas[idx]
    for (const op of u.opcoesTurmas) {
      if ((maskAcc & op.mask) !== 0n) continue
      escolhidas.push({ unidade: u, opcao: op })
      if (encontrarBaseFixada(idx + 1, maskAcc | op.mask, escolhidas)) return true
      escolhidas.pop()
    }
    return false
  }

  if (unidadesFixadas.length > 0 && !encontrarBaseFixada(0, 0n, [])) {
    return {
      opcoes: [],
      avisos: ['As matérias fixadas têm conflito de horário entre si ou não cabem nos turnos/dias permitidos.'],
      iteracoes: 0,
    }
  }

  for (const e of baseEscolhidas) {
    horasBase += e.unidade.cargaHoraria
    qtdBase += e.unidade.qtdDisciplinas
    scoreBase += e.unidade.prioridade
  }

  // Pré-cálculo de sufixo para upper bound do Branch & Bound
  const sufixoScore = new Array(candidatas.length + 1).fill(0)
  for (let i = candidatas.length - 1; i >= 0; i--) {
    sufixoScore[i] = sufixoScore[i + 1] + candidatas[i].prioridade
  }

  const MAX_ITERACOES = 60_000
  const MAX_SOLUCOES = 3
  const pesoJanela = objetivo === 'compacta' ? 28 : 8
  const pesoDia = objetivo === 'compacta' ? 22 : 4

  let iteracoes = 0
  const topSolucoes = []
  const assinaturasVistas = new Set()

  const avaliarESalvar = (escolhidas, mask, horas, qtd, scoreBruto) => {
    const ergo = calcularMetricasErgonomicas(mask)
    const scoreFinal = scoreBruto - ergo.janelas * pesoJanela - ergo.diasComAula * pesoDia

    // Se ainda não encheu o Top 3 ou supera a pior do Top 3
    if (
      topSolucoes.length >= MAX_SOLUCOES &&
      scoreFinal <= topSolucoes[topSolucoes.length - 1].scoreFinal
    ) {
      return
    }

    const codsSorted = escolhidas
      .flatMap((e) => e.unidade.codigos)
      .sort()
      .join('|')
    if (assinaturasVistas.has(codsSorted)) return

    // Mantém apenas a melhor combinação de turmas para cada conjunto de matérias
    assinaturasVistas.add(codsSorted)
    topSolucoes.push({
      scoreFinal,
      scoreBruto,
      escolhidas: [...escolhidas],
      mask,
      horas,
      qtd,
      ergo,
    })
    topSolucoes.sort((a, b) => b.scoreFinal - a.scoreFinal)
    if (topSolucoes.length > MAX_SOLUCOES) {
      const removida = topSolucoes.pop()
      const sigRem = removida.escolhidas
        .flatMap((e) => e.unidade.codigos)
        .sort()
        .join('|')
      assinaturasVistas.delete(sigRem)
    }
  }

  const piorScoreAtual = () =>
    topSolucoes.length < MAX_SOLUCOES ? -Infinity : topSolucoes[topSolucoes.length - 1].scoreFinal

  const dfs = (idx, mask, horas, qtd, scoreBruto, escolhidas) => {
    iteracoes++
    if (iteracoes > MAX_ITERACOES) return

    if (idx === candidatas.length || horas >= metaHoras || qtd >= maxDisciplinas) {
      avaliarESalvar(escolhidas, mask, horas, qtd, scoreBruto)
      return
    }

    // Poda otimista (upper bound)
    if (scoreBruto + sufixoScore[idx] <= piorScoreAtual()) {
      return
    }

    const u = candidatas[idx]
    const cabe = horas + u.cargaHoraria <= metaHoras && qtd + u.qtdDisciplinas <= maxDisciplinas

    if (cabe) {
      // Testa a melhor turma livre de conflito para esta unidade (e até a 2ª para diversificar)
      let testadas = 0
      for (const op of u.opcoesTurmas) {
        if ((mask & op.mask) !== 0n) continue
        escolhidas.push({ unidade: u, opcao: op })
        dfs(
          idx + 1,
          mask | op.mask,
          horas + u.cargaHoraria,
          qtd + u.qtdDisciplinas,
          scoreBruto + u.prioridade,
          escolhidas,
        )
        escolhidas.pop()
        testadas++
        if (testadas >= 2) break
      }
    }

    // Ramo sem incluir a unidade `u`
    dfs(idx + 1, mask, horas, qtd, scoreBruto, escolhidas)
  }

  dfs(0, maskBase, horasBase, qtdBase, scoreBase, [...baseEscolhidas])

  // Se o Branch & Bound gerou menos que 3 opções por poda muito rápida, gera variantes alternando 1 item
  const avisos = []
  if (topSolucoes.length === 0) {
    avisos.push('Nenhuma combinação coube nos limites de horas, turnos ou dias selecionados.')
  }

  const resultados = topSolucoes.map((sol, rankIdx) => {
    const selecionadas = {}
    const materias = []
    let horasObrigatorias = 0
    let horasOptativas = 0
    const emCursoObrig = []

    const ordenadas = [...sol.escolhidas].sort((a, b) => b.unidade.prioridade - a.unidade.prioridade)

    for (const { unidade, opcao } of ordenadas) {
      horasObrigatorias += unidade.chObrig
      horasOptativas += unidade.chOpt
      for (const item of unidade.itens) {
        const turma = opcao.selecao[item.codigo]
        selecionadas[item.codigo] = turma.id
        if (item.natureza === 'obrigatoria') emCursoObrig.push(item.codigo)
        materias.push({
          codigo: item.codigo,
          sigla: item.sigla,
          nome: item.nome,
          natureza: item.natureza,
          categoria: item.categoria,
          periodo: item.periodo,
          carga_horaria: item.carga_horaria || 0,
          turmaLabel: turma.label,
          motivo: unidade.motivoPrincipal,
          motivos: unidade.motivos,
          fixada: unidade.ehFixada,
        })
      }
    }

    const projecao = simularFormatura({
      grafo,
      aprovadasSet,
      emCursoCodigos: emCursoObrig,
      emCursoHorasOptativas: horasOptativas,
      chObrigatoriaFaltante,
      chOptativaFaltante,
      semestreAtual,
      incluirSemestreAtual: true,
      estrategia: {
        id: 'equilibrada',
        nome: 'Equilibrada',
        tetoHoras: Math.max(metaHoras, 330),
        maxDisciplinas: Math.max(maxDisciplinas, 6),
        ofertaParImpar: true,
      },
    })

    return {
      rank: rankIdx + 1,
      selecionadas,
      materias,
      horasTotal: sol.horas,
      horasObrigatorias,
      horasOptativas,
      qtdDisciplinas: sol.qtd,
      janelas: sol.ergo.janelas,
      diasComAula: sol.ergo.diasComAula,
      scoreFinal: sol.scoreFinal,
      previsaoFormatura: projecao.semestreFormatura,
      semestresRestantes: projecao.totalSemestresRestantes,
    }
  })

  return {
    opcoes: resultados,
    avisos,
    iteracoes,
  }
}
