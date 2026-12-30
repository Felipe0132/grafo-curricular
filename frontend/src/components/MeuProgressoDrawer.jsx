import { useMemo, useRef, useState } from 'react'
import { abreviarNome, codigoCurto } from '../utils/formatters.js'
import { parseHistoricoPdf } from '../utils/parseHistoricoPdf.js'

const OPCOES_SEMESTRE = [
  '2026.1', '2026.2',
  '2027.1', '2027.2',
  '2028.1', '2028.2',
]

export default function MeuProgressoDrawer({ aberto, onFechar, curso, grafo, progresso }) {
  const [aba, setAba] = useState('metas') // 'metas' | 'obrigatorias' | 'optativas'
  const [buscaOpt, setBuscaOpt] = useState('')
  const [importandoPdf, setImportandoPdf] = useState(false)
  const [resultadoImport, setResultadoImport] = useState(null)
  const historicoInputRef = useRef(null)

  const handleImportarHistorico = async (file) => {
    if (!file || !grafo) return
    setImportandoPdf(true)
    setResultadoImport(null)
    try {
      const buf = await file.arrayBuffer()
      const res = await parseHistoricoPdf(buf, grafo)
      if (res.aprovadasObrigatorias.length > 0 || res.optativasAprovadas.length > 0) {
        progresso.aplicarImportacaoHistorico(res)
      }
      setResultadoImport({ ...res, arquivo: file.name })
    } catch (err) {
      console.error('Erro ao ler histórico escolar:', err)
      setResultadoImport({
        erro: 'Não foi possível ler este PDF. Confirme se ele é um Histórico Escolar em texto exportado do SIGAA.',
      })
    } finally {
      setImportandoPdf(false)
    }
  }

  const periodosAgrupados = useMemo(() => {
    const map = {}
    for (const n of grafo?.nodes || []) {
      if (!map[n.periodo]) map[n.periodo] = []
      map[n.periodo].push(n)
    }
    return Object.entries(map)
      .map(([p, materias]) => ({
        periodo: Number(p),
        materias: [...materias].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
      }))
      .sort((a, b) => a.periodo - b.periodo)
  }, [grafo])

  const optativasFiltradas = useMemo(() => {
    const lista = grafo?.optativas || []
    const termo = buscaOpt.trim().toLowerCase()
    if (!termo) return lista
    return lista.filter(
      (o) =>
        o.nome.toLowerCase().includes(termo) ||
        o.codigo.toLowerCase().includes(termo),
    )
  }, [grafo, buscaOpt])

  if (!aberto || !grafo) return null

  const chObrMetaUsada =
    progresso.horasObrigatoriasMeta !== null ? progresso.horasObrigatoriasMeta : ''
  const chOptMetaUsada =
    progresso.horasOptativasMeta !== null ? progresso.horasOptativasMeta : ''

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-progresso"
      onClick={(e) => {
        if (e.target === e.currentTarget) onFechar()
      }}
    >
      <div className="modal-card progresso-modal">
        <div className="modal-header">
          <div>
            <h2 id="titulo-progresso">Meu Progresso — {curso?.nomeCurto || curso?.sigla}</h2>
            <p className="hint">
              Compartilhado entre Horário de Aulas, Previsão de Formatura e Grade Ideal. Salvo automaticamente no seu navegador.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onFechar} aria-label="Fechar">
            ✕
          </button>
        </div>

        <div className="progresso-resumo-strip tabular">
          <div className="pr-stat">
            <span>Integralização</span>
            <strong>{progresso.percentualIntegralizacao}%</strong>
          </div>
          <div className="pr-stat">
            <span>Obrigatórias</span>
            <strong>{progresso.chObrigatoriaConcluida}h / {progresso.chObrigatoriaMeta}h</strong>
            <small>Faltam {progresso.chObrigatoriaFaltante}h</small>
          </div>
          <div className="pr-stat">
            <span>Optativas</span>
            <strong>{progresso.chOptativaConcluida}h / {progresso.chOptativaMeta}h</strong>
            <small>Faltam {progresso.chOptativaFaltante}h</small>
          </div>
          <div className="pr-stat">
            <span>Aprovadas</span>
            <strong>{progresso.totalObrigatoriasAprovadas}/{progresso.totalObrigatorias}</strong>
            <small>{progresso.pendentesSet.size} pend. · {progresso.adiantadasSet.size} adiant.</small>
          </div>
        </div>

        <div className="historico-import-bar">
          <input
            ref={historicoInputRef}
            type="file"
            accept=".pdf,application/pdf"
            hidden
            onChange={(e) => {
              handleImportarHistorico(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <div className="hib-text">
            <strong>Importar Histórico Escolar (PDF do SIGAA)</strong>
            <span>Preenchimento automático das aprovadas, dispensadas e optativas. Lido 100% no navegador (nenhum dado é enviado).</span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            disabled={importandoPdf}
            onClick={() => historicoInputRef.current?.click()}
          >
            {importandoPdf ? 'Lendo PDF…' : 'Enviar Histórico PDF'}
          </button>
        </div>

        {resultadoImport && (
          <div className={`historico-result-banner ${resultadoImport.erro || resultadoImport.avisos?.length ? 'is-warn' : 'is-ok'}`}>
            {resultadoImport.erro ? (
              <span>{resultadoImport.erro}</span>
            ) : resultadoImport.avisos?.length && resultadoImport.aprovadasObrigatorias.length === 0 && resultadoImport.optativasAprovadas.length === 0 ? (
              <span>{resultadoImport.avisos[0]}</span>
            ) : (
              <span>
                Importado de <strong>{resultadoImport.arquivo}</strong>:{' '}
                <strong>{resultadoImport.aprovadasObrigatorias.length}</strong> obrigatória(s) aprovada(s)/dispensada(s),{' '}
                <strong>{resultadoImport.optativasAprovadas.length}</strong> optativa(s) concluída(s).{' '}
                Período sugerido: <strong>{resultadoImport.periodoSugerido}º</strong>.
              </span>
            )}
          </div>
        )}

        <div className="progresso-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'metas'}
            className={`seg-tab ${aba === 'metas' ? 'active' : ''}`}
            onClick={() => setAba('metas')}
          >
            Situação &amp; Metas (h)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'obrigatorias'}
            className={`seg-tab ${aba === 'obrigatorias' ? 'active' : ''}`}
            onClick={() => setAba('obrigatorias')}
          >
            Obrigatórias ({progresso.totalObrigatoriasAprovadas}/{progresso.totalObrigatorias})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'optativas'}
            className={`seg-tab ${aba === 'optativas' ? 'active' : ''}`}
            onClick={() => setAba('optativas')}
          >
            Optativas ({progresso.optConcluidasSet.size})
          </button>
        </div>

        <div className="modal-body progresso-body">
          {aba === 'metas' && (
            <div className="metas-grid">
              <section className="metas-card">
                <h3>Situação Acadêmica</h3>
                <div className="form-row">
                  <label className="form-field">
                    <span>Período atual</span>
                    <select
                      value={progresso.periodoAtual}
                      onChange={(e) => progresso.setPeriodoAtual(Number(e.target.value), { limparListas: false })}
                    >
                      {Array.from({ length: progresso.maxPeriodo }, (_, i) => i + 1).map((p) => (
                        <option key={p} value={p}>{p}º período</option>
                      ))}
                    </select>
                  </label>

                  <label className="form-field">
                    <span>Semestre de referência</span>
                    <select
                      value={progresso.semestreRef}
                      onChange={(e) => progresso.atualizarConfig({ semestreRef: e.target.value })}
                    >
                      {OPCOES_SEMESTRE.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="form-actions-inline">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => progresso.marcarRegularAtePeriodo(progresso.periodoAtual)}
                  >
                    Marcar tudo antes do {progresso.periodoAtual}º como aprovado
                  </button>
                </div>
                <p className="hint small">
                  Para ajustar pendências antigas ou adiantamentos específicos, use a aba <strong>Obrigatórias</strong>.
                </p>
              </section>

              <section className="metas-card">
                <h3>Horas Obrigatórias (Editável)</h3>
                <div className="form-row">
                  <label className="form-field">
                    <span>Meta de horas obrigatórias</span>
                    <input
                      type="number"
                      min="0"
                      step="15"
                      placeholder={String(progresso.chObrigatoriaMatriz)}
                      value={chObrMetaUsada}
                      onChange={(e) =>
                        progresso.atualizarConfig({
                          horasObrigatoriasMeta: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        })
                      }
                    />
                    <small className="field-hint">
                      Padrão da matriz: {progresso.chObrigatoriaMatriz}h (edite se sua grade/PPC for diferente)
                    </small>
                  </label>

                  <label className="form-field">
                    <span>Horas dispensadas / extra</span>
                    <input
                      type="number"
                      min="0"
                      step="15"
                      value={progresso.horasObrigatoriasDispensadasExtra}
                      onChange={(e) =>
                        progresso.atualizarConfig({
                          horasObrigatoriasDispensadasExtra: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                    <small className="field-hint">
                      Aproveitamento ou dispensa não listada nos cards
                    </small>
                  </label>
                </div>
                {progresso.horasObrigatoriasMeta !== null && (
                  <button
                    type="button"
                    className="btn-ghost-quiet"
                    onClick={() => progresso.atualizarConfig({ horasObrigatoriasMeta: null })}
                  >
                    Restaurar meta padrão ({progresso.chObrigatoriaMatriz}h)
                  </button>
                )}
              </section>

              <section className="metas-card">
                <h3>Horas Optativas (Editável)</h3>
                <div className="form-row">
                  <label className="form-field">
                    <span>Meta mínima de optativas (h)</span>
                    <input
                      type="number"
                      min="0"
                      step="15"
                      placeholder={String(curso?.chOptativaMinimaPadrao ?? 240)}
                      value={chOptMetaUsada}
                      onChange={(e) =>
                        progresso.atualizarConfig({
                          horasOptativasMeta: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        })
                      }
                    />
                    <small className="field-hint">
                      Padrão estimado: {curso?.chOptativaMinimaPadrao ?? 240}h (confira no seu PPC)
                    </small>
                  </label>

                  <label className="form-field">
                    <span>Horas optativas já feitas (manual)</span>
                    <input
                      type="number"
                      min="0"
                      step="15"
                      value={progresso.horasOptativasManuais}
                      onChange={(e) =>
                        progresso.atualizarConfig({
                          horasOptativasManuais: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                    />
                    <small className="field-hint">
                      Soma com as optativas marcadas na aba Optativas ({progresso.chOptativasMarcadas}h)
                    </small>
                  </label>
                </div>
                {progresso.horasOptativasMeta !== null && (
                  <button
                    type="button"
                    className="btn-ghost-quiet"
                    onClick={() => progresso.atualizarConfig({ horasOptativasMeta: null })}
                  >
                    Restaurar meta padrão ({curso?.chOptativaMinimaPadrao ?? 240}h)
                  </button>
                )}
              </section>

              <section className="metas-card">
                <h3>Ritmo de Planejamento</h3>
                <div className="form-row">
                  <label className="form-field">
                    <span>Carga horária alvo / semestre</span>
                    <input
                      type="number"
                      min="60"
                      max="600"
                      step="15"
                      value={progresso.tetoHorasSemestre}
                      onChange={(e) =>
                        progresso.atualizarConfig({
                          tetoHorasSemestre: Math.max(60, Math.min(600, Number(e.target.value) || 360)),
                        })
                      }
                    />
                  </label>

                  <label className="form-field">
                    <span>Máx. disciplinas / semestre</span>
                    <input
                      type="number"
                      min="1"
                      max="12"
                      value={progresso.maxDisciplinasSemestre}
                      onChange={(e) =>
                        progresso.atualizarConfig({
                          maxDisciplinasSemestre: Math.max(1, Math.min(12, Number(e.target.value) || 6)),
                        })
                      }
                    />
                  </label>
                </div>
                <label className="fp-check" style={{ marginTop: '0.5rem' }}>
                  <input
                    type="checkbox"
                    checked={progresso.ofertaParImparRigorosa}
                    onChange={(e) =>
                      progresso.atualizarConfig({ ofertaParImparRigorosa: e.target.checked })
                    }
                  />
                  <span>Respeitar oferta par/ímpar na previsão de formatura</span>
                </label>
              </section>
            </div>
          )}

          {aba === 'obrigatorias' && (
            <div>
              <p className="hint" style={{ marginTop: 0 }}>
                Clique em qualquer matéria para alternar entre <strong>Aprovada/Dispensada</strong> (verde) e <strong>Pendente</strong>.
                Use isso para marcar matérias que ficaram para trás ou que você já adiantou/dispensou.
              </p>
              <div className="progresso-periodos-grid">
                {periodosAgrupados.map(({ periodo, materias }) => (
                  <div key={periodo} className={`prog-per-col ${periodo < progresso.periodoAtual ? 'is-past' : ''}`}>
                    <div className="prog-per-head">
                      <strong>{periodo}º período</strong>
                      <span className="tabular">
                        {materias.filter((m) => progresso.aprovadasSet.has(m.codigo)).length}/{materias.length}
                      </span>
                    </div>
                    <div className="irregular-chips">
                      {materias.map((m) => {
                        const aprovada = progresso.aprovadasSet.has(m.codigo)
                        const isPend = progresso.pendentesSet.has(m.codigo)
                        const isAdi = progresso.adiantadasSet.has(m.codigo)
                        return (
                          <button
                            key={m.codigo}
                            type="button"
                            className={`prog-chip ${aprovada ? 'is-done' : isPend ? 'is-pend' : ''}`}
                            onClick={() => progresso.toggleObrigatoriaQualquer(m.codigo, periodo)}
                            title={`${m.nome} (${codigoCurto(m.codigo, curso)}) · ${m.carga_horaria || 0}h`}
                          >
                            <span>{aprovada ? '✓ ' : isPend ? '⚠ ' : ''}{abreviarNome(m.nome)}</span>
                            <small className="tabular">
                              {isAdi ? 'Adiant.' : `${m.carga_horaria || 0}h`}
                            </small>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {aba === 'optativas' && (
            <div>
              <div className="opt-picker-head">
                <input
                  type="search"
                  className="picker-search"
                  placeholder="Buscar optativa já cursada…"
                  value={buscaOpt}
                  onChange={(e) => setBuscaOpt(e.target.value)}
                />
                <span className="hint tabular">
                  Marcadas: <strong>{progresso.chOptativasMarcadas}h</strong> + Manual: <strong>{progresso.horasOptativasManuais}h</strong> = <strong>{progresso.chOptativaConcluida}h</strong>
                </span>
              </div>
              <div className="progresso-opt-list">
                {optativasFiltradas.map((opt) => {
                  const checked = progresso.optConcluidasSet.has(opt.codigo)
                  return (
                    <label key={opt.codigo} className={`prog-opt-row ${checked ? 'is-done' : ''}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => progresso.toggleOptativaConcluida(opt.codigo)}
                      />
                      <span className="prog-opt-name">{opt.nome}</span>
                      <span className="prog-opt-meta tabular">
                        {codigoCurto(opt.codigo, curso)} · {opt.carga_horaria || 0}h
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer-bar">
          <button
            type="button"
            className="btn-ghost-quiet"
            onClick={() => {
              if (window.confirm('Resetar todo o seu progresso salvo para este curso?')) {
                progresso.resetarProgresso()
              }
            }}
          >
            Resetar progresso
          </button>
          <button type="button" className="btn btn-primary" onClick={onFechar}>
            Concluir
          </button>
        </div>
      </div>
    </div>
  )
}
