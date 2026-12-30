const STOP_WORDS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'as', 'os',
  'em', 'para', 'com', 'um', 'uma', 'na', 'no', 'nas', 'nos', 'ao',
])

const STATUS_APROV_RX = /\b(APR|APRN|APROV|APROVADO|APROVADA|DISP|DISPENSADO|DISPENSADA|CUMP|CUMPRIDO|CUMPRIDA|TRANSF|TRANSFERIDO)\b/i
const STATUS_MATR_RX = /\b(MATR|MATRICULADO|MATRICULADA)\b/i
const STATUS_REPR_RX = /\b(REP|REPF|REPMF|REPR|REPROVADO|REPROVADA|TRANC|TRANCADO|CANCEL|CANCELADO|DESIST|INDEFERIDO)\b/i
const CODIGO_RX = /\b([A-Z]{1,4}\d{0,2}[A-Z0-9]{2,}(?:\.\d+)?)\b/g

function romanToArabic(tok) {
  if (tok === 'ii') return '2'
  if (tok === 'iii') return '3'
  if (tok === 'iv') return '4'
  if (tok === 'i') return '1'
  return tok
}

export function normalizarNomeHistorico(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\blab\.?\b/g, 'laboratorio')
    .replace(/\bprog\.?\b/g, 'programacao')
    .replace(/\bcomp\.?\b/g, 'computadores')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function tokenizar(str) {
  return normalizarNomeHistorico(str)
    .split(/\s+/)
    .filter((w) => w && !STOP_WORDS.has(w))
    .map(romanToArabic)
}

function similaridadeTokens(tokensA, tokensB) {
  if (tokensA.length === 0 || tokensB.length === 0) return 0
  const bSet = new Set(tokensB)
  let inter = 0
  for (const t of tokensA) {
    if (bSet.has(t)) inter++
  }
  return (2 * inter) / (tokensA.length + tokensB.length)
}

export function classificarStatusLinha(linha) {
  const txt = String(linha || '')
  if (STATUS_REPR_RX.test(txt)) return 'reprovada'
  if (STATUS_MATR_RX.test(txt)) return 'em_curso'
  if (STATUS_APROV_RX.test(txt)) return 'aprovada'
  return null
}

/**
 * Faz o parse puro das linhas extraídas de um Histórico Escolar (SIGAA) e
 * cruza com as obrigatórias (`grafo.nodes`) e optativas (`grafo.optativas`).
 */
export function parseHistoricoLinhas(linhas, grafo) {
  const nodes = grafo?.nodes || []
  const optativas = grafo?.optativas || []

  const catalogoPorCodigo = new Map()
  const catalogoLista = []

  for (const n of nodes) {
    const entry = {
      codigo: n.codigo,
      nome: n.nome,
      periodo: n.periodo,
      carga_horaria: n.carga_horaria || 0,
      natureza: 'obrigatoria',
      norm: normalizarNomeHistorico(n.nome),
      tokens: tokenizar(n.nome),
    }
    catalogoPorCodigo.set(n.codigo.toUpperCase(), entry)
    catalogoLista.push(entry)
  }
  for (const o of optativas) {
    const entry = {
      codigo: o.codigo,
      nome: o.nome,
      periodo: null,
      carga_horaria: o.carga_horaria || 0,
      natureza: 'optativa',
      norm: normalizarNomeHistorico(o.nome),
      tokens: tokenizar(o.nome),
    }
    catalogoPorCodigo.set(o.codigo.toUpperCase(), entry)
    catalogoLista.push(entry)
  }

  const aprovadasObr = new Set()
  const optativasAprov = new Set()
  const emCurso = new Set()
  const reprovadas = new Set()
  const reconhecidas = []

  for (const rawLinha of linhas || []) {
    const linha = String(rawLinha || '').replace(/\s+/g, ' ').trim()
    if (linha.length < 6) continue

    const status = classificarStatusLinha(linha)
    if (!status) continue

    // 1. Tenta casar pelo código exato do componente curricular
    let encontrada = null
    const matchesCod = linha.toUpperCase().match(CODIGO_RX) || []
    for (const candCod of matchesCod) {
      if (catalogoPorCodigo.has(candCod)) {
        encontrada = catalogoPorCodigo.get(candCod)
        break
      }
    }

    // 2. Fallback por nome normalizado (contenção exata ou similaridade >= 0.82)
    if (!encontrada) {
      const normLinha = normalizarNomeHistorico(linha)
      const exactHits = catalogoLista
        .filter((c) => c.norm.length >= 6 && normLinha.includes(c.norm))
        .sort((a, b) => b.norm.length - a.norm.length)

      if (exactHits.length > 0) {
        encontrada = exactHits[0]
      } else {
        // Remove trechos comuns de período/nota/status para melhorar similaridade
        const limpa = linha
          .replace(/\b\d{4}\.[12]\b/g, ' ')
          .replace(/\b\d{1,3}(?:[.,]\d)?\b/g, ' ')
          .replace(STATUS_APROV_RX, ' ')
          .replace(STATUS_MATR_RX, ' ')
          .replace(STATUS_REPR_RX, ' ')
        const tokLinha = tokenizar(limpa)
        let best = null
        let bestScore = 0
        for (const c of catalogoLista) {
          if (c.tokens.length === 0) continue
          const s = similaridadeTokens(tokLinha, c.tokens)
          if (s > bestScore) {
            bestScore = s
            best = c
          }
        }
        if (best && bestScore >= 0.82) {
          encontrada = best
        }
      }
    }

    if (!encontrada) continue

    reconhecidas.push({ codigo: encontrada.codigo, nome: encontrada.nome, status, natureza: encontrada.natureza })

    if (status === 'aprovada') {
      if (encontrada.natureza === 'obrigatoria') {
        aprovadasObr.add(encontrada.codigo)
      } else {
        optativasAprov.add(encontrada.codigo)
      }
      reprovadas.delete(encontrada.codigo)
    } else if (status === 'em_curso') {
      emCurso.add(encontrada.codigo)
    } else if (status === 'reprovada') {
      if (!aprovadasObr.has(encontrada.codigo) && !optativasAprov.has(encontrada.codigo)) {
        reprovadas.add(encontrada.codigo)
      }
    }
  }

  // Sugere o período atual com base no maior período onde o aluno concluiu ao menos metade das matérias + 1
  const nodesByPer = new Map()
  for (const n of nodes) {
    if (!nodesByPer.has(n.periodo)) nodesByPer.set(n.periodo, [])
    nodesByPer.get(n.periodo).push(n.codigo)
  }
  const maxPeriodo = Math.max(...[...nodesByPer.keys()], 1)
  let ultimoCompleto = 0
  for (const [per, cods] of [...nodesByPer.entries()].sort((a, b) => a[0] - b[0])) {
    const feitas = cods.filter((c) => aprovadasObr.has(c)).length
    if (feitas >= Math.ceil(cods.length * 0.5)) {
      ultimoCompleto = per
    }
  }
  const periodoSugerido = Math.min(maxPeriodo, Math.max(1, ultimoCompleto + 1))

  const avisos = []
  if (aprovadasObr.size === 0 && optativasAprov.size === 0 && emCurso.size === 0) {
    avisos.push('Nenhuma disciplina desta matriz foi identificada no PDF. Verifique se o histórico é deste curso.')
  }

  return {
    aprovadasObrigatorias: [...aprovadasObr],
    optativasAprovadas: [...optativasAprov],
    emCurso: [...emCurso],
    reprovadas: [...reprovadas],
    periodoSugerido,
    totalLinhasReconhecidas: reconhecidas.length,
    avisos,
  }
}
