import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { parseHorarioPdf } from '../utils/parseHorarioPdf.js'
import {
  DIAS,
  TIME_SLOTS,
  analisarConflitos,
  avaliarCandidataNoHorario,
  calcularElegibilidade,
  escolherSelecaoInicial,
  formatarResumoTurma,
  getOfertasByCodigo,
  getTurma,
} from '../utils/horariosEngine.js'
import { exportarHorarioPDF } from '../utils/exportHorarioPdf.js'
import { abreviarNome, codigoCurto } from '../utils/formatters.js'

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

export default function HorariosView({ grafo }) {
  const fileInputRef = useRef(null)

  const [pdfData, setPdfData] = useState(null)
  const [nomeArquivo, setNomeArquivo] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [erroPdf, setErroPdf] = useState(null)
  const [arrastando, setArrastando] = useState(false)

  const [periodoAtual, setPeriodoAtual] = useState(2)
  const [regular, setRegular] = useState(true)
  const [pendentesAnteriores, setPendentesAnteriores] = useState([])
  const [painelIrregularAberto, setPainelIrregularAberto] = useState(false)

  const [selecionadas, setSelecionadas] = useState({})
  const [modoOverlay, setModoOverlay] = useState('todas') // 'todas' | 'livres' | 'ocultar'
  const [mostrarCats, setMostrarCats] = useState({
    optativa: true,
    adiantamento: true,
    dependencia: true,
    periodo_atual: true,
  })
  const [mostrarNoite, setMostrarNoite] = useState(false)

  const [busca, setBusca] = useState('')
  const [filtroLista, setFiltroLista] = useState('todas') // 'todas' | 'livres' | 'selecionadas' | 'conflitos'
  const [mostrarBloqueadas, setMostrarBloqueadas] = useState(false)
  const [painelListaAberto, setPainelListaAberto] = useState(true)

  const [tooltip, setTooltip] = useState(null)
  const [exportando, setExportando] = useState(false)
  const [avisoTemporario, setAvisoTemporario] = useState(null)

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
    })
  }, [grafo, pdfData, periodoAtual, regular, pendentesAnteriores])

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
  const aplicarSelecaoPadrao = useCallback((dadosPdf, periodo, isRegular, pendentes) => {
    const elig = calcularElegibilidade({
      grafo,
      ofertas: dadosPdf.ofertas,
      periodoAtual: periodo,
      regular: isRegular,
      pendentesAnteriores: pendentes,
    })
    setSelecionadas(escolherSelecaoInicial(elig.elegiveisPeriodoAtual))
  }, [grafo])

  const processarArrayBuffer = useCallback(async (arrayBuffer, fileName) => {
    setCarregando(true)
    setErroPdf(null)
    try {
      const parsed = await parseHorarioPdf(arrayBuffer, grafo)
      if (!parsed.ofertas || parsed.ofertas.length === 0) {
        setErroPdf('Nenhuma disciplina encontrada nesse PDF. Verifique se ele segue o padrão aSc TimeTables.')
        return
      }
      const periodoSugerido = parsed.periodosNoPdf.length > 0 ? parsed.periodosNoPdf[0] : 2
      setPdfData(parsed)
      setNomeArquivo(fileName)
      setPeriodoAtual(periodoSugerido)
      setRegular(true)
      setPendentesAnteriores([])
      setPainelIrregularAberto(false)
      aplicarSelecaoPadrao(parsed, periodoSugerido, true, [])
    } catch (err) {
      console.error('Erro ao ler PDF de horários:', err)
      setErroPdf('Não foi possível ler o arquivo PDF. Tente exportar novamente ou usar outro arquivo.')
    } finally {
      setCarregando(false)
    }
  }, [grafo, aplicarSelecaoPadrao])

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
      const resp = await fetch('./horarios-exemplo-2026_2.pdf')
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const buf = await resp.arrayBuffer()
      await processarArrayBuffer(buf, 'Eng.-Computacao-2026_2-V13.pdf')
    } catch (err) {
      console.error('Erro ao carregar PDF de exemplo:', err)
      setErroPdf('Não foi possível carregar o PDF de exemplo.')
      setCarregando(false)
    }
  }, [processarArrayBuffer])

  const handleMudarPeriodo = (novoPeriodo) => {
    setPeriodoAtual(novoPeriodo)
    setPendentesAnteriores([])
    setRegular(true)
    setPainelIrregularAberto(false)
    if (pdfData) {
      aplicarSelecaoPadrao(pdfData, novoPeriodo, true, [])
    }
  }

  const handleMudarRegularidade = (isReg) => {
    setRegular(isReg)
    if (isReg) {
      setPendentesAnteriores([])
      setPainelIrregularAberto(false)
      if (pdfData) aplicarSelecaoPadrao(pdfData, periodoAtual, true, [])
    } else {
      setPainelIrregularAberto(true)
    }
  }

  const togglePendente = (codigo) => {
    setPendentesAnteriores((prev) => {
      const next = prev.includes(codigo) ? prev.filter((c) => c !== codigo) : [...prev, codigo]
      // Remover da seleção atual qualquer matéria que venha a ficar bloqueada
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
      }
      return next
    })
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

  const toggleSelecionarMateria = (codigo, turmaIdOpcional = null) => {
    if (!elegibilidade || !analise) return
    const oferta = ofertasByCodigo[codigo]
    if (!oferta) return

    if (selecionadas[codigo] && !turmaIdOpcional) {
      setSelecionadas((prev) => {
        const next = { ...prev }
        delete next[codigo]
        return next
      })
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
  }

  const ciclarTurma = (codigo) => {
    const oferta = ofertasByCodigo[codigo]
    if (!oferta || oferta.turmas.length <= 1) return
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

  // Overlay de elegíveis não selecionadas por célula
  const overlayPorCelula = useMemo(() => {
    const map = {}
    if (!elegibilidade || !analise || modoOverlay === 'ocultar') return map

    for (const item of elegibilidade.todasElegiveis) {
      if (selecionadas[item.codigo]) continue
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
  }, [elegibilidade, analise, modoOverlay, selecionadas, mostrarCats, avaliacoesCandidatas])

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
            <span className="section-eyebrow">Planejador de Semestre · aSc TimeTables</span>
            <h2>Importe o PDF de horários e monte sua grade sem conflitos</h2>
            <p className="hint">
              Envie o PDF divulgado pela coordenação. A leitura é feita 100% no seu navegador e cruza automaticamente pré-requisitos, co-requisitos e optativas com a matriz <strong>COM2023</strong>.
            </p>
          </div>

          <div
            className={`upload-dropzone ${arrastando ? 'dragging' : ''}`}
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
                <div className="upload-icon" aria-hidden="true">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <path d="M12 18v-6" />
                    <path d="m9 15 3-3 3 3" />
                  </svg>
                </div>
                <strong>Arraste o PDF de horários aqui ou clique para selecionar</strong>
                <span className="hint">Padrão CEFET-MG / aSc TimeTables (EC01–EC10, EC-OPT e FLEX)</span>
                <div className="upload-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Selecionar PDF
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={handleCarregarExemplo}
                  >
                    Carregar exemplo (2026/2)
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
            {filtrados.map((item) => {
              const isSel = Boolean(selecionadas[item.codigo])
              const av = avaliacoesCandidatas[item.codigo]
              const isConfSel = isSel && analise.codigosEmConflito.has(item.codigo)
              const turmaAtual = isSel ? getTurma(item, selecionadas[item.codigo]) : av?.melhorTurma || item.turmas[0]
              const statusLivre = !isSel && av?.status === 'livre'
              const statusConflito = isConfSel || (!isSel && av?.status === 'conflito')

              return (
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
                </div>
              )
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

      {/* Barra de controle compacta */}
      <div className="horarios-toolbar">
        <div className="toolbar-group">
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={() => fileInputRef.current?.click()}
            title={`Arquivo atual: ${nomeArquivo}`}
          >
            Trocar PDF
          </button>

          <label className="toolbar-field">
            <span>Período</span>
            <select
              value={periodoAtual}
              onChange={(e) => handleMudarPeriodo(Number(e.target.value))}
              aria-label="Selecione seu período atual"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => {
                const noPdf = pdfData.periodosNoPdf.includes(p)
                return (
                  <option key={p} value={p}>
                    {p}º período{noPdf ? '' : ' *'}
                  </option>
                )
              })}
            </select>
          </label>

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

          {!regular && (
            <button
              type="button"
              className={`toggle-chip ${painelIrregularAberto ? 'active' : ''}`}
              onClick={() => setPainelIrregularAberto((v) => !v)}
            >
              {painelIrregularAberto ? 'Ocultar pendentes' : 'Editar pendentes'}
            </button>
          )}
        </div>

        <div className="toolbar-group toolbar-right">
          <div className="horarios-stats tabular">
            <span><strong>{analise.totalDisciplinas}</strong> mat.</span>
            <span className="sep">·</span>
            <span><strong>{analise.totalAulasSemana}</strong> aulas/sem</span>
            <span className="sep">·</span>
            <span><strong>{analise.totalHorasSemestre}h</strong></span>
          </div>

          <span className={`status-pill ${analise.conflitos.length === 0 ? 'ok' : 'conflict'}`}>
            {analise.conflitos.length === 0
              ? '✓ Sem conflitos'
              : `⚠ ${analise.paresConflito.length} conflito${analise.paresConflito.length > 1 ? 's' : ''}`}
          </span>

          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={handleExportPdf}
            disabled={exportando || analise.totalDisciplinas === 0}
          >
            {exportando ? 'Gerando…' : 'Exportar PDF'}
          </button>

          <button
            type="button"
            className={`toggle-chip ${painelListaAberto ? 'active' : ''}`}
            onClick={() => setPainelListaAberto((v) => !v)}
          >
            {painelListaAberto ? 'Ocultar lista' : 'Escolher matérias'}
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
                  onClick={() => setPendentesAnteriores([])}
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

      {/* Faixa de legenda e controle do overlay */}
      <div className="horarios-legend">
        <div className="horarios-legend-items">
          <span className="legend-item">
            <span className="swatch cat-atual" /> Seu período
          </span>
          <span className="legend-item">
            <span className="swatch cat-free" /> Livre (clique p/ adicionar)
          </span>
          <span className="legend-item">
            <span className="swatch cat-conflict" /> Conflito / ocupada
          </span>
          <span className="legend-item">
            <span className="swatch cat-opt" /> Optativa
          </span>
          <span className="legend-item">
            <span className="swatch cat-adiant" /> Adiantamento
          </span>
          {!regular && (
            <span className="legend-item">
              <span className="swatch cat-dep" /> Pendência
            </span>
          )}
        </div>

        <div className="horarios-legend-controls">
          <div className="segmented-sm" role="group" aria-label="Exibição de sugestões no cronograma">
            <button type="button" className={modoOverlay === 'todas' ? 'active' : ''} onClick={() => setModoOverlay('todas')}>
              Overlay: Todas
            </button>
            <button type="button" className={modoOverlay === 'livres' ? 'active' : ''} onClick={() => setModoOverlay('livres')}>
              Só livres ({counts.livres})
            </button>
            <button type="button" className={modoOverlay === 'ocultar' ? 'active' : ''} onClick={() => setModoOverlay('ocultar')}>
              Ocultar
            </button>
          </div>

          {modoOverlay !== 'ocultar' && (
            <div className="cat-toggles">
              {[
                ['optativa', 'Optativas'],
                ['adiantamento', 'Adiant.'],
                ['dependencia', 'Pend.'],
              ].map(([cat, label]) => (
                <button
                  key={cat}
                  type="button"
                  className={`toggle-chip ${mostrarCats[cat] ? 'active' : ''}`}
                  onClick={() => setMostrarCats((prev) => ({ ...prev, [cat]: !prev[cat] }))}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {temAulaNoite && !temSelecionadaNoite && (
            <button
              type="button"
              className={`toggle-chip ${mostrarNoite ? 'active' : ''}`}
              onClick={() => setMostrarNoite((v) => !v)}
            >
              {mostrarNoite ? 'Ocultar noite' : 'Mostrar noite'}
            </button>
          )}
        </div>
      </div>

      {/* Toast rápido de conflito */}
      {avisoTemporario && (
        <div className="horarios-toast" role="status" aria-live="polite">
          {avisoTemporario}
        </div>
      )}

      {/* Workspace principal: Cronograma + Select Box */}
      <div className={`horarios-workspace ${painelListaAberto ? 'has-sidebar' : ''}`}>
        <section className="schedule-pane">
          <div className="schedule-scroll">
            <table className="schedule-table">
              <thead>
                <tr>
                  <th className="time-col-head">Horário</th>
                  {DIAS.map((dia) => (
                    <th key={dia}>{dia}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {slotsVisiveis.map((slot) => (
                  <tr
                    key={slot.id}
                    className={`schedule-row turno-${slot.turno} ${slot.breakAfter ? `break-${slot.breakAfter}` : ''}`}
                  >
                    <th scope="row" className="time-cell tabular">
                      <span className="slot-code">{slot.id}</span>
                      <span className="slot-hours">{slot.inicio}–{slot.fim}</span>
                    </th>

                    {DIAS.map((dia) => {
                      const key = `${dia}|${slot.id}`
                      const ocupados = analise.ocupacaoPorCelula[key] || []
                      const overlays = overlayPorCelula[key] || []
                      const hasConflict = ocupados.length > 1
                      const hasOverlayConflict = overlays.some((o) => o.slotConflito)
                      const hasOverlayFree = overlays.some((o) => !o.slotConflito)

                      let cellTint = ''
                      if (hasConflict) cellTint = 'cell-conflict'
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
                                    horario: `${dia} · ${slot.inicio}–${slot.fim}`,
                                    extra: hasConflict
                                      ? `Divide este horário com ${ocupados.filter((o) => o.codigo !== entry.codigo).map((o) => o.sigla).join(', ')}.`
                                      : 'Clique em × para desmarcar esta matéria.',
                                  })}
                                  onMouseMove={handleTooltipMove}
                                  onMouseLeave={() => setTooltip(null)}
                                >
                                  <div className="sched-card-top">
                                    <span className="sched-card-name">{abreviarNome(entry.nome)}</span>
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
                                  <div className="sched-card-meta tabular">
                                    <span>{[entry.encontro.sala, entry.encontro.professor].filter(Boolean).join(' · ') || entry.sigla}</span>
                                    {hasMultipleTurmas && (
                                      <button
                                        type="button"
                                        className="sched-turma-btn"
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          ciclarTurma(entry.codigo)
                                        }}
                                        title={`Trocar turma (${entry.turma.label})`}
                                      >
                                        {entry.turma.grupo === 'Única'
                                          ? entry.turma.origem
                                          : entry.turma.grupo.replace('Grupo ', 'G')} ⇄
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )
                            })}

                            {overlays.length > 0 && (
                              <div className="overlay-pills">
                                {overlays.slice(0, 3).map((ov) => (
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
                                      horario: `${dia} · ${slot.inicio}–${slot.fim}`,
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
                                {overlays.length > 3 && (
                                  <span className="overlay-more tabular">+{overlays.length - 3}</span>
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

          {pdfData.avisos.length > 0 && (
            <div className="schedule-footnote">
              <strong>{nomeArquivo}</strong>
              {pdfData.criadoEm ? ` · gerado em ${pdfData.criadoEm}` : ''}
              {' · '}
              {pdfData.avisos[0]}
            </div>
          )}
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

            {analise.alertasCorequisito.length > 0 && (
              <div className="verify-box warn">
                <strong>Atenção a co-requisitos:</strong>
                {analise.alertasCorequisito.map((al, i) => (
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
                    <span>Bloqueadas por pré-requisito</span>
                    <span className="tabular">{elegibilidade.bloqueadas.length} {mostrarBloqueadas ? '▾' : '▸'}</span>
                  </button>
                  {mostrarBloqueadas && (
                    <div className="picker-list is-blocked">
                      {elegibilidade.bloqueadas.map((b) => (
                        <div key={b.codigo} className="picker-blocked-item">
                          <div className="picker-item-title">
                            <strong>{abreviarNome(b.nome)}</strong>
                            <span className="picker-sigla tabular">{b.sigla}</span>
                          </div>
                          <div className="picker-blocked-reason">
                            Falta: {b.motivosBloqueio.map((m) => `${abreviarNome(m.nome)} (${m.tipo === 'corequisito' ? 'co-req' : 'pré-req'})`).join(', ')}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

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
