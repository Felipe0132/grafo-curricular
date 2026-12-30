import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CURSOS, CURSOS_BY_ID, carregarGrafoCurso, getCursoInicial, salvarCursoAtivo } from './data/cursos.js'
import grafoCOM2023Inicial from './data/grafo_COM2023.json'
import { useProgressoAluno } from './hooks/useProgressoAluno.js'
import { simularReprovacao } from './utils/simular.js'
import { exportarGrafoPDF } from './utils/exportPdf.js'
import { abreviarNome, codigoCurto as codigoCurtoBase } from './utils/formatters.js'
import HorariosView from './components/HorariosView.jsx'
import FormaturaView from './components/FormaturaView.jsx'
import MeuProgressoDrawer from './components/MeuProgressoDrawer.jsx'

const RISCO_LABEL = {
  critico: 'Crítico',
  alto: 'Alto',
  moderado: 'Moderado',
  baixo: 'Baixo',
}

const EDGE_COLOR_LIGHT = {
  gap1: '#a62639',
  gap2: '#c45d27',
  gap3: '#b88c2e',
  coMutuo: '#4a5596',
  coUni: '#3b6e8c',
}

const EDGE_COLOR_DARK = {
  gap1: '#de5a6c',
  gap2: '#e07a43',
  gap3: '#d8ae4e',
  coMutuo: '#8b95d6',
  coUni: '#6ba5c9',
}

function LegendArrow({ color, dashed = false, arrow = true }) {
  return (
    <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true" className="legend-svg">
      <line
        x1="2"
        y1="5"
        x2={arrow ? '21' : '26'}
        y2="5"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={dashed ? '4 3.5' : undefined}
      />
      {arrow && (
        <path d="M 18 1.6 L 26.5 5 L 18 8.4 L 20.3 5 Z" fill={color} />
      )}
    </svg>
  )
}

function tipoArestaTexto(edge) {
  if (edge.tipo === 'corequisito') {
    return edge.bidirecional
      ? 'Co-requisito Mútuo (Teoria ↔ Lab)'
      : 'Co-requisito Direcionado'
  }
  return 'Pré-requisito'
}

function explicacaoAresta(edge) {
  if (edge.tipo === 'corequisito' && edge.bidirecional) {
    return 'Par simultâneo no mesmo período. Não gera ciclo no DAG, mas reprovar em apenas uma das duas (ex.: só no Lab) trava a cadeia que exige essa matéria.'
  }
  if (edge.tipo === 'corequisito') {
    return 'Deve ser cursada junto ou após a disciplina de origem. Se a origem atrasar, esta disciplina fica impedida de avançar.'
  }
  if (edge.gap_periodos <= 1) {
    return 'Intervalo crítico (gap = 1): pela oferta par/ímpar, reprovar na origem trava o destino no período seguinte e gera atraso de pelo menos 1 ano (2 semestres).'
  }
  if (edge.gap_periodos === 2) {
    return 'Janela justa (gap = 2): mesma paridade par/ímpar. Permite uma tentativa de recuperação antes de atrasar o fluxo.'
  }
  return `Folga ampla (gap = ${edge.gap_periodos}): permite refazer a origem antes de chegar ao período do destino, sem atrasar imediatamente o curso.`
}

function corDaAresta(edge, palette) {
  if (edge.tipo === 'corequisito') {
    return edge.bidirecional ? palette.coMutuo : palette.coUni
  }
  if (edge.gap_periodos <= 1) return palette.gap1
  if (edge.gap_periodos === 2) return palette.gap2
  return palette.gap3
}

function gerarPathAresta(edge, rectA, rectB, canvasHeight, offsetOut = 0, offsetIn = 0) {
  if (!rectA || !rectB) return { d: '', x1: 0, y1: 0, x2: 0, y2: 0 }

  // Co-requisito mútuo (mesmo período, par Teoria ↔ Lab)
  if (edge.bidirecional && Math.abs(rectA.cx - rectB.cx) < 16) {
    const topo = rectA.cy <= rectB.cy ? rectA : rectB
    const base = rectA.cy <= rectB.cy ? rectB : rectA
    const x = Math.max(topo.right, base.right) + 1
    const y1 = topo.cy + 5
    const y2 = base.cy - 5
    const offset = 13
    return {
      d: `M ${x} ${y1} C ${x + offset} ${y1}, ${x + offset} ${y2}, ${x} ${y2}`,
      x1: x,
      y1,
      x2: x,
      y2,
    }
  }

  // Direcionada no mesmo período (ex.: EDOR -> FOFT, FELE1 -> ACEL)
  if (Math.abs(rectA.cx - rectB.cx) < 16) {
    const x = Math.min(rectA.left, rectB.left) - 1
    const offset = 15
    const y1 = rectA.cy + offsetOut * 0.5
    const y2 = rectB.cy + offsetIn * 0.5
    return {
      d: `M ${x} ${y1} C ${x - offset} ${y1}, ${x - offset} ${y2}, ${x} ${y2}`,
      x1: x,
      y1,
      x2: x,
      y2,
    }
  }

  // Fluxo esquerda -> direita com micro-segmento horizontal (entrada a 0° sem inclinar ponta da seta)
  if (rectA.cx < rectB.cx) {
    const x1 = rectA.right + 1
    const y1 = rectA.cy + offsetOut
    const x2 = rectB.left - 1
    const y2 = rectB.cy + offsetIn
    const leadOut = 6
    const leadIn = 7
    const sx = x1 + leadOut
    const tx = x2 - leadIn
    const dist = Math.max(8, tx - sx)

    // Curva S suave para colunas adjacentes (gap = 1)
    if (edge.gap_periodos <= 1) {
      const dx = dist * 0.5
      return {
        d: `M ${x1} ${y1} L ${sx} ${y1} C ${sx + dx} ${y1}, ${tx - dx} ${y2}, ${tx} ${y2} L ${x2} ${y2}`,
        x1,
        y1,
        x2,
        y2,
      }
    }

    // Arco suave para arestas que pulam colunas (gap >= 2), evitando cruzar reto por cima de outros cards
    const arch = Math.min(44, 14 + (edge.gap_periodos - 1) * 7)
    const midY = (y1 + y2) / 2
    const dir = midY < (canvasHeight || 700) * 0.45 ? -1 : 1
    return {
      d: `M ${x1} ${y1} L ${sx} ${y1} C ${sx + dist * 0.28} ${y1 + dir * arch}, ${tx - dist * 0.28} ${y2 + dir * arch}, ${tx} ${y2} L ${x2} ${y2}`,
      x1,
      y1,
      x2,
      y2,
    }
  }

  // Caso reverso (segurança)
  const x1 = rectA.left - 1
  const y1 = rectA.cy + offsetOut
  const x2 = rectB.right + 1
  const y2 = rectB.cy + offsetIn
  const dist = Math.abs(x1 - x2)
  const dx = Math.max(18, Math.min(dist * 0.45, 140))
  return {
    d: `M ${x1} ${y1} C ${x1 - dx} ${y1}, ${x2 + dx} ${y2}, ${x2} ${y2}`,
    x1,
    y1,
    x2,
    y2,
  }
}

function formatarAtraso(semestres) {
  if (semestres === 0) return '0 semestres'
  if (semestres === 1) return '1 semestre'
  return `${semestres} semestres (${Math.round(semestres / 2)} ano${semestres >= 4 ? 's' : ''})`
}

function badgeGap(gap) {
  if (gap <= 1) return 'gap 1 · 1 ano'
  if (gap === 2) return 'gap 2 · justa'
  return `gap ${gap} · folga`
}

export default function App() {
  const [cursoId, setCursoId] = useState(() => getCursoInicial())
  const curso = CURSOS_BY_ID[cursoId] || CURSOS_BY_ID.computacao
  const [grafo, setGrafo] = useState(() => (getCursoInicial() === 'computacao' ? grafoCOM2023Inicial : null))
  const [carregandoGrafo, setCarregandoGrafo] = useState(false)

  useEffect(() => {
    let ativo = true
    salvarCursoAtivo(cursoId)
    if (!CURSOS_BY_ID[cursoId]?.disponivel) {
      setGrafo(null)
      setCarregandoGrafo(false)
      return
    }
    setCarregandoGrafo(true)
    carregarGrafoCurso(cursoId)
      .then((dados) => {
        if (ativo) setGrafo(dados)
      })
      .finally(() => {
        if (ativo) setCarregandoGrafo(false)
      })
    return () => {
      ativo = false
    }
  }, [cursoId])

  const codigoCurto = useCallback((cod) => codigoCurtoBase(cod, curso), [curso])

  const analises = grafo?.analises || null
  const optativas = grafo?.optativas || []
  const totalPeriodos = grafo?.resumo?.total_periodos || curso.totalPeriodos || 10

  const progresso = useProgressoAluno(curso, grafo)
  const [modalProgressoAberto, setModalProgressoAberto] = useState(false)
  const [gradeAtualSemestre, setGradeAtualSemestre] = useState({ obrigatoriasCodigos: [], horasOptativas: 0 })

  const [moduloAtivo, setModuloAtivo] = useState('horarios')
  const [abaAtiva, setAbaAtiva] = useState('grafo')
  const [abaAnalise, setAbaAnalise] = useState('mais')
  const [tema, setTema] = useState(() => {
    try {
      return localStorage.getItem('com2023-tema') === 'dark' ? 'dark' : 'light'
    } catch {
      return 'light'
    }
  })
  const [modalAjudaAberto, setModalAjudaAberto] = useState(false)
  const [exportandoPdf, setExportandoPdf] = useState(false)
  const [menuPdfAberto, setMenuPdfAberto] = useState(false)
  const [selectedCode, setSelectedCode] = useState(null)
  const [hoveredCode, setHoveredCode] = useState(null)
  const [hoveredEdgeId, setHoveredEdgeId] = useState(null)
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 })
  const [mostrarTodas, setMostrarTodas] = useState(true)

  const [modoSimulacao, setModoSimulacao] = useState(false)
  const [reprovadas, setReprovadas] = useState([])

  // Limpa seleções de grafo quando troca de curso
  const handleTrocarCurso = useCallback((novoCursoId) => {
    setCursoId(novoCursoId)
    setSelectedCode(null)
    setHoveredCode(null)
    setHoveredEdgeId(null)
    setReprovadas([])
    setModoSimulacao(false)
    setGradeAtualSemestre({ obrigatoriasCodigos: [], horasOptativas: 0 })
  }, [])

  const [buscaOpt, setBuscaOpt] = useState('')
  const [filtroOpt, setFiltroOpt] = useState('todas')
  const [ordemOpt, setOrdemOpt] = useState('codigo')

  const canvasRef = useRef(null)
  const cardRefs = useRef({})
  const periodRefs = useRef({})
  const pdfMenuRef = useRef(null)
  const [layoutMedido, setLayoutMedido] = useState({ width: 0, height: 0, rects: {} })

  useEffect(() => {
    if (!menuPdfAberto) return
    const onOutsideClick = (e) => {
      if (pdfMenuRef.current && !pdfMenuRef.current.contains(e.target)) {
        setMenuPdfAberto(false)
      }
    }
    document.addEventListener('mousedown', onOutsideClick)
    return () => document.removeEventListener('mousedown', onOutsideClick)
  }, [menuPdfAberto])

  useEffect(() => {
    document.documentElement.dataset.theme = tema
    try {
      localStorage.setItem('com2023-tema', tema)
    } catch {
      // ignora restrição de storage
    }
  }, [tema])

  const edgeColors = tema === 'dark' ? EDGE_COLOR_DARK : EDGE_COLOR_LIGHT

  // Atalho Escape para fechar modal, limpar seleção ou sair da simulação
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (menuPdfAberto) {
          setMenuPdfAberto(false)
        } else if (modalProgressoAberto) {
          setModalProgressoAberto(false)
        } else if (modalAjudaAberto) {
          setModalAjudaAberto(false)
        } else if (modoSimulacao) {
          setModoSimulacao(false)
          setReprovadas([])
        } else {
          setSelectedCode(null)
          setHoveredCode(null)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [modoSimulacao, modalAjudaAberto, modalProgressoAberto, menuPdfAberto])

  // Simulação executada localmente no navegador sobre o grafo estático
  const simulacao = useMemo(
    () => (grafo && modoSimulacao && reprovadas.length > 0 ? simularReprovacao(grafo, reprovadas) : null),
    [grafo, modoSimulacao, reprovadas],
  )

  const nodesByCode = useMemo(() => {
    const map = {}
    if (!grafo) return map
    for (const n of grafo.nodes) map[n.codigo] = n
    return map
  }, [grafo])

  const nodesPorPeriodo = useMemo(() => {
    const map = {}
    if (!grafo) return map

    // Semente do 1º período: usa lista configurada do curso ou ordenação automática por criticidade + pares Teoria ↔ Lab
    const SEED_P1 = Array.isArray(curso?.seedP1) ? curso.seedP1 : []

    const pos = {}
    const periodosOrdenados = [...grafo.periodos].sort((a, b) => a.periodo - b.periodo)

    for (const p of periodosOrdenados) {
      const lista = p.codigos.map((c) => nodesByCode[c]).filter(Boolean)

      if (p.periodo === 1) {
        if (SEED_P1.length > 0) {
          const seedIndex = (c) => {
            const idx = SEED_P1.indexOf(c)
            return idx === -1 ? 999 : idx
          }
          const ordenados = [...lista].sort(
            (a, b) => seedIndex(a.codigo) - seedIndex(b.codigo) || a.codigo.localeCompare(b.codigo),
          )
          map[p.periodo] = ordenados
          ordenados.forEach((n, i) => {
            pos[n.codigo] = i
          })
          continue
        }

        // Ordenação automática para novos cursos (agrupando pares Teoria ↔ Lab e ordenando por score de criticidade)
        const codsP1 = new Set(lista.map((n) => n.codigo))
        const usadosP1 = new Set()
        const gruposP1 = []
        for (const node of [...lista].sort((a, b) => (b.metricas?.score_criticidade || 0) - (a.metricas?.score_criticidade || 0))) {
          if (usadosP1.has(node.codigo)) continue
          const parc = node.corequisitos_mutuos
            .map((m) => nodesByCode[m.codigo])
            .find((m) => m && codsP1.has(m.codigo) && !usadosP1.has(m.codigo))
          if (parc) {
            usadosP1.add(node.codigo)
            usadosP1.add(parc.codigo)
            gruposP1.push(node.eh_laboratorio && !parc.eh_laboratorio ? [parc, node] : [node, parc])
          } else {
            usadosP1.add(node.codigo)
            gruposP1.push([node])
          }
        }
        const ordenados = gruposP1.flat()
        map[p.periodo] = ordenados
        ordenados.forEach((n, i) => {
          pos[n.codigo] = i
        })
        continue
      }

      // Agrupa pares co-requisitos mútuos (Teoria imediatamente acima do Lab)
      const codigosNoPeriodo = new Set(lista.map((n) => n.codigo))
      const usados = new Set()
      const unidades = []

      for (const node of lista) {
        if (usados.has(node.codigo)) continue
        const parceiro = node.corequisitos_mutuos
          .map((m) => nodesByCode[m.codigo])
          .find((m) => m && codigosNoPeriodo.has(m.codigo) && !usados.has(m.codigo))

        if (parceiro) {
          usados.add(node.codigo)
          usados.add(parceiro.codigo)
          const dupla =
            node.eh_laboratorio && !parceiro.eh_laboratorio
              ? [parceiro, node]
              : [node, parceiro]
          unidades.push(dupla)
        } else {
          usados.add(node.codigo)
          unidades.push([node])
        }
      }

      // Ordenação Baricêntrica (estilo Sugiyama): cada unidade alinha com a média dos seus pais
      const unidadesComScore = unidades.map((dupla) => {
        const paisPos = []
        for (const n of dupla) {
          for (const pai of n.pais) {
            if (pos[pai.codigo] !== undefined) {
              paisPos.push(pos[pai.codigo])
            }
          }
        }
        const baricentro =
          paisPos.length > 0
            ? paisPos.reduce((acc, v) => acc + v, 0) / paisPos.length
            : 999
        const minPai = paisPos.length > 0 ? Math.min(...paisPos) : 999
        return { dupla, baricentro, minPai, chave: dupla[0].codigo }
      })

      unidadesComScore.sort(
        (a, b) =>
          a.baricentro - b.baricentro ||
          a.minPai - b.minPai ||
          a.chave.localeCompare(b.chave),
      )

      const ordenados = unidadesComScore.flatMap((u) => u.dupla)
      map[p.periodo] = ordenados
      ordenados.forEach((n, i) => {
        pos[n.codigo] = i
      })
    }

    return map
  }, [grafo, nodesByCode, curso?.seedP1])

  const medirPosicoes = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || !grafo) return
    const cRect = canvas.getBoundingClientRect()
    if (cRect.width === 0 || cRect.height === 0) return

    const rects = {}
    for (const n of grafo.nodes) {
      const el = cardRefs.current[n.codigo]
      if (!el) continue
      const r = el.getBoundingClientRect()
      const left = r.left - cRect.left
      const top = r.top - cRect.top
      rects[n.codigo] = {
        left,
        right: left + r.width,
        top,
        bottom: top + r.height,
        cx: left + r.width / 2,
        cy: top + r.height / 2,
      }
    }
    setLayoutMedido({
      width: canvas.scrollWidth,
      height: canvas.scrollHeight,
      rects,
    })
  }, [grafo])

  useLayoutEffect(() => {
    if (moduloAtivo !== 'correlacoes' || abaAtiva !== 'grafo' || !grafo) return
    medirPosicoes()
    const rafId = requestAnimationFrame(medirPosicoes)

    const canvas = canvasRef.current
    let ro
    if (canvas && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => medirPosicoes())
      ro.observe(canvas)
    }
    window.addEventListener('resize', medirPosicoes)
    return () => {
      cancelAnimationFrame(rafId)
      ro?.disconnect()
      window.removeEventListener('resize', medirPosicoes)
    }
  }, [moduloAtivo, abaAtiva, grafo, modoSimulacao, simulacao, selectedCode, reprovadas.length, medirPosicoes])

  const atualizarTooltipPos = useCallback((e) => {
    const maxW = 292
    const maxH = 220
    const x = Math.max(10, Math.min(e.clientX + 18, window.innerWidth - maxW))
    const y = Math.max(10, Math.min(e.clientY + 18, window.innerHeight - maxH))
    setTooltipPos({ x, y })
  }, [])

  const portOffsets = useMemo(() => {
    const outMap = {}
    const inMap = {}
    if (!grafo || Object.keys(layoutMedido.rects).length === 0) {
      return { outMap, inMap }
    }

    const outGroups = {}
    const inGroups = {}
    for (const e of grafo.edges) {
      if (e.bidirecional) continue
      if (!layoutMedido.rects[e.source] || !layoutMedido.rects[e.target]) continue
      if (!outGroups[e.source]) outGroups[e.source] = []
      outGroups[e.source].push(e)
      if (!inGroups[e.target]) inGroups[e.target] = []
      inGroups[e.target].push(e)
    }

    const assign = (groups, isOut, targetMap) => {
      for (const lista of Object.values(groups)) {
        if (lista.length <= 1) continue
        lista.sort((a, b) => {
          const ra = layoutMedido.rects[isOut ? a.target : a.source]
          const rb = layoutMedido.rects[isOut ? b.target : b.source]
          return (ra?.cy || 0) - (rb?.cy || 0)
        })
        const span = Math.min(16, (lista.length - 1) * 4.5)
        lista.forEach((e, idx) => {
          const frac = idx / (lista.length - 1) - 0.5
          targetMap[e.id] = Math.max(-8, Math.min(8, frac * span))
        })
      }
    }

    assign(outGroups, true, outMap)
    assign(inGroups, false, inMap)
    return { outMap, inMap }
  }, [grafo, layoutMedido.rects])

  const edgesById = useMemo(() => {
    const map = {}
    if (!grafo) return map
    for (const e of grafo.edges) map[e.id] = e
    return map
  }, [grafo])

  const hoveredEdge = hoveredEdgeId ? edgesById[hoveredEdgeId] : null
  const activeCode = !modoSimulacao ? hoveredCode || selectedCode : null

  const destaque = useMemo(() => {
    const paisSet = new Set()
    const diretosSet = new Set()
    const indiretosSet = new Set()
    const mutuosSet = new Set()
    const parceirasAprovadasSet = new Set()
    const reprovSet = new Set(reprovadas)

    if (hoveredEdge) {
      if (hoveredEdge.bidirecional) {
        mutuosSet.add(hoveredEdge.source)
        mutuosSet.add(hoveredEdge.target)
      } else {
        paisSet.add(hoveredEdge.source)
        diretosSet.add(hoveredEdge.target)
      }
      return {
        ativo: true,
        paisSet,
        diretosSet,
        indiretosSet,
        mutuosSet,
        parceirasAprovadasSet,
        reprovSet: new Set(),
      }
    }

    if (modoSimulacao && simulacao) {
      for (const x of simulacao.bloqueadas_diretas) diretosSet.add(x.codigo)
      for (const x of simulacao.bloqueadas_indiretas) indiretosSet.add(x.codigo)
      for (const al of simulacao.pares_corequisito_alerta || []) {
        if (!reprovSet.has(al.parceira)) parceirasAprovadasSet.add(al.parceira)
      }
      return {
        ativo: reprovSet.size > 0,
        paisSet,
        diretosSet,
        indiretosSet,
        mutuosSet,
        parceirasAprovadasSet,
        reprovSet,
      }
    }

    if (activeCode && nodesByCode[activeCode]) {
      const node = nodesByCode[activeCode]
      for (const p of node.pais) paisSet.add(p.codigo)
      for (const f of node.filhos) diretosSet.add(f.codigo)
      for (const d of node.descendentes) {
        if (!diretosSet.has(d)) indiretosSet.add(d)
      }
      for (const m of node.corequisitos_mutuos) mutuosSet.add(m.codigo)
      return {
        ativo: true,
        paisSet,
        diretosSet,
        indiretosSet,
        mutuosSet,
        parceirasAprovadasSet,
        reprovSet: new Set(),
      }
    }

    return {
      ativo: false,
      paisSet,
      diretosSet,
      indiretosSet,
      mutuosSet,
      parceirasAprovadasSet,
      reprovSet: new Set(),
    }
  }, [hoveredEdge, modoSimulacao, simulacao, reprovadas, activeCode, nodesByCode])

  const classeDoNo = (codigo) => {
    const n = nodesByCode[codigo]
    const classes = ['course-card', `risco-${n?.metricas.nivel_risco || 'baixo'}`]
    if (!destaque.ativo) return classes.join(' ')

    if (hoveredEdge) {
      if (destaque.mutuosSet.has(codigo)) classes.push('state-mutual')
      else if (destaque.paisSet.has(codigo)) classes.push('state-parent')
      else if (destaque.diretosSet.has(codigo)) classes.push('state-child')
      else classes.push('state-dimmed')
      return classes.join(' ')
    }

    if (modoSimulacao) {
      if (destaque.reprovSet.has(codigo)) classes.push('state-failed')
      else if (destaque.parceirasAprovadasSet.has(codigo)) classes.push('state-partner-pass')
      else if (destaque.diretosSet.has(codigo)) classes.push('state-child')
      else if (destaque.indiretosSet.has(codigo)) classes.push('state-descendant')
      else classes.push('state-dimmed')
      return classes.join(' ')
    }

    if (codigo === activeCode) classes.push('state-selected')
    else if (destaque.paisSet.has(codigo)) classes.push('state-parent')
    else if (destaque.mutuosSet.has(codigo)) classes.push('state-mutual')
    else if (destaque.diretosSet.has(codigo)) classes.push('state-child')
    else if (destaque.indiretosSet.has(codigo)) classes.push('state-descendant')
    else classes.push('state-dimmed')
    return classes.join(' ')
  }

  const arestaEmDestaque = (edge) => {
    if (hoveredEdgeId) return edge.id === hoveredEdgeId
    if (!destaque.ativo) return false
    if (modoSimulacao) {
      if (edge.bidirecional) {
        return (
          (destaque.reprovSet.has(edge.source) && destaque.parceirasAprovadasSet.has(edge.target)) ||
          (destaque.reprovSet.has(edge.target) && destaque.parceirasAprovadasSet.has(edge.source))
        )
      }
      const sFailed = destaque.reprovSet.has(edge.source)
      const sBlocked = destaque.diretosSet.has(edge.source) || destaque.indiretosSet.has(edge.source)
      const tBlocked = destaque.diretosSet.has(edge.target) || destaque.indiretosSet.has(edge.target)
      return (sFailed && tBlocked) || (sBlocked && tBlocked)
    }

    if (edge.source === activeCode || edge.target === activeCode) return true
    const inSub = (c) => destaque.diretosSet.has(c) || destaque.indiretosSet.has(c)
    if (!edge.bidirecional && inSub(edge.source) && inSub(edge.target)) return true
    return false
  }

  const relacaoComSelecionada = useMemo(() => {
    if (!selectedCode || !hoveredCode || selectedCode === hoveredCode || !grafo) return null
    const selNode = nodesByCode[selectedCode]
    const hovNode = nodesByCode[hoveredCode]
    if (!selNode || !hovNode) return null

    const mutuo = selNode.corequisitos_mutuos.find((m) => m.codigo === hoveredCode)
    if (mutuo) {
      return {
        tipo: 'mutual',
        texto: `Par co-requisito mútuo (Teoria ↔ Lab) com ${codigoCurto(selectedCode)} — reprovar em uma delas trava o fluxo dependente.`,
      }
    }

    const comoFilho = selNode.filhos.find((f) => f.codigo === hoveredCode)
    if (comoFilho) {
      return {
        tipo: 'child',
        texto: `${codigoCurto(selectedCode)} é ${comoFilho.tipo === 'corequisito' ? 'co-requisito' : 'pré-requisito'} direto desta matéria (${badgeGap(comoFilho.gap_periodos)}).`,
      }
    }

    const comoPai = selNode.pais.find((p) => p.codigo === hoveredCode)
    if (comoPai) {
      return {
        tipo: 'parent',
        texto: `Esta matéria é ${comoPai.tipo === 'corequisito' ? 'co-requisito' : 'pré-requisito'} direto de ${codigoCurto(selectedCode)} (${badgeGap(comoPai.gap_periodos)}).`,
      }
    }

    if (selNode.descendentes.includes(hoveredCode)) {
      return {
        tipo: 'desc',
        texto: `Bloqueada indiretamente em cascata por ${codigoCurto(selectedCode)}.`,
      }
    }

    if (hovNode.descendentes.includes(selectedCode)) {
      return {
        tipo: 'parent',
        texto: `É requisito indireto (ancestral) de ${codigoCurto(selectedCode)}.`,
      }
    }

    return null
  }, [selectedCode, hoveredCode, grafo, nodesByCode])

  const handleCardClick = (codigo) => {
    if (modoSimulacao) {
      setReprovadas((prev) =>
        prev.includes(codigo) ? prev.filter((c) => c !== codigo) : [...prev, codigo],
      )
      return
    }
    setSelectedCode((prev) => (prev === codigo ? null : codigo))
  }

  const iniciarSimulacaoCom = (codigo) => {
    setModuloAtivo('correlacoes')
    setAbaAtiva('grafo')
    setModoSimulacao(true)
    setSelectedCode(null)
    setHoveredCode(null)
    setReprovadas([codigo])
  }

  const irParaObrigatoria = (codigo) => {
    if (!nodesByCode[codigo]) return
    setModuloAtivo('correlacoes')
    setAbaAtiva('grafo')
    setModoSimulacao(false)
    setSelectedCode(codigo)
  }

  const optativasFiltradas = useMemo(() => {
    const termo = buscaOpt.trim().toLowerCase()
    const lista = optativas.filter((opt) => {
      if (filtroOpt === 'com_req' && !opt.tem_requisitos) return false
      if (filtroOpt === 'sem_req' && opt.tem_requisitos) return false
      if (!termo) return true
      if (opt.codigo.toLowerCase().includes(termo) || opt.nome.toLowerCase().includes(termo)) {
        return true
      }
      const reqs = [...opt.prerequisitos, ...opt.corequisitos]
      return reqs.some(
        (r) =>
          (r.codigo || '').toLowerCase().includes(termo) ||
          (r.nome || '').toLowerCase().includes(termo),
      )
    })

    if (ordemOpt === 'periodo') {
      return [...lista].sort(
        (a, b) => a.periodo_minimo_recomendado - b.periodo_minimo_recomendado || a.codigo.localeCompare(b.codigo),
      )
    }
    if (ordemOpt === 'carga') {
      return [...lista].sort((a, b) => (b.carga_horaria || 0) - (a.carga_horaria || 0) || a.codigo.localeCompare(b.codigo))
    }
    return [...lista].sort((a, b) => a.codigo.localeCompare(b.codigo))
  }, [optativas, buscaOpt, filtroOpt, ordemOpt])

  const selectedNode = selectedCode ? nodesByCode[selectedCode] : null
  const inspecionado = !modoSimulacao ? selectedNode : null

  const handleExportarPdf = useCallback(async (orientacao = 'horizontal') => {
    if (exportandoPdf || !grafo) return
    setMenuPdfAberto(false)
    setExportandoPdf(true)
    try {
      await exportarGrafoPDF({ grafo, nodesPorPeriodo, abreviarNome, codigoCurto, orientacao, curso })
    } catch (err) {
      console.error('Erro ao gerar PDF:', err)
      window.alert('Não foi possível gerar o PDF agora. Tente novamente.')
    } finally {
      setExportandoPdf(false)
    }
  }, [exportandoPdf, grafo, nodesPorPeriodo, codigoCurto, curso])

  return (
    <div
      className={`app-shell ${grafo && moduloAtivo === 'correlacoes' && abaAtiva === 'grafo' ? 'is-grafo' : ''}`}
      data-modulo={moduloAtivo}
    >
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <span className="brand-badge">{curso.sigla}</span>
            <select
              className="course-select"
              aria-label="Selecionar curso"
              value={cursoId}
              onChange={(e) => handleTrocarCurso(e.target.value)}
            >
              {CURSOS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nomeCurto}{c.disponivel ? '' : ' (em breve)'}
                </option>
              ))}
            </select>
          </div>
        </div>

        <nav className="module-switcher" aria-label="Alternar entre Horário de Aulas, Grade Curricular e Formatura">
          <button
            type="button"
            className={`module-btn ${moduloAtivo === 'horarios' ? 'active' : ''}`}
            aria-pressed={moduloAtivo === 'horarios'}
            onClick={() => {
              setModuloAtivo('horarios')
              setModalAjudaAberto(false)
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="17" rx="2" />
              <line x1="3" y1="9" x2="21" y2="9" />
              <line x1="9" y1="9" x2="9" y2="21" />
              <line x1="15" y1="9" x2="15" y2="21" />
            </svg>
            <span>Horário</span>
          </button>
          <button
            type="button"
            className={`module-btn ${moduloAtivo === 'correlacoes' ? 'active' : ''}`}
            aria-pressed={moduloAtivo === 'correlacoes'}
            onClick={() => setModuloAtivo('correlacoes')}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="5" cy="12" r="2.5" />
              <circle cx="19" cy="6" r="2.5" />
              <circle cx="19" cy="18" r="2.5" />
              <line x1="7.3" y1="10.9" x2="16.7" y2="7.1" />
              <line x1="7.3" y1="13.1" x2="16.7" y2="16.9" />
            </svg>
            <span>Grade</span>
          </button>
          <button
            type="button"
            className={`module-btn ${moduloAtivo === 'formatura' ? 'active' : ''}`}
            aria-pressed={moduloAtivo === 'formatura'}
            onClick={() => setModuloAtivo('formatura')}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 10L12 5 2 10l10 5 10-5z" />
              <path d="M6 12v5c3 3 9 3 12 0v-5" />
            </svg>
            <span>Formatura</span>
          </button>
        </nav>

        <div className="topbar-right">
          <button
            type="button"
            className="icon-circle-btn"
            onClick={() => setTema((t) => (t === 'light' ? 'dark' : 'light'))}
            title={tema === 'light' ? 'Ativar tema escuro' : 'Ativar tema claro'}
            aria-label={tema === 'light' ? 'Ativar tema escuro' : 'Ativar tema claro'}
          >
            {tema === 'light' ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            )}
          </button>

          {moduloAtivo === 'correlacoes' && (
            <button
              type="button"
              className="icon-circle-btn"
              onClick={() => setModalAjudaAberto(true)}
              title="Metodologia, pesos e dicas"
              aria-label="Como funcionam os pesos e métricas"
            >
              ?
            </button>
          )}
        </div>
      </header>

      {carregandoGrafo && (
        <main className="loading-state" aria-live="polite">
          <div className="spinner" />
          <p className="hint">Carregando matriz curricular de {curso.nome}…</p>
        </main>
      )}

      {!grafo && !carregandoGrafo && (
        <main className="curso-pendente-shell">
          <div className="curso-pendente-card">
            <span className="section-eyebrow">{curso.campus} · {curso.totalPeriodos} períodos · {curso.turnoPadrao === 'noturno' ? 'Noturno' : 'Diurno'}</span>
            <h2>{curso.nome} — matriz curricular ainda não enviada</h2>
            <p className="hint">
              A arquitetura multi-curso e o filtro de PDF (padrão 2027.1, incluindo páginas <code>{curso.sigla}</code>) já estão prontos!
              Para ativar o grafo, a previsão de formatura e o montador de grade ideal de <strong>{curso.nome}</strong>,
              extraia a matriz do SIGAA usando o script do README e salve em <code>{curso.arquivoDatasetEsperado}</code>, depois rode:
            </p>
            <pre className="cmd-preview"><code>python3 scripts/gerar_grafo.py --all</code></pre>
            <div className="curso-pendente-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleTrocarCurso('computacao')}
              >
                Voltar para Eng. de Computação
              </button>
              {curso.horariosOficiais?.paginaUrl && (
                <a
                  className="btn btn-outline"
                  href={curso.horariosOficiais.paginaUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Página de horários do curso ↗
                </a>
              )}
            </div>
          </div>
        </main>
      )}

      {grafo && moduloAtivo === 'correlacoes' && (
        <div className={`module-subbar ${abaAtiva === 'grafo' ? 'has-actions' : 'no-actions'}`}>
          <nav className="subbar-tabs" aria-label="Seções de Grade">
            <button
              type="button"
              className={`subbar-tab ${abaAtiva === 'grafo' ? 'active' : ''}`}
              onClick={() => setAbaAtiva('grafo')}
            >
              Grade &amp; Grafo (1º–{totalPeriodos}º)
            </button>
            <button
              type="button"
              className={`subbar-tab ${abaAtiva === 'optativas' ? 'active' : ''}`}
              onClick={() => setAbaAtiva('optativas')}
            >
              Optativas ({grafo.resumo.total_optativas})
            </button>
            <button
              type="button"
              className={`subbar-tab ${abaAtiva === 'analises' ? 'active' : ''}`}
              onClick={() => setAbaAtiva('analises')}
            >
              Análises
            </button>
          </nav>

          <div className="subbar-right">
            <div className="mini-kpis">
              <span className="mini-kpi">
                <strong>{grafo.resumo.total_obrigatorias}</strong> obrig.
              </span>
              <span className="mini-kpi">
                cadeia máx <strong>{grafo.resumo.maior_cadeia_periodos}</strong>
              </span>
            </div>

            {abaAtiva === 'grafo' && (
              <div className="subbar-actions">
                <div className="pdf-menu-wrap" ref={pdfMenuRef}>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline subbar-pdf-btn"
                    onClick={() => setMenuPdfAberto((v) => !v)}
                    disabled={exportandoPdf}
                    title="Escolher posição das matérias e baixar PDF (1 página paisagem)"
                    aria-label="Salvar grade em PDF"
                    aria-expanded={menuPdfAberto}
                    aria-haspopup="menu"
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    <span className="btn-pdf-label">{exportandoPdf ? 'Gerando…' : 'Salvar PDF ▾'}</span>
                  </button>

                  {menuPdfAberto && (
                    <div className="pdf-dropdown" role="menu">
                      <div className="pdf-dropdown-title">Posição das matérias no PDF</div>
                      <button
                        type="button"
                        className="pdf-option"
                        role="menuitem"
                        onClick={() => handleExportarPdf('horizontal')}
                      >
                        <strong>Horizontal</strong>
                        <span>Períodos em linhas (1º no topo → 10º embaixo)</span>
                      </button>
                      <button
                        type="button"
                        className="pdf-option"
                        role="menuitem"
                        onClick={() => handleExportarPdf('vertical')}
                      >
                        <strong>Vertical</strong>
                        <span>Períodos em colunas (1º à esquerda → 10º à direita)</span>
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className={`btn btn-sm ${modoSimulacao ? 'btn-danger' : 'btn-primary'}`}
                  onClick={() => {
                    setAbaAtiva('grafo')
                    setModoSimulacao((v) => !v)
                    setSelectedCode(null)
                    setHoveredCode(null)
                    if (modoSimulacao) setReprovadas([])
                  }}
                >
                  {modoSimulacao ? '✕ Sair da Simulação' : 'Simular Reprovação'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {grafo && moduloAtivo === 'correlacoes' && abaAtiva === 'grafo' && (
        <main className="grafo-shell">
          <div className="legend-strip">
            <div className="legend-spacer" aria-hidden="true" />
            <div className="legend-items">
              <span className="legend-item" title="Pré-requisito imediato (atraso de 1 ano pela oferta par/ímpar)">
                <LegendArrow color={edgeColors.gap1} />
                Crítico · gap 1
              </span>
              <span className="legend-item" title="Pré-requisito com janela justa (mesma paridade)">
                <LegendArrow color={edgeColors.gap2} />
                Alto · gap 2
              </span>
              <span className="legend-item" title="Pré-requisito com folga de 3+ períodos">
                <LegendArrow color={edgeColors.gap3} />
                Moderado · gap 3+
              </span>
              <span className="legend-item" title="Risco baixo / matéria terminal">
                <span className="dot risco-bg-baixo" />
                Baixo
              </span>
              <span className="legend-item" title="Linha tracejada índigo sem seta: par simultâneo Teoria ↔ Lab">
                <LegendArrow color={edgeColors.coMutuo} dashed arrow={false} />
                Co-req (Teoria ↔ Lab)
              </span>
            </div>

            <div className="strip-controls">
              <button
                className={`toggle-chip ${mostrarTodas ? 'active' : ''}`}
                onClick={() => setMostrarTodas((v) => !v)}
              >
                {mostrarTodas ? 'Arestas: Sempre' : 'Arestas: Foco'}
              </button>
              {(selectedCode || reprovadas.length > 0) && (
                <button
                  className="toggle-chip ghost"
                  onClick={() => {
                    setSelectedCode(null)
                    setHoveredCode(null)
                    setReprovadas([])
                  }}
                >
                  Limpar
                </button>
              )}
            </div>
          </div>

          <div className="workspace">
            <section className="graph-pane">
              {modoSimulacao && (
                <div className="sim-strip" aria-live="polite">
                  <div className="sim-strip-left">
                    <strong>Simulação:</strong>
                    {reprovadas.length === 0 ? (
                      <span className="sim-hint">
                        Clique em qualquer matéria (ou só em um <em>Lab</em>) para medir o efeito cascata.
                      </span>
                    ) : (
                      <div className="sim-chips">
                        {reprovadas.map((c) => (
                          <button
                            key={c}
                            className="chip chip-failed"
                            onClick={() => setReprovadas((prev) => prev.filter((x) => x !== c))}
                          >
                            {codigoCurto(c)} ✕
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {simulacao && reprovadas.length > 0 && (
                    <div className="sim-strip-stats">
                      <span className="sim-metric danger">
                        <strong>{simulacao.bloqueadas_total.length}</strong> bloq. ({simulacao.bloqueadas_diretas.length} dir. / {simulacao.bloqueadas_indiretas.length} ind.)
                      </span>
                      <span className="sim-metric warning">
                        atraso: <strong>{formatarAtraso(simulacao.atraso_estimado_semestres)}</strong>
                      </span>
                      {simulacao.pares_corequisito_alerta?.length > 0 && (
                        <span className="sim-metric mutual" title={simulacao.pares_corequisito_alerta[0].mensagem}>
                          ⚠ {simulacao.pares_corequisito_alerta[0].parceira} passada, mas {simulacao.pares_corequisito_alerta[0].reprovada} trava o fluxo
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="grade-scroll">
                <div className="grade-canvas" ref={canvasRef}>
                  <svg
                    className="edges-layer"
                    width={layoutMedido.width}
                    height={layoutMedido.height}
                    aria-hidden="true"
                  >
                    <defs>
                      <filter id="edge-glow" x="-20%" y="-20%" width="140%" height="140%">
                        <feGaussianBlur stdDeviation="1.6" result="blur" />
                        <feMerge>
                          <feMergeNode in="blur" />
                          <feMergeNode in="SourceGraphic" />
                        </feMerge>
                      </filter>
                      {Object.entries(edgeColors).map(([chave, cor]) => (
                        <marker
                          key={chave}
                          id={`arrow-${chave}`}
                          viewBox="0 0 12 12"
                          refX="10.2"
                          refY="6"
                          markerWidth="9"
                          markerHeight="9"
                          markerUnits="userSpaceOnUse"
                          orient="auto-start-reverse"
                        >
                          <path d="M 1.5 2.2 L 10.5 6 L 1.5 9.8 L 3.8 6 Z" fill={cor} />
                        </marker>
                      ))}
                    </defs>

                    {grafo.edges
                      .map((edge) => {
                        const rectA = layoutMedido.rects[edge.source]
                        const rectB = layoutMedido.rects[edge.target]
                        if (!rectA || !rectB) return null
                        const highlighted = arestaEmDestaque(edge)
                        const visivel = highlighted || mostrarTodas
                        if (!visivel) return null
                        const isHovered = hoveredEdgeId === edge.id
                        const prioridade = isHovered ? 3 : highlighted ? 2 : destaque.ativo ? 0 : 1
                        return { edge, rectA, rectB, highlighted, isHovered, prioridade }
                      })
                      .filter(Boolean)
                      .sort((a, b) => a.prioridade - b.prioridade)
                      .map(({ edge, rectA, rectB, highlighted, isHovered, prioridade }) => {
                        const { d, x1, y1 } = gerarPathAresta(
                          edge,
                          rectA,
                          rectB,
                          layoutMedido.height,
                          portOffsets.outMap[edge.id] || 0,
                          portOffsets.inMap[edge.id] || 0,
                        )
                        const stroke = corDaAresta(edge, edgeColors)
                        const markerKey =
                          edge.tipo === 'corequisito'
                            ? edge.bidirecional
                              ? null
                              : 'coUni'
                            : edge.gap_periodos <= 1
                              ? 'gap1'
                              : edge.gap_periodos === 2
                                ? 'gap2'
                                : 'gap3'

                        const opacity = isHovered
                          ? 1
                          : highlighted
                            ? 0.96
                            : destaque.ativo
                              ? 0.06
                              : 0.34
                        const strokeWidth = isHovered ? 2.8 : highlighted ? 2.2 : destaque.ativo ? 1.15 : 1.35
                        const showArrow = markerKey && (highlighted || !destaque.ativo)
                        const showCasing = prioridade >= 2
                        const showOriginDot = showCasing && !edge.bidirecional

                        return (
                          <g key={edge.id}>
                            {showCasing && (
                              <path
                                d={d}
                                fill="none"
                                stroke="var(--bg)"
                                strokeWidth={strokeWidth + 4}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeOpacity={0.9}
                              />
                            )}
                            <path
                              d={d}
                              fill="none"
                              stroke={stroke}
                              strokeWidth={strokeWidth}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeDasharray={edge.tipo === 'corequisito' ? '4.5 4' : undefined}
                              strokeOpacity={opacity}
                              filter={isHovered ? 'url(#edge-glow)' : undefined}
                              markerEnd={showArrow ? `url(#arrow-${markerKey})` : undefined}
                            />
                            {showOriginDot && (
                              <circle
                                cx={x1}
                                cy={y1}
                                r={isHovered ? 3.2 : 2.6}
                                fill={stroke}
                                stroke="var(--surface)"
                                strokeWidth="1.2"
                              />
                            )}
                            <path
                              d={d}
                              fill="none"
                              stroke="transparent"
                              strokeWidth={14}
                              style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                              onMouseEnter={(e) => {
                                setHoveredEdgeId(edge.id)
                                atualizarTooltipPos(e)
                              }}
                              onMouseMove={atualizarTooltipPos}
                              onMouseLeave={() => setHoveredEdgeId(null)}
                            />
                          </g>
                        )
                      })}
                  </svg>

                  {grafo.periodos.map((per) => (
                    <div
                      key={per.periodo}
                      ref={(el) => {
                        periodRefs.current[per.periodo] = el
                      }}
                      className="period-column"
                    >
                      <div className="period-header">
                        <h2>{per.periodo}º Per.</h2>
                        <span className="period-meta">
                          <span className={`parity-tag ${per.paridade}`}>
                            {per.paridade === 'impar' ? 'Ímp' : 'Par'}
                          </span>
                          {' · '}
                          {per.carga_horaria_total}h
                        </span>
                      </div>

                      <div className="period-cards">
                        {(nodesPorPeriodo[per.periodo] || []).map((node) => (
                          <button
                            key={node.codigo}
                            ref={(el) => {
                              cardRefs.current[node.codigo] = el
                            }}
                            type="button"
                            className={classeDoNo(node.codigo)}
                            onClick={() => handleCardClick(node.codigo)}
                            onMouseEnter={(e) => {
                              setHoveredEdgeId(null)
                              setHoveredCode(node.codigo)
                              atualizarTooltipPos(e)
                            }}
                            onMouseMove={atualizarTooltipPos}
                            onMouseLeave={() => setHoveredCode(null)}
                          >
                            <div className="card-name">{abreviarNome(node.nome)}</div>
                            <div className="card-sub">
                              {codigoCurto(node.codigo)}
                              {node.eh_laboratorio ? ' · Lab' : ''}
                              {destaque.parceirasAprovadasSet.has(node.codigo) ? ' · OK' : ''}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mobile-period-jump" aria-label="Ir para período">
                <span className="jump-label">Períodos</span>
                {grafo.periodos.map((per) => (
                  <button
                    key={per.periodo}
                    type="button"
                    className="period-jump-btn"
                    onClick={() =>
                      periodRefs.current[per.periodo]?.scrollIntoView({
                        behavior: 'smooth',
                        inline: 'center',
                        block: 'nearest',
                      })
                    }
                  >
                    {per.periodo}º
                  </button>
                ))}
              </div>
            </section>

            {((modoSimulacao && reprovadas.length > 0) || Boolean(inspecionado)) && (
              <aside className="inspector" aria-label="Inspetor da disciplina">
                {modoSimulacao ? (
                <div className="inspector-body">
                  <div className="inspector-head">
                    <div className="inspector-kicker danger">Simulação Ativa</div>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setReprovadas([])}
                      title="Limpar simulação"
                      aria-label="Limpar simulação"
                    >
                      ✕
                    </button>
                  </div>
                  <h3>Impacto da Reprovação</h3>
                  {!simulacao || reprovadas.length === 0 ? (
                    <p className="empty-hint">
                      Selecione uma ou mais disciplinas na grade para ver a lista exata de matérias travadas e alertas de par Teoria ↔ Lab.
                    </p>
                  ) : (
                    <>
                      <div className="metrics-grid">
                        <div className="metric-box">
                          <span className="metric-val danger">{simulacao.bloqueadas_total.length}</span>
                          <span className="metric-lbl">Total travadas</span>
                        </div>
                        <div className="metric-box">
                          <span className="metric-val warning">{simulacao.atraso_estimado_semestres} sem.</span>
                          <span className="metric-lbl">Atraso est.</span>
                        </div>
                      </div>
                      <p className="inspector-note">{simulacao.motivo_atraso}</p>

                      {simulacao.pares_corequisito_alerta?.map((al) => (
                        <div key={`${al.reprovada}-${al.parceira}`} className="alert-card">
                          <strong>Par Teoria ↔ Lab</strong>
                          <p>{al.mensagem}</p>
                        </div>
                      ))}

                      <div className="drawer-section">
                        <h4>Diretas ({simulacao.bloqueadas_diretas.length})</h4>
                        <div className="rel-list">
                          {simulacao.bloqueadas_diretas.map((b) => (
                            <div key={b.codigo} className="rel-item child sev-critica static">
                              <div>
                                <strong>{b.codigo}</strong>
                                <span>{b.nome}</span>
                              </div>
                              <span className="rel-badge">{b.periodo}º</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {simulacao.bloqueadas_indiretas.length > 0 && (
                        <div className="drawer-section">
                          <h4>Indiretas ({simulacao.bloqueadas_indiretas.length})</h4>
                          <div className="compact-chips">
                            {simulacao.bloqueadas_indiretas.map((b) => (
                              <span key={b.codigo} className="mini-chip amber" title={b.nome}>
                                {codigoCurto(b.codigo)} · {b.periodo}º
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : inspecionado ? (
                <div className="inspector-body">
                  <div className="inspector-head">
                    <div className="drawer-badges">
                      <span className="card-code large">{inspecionado.codigo}</span>
                      <span className="period-chip">{inspecionado.periodo}º per.</span>
                      <span className="period-chip">{inspecionado.carga_horaria}h</span>
                      <span className={`risco-pill risco-bg-${inspecionado.metricas.nivel_risco}`}>
                        {RISCO_LABEL[inspecionado.metricas.nivel_risco]}
                      </span>
                    </div>
                    <button
                      className="icon-btn"
                      onClick={() => setSelectedCode(null)}
                      aria-label="Fechar seleção"
                    >
                      ✕
                    </button>
                  </div>

                  <h3>{inspecionado.nome}</h3>

                  <div className="metrics-grid">
                    <div className="metric-box">
                      <span className="metric-val">{inspecionado.metricas.score_criticidade}</span>
                      <span className="metric-lbl">Score (0–100)</span>
                    </div>
                    <div className="metric-box">
                      <span className="metric-val">{inspecionado.metricas.blocking_factor}</span>
                      <span className="metric-lbl">Blocking Factor</span>
                    </div>
                    <div className="metric-box">
                      <span className="metric-val">{inspecionado.metricas.delay_factor}</span>
                      <span className="metric-lbl">Delay Factor</span>
                    </div>
                    <div className="metric-box">
                      <span className="metric-val">{inspecionado.metricas.cruciality}</span>
                      <span className="metric-lbl">Cruciality</span>
                    </div>
                  </div>

                  <button
                    className="btn btn-danger full-width"
                    onClick={() => iniciarSimulacaoCom(inspecionado.codigo)}
                  >
                    Simular reprovação
                  </button>

                  {inspecionado.corequisitos_mutuos.length > 0 && (
                    <div className="drawer-section">
                      <h4>Par Co-requisito (Teoria ↔ Lab)</h4>
                      <div className="rel-list">
                        {inspecionado.corequisitos_mutuos.map((m) => (
                          <button
                            key={m.codigo}
                            className="rel-item mutual"
                            onClick={() => irParaObrigatoria(m.codigo)}
                          >
                            <div>
                              <strong>{m.codigo}</strong>
                              <span>{m.nome}</span>
                            </div>
                            <span className="rel-badge mutual">Mútuo</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="drawer-section">
                    <h4>Pais — Requisitos ({inspecionado.pais.length})</h4>
                    {inspecionado.pais.length === 0 ? (
                      <p className="empty-hint">Matéria raiz: sem pré-requisitos obrigatórios.</p>
                    ) : (
                      <div className="rel-list">
                        {inspecionado.pais.map((p) => (
                          <button
                            key={`${p.tipo}-${p.codigo}`}
                            className="rel-item parent"
                            onClick={() => irParaObrigatoria(p.codigo)}
                          >
                            <div>
                              <strong>{p.codigo}</strong>
                              <span>{p.nome}</span>
                            </div>
                            <span className="rel-badge">
                              {p.periodo}º · {p.tipo === 'corequisito' ? 'Co' : `gap ${p.gap_periodos}`}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="drawer-section">
                    <h4>Filhos diretos ({inspecionado.filhos.length})</h4>
                    {inspecionado.filhos.length === 0 ? (
                      <p className="empty-hint">Não trava nenhuma matéria obrigatória.</p>
                    ) : (
                      <div className="rel-list">
                        {inspecionado.filhos.map((f) => (
                          <button
                            key={`${f.tipo}-${f.codigo}`}
                            className={`rel-item child sev-${f.severidade}`}
                            onClick={() => irParaObrigatoria(f.codigo)}
                          >
                            <div>
                              <strong>{f.codigo}</strong>
                              <span>{f.nome}</span>
                            </div>
                            <span className={`rel-badge sev-badge-${f.severidade}`}>
                              {f.tipo === 'corequisito' ? 'Co' : badgeGap(f.gap_periodos)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {inspecionado.ementa && (
                    <div className="drawer-section">
                      <h4>Ementa</h4>
                      <p className="ementa-text">{inspecionado.ementa}</p>
                    </div>
                  )}
                </div>
                ) : null}
              </aside>
            )}
          </div>

          {(hoveredEdge || (hoveredCode && nodesByCode[hoveredCode])) && (
            <div
              className="floating-tooltip"
              style={{ left: tooltipPos.x, top: tooltipPos.y }}
              role="tooltip"
            >
              {hoveredEdge ? (
                <>
                  <div className="tt-header">
                    <span
                      className={`tt-badge ${
                        hoveredEdge.tipo === 'corequisito'
                          ? hoveredEdge.bidirecional
                            ? 'mutual'
                            : 'co-uni'
                          : `sev-${hoveredEdge.severidade}`
                      }`}
                    >
                      {tipoArestaTexto(hoveredEdge)}
                    </span>
                    <span className="tt-meta">
                      {hoveredEdge.bidirecional ? 'mesmo per.' : `gap ${hoveredEdge.gap_periodos}`} · peso {hoveredEdge.peso}
                    </span>
                  </div>
                  <div className="tt-edge-pair">
                    <div className="tt-node">
                      <strong>
                        {nodesByCode[hoveredEdge.source]?.codigo} ({nodesByCode[hoveredEdge.source]?.periodo}º)
                      </strong>
                      <span>{nodesByCode[hoveredEdge.source]?.nome}</span>
                    </div>
                    <div className="tt-arrow-sep">
                      {hoveredEdge.bidirecional ? '↕' : '↓'}
                    </div>
                    <div className="tt-node">
                      <strong>
                        {nodesByCode[hoveredEdge.target]?.codigo} ({nodesByCode[hoveredEdge.target]?.periodo}º)
                      </strong>
                      <span>{nodesByCode[hoveredEdge.target]?.nome}</span>
                    </div>
                  </div>
                  <p className="tt-desc">{explicacaoAresta(hoveredEdge)}</p>
                </>
              ) : (
                (() => {
                  const hn = nodesByCode[hoveredCode]
                  return (
                    <>
                      <div className="tt-header">
                        <span className="card-code">{hn.codigo}</span>
                        <span className={`risco-pill risco-bg-${hn.metricas.nivel_risco}`}>
                          {RISCO_LABEL[hn.metricas.nivel_risco]} · {hn.metricas.score_criticidade.toFixed(0)}
                        </span>
                      </div>
                      <div className="tt-title">{hn.nome}</div>
                      <div className="tt-sub">
                        {hn.periodo}º período · {hn.carga_horaria}h · Bloqueia {hn.metricas.blocking_factor}
                      </div>

                      {relacaoComSelecionada && (
                        <div className={`tt-rel-callout ${relacaoComSelecionada.tipo}`}>
                          {relacaoComSelecionada.texto}
                        </div>
                      )}

                      {hn.corequisitos_mutuos.length > 0 && (
                        <div className="tt-row">
                          <span className="tt-lbl mutual">Teoria ↔ Lab:</span>{' '}
                          {hn.corequisitos_mutuos
                            .map((m) => `${codigoCurto(m.codigo)} (${abreviarNome(m.nome)})`)
                            .join(', ')}
                        </div>
                      )}

                      <div className="tt-row">
                        <span className="tt-lbl parent">Exige (Pais):</span>{' '}
                        {hn.pais.length === 0
                          ? 'Raiz (sem pré-requisitos)'
                          : hn.pais
                              .map(
                                (p) =>
                                  `${codigoCurto(p.codigo)} (${p.tipo === 'corequisito' ? 'co' : `${p.periodo}º`})`,
                              )
                              .join(', ')}
                      </div>

                      <div className="tt-row">
                        <span className="tt-lbl child">Trava (Filhos):</span>{' '}
                        {hn.filhos.length === 0
                          ? 'Terminal (não trava matérias)'
                          : hn.filhos
                              .map(
                                (f) =>
                                  `${codigoCurto(f.codigo)} (${f.tipo === 'corequisito' ? 'co' : `gap ${f.gap_periodos}`})`,
                              )
                              .join(', ')}
                      </div>
                    </>
                  )
                })()
              )}
            </div>
          )}
        </main>
      )}

      {grafo && analises && moduloAtivo === 'correlacoes' && abaAtiva === 'analises' && (() => {
        const listaAtiva =
          abaAnalise === 'mais'
            ? analises.top_10_mais_perigosas
            : analises.top_10_menos_perigosas_com_trava

        return (
          <main className="analises-view">
            <header className="analises-intro">
              <h2>Análise Crítica da Matriz {curso.sigla}</h2>
              <p>
                Ranking de criticidade considerando bloqueios em cascata e oferta par/ímpar. Passe o mouse sobre uma disciplina para ler o detalhe.
              </p>
            </header>

            <section className="insight-strip is-compact" aria-label="Resumo executivo">
              {analises.analise_geral.map((item) => (
                <article key={item.titulo} className="insight-cell" title={item.texto}>
                  <span className="insight-stat">{item.destaque}</span>
                  <h3>{item.titulo}</h3>
                </article>
              ))}
            </section>

            <section className="ledger-section">
              <div className="ledger-bar">
                <div className="segmented-tabs" role="tablist" aria-label="Recortes de análise">
                  <button
                    role="tab"
                    aria-selected={abaAnalise === 'mais'}
                    className={`seg-tab ${abaAnalise === 'mais' ? 'active' : ''}`}
                    onClick={() => setAbaAnalise('mais')}
                  >
                    Mais perigosas
                    <span className="seg-count">10</span>
                  </button>
                  <button
                    role="tab"
                    aria-selected={abaAnalise === 'menos'}
                    className={`seg-tab ${abaAnalise === 'menos' ? 'active' : ''}`}
                    onClick={() => setAbaAnalise('menos')}
                  >
                    Menos perigosas c/ trava
                    <span className="seg-count">10</span>
                  </button>
                  <button
                    role="tab"
                    aria-selected={abaAnalise === 'terminais'}
                    className={`seg-tab ${abaAnalise === 'terminais' ? 'active' : ''}`}
                    onClick={() => setAbaAnalise('terminais')}
                  >
                    Terminais sem trava
                    <span className="seg-count">{analises.terminais_sem_trava.total}</span>
                  </button>
                </div>

                <span className="ledger-note">
                  {abaAnalise === 'mais' && 'Ordenado por criticidade e cascata de bloqueio'}
                  {abaAnalise === 'menos' && 'Entre as 30 obrigatórias que possuem ao menos 1 dependente'}
                  {abaAnalise === 'terminais' && 'Não travam nenhuma outra obrigatória do currículo'}
                </span>
              </div>

              {abaAnalise === 'terminais' ? (
                <div className="terminais-grid">
                  {analises.terminais_sem_trava.materias.map((m) => (
                    <button
                      key={m.codigo}
                      className="terminal-row"
                      onClick={() => irParaObrigatoria(m.codigo)}
                      title={`${m.codigo} — ${m.nome}`}
                    >
                      <div>
                        <strong>{abreviarNome(m.nome)}</strong>
                        <small>{m.codigo}</small>
                      </div>
                      <span>{m.periodo}º · {m.carga_horaria}h</span>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  <p className="mobile-scroll-hint">
                    Deslize a tabela lateralmente para ver todas as colunas →
                  </p>
                  <div className="ledger-wrap">
                  <table className="ledger-table">
                    <thead>
                      <tr>
                        <th className="num">#</th>
                        <th>Disciplina &amp; Leitura Crítica</th>
                        <th className="num">Criticidade</th>
                        <th className="num">Trava</th>
                        <th>Atraso est.</th>
                        <th>Dependentes diretas</th>
                        <th className="num">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {listaAtiva.map((item, idx) => {
                        const delayClass =
                          item.atraso_estimado_semestres >= 2
                            ? 'd-high'
                            : item.atraso_estimado_semestres === 1
                              ? 'd-mid'
                              : 'd-zero'
                        const delayTxt =
                          item.atraso_estimado_semestres === 0
                            ? '0 sem.'
                            : item.atraso_estimado_semestres === 1
                              ? '1 sem.'
                              : '1 ano (2s)'

                        return (
                          <tr key={item.codigo}>
                            <td className="num col-rank">
                              {String(idx + 1).padStart(2, '0')}
                            </td>
                            <td className="col-course" title={item.analise_critica}>
                              <div className="course-cell-head">
                                <span className="course-cell-title">{item.nome}</span>
                                <span className="course-cell-meta">
                                  {item.codigo} · {item.periodo}º · {item.carga_horaria}h
                                </span>
                                {item.eh_laboratorio && <span className="mini-tag lab">Lab</span>}
                                {item.corequisitos_mutuos?.length > 0 && !item.eh_laboratorio && (
                                  <span className="mini-tag is-pair">Par</span>
                                )}
                              </div>
                            </td>
                            <td className="num col-score">
                              <div className="score-bar-cell">
                                <span className="score-num">
                                  {item.score_criticidade.toFixed(1)}
                                </span>
                                <div className="micro-bar-track" aria-hidden="true">
                                  <div
                                    className={`micro-bar-fill fill-${item.nivel_risco}`}
                                    style={{ width: `${Math.max(4, item.score_criticidade)}%` }}
                                  />
                                </div>
                              </div>
                            </td>
                            <td className="num col-block">
                              <span className="block-primary">{item.blocking_factor} total</span>
                              <span className="block-sub">
                                {item.materias_travadas_diretas.length} direta(s)
                              </span>
                            </td>
                            <td className="col-delay">
                              <span className={`delay-pill ${delayClass}`}>{delayTxt}</span>
                            </td>
                            <td className="col-deps">
                              <div className="dep-chips">
                                {item.materias_travadas_diretas.map((f) => (
                                  <button
                                    key={`${f.tipo}-${f.codigo}`}
                                    className={`gap-chip sev-chip-${f.severidade}`}
                                    onClick={() => irParaObrigatoria(f.codigo)}
                                    title={f.nome}
                                  >
                                    {codigoCurto(f.codigo)} · {f.periodo}º ({f.tipo === 'corequisito' ? 'co' : `g${f.gap_periodos}`})
                                  </button>
                                ))}
                              </div>
                            </td>
                            <td className="col-actions">
                              <button
                                className="btn-text"
                                onClick={() => irParaObrigatoria(item.codigo)}
                              >
                                Grafo
                              </button>
                              <button
                                className={`btn-text ${abaAnalise === 'mais' ? 'danger' : ''}`}
                                onClick={() => iniciarSimulacaoCom(item.codigo)}
                              >
                                Simular
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </section>
          </main>
        )
      })()}

      {grafo && moduloAtivo === 'correlacoes' && abaAtiva === 'optativas' && (
        <main className="optativas-view">
          <section className="opt-toolbar">
            <input
              type="search"
              className="search-input"
              placeholder="Buscar por nome, código ou pré-requisito (ex.: banco, G05AEDA2.02)…"
              value={buscaOpt}
              onChange={(e) => setBuscaOpt(e.target.value)}
            />

            <div className="opt-controls">
              <div className="filter-pills">
                <button
                  className={`pill-btn ${filtroOpt === 'todas' ? 'active' : ''}`}
                  onClick={() => setFiltroOpt('todas')}
                >
                  Todas ({optativas.length})
                </button>
                <button
                  className={`pill-btn ${filtroOpt === 'com_req' ? 'active' : ''}`}
                  onClick={() => setFiltroOpt('com_req')}
                >
                  Com req. ({grafo.resumo.optativas_com_requisitos})
                </button>
                <button
                  className={`pill-btn ${filtroOpt === 'sem_req' ? 'active' : ''}`}
                  onClick={() => setFiltroOpt('sem_req')}
                >
                  Sem req. ({optativas.length - grafo.resumo.optativas_com_requisitos})
                </button>
              </div>

              <select
                className="sort-select"
                value={ordemOpt}
                onChange={(e) => setOrdemOpt(e.target.value)}
                aria-label="Ordenar optativas"
              >
                <option value="codigo">Ordenar: Código</option>
                <option value="periodo">Ordenar: Período mín.</option>
                <option value="carga">Ordenar: Carga horária</option>
              </select>
            </div>
          </section>

          <p className="opt-count">
            Exibindo <strong>{optativasFiltradas.length}</strong> de {optativas.length} optativas
          </p>

          <div className="opt-grid">
            {optativasFiltradas.map((opt) => (
              <article key={opt.codigo} className="opt-card">
                <div className="opt-card-head">
                  <span className="card-code">{opt.codigo}</span>
                  <div className="opt-head-tags">
                    <span className="period-chip">{opt.carga_horaria}h</span>
                    <span className="period-chip rec">≥ {opt.periodo_minimo_recomendado}º per.</span>
                  </div>
                </div>
                <h3>{opt.nome}</h3>

                <div className="opt-reqs">
                  {!opt.tem_requisitos ? (
                    <span className="no-req-badge">Sem pré ou co-requisitos</span>
                  ) : (
                    <>
                      {opt.prerequisitos.length > 0 && (
                        <div className="req-group">
                          <span className="req-label">Pré-requisitos:</span>
                          <div className="req-chips">
                            {opt.prerequisitos.map((r) => {
                              const ehObr = r.natureza === 'obrigatoria' && !r.externa
                              return (
                                <button
                                  key={`pre-${r.codigo}`}
                                  type="button"
                                  className={`req-chip pre ${r.externa ? 'ext' : ''}`}
                                  disabled={!ehObr}
                                  onClick={() => ehObr && irParaObrigatoria(r.codigo)}
                                  title={r.nome || 'Código externo à matriz atual'}
                                >
                                  <strong>{r.codigo}</strong>
                                  {r.periodo ? ` (${r.periodo}º)` : r.externa ? ' (ext.)' : ''}
                                  {r.nome ? ` · ${r.nome}` : ''}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}
                      {opt.corequisitos.length > 0 && (
                        <div className="req-group">
                          <span className="req-label">Co-requisitos:</span>
                          <div className="req-chips">
                            {opt.corequisitos.map((r) => {
                              const ehObr = r.natureza === 'obrigatoria' && !r.externa
                              return (
                                <button
                                  key={`co-${r.codigo}`}
                                  type="button"
                                  className={`req-chip co ${r.externa ? 'ext' : ''}`}
                                  disabled={!ehObr}
                                  onClick={() => ehObr && irParaObrigatoria(r.codigo)}
                                  title={r.nome || 'Código externo à matriz atual'}
                                >
                                  <strong>{r.codigo}</strong>
                                  {r.periodo ? ` (${r.periodo}º)` : r.externa ? ' (ext.)' : ''}
                                  {r.nome ? ` · ${r.nome}` : ''}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        </main>
      )}

      {modalAjudaAberto && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setModalAjudaAberto(false)}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-ajuda-titulo"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <div className="inspector-kicker">Guia Rápido</div>
                <h2 id="modal-ajuda-titulo">Como funcionam os pesos e métricas</h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setModalAjudaAberto(false)}
                aria-label="Fechar modal"
              >
                ✕
              </button>
            </div>

            <div className="modal-body">
              <section className="modal-section">
                <h3>1. Pesos por Periodicidade (Oferta Par / Ímpar)</h3>
                <p>
                  No CEFET-MG, disciplinas costumam abrir apenas em semestres pares ou ímpares. Por isso, o intervalo (<code>gap = período filho − período pai</code>) define o risco real de atraso:
                </p>
                <table className="modal-table">
                  <thead>
                    <tr>
                      <th>Ligação</th>
                      <th className="num">Peso</th>
                      <th>Impacto prático</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Pré-requisito <strong>gap = 1</strong></td>
                      <td className="num">3.0</td>
                      <td>Crítico — trava no período seguinte (atraso mínimo de 1 ano)</td>
                    </tr>
                    <tr>
                      <td>Pré-requisito <strong>gap = 2</strong></td>
                      <td className="num">1.8</td>
                      <td>Alto — mesma paridade, janela justa de recuperação</td>
                    </tr>
                    <tr>
                      <td>Pré-requisito <strong>gap = 3</strong></td>
                      <td className="num">1.0</td>
                      <td>Moderado — dá tempo de refazer antes do dependente</td>
                    </tr>
                    <tr>
                      <td>Pré-requisito <strong>gap ≥ 4</strong></td>
                      <td className="num">0.6</td>
                      <td>Baixo — folga ampla (ex.: Matemática Discreta → LFA)</td>
                    </tr>
                    <tr>
                      <td>Co-req mútuo (Teoria ↔ Lab)</td>
                      <td className="num">2.0</td>
                      <td>Simultâneo no mesmo período (não gera ciclo no grafo)</td>
                    </tr>
                    <tr>
                      <td>Co-req direcionado</td>
                      <td className="num">1.5</td>
                      <td>Exigido junto ou antes da matéria dependente</td>
                    </tr>
                  </tbody>
                </table>
              </section>

              <section className="modal-section">
                <h3>2. Métricas de <em>Curricular Analytics</em></h3>
                <ul className="modal-list">
                  <li><strong>Blocking Factor:</strong> quantas disciplinas obrigatórias (diretas e indiretas) ficam travadas se você reprovar nessa matéria.</li>
                  <li><strong>Delay Factor:</strong> tamanho da maior cadeia de pré-requisitos (em períodos) que passa por ela.</li>
                  <li><strong>Cruciality:</strong> soma direta <code>Blocking + Delay</code> (Heileman et al., 2018).</li>
                  <li><strong>Score (0–100):</strong> combina <strong>50% Cruciality normalizada</strong> + <strong>50% Risco de Periodicidade</strong> ponderado pelos gaps.</li>
                </ul>
              </section>

              <section className="modal-section">
                <h3>3. Armadilha Teoria ↔ Laboratório</h3>
                <p>
                  Mesmo passando na teoria (ex.: <code>G05IPCO0.01</code>), reprovar apenas no laboratório (<code>G05LIPC0.01</code>) <strong>trava toda a cadeia seguinte</strong> que exige o Lab como pré-requisito. Use o modo <strong>Simular Reprovação</strong> para testar esse efeito.
                </p>
              </section>

              <section className="modal-section">
                <h3>4. Planejador de Horário (PDF)</h3>
                <p>
                  No módulo <strong>Horário</strong>, carregue o último horário oficial da UFCIMG Divinópolis ou envie o seu PDF no padrão <em>aSc TimeTables</em>. Informe seu período e se está regular ou irregular (marcando eventuais matérias perdidas). O sistema calcula automaticamente o que você pode cursar e projeta sobre o cronograma as optativas e adiantamentos elegíveis: <strong>verde</strong> indica horário livre e <strong>vermelho</strong> sinaliza conflito com alguma aula já marcada.
                </p>
              </section>

              <section className="modal-section">
                <h3>5. Dicas de navegação</h3>
                <ul className="modal-list">
                  <li>Passe o mouse em qualquer <strong>matéria</strong> ou <strong>seta</strong> para ver o resumo sem poluir a tela.</li>
                  <li>Clique em um card para abrir o <strong>inspetor lateral</strong> com ementa, pais e filhos.</li>
                  <li>Use o botão de <strong>Sol/Lua</strong> para alternar entre tema claro e escuro.</li>
                  <li>Aperte <code>Esc</code> para fechar este guia, limpar a seleção ou sair da simulação.</li>
                </ul>
              </section>
            </div>
          </div>
        </div>
      )}

      {grafo && moduloAtivo === 'formatura' && (
        <FormaturaView
          curso={curso}
          grafo={grafo}
          progresso={progresso}
          gradeAtualSemestre={gradeAtualSemestre}
          onAbrirProgresso={() => setModalProgressoAberto(true)}
          onIrParaGrafo={irParaObrigatoria}
        />
      )}

      {grafo && (
        <MeuProgressoDrawer
          aberto={modalProgressoAberto}
          onFechar={() => setModalProgressoAberto(false)}
          curso={curso}
          grafo={grafo}
          progresso={progresso}
        />
      )}

      <div className={grafo && moduloAtivo === 'horarios' ? 'module-pane-horarios' : 'module-pane-horarios is-hidden'}>
        {grafo && (
          <HorariosView
            key={curso.id}
            curso={curso}
            grafo={grafo}
            progresso={progresso}
            onAbrirProgresso={() => setModalProgressoAberto(true)}
            onGradeAtualChange={setGradeAtualSemestre}
          />
        )}
      </div>

      <footer className="app-footer">
        <span className="footer-meta">{curso.sigla} · {curso.nome} · {curso.campus}</span>
        <span className="footer-credit">
          <a
            className="footer-repo-link"
            href="https://github.com/Felipe0132/grafo-curricular"
            target="_blank"
            rel="noreferrer"
            aria-label="Repositório no GitHub: Felipe0132/grafo-curricular"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.05 11.05 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
            </svg>
            <span>Felipe0132/grafo-curricular</span>
          </a>
          <span className="footer-sep" aria-hidden="true">·</span>
          <span>Feito por <strong>Felipe Silva e Rafael Alves</strong></span>
        </span>
      </footer>

      <nav className="mobile-bottom-nav" aria-label="Menu principal">
        <button
          type="button"
          className={`mobile-nav-btn ${moduloAtivo === 'horarios' ? 'active' : ''}`}
          aria-current={moduloAtivo === 'horarios' ? 'page' : undefined}
          onClick={() => {
            setModuloAtivo('horarios')
            setModalAjudaAberto(false)
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="17" rx="2" />
            <line x1="3" y1="9" x2="21" y2="9" />
            <line x1="9" y1="9" x2="9" y2="21" />
            <line x1="15" y1="9" x2="15" y2="21" />
          </svg>
          <span>Horário</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${moduloAtivo === 'correlacoes' && abaAtiva === 'grafo' ? 'active' : ''}`}
          aria-current={moduloAtivo === 'correlacoes' && abaAtiva === 'grafo' ? 'page' : undefined}
          onClick={() => {
            setModuloAtivo('correlacoes')
            setAbaAtiva('grafo')
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="5" cy="12" r="2.5" />
            <circle cx="19" cy="6" r="2.5" />
            <circle cx="19" cy="18" r="2.5" />
            <line x1="7.3" y1="10.9" x2="16.7" y2="7.1" />
            <line x1="7.3" y1="13.1" x2="16.7" y2="16.9" />
          </svg>
          <span>Grafo</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${moduloAtivo === 'correlacoes' && abaAtiva === 'optativas' ? 'active' : ''}`}
          aria-current={moduloAtivo === 'correlacoes' && abaAtiva === 'optativas' ? 'page' : undefined}
          onClick={() => {
            setModuloAtivo('correlacoes')
            setAbaAtiva('optativas')
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          </svg>
          <span>Optativas</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${moduloAtivo === 'correlacoes' && abaAtiva === 'analises' ? 'active' : ''}`}
          aria-current={moduloAtivo === 'correlacoes' && abaAtiva === 'analises' ? 'page' : undefined}
          onClick={() => {
            setModuloAtivo('correlacoes')
            setAbaAtiva('analises')
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="18" y1="20" x2="18" y2="10" />
            <line x1="12" y1="20" x2="12" y2="4" />
            <line x1="6" y1="20" x2="6" y2="14" />
          </svg>
          <span>Análises</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${moduloAtivo === 'formatura' ? 'active' : ''}`}
          aria-current={moduloAtivo === 'formatura' ? 'page' : undefined}
          onClick={() => setModuloAtivo('formatura')}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M22 10L12 5 2 10l10 5 10-5z" />
            <path d="M6 12v5c3 3 9 3 12 0v-5" />
          </svg>
          <span>Formatura</span>
        </button>
      </nav>
    </div>
  )
}
