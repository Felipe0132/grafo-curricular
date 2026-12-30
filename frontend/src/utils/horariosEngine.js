export const DIAS_SEMANA = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta']
export const DIAS_COM_SABADO = [...DIAS_SEMANA, 'Sábado']
export const DIAS = DIAS_SEMANA

export const TIME_SLOTS = [
  { id: '1M', inicio: '07:00', fim: '07:50', turno: 'M' },
  { id: '2M', inicio: '07:50', fim: '08:40', turno: 'M', breakAfter: '15m' },
  { id: '3M', inicio: '08:55', fim: '09:45', turno: 'M' },
  { id: '4M', inicio: '09:45', fim: '10:35', turno: 'M', breakAfter: '15m' },
  { id: '5M', inicio: '10:50', fim: '11:40', turno: 'M' },
  { id: '6M', inicio: '11:40', fim: '12:30', turno: 'M', breakAfter: 'almoco' },
  { id: '1T', inicio: '13:50', fim: '14:40', turno: 'T' },
  { id: '2T', inicio: '14:40', fim: '15:30', turno: 'T', breakAfter: '20m' },
  { id: '3T', inicio: '15:50', fim: '16:40', turno: 'T' },
  { id: '4T', inicio: '16:40', fim: '17:30', turno: 'T' },
  { id: '5T', inicio: '17:30', fim: '18:20', turno: 'T', breakAfter: '40m' },
  { id: '1N', inicio: '19:00', fim: '19:50', turno: 'N' },
  { id: '2N', inicio: '19:50', fim: '20:40', turno: 'N', breakAfter: '15m' },
  { id: '3N', inicio: '20:55', fim: '21:45', turno: 'N' },
  { id: '4N', inicio: '21:45', fim: '22:35', turno: 'N' },
]

export const SLOT_INDEX = Object.fromEntries(TIME_SLOTS.map((s, i) => [s.id, i]))

export function buildGrafoMaps(grafo) {
  const nodesByCode = {}
  const optativasByCode = {}
  for (const n of grafo.nodes || []) nodesByCode[n.codigo] = n
  for (const o of grafo.optativas || []) optativasByCode[o.codigo] = o
  return { nodesByCode, optativasByCode }
}

export function getOfertasByCodigo(ofertas) {
  const map = {}
  for (const o of ofertas || []) map[o.codigo] = o
  return map
}

export function getTurma(oferta, turmaId) {
  if (!oferta || !oferta.turmas?.length) return null
  if (turmaId) {
    const found = oferta.turmas.find((t) => t.id === turmaId)
    if (found) return found
  }
  return oferta.turmas[0]
}

export function getTurmasPrincipais(oferta) {
  if (!oferta || !oferta.turmas?.length) return []
  const principais = oferta.turmas.filter((t) => !t.isFlex)
  return principais.length > 0 ? principais : oferta.turmas
}

export function prepararSelecaoInicial(elegiveisDoPeriodo) {
  const selecionadas = {}
  const gruposPendentes = []

  for (const oferta of elegiveisDoPeriodo || []) {
    const principais = getTurmasPrincipais(oferta)
    if (principais.length === 0) continue
    if (principais.length === 1) {
      selecionadas[oferta.codigo] = principais[0].id
    } else {
      gruposPendentes.push(oferta.codigo)
    }
  }

  return { selecionadas, gruposPendentes }
}

/**
 * Avalia expressões booleanas do SIGAA (ex.: "( ( G05DEFM0.01 OU G05MIND1.02 ) )")
 * usando apenas parser recursivo seguro (sem eval). Retorna `null` se a expressão
 * não tiver códigos válidos conhecidos na matriz.
 */
export function avaliarExpressaoPrereq(expressao, aprovadasSet, validCodesSet = null) {
  if (!expressao || typeof expressao !== 'string') return null
  const upper = expressao.toUpperCase()
  const rawTokens = upper.match(/\(|\)|\bOU\b|\bE\b|[A-Z][A-Z0-9]{2,}(?:\.[A-Z0-9]+)?/g) || []
  if (rawTokens.length === 0) return null

  const tokens = rawTokens.map((tok) => {
    if (tok === '(' || tok === ')' || tok === 'OU' || tok === 'E') return tok
    if (validCodesSet && !validCodesSet.has(tok)) return 'FALSE'
    return aprovadasSet.has(tok) ? 'TRUE' : 'FALSE'
  })

  let pos = 0
  const parseOr = () => {
    let val = parseAnd()
    while (tokens[pos] === 'OU') {
      pos++
      const rhs = parseAnd()
      val = val || rhs
    }
    return val
  }
  const parseAnd = () => {
    let val = parsePrimary()
    while (tokens[pos] === 'E') {
      pos++
      const rhs = parsePrimary()
      val = val && rhs
    }
    return val
  }
  const parsePrimary = () => {
    const tok = tokens[pos]
    if (tok === '(') {
      pos++
      const val = parseOr()
      if (tokens[pos] === ')') pos++
      return val
    }
    if (tok === 'TRUE') {
      pos++
      return true
    }
    if (tok === 'FALSE') {
      pos++
      return false
    }
    return false
  }

  try {
    return parseOr()
  } catch {
    return null
  }
}

export function calcularElegibilidade({
  grafo,
  ofertas,
  periodoAtual,
  regular = true,
  pendentesAnteriores = [],
  aprovadasCustomSet = null,
  optConcluidasSet = null,
}) {
  const { nodesByCode, optativasByCode } = buildGrafoMaps(grafo)
  const pendentesSet = new Set(regular ? [] : pendentesAnteriores)

  // Matérias obrigatórias consideradas já cursadas/aprovadas
  const aprovadasSet = new Set()
  if (aprovadasCustomSet) {
    for (const c of aprovadasCustomSet) aprovadasSet.add(c)
  } else {
    for (const n of grafo.nodes || []) {
      if (n.periodo < periodoAtual && !pendentesSet.has(n.codigo)) {
        aprovadasSet.add(n.codigo)
      }
    }
  }

  const ofertasByCodigo = getOfertasByCodigo(ofertas)

  const preRequisitosDe = (oferta) => {
    const node = nodesByCode[oferta.codigo]
    if (node) {
      return (node.pais || [])
        .filter((p) => p.tipo === 'prerequisito')
        .map((p) => ({
          codigo: p.codigo,
          nome: nodesByCode[p.codigo]?.nome || p.nome || p.codigo,
          tipo: 'prerequisito',
        }))
    }
    const opt = optativasByCode[oferta.codigo]
    if (opt) {
      return (opt.prerequisitos || []).map((p) => ({
        codigo: p.codigo,
        nome: p.nome || nodesByCode[p.codigo]?.nome || p.codigo,
        tipo: 'prerequisito',
      }))
    }
    return []
  }

  const coRequisitosDe = (oferta) => {
    const node = nodesByCode[oferta.codigo]
    if (node) {
      const lista = []
      const vistos = new Set()
      for (const p of node.pais || []) {
        if (p.tipo === 'corequisito' && !vistos.has(p.codigo)) {
          vistos.add(p.codigo)
          lista.push({
            codigo: p.codigo,
            nome: nodesByCode[p.codigo]?.nome || p.nome || p.codigo,
            mutuo: false,
          })
        }
      }
      for (const m of node.corequisitos_mutuos || []) {
        if (!vistos.has(m.codigo)) {
          vistos.add(m.codigo)
          lista.push({
            codigo: m.codigo,
            nome: nodesByCode[m.codigo]?.nome || m.nome || m.codigo,
            mutuo: true,
          })
        }
      }
      return lista
    }
    const opt = optativasByCode[oferta.codigo]
    if (opt) {
      return (opt.corequisitos || []).map((c) => ({
        codigo: c.codigo,
        nome: c.nome || nodesByCode[c.codigo]?.nome || c.codigo,
        mutuo: false,
      }))
    }
    return []
  }

  const elegiveisPeriodoAtual = []
  const elegiveisDependencia = []
  const elegiveisOptativas = []
  const elegiveisAdiantamento = []
  const bloqueadas = []
  const jaAprovadas = []

  // Primeiro passo: checar pré-requisitos estritos (incluindo expressões OU) e atividades finais de curso
  const preOkMap = new Map()
  const elegiveisSet = new Set()
  const motivosBaseMap = new Map()
  const motivosCoreqMap = new Map()
  const allValidCodesSet = new Set([
    ...Object.keys(nodesByCode),
    ...Object.keys(optativasByCode),
  ])

  for (const oferta of ofertas) {
    if (
      (oferta.natureza === 'obrigatoria' && aprovadasSet.has(oferta.codigo)) ||
      (oferta.natureza === 'optativa' && optConcluidasSet?.has(oferta.codigo))
    ) {
      jaAprovadas.push({ ...oferta, categoria: 'aprovada', motivosBloqueio: [], corequisitos: [] })
      continue
    }

    const prereqs = preRequisitosDe(oferta)
    const coreqs = coRequisitosDe(oferta)
    const node = nodesByCode[oferta.codigo]
    const opt = optativasByCode[oferta.codigo]
    const exprPre = node?.expressao_prerequisitos || opt?.expressao_prerequisitos || null
    const temOU = typeof exprPre === 'string' && /\bOU\b/i.test(exprPre)
    const exprSatisfeita = temOU
      ? avaliarExpressaoPrereq(exprPre, aprovadasSet, allValidCodesSet)
      : null

    const faltamPre = exprSatisfeita === true
      ? []
      : prereqs
          .filter((r) => !aprovadasSet.has(r.codigo))
          .map((r) => ({
            ...r,
            periodo: nodesByCode[r.codigo]?.periodo ?? null,
            sigla: ofertasByCodigo[r.codigo]?.sigla || null,
          }))
    const motivosBase = [...faltamPre]

    if (node && node.tipo_componente === 'ATIVIDADE' && periodoAtual < node.periodo) {
      motivosBase.push({
        codigo: node.codigo,
        nome: 'Integralização / etapa final do curso',
        tipo: 'atividade',
      })
    }

    preOkMap.set(oferta.codigo, { prereqs, coreqs })
    motivosBaseMap.set(oferta.codigo, motivosBase)

    if (motivosBase.length === 0) {
      elegiveisSet.add(oferta.codigo)
    }
  }

  // Segundo passo: ponto fixo para TODOS os co-requisitos (mútuos, direcionados e transitivos)
  let changed = true
  while (changed) {
    changed = false
    for (const codigo of [...elegiveisSet]) {
      const info = preOkMap.get(codigo)
      if (!info) continue
      const faltamCo = []
      for (const cr of info.coreqs) {
        if (aprovadasSet.has(cr.codigo) || elegiveisSet.has(cr.codigo)) continue
        faltamCo.push({
          codigo: cr.codigo,
          nome: cr.nome,
          tipo: 'corequisito',
          periodo: nodesByCode[cr.codigo]?.periodo ?? null,
          sigla: ofertasByCodigo[cr.codigo]?.sigla || null,
          mutuo: cr.mutuo,
          detalhe: ofertasByCodigo[cr.codigo] ? 'bloqueado' : 'não ofertado',
        })
      }
      if (faltamCo.length > 0) {
        elegiveisSet.delete(codigo)
        motivosCoreqMap.set(codigo, faltamCo)
        changed = true
      }
    }
  }

  // Terceiro passo: classificar elegíveis e bloqueadas
  const itemsPorCodigo = {}

  for (const oferta of ofertas) {
    if (
      (oferta.natureza === 'obrigatoria' && aprovadasSet.has(oferta.codigo)) ||
      (oferta.natureza === 'optativa' && optConcluidasSet?.has(oferta.codigo))
    ) continue
    const info = preOkMap.get(oferta.codigo)
    const corequisitosSimultaneos = info.coreqs.filter((cr) => !aprovadasSet.has(cr.codigo))

    if (!elegiveisSet.has(oferta.codigo)) {
      const motivosBase = motivosBaseMap.get(oferta.codigo) || []
      const motivosCo = [...(motivosCoreqMap.get(oferta.codigo) || [])]
      if (motivosBase.length > 0 && motivosCo.length === 0) {
        for (const cr of info.coreqs) {
          if (cr.mutuo) continue
          if (aprovadasSet.has(cr.codigo) || elegiveisSet.has(cr.codigo)) continue
          motivosCo.push({
            codigo: cr.codigo,
            nome: cr.nome,
            tipo: 'corequisito',
            periodo: nodesByCode[cr.codigo]?.periodo ?? null,
            sigla: ofertasByCodigo[cr.codigo]?.sigla || null,
            mutuo: false,
            detalhe: ofertasByCodigo[cr.codigo] ? 'bloqueado' : 'não ofertado',
          })
        }
      }
      const motivosBloqueio = [...motivosBase, ...motivosCo]
      const item = {
        ...oferta,
        categoria: 'bloqueada',
        elegivel: false,
        prereqs: info.prereqs,
        corequisitos: corequisitosSimultaneos,
        motivosBloqueio,
        travadaPorPre: motivosBloqueio.some((m) => m.tipo === 'prerequisito'),
        travadaPorCo: motivosBloqueio.some((m) => m.tipo === 'corequisito'),
        travadaPorAtividade: motivosBloqueio.some((m) => m.tipo === 'atividade'),
      }
      bloqueadas.push(item)
      itemsPorCodigo[oferta.codigo] = item
      continue
    }

    let categoria = 'optativa'
    if (oferta.natureza === 'optativa') {
      categoria = 'optativa'
    } else if (oferta.periodo === periodoAtual) {
      categoria = 'periodo_atual'
    } else if (oferta.periodo !== null && oferta.periodo < periodoAtual) {
      categoria = 'dependencia'
    } else {
      categoria = 'adiantamento'
    }

    const optMeta = optativasByCode[oferta.codigo]
    const item = {
      ...oferta,
      categoria,
      elegivel: true,
      periodoMinimoOpt: optMeta?.periodo_minimo_recomendado ?? null,
      prereqs: info.prereqs,
      corequisitos: corequisitosSimultaneos,
      motivosBloqueio: [],
    }

    itemsPorCodigo[oferta.codigo] = item
    if (categoria === 'periodo_atual') elegiveisPeriodoAtual.push(item)
    else if (categoria === 'dependencia') elegiveisDependencia.push(item)
    else if (categoria === 'optativa') elegiveisOptativas.push(item)
    else elegiveisAdiantamento.push(item)
  }

  bloqueadas.sort((a, b) => {
    const aOpt = a.natureza === 'optativa' ? 1 : 0
    const bOpt = b.natureza === 'optativa' ? 1 : 0
    if (aOpt !== bOpt) return aOpt - bOpt
    if (aOpt === 0) {
      const pa = a.periodo ?? 99
      const pb = b.periodo ?? 99
      if (pa !== pb) return pa - pb
    }
    return a.nome.localeCompare(b.nome, 'pt-BR')
  })

  return {
    aprovadasSet,
    pendentesSet,
    elegiveisPeriodoAtual,
    elegiveisDependencia,
    elegiveisOptativas,
    elegiveisAdiantamento,
    todasElegiveis: [
      ...elegiveisPeriodoAtual,
      ...elegiveisDependencia,
      ...elegiveisOptativas,
      ...elegiveisAdiantamento,
    ],
    bloqueadas,
    jaAprovadas,
    itemsPorCodigo,
  }
}

export function turmaTemConflito(turma, ocupacaoPorCelula) {
  if (!turma) return []
  const conflitaCom = new Set()
  for (const enc of turma.encontros) {
    for (const slot of enc.slots) {
      const key = `${enc.dia}|${slot}`
      const ocup = ocupacaoPorCelula[key]
      if (ocup && ocup.length > 0) {
        for (const item of ocup) conflitaCom.add(item.codigo)
      }
    }
  }
  return [...conflitaCom]
}

export function escolherSelecaoInicial(elegiveisDoPeriodo) {
  const selecionadas = {}
  const ocupacao = {}

  for (const oferta of elegiveisDoPeriodo || []) {
    if (!oferta.turmas?.length) continue
    // Escolhe a primeira turma que não conflita com as já escolhidas
    let escolhida = oferta.turmas[0]
    for (const t of oferta.turmas) {
      if (turmaTemConflito(t, ocupacao).length === 0) {
        escolhida = t
        break
      }
    }
    selecionadas[oferta.codigo] = escolhida.id
    for (const enc of escolhida.encontros) {
      for (const slot of enc.slots) {
        const key = `${enc.dia}|${slot}`
        if (!ocupacao[key]) ocupacao[key] = []
        ocupacao[key].push({ codigo: oferta.codigo, oferta, turma: escolhida, encontro: enc })
      }
    }
  }

  return selecionadas
}

export function analisarConflitos({ selecionadas, ofertasByCodigo, itemsPorCodigo = {}, aprovadasSet = new Set() }) {
  const ocupacaoPorCelula = {}
  const codigosSelecionados = Object.keys(selecionadas || {}).filter((c) => ofertasByCodigo[c])
  const selectedSet = new Set(codigosSelecionados)

  let totalAulasSemana = 0
  let totalHorasSemestre = 0

  for (const codigo of codigosSelecionados) {
    const oferta = ofertasByCodigo[codigo]
    const turma = getTurma(oferta, selecionadas[codigo])
    if (!turma) continue

    totalHorasSemestre += oferta.carga_horaria || 0
    for (const enc of turma.encontros) {
      for (const slot of enc.slots) {
        totalAulasSemana++
        const key = `${enc.dia}|${slot}`
        if (!ocupacaoPorCelula[key]) ocupacaoPorCelula[key] = []
        ocupacaoPorCelula[key].push({
          codigo,
          sigla: oferta.sigla,
          nome: oferta.nome,
          categoria: itemsPorCodigo[codigo]?.categoria || oferta.natureza,
          turma,
          encontro: enc,
          oferta,
        })
      }
    }
  }

  const conflitos = []
  const codigosEmConflito = new Set()
  const celulasEmConflito = new Set()

  for (const [key, itens] of Object.entries(ocupacaoPorCelula)) {
    const unicos = [...new Set(itens.map((i) => i.codigo))]
    if (unicos.length > 1) {
      const [dia, slot] = key.split('|')
      celulasEmConflito.add(key)
      for (const c of unicos) codigosEmConflito.add(c)
      conflitos.push({
        key,
        dia,
        slot,
        itens: itens.map((i) => ({ codigo: i.codigo, sigla: i.sigla, nome: i.nome, grupo: i.turma.label })),
      })
    }
  }

  // Agrupar conflitos por par de matérias para mensagens mais claras
  const paresMap = new Map()
  for (const conf of conflitos) {
    const cods = [...new Set(conf.itens.map((i) => i.codigo))].sort()
    for (let i = 0; i < cods.length; i++) {
      for (let j = i + 1; j < cods.length; j++) {
        const pairKey = `${cods[i]}|${cods[j]}`
        if (!paresMap.has(pairKey)) {
          paresMap.set(pairKey, {
            a: cods[i],
            b: cods[j],
            aSigla: ofertasByCodigo[cods[i]]?.sigla || cods[i],
            bSigla: ofertasByCodigo[cods[j]]?.sigla || cods[j],
            aNome: ofertasByCodigo[cods[i]]?.nome || cods[i],
            bNome: ofertasByCodigo[cods[j]]?.nome || cods[j],
            ocorrencias: [],
          })
        }
        paresMap.get(pairKey).ocorrencias.push(`${conf.dia.slice(0, 3)} ${conf.slot}`)
      }
    }
  }

  // Verificar co-requisitos não selecionados juntos
  const alertasCorequisito = []
  for (const codigo of codigosSelecionados) {
    const item = itemsPorCodigo[codigo]
    if (!item?.corequisitos?.length) continue
    for (const cr of item.corequisitos) {
      if (!aprovadasSet.has(cr.codigo) && !selectedSet.has(cr.codigo)) {
        alertasCorequisito.push({
          codigo,
          sigla: item.sigla,
          faltaCodigo: cr.codigo,
          faltaSigla: ofertasByCodigo[cr.codigo]?.sigla || cr.codigo,
          faltaNome: cr.nome,
          mutuo: cr.mutuo,
        })
      }
    }
  }

  return {
    ocupacaoPorCelula,
    conflitos,
    paresConflito: [...paresMap.values()],
    codigosEmConflito,
    celulasEmConflito,
    alertasCorequisito,
    totalDisciplinas: codigosSelecionados.length,
    totalAulasSemana,
    totalHorasSemestre,
  }
}

export function avaliarCandidataNoHorario({ oferta, ocupacaoPorCelula, ofertasByCodigo }) {
  const turmasStatus = (oferta.turmas || []).map((turma) => {
    const conflitaCodigos = turmaTemConflito(turma, ocupacaoPorCelula)
    const conflitaCom = conflitaCodigos.map((c) => ({
      codigo: c,
      sigla: ofertasByCodigo[c]?.sigla || c,
      nome: ofertasByCodigo[c]?.nome || c,
    }))
    return {
      turma,
      livre: conflitaCom.length === 0,
      conflitaCom,
    }
  })

  const melhorLivre = turmasStatus.find((ts) => ts.livre)
  const melhorTurma = melhorLivre ? melhorLivre.turma : turmasStatus[0]?.turma || null

  return {
    status: melhorLivre ? 'livre' : 'conflito',
    melhorTurma,
    turmasStatus,
    conflitaCom: melhorLivre ? [] : turmasStatus[0]?.conflitaCom || [],
  }
}

export function formatarResumoTurma(turma) {
  if (!turma) return ''
  return turma.encontros
    .map((e) => {
      const s = e.slots.length > 1 ? `${e.slots[0]}–${e.slots[e.slots.length - 1]}` : e.slots[0]
      return `${e.dia.slice(0, 3)} ${s}`
    })
    .join(' · ')
}

const SLOT_BY_ID = Object.fromEntries(TIME_SLOTS.map((s) => [s.id, s]))

const BLOCOS_BASE = [
  { slots: ['1M', '2M'], turno: 'M', breakAfter: '15m' },
  { slots: ['3M', '4M'], turno: 'M', breakAfter: '15m' },
  { slots: ['5M', '6M'], turno: 'M', breakAfter: 'almoco' },
  { slots: ['1T', '2T'], turno: 'T', breakAfter: '20m' },
  { slots: ['3T', '4T'], turno: 'T' },
  { slots: ['5T'], turno: 'T', breakAfter: '40m', optionalEmpty: true },
  { slots: ['1N', '2N'], turno: 'N', breakAfter: '15m', isNoite: true },
  { slots: ['3N', '4N'], turno: 'N', isNoite: true },
]

function keysInCell(cellMap, dia, slotId) {
  const list = cellMap?.[`${dia}|${slotId}`] || []
  const set = new Set()
  for (const x of list) {
    const cod = x.codigo || x.item?.codigo
    const tid = x.turma?.id || ''
    if (cod) set.add(`${cod}|${tid}`)
  }
  return set
}

function setsEqual(a, b) {
  if (a.size !== b.size) return false
  for (const v of a) if (!b.has(v)) return false
  return true
}

export function buildHorarioRows({
  ocupacaoPorCelula = {},
  gruposPendentesPorCelula = {},
  overlayPorCelula = {},
  exibirNoite = false,
  dias = DIAS,
}) {
  const rows = []

  const hasAnyInSlot = (slotId) =>
    dias.some(
      (dia) =>
        (ocupacaoPorCelula[`${dia}|${slotId}`]?.length || 0) > 0 ||
        (gruposPendentesPorCelula[`${dia}|${slotId}`]?.length || 0) > 0 ||
        (overlayPorCelula[`${dia}|${slotId}`]?.length || 0) > 0,
    )

  for (const bloco of BLOCOS_BASE) {
    if (bloco.isNoite && !exibirNoite) continue
    if (bloco.optionalEmpty && !exibirNoite && !bloco.slots.some(hasAnyInSlot)) continue

    if (bloco.slots.length === 1) {
      const s = SLOT_BY_ID[bloco.slots[0]]
      rows.push({
        id: s.id,
        label: s.id,
        inicio: s.inicio,
        fim: s.fim,
        slots: [s.id],
        turno: bloco.turno,
        breakAfter: bloco.breakAfter,
      })
      continue
    }

    const [s1Id, s2Id] = bloco.slots
    const s1 = SLOT_BY_ID[s1Id]
    const s2 = SLOT_BY_ID[s2Id]

    // Divide automaticamente o par apenas se alguma aula, grupo ou overlay ocupar só um dos 2 slots
    const needsSplit = dias.some((dia) => {
      if (!setsEqual(keysInCell(ocupacaoPorCelula, dia, s1Id), keysInCell(ocupacaoPorCelula, dia, s2Id))) return true
      if (!setsEqual(keysInCell(gruposPendentesPorCelula, dia, s1Id), keysInCell(gruposPendentesPorCelula, dia, s2Id))) return true
      if (!setsEqual(keysInCell(overlayPorCelula, dia, s1Id), keysInCell(overlayPorCelula, dia, s2Id))) return true
      return false
    })

    if (needsSplit) {
      rows.push({
        id: s1.id,
        label: s1.id,
        inicio: s1.inicio,
        fim: s1.fim,
        slots: [s1.id],
        turno: bloco.turno,
      })
      rows.push({
        id: s2.id,
        label: s2.id,
        inicio: s2.inicio,
        fim: s2.fim,
        slots: [s2.id],
        turno: bloco.turno,
        breakAfter: bloco.breakAfter,
      })
    } else {
      rows.push({
        id: `${s1.id}-${s2.id}`,
        label: `${s1.id}–${s2.id}`,
        inicio: s1.inicio,
        fim: s2.fim,
        slots: [s1.id, s2.id],
        turno: bloco.turno,
        breakAfter: bloco.breakAfter,
      })
    }
  }

  return rows
}
