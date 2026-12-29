export function simularReprovacao(grafo, codigos) {
  const nodesByCode = {}
  for (const n of grafo.nodes) {
    nodesByCode[n.codigo] = n
  }

  const limpos = []
  for (const c of codigos) {
    const code = String(c || '').trim().toUpperCase()
    if (nodesByCode[code] && !limpos.includes(code)) {
      limpos.push(code)
    }
  }

  if (limpos.length === 0) {
    return {
      reprovadas: [],
      bloqueadas_diretas: [],
      bloqueadas_indiretas: [],
      bloqueadas_total: [],
      periodos_afetados: [],
      atraso_estimado_semestres: 0,
      motivo_atraso: 'Nenhuma disciplina obrigatória válida informada.',
      pares_corequisito_alerta: [],
    }
  }

  const dagAdj = {}
  for (const e of grafo.edges) {
    if (e.bidirecional) continue
    if (!dagAdj[e.source]) dagAdj[e.source] = []
    dagAdj[e.source].push(e)
  }

  const failedSet = new Set(limpos)

  const diretasSet = new Set()
  const arestasDiretas = []
  for (const u of limpos) {
    for (const e of dagAdj[u] || []) {
      if (!failedSet.has(e.target)) {
        diretasSet.add(e.target)
        arestasDiretas.push(e)
      }
    }
  }

  const alcancaveis = new Set()
  const fila = [...diretasSet]
  while (fila.length > 0) {
    const atual = fila.shift()
    if (alcancaveis.has(atual)) continue
    alcancaveis.add(atual)
    for (const e of dagAdj[atual] || []) {
      const nxt = e.target
      if (!failedSet.has(nxt) && !alcancaveis.has(nxt)) {
        fila.push(nxt)
      }
    }
  }

  const indiretasSet = new Set()
  for (const c of alcancaveis) {
    if (!diretasSet.has(c)) indiretasSet.add(c)
  }
  const totalSet = new Set([...diretasSet, ...indiretasSet])

  let temCadeiaGap1 = false
  for (const src of totalSet) {
    for (const e of dagAdj[src] || []) {
      if (totalSet.has(e.target) && e.gap_periodos <= 1) {
        temCadeiaGap1 = true
        break
      }
    }
    if (temCadeiaGap1) break
  }

  let atraso = 0
  let motivo = ''

  if (arestasDiretas.length === 0) {
    atraso = 0
    motivo =
      'As matérias reprovadas não travam diretamente nenhuma outra disciplina obrigatória ' +
      '(mas ainda precisam ser refeitas na mesma paridade par/ímpar).'
  } else {
    const minGap = Math.min(...arestasDiretas.map((e) => e.gap_periodos))
    const criticasGap1 = [
      ...new Set(
        arestasDiretas
          .filter((e) => e.gap_periodos <= 1)
          .map((e) => `${e.source} → ${e.target}`),
      ),
    ].sort()

    if (minGap <= 1) {
      atraso = 2
      const exemplos = criticasGap1.slice(0, 3).join(', ')
      const extra = criticasGap1.length > 3 ? ` e mais ${criticasGap1.length - 3}` : ''
      motivo =
        `Há travamento imediato no período seguinte (${exemplos}${extra}). ` +
        'Como as disciplinas são ofertadas apenas em semestres pares ou ímpares, ' +
        'o atraso estimado é de pelo menos 2 semestres (1 ano).'
    } else if (minGap === 2) {
      if (temCadeiaGap1) {
        atraso = 2
        motivo =
          'Os dependentes diretos têm intervalo de 2 períodos (mesma paridade), ' +
          'mas há cadeia sequencial (gap = 1) logo adiante — risco de atraso de até 2 semestres.'
      } else {
        atraso = 1
        motivo =
          'Os dependentes diretos têm intervalo de 2 períodos (mesma paridade), ' +
          'deixando margem apertada (atraso estimado de 1 semestre caso a oferta não coincida).'
      }
    } else {
      atraso = 0
      motivo =
        `Todos os dependentes diretos têm intervalo de ${minGap}+ períodos, ` +
        'permitindo refazer a disciplina antes de chegar às matérias dependentes.'
    }
  }

  const resumoNo = (codigo) => {
    const n = nodesByCode[codigo]
    return {
      codigo: n.codigo,
      nome: n.nome,
      periodo: n.periodo,
      carga_horaria: n.carga_horaria,
      eh_laboratorio: n.eh_laboratorio,
      score_criticidade: n.metricas.score_criticidade,
      nivel_risco: n.metricas.nivel_risco,
    }
  }

  const paresAlerta = []
  for (const u of limpos) {
    const n = nodesByCode[u]
    for (const par of n.corequisitos_mutuos) {
      if (!failedSet.has(par.codigo)) {
        paresAlerta.push({
          reprovada: u,
          reprovada_nome: n.nome,
          parceira: par.codigo,
          parceira_nome: par.nome,
          mensagem: n.filhos.length
            ? `Mesmo passando em ${par.codigo}, reprovar em ${u} já bloqueia ${totalSet.size} dependente(s) no fluxo que exigem ${u}.`
            : `${u} possui co-requisito mútuo com ${par.codigo}.`,
        })
      }
    }
  }

  const sortByPeriodo = (a, b) => {
    const pa = nodesByCode[a].periodo || 0
    const pb = nodesByCode[b].periodo || 0
    return pa - pb || a.localeCompare(b)
  }

  const bloqueadasDiretas = [...diretasSet].sort(sortByPeriodo).map(resumoNo)
  const bloqueadasIndiretas = [...indiretasSet].sort(sortByPeriodo).map(resumoNo)
  const bloqueadasTotal = [...totalSet].sort(sortByPeriodo).map(resumoNo)
  const periodosAfetados = [
    ...new Set(bloqueadasTotal.map((n) => n.periodo).filter((p) => p !== null && p !== undefined)),
  ].sort((a, b) => a - b)

  return {
    reprovadas: [...limpos].sort(sortByPeriodo).map(resumoNo),
    bloqueadas_diretas: bloqueadasDiretas,
    bloqueadas_indiretas: bloqueadasIndiretas,
    bloqueadas_total: bloqueadasTotal,
    periodos_afetados: periodosAfetados,
    atraso_estimado_semestres: atraso,
    motivo_atraso: motivo,
    pares_corequisito_alerta: paresAlerta,
  }
}
