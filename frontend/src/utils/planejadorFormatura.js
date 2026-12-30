export function paridadeSemestre(semestreStr) {
  const m = String(semestreStr || '').match(/\.(\d)$/)
  if (!m) return 'par'
  return m[1] === '1' ? 'impar' : 'par'
}

export function proximoSemestre(semestreStr) {
  const m = String(semestreStr || '').match(/^(\d{4})\.([12])$/)
  if (!m) return '2027.1'
  const ano = parseInt(m[1], 10)
  const met = parseInt(m[2], 10)
  return met === 1 ? `${ano}.2` : `${ano + 1}.1`
}

export function avancarSemestres(semestreStr, n) {
  let atual = semestreStr || '2026.2'
  for (let i = 0; i < n; i++) atual = proximoSemestre(atual)
  return atual
}

export function obterParidadeDisciplina(node) {
  return (node?.periodo || 1) % 2 === 1 ? 'impar' : 'par'
}

function alinharIndiceParidade(idxMinimo, semestreBase, paridadeAlvo, ofertaParImpar) {
  if (!ofertaParImpar) return idxMinimo
  const sem = avancarSemestres(semestreBase, idxMinimo)
  return paridadeSemestre(sem) === paridadeAlvo ? idxMinimo : idxMinimo + 1
}

function ordenarTopologicamente(nodes, dagAdj) {
  const indegree = {}
  for (const n of nodes) indegree[n.codigo] = 0
  for (const n of nodes) {
    for (const v of dagAdj[n.codigo] || []) {
      if (indegree[v] !== undefined) indegree[v]++
    }
  }
  const queue = nodes
    .filter((n) => indegree[n.codigo] === 0)
    .map((n) => n.codigo)
    .sort()
  const ordem = []
  while (queue.length > 0) {
    const u = queue.shift()
    ordem.push(u)
    for (const v of dagAdj[u] || []) {
      indegree[v]--
      if (indegree[v] === 0) queue.push(v)
    }
  }
  return ordem
}

function construirEstruturasGrafo(grafo) {
  const nodes = grafo?.nodes || []
  const nodesByCode = {}
  for (const n of nodes) nodesByCode[n.codigo] = n

  const prePais = {}
  const coUniPais = {}
  const coMutuos = {}
  const dagAdj = {}

  for (const n of nodes) {
    prePais[n.codigo] = []
    coUniPais[n.codigo] = []
    coMutuos[n.codigo] = (n.corequisitos_mutuos || [])
      .map((m) => m.codigo)
      .filter((c) => nodesByCode[c])
    dagAdj[n.codigo] = []
  }

  for (const n of nodes) {
    for (const p of n.pais || []) {
      if (!nodesByCode[p.codigo]) continue
      if (p.tipo === 'corequisito') {
        coUniPais[n.codigo].push(p.codigo)
      } else {
        prePais[n.codigo].push(p.codigo)
      }
      dagAdj[p.codigo].push(n.codigo)
    }
  }

  const ordemTopo = ordenarTopologicamente(nodes, dagAdj)
  return { nodes, nodesByCode, prePais, coUniPais, coMutuos, dagAdj, ordemTopo }
}

/**
 * Calcula o Caminho Crítico restante (maior cadeia de pré-requisitos não aprovada),
 * respeitando a oferta par/ímpar quando ativada, e o `slack` (folga em semestres) de cada disciplina.
 */
export function calcularCaminhoCriticoRestante({
  grafo,
  aprovadasSet = new Set(),
  semestreInicial = '2026.2',
  ofertaParImpar = true,
}) {
  const { nodesByCode, prePais, coUniPais, dagAdj, ordemTopo } = construirEstruturasGrafo(grafo)
  const restantes = ordemTopo.filter((c) => !aprovadasSet.has(c))

  if (restantes.length === 0) {
    return {
      semestresMinimosPeloGrafo: 0,
      cadeiaCritica: [],
      slackPorCodigo: {},
    }
  }

  const tMin = {}
  const chainLen = {}
  const predCrit = {}

  for (const u of restantes) {
    const node = nodesByCode[u]
    let earliest = 0
    let melhorPai = null
    let melhorLen = 0

    for (const p of prePais[u]) {
      if (aprovadasSet.has(p) || tMin[p] === undefined) continue
      const cand = tMin[p] + 1
      const lenP = chainLen[p] || 1
      if (
        cand > earliest ||
        (cand === earliest && (melhorPai === null || lenP > melhorLen))
      ) {
        earliest = cand
        melhorPai = p
        melhorLen = lenP
      }
    }
    for (const p of coUniPais[u]) {
      if (aprovadasSet.has(p) || tMin[p] === undefined) continue
      const cand = tMin[p]
      const lenP = chainLen[p] || 1
      if (
        cand > earliest ||
        (cand === earliest && melhorPai !== null && lenP > melhorLen)
      ) {
        earliest = cand
        melhorPai = p
        melhorLen = lenP
      }
    }

    const alinhado = alinharIndiceParidade(
      earliest,
      semestreInicial,
      obterParidadeDisciplina(node),
      ofertaParImpar,
    )
    tMin[u] = alinhado
    chainLen[u] = melhorPai ? melhorLen + 1 : 1
    predCrit[u] = melhorPai
  }

  let maxIdx = 0
  let fimCritico = restantes[0]
  for (const u of restantes) {
    const lenU = chainLen[u] || 1
    const lenFim = chainLen[fimCritico] || 1
    if (
      tMin[u] > maxIdx ||
      (tMin[u] === maxIdx &&
        (lenU > lenFim ||
          (lenU === lenFim && (nodesByCode[u].periodo || 0) > (nodesByCode[fimCritico].periodo || 0))))
    ) {
      maxIdx = tMin[u]
      fimCritico = u
    }
  }

  // Backward pass para calcular tMax e slack de cada nó restante
  const tMax = {}
  for (const u of [...restantes].reverse()) {
    const node = nodesByCode[u]
    let latest = maxIdx
    for (const v of dagAdj[u]) {
      if (aprovadasSet.has(v) || tMax[v] === undefined) continue
      const isCo = coUniPais[v].includes(u)
      const limite = isCo ? tMax[v] : tMax[v] - 1
      if (limite < latest) latest = limite
    }
    // Alinha para baixo à paridade permitida quando ofertaParImpar está ativo
    if (ofertaParImpar && latest > 0) {
      const sem = avancarSemestres(semestreInicial, latest)
      if (paridadeSemestre(sem) !== obterParidadeDisciplina(node)) {
        latest = Math.max(tMin[u], latest - 1)
      }
    }
    tMax[u] = Math.max(tMin[u], latest)
  }

  const slackPorCodigo = {}
  for (const u of restantes) {
    slackPorCodigo[u] = Math.max(0, tMax[u] - tMin[u])
  }

  // Reconstrói a cadeia crítica do início ao fim
  const cadeiaCodigos = []
  let curr = fimCritico
  const vistos = new Set()
  while (curr && !vistos.has(curr)) {
    vistos.add(curr)
    cadeiaCodigos.push(curr)
    curr = predCrit[curr]
  }
  cadeiaCodigos.reverse()

  const cadeiaCritica = cadeiaCodigos.map((c) => {
    const n = nodesByCode[c]
    return {
      codigo: c,
      nome: n.nome,
      periodo: n.periodo,
      carga_horaria: n.carga_horaria || 0,
      indiceSemestre: tMin[c],
      semestreEstimado: avancarSemestres(semestreInicial, tMin[c]),
      slack: slackPorCodigo[c],
    }
  })

  return {
    semestresMinimosPeloGrafo: maxIdx + 1,
    cadeiaCritica,
    slackPorCodigo,
  }
}

/**
 * Agrupa obrigatórias elegíveis que possuem co-requisitos mútuos pendentes em unidades indivisíveis.
 */
function agruparUnidadesObrigatorias(codigosElegiveis, nodesByCode, coMutuos, feitas) {
  const elegSet = new Set(codigosElegiveis)
  const usados = new Set()
  const unidades = []

  for (const c of codigosElegiveis) {
    if (usados.has(c)) continue
    const grupo = []
    const fila = [c]
    usados.add(c)
    let valido = true

    while (fila.length > 0) {
      const atual = fila.shift()
      grupo.push(atual)
      for (const par of coMutuos[atual] || []) {
        if (feitas.has(par)) continue
        if (!elegSet.has(par)) {
          valido = false
        } else if (!usados.has(par)) {
          usados.add(par)
          fila.push(par)
        }
      }
    }

    if (!valido) continue
    grupo.sort((a, b) => (nodesByCode[a].periodo || 0) - (nodesByCode[b].periodo || 0) || a.localeCompare(b))
    const cargaHoraria = grupo.reduce((acc, cod) => acc + (nodesByCode[cod].carga_horaria || 0), 0)
    const minPeriodo = Math.min(...grupo.map((cod) => nodesByCode[cod].periodo || 99))
    const maxBlocking = Math.max(...grupo.map((cod) => nodesByCode[cod].metricas?.blocking_factor || 0))
    const maxScore = Math.max(...grupo.map((cod) => nodesByCode[cod].metricas?.score_criticidade || 0))

    unidades.push({
      codigos: grupo,
      cargaHoraria,
      minPeriodo,
      maxBlocking,
      maxScore,
    })
  }

  return unidades
}

/**
 * Simula semestre a semestre até a integralização de obrigatórias e optativas.
 */
export function simularFormatura({
  grafo,
  aprovadasSet = new Set(),
  optativasConcluidasSet = new Set(),
  emCursoCodigos = [],
  emCursoHorasOptativas = 0,
  chObrigatoriaFaltante = null,
  chOptativaFaltante = 0,
  semestreAtual = '2026.2',
  incluirSemestreAtual = true,
  estrategia = {
    id: 'equilibrada',
    nome: 'Equilibrada',
    tetoHoras: 330,
    maxDisciplinas: 6,
    ofertaParImpar: true,
    priorizarOptativasAntes: false,
  },
}) {
  const { nodes, nodesByCode, prePais, coUniPais, coMutuos } = construirEstruturasGrafo(grafo)
  const ofertaParImpar = estrategia?.ofertaParImpar ?? true
  const tetoHoras = Math.max(60, Number(estrategia?.tetoHoras) || 330)
  const maxDisciplinas = Math.max(1, Number(estrategia?.maxDisciplinas) || 6)

  const feitas = new Set(aprovadasSet)
  const optUsadas = new Set(optativasConcluidasSet || [])
  const optCatalogo = (grafo?.optativas || []).filter((o) => o?.codigo && (o.carga_horaria || 0) > 0)

  const sugerirOptativas = (horasAlvo) => {
    if (horasAlvo <= 0 || optCatalogo.length === 0) {
      return { sugeridas: [], totalElegiveis: 0 }
    }
    const elegiveis = optCatalogo
      .filter((o) => !optUsadas.has(o.codigo))
      .filter((o) => {
        const pre = (o.prerequisitos || []).filter((r) => !r.externa && nodesByCode[r.codigo])
        const co = (o.corequisitos || []).filter((r) => !r.externa && nodesByCode[r.codigo])
        return pre.every((r) => feitas.has(r.codigo)) && co.every((r) => feitas.has(r.codigo))
      })
      .sort((a, b) => {
        // Prioriza optativas mais avançadas já destravadas (ou com menor folga) e de 60h
        const a60 = (a.carga_horaria || 0) === 60 ? 0 : 1
        const b60 = (b.carga_horaria || 0) === 60 ? 0 : 1
        const pDiff = (a.periodo_minimo_recomendado || 1) - (b.periodo_minimo_recomendado || 1)
        if (pDiff !== 0) return pDiff
        if (a60 !== b60) return a60 - b60
        return a.nome.localeCompare(b.nome, 'pt-BR')
      })

    const sugeridas = []
    let soma = 0
    for (const o of elegiveis) {
      if (soma >= horasAlvo || sugeridas.length >= 3) break
      const ch = o.carga_horaria || 60
      if (soma + ch <= horasAlvo + 30 || sugeridas.length === 0) {
        sugeridas.push({
          codigo: o.codigo,
          nome: o.nome,
          carga_horaria: ch,
          periodo_minimo_recomendado: o.periodo_minimo_recomendado || 1,
        })
        optUsadas.add(o.codigo)
        soma += ch
      }
    }
    return { sugeridas, totalElegiveis: elegiveis.length }
  }
  let optRestantes = Math.max(0, Number(chOptativaFaltante) || 0)
  const avisos = []
  const planoSemestral = []

  // Respeita meta editável de obrigatórias: se o aluno já zerou a meta editada (ex.: dispensas), não projeta mais obrigatórias
  const obrigMatrizRestanteInicial = nodes
    .filter((n) => !feitas.has(n.codigo))
    .reduce((acc, n) => acc + (n.carga_horaria || 0), 0)
  const metaObrigEditada =
    chObrigatoriaFaltante !== null && chObrigatoriaFaltante !== undefined
      ? Math.max(0, Number(chObrigatoriaFaltante))
      : obrigMatrizRestanteInicial
  let obrigRestantesMeta = metaObrigEditada
  const zerarObrigPorMeta = metaObrigEditada === 0

  let proxSemestre = semestreAtual
  const emCursoValidos = incluirSemestreAtual
    ? emCursoCodigos.filter((c) => nodesByCode[c] && !feitas.has(c))
    : []
  const emCursoOpt = incluirSemestreAtual ? Math.max(0, Number(emCursoHorasOptativas) || 0) : 0

  const ccInicial = calcularCaminhoCriticoRestante({
    grafo,
    aprovadasSet: feitas,
    semestreInicial: semestreAtual,
    ofertaParImpar,
  })

  if (emCursoValidos.length > 0 || emCursoOpt > 0) {
    const chObrAtual = emCursoValidos.reduce((acc, c) => acc + (nodesByCode[c].carga_horaria || 0), 0)
    for (const c of emCursoValidos) feitas.add(c)
    obrigRestantesMeta = Math.max(0, obrigRestantesMeta - chObrAtual)
    optRestantes = Math.max(0, optRestantes - emCursoOpt)

    planoSemestral.push({
      semestre: semestreAtual,
      paridade: paridadeSemestre(semestreAtual),
      ehSemestreAtual: true,
      obrigatorias: emCursoValidos.map((c) => ({
        codigo: c,
        nome: nodesByCode[c].nome,
        periodo: nodesByCode[c].periodo,
        carga_horaria: nodesByCode[c].carga_horaria || 0,
        critica: (ccInicial.slackPorCodigo[c] ?? 99) === 0,
        coreqPar: (coMutuos[c] || []).length > 0,
      })),
      horasOptativas: emCursoOpt,
      horasObrigatorias: chObrAtual,
      horasTotal: chObrAtual + emCursoOpt,
      qtdDisciplinas: emCursoValidos.length + (emCursoOpt > 0 ? Math.ceil(emCursoOpt / 60) : 0),
    })

    proxSemestre = proximoSemestre(semestreAtual)
  }

  const MAX_SEMESTRES = 24
  let iter = 0
  let pulouPorParidadeSeguidos = 0

  while (iter < MAX_SEMESTRES) {
    const pendentesObrig = zerarObrigPorMeta
      ? []
      : nodes.filter((n) => !feitas.has(n.codigo)).map((n) => n.codigo)

    if (pendentesObrig.length === 0 && optRestantes <= 0) {
      break
    }

    const parSem = paridadeSemestre(proxSemestre)

    // Calcula caminho crítico dinâmico a partir do estado atual para priorizar corretamente
    const ccAtual = calcularCaminhoCriticoRestante({
      grafo,
      aprovadasSet: feitas,
      semestreInicial: proxSemestre,
      ofertaParImpar,
    })

    // 1. Filtra obrigatórias elegíveis (pré-requisitos satisfeitos + paridade)
    const preSatisfied = (cod) => prePais[cod].every((p) => feitas.has(p))
    const paridadeOk = (cod) => !ofertaParImpar || obterParidadeDisciplina(nodesByCode[cod]) === parSem

    let elegSemCo = pendentesObrig.filter((c) => preSatisfied(c) && paridadeOk(c))

    // Ponto fixo de co-requisitos unidirecionais
    const elegSet = new Set(elegSemCo)
    let mudou = true
    while (mudou) {
      mudou = false
      for (const c of [...elegSet]) {
        const coOk = coUniPais[c].every((p) => feitas.has(p) || elegSet.has(p))
        if (!coOk) {
          elegSet.delete(c)
          mudou = true
        }
      }
    }
    elegSemCo = [...elegSet]

    // Atividades finais (ex.: TCC I/II, Estágio) tentam ficar para quando quase tudo está concluído,
    // mas não podem travar o fim se forem as únicas pendentes
    const naoAtividades = elegSemCo.filter((c) => nodesByCode[c].tipo_componente !== 'ATIVIDADE')
    const maxPeriodoPendente = pendentesObrig.length
      ? Math.max(...pendentesObrig.map((c) => nodesByCode[c].periodo || 1))
      : 1
    const faltamPoucas = naoAtividades.length <= 4 || obrigRestantesMeta <= 480

    const elegFiltradas = elegSemCo.filter((c) => {
      const n = nodesByCode[c]
      if (n.tipo_componente !== 'ATIVIDADE') return true
      if (faltamPoucas || pendentesObrig.length <= 5) return true
      return (n.periodo || 99) <= maxPeriodoPendente - 1 && naoAtividades.length === 0
    })

    let unidades = agruparUnidadesObrigatorias(
      elegFiltradas.length > 0 ? elegFiltradas : elegSemCo,
      nodesByCode,
      coMutuos,
      feitas,
    )

    // Ordenação por prioridade: menor slack (caminho crítico), maior blocking_factor, menor período, maior score
    unidades.sort((a, b) => {
      const slackA = Math.min(...a.codigos.map((c) => ccAtual.slackPorCodigo[c] ?? 99))
      const slackB = Math.min(...b.codigos.map((c) => ccAtual.slackPorCodigo[c] ?? 99))
      if (slackA !== slackB) return slackA - slackB
      if (b.maxBlocking !== a.maxBlocking) return b.maxBlocking - a.maxBlocking
      if (a.minPeriodo !== b.minPeriodo) return a.minPeriodo - b.minPeriodo
      return b.maxScore - a.maxScore
    })

    const escolhidasCodigos = []
    let horasObr = 0
    let qtdObr = 0
    let horasOpt = 0

    // Opção de reservar espaço para optativas antes das não-críticas se estratégia pedir
    if (estrategia?.priorizarOptativasAntes && optRestantes > 0) {
      const aloc = Math.min(optRestantes, 60)
      if (aloc <= tetoHoras) {
        horasOpt += aloc
      }
    }

    for (const u of unidades) {
      const cabeHoras = horasObr + horasOpt + u.cargaHoraria <= tetoHoras
      const cabeQtd = qtdObr + Math.ceil(horasOpt / 60) + u.codigos.length <= maxDisciplinas
      if (cabeHoras && cabeQtd) {
        for (const cod of u.codigos) escolhidasCodigos.push(cod)
        horasObr += u.cargaHoraria
        qtdObr += u.codigos.length
      } else if (escolhidasCodigos.length === 0 && horasOpt === 0 && unidades.length > 0) {
        // Salvaguarda: evita loop infinito caso uma única atividade (ex.: Estágio 300h) exceda o teto da estratégia leve
        for (const cod of u.codigos) escolhidasCodigos.push(cod)
        horasObr += u.cargaHoraria
        qtdObr += u.codigos.length
        if (u.cargaHoraria > tetoHoras) {
          avisos.push(
            `No semestre ${proxSemestre}, a carga atingiu ${u.cargaHoraria}h devido a disciplina/atividade indivisível (ex.: Estágio).`,
          )
        }
      }
    }

    // Completa espaço restante com blocos de optativas (60h ou restante)
    while (optRestantes - horasOpt > 0) {
      const bloco = Math.min(60, optRestantes - horasOpt)
      const cabeHoras = horasObr + horasOpt + bloco <= tetoHoras
      const cabeQtd = qtdObr + Math.ceil((horasOpt + bloco) / 60) <= maxDisciplinas
      if (cabeHoras && cabeQtd) {
        horasOpt += bloco
      } else if (escolhidasCodigos.length === 0 && horasOpt === 0) {
        horasOpt += bloco
      } else {
        break
      }
    }

    if (escolhidasCodigos.length === 0 && horasOpt === 0) {
      pulouPorParidadeSeguidos++
      if (pulouPorParidadeSeguidos >= 2) {
        avisos.push('Não foi possível avançar algumas disciplinas por restrição de pré-requisito ou paridade.')
        break
      }
      proxSemestre = proximoSemestre(proxSemestre)
      iter++
      continue
    }

    pulouPorParidadeSeguidos = 0
    for (const c of escolhidasCodigos) feitas.add(c)
    obrigRestantesMeta = Math.max(0, obrigRestantesMeta - horasObr)
    optRestantes = Math.max(0, optRestantes - horasOpt)

    const { sugeridas: optativasSugeridas, totalElegiveis: totalOptativasElegiveisNoSemestre } =
      sugerirOptativas(horasOpt)

    planoSemestral.push({
      semestre: proxSemestre,
      paridade: parSem,
      ehSemestreAtual: false,
      obrigatorias: escolhidasCodigos.map((c) => ({
        codigo: c,
        nome: nodesByCode[c].nome,
        periodo: nodesByCode[c].periodo,
        carga_horaria: nodesByCode[c].carga_horaria || 0,
        critica: (ccAtual.slackPorCodigo[c] ?? 99) === 0,
        coreqPar: (coMutuos[c] || []).length > 0,
      })),
      horasOptativas: horasOpt,
      optativasSugeridas,
      totalOptativasElegiveisNoSemestre,
      horasObrigatorias: horasObr,
      horasTotal: horasObr + horasOpt,
      qtdDisciplinas: qtdObr + (horasOpt > 0 ? Math.ceil(horasOpt / 60) : 0),
    })

    proxSemestre = proximoSemestre(proxSemestre)
    iter++
  }

  // Se o aluno aumentou manualmente a meta obrigatória além da soma da matriz
  if (obrigRestantesMeta > 0 && !zerarObrigPorMeta) {
    avisos.push(
      `Restam ${obrigRestantesMeta}h obrigatórias extras além das disciplinas cadastradas na matriz (ajuste de meta manual).`,
    )
  }

  const totalSemestresRestantes = planoSemestral.length
  const semestreFormatura =
    totalSemestresRestantes > 0 ? planoSemestral[planoSemestral.length - 1].semestre : semestreAtual
  const somaHoras = planoSemestral.reduce((acc, s) => acc + s.horasTotal, 0)
  const mediaHorasSemestre = totalSemestresRestantes > 0 ? Math.round(somaHoras / totalSemestresRestantes) : 0
  const picoHorasSemestre = planoSemestral.reduce((acc, s) => Math.max(acc, s.horasTotal), 0)

  return {
    estrategia,
    semestreFormatura,
    totalSemestresRestantes,
    totalAnos: Number((totalSemestresRestantes / 2).toFixed(1)),
    planoSemestral,
    mediaHorasSemestre,
    picoHorasSemestre,
    caminhoCritico: ccInicial.cadeiaCritica,
    slackPorCodigo: ccInicial.slackPorCodigo,
    semestresMinimosPeloGrafo: ccInicial.semestresMinimosPeloGrafo,
    avisos: [...new Set(avisos)],
  }
}

export function gerarComparativoEstrategias({
  grafo,
  aprovadasSet,
  optativasConcluidasSet = new Set(),
  emCursoCodigos = [],
  emCursoHorasOptativas = 0,
  chObrigatoriaFaltante = null,
  chOptativaFaltante = 0,
  semestreAtual = '2026.2',
  incluirSemestreAtual = true,
  ofertaParImpar = true,
  personalizada = { tetoHoras: 360, maxDisciplinas: 7 },
}) {
  const presets = [
    {
      id: 'acelerada',
      nome: 'Acelerada',
      subtitulo: 'Menor tempo possível',
      tetoHoras: 420,
      maxDisciplinas: 8,
      ofertaParImpar,
    },
    {
      id: 'equilibrada',
      nome: 'Equilibrada',
      subtitulo: 'Recomendada · carga sustentável',
      tetoHoras: 330,
      maxDisciplinas: 6,
      ofertaParImpar,
    },
    {
      id: 'leve',
      nome: 'Ritmo leve',
      subtitulo: 'Ideal com estágio ou trabalho',
      tetoHoras: 210,
      maxDisciplinas: 4,
      ofertaParImpar,
    },
    {
      id: 'personalizada',
      nome: 'Personalizada',
      subtitulo: 'Usando seus limites abaixo',
      tetoHoras: personalizada.tetoHoras,
      maxDisciplinas: personalizada.maxDisciplinas,
      ofertaParImpar,
    },
  ]

  const base = {
    grafo,
    aprovadasSet,
    optativasConcluidasSet,
    emCursoCodigos,
    emCursoHorasOptativas,
    chObrigatoriaFaltante,
    chOptativaFaltante,
    semestreAtual,
    incluirSemestreAtual,
  }

  return Object.fromEntries(
    presets.map((estrategia) => [
      estrategia.id,
      simularFormatura({ ...base, estrategia }),
    ]),
  )
}

/**
 * Testa o impacto na previsão de formatura caso o aluno não curse/reprove em cada disciplina atual.
 */
export function analisarRiscoSemestreAtual({
  grafo,
  aprovadasSet,
  emCursoCodigos = [],
  emCursoHorasOptativas = 0,
  chObrigatoriaFaltante = null,
  chOptativaFaltante = 0,
  semestreAtual = '2026.2',
  estrategia,
}) {
  const { nodesByCode } = construirEstruturasGrafo(grafo)
  const validas = emCursoCodigos.filter((c) => nodesByCode[c] && !aprovadasSet.has(c))
  if (validas.length === 0) return []

  const baseline = simularFormatura({
    grafo,
    aprovadasSet,
    emCursoCodigos: validas,
    emCursoHorasOptativas,
    chObrigatoriaFaltante,
    chOptativaFaltante,
    semestreAtual,
    incluirSemestreAtual: true,
    estrategia,
  })

  return validas
    .map((codigo) => {
      const semEsta = simularFormatura({
        grafo,
        aprovadasSet,
        emCursoCodigos: validas.filter((c) => c !== codigo),
        emCursoHorasOptativas,
        chObrigatoriaFaltante,
        chOptativaFaltante,
        semestreAtual,
        incluirSemestreAtual: true,
        estrategia,
      })
      const atrasoSemestres = Math.max(
        0,
        semEsta.totalSemestresRestantes - baseline.totalSemestresRestantes,
      )
      return {
        codigo,
        nome: nodesByCode[codigo].nome,
        periodo: nodesByCode[codigo].periodo,
        carga_horaria: nodesByCode[codigo].carga_horaria || 0,
        atrasoSemestres,
        critica: atrasoSemestres > 0,
      }
    })
    .sort((a, b) => b.atrasoSemestres - a.atrasoSemestres || a.periodo - b.periodo)
}
