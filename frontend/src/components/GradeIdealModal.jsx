import { useMemo, useState } from 'react'
import { montarGradesIdeais } from '../utils/gradeIdealEngine.js'
import { abreviarNome, codigoCurto } from '../utils/formatters.js'

const OBJETIVOS = [
  { id: 'formatura', label: 'Acelerar formatura', desc: 'Prioridade máxima ao caminho crítico' },
  { id: 'equilibrada', label: 'Equilibrada', desc: 'Balanço entre obrigatórias e optativas' },
  { id: 'optativas', label: 'Abater optativas', desc: 'Peso maior para cumprir horas optativas' },
  { id: 'compacta', label: 'Mais compacta', desc: 'Minimiza janelas e dias no campus' },
]

export default function GradeIdealModal({
  aberto,
  onFechar,
  curso,
  grafo,
  elegibilidade,
  progresso,
  onAplicar,
  onAbrirProgresso,
}) {
  const [objetivo, setObjetivo] = useState('equilibrada')
  const [metaHoras, setMetaHoras] = useState(progresso?.tetoHorasSemestre || 360)
  const [maxDisciplinas, setMaxDisciplinas] = useState(progresso?.maxDisciplinasSemestre || 7)
  const [turnosPermitidos, setTurnosPermitidos] = useState(
    curso?.turnoPadrao === 'noturno' ? ['M', 'T', 'N'] : ['M', 'T', 'N'],
  )
  const [incluirOptativas, setIncluirOptativas] = useState(true)
  const [incluirAdiantamento, setIncluirAdiantamento] = useState(true)
  const [fixadas, setFixadas] = useState([])
  const [excluidas, setExcluidas] = useState([])
  const [mostrarAjustesFinos, setMostrarAjustesFinos] = useState(false)

  const toggleTurno = (t) => {
    setTurnosPermitidos((prev) => {
      if (prev.includes(t)) {
        if (prev.length === 1) return prev // garante ao menos 1 turno
        return prev.filter((x) => x !== t)
      }
      return [...prev, t]
    })
  }

  const ciclarEstadoMateria = (codigo) => {
    if (fixadas.includes(codigo)) {
      setFixadas((prev) => prev.filter((c) => c !== codigo))
      setExcluidas((prev) => [...prev, codigo])
    } else if (excluidas.includes(codigo)) {
      setExcluidas((prev) => prev.filter((c) => c !== codigo))
    } else {
      setFixadas((prev) => [...prev, codigo])
    }
  }

  const resultado = useMemo(() => {
    if (!aberto || !grafo || !elegibilidade) return { opcoes: [], avisos: [], iteracoes: 0 }
    return montarGradesIdeais({
      grafo,
      elegibilidade,
      aprovadasSet: progresso.aprovadasSet,
      chObrigatoriaFaltante: progresso.chObrigatoriaFaltante,
      chOptativaFaltante: progresso.chOptativaFaltante,
      semestreAtual: progresso.semestreRef,
      opcoes: {
        objetivo,
        metaHoras,
        maxDisciplinas,
        turnosPermitidos,
        fixadas,
        excluidas,
        incluirOptativas,
        incluirAdiantamento,
      },
    })
  }, [
    aberto,
    grafo,
    elegibilidade,
    progresso.aprovadasSet,
    progresso.chObrigatoriaFaltante,
    progresso.chOptativaFaltante,
    progresso.semestreRef,
    objetivo,
    metaHoras,
    maxDisciplinas,
    turnosPermitidos,
    fixadas,
    excluidas,
    incluirOptativas,
    incluirAdiantamento,
  ])

  if (!aberto) return null

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-grade-ideal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onFechar()
      }}
    >
      <div className="modal-card ideal-modal">
        <div className="modal-header">
          <div>
            <h2 id="titulo-grade-ideal">Montador de Grade Ideal</h2>
            <p className="hint tabular">
              {progresso.periodoAtual}º período · Faltam <strong>{progresso.chObrigatoriaFaltante}h obrig.</strong> e{' '}
              <strong>{progresso.chOptativaFaltante}h opt.</strong>{' '}
              <button type="button" className="inline-link-btn" onClick={onAbrirProgresso}>
                Editar horas
              </button>
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onFechar} aria-label="Fechar">
            ✕
          </button>
        </div>

        <div className="modal-body ideal-body">
          {/* Controles de Otimização */}
          <div className="ideal-controls">
            <div className="ideal-obj-grid" role="radiogroup" aria-label="Objetivo da grade">
              {OBJETIVOS.map((obj) => (
                <button
                  key={obj.id}
                  type="button"
                  role="radio"
                  aria-checked={objetivo === obj.id}
                  className={`ideal-obj-btn ${objetivo === obj.id ? 'active' : ''}`}
                  onClick={() => setObjetivo(obj.id)}
                >
                  <strong>{obj.label}</strong>
                  <span>{obj.desc}</span>
                </button>
              ))}
            </div>

            <div className="ideal-params-row">
              <label className="form-field inline">
                <span>Limite de horas</span>
                <input
                  type="number"
                  min="60"
                  max="540"
                  step="15"
                  value={metaHoras}
                  onChange={(e) => setMetaHoras(Math.max(60, Math.min(540, Number(e.target.value) || 300)))}
                />
              </label>

              <label className="form-field inline">
                <span>Máx. matérias</span>
                <input
                  type="number"
                  min="1"
                  max="12"
                  value={maxDisciplinas}
                  onChange={(e) => setMaxDisciplinas(Math.max(1, Math.min(12, Number(e.target.value) || 6)))}
                />
              </label>

              <div className="ideal-turnos">
                <span className="field-lbl-sm">Turnos:</span>
                {[['M', 'Manhã'], ['T', 'Tarde'], ['N', 'Noite']].map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    className={`toggle-chip ${turnosPermitidos.includes(id) ? 'active' : ''}`}
                    onClick={() => toggleTurno(id)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <label className="fp-check">
                <input
                  type="checkbox"
                  checked={incluirOptativas}
                  onChange={(e) => setIncluirOptativas(e.target.checked)}
                />
                <span>Optativas</span>
              </label>

              <label className="fp-check">
                <input
                  type="checkbox"
                  checked={incluirAdiantamento}
                  onChange={(e) => setIncluirAdiantamento(e.target.checked)}
                />
                <span>Adiantamentos</span>
              </label>

              <button
                type="button"
                className="btn-ghost-quiet"
                onClick={() => setMostrarAjustesFinos((v) => !v)}
              >
                {mostrarAjustesFinos ? 'Ocultar fixar/excluir ▴' : 'Fixar ou excluir matérias ▾'}
              </button>
            </div>

            {mostrarAjustesFinos && (
              <div className="ideal-pin-box">
                <p className="hint small">
                  Clique em uma matéria para alternar: <strong>Normal</strong> → <strong>📌 Fixar (obrigatória)</strong> → <strong>✕ Excluir</strong>.
                </p>
                <div className="irregular-chips">
                  {(elegibilidade?.todasElegiveis || []).map((item) => {
                    const isFix = fixadas.includes(item.codigo)
                    const isExc = excluidas.includes(item.codigo)
                    return (
                      <button
                        key={item.codigo}
                        type="button"
                        className={`pend-chip ${isFix ? 'is-pinned' : isExc ? 'is-excluded' : ''}`}
                        onClick={() => ciclarEstadoMateria(item.codigo)}
                        title={`${item.nome} (${codigoCurto(item.codigo, curso)})`}
                      >
                        {isFix ? '📌 ' : isExc ? '✕ ' : ''}
                        {abreviarNome(item.nome)}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {resultado.avisos.length > 0 && (
            <div className="horarios-alert warn">
              {resultado.avisos.map((av, i) => (
                <div key={i}>{av}</div>
              ))}
            </div>
          )}

          {/* Resultados Top 3 */}
          <div className="ideal-options-grid">
            {resultado.opcoes.map((op) => (
              <article key={op.rank} className={`ideal-option-card ${op.rank === 1 ? 'is-best' : ''}`}>
                <header className="ioc-head">
                  <div className="ioc-rank">
                    <span className="rank-badge">#{op.rank}</span>
                    <strong>{op.rank === 1 ? 'Recomendada' : `Alternativa ${op.rank}`}</strong>
                  </div>
                  <span className="ioc-formatura tabular">
                    Forma em <strong>{op.previsaoFormatura}</strong>
                  </span>
                </header>

                <div className="ioc-stats tabular">
                  <span><strong>{op.horasTotal}h</strong> ({op.horasObrigatorias}h obrig. + {op.horasOptativas}h opt.)</span>
                  <span>· {op.qtdDisciplinas} mat.</span>
                  <span>· {op.janelas} jan.</span>
                  <span>· {op.diasComAula} dias</span>
                </div>

                <ul className="ioc-list">
                  {op.materias.map((m) => (
                    <li key={m.codigo} className="ioc-item">
                      <div className="ioc-item-main">
                        <strong title={m.nome}>{abreviarNome(m.nome)}</strong>
                        <span className="ioc-turma tabular">
                          {m.turmaLabel !== 'Única' ? m.turmaLabel : ''} · {m.carga_horaria}h
                        </span>
                      </div>
                      <div className="ioc-item-tags">
                        {m.fixada && <span className="priority-badge is-pin">Fixada</span>}
                        <span
                          className={`priority-badge ${
                            m.motivo === 'Caminho crítico'
                              ? 'is-crit'
                              : m.motivo === 'Pendência'
                                ? 'is-pend'
                                : m.natureza === 'optativa'
                                  ? 'is-opt'
                                  : 'is-normal'
                          }`}
                        >
                          {m.motivo}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  className={`btn ${op.rank === 1 ? 'btn-primary' : 'btn-outline'} ioc-apply-btn`}
                  onClick={() => {
                    onAplicar(op.selecionadas)
                    onFechar()
                  }}
                >
                  Aplicar no cronograma
                </button>
              </article>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
