import { useCallback, useEffect, useMemo, useState } from 'react'

const STORAGE_PREFIX = 'grafo-progresso-v1:'

function buildDefaultState(curso) {
  return {
    periodoAtual: 2,
    semestreRef: '2026.2',
    modoRegular: true,
    pendentesObrigatorias: [],
    adiantadasObrigatorias: [],
    optativasConcluidas: [],
    horasOptativasManuais: 0,
    horasObrigatoriasMeta: null, // null => usa soma da matriz (ou curso.chObrigatoriaPadrao)
    horasObrigatoriasDispensadasExtra: 0,
    horasOptativasMeta: null, // null => usa curso.chOptativaMinimaPadrao
    tetoHorasSemestre: curso?.chSemestrePadrao || 360,
    maxDisciplinasSemestre: curso?.turnoPadrao === 'noturno' ? 6 : 7,
    ofertaParImparRigorosa: curso?.ofertaParImparPadrao ?? true,
  }
}

function loadState(curso) {
  const base = buildDefaultState(curso)
  if (!curso?.id) return base
  try {
    if (typeof localStorage === 'undefined') return base
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${curso.id}`)
    if (!raw) return base
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return base
    return {
      ...base,
      ...parsed,
      pendentesObrigatorias: Array.isArray(parsed.pendentesObrigatorias) ? parsed.pendentesObrigatorias : [],
      adiantadasObrigatorias: Array.isArray(parsed.adiantadasObrigatorias) ? parsed.adiantadasObrigatorias : [],
      optativasConcluidas: Array.isArray(parsed.optativasConcluidas) ? parsed.optativasConcluidas : [],
    }
  } catch {
    return base
  }
}

export function useProgressoAluno(curso, grafo) {
  const [state, setState] = useState(() => loadState(curso))

  // Recarrega o perfil específico quando o usuário troca de curso
  useEffect(() => {
    setState(loadState(curso))
  }, [curso?.id])

  // Persiste em localStorage
  useEffect(() => {
    if (!curso?.id) return
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`${STORAGE_PREFIX}${curso.id}`, JSON.stringify(state))
      }
    } catch {
      // ignora restrição de storage
    }
  }, [curso?.id, state])

  const maxPeriodo = useMemo(() => {
    if (grafo?.periodos?.length) {
      return Math.max(...grafo.periodos.map((p) => p.periodo))
    }
    return curso?.totalPeriodos || 10
  }, [grafo, curso])

  const setPeriodoAtual = useCallback((novoPeriodo, opcoes = {}) => {
    const p = Math.max(1, Math.min(maxPeriodo, Number(novoPeriodo) || 1))
    setState((prev) => {
      const limparListas = opcoes.limparListas !== false
      if (!limparListas) return { ...prev, periodoAtual: p }
      return {
        ...prev,
        periodoAtual: p,
        modoRegular: true,
        pendentesObrigatorias: [],
        adiantadasObrigatorias: [],
      }
    })
  }, [maxPeriodo])

  const setModoRegular = useCallback((isRegular) => {
    setState((prev) => {
      if (isRegular) {
        return {
          ...prev,
          modoRegular: true,
          pendentesObrigatorias: [],
        }
      }
      return { ...prev, modoRegular: false }
    })
  }, [])

  const togglePendente = useCallback((codigo) => {
    setState((prev) => {
      const existe = prev.pendentesObrigatorias.includes(codigo)
      const next = existe
        ? prev.pendentesObrigatorias.filter((c) => c !== codigo)
        : [...prev.pendentesObrigatorias, codigo]
      const adiantLimpo = prev.adiantadasObrigatorias.filter((c) => c !== codigo)
      return {
        ...prev,
        modoRegular: next.length === 0 ? prev.modoRegular : false,
        pendentesObrigatorias: next,
        adiantadasObrigatorias: adiantLimpo,
      }
    })
  }, [])

  const toggleAdiantada = useCallback((codigo) => {
    setState((prev) => {
      const existe = prev.adiantadasObrigatorias.includes(codigo)
      const next = existe
        ? prev.adiantadasObrigatorias.filter((c) => c !== codigo)
        : [...prev.adiantadasObrigatorias, codigo]
      const pendLimpo = prev.pendentesObrigatorias.filter((c) => c !== codigo)
      return {
        ...prev,
        pendentesObrigatorias: pendLimpo,
        adiantadasObrigatorias: next,
      }
    })
  }, [])

  const toggleObrigatoriaQualquer = useCallback((codigo, periodoDoNo) => {
    setState((prev) => {
      if (periodoDoNo < prev.periodoAtual) {
        const estaPendente = prev.pendentesObrigatorias.includes(codigo)
        const nextPend = estaPendente
          ? prev.pendentesObrigatorias.filter((c) => c !== codigo)
          : [...prev.pendentesObrigatorias, codigo]
        return {
          ...prev,
          modoRegular: nextPend.length === 0 ? prev.modoRegular : false,
          pendentesObrigatorias: nextPend,
        }
      }
      const estaAdiantada = prev.adiantadasObrigatorias.includes(codigo)
      const nextAdi = estaAdiantada
        ? prev.adiantadasObrigatorias.filter((c) => c !== codigo)
        : [...prev.adiantadasObrigatorias, codigo]
      return {
        ...prev,
        adiantadasObrigatorias: nextAdi,
      }
    })
  }, [])

  const marcarRegularAtePeriodo = useCallback((periodo) => {
    const p = Math.max(1, Math.min(maxPeriodo, Number(periodo) || 1))
    setState((prev) => ({
      ...prev,
      periodoAtual: p,
      modoRegular: true,
      pendentesObrigatorias: [],
      adiantadasObrigatorias: [],
    }))
  }, [maxPeriodo])

  const limparPendentes = useCallback(() => {
    setState((prev) => ({
      ...prev,
      pendentesObrigatorias: [],
    }))
  }, [])

  const toggleOptativaConcluida = useCallback((codigo) => {
    setState((prev) => {
      const existe = prev.optativasConcluidas.includes(codigo)
      return {
        ...prev,
        optativasConcluidas: existe
          ? prev.optativasConcluidas.filter((c) => c !== codigo)
          : [...prev.optativasConcluidas, codigo],
      }
    })
  }, [])

  const atualizarConfig = useCallback((patch) => {
    setState((prev) => ({ ...prev, ...patch }))
  }, [])

  const aplicarImportacaoHistorico = useCallback(({
    aprovadasObrigatorias = [],
    optativasAprovadas = [],
    periodoSugerido = null,
  }) => {
    const nodes = grafo?.nodes || []
    const aprovSet = new Set(aprovadasObrigatorias)

    setState((prev) => {
      const novoPeriodo =
        periodoSugerido && Number.isFinite(periodoSugerido)
          ? Math.max(1, Math.min(maxPeriodo, periodoSugerido))
          : prev.periodoAtual

      const pendentesObrigatorias = []
      const adiantadasObrigatorias = []

      for (const n of nodes) {
        const aprov = aprovSet.has(n.codigo)
        if (n.periodo < novoPeriodo && !aprov) {
          pendentesObrigatorias.push(n.codigo)
        } else if (n.periodo >= novoPeriodo && aprov) {
          adiantadasObrigatorias.push(n.codigo)
        }
      }

      const optativasConcluidas = [...new Set([...optativasAprovadas])]

      return {
        ...prev,
        periodoAtual: novoPeriodo,
        modoRegular: pendentesObrigatorias.length === 0,
        pendentesObrigatorias,
        adiantadasObrigatorias,
        optativasConcluidas,
      }
    })
  }, [grafo, maxPeriodo])

  const resetarProgresso = useCallback(() => {
    setState(buildDefaultState(curso))
  }, [curso])

  const derivados = useMemo(() => {
    const nodes = grafo?.nodes || []
    const optativas = grafo?.optativas || []

    const pendentesSet = new Set(state.modoRegular ? [] : state.pendentesObrigatorias)
    const adiantadasSet = new Set(state.adiantadasObrigatorias)
    const aprovadasSet = new Set()

    let chObrigatoriaMatriz = 0
    let chObrigatoriaAprovadas = 0

    for (const n of nodes) {
      const ch = n.carga_horaria || 0
      chObrigatoriaMatriz += ch
      const aprovada =
        (n.periodo < state.periodoAtual && !pendentesSet.has(n.codigo)) ||
        adiantadasSet.has(n.codigo)
      if (aprovada) {
        aprovadasSet.add(n.codigo)
        chObrigatoriaAprovadas += ch
      }
    }

    const chObrigatoriaMeta =
      state.horasObrigatoriasMeta !== null &&
      state.horasObrigatoriasMeta !== '' &&
      Number.isFinite(Number(state.horasObrigatoriasMeta))
        ? Math.max(0, Number(state.horasObrigatoriasMeta))
        : (chObrigatoriaMatriz || curso?.chObrigatoriaPadrao || 0)

    const chExtraDisp = Math.max(0, Number(state.horasObrigatoriasDispensadasExtra) || 0)
    const chObrigatoriaConcluida = chObrigatoriaAprovadas + chExtraDisp
    const chObrigatoriaFaltante = Math.max(0, chObrigatoriaMeta - chObrigatoriaConcluida)

    const optConcluidasSet = new Set(state.optativasConcluidas)
    let chOptativasMarcadas = 0
    for (const o of optativas) {
      if (optConcluidasSet.has(o.codigo)) {
        chOptativasMarcadas += o.carga_horaria || 0
      }
    }

    const chOptativaMeta =
      state.horasOptativasMeta !== null &&
      state.horasOptativasMeta !== '' &&
      Number.isFinite(Number(state.horasOptativasMeta))
        ? Math.max(0, Number(state.horasOptativasMeta))
        : (curso?.chOptativaMinimaPadrao ?? 240)

    const chOptManuais = Math.max(0, Number(state.horasOptativasManuais) || 0)
    const chOptativaConcluida = chOptativasMarcadas + chOptManuais
    const chOptativaFaltante = Math.max(0, chOptativaMeta - chOptativaConcluida)

    const totalMeta = chObrigatoriaMeta + chOptativaMeta
    const totalFeitoLimitado =
      Math.min(chObrigatoriaConcluida, chObrigatoriaMeta) +
      Math.min(chOptativaConcluida, chOptativaMeta)
    const percentualIntegralizacao =
      totalMeta > 0 ? Math.round((totalFeitoLimitado / totalMeta) * 100) : 0

    return {
      aprovadasSet,
      pendentesSet,
      adiantadasSet,
      optConcluidasSet,
      chObrigatoriaMatriz,
      chObrigatoriaMeta,
      chObrigatoriaAprovadas,
      chObrigatoriaConcluida,
      chObrigatoriaFaltante,
      chOptativaMeta,
      chOptativasMarcadas,
      chOptativaConcluida,
      chOptativaFaltante,
      totalObrigatoriasAprovadas: aprovadasSet.size,
      totalObrigatorias: nodes.length,
      percentualIntegralizacao,
    }
  }, [grafo, curso, state])

  return {
    ...state,
    ...derivados,
    maxPeriodo,
    setPeriodoAtual,
    setModoRegular,
    togglePendente,
    toggleAdiantada,
    toggleObrigatoriaQualquer,
    marcarRegularAtePeriodo,
    limparPendentes,
    toggleOptativaConcluida,
    atualizarConfig,
    aplicarImportacaoHistorico,
    resetarProgresso,
  }
}
