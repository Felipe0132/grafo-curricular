export const DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta']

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

export function calcularElegibilidade({
  grafo,
  ofertas,
  periodoAtual,
  regular = true,
  pendentesAnteriores = [],
}) {
  const { nodesByCode, optativasByCode } = buildGrafoMaps(grafo)
  const pendentesSet = new Set(regular ? [] : pendentesAnteriores)

  // Matérias obrigatórias consideradas já cursadas/aprovadas
  const aprovadasSet = new Set()
  for (const n of grafo.nodes || []) {
    if (n.periodo < periodoAtual && !pendentesSet.has(n.codigo)) {
      aprovadasSet.add(n.codigo)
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

  // Primeiro passo: checar pré-requisitos estritos
  const preOkMap = new Map()
  for (const oferta of ofertas) {
    if (oferta.natureza === 'obrigatoria' && aprovadasSet.has(oferta.codigo)) {
      jaAprovadas.push({ ...oferta, categoria: 'aprovada', motivosBloqueio: [], corequisitos: [] })
      continue
    }

    const prereqs = preRequisitosDe(oferta)
    const faltamPre = prereqs.filter((r) => !aprovadasSet.has(r.codigo))
    preOkMap.set(oferta.codigo, { prereqs, faltamPre, coreqs: coRequisitosDe(oferta) })
  }

  // Segundo passo: classificar elegíveis e verificar co-requisitos (aprovado OU ofertado e com pré ok)
  const itemsPorCodigo = {}

  for (const oferta of ofertas) {
    if (oferta.natureza === 'obrigatoria' && aprovadasSet.has(oferta.codigo)) continue
    const info = preOkMap.get(oferta.codigo)
    const motivosBloqueio = [...info.faltamPre]

    for (const cr of info.coreqs) {
      if (aprovadasSet.has(cr.codigo)) continue
      if (cr.mutuo) continue // Par Teoria <-> Lab do mesmo período é cursado em conjunto
      const crOferta = ofertasByCodigo[cr.codigo]
      const crInfo = preOkMap.get(cr.codigo)
      if (!crOferta || (crInfo && crInfo.faltamPre.length > 0)) {
        motivosBloqueio.push({
          codigo: cr.codigo,
          nome: cr.nome,
          tipo: 'corequisito',
        })
      }
    }

    const corequisitosSimultaneos = info.coreqs.filter((cr) => !aprovadasSet.has(cr.codigo))

    if (motivosBloqueio.length > 0) {
      const item = {
        ...oferta,
        categoria: 'bloqueada',
        elegivel: false,
        prereqs: info.prereqs,
        corequisitos: corequisitosSimultaneos,
        motivosBloqueio,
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
