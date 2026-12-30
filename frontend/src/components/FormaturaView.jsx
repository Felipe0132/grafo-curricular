import { useMemo, useState } from 'react'
import {
  analisarRiscoSemestreAtual,
  gerarComparativoEstrategias,
} from '../utils/planejadorFormatura.js'
import { abreviarNome, codigoCurto } from '../utils/formatters.js'

const ORDEM_ESTRATEGIAS = ['acelerada', 'equilibrada', 'leve', 'personalizada']

function formatarAnos(semestres) {
  if (semestres === 0) return 'Concluído!'
  if (semestres === 1) return '1 semestre (0,5 ano)'
  const anos = semestres / 2
  const anosFmt = Number.isInteger(anos) ? String(anos) : anos.toFixed(1).replace('.', ',')
  return `${semestres} semestres (${anosFmt} ano${anos > 1 ? 's' : ''})`
}

export default function FormaturaView({
  curso,
  grafo,
  progresso,
  gradeAtualSemestre,
  onAbrirProgresso,
  onIrParaGrafo,
}) {
  const [estrategiaAtiva, setEstrategiaAtiva] = useState('equilibrada')
  const [incluirGradeAtual, setIncluirGradeAtual] = useState(true)

  const emCursoObrig = gradeAtualSemestre?.obrigatoriasCodigos || []
  const emCursoOptHoras = gradeAtualSemestre?.horasOptativas || 0
  const temGradeAtual = emCursoObrig.length > 0 || emCursoOptHoras > 0

  const cenarios = useMemo(() => {
    if (!grafo) return {}
    return gerarComparativoEstrategias({
      grafo,
      aprovadasSet: progresso.aprovadasSet,
      optativasConcluidasSet: progresso.optConcluidasSet,
      emCursoCodigos: emCursoObrig,
      emCursoHorasOptativas: emCursoOptHoras,
      chObrigatoriaFaltante: progresso.chObrigatoriaFaltante,
      chOptativaFaltante: progresso.chOptativaFaltante,
      semestreAtual: progresso.semestreRef,
      incluirSemestreAtual: incluirGradeAtual && temGradeAtual,
      ofertaParImpar: progresso.ofertaParImparRigorosa,
      personalizada: {
        tetoHoras: progresso.tetoHorasSemestre,
        maxDisciplinas: progresso.maxDisciplinasSemestre,
      },
    })
  }, [
    grafo,
    progresso.aprovadasSet,
    progresso.optConcluidasSet,
    progresso.chObrigatoriaFaltante,
    progresso.chOptativaFaltante,
    progresso.semestreRef,
    progresso.ofertaParImparRigorosa,
    progresso.tetoHorasSemestre,
    progresso.maxDisciplinasSemestre,
    emCursoObrig,
    emCursoOptHoras,
    incluirGradeAtual,
    temGradeAtual,
  ])

  const resultadoAtivo = cenarios[estrategiaAtiva] || cenarios.equilibrada

  const riscosAtuais = useMemo(() => {
    if (!grafo || !temGradeAtual || !incluirGradeAtual || !resultadoAtivo) return []
    return analisarRiscoSemestreAtual({
      grafo,
      aprovadasSet: progresso.aprovadasSet,
      emCursoCodigos: emCursoObrig,
      emCursoHorasOptativas: emCursoOptHoras,
      chObrigatoriaFaltante: progresso.chObrigatoriaFaltante,
      chOptativaFaltante: progresso.chOptativaFaltante,
      semestreAtual: progresso.semestreRef,
      estrategia: resultadoAtivo.estrategia,
    })
  }, [
    grafo,
    temGradeAtual,
    incluirGradeAtual,
    resultadoAtivo,
    progresso.aprovadasSet,
    progresso.chObrigatoriaFaltante,
    progresso.chOptativaFaltante,
    progresso.semestreRef,
    emCursoObrig,
    emCursoOptHoras,
  ])

  if (!grafo || !resultadoAtivo) return null

  const pctObr =
    progresso.chObrigatoriaMeta > 0
      ? Math.min(100, Math.round((progresso.chObrigatoriaConcluida / progresso.chObrigatoriaMeta) * 100))
      : 100
  const pctOpt =
    progresso.chOptativaMeta > 0
      ? Math.min(100, Math.round((progresso.chOptativaConcluida / progresso.chOptativaMeta) * 100))
      : 100

  const criticasAtuais = riscosAtuais.filter((r) => r.critica)

  return (
    <main className="formatura-shell">
      <header className="formatura-hero">
        <div className="formatura-hero-text">
          <span className="section-eyebrow">
            Planejamento de Formatura · {curso?.nome || 'Engenharia de Computação'} ({curso?.sigla})
          </span>
          <h2>
            {resultadoAtivo.totalSemestresRestantes === 0
              ? 'Você já cumpriu toda a carga horária configurada!'
              : `Previsão de formatura: ${resultadoAtivo.semestreFormatura}`}
          </h2>
          <p className="hint">
            {resultadoAtivo.totalSemestresRestantes === 0
              ? 'Confira suas metas de horas caso queira ajustar dispensas ou optativas.'
              : `Estimativa de ${formatarAnos(resultadoAtivo.totalSemestresRestantes)} na estratégia ${resultadoAtivo.estrategia.nome} (${progresso.ofertaParImparRigorosa ? 'considerando oferta par/ímpar' : 'sem restrição par/ímpar'}).`}
          </p>
        </div>

        <div className="formatura-hero-actions">
          <button type="button" className="btn btn-primary" onClick={onAbrirProgresso}>
            Editar progresso e horas
          </button>
        </div>
      </header>

      {/* Barras de Progresso */}
      <section className="progress-panel" aria-label="Progresso de horas do curso">
        <div className="progress-item">
          <div className="progress-head">
            <span>Obrigatórias</span>
            <strong className="tabular">
              {progresso.chObrigatoriaConcluida}h / {progresso.chObrigatoriaMeta}h ({pctObr}%)
            </strong>
          </div>
          <div className="progress-track">
            <div className="progress-fill is-obr" style={{ width: `${pctObr}%` }} />
          </div>
          <small className="progress-sub">
            Faltam <strong>{progresso.chObrigatoriaFaltante}h</strong> · {progresso.totalObrigatoriasAprovadas}/{progresso.totalObrigatorias} disciplinas
            {progresso.horasObrigatoriasMeta !== null ? ' · meta editada' : ''}
          </small>
        </div>

        <div className="progress-item">
          <div className="progress-head">
            <span>Optativas</span>
            <strong className="tabular">
              {progresso.chOptativaConcluida}h / {progresso.chOptativaMeta}h ({pctOpt}%)
            </strong>
          </div>
          <div className="progress-track">
            <div className="progress-fill is-opt" style={{ width: `${pctOpt}%` }} />
          </div>
          <small className="progress-sub">
            Faltam <strong>{progresso.chOptativaFaltante}h</strong>
            {progresso.horasOptativasMeta !== null ? ' · meta editada' : ' · padrão editável'}
          </small>
        </div>

        <div className="progress-item is-summary">
          <div className="progress-head">
            <span>Piso pelo Grafo</span>
            <strong className="tabular">{resultadoAtivo.semestresMinimosPeloGrafo} sem.</strong>
          </div>
          <div className="progress-mini-kpis tabular">
            <span>Média: <strong>{resultadoAtivo.mediaHorasSemestre}h/sem</strong></span>
            <span>Pico: <strong>{resultadoAtivo.picoHorasSemestre}h</strong></span>
          </div>
          <small className="progress-sub">
            Menor tempo teórico respeitando pré-requisitos{progresso.ofertaParImparRigorosa ? ' e paridade' : ''}.
          </small>
        </div>
      </section>

      {/* Comparador de Estratégias */}
      <section className="formatura-section">
        <div className="section-head-row">
          <div>
            <h3>Compare estratégias de ritmo</h3>
            <p className="hint">Escolha um cenário para ver o roadmap semestral completo e o impacto na data final.</p>
          </div>

          <div className="strategy-toggles">
            <label className="fp-check">
              <input
                type="checkbox"
                checked={progresso.ofertaParImparRigorosa}
                onChange={(e) => progresso.atualizarConfig({ ofertaParImparRigorosa: e.target.checked })}
              />
              <span>Oferta par/ímpar rigorosa</span>
            </label>
            {temGradeAtual && (
              <label className="fp-check">
                <input
                  type="checkbox"
                  checked={incluirGradeAtual}
                  onChange={(e) => setIncluirGradeAtual(e.target.checked)}
                />
                <span>Considerar grade atual ({emCursoObrig.length} obrig. · {emCursoOptHoras}h opt.)</span>
              </label>
            )}
          </div>
        </div>

        <div className="strategy-grid">
          {ORDEM_ESTRATEGIAS.map((id) => {
            const c = cenarios[id]
            if (!c) return null
            const active = estrategiaAtiva === id
            return (
              <button
                key={id}
                type="button"
                className={`strategy-card ${active ? 'active' : ''}`}
                onClick={() => setEstrategiaAtiva(id)}
              >
                <div className="sc-top">
                  <strong>{c.estrategia.nome}</strong>
                  <span className="sc-pill tabular">até {c.estrategia.tetoHoras}h · {c.estrategia.maxDisciplinas} mat.</span>
                </div>
                <div className="sc-date tabular">{c.semestreFormatura}</div>
                <div className="sc-meta tabular">
                  {c.totalSemestresRestantes === 0
                    ? 'Já integralizado'
                    : `${c.totalSemestresRestantes} sem. (${c.totalAnos} anos) · média ${c.mediaHorasSemestre}h`}
                </div>
                <span className="sc-sub">{c.estrategia.subtitulo}</span>
              </button>
            )
          })}
        </div>

        {estrategiaAtiva === 'personalizada' && (
          <div className="custom-strategy-bar">
            <label className="form-field inline">
              <span>Limite de horas/semestre</span>
              <input
                type="number"
                min="60"
                max="600"
                step="15"
                value={progresso.tetoHorasSemestre}
                onChange={(e) =>
                  progresso.atualizarConfig({
                    tetoHorasSemestre: Math.max(60, Math.min(600, Number(e.target.value) || 330)),
                  })
                }
              />
            </label>
            <label className="form-field inline">
              <span>Máx. disciplinas/semestre</span>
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
        )}
      </section>

      {/* Caminho Crítico + Risco do Semestre Atual */}
      {(resultadoAtivo.caminhoCritico.length > 0 || riscosAtuais.length > 0) && (
        <section className="formatura-dual-grid">
          {resultadoAtivo.caminhoCritico.length > 0 && (
            <div className="formatura-card">
              <div className="fc-head">
                <h3>Caminho crítico restante</h3>
                <span className="tabular badge-crit">{resultadoAtivo.caminhoCritico.length} etapas</span>
              </div>
              <p className="hint">
                Estas disciplinas têm <strong>folga zero</strong>: atrasar qualquer uma delas empurra a data mínima de formatura.
              </p>
              <div className="critical-chain">
                {resultadoAtivo.caminhoCritico.map((item, idx) => (
                  <div key={item.codigo} className="cc-step-wrap">
                    <button
                      type="button"
                      className="cc-node"
                      onClick={() => onIrParaGrafo?.(item.codigo)}
                      title={`${item.nome} (${codigoCurto(item.codigo, curso)}) — clique para ver no grafo`}
                    >
                      <span className="cc-sem tabular">{item.semestreEstimado}</span>
                      <strong>{abreviarNome(item.nome)}</strong>
                      <small className="tabular">{item.periodo}º per. · {item.carga_horaria}h</small>
                    </button>
                    {idx < resultadoAtivo.caminhoCritico.length - 1 && (
                      <span className="cc-arrow" aria-hidden="true">→</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {riscosAtuais.length > 0 && (
            <div className="formatura-card">
              <div className="fc-head">
                <h3>Matérias do semestre atual</h3>
                <span className={`tabular ${criticasAtuais.length > 0 ? 'badge-crit' : 'badge-ok'}`}>
                  {criticasAtuais.length} crítica{criticasAtuais.length !== 1 ? 's' : ''}
                </span>
              </div>
              <p className="hint">
                Simulação do impacto na formatura se você deixar de cursar ou reprovar em cada obrigatória selecionada em Horários.
              </p>
              <div className="risk-list">
                {riscosAtuais.map((r) => (
                  <div key={r.codigo} className={`risk-row ${r.critica ? 'is-crit' : 'is-safe'}`}>
                    <div>
                      <strong>{abreviarNome(r.nome)}</strong>
                      <small className="tabular"> · {r.periodo}º per. ({r.carga_horaria}h)</small>
                    </div>
                    <span className="risk-tag tabular">
                      {r.critica ? `+${r.atrasoSemestres} sem. se perder` : 'Com folga'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Avisos */}
      {resultadoAtivo.avisos.length > 0 && (
        <div className="horarios-alert warn" role="status">
          {resultadoAtivo.avisos.map((av, i) => (
            <div key={i}>{av}</div>
          ))}
        </div>
      )}

      {/* Roadmap Semestral */}
      <section className="formatura-section">
        <div className="section-head-row">
          <div>
            <h3>Roadmap semestral ({resultadoAtivo.estrategia.nome})</h3>
            <p className="hint">
              Ordem sugerida priorizando o caminho crítico, pendências e distribuição equilibrada das optativas.
            </p>
          </div>
        </div>

        <div className="roadmap-grid">
          {resultadoAtivo.planoSemestral.map((sem) => (
            <article
              key={sem.semestre}
              className={`roadmap-card ${sem.ehSemestreAtual ? 'is-current' : ''}`}
            >
              <header className="rc-head">
                <div>
                  <strong className="tabular">{sem.semestre}</strong>
                  <span className="rc-paridade">
                    {sem.ehSemestreAtual ? 'Grade atual' : sem.paridade === 'impar' ? 'Ímpar' : 'Par'}
                  </span>
                </div>
                <span className="rc-hours tabular">{sem.horasTotal}h</span>
              </header>

              <ul className="rc-list">
                {sem.obrigatorias.map((m) => (
                  <li key={m.codigo} className={`rc-item ${m.critica ? 'is-crit' : ''}`}>
                    <button
                      type="button"
                      className="rc-link"
                      onClick={() => onIrParaGrafo?.(m.codigo)}
                      title={`${m.nome} (${codigoCurto(m.codigo, curso)})`}
                    >
                      <span className="rc-name">{abreviarNome(m.nome)}</span>
                      <span className="rc-badges tabular">
                        {m.critica && <span className="mini-tag is-crit">Crítica</span>}
                        {m.coreqPar && <span className="mini-tag is-pair">Par</span>}
                        <span className="rc-ch">{m.carga_horaria}h</span>
                      </span>
                    </button>
                  </li>
                ))}
                {sem.horasOptativas > 0 && (
                  sem.optativasSugeridas?.length > 0 ? (
                    <>
                      <li className="rc-opt-header tabular">
                        <span>Sugestões de optativas (+{sem.horasOptativas}h)</span>
                        {sem.totalOptativasElegiveisNoSemestre > sem.optativasSugeridas.length && (
                          <small>
                            +{sem.totalOptativasElegiveisNoSemestre - sem.optativasSugeridas.length} opções
                          </small>
                        )}
                      </li>
                      {sem.optativasSugeridas.map((opt) => (
                        <li key={opt.codigo} className="rc-item is-opt">
                          <div className="rc-link is-static" title={`${opt.nome} (${codigoCurto(opt.codigo, curso)})`}>
                            <span className="rc-name">{abreviarNome(opt.nome)}</span>
                            <span className="rc-badges tabular">
                              <span className="mini-tag is-opt">Opt.</span>
                              <span className="rc-ch">{opt.carga_horaria}h</span>
                            </span>
                          </div>
                        </li>
                      ))}
                    </>
                  ) : (
                    <li className="rc-item is-opt">
                      <div className="rc-link is-static">
                        <span className="rc-name">Optativas (escolha livre)</span>
                        <span className="rc-ch tabular">+{sem.horasOptativas}h</span>
                      </div>
                    </li>
                  )
                )}
              </ul>
            </article>
          ))}
        </div>

        <p className="extensao-note">
          Dica: aproveite horários vagos e semestres com carga mais leve para realizar <strong>atividades complementares e de extensão</strong> (não modeladas aqui por não terem grade horária fixa).
        </p>
      </section>
    </main>
  )
}
