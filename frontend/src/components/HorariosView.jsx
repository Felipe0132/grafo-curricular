import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { parseHorarioPdf } from '../utils/parseHorarioPdf.js'
import {
  DIAS_COM_SABADO,
  DIAS_SEMANA,
  TIME_SLOTS,
  analisarConflitos,
  avaliarCandidataNoHorario,
  buildHorarioRows,
  calcularElegibilidade,
  escolherSelecaoInicial,
  formatarResumoTurma,
  getOfertasByCodigo,
  getTurma,
  getTurmasPrincipais,
  prepararSelecaoInicial,
} from '../utils/horariosEngine.js'
import { exportarHorarioPDF } from '../utils/exportHorarioPdf.js'
import { gerarPromptAgenda } from '../utils/promptAgenda.js'
import { abreviarNome, codigoCurto as codigoCurtoBase } from '../utils/formatters.js'
import GradeIdealModal from './GradeIdealModal.jsx'
import {
  UFCIMG_HORARIOS_PAGE,
  buscarUltimoHorarioUfcimg,
  carregarPdfOficialUfcimg,
} from '../utils/ufcimgHorarios.js'

const CATEGORIA_LABEL = {
  periodo_atual: 'Seu período',
  dependencia: 'Pendência',
  optativa: 'Optativa',
  adiantamento: 'Adiantamento',
  bloqueada: 'Bloqueada',
}

function agruparBlocosDoDia(encontrosLista) {
  // Para cada encontro de cada item em uma célula, calculamos se ele é o primeiro slot de um bloco contínuo
  const slotsByKey = new Map()
  for (const item of encontrosLista) {
    const slotSet = new Set(item.encontro.slots)
    for (const s of slotSet) {
      const k = `${item.encontro.dia}|${s}`
      if (!slotsByKey.has(k)) slotsByKey.set(k, [])
      slotsByKey.get(k).push(item)
    }
  }
  return slotsByKey
}

export default function HorariosView({
  curso = null,
  grafo,
  progresso = null,
  onAbrirProgresso = null,
  onGradeAtualChange = null,
}) {
  const fileInputRef = useRef(null)
  const codigoCurto = useCallback((c) => codigoCurtoBase(c, curso), [curso])

  const [pdfData, setPdfData] = useState(null)
  const [nomeArquivo, setNomeArquivo] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [erroPdf, setErroPdf] = useState(null)
  const [arrastando, setArrastando] = useState(false)

  const [periodoLocal, setPeriodoLocal] = useState(2)
  const [regularLocal, setRegularLocal] = useState(true)
  const [pendentesLocal, setPendentesLocal] = useState([])
  const [painelIrregularAberto, setPainelIrregularAberto] = useState(false)
  const [modalIdealAberto, setModalIdealAberto] = useState(false)

  const periodoAtual = progresso ? progresso.periodoAtual : periodoLocal
  const regular = progresso ? progresso.modoRegular : regularLocal
  const pendentesAnteriores = progresso ? progresso.pendentesObrigatorias : pendentesLocal

  const [selecionadas, setSelecionadas] = useState({})
  const [gruposPendentes, setGruposPendentes] = useState([])
  const [hoveredGroupKey, setHoveredGroupKey] = useState(null)
  const [modoOverlay, setModoOverlay] = useState('todas') // 'todas' | 'livres' | 'ocultar'
  const [mostrarCats, setMostrarCats] = useState({
    optativa: true,
    adiantamento: true,
    dependencia: true,
    periodo_atual: true,
  })
  const [mostrarNoite, setMostrarNoite] = useState(curso?.turnoPadrao === 'noturno')

  const [busca, setBusca] = useState('')
  const [filtroLista, setFiltroLista] = useState('todas') // 'todas' | 'livres' | 'selecionadas' | 'conflitos' | 'travadas'
  const [filtroMotivoTravada, setFiltroMotivoTravada] = useState('todos') // 'todos' | 'prerequisito' | 'corequisito' | 'atividade'
  const [mostrarBloqueadas, setMostrarBloqueadas] = useState(false)
  const [painelListaAberto, setPainelListaAberto] = useState(true)
  const [menuFiltrosAberto, setMenuFiltrosAberto] = useState(false)
  const [menuExportAberto, setMenuExportAberto] = useState(false)
  const filtrosRef = useRef(null)
  const exportRef = useRef(null)

  const [tooltip, setTooltip] = useState(null)
  const [exportando, setExportando] = useState(false)
  const [promptCopiado, setPromptCopiado] = useState(false)
  const [avisoTemporario, setAvisoTemporario] = useState(null)
  const [oficialInfo, setOficialInfo] = useState(null)
  const [buscandoOficial, setBuscandoOficial] = useState(true)

  const periodosLista = useMemo(() => {
    if (grafo?.periodos?.length) {
      return grafo.periodos.map((p) => p.periodo).sort((a, b) => a - b)
    }
    const maxP = curso?.totalPeriodos || 10
    return Array.from({ length: maxP }, (_, i) => i + 1)
  }, [grafo, curso])

  const diasVisiveis = useMemo(
    () => (pdfData?.temSabado ? DIAS_COM_SABADO : DIAS_SEMANA),
    [pdfData?.temSabado],
  )

  useEffect(() => {
    let ativo = true
    buscarUltimoHorarioUfcimg(curso)
      .then((info) => {
        if (ativo) setOficialInfo(info)
      })
      .finally(() => {
        if (ativo) setBuscandoOficial(false)
      })
    return () => {
      ativo = false
    }
  }, [curso?.id])

  useEffect(() => {
    if (!menuFiltrosAberto && !menuExportAberto) return
    const onOutside = (e) => {
      if (menuFiltrosAberto && filtrosRef.current && !filtrosRef.current.contains(e.target)) {
        setMenuFiltrosAberto(false)
      }
      if (menuExportAberto && exportRef.current && !exportRef.current.contains(e.target)) {
        setMenuExportAberto(false)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setMenuFiltrosAberto(false)
        setMenuExportAberto(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuFiltrosAberto, menuExportAberto])

  const ofertasByCodigo = useMemo(
    () => getOfertasByCodigo(pdfData?.ofertas || []),
    [pdfData],
  )

  const elegibilidade = useMemo(() => {
    if (!pdfData) return null
    return calcularElegibilidade({
      grafo,
      ofertas: pdfData.ofertas,
      periodoAtual,
      regular,
      pendentesAnteriores,
      aprovadasCustomSet: progresso?.aprovadasSet || null,
      optConcluidasSet: progresso?.optConcluidasSet || null,
    })
  }, [grafo, pdfData, periodoAtual, regular, pendentesAnteriores, progresso?.aprovadasSet, progresso?.optConcluidasSet])

  // Remove automaticamente da grade qualquer disciplina que deixou de ser elegível após editar Meu Progresso
  useEffect(() => {
    if (!elegibilidade) return
    setSelecionadas((prev) => {
      let changed = false
      const next = {}
      for (const [cod, tid] of Object.entries(prev)) {
        if (elegibilidade.itemsPorCodigo[cod]?.elegivel) {
          next[cod] = tid
        } else {
          changed = true
        }
      }
      return changed ? next : prev
    })
    setGruposPendentes((prev) => {
      const next = prev.filter((cod) => elegibilidade.itemsPorCodigo[cod]?.elegivel)
      return next.length === prev.length ? prev : next
    })
  }, [elegibilidade])

  // Notifica App.jsx sobre a grade montada no semestre para integrar com Previsão de Formatura
  useEffect(() => {
    if (!onGradeAtualChange) return
    const cods = Object.keys(selecionadas || {}).filter((c) => ofertasByCodigo[c])
    const obrigatoriasCodigos = []
    let horasOptativas = 0
    for (const c of cods) {
      const of = ofertasByCodigo[c]
      if (of.natureza === 'optativa') {
        horasOptativas += of.carga_horaria || 60
      } else {
        obrigatoriasCodigos.push(c)
      }
    }
    onGradeAtualChange({ obrigatoriasCodigos, horasOptativas })
  }, [selecionadas, ofertasByCodigo, onGradeAtualChange])

  // Matérias obrigatórias de períodos anteriores (para o usuário marcar o que perdeu quando está irregular)
  const materiasAnterioresPorPeriodo = useMemo(() => {
    const map = {}
    for (const n of grafo.nodes || []) {
      if (n.periodo < periodoAtual) {
        if (!map[n.periodo]) map[n.periodo] = []
        map[n.periodo].push(n)
      }
    }
    return Object.entries(map)
      .map(([p, lista]) => ({
        periodo: Number(p),
        materias: [...lista].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
      }))
      .sort((a, b) => a.periodo - b.periodo)
  }, [grafo, periodoAtual])

  // Aplicar seleção inicial quando troca o PDF ou o período
  const aplicarSelecaoPadrao = useCallback((dadosPdf, periodo, isRegular, pendentes, aprovCustom = null, optCustom = null) => {
    const elig = calcularElegibilidade({
      grafo,
      ofertas: dadosPdf.ofertas,
      periodoAtual: periodo,
      regular: isRegular,
      pendentesAnteriores: pendentes,
      aprovadasCustomSet: aprovCustom,
      optConcluidasSet: optCustom,
    })
    const prep = prepararSelecaoInicial(elig.elegiveisPeriodoAtual)
    setSelecionadas(prep.selecionadas)
    setGruposPendentes(prep.gruposPendentes)
    setHoveredGroupKey(null)
    setTooltip(null)
  }, [grafo])

  const processarArrayBuffer = useCallback(async (arrayBuffer, fileName) => {
    setCarregando(true)
    setErroPdf(null)
    try {
      const parsed = await parseHorarioPdf(arrayBuffer, grafo, curso)
      if (!parsed.ofertas || parsed.ofertas.length === 0) {
        setErroPdf(`Nenhuma disciplina de ${curso?.nomeCurto || 'Eng. Computação'} encontrada nesse PDF. Verifique se ele segue o padrão aSc TimeTables.`)
        return
      }
      // Preserva o período configurado em Meu Progresso (não sobrescreve com o primeiro período do PDF!)
      const periodoEfetivo = progresso
        ? progresso.periodoAtual
        : (parsed.periodosNoPdf.length > 0 ? parsed.periodosNoPdf[0] : periodoAtual)

      setPdfData(parsed)
      setNomeArquivo(fileName)
      if (parsed.temNoite && curso?.turnoPadrao === 'noturno') {
        setMostrarNoite(true)
      }
      if (!progresso) {
        setPeriodoLocal(periodoEfetivo)
        setRegularLocal(true)
        setPendentesLocal([])
      }
      setPainelIrregularAberto(false)
      aplicarSelecaoPadrao(
        parsed,
        periodoEfetivo,
        progresso ? progresso.modoRegular : true,
        progresso ? progresso.pendentesObrigatorias : [],
        progresso ? progresso.aprovadasSet : null,
        progresso ? progresso.optConcluidasSet : null,
      )
      if (parsed.periodosNoPdf.length > 0 && !parsed.periodosNoPdf.includes(periodoEfetivo)) {
        mostrarAviso(`Seu período (${periodoEfetivo}º) não está neste PDF (contém: ${parsed.periodosNoPdf.map((p) => `${p}º`).join(', ')}). Exibindo matérias elegíveis.`)
      }
    } catch (err) {
      console.error('Erro ao ler PDF de horários:', err)
      setErroPdf('Não foi possível ler o arquivo PDF. Tente exportar novamente ou usar outro arquivo.')
    } finally {
      setCarregando(false)
    }
  }, [grafo, curso, periodoAtual, progresso, aplicarSelecaoPadrao])

  const handleCarregarAlt2027 = useCallback(async () => {
    const altUrl = curso?.horariosOficiais?.altLocalPdfUrl
    if (!altUrl) return
    setCarregando(true)
    setErroPdf(null)
    try {
      const resp = await fetch(altUrl)
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      await processarArrayBuffer(await resp.arrayBuffer(), 'horarios-geral-2027_1.pdf')
    } catch (err) {
      console.error('Erro ao carregar PDF geral 2027.1:', err)
      setErroPdf('Não foi possível carregar o Horário Geral 2027.1.')
      setCarregando(false)
    }
  }, [curso, processarArrayBuffer])

  const handleFileSelected = useCallback((file) => {
    if (!file) return
    if (file.type && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErroPdf('Selecione um arquivo no formato .pdf.')
      return
    }
    file.arrayBuffer().then((buf) => processarArrayBuffer(buf, file.name))
  }, [processarArrayBuffer])

  const handleCarregarExemplo = useCallback(async () => {
    setCarregando(true)
    setErroPdf(null)
    try {
      const { buffer, fileName } = await carregarPdfOficialUfcimg(oficialInfo)
      await processarArrayBuffer(buffer, fileName)
    } catch (err) {
      console.error('Erro ao carregar horário oficial:', err)
      setErroPdf(err?.message || 'Não foi possível carregar o horário oficial da UFCIMG.')
      setCarregando(false)
    }
  }, [oficialInfo, processarArrayBuffer])

  const handleMudarPeriodo = (novoPeriodo) => {
    if (progresso) {
      progresso.setPeriodoAtual(novoPeriodo)
    } else {
      setPeriodoLocal(novoPeriodo)
      setPendentesLocal([])
      setRegularLocal(true)
    }
    setPainelIrregularAberto(false)
    if (pdfData) {
      aplicarSelecaoPadrao(pdfData, novoPeriodo, true, [])
    }
  }

  const handleMudarRegularidade = (isReg) => {
    if (progresso) {
      progresso.setModoRegular(isReg)
    } else {
      setRegularLocal(isReg)
      if (isReg) setPendentesLocal([])
    }
    if (isReg) {
      setPainelIrregularAberto(false)
      if (pdfData) aplicarSelecaoPadrao(pdfData, periodoAtual, true, [])
    } else {
      setPainelIrregularAberto(true)
    }
  }

  const togglePendente = (codigo) => {
    const next = pendentesAnteriores.includes(codigo)
      ? pendentesAnteriores.filter((c) => c !== codigo)
      : [...pendentesAnteriores, codigo]

    if (progresso) {
      progresso.togglePendente(codigo)
    } else {
      setPendentesLocal(next)
    }

    if (pdfData) {
      const eligNext = calcularElegibilidade({
        grafo,
        ofertas: pdfData.ofertas,
        periodoAtual,
        regular: false,
        pendentesAnteriores: next,
      })
      setSelecionadas((selPrev) => {
        const limpo = {}
        for (const [c, tId] of Object.entries(selPrev)) {
          if (eligNext.itemsPorCodigo[c]?.elegivel) {
            limpo[c] = tId
          }
        }
        return limpo
      })
      setGruposPendentes((gpPrev) => gpPrev.filter((c) => eligNext.itemsPorCodigo[c]?.elegivel))
    }
  }

  const analise = useMemo(() => {
    if (!pdfData || !elegibilidade) return null
    return analisarConflitos({
      selecionadas,
      ofertasByCodigo,
      itemsPorCodigo: elegibilidade.itemsPorCodigo,
      aprovadasSet: elegibilidade.aprovadasSet,
    })
  }, [pdfData, elegibilidade, selecionadas, ofertasByCodigo])

  // Avaliar cada disciplina elegível não selecionada em relação à ocupação atual
  const avaliacoesCandidatas = useMemo(() => {
    if (!elegibilidade || !analise) return {}
    const map = {}
    for (const item of elegibilidade.todasElegiveis) {
      if (selecionadas[item.codigo]) continue
      map[item.codigo] = avaliarCandidataNoHorario({
        oferta: item,
        ocupacaoPorCelula: analise.ocupacaoPorCelula,
        ofertasByCodigo,
      })
    }
    return map
  }, [elegibilidade, analise, selecionadas, ofertasByCodigo])

  const mostrarAviso = useCallback((msg) => {
    setAvisoTemporario(msg)
  }, [])

  useEffect(() => {
    if (!avisoTemporario) return
    const id = setTimeout(() => setAvisoTemporario(null), 4200)
    return () => clearTimeout(id)
  }, [avisoTemporario])

  const gruposPendentesSet = useMemo(() => new Set(gruposPendentes), [gruposPendentes])
  const aguardandoGrupos = gruposPendentes.length > 0

  const escolherGrupo = useCallback((codigo, turmaId) => {
    const oferta = ofertasByCodigo[codigo]
    if (!oferta) return
    const av = avaliacoesCandidatas[codigo]
    setSelecionadas((prev) => ({ ...prev, [codigo]: turmaId }))
    setGruposPendentes((prev) => prev.filter((c) => c !== codigo))
    setHoveredGroupKey(null)
    setTooltip(null)

    const statusTurma = av?.turmasStatus?.find((ts) => ts.turma.id === turmaId)
    if (statusTurma && !statusTurma.livre) {
      const nomes = statusTurma.conflitaCom.map((c) => c.sigla).join(', ')
      mostrarAviso(`Conflito de horário: ${oferta.sigla} bate com ${nomes}.`)
    }
  }, [ofertasByCodigo, avaliacoesCandidatas, mostrarAviso])

  const reabrirEscolhaGrupo = useCallback((codigo) => {
    setSelecionadas((prev) => {
      const next = { ...prev }
      delete next[codigo]
      return next
    })
    setGruposPendentes((prev) => (prev.includes(codigo) ? prev : [...prev, codigo]))
    setTooltip(null)
  }, [])

  const resolverGruposAutomaticamente = useCallback(() => {
    if (!gruposPendentes.length) return
    const atuais = elegibilidade
      ? gruposPendentes.map((c) => elegibilidade.itemsPorCodigo[c]).filter(Boolean)
      : []
    const sugestao = escolherSelecaoInicial(atuais)
    setSelecionadas((prev) => {
      const next = { ...prev }
      for (const c of gruposPendentes) {
        const av = avaliacoesCandidatas[c]
        if (av?.melhorTurma) next[c] = av.melhorTurma.id
        else if (sugestao[c]) next[c] = sugestao[c]
      }
      return next
    })
    setGruposPendentes([])
    setHoveredGroupKey(null)
    setTooltip(null)
  }, [gruposPendentes, elegibilidade, avaliacoesCandidatas])

  const toggleSelecionarMateria = (codigo, turmaIdOpcional = null) => {
    if (!elegibilidade || !analise) return
    const oferta = ofertasByCodigo[codigo]
    if (!oferta) return
    const principais = getTurmasPrincipais(oferta)
    const item = elegibilidade.itemsPorCodigo[codigo]

    if (gruposPendentesSet.has(codigo)) {
      if (turmaIdOpcional) {
        escolherGrupo(codigo, turmaIdOpcional)
      } else {
        const av = avaliacoesCandidatas[codigo]
        const escolhida = av?.melhorTurma || principais[0] || oferta.turmas[0]
        if (escolhida) escolherGrupo(codigo, escolhida.id)
      }
      return
    }

    if (selecionadas[codigo] && !turmaIdOpcional) {
      setSelecionadas((prev) => {
        const next = { ...prev }
        delete next[codigo]
        return next
      })
      // Para matérias multi-grupo do período atual, voltar a exibir ambos os grupos em amarelo (sem gerar conflito)
      if (item?.categoria === 'periodo_atual' && principais.length > 1) {
        setGruposPendentes((prev) => (prev.includes(codigo) ? prev : [...prev, codigo]))
      }
      return
    }

    if (!turmaIdOpcional && principais.length > 1) {
      setGruposPendentes((prev) => (prev.includes(codigo) ? prev : [...prev, codigo]))
      return
    }

    const av = avaliacoesCandidatas[codigo]
    const turmaEscolhida = turmaIdOpcional
      ? getTurma(oferta, turmaIdOpcional)
      : av?.melhorTurma || oferta.turmas[0]

    if (!turmaEscolhida) return

    setSelecionadas((prev) => ({ ...prev, [codigo]: turmaEscolhida.id }))

    // Avisar imediatamente se houve conflito
    const statusTurma = av?.turmasStatus?.find((ts) => ts.turma.id === turmaEscolhida.id)
    if (statusTurma && !statusTurma.livre) {
      const nomes = statusTurma.conflitaCom.map((c) => c.sigla).join(', ')
      mostrarAviso(`Conflito de horário: ${oferta.sigla} bate com ${nomes}.`)
    }
  }

  const trocarTurma = (codigo, novaTurmaId) => {
    setSelecionadas((prev) => ({ ...prev, [codigo]: novaTurmaId }))
    setGruposPendentes((prev) => prev.filter((c) => c !== codigo))
  }

  const ciclarTurma = (codigo) => {
    const oferta = ofertasByCodigo[codigo]
    if (!oferta || oferta.turmas.length <= 1) return
    const principais = getTurmasPrincipais(oferta)
    if (principais.length > 1) {
      reabrirEscolhaGrupo(codigo)
      return
    }
    const atualId = selecionadas[codigo]
    const idx = oferta.turmas.findIndex((t) => t.id === atualId)
    const next = oferta.turmas[(idx + 1) % oferta.turmas.length]
    trocarTurma(codigo, next.id)
  }

  // Verificar se há alguma aula ou sugestão elegível à noite
  const temAulaNoite = useMemo(() => {
    if (!elegibilidade) return false
    for (const item of elegibilidade.todasElegiveis) {
      for (const t of item.turmas || []) {
        if (t.encontros.some((e) => e.slots.some((s) => s.endsWith('N')))) return true
      }
    }
    return false
  }, [elegibilidade])

  const temSelecionadaNoite = useMemo(() => {
    if (!analise) return false
    return Object.keys(analise.ocupacaoPorCelula).some((k) => k.endsWith('N'))
  }, [analise])

  const exibirNoite = mostrarNoite || temSelecionadaNoite

  const slotsVisiveis = useMemo(
    () => (exibirNoite ? TIME_SLOTS : TIME_SLOTS.filter((s) => s.turno !== 'N')),
    [exibirNoite],
  )

  // Grupos pendentes exibidos em amarelo para o usuário escolher qual grupo deseja no cronograma
  const gruposPendentesPorCelula = useMemo(() => {
    const map = {}
    if (!elegibilidade || !aguardandoGrupos) return map

    for (const codigo of gruposPendentes) {
      const item = elegibilidade.itemsPorCodigo[codigo]
      if (!item) continue
      const principais = getTurmasPrincipais(item)
      for (const turma of principais) {
        for (const enc of turma.encontros) {
          for (const slot of enc.slots) {
            const key = `${enc.dia}|${slot}`
            if (!map[key]) map[key] = []
            map[key].push({
              item,
              turma,
              encontro: enc,
              groupKey: `${codigo}|${turma.id}`,
            })
          }
        }
      }
    }
    return map
  }, [elegibilidade, aguardandoGrupos, gruposPendentes])

  // Overlay de elegíveis não selecionadas por célula (visível mesmo com grupos amarelos não escolhidos)
  const overlayPorCelula = useMemo(() => {
    const map = {}
    if (!elegibilidade || !analise || modoOverlay === 'ocultar') return map

    for (const item of elegibilidade.todasElegiveis) {
      if (selecionadas[item.codigo]) continue
      if (gruposPendentesSet.has(item.codigo)) continue
      if (!mostrarCats[item.categoria]) continue

      const av = avaliacoesCandidatas[item.codigo]
      if (!av) continue
      if (modoOverlay === 'livres' && av.status !== 'livre') continue

      // Para candidatas com conflito, mostrar onde cairiam (melhor turma ou a primeira)
      const turmaOverlay = av.melhorTurma || item.turmas[0]
      if (!turmaOverlay) continue

      for (const enc of turmaOverlay.encontros) {
        for (const slot of enc.slots) {
          const key = `${enc.dia}|${slot}`
          const ocupados = analise.ocupacaoPorCelula[key] || []
          const slotConflito = ocupados.length > 0
          if (!map[key]) map[key] = []
          map[key].push({
            item,
            turma: turmaOverlay,
            encontro: enc,
            statusGlobal: av.status,
            slotConflito,
            conflitaCom: ocupados.map((o) => o.sigla),
          })
        }
      }
    }

    return map
  }, [elegibilidade, analise, modoOverlay, selecionadas, gruposPendentesSet, mostrarCats, avaliacoesCandidatas])

  // Filtros do Select Box lateral
  const filtrarItem = useCallback((item) => {
    const isSel = Boolean(selecionadas[item.codigo])
    const av = avaliacoesCandidatas[item.codigo]
    const isConf = isSel ? analise?.codigosEmConflito.has(item.codigo) : av?.status === 'conflito'

    if (filtroLista === 'livres' && (isSel || av?.status !== 'livre')) return false
    if (filtroLista === 'selecionadas' && !isSel) return false
    if (filtroLista === 'conflitos' && !isConf) return false

    const termo = busca.trim().toLowerCase()
    if (!termo) return true
    return (
      item.nome.toLowerCase().includes(termo) ||
      item.sigla.toLowerCase().includes(termo) ||
      item.codigo.toLowerCase().includes(termo)
    )
  }, [selecionadas, avaliacoesCandidatas, analise, filtroLista, busca])

  const counts = useMemo(() => {
    if (!elegibilidade) return { livres: 0, conflitosSel: 0 }
    let livres = 0
    for (const item of elegibilidade.todasElegiveis) {
      if (!selecionadas[item.codigo] && avaliacoesCandidatas[item.codigo]?.status === 'livre') {
        livres++
      }
    }
    return {
      livres,
      conflitosSel: analise?.conflitos.length || 0,
    }
  }, [elegibilidade, selecionadas, avaliacoesCandidatas, analise])

  const handleTooltipEnter = (e, data) => {
    const maxW = 300
    const maxH = 220
    setTooltip({
      ...data,
      x: Math.max(10, Math.min(e.clientX + 16, window.innerWidth - maxW)),
      y: Math.max(10, Math.min(e.clientY + 16, window.innerHeight - maxH)),
    })
  }

  const handleTooltipMove = (e) => {
    setTooltip((prev) => {
      if (!prev) return null
      const maxW = 300
      const maxH = 220
      return {
        ...prev,
        x: Math.max(10, Math.min(e.clientX + 16, window.innerWidth - maxW)),
        y: Math.max(10, Math.min(e.clientY + 16, window.innerHeight - maxH)),
      }
    })
  }

  // Abrir automaticamente o painel lateral se surgir algum conflito de horário
  useEffect(() => {
    if (analise && analise.paresConflito.length > 0) {
      setPainelListaAberto(true)
    }
  }, [analise?.paresConflito.length])

  useEffect(() => {
    if (filtroLista === 'travadas' && (!elegibilidade || elegibilidade.bloqueadas.length === 0)) {
      setFiltroLista('todas')
    }
  }, [filtroLista, elegibilidade])

  const countsTravadas = useMemo(() => {
    const lista = elegibilidade?.bloqueadas || []
    let pre = 0
    let co = 0
    let atividade = 0
    for (const b of lista) {
      if (b.travadaPorPre) pre++
      if (b.travadaPorCo) co++
      if (b.travadaPorAtividade) atividade++
    }
    return { total: lista.length, pre, co, atividade }
  }, [elegibilidade])

  const bloqueadasPorBusca = useMemo(() => {
    const lista = elegibilidade?.bloqueadas || []
    const termo = busca.trim().toLowerCase()
    if (!termo) return lista
    return lista.filter((b) => {
      if (
        b.nome.toLowerCase().includes(termo) ||
        b.sigla.toLowerCase().includes(termo) ||
        b.codigo.toLowerCase().includes(termo)
      ) {
        return true
      }
      return (b.motivosBloqueio || []).some(
        (m) =>
          (m.nome && m.nome.toLowerCase().includes(termo)) ||
          (m.codigo && m.codigo.toLowerCase().includes(termo)) ||
          (m.sigla && m.sigla.toLowerCase().includes(termo)),
      )
    })
  }, [elegibilidade, busca])

  const bloqueadasFiltradas = useMemo(() => {
    if (filtroMotivoTravada === 'prerequisito') {
      return bloqueadasPorBusca.filter((b) => b.travadaPorPre)
    }
    if (filtroMotivoTravada === 'corequisito') {
      return bloqueadasPorBusca.filter((b) => b.travadaPorCo)
    }
    if (filtroMotivoTravada === 'atividade') {
      return bloqueadasPorBusca.filter((b) => b.travadaPorAtividade)
    }
    return bloqueadasPorBusca
  }, [bloqueadasPorBusca, filtroMotivoTravada])

  const alertasCorequisitoAtivos = useMemo(
    () => (analise?.alertasCorequisito || []).filter((al) => !gruposPendentesSet.has(al.faltaCodigo)),
    [analise, gruposPendentesSet],
  )

  const horarioRows = useMemo(
    () =>
      buildHorarioRows({
        ocupacaoPorCelula: analise?.ocupacaoPorCelula || {},
        gruposPendentesPorCelula,
        overlayPorCelula,
        exibirNoite,
        dias: diasVisiveis,
      }),
    [analise, gruposPendentesPorCelula, overlayPorCelula, exibirNoite, diasVisiveis],
  )

  // Referência limpa para evitar warning de import não usado
  void TIME_SLOTS
  void slotsVisiveis

  const handleCopiarPrompt = async () => {
    if (!analise || analise.totalDisciplinas === 0) return
    const texto = gerarPromptAgenda({
      periodoAtual,
      regular,
      selecionadas,
      ofertasByCodigo,
      analise,
      nomeArquivo,
      curso,
      dias: diasVisiveis,
    })
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(texto)
      } else {
        throw new Error('Clipboard API indisponível')
      }
    } catch {
      const ta = document.createElement('textarea')
      ta.value = texto
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    setPromptCopiado(true)
    setTimeout(() => setPromptCopiado(false), 2400)
  }

  const handleExportPdf = async () => {
    if (!analise || exportando) return
    setExportando(true)
    try {
      exportarHorarioPDF({
        periodoAtual,
        regular,
        selecionadas,
        ofertasByCodigo,
        itemsPorCodigo: elegibilidade.itemsPorCodigo,
        analise,
        curso,
        dias: diasVisiveis,
      })
    } catch (err) {
      console.error('Erro ao exportar horário:', err)
      mostrarAviso('Não foi possível exportar o PDF agora.')
    } finally {
      setExportando(false)
    }
  }

  // Referência útil para evitar warning de função não usada
  void agruparBlocosDoDia

  // ── ESTADO INICIAL: IMPORTAR PDF ──────────────────────────────────
  if (!pdfData) {
    return (
      <main className="horarios-shell">
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          hidden
          onChange={(e) => {
            handleFileSelected(e.target.files?.[0])
            e.target.value = ''
          }}
        />

        <div className="horarios-empty">
          <div className="horarios-empty-header">
            <span className="section-eyebrow">Planejador de Semestre · UFCIMG Divinópolis</span>
            <h2>Carregue o último horário oficial ou envie o seu PDF</h2>
            <p className="hint">
              A leitura é feita 100% no navegador e cruza pré-requisitos, co-requisitos e optativas com a matriz <strong>{curso?.sigla || 'COM2023'}</strong>.
            </p>
          </div>

          <section className="official-schedule-card" aria-label="Último horário oficial publicado pela UFCIMG Divinópolis">
            <div className="official-card-main">
              <div className="official-badges">
                <span className={`official-pill ${oficialInfo?.origemSecao === 'proximo' ? 'is-next' : 'is-current'}`}>
                  {oficialInfo?.origemSecao === 'proximo'
                    ? 'Próximo semestre'
                    : 'Semestre atual'}
                </span>
                <span className="official-source">Último encontrado no sistema · UFCIMG Divinópolis</span>
                {oficialInfo?.aoVivo && <span className="official-live">● Atualizado agora</span>}
              </div>

              <h3>
                {oficialInfo?.selecionado?.titulo ||
                  (buscandoOficial ? 'Verificando página oficial…' : 'Horário de Aulas 2026.2')}
              </h3>

              <p className="official-desc">
                {oficialInfo?.isLocalOnly ? (
                  <>
                    Arquivo geral do campus (<strong>2027.1</strong>) já incluído no projeto: filtramos automaticamente apenas as turmas e optativas de <strong>{curso?.nomeCurto || curso?.nome}</strong>. Você também pode enviar qualquer outro PDF abaixo.
                  </>
                ) : oficialInfo?.origemSecao === 'proximo' ? (
                  <>
                    Este foi o último horário encontrado automaticamente no sistema oficial (seção <em>Próximo</em>). Você pode usar direto ou enviar seu próprio PDF abaixo.
                  </>
                ) : (
                  <>
                    Este foi o último horário encontrado automaticamente na página oficial da UFCIMG Divinópolis (<em>Próximo</em> vazio, então pré-selecionamos <em>Atual</em>). Você pode usar direto ou enviar seu próprio PDF abaixo.
                  </>
                )}
              </p>

              <div className="official-meta tabular">
                {oficialInfo?.ultimaModificacao && (
                  <span>Última modificação: {oficialInfo.ultimaModificacao}</span>
                )}
                <a
                  href={oficialInfo?.paginaUrl || UFCIMG_HORARIOS_PAGE}
                  target="_blank"
                  rel="noreferrer"
                >
                  Ver página oficial ↗
                </a>
                {oficialInfo?.selecionado?.url && !oficialInfo?.isLocalOnly && (
                  <a
                    href={oficialInfo.selecionado.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    PDF original ↗
                  </a>
                )}
              </div>
            </div>

            <div className="official-card-cta">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleCarregarExemplo}
                disabled={carregando}
              >
                {carregando
                  ? 'Carregando…'
                  : `Usar ${oficialInfo?.selecionado?.titulo || 'Horário oficial'}`}
              </button>
              {curso?.horariosOficiais?.altLocalPdfUrl && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={handleCarregarAlt2027}
                  disabled={carregando}
                >
                  Usar 2027.1 (Geral)
                </button>
              )}
            </div>
          </section>

          <div
            className={`upload-dropzone is-prominent ${arrastando ? 'dragging' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setArrastando(true)
            }}
            onDragLeave={() => setArrastando(false)}
            onDrop={(e) => {
              e.preventDefault()
              setArrastando(false)
              handleFileSelected(e.dataTransfer.files?.[0])
            }}
            onClick={() => !carregando && fileInputRef.current?.click()}
          >
            {carregando ? (
              <div className="upload-loading">
                <div className="spinner" />
                <strong>Lendo horários do PDF…</strong>
                <span className="hint">Extraindo dias, horários, turmas e cruzando com os pré-requisitos</span>
              </div>
            ) : (
              <>
                <div className="upload-icon is-large" aria-hidden="true">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                </div>
                <strong className="upload-title">Enviar seu próprio PDF de horários</strong>
                <span className="hint">
                  Arraste e solte o arquivo <strong>.pdf</strong> aqui ou clique para selecionar do computador (padrão aSc TimeTables).
                </span>
                <div className="upload-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="btn btn-outline upload-cta-btn"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="17 8 12 3 7 8" />
                      <line x1="12" y1="3" x2="12" y2="15" />
                    </svg>
                    <span>Selecionar arquivo PDF</span>
                  </button>
                </div>
              </>
            )}
          </div>

          {erroPdf && (
            <div className="horarios-alert danger" role="alert">
              {erroPdf}
            </div>
          )}

          <div className="horarios-steps">
            <div className="horarios-step">
              <span className="step-num tabular">1</span>
              <div>
                <h3>Informe seu período</h3>
                <p>Diga se está regular ou marque matérias que ficaram para trás.</p>
              </div>
            </div>
            <div className="horarios-step">
              <span className="step-num tabular">2</span>
              <div>
                <h3>Veja optativas por cima</h3>
                <p>Verde indica horário livre; vermelho mostra onde há conflito com sua grade.</p>
              </div>
            </div>
            <div className="horarios-step">
              <span className="step-num tabular">3</span>
              <div>
                <h3>Escolha e valide</h3>
                <p>Marque direto no cronograma ou na lista lateral e exporte sua grade em PDF.</p>
              </div>
            </div>
          </div>
        </div>
      </main>
    )
  }

  const renderCardBloqueada = (b) => {
    const origemLabel =
      b.natureza === 'optativa' ? 'Optativa' : b.periodo ? `${b.periodo}º per.` : 'Obrig.'
    return (
      <div key={b.codigo} className="blocked-card">
        <div className="picker-item-title">
          <span className="picker-item-title-left">
            <strong title={b.nome}>{abreviarNome(b.nome)}</strong>
            <span className="blocked-origin-tag tabular">{origemLabel}</span>
          </span>
          <span className="picker-sigla tabular">{b.sigla}</span>
        </div>
        <div className="picker-item-meta tabular">
          <span>{formatarResumoTurma(b.turmas?.[0])}</span>
          {b.carga_horaria ? <span> · {b.carga_horaria}h</span> : null}
        </div>
        <div className="blocked-req-list">
          {b.motivosBloqueio.map((m, idx) => {
            if (m.tipo === 'prerequisito') {
              return (
                <div
                  key={`${m.codigo}-${idx}`}
                  className="blocked-req-chip is-pre"
                  title={`${m.nome} (${codigoCurto(m.codigo)})`}
                >
                  <span className="brc-tag">Pré-req</span>
                  <span className="brc-text">
                    {abreviarNome(m.nome)}
                    {m.periodo ? ` (${m.periodo}º per.)` : ''}
                  </span>
                </div>
              )
            }
            if (m.tipo === 'corequisito') {
              return (
                <div
                  key={`${m.codigo}-${idx}`}
                  className="blocked-req-chip is-co"
                  title={`${m.nome} (${codigoCurto(m.codigo)}) — ${m.detalhe || 'co-requisito'}`}
                >
                  <span className="brc-tag">Co-req</span>
                  <span className="brc-text">
                    {abreviarNome(m.nome)}
                    {m.detalhe ? ` · ${m.detalhe}` : ''}
                  </span>
                </div>
              )
            }
            return (
              <div key={`${m.codigo}-${idx}`} className="blocked-req-chip is-act">
                <span className="brc-tag">Etapa</span>
                <span className="brc-text">{m.nome}</span>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  // ── ESTADO CARREGADO: CRONOGRAMA + OVERLAY + SELECT BOX ───────────
  const renderSecaoLista = (titulo, lista, subtitulo, key) => {
    const filtrados = lista.filter(filtrarItem)
    if (filtrados.length === 0 && busca.trim()) return null

    return (
      <div className="picker-section" key={key}>
        <div className="picker-section-head">
          <h3>{titulo}</h3>
          <span className="picker-count tabular">{filtrados.length}/{lista.length}</span>
        </div>
        {subtitulo && <p className="picker-section-sub">{subtitulo}</p>}

        {filtrados.length === 0 ? (
          <div className="picker-empty">Nenhuma matéria neste filtro.</div>
        ) : (
          <div className="picker-list">
            {filtrados.flatMap((item) => {
              const isSel = Boolean(selecionadas[item.codigo])
              const isPendingGroup = gruposPendentesSet.has(item.codigo)
              const av = avaliacoesCandidatas[item.codigo]
              const principais = getTurmasPrincipais(item)

              // Quando a matéria tem mais de um grupo ainda não escolhido, mostrar TODOS os grupos em amarelo desmarcados
              if (isPendingGroup) {
                return principais.map((t) => {
                  const groupKey = `${item.codigo}|${t.id}`
                  const isHovered = hoveredGroupKey === groupKey
                  const ts = av?.turmasStatus?.find((x) => x.turma.id === t.id)
                  const groupLabel = t.grupo === 'Única' ? t.origem : t.grupo
                  const profSala = t.encontros
                    .map((e) => [e.sala, e.professor].filter(Boolean).join(' · '))
                    .filter(Boolean)
                    .filter((v, i, arr) => arr.indexOf(v) === i)
                    .join(' / ')

                  return (
                    <div
                      key={groupKey}
                      className={`picker-item is-pending-group ${isHovered ? 'is-hovered-group' : ''}`}
                      onMouseEnter={() => setHoveredGroupKey(groupKey)}
                      onMouseLeave={() => setHoveredGroupKey(null)}
                    >
                      <label className="picker-item-main">
                        <input
                          type="checkbox"
                          checked={false}
                          onChange={() => escolherGrupo(item.codigo, t.id)}
                          aria-label={`Marcar ${item.nome} - ${groupLabel}`}
                        />
                        <div className="picker-item-info">
                          <div className="picker-item-title">
                            <span className="picker-item-title-left">
                              <strong>{abreviarNome(item.nome)}</strong>
                              <span className="picker-group-tag tabular">{groupLabel}</span>
                            </span>
                            <span className="picker-sigla tabular">{item.sigla}</span>
                          </div>
                          <div className="picker-item-meta tabular">
                            <span>{formatarResumoTurma(t)}</span>
                            {profSala ? <span> · {profSala}</span> : null}
                            {item.carga_horaria ? <span> · {item.carga_horaria}h</span> : null}
                          </div>
                          {ts && !ts.livre ? (
                            <div className="picker-status conflict">
                              Conflita com {ts.conflitaCom.map((c) => c.sigla).join(', ')}
                            </div>
                          ) : (
                            <div className="picker-status pending-group">
                              Horário livre — marque para escolher
                            </div>
                          )}
                        </div>
                      </label>
                    </div>
                  )
                })
              }

              const isConfSel = isSel && analise.codigosEmConflito.has(item.codigo)
              const turmaAtual = isSel ? getTurma(item, selecionadas[item.codigo]) : av?.melhorTurma || item.turmas[0]
              const statusLivre = !isSel && av?.status === 'livre'
              const statusConflito = isConfSel || (!isSel && av?.status === 'conflito')

              return [
                <div
                  key={item.codigo}
                  className={`picker-item ${isSel ? 'is-selected' : ''} ${statusLivre ? 'is-free' : ''} ${statusConflito ? 'is-conflict' : ''}`}
                >
                  <label className="picker-item-main">
                    <input
                      type="checkbox"
                      checked={isSel}
                      onChange={() => toggleSelecionarMateria(item.codigo)}
                    />
                    <div className="picker-item-info">
                      <div className="picker-item-title">
                        <strong>{abreviarNome(item.nome)}</strong>
                        <span className="picker-sigla tabular">{item.sigla}</span>
                      </div>
                      <div className="picker-item-meta">
                        <span className="tabular">{formatarResumoTurma(turmaAtual)}</span>
                        {item.carga_horaria ? <span className="tabular"> · {item.carga_horaria}h</span> : null}
                      </div>
                      {!isSel && av?.status === 'conflito' && (
                        <div className="picker-status conflict">
                          Conflita com {av.conflitaCom.map((c) => c.sigla).join(', ')}
                        </div>
                      )}
                      {isConfSel && (
                        <div className="picker-status conflict">
                          Em conflito no horário atual
                        </div>
                      )}
                      {statusLivre && (
                        <div className="picker-status free">Horário livre</div>
                      )}
                    </div>
                  </label>

                  {item.turmas.length > 1 && (
                    <div className="picker-turma-row">
                      <select
                        aria-label={`Turma de ${item.nome}`}
                        value={isSel ? selecionadas[item.codigo] : turmaAtual?.id || ''}
                        onChange={(e) => {
                          if (isSel) {
                            trocarTurma(item.codigo, e.target.value)
                          } else {
                            toggleSelecionarMateria(item.codigo, e.target.value)
                          }
                        }}
                      >
                        {item.turmas.map((t) => {
                          const ts = av?.turmasStatus?.find((x) => x.turma.id === t.id)
                          const tag = ts ? (ts.livre ? '✓ ' : '⚠ ') : ''
                          return (
                            <option key={t.id} value={t.id}>
                              {tag}{t.label} ({formatarResumoTurma(t)})
                            </option>
                          )
                        })}
                      </select>
                    </div>
                  )}
                </div>,
              ]
            })}
          </div>
        )}
      </div>
    )
  }

  return (
    <main className="horarios-shell is-loaded">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        hidden
        onChange={(e) => {
          handleFileSelected(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      {/* Barra única e enxuta de controle */}
      <div className="horarios-toolbar">
        <div className="toolbar-group">
          <label className="toolbar-field">
            <span>Período</span>
            <select
              value={periodoAtual}
              onChange={(e) => handleMudarPeriodo(Number(e.target.value))}
              aria-label="Selecione seu período atual"
            >
              {periodosLista.map((p) => {
                const noPdf = pdfData.periodosNoPdf.includes(p)
                return (
                  <option key={p} value={p}>
                    {p}º{noPdf ? '' : ' *'}
                  </option>
                )
              })}
            </select>
          </label>

          {onAbrirProgresso ? (
            <button
              type="button"
              className="btn btn-sm btn-outline toolbar-progresso-btn"
              onClick={onAbrirProgresso}
              title="Importar histórico PDF, editar aprovadas, pendências e metas de horas"
            >
              Meu Progresso
              {progresso && (
                <span className="toolbar-badge tabular">
                  {progresso.pendentesSet.size > 0
                    ? `${progresso.pendentesSet.size} pend.`
                    : `${progresso.percentualIntegralizacao}%`}
                </span>
              )}
            </button>
          ) : (
            <div className="segmented-sm" role="group" aria-label="Situação acadêmica">
              <button
                type="button"
                className={regular ? 'active' : ''}
                onClick={() => handleMudarRegularidade(true)}
              >
                Regular
              </button>
              <button
                type="button"
                className={!regular ? 'active' : ''}
                onClick={() => handleMudarRegularidade(false)}
              >
                Irregular{!regular && pendentesAnteriores.length > 0 ? ` (${pendentesAnteriores.length})` : ''}
              </button>
            </div>
          )}

          <button
            type="button"
            className="btn-ghost-quiet"
            onClick={() => fileInputRef.current?.click()}
            title={`Arquivo atual: ${nomeArquivo}`}
          >
            Trocar PDF
          </button>
        </div>

        <div className="toolbar-group toolbar-right">
          <div className="horarios-stats tabular">
            <span><strong>{analise.totalDisciplinas}</strong> mat.</span>
            <span className="sep">·</span>
            <span><strong>{analise.totalHorasSemestre}h</strong></span>
          </div>

          <span className={`status-pill ${analise.conflitos.length === 0 ? 'ok' : 'conflict'}`}>
            {analise.conflitos.length === 0
              ? 'Sem conflitos'
              : `⚠ ${analise.paresConflito.length} conflito${analise.paresConflito.length > 1 ? 's' : ''}`}
          </span>

          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => setModalIdealAberto(true)}
            title="Sugerir automaticamente combinações sem conflito baseadas nas suas prioridades e horas faltantes"
          >
            Grade Ideal
          </button>

          <div className="filter-popover-wrap" ref={filtrosRef}>
            <button
              type="button"
              className={`btn btn-sm btn-outline ${menuFiltrosAberto ? 'is-open' : ''}`}
              onClick={() => {
                setMenuExportAberto(false)
                setMenuFiltrosAberto((v) => !v)
              }}
              aria-expanded={menuFiltrosAberto}
              aria-haspopup="dialog"
            >
              Filtros ▾
            </button>

            {menuFiltrosAberto && (
              <div className="horarios-filter-popover" role="dialog" aria-label="Filtros do cronograma">
                <div className="fp-section">
                  <div className="fp-label">Sugestões sobre o horário</div>
                  <div className="segmented-sm fp-seg">
                    <button type="button" className={modoOverlay === 'todas' ? 'active' : ''} onClick={() => setModoOverlay('todas')}>
                      Todas
                    </button>
                    <button type="button" className={modoOverlay === 'livres' ? 'active' : ''} onClick={() => setModoOverlay('livres')}>
                      Só livres ({counts.livres})
                    </button>
                    <button type="button" className={modoOverlay === 'ocultar' ? 'active' : ''} onClick={() => setModoOverlay('ocultar')}>
                      Ocultar
                    </button>
                  </div>
                </div>

                {modoOverlay !== 'ocultar' && (
                  <div className="fp-section">
                    <div className="fp-label">Mostrar categorias</div>
                    <div className="fp-checks">
                      {[
                        ['optativa', 'Optativas'],
                        ['adiantamento', 'Adiantamento'],
                        ['dependencia', 'Pendências'],
                      ].map(([cat, label]) => (
                        <label key={cat} className="fp-check">
                          <input
                            type="checkbox"
                            checked={mostrarCats[cat]}
                            onChange={() => setMostrarCats((prev) => ({ ...prev, [cat]: !prev[cat] }))}
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {temAulaNoite && !temSelecionadaNoite && (
                  <div className="fp-section">
                    <label className="fp-check">
                      <input
                        type="checkbox"
                        checked={mostrarNoite}
                        onChange={() => setMostrarNoite((v) => !v)}
                      />
                      <span>Mostrar turno da noite</span>
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="filter-popover-wrap" ref={exportRef}>
            <button
              type="button"
              className={`btn btn-sm btn-outline ${menuExportAberto ? 'is-open' : ''}`}
              disabled={analise.totalDisciplinas === 0}
              onClick={() => {
                setMenuFiltrosAberto(false)
                setMenuExportAberto((v) => !v)
              }}
              aria-expanded={menuExportAberto}
              aria-haspopup="menu"
            >
              Exportar ▾
            </button>

            {menuExportAberto && (
              <div className="pdf-dropdown" role="menu">
                <button
                  type="button"
                  className="pdf-option"
                  role="menuitem"
                  onClick={() => {
                    setMenuExportAberto(false)
                    handleExportPdf()
                  }}
                >
                  <strong>{exportando ? 'Gerando PDF…' : 'Exportar PDF'}</strong>
                  <span>Baixar cronograma em paisagem (A4)</span>
                </button>
                <button
                  type="button"
                  className="pdf-option"
                  role="menuitem"
                  onClick={() => {
                    setMenuExportAberto(false)
                    handleCopiarPrompt()
                  }}
                >
                  <strong>{promptCopiado ? '✓ Prompt copiado!' : 'Copiar prompt de agenda'}</strong>
                  <span>Para colar em IA (Google Calendar / Outlook)</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className={`btn btn-sm ${painelListaAberto ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setPainelListaAberto((v) => !v)}
          >
            Matérias ({elegibilidade.todasElegiveis.length})
          </button>
        </div>
      </div>

      {/* Faixa de seleção de matérias perdidas (modo irregular) */}
      {!regular && painelIrregularAberto && (
        <section className="irregular-drawer" aria-label="Matérias pendentes de períodos anteriores">
          <div className="irregular-head">
            <div>
              <strong>Quais matérias você perdeu ou ainda não fez antes do {periodoAtual}º período?</strong>
              <p className="hint">
                Ao marcar as pendências, recalculamos automaticamente o que está bloqueado, o que pode adiantar e quais optativas você pode cursar.
              </p>
            </div>
            <div className="irregular-actions">
              {pendentesAnteriores.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => {
                    if (progresso) progresso.limparPendentes()
                    else setPendentesLocal([])
                  }}
                >
                  Limpar pendências
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => setPainelIrregularAberto(false)}
              >
                Concluir
              </button>
            </div>
          </div>

          {materiasAnterioresPorPeriodo.length === 0 ? (
            <p className="hint">Você está no 1º período — não há matérias anteriores.</p>
          ) : (
            <div className="irregular-grid">
              {materiasAnterioresPorPeriodo.map(({ periodo, materias }) => (
                <div key={periodo} className="irregular-col">
                  <div className="irregular-col-title">{periodo}º período</div>
                  <div className="irregular-chips">
                    {materias.map((m) => {
                      const marcada = pendentesAnteriores.includes(m.codigo)
                      const temOferta = Boolean(ofertasByCodigo[m.codigo])
                      return (
                        <button
                          key={m.codigo}
                          type="button"
                          className={`pend-chip ${marcada ? 'active' : ''}`}
                          onClick={() => togglePendente(m.codigo)}
                          title={`${m.nome} (${codigoCurto(m.codigo)})${temOferta ? ' — ofertada neste PDF' : ' — sem turma neste PDF'}`}
                        >
                          <span>{abreviarNome(m.nome)}</span>
                          {temOferta && <span className="pend-dot" aria-label="ofertada no PDF" />}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Toast rápido de conflito */}
      {avisoTemporario && (
        <div className="horarios-toast" role="status" aria-live="polite">
          {avisoTemporario}
        </div>
      )}

      {/* Banner compacto (1 linha) quando há matérias com mais de um grupo */}
      {aguardandoGrupos && (
        <div className="group-choice-banner compact" role="region" aria-label="Escolha de grupos pendentes">
          <span className="group-choice-inline">
            <strong>Grupos em amarelo ({gruposPendentes
              .map((cod) => abreviarNome(elegibilidade.itemsPorCodigo[cod]?.nome || cod))
              .join(', ')})</strong>
            <span className="gcb-sub"> — clique em um dos dois no cronograma para incluir (se não escolher, será ignorado sem gerar conflito).</span>
          </span>
          <button
            type="button"
            className="btn-ghost-quiet gcb-auto"
            onClick={resolverGruposAutomaticamente}
          >
            Escolher automaticamente
          </button>
        </div>
      )}

      {/* Workspace principal: Cronograma + Select Box sob demanda */}
      <div className={`horarios-workspace ${painelListaAberto ? 'has-sidebar' : ''}`}>
        <section className="schedule-pane">
          <div className="schedule-scroll">
            <table className="schedule-table">
              <thead>
                <tr>
                  <th className="time-col-head">Horário</th>
                  {diasVisiveis.map((dia) => (
                    <th key={dia}>{dia}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {horarioRows.map((row) => (
                  <tr
                    key={row.id}
                    className={`schedule-row turno-${row.turno} ${row.breakAfter ? `break-${row.breakAfter}` : ''}`}
                  >
                    <th scope="row" className="time-cell tabular">
                      <span className="slot-code">{row.label}</span>
                      <span className="slot-hours">{row.inicio}–{row.fim}</span>
                    </th>

                    {diasVisiveis.map((dia) => {
                      const key = `${dia}|${row.id}`
                      const dedup = (sourceMap, getKey) => {
                        const seen = new Set()
                        const out = []
                        for (const slotId of row.slots) {
                          for (const item of sourceMap[`${dia}|${slotId}`] || []) {
                            const k = getKey(item)
                            if (seen.has(k)) continue
                            seen.add(k)
                            out.push(item)
                          }
                        }
                        return out
                      }

                      const ocupados = dedup(analise.ocupacaoPorCelula, (e) => `${e.codigo}|${e.turma.id}`)
                      const groupChoices = dedup(gruposPendentesPorCelula, (g) => g.groupKey)
                      const overlays = dedup(overlayPorCelula, (o) => `${o.item.codigo}|${o.turma.id}`)

                      const hasConflict = ocupados.length > 1
                      const hasGroupChoice = groupChoices.length > 0
                      const hasOverlayConflict = overlays.some((o) => o.slotConflito)
                      const hasOverlayFree = overlays.some((o) => !o.slotConflito)

                      let cellTint = ''
                      if (hasConflict) cellTint = 'cell-conflict'
                      else if (hasGroupChoice) cellTint = 'cell-has-group-choice'
                      else if (ocupados.length > 0 && hasOverlayConflict) cellTint = 'cell-has-conflict-overlay'
                      else if (ocupados.length === 0 && hasOverlayFree) cellTint = 'cell-has-free-overlay'

                      return (
                        <td key={key} className={`schedule-cell ${cellTint}`}>
                          <div className="cell-stack">
                            {ocupados.map((entry) => {
                              const cat = entry.categoria || 'periodo_atual'
                              const hasMultipleTurmas = entry.oferta.turmas.length > 1
                              return (
                                <div
                                  key={`${entry.codigo}-${entry.turma.id}`}
                                  className={`sched-card cat-${cat} ${hasConflict ? 'is-conflict' : ''}`}
                                  onMouseEnter={(e) => handleTooltipEnter(e, {
                                    titulo: entry.nome,
                                    sigla: entry.sigla,
                                    codigo: codigoCurto(entry.codigo),
                                    badge: hasConflict ? 'CONFLITO DE HORÁRIO' : CATEGORIA_LABEL[cat] || 'Selecionada',
                                    badgeTone: hasConflict ? 'conflict' : cat,
                                    turma: entry.turma.label,
                                    sala: entry.encontro.sala,
                                    professor: entry.encontro.professor,
                                    horario: `${dia} · ${row.inicio}–${row.fim}`,
                                    extra: hasConflict
                                      ? `Divide este horário com ${ocupados.filter((o) => o.codigo !== entry.codigo).map((o) => o.sigla).join(', ')}.`
                                      : 'Passe o mouse e clique em × para desmarcar.',
                                  })}
                                  onMouseMove={handleTooltipMove}
                                  onMouseLeave={() => setTooltip(null)}
                                >
                                  <div className="sched-card-top">
                                    <span className="sched-card-name">{abreviarNome(entry.nome)}</span>
                                    <div className="sched-card-actions">
                                      {hasMultipleTurmas && (
                                        <button
                                          type="button"
                                          className="sched-turma-btn"
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            ciclarTurma(entry.codigo)
                                          }}
                                          title={`Trocar grupo/turma (${entry.turma.label})`}
                                        >
                                          {entry.turma.grupo === 'Única'
                                            ? entry.turma.origem
                                            : entry.turma.grupo.replace('Grupo ', 'G')}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        className="sched-remove"
                                        onClick={() => toggleSelecionarMateria(entry.codigo)}
                                        aria-label={`Remover ${entry.nome}`}
                                        title="Desmarcar matéria"
                                      >
                                        ×
                                      </button>
                                    </div>
                                  </div>
                                  <div className="sched-card-meta tabular">
                                    <span>{[entry.encontro.sala, entry.encontro.professor].filter(Boolean).join(' · ') || entry.sigla}</span>
                                  </div>
                                </div>
                              )
                            })}

                            {groupChoices.map((gc) => {
                              const isHovered = hoveredGroupKey === gc.groupKey
                              const isSameCourseHovered = hoveredGroupKey && hoveredGroupKey.startsWith(`${gc.item.codigo}|`) && !isHovered
                              const conflictsWithSelected = ocupados.length > 0
                              return (
                                <button
                                  key={gc.groupKey}
                                  type="button"
                                  className={`sched-group-choice ${isHovered ? 'is-hovered-group' : ''} ${isSameCourseHovered ? 'is-dimmed-group' : ''} ${conflictsWithSelected ? 'has-overlap' : ''}`}
                                  onClick={() => escolherGrupo(gc.item.codigo, gc.turma.id)}
                                  onMouseEnter={(e) => {
                                    setHoveredGroupKey(gc.groupKey)
                                    handleTooltipEnter(e, {
                                      titulo: gc.item.nome,
                                      sigla: gc.item.sigla,
                                      codigo: codigoCurto(gc.item.codigo),
                                      badge: `ESCOLHER ${gc.turma.grupo.toUpperCase()}`,
                                      badgeTone: 'group-choice',
                                      turma: gc.turma.label,
                                      sala: gc.encontro.sala,
                                      professor: gc.encontro.professor,
                                      horario: formatarResumoTurma(gc.turma),
                                      extra: conflictsWithSelected
                                        ? `Atenção: este grupo sobrepõe ${ocupados.map((o) => o.sigla).join(', ')}. Ao escolher, o outro grupo será ignorado.`
                                        : 'Clique para escolher este grupo. O outro grupo da mesma matéria será ignorado.',
                                    })
                                  }}
                                  onMouseMove={handleTooltipMove}
                                  onMouseLeave={() => {
                                    setHoveredGroupKey(null)
                                    setTooltip(null)
                                  }}
                                >
                                  <div className="sgc-top">
                                    <span className="sgc-name">{abreviarNome(gc.item.nome)}</span>
                                    <span className="sgc-badge tabular">
                                      {gc.turma.grupo === 'Única' ? gc.turma.origem : gc.turma.grupo}
                                    </span>
                                  </div>
                                  <div className="sgc-meta tabular">
                                    <span>{[gc.encontro.sala, gc.encontro.professor].filter(Boolean).join(' · ') || gc.item.sigla}</span>
                                  </div>
                                </button>
                              )
                            })}

                            {overlays.length > 0 && (
                              <div className="overlay-pills">
                                {overlays.slice(0, 2).map((ov) => (
                                  <button
                                    key={`${ov.item.codigo}-${ov.turma.id}`}
                                    type="button"
                                    className={`overlay-pill ${ov.slotConflito ? 'conflict' : 'free'}`}
                                    onClick={() => toggleSelecionarMateria(ov.item.codigo, ov.turma.id)}
                                    onMouseEnter={(e) => handleTooltipEnter(e, {
                                      titulo: ov.item.nome,
                                      sigla: ov.item.sigla,
                                      codigo: codigoCurto(ov.item.codigo),
                                      badge: ov.slotConflito ? 'Conflito se escolhida' : `${CATEGORIA_LABEL[ov.item.categoria]} · Livre`,
                                      badgeTone: ov.slotConflito ? 'conflict' : 'free',
                                      turma: ov.turma.label,
                                      sala: ov.encontro.sala,
                                      professor: ov.encontro.professor,
                                      horario: `${dia} · ${row.inicio}–${row.fim}`,
                                      extra: ov.slotConflito
                                        ? `Já há aula de ${ov.conflitaCom.join(', ')} neste horário. Clique para adicionar mesmo assim e comparar.`
                                        : 'Clique para adicionar esta matéria ao seu cronograma.',
                                    })}
                                    onMouseMove={handleTooltipMove}
                                    onMouseLeave={() => setTooltip(null)}
                                  >
                                    <span className="pill-sign">{ov.slotConflito ? '!' : '+'}</span>
                                    <span className="pill-name">{abreviarNome(ov.item.nome)}</span>
                                  </button>
                                ))}
                                {overlays.length > 2 && (
                                  <button
                                    type="button"
                                    className="overlay-more tabular"
                                    onClick={() => setPainelListaAberto(true)}
                                    title="Abrir lista de matérias para ver todas"
                                  >
                                    +{overlays.length - 2}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="schedule-footnote">
            <div className="footnote-legend">
              <span className="fn-item"><span className="swatch cat-atual" /> Grade</span>
              {aguardandoGrupos && (
                <span className="fn-item"><span className="swatch cat-group-choice" /> Escolher grupo</span>
              )}
              <span className="fn-item"><span className="swatch cat-free" /> Livre</span>
              <span className="fn-item"><span className="swatch cat-conflict" /> Conflito</span>
            </div>
            <span className="footnote-file">
              {nomeArquivo}
              {pdfData.criadoEm ? ` · ${pdfData.criadoEm}` : ''}
              {pdfData.avisos.length > 0 ? ` · ${pdfData.avisos[0]}` : ''}
            </span>
          </div>
        </section>

        {painelListaAberto && (
          <aside className="picker-pane" aria-label="Seleção de matérias e verificação de conflitos">
            {/* Verificação de conflitos e co-requisitos */}
            {analise.paresConflito.length > 0 && (
              <div className="verify-box danger" role="alert">
                <div className="verify-box-title">
                  <strong>{analise.paresConflito.length} conflito{analise.paresConflito.length > 1 ? 's' : ''} de horário detectado{analise.paresConflito.length > 1 ? 's' : ''}</strong>
                </div>
                {analise.paresConflito.map((par) => (
                  <div key={`${par.a}-${par.b}`} className="verify-conflict-row">
                    <span>
                      <strong>{par.aSigla}</strong> × <strong>{par.bSigla}</strong>{' '}
                      <span className="tabular">({par.ocorrencias.join(', ')})</span>
                    </span>
                    <div className="verify-actions">
                      <button type="button" onClick={() => toggleSelecionarMateria(par.a)}>
                        Tirar {par.aSigla}
                      </button>
                      <button type="button" onClick={() => toggleSelecionarMateria(par.b)}>
                        Tirar {par.bSigla}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {alertasCorequisitoAtivos.length > 0 && (
              <div className="verify-box warn">
                <strong>Atenção a co-requisitos:</strong>
                {alertasCorequisitoAtivos.map((al, i) => (
                  <div key={`${al.codigo}-${al.faltaCodigo}-${i}`} className="verify-coreq-row">
                    <span>
                      {al.sigla} exige <strong>{al.faltaSigla}</strong> ({abreviarNome(al.faltaNome)}) em conjunto.
                    </span>
                    {ofertasByCodigo[al.faltaCodigo] && elegibilidade.itemsPorCodigo[al.faltaCodigo]?.elegivel && (
                      <button type="button" onClick={() => toggleSelecionarMateria(al.faltaCodigo)}>
                        Adicionar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Busca e filtro */}
            <div className="picker-controls">
              <input
                type="search"
                className="picker-search"
                placeholder="Buscar matéria, sigla ou código…"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
              <div className="picker-filters">
                {[
                  ['todas', 'Todas'],
                  ['livres', `Livres (${counts.livres})`],
                  ['selecionadas', `Marcadas (${analise.totalDisciplinas})`],
                  ['conflitos', 'Conflitos'],
                  ...(elegibilidade.bloqueadas.length > 0
                    ? [['travadas', `Travadas (${elegibilidade.bloqueadas.length})`]]
                    : []),
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`toggle-chip ${filtroLista === id ? 'active' : ''}`}
                    onClick={() => setFiltroLista(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="picker-scroll">
              {filtroLista === 'travadas' ? (
                <div className="picker-section">
                  <div className="picker-section-head">
                    <h3>Travadas por pré ou co-requisito</h3>
                    <span className="picker-count tabular">
                      {bloqueadasFiltradas.length}/{elegibilidade.bloqueadas.length}
                    </span>
                  </div>
                  <p className="picker-section-sub">
                    Disciplinas ofertadas neste PDF que você ainda não pode cursar no {periodoAtual}º período.
                  </p>

                  <div className="blocked-subfilters" role="group" aria-label="Filtrar motivo de bloqueio">
                    {[
                      ['todos', `Todas (${countsTravadas.total})`],
                      ['prerequisito', `Pré-requisito (${countsTravadas.pre})`],
                      ['corequisito', `Co-requisito (${countsTravadas.co})`],
                      ...(countsTravadas.atividade > 0
                        ? [['atividade', `Etapa (${countsTravadas.atividade})`]]
                        : []),
                    ].map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        className={`toggle-chip ${filtroMotivoTravada === id ? 'active' : ''}`}
                        onClick={() => setFiltroMotivoTravada(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {bloqueadasFiltradas.length === 0 ? (
                    <div className="picker-empty">Nenhuma matéria travada neste filtro.</div>
                  ) : (
                    <div className="picker-list is-blocked">
                      {bloqueadasFiltradas.map(renderCardBloqueada)}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {renderSecaoLista(
                    `Do seu período (${periodoAtual}º)`,
                    elegibilidade.elegiveisPeriodoAtual,
                    'Desmarcar uma matéria libera o horário para optativas ou adiantamento.',
                    'p-atual',
                  )}

                  {elegibilidade.elegiveisDependencia.length > 0 &&
                    renderSecaoLista(
                      'Pendências ofertadas',
                      elegibilidade.elegiveisDependencia,
                      'Disciplinas de períodos anteriores que você marcou como pendentes.',
                      'p-dep',
                    )}

                  {renderSecaoLista(
                    'Optativas elegíveis',
                    elegibilidade.elegiveisOptativas,
                    'Você cumpre todos os pré-requisitos para estas optativas.',
                    'p-opt',
                  )}

                  {elegibilidade.elegiveisAdiantamento.length > 0 &&
                    renderSecaoLista(
                      'Adiantamento (outros períodos)',
                      elegibilidade.elegiveisAdiantamento,
                      'Obrigatórias de períodos seguintes já liberadas pelos pré-requisitos.',
                      'p-adiant',
                    )}

                  {elegibilidade.bloqueadas.length > 0 && (
                    <div className="picker-section">
                      <button
                        type="button"
                        className="picker-collapse-btn"
                        onClick={() => setMostrarBloqueadas((v) => !v)}
                      >
                        <span>Travadas por pré/co-requisito</span>
                        <span className="tabular">
                          {busca.trim()
                            ? `${bloqueadasPorBusca.length}/${elegibilidade.bloqueadas.length}`
                            : elegibilidade.bloqueadas.length}{' '}
                          {mostrarBloqueadas ? '▾' : '▸'}
                        </span>
                      </button>
                      {mostrarBloqueadas && (
                        <div className="picker-list is-blocked">
                          {bloqueadasPorBusca.length === 0 ? (
                            <div className="picker-empty">Nenhuma matéria travada para esta busca.</div>
                          ) : (
                            bloqueadasPorBusca.map(renderCardBloqueada)
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {progresso && (
        <GradeIdealModal
          aberto={modalIdealAberto}
          onFechar={() => setModalIdealAberto(false)}
          curso={curso}
          grafo={grafo}
          elegibilidade={elegibilidade}
          progresso={progresso}
          onAbrirProgresso={() => {
            setModalIdealAberto(false)
            onAbrirProgresso?.()
          }}
          onAplicar={(novaSelecao) => {
            setSelecionadas(novaSelecao)
            setGruposPendentes([])
            setHoveredGroupKey(null)
            setTooltip(null)
            mostrarAviso('Grade ideal aplicada ao cronograma!')
          }}
        />
      )}

      {/* Tooltip flutuante translúcido (desktop) */}
      {tooltip && (
        <div
          className="floating-tooltip schedule-tooltip"
          style={{ left: tooltip.x, top: tooltip.y }}
          role="tooltip"
        >
          <div className="tt-header">
            <span className={`tt-badge tone-${tooltip.badgeTone}`}>{tooltip.badge}</span>
            <span className="tt-code tabular">{tooltip.codigo}</span>
          </div>
          <div className="tt-title">{tooltip.titulo}</div>
          <div className="tt-meta tabular">
            {tooltip.horario}
            {tooltip.turma && tooltip.turma !== 'Única' ? ` · ${tooltip.turma}` : ''}
          </div>
          {(tooltip.sala || tooltip.professor) && (
            <div className="tt-meta">
              {tooltip.sala ? `Sala ${tooltip.sala}` : ''}
              {tooltip.sala && tooltip.professor ? ' · ' : ''}
              {tooltip.professor || ''}
            </div>
          )}
          {tooltip.extra && <div className="tt-extra">{tooltip.extra}</div>}
        </div>
      )}
    </main>
  )
}
