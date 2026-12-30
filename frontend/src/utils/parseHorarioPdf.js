import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { SALA_REGEX, parseLinhaDisciplina } from './pdfRules.js'

export { SALA_REGEX, parseLinhaDisciplina }

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const SLOT_LABELS = new Set([
  '1M', '2M', '3M', '4M', '5M', '6M',
  '1T', '2T', '3T', '4T', '5T',
  '1N', '2N', '3N', '4N',
  '--',
])

const DIAS_VALIDOS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

const STOP_WORDS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'as', 'os',
  'em', 'para', 'com', 'um', 'uma', 'na', 'no', 'nas', 'nos', 'ao', 'a',
])

// Equivalências e aliases conhecidos entre os nomes do PDF aSc TimeTables e a matriz COM2023
const EXPLICIT_ALIASES = {
  'trabalho de conclusao de curso i': 'G05PFCOMP1.01',
  'trabalho de conclusao de curso ii': 'G05PFCOMP2.01',
  'python': 'G05PPYT0.01',
  'metaheuristicas multiobjetivos': 'G05HMHE0.01',
  'programacao de computadores ii': 'G05POOB0.01',
  'laboratorio programacao de computadores ii': 'G05LPOO0.01',
  'laboratorio de programacao de computadores ii': 'G05LPOO0.01',
  'aprendizado de maquina': 'GT05SIN011.1',
  'avaliacao de competencias em engenharia de computacao': 'GT05PPI006.1',
  'avaliacao de competencias em engenharia de': 'GT05PPI006.1',
  'programacao em linux': 'GT05FEC001.1',
  'projetos integradores para solucao de problemas reais': 'GT05PPI005.1',
  'tecnologias sociais digitais': 'GT05FEC002.1',
  'tecnologia sociais digitais': 'GT05FEC002.1',
}

function normalizarTexto(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\blab\.?\b/g, 'laboratorio')
    .replace(/\bfuncao\b/g, 'funcoes')
    .replace(/\bautonamos\b/g, 'automatos')
    .replace(/\btecnologia\b/g, 'tecnologias')
    .replace(/\bprog\.?\b/g, 'programacao')
    .replace(/\bcomp\.?\b/g, 'computadores')
    .replace(/\bpatra\b/g, 'para')
    .replace(/\bdesenvolvimeto\b/g, 'desenvolvimento')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function removerPrefixoTopicos(nome) {
  return String(nome || '').replace(/^T[ÓO]PICOS ESPECIAIS EM [^:]+:\s*/i, '').trim()
}

function tokenizar(str) {
  return normalizarTexto(str)
    .split(/\s+/)
    .filter(Boolean)
}

function romanToArabic(tok) {
  if (tok === 'ii') return '2'
  if (tok === 'iii') return '3'
  if (tok === 'iv') return '4'
  if (tok === 'i') return '1'
  return tok
}

function gerarAcronimo(nome) {
  const words = tokenizar(nome).filter((w) => !STOP_WORDS.has(w))
  return words
    .map((w) => {
      if (w === 'ii') return 'ii'
      if (w === 'iii') return 'iii'
      if (w === 'iv') return 'iv'
      if (w === 'i') return 'i'
      if (/^\d+$/.test(w)) return w
      return w[0]
    })
    .join('')
}

function gerarAcronimoComVariantes(nome) {
  const words = tokenizar(nome).filter((w) => !STOP_WORDS.has(w))
  const variants = new Set()

  // Variante padrão (ex.: LPOO, CFVVI, GAAL, PCOM2)
  const base = words
    .map((w) => (['i', 'ii', 'iii', 'iv'].includes(w) || /^\d+$/.test(w) ? w : w[0]))
    .join('')
  variants.add(base)

  // Variante com algarismos arábicos (ex.: I -> 1, II -> 2)
  const num = words
    .map((w) => (/^\d+$/.test(w) ? w : ['i', 'ii', 'iii', 'iv'].includes(w) ? romanToArabic(w) : w[0]))
    .join('')
  variants.add(num)

  // Variante sem sufixo I/1
  const noOne = base.replace(/i$/, '')
  if (noOne) variants.add(noOne)

  // Variante sem o primeiro token "lab"
  if (words[0] === 'laboratorio' && words.length > 1) {
    const rest = words.slice(1).map((w) => (['i', 'ii', 'iii'].includes(w) ? w : w[0])).join('')
    variants.add(`l${rest}`)
    variants.add(`lab${rest}`)
  }

  return [...variants]
}

export function matchSiglaToPageDisciplinas(siglaRaw, disciplinasDaPagina, cursoConfig = null) {
  if (!disciplinasDaPagina || disciplinasDaPagina.length === 0) return null

  const rawLower = String(siglaRaw || '')
    .replace(/^OPT\s*-\s*/i, '')
    .replace(/[.\s]+/g, '')
    .toLowerCase()
  const cleanSigla = rawLower.replace(/^e-/, '').replace(/_/g, '')
  const cleanSiglaNoNum = cleanSigla.replace(/2$/, 'ii').replace(/1$/, 'i')
  const cleanSiglaArabic = cleanSigla.replace(/ii$/, '2').replace(/i$/, '1')

  // 0. Alias explícito de sigla definido pelo curso (ex.: TEP_II, MECFRFA, MINCLUSIVA, ML, HM)
  const aliasesSigla = cursoConfig?.pdf?.aliasesSigla || {}
  const alvoAlias = aliasesSigla[rawLower] || aliasesSigla[cleanSigla] || aliasesSigla[rawLower.replace(/^e-/, '')]
  if (alvoAlias) {
    const normAlvo = normalizarTexto(alvoAlias)
    const foundExact = disciplinasDaPagina.find((d) => normalizarTexto(d.nomePdf).includes(normAlvo))
    if (foundExact) return foundExact
    let bestAlias = null
    let bestAliasScore = 0
    for (const d of disciplinasDaPagina) {
      const s = similaridadeTokens(normAlvo, d.nomePdf)
      if (s > bestAliasScore) {
        bestAliasScore = s
        bestAlias = d
      }
    }
    if (bestAlias && bestAliasScore >= 0.55) return bestAlias
  }

  // Casos diretos de sigla do aSc TimeTables
  if (cleanSigla === 'lpco2' || cleanSigla === 'lpcoii') {
    const found = disciplinasDaPagina.find((d) =>
      normalizarTexto(d.nomePdf).includes('laboratorio') &&
      normalizarTexto(d.nomePdf).includes('programacao de computadores ii'),
    )
    if (found) return found
  }
  if (cleanSigla === 'pcom2' || cleanSigla === 'pcomii') {
    const found = disciplinasDaPagina.find((d) =>
      !normalizarTexto(d.nomePdf).includes('laboratorio') &&
      normalizarTexto(d.nomePdf).includes('programacao de computadores ii'),
    )
    if (found) return found
  }
  if (cleanSigla === 'tccii' || cleanSigla === 'tcc2') {
    const found = disciplinasDaPagina.find((d) => normalizarTexto(d.nomePdf).includes('conclusao de curso ii'))
    if (found) return found
  }
  if (cleanSigla === 'tcci' || cleanSigla === 'tcc1') {
    const found = disciplinasDaPagina.find((d) => normalizarTexto(d.nomePdf).includes('conclusao de curso i'))
    if (found) return found
  }

  // 1. Nome exatamente igual (ex.: "Python")
  for (const d of disciplinasDaPagina) {
    const norm = normalizarTexto(d.nomePdf).replace(/\s+/g, '')
    if (norm === cleanSigla || norm.includes(cleanSigla) && cleanSigla.length >= 5) {
      return d
    }
  }

  // 2. Match exato de acrônimo (com variantes I/II <-> 1/2)
  let best = null
  let bestScore = -1
  for (const d of disciplinasDaPagina) {
    const variants = gerarAcronimoComVariantes(d.nomePdf)
    for (const v of variants) {
      if (v === cleanSigla || v === cleanSiglaNoNum || v === cleanSiglaArabic) {
        const isLabPdf = normalizarTexto(d.nomePdf).startsWith('laboratorio')
        const isLabSigla = cleanSigla.startsWith('l') && !cleanSigla.startsWith('lfa') && !cleanSigla.startsWith('lp')
        const score = 100 + (isLabPdf === isLabSigla ? 10 : 0) - d.nomePdf.length * 0.01
        if (score > bestScore) {
          bestScore = score
          best = d
        }
      }
    }
  }
  if (best) return best

  // 3. Prefixo de palavra única relevante (ex.: "Soc" -> "Introdução à Sociologia")
  for (const d of disciplinasDaPagina) {
    const tokens = tokenizar(d.nomePdf).filter((w) => !STOP_WORDS.has(w))
    if (tokens.some((t) => t.startsWith(cleanSigla) && cleanSigla.length >= 3)) {
      return d
    }
  }

  // 4. Acrônimo contendo ou sendo prefixo (ex.: "MHM" -> "Metaheurísticas Multiobjetivos", "LP" -> "Linguagens de Programação")
  for (const d of disciplinasDaPagina) {
    const acr = gerarAcronimo(d.nomePdf)
    const tokens = tokenizar(d.nomePdf).filter((w) => !STOP_WORDS.has(w))
    const initials = tokens.map((w) => w[0]).join('')
    if (
      acr.startsWith(cleanSigla) ||
      initials.startsWith(cleanSigla) ||
      cleanSigla.startsWith(initials) && initials.length >= 2
    ) {
      return d
    }
  }

  // 4b. Matching por prefixos de palavras concatenadas (ex.: MECFRFA -> Mec+Fr+Fa, TELAMEC -> Tel+A+Mec)
  if (cleanSigla.length >= 4) {
    const podeFormarPorPrefixos = (sig, tokens, ti = 0, si = 0) => {
      if (si === sig.length) return true
      if (ti === tokens.length) return false
      const tok = tokens[ti]
      // Opção de pular um token curto/opcional
      if (podeFormarPorPrefixos(sig, tokens, ti + 1, si)) return true
      const maxLen = Math.min(tok.length, sig.length - si)
      for (let len = maxLen; len >= 1; len--) {
        if (tok.startsWith(sig.slice(si, si + len))) {
          if (podeFormarPorPrefixos(sig, tokens, ti + 1, si + len)) return true
        }
      }
      return false
    }

    let bestPref = null
    let bestPrefScore = -1
    for (const d of disciplinasDaPagina) {
      const tokens = tokenizar(d.nomePdf).filter((w) => !STOP_WORDS.has(w))
      if (tokens.length === 0) continue
      const ok = podeFormarPorPrefixos(cleanSigla, tokens) || podeFormarPorPrefixos(cleanSiglaNoNum, tokens)
      if (ok) {
        const s = 40 - Math.abs(tokens.length - 3) - d.nomePdf.length * 0.01
        if (s > bestPrefScore) {
          bestPrefScore = s
          bestPref = d
        }
      }
    }
    if (bestPref) return bestPref
  }

  // 5. Subsequência das letras iniciais nas palavras
  for (const d of disciplinasDaPagina) {
    const norm = normalizarTexto(d.nomePdf).replace(/\s+/g, '')
    let i = 0
    for (const ch of norm) {
      if (ch === cleanSigla[i]) i++
      if (i === cleanSigla.length) break
    }
    if (i === cleanSigla.length) {
      const score = 20 - Math.abs(norm.length - cleanSigla.length) * 0.01
      if (score > bestScore) {
        bestScore = score
        best = d
      }
    }
  }

  return best
}

function similaridadeTokens(aStr, bStr) {
  const aTokens = tokenizar(aStr).filter((w) => !STOP_WORDS.has(w)).map(romanToArabic)
  const bTokens = tokenizar(bStr).filter((w) => !STOP_WORDS.has(w)).map(romanToArabic)
  if (aTokens.length === 0 || bTokens.length === 0) return 0
  const bSet = new Set(bTokens)
  let inter = 0
  for (const t of aTokens) {
    if (bSet.has(t)) inter++
  }
  return (2 * inter) / (aTokens.length + bTokens.length)
}

function matchDisciplinaToCurriculum(discPdf, grafo, cursoConfig = null) {
  const nodes = grafo?.nodes || []
  const optativas = grafo?.optativas || []
  const byCode = {}
  for (const n of nodes) byCode[n.codigo] = { ...n, natureza: 'obrigatoria' }
  for (const o of optativas) byCode[o.codigo] = { ...o, natureza: 'optativa', periodo: null }

  const normPdf = normalizarTexto(discPdf?.nomePdf || '')
  const prefixo = (discPdf?.prefixo || '').toUpperCase()
  const perRegex = cursoConfig?.pdf?.prefixoPeriodoRegex || /^EC(\d{2})$/
  const periodoMatch = prefixo.match(perRegex)
  const periodoHint = periodoMatch ? parseInt(periodoMatch[1], 10) : null
  const isOptHint = prefixo.includes('OPT') || prefixo.includes('TE')

  // 1. Alias explícito (cursoConfig tem prioridade sobre fallback)
  const aliasesNome = { ...EXPLICIT_ALIASES, ...(cursoConfig?.pdf?.aliasesNome || {}) }
  if (aliasesNome[normPdf] && byCode[aliasesNome[normPdf]]) {
    return byCode[aliasesNome[normPdf]]
  }

  // 2. Match exato normalizado (obrigatórias e optativas)
  const all = [
    ...nodes.map((n) => ({ ...n, natureza: 'obrigatoria' })),
    ...optativas.map((o) => ({ ...o, natureza: 'optativa', periodo: null })),
  ]

  for (const c of all) {
    const normFull = normalizarTexto(c.nome)
    const normClean = normalizarTexto(removerPrefixoTopicos(c.nome))
    if (normPdf === normFull || normPdf === normClean) {
      return c
    }
  }

  // 3. Fallback por similaridade de tokens com bônus de período/natureza
  let best = null
  let bestScore = 0
  const pdfIsLab = normPdf.startsWith('laboratorio')

  for (const c of all) {
    const cleanName = removerPrefixoTopicos(c.nome)
    const normCand = normalizarTexto(cleanName)
    const candIsLab = normCand.startsWith('laboratorio')

    let score = Math.max(
      similaridadeTokens(normPdf, c.nome),
      similaridadeTokens(normPdf, cleanName),
    )

    if (score < 0.45) continue

    if (pdfIsLab === candIsLab) score += 0.12
    else score -= 0.25

    if (periodoHint && c.periodo === periodoHint) score += 0.18
    if (isOptHint && c.natureza === 'optativa') score += 0.2

    // Evitar confundir "I" com "II" ou "Cálculo II" com "Cálculo III"
    const pdfTokens = tokenizar(normPdf).map(romanToArabic)
    const candTokens = tokenizar(normCand).map(romanToArabic)
    const pdfNums = pdfTokens.filter((t) => /^\d+$/.test(t)).join(',')
    const candNums = candTokens.filter((t) => /^\d+$/.test(t)).join(',')
    if (pdfNums && candNums && pdfNums !== candNums) {
      score -= 0.35
    }

    if (score > bestScore) {
      bestScore = score
      best = c
    }
  }

  return bestScore >= 0.68 ? best : null
}

function extrairGrupo(str) {
  const m = str.match(/(?:Grupo\s*(\d+)|\bG(\d+)\b)/i)
  if (!m) return null
  return `Grupo ${m[1] || m[2]}`
}

function buildPageDisciplinas(items, gridRightX, tableTopY) {
  const rightItems = items.filter((it) => it.x > gridRightX + 4 && it.yTop >= tableTopY && it.yTop < 555)
  rightItems.sort((a, b) => a.yTop - b.yTop || a.x - b.x)

  const lines = []
  for (const it of rightItems) {
    const last = lines[lines.length - 1]
    if (last && Math.abs(last.y - it.yTop) <= 4.5) {
      last.parts.push(it)
    } else {
      lines.push({ y: it.yTop, parts: [it] })
    }
  }

  const disciplinas = []
  for (const line of lines) {
    line.parts.sort((a, b) => a.x - b.x)
    const texto = line.parts.map((p) => p.str).join(' ')
    const parsed = parseLinhaDisciplina(texto)
    if (parsed) disciplinas.push(parsed)
  }
  return disciplinas
}

function buildSlotColumns(items) {
  const headerItems = items.filter(
    (it) => it.yTop >= 65 && it.yTop <= 98 && SLOT_LABELS.has(it.str),
  )
  headerItems.sort((a, b) => a.x - b.x)

  // Remover eventuais duplicatas muito próximas
  const cols = []
  for (const it of headerItems) {
    const cx = it.x + it.w / 2
    if (cols.length > 0 && Math.abs(cols[cols.length - 1].cx - cx) < 6) continue
    cols.push({
      label: it.str,
      x0: it.x,
      x1: it.x + it.w,
      cx,
      isBreak: it.str === '--',
    })
  }

  if (cols.length < 15) return null

  const halfFirst = cols.length > 1 ? (cols[1].cx - cols[0].cx) / 2 : 13
  const halfLast = cols.length > 1 ? (cols[cols.length - 1].cx - cols[cols.length - 2].cx) / 2 : 13

  return cols.map((col, idx) => {
    const start = idx === 0 ? col.cx - halfFirst : (cols[idx - 1].cx + col.cx) / 2
    const end = idx === cols.length - 1 ? col.cx + halfLast : (col.cx + cols[idx + 1].cx) / 2
    return { ...col, start, end }
  })
}

function buildDayRows(items) {
  const dayItems = items.filter(
    (it) => it.x < 46 && DIAS_VALIDOS.includes(it.str),
  )
  if (dayItems.length < 5) return null

  const ordered = DIAS_VALIDOS
    .map((dia) => {
      const found = dayItems.find((it) => it.str === dia)
      if (!found) return null
      // Em texto vertical do aSc TimeTables, yTop é a base ou centro; pegamos a distância entre linhas
      return { dia, cy: found.yTop - found.w * 0.45, rawY: found.yTop }
    })
    .filter(Boolean)

  if (ordered.length < 5) return null

  const totalRows = ordered.length // 5 (Seg–Sex) ou 6 (Seg–Sáb, padrão 2027.1)

  // Estimar altura uniforme da linha a partir das distâncias entre dias consecutivos
  const diffs = []
  for (let i = 1; i < ordered.length; i++) {
    diffs.push(ordered[i].rawY - ordered[i - 1].rawY)
  }
  const avgH = diffs.reduce((s, v) => s + v, 0) / diffs.length

  // A linha de "Segunda" começa logo abaixo do cabeçalho de horários (~122pt no layout A4 paisagem)
  const headerBottomCandidates = items
    .filter((it) => it.yTop >= 112 && it.yTop <= 126 && /^\d{1,2}:\d{2}$/.test(it.str))
    .map((it) => it.yTop)
  const firstRowTop = headerBottomCandidates.length > 0
    ? Math.max(...headerBottomCandidates) + 2.5
    : 122

  // Ajustar limite exato do fundo da tabela usando o rodapé "Horário criado:"
  const footerItem = items.find((it) => /Horário criado:/i.test(it.str))
  const exactBottom = footerItem ? footerItem.yTop - footerItem.h - 2 : firstRowTop + avgH * totalRows
  const rowH = Math.max(avgH * 0.9, (exactBottom - firstRowTop) / totalRows)

  return ordered.map((d, idx) => ({
    dia: d.dia,
    yStart: firstRowTop + idx * rowH,
    yEnd: firstRowTop + (idx + 1) * rowH,
  }))
}

function extractGridCards(items, cols, rows) {
  const gridLeftX = Math.max(46, cols[0].x0 - 4)
  const gridRightX = cols[cols.length - 1].end + 2
  const gridTopY = rows[0].yStart - 2
  const gridBottomY = rows[rows.length - 1].yEnd + 2

  const gridItems = items.filter((it) => {
    if (DIAS_VALIDOS.includes(it.str)) return false
    const cx = it.x + it.w / 2
    return it.x >= gridLeftX - 1 && cx <= gridRightX && it.yTop >= gridTopY && it.yTop <= gridBottomY
  })

  // Calcula limiar dinâmico de fonte para suportar tanto PDF 5 dias (~9.8pt) quanto PDF 6 dias com Sábado (~8.2pt)
  const maxGridH = gridItems.reduce((m, it) => Math.max(m, it.h || 0), 0)
  const bigThreshold = Math.max(6.2, Math.min(8.6, maxGridH * 0.82))
  const mergeDyMax = Math.max(12, maxGridH * 1.65)
  const salaOffsetY = Math.max(8, maxGridH * 1.15)

  const cards = []

  for (const row of rows) {
    const rowItems = gridItems.filter((it) => {
      const cy = it.yTop - it.h * 0.45
      return cy >= row.yStart - 2 && cy <= row.yEnd + 2
    })

    // Âncoras de sigla têm fonte maior do que sala/grupo/professor
    const rawBig = rowItems.filter((it) => it.h >= bigThreshold)
    const usedBig = new Set()
    const mergedBig = []

    // Ordenar topo->baixo, esquerda->direita
    rawBig.sort((a, b) => a.yTop - b.yTop || a.x - b.x)

    for (let i = 0; i < rawBig.length; i++) {
      if (usedBig.has(i)) continue
      const base = rawBig[i]
      usedBig.add(i)
      const parts = [base]

      // Mesclar continuações verticais próximas e horizontalmente alinhadas (ex.: "OPT -" + "TSD", "LPC" + "O2", "MINCLUSIV" + "A")
      for (let j = i + 1; j < rawBig.length; j++) {
        if (usedBig.has(j)) continue
        const cand = rawBig[j]
        const last = parts[parts.length - 1]
        const baseCx = base.x + base.w / 2
        const candCx = cand.x + cand.w / 2
        const dy = cand.yTop - last.yTop
        if (dy > 0 && dy <= mergeDyMax && Math.abs(candCx - baseCx) < 18) {
          parts.push(cand)
          usedBig.add(j)
        }
      }

      const sigla = parts
        .map((p) => p.str)
        .join('')
        .replace(/OPT-/i, 'OPT - ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^TCCII$/, 'TCCII')
        .replace(/^LPCO2$/, 'LPCO2')

      const minX = Math.min(...parts.map((p) => p.x))
      const maxX = Math.max(...parts.map((p) => p.x + p.w))
      const topY = Math.min(...parts.map((p) => p.yTop - p.h))
      const bottomY = Math.max(...parts.map((p) => p.yTop))

      mergedBig.push({
        sigla,
        parts,
        minX,
        maxX,
        cx: (minX + maxX) / 2,
        topY,
        bottomY,
        cy: (topY + bottomY) / 2,
      })
    }

    // Itens menores (sala, grupo, professor)
    const smallItems = rowItems.filter((it) => it.h < bigThreshold)

    // Para cada âncora, encontrar sua faixa horizontal aproximada e limites verticais entre âncoras empilhadas
    const cardObjs = mergedBig.map((anchor) => {
      // Âncoras na mesma coluna horizontal (sobrepostas no eixo X)
      const stacked = mergedBig
        .filter((other) => other !== anchor && Math.abs(other.cx - anchor.cx) < 28)
        .sort((a, b) => a.cy - b.cy)

      let subTop = row.yStart
      let subBottom = row.yEnd

      const above = stacked.filter((o) => o.cy < anchor.cy)
      const below = stacked.filter((o) => o.cy > anchor.cy)

      if (above.length > 0) {
        const nearestAbove = above[above.length - 1]
        subTop = (nearestAbove.bottomY + anchor.topY) / 2
      }
      if (below.length > 0) {
        const nearestBelow = below[0]
        subBottom = (anchor.bottomY + nearestBelow.topY) / 2
      }

      // Coluna inicial e final ao redor do centro da sigla (respeitando vizinhos laterais)
      const slotSpanStart = cols.find((c) => anchor.cx >= c.start && anchor.cx <= c.end)
      let xBandMin = anchor.minX - 24
      let xBandMax = anchor.maxX + 24
      if (slotSpanStart) {
        xBandMin = Math.min(xBandMin, slotSpanStart.start - 2)
        xBandMax = Math.max(xBandMax, slotSpanStart.end + 2)
      }

      // Limitar pelos vizinhos horizontais na mesma sub-faixa vertical
      for (const other of mergedBig) {
        if (other === anchor) continue
        const verticalOverlap = !(other.bottomY < subTop || other.topY > subBottom)
        if (!verticalOverlap) continue
        if (other.cx < anchor.cx && other.cx > anchor.cx - 75) {
          xBandMin = Math.max(xBandMin, (other.maxX + anchor.minX) / 2)
        }
        if (other.cx > anchor.cx && other.cx < anchor.cx + 75) {
          xBandMax = Math.min(xBandMax, (anchor.maxX + other.minX) / 2)
        }
      }

      return {
        anchor,
        subTop,
        subBottom,
        xBandMin,
        xBandMax,
        sala: null,
        grupo: null,
        profParts: [],
        allXMin: anchor.minX,
        allXMax: anchor.maxX,
      }
    })

    // Associar cada item pequeno ao card mais apropriado
    for (const sm of smallItems) {
      const smCx = sm.x + sm.w / 2
      const smCy = sm.yTop - sm.h * 0.45

      const candidates = cardObjs.filter(
        (c) =>
          smCx >= c.xBandMin - 6 &&
          smCx <= c.xBandMax + 6 &&
          smCy >= c.subTop - 6 &&
          smCy <= c.subBottom + 6,
      )

      if (candidates.length === 0) continue

      // Escolher o card cuja sigla tem menor distância ponderada (preferindo sobreposição horizontal direta)
      candidates.sort((a, b) => {
        const distA = Math.abs(smCx - a.anchor.cx) * 0.9 + Math.abs(smCy - a.anchor.cy) * 1.15
        const distB = Math.abs(smCx - b.anchor.cx) * 0.9 + Math.abs(smCy - b.anchor.cy) * 1.15
        return distA - distB
      })
      const target = candidates[0]

      target.allXMin = Math.min(target.allXMin, sm.x)
      target.allXMax = Math.max(target.allXMax, sm.x + sm.w)

      const isGrupo = /^(?:Grupo\s*\d+|G\d+)$/i.test(sm.str)
      const isSala = SALA_REGEX.test(sm.str) && smCx <= target.anchor.cx + 8 && sm.yTop <= target.anchor.topY + salaOffsetY

      if (isGrupo) {
        target.grupo = extrairGrupo(sm.str)
      } else if (isSala && !target.sala) {
        target.sala = sm.str
      } else if (sm.yTop >= target.anchor.topY + 4) {
        target.profParts.push(sm)
      }
    }

    // Converter cada card para slots de horário
    for (const c of cardObjs) {
      const touchedSlots = cols.filter((col) => {
        if (col.isBreak) return false
        const overlap = Math.min(c.allXMax, col.end - 1) - Math.max(c.allXMin, col.start + 1)
        return overlap >= 3
      })

      if (touchedSlots.length === 0) {
        const fallback = cols.find((col) => !col.isBreak && c.anchor.cx >= col.start && c.anchor.cx <= col.end)
        if (fallback) touchedSlots.push(fallback)
      }

      if (touchedSlots.length === 0) continue

      c.profParts.sort((a, b) => a.yTop - b.yTop || a.x - b.x)
      const professor = c.profParts.map((p) => p.str).join(' ').replace(/\s+/g, ' ').trim() || null

      cards.push({
        dia: row.dia,
        sigla: c.anchor.sigla,
        sala: c.sala,
        grupo: c.grupo,
        professor,
        slots: touchedSlots.map((s) => s.label),
      })
    }
  }

  return cards
}

export async function parseHorarioPdf(arrayBuffer, grafo, cursoConfig = null) {
  const data = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer)
  const doc = await pdfjsLib.getDocument({ data }).promise

  const paginasProcessadas = []
  const paginasVistas = new Set()
  const avisos = []
  const ofertasMap = new Map()
  const periodosSet = new Set()
  let paginasIgnoradasOutrosCursos = 0
  let criadoEm = null

  const matchTituloCurso = cursoConfig?.pdf?.matchTitulo || null

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const viewport = page.getViewport({ scale: 1 })
    const content = await page.getTextContent()

    const items = content.items
      .filter((it) => it.str && it.str.trim())
      .map((it) => ({
        str: it.str.trim(),
        x: it.transform[4],
        yTop: viewport.height - it.transform[5],
        w: it.width || 0,
        h: Math.abs(it.height || it.transform[3] || 0),
      }))

    const titulo = items
      .filter((it) => it.yTop < 38)
      .sort((a, b) => a.x - b.x)
      .map((it) => it.str)
      .join(' ')
      .trim()

    if (!criadoEm) {
      const criadoItem = items.find((it) => /Horário criado:/i.test(it.str))
      if (criadoItem) {
        const m = criadoItem.str.match(/(\d{2}\/\d{2}\/\d{4})/)
        if (m) criadoEm = m[1]
      }
    }

    // Filtra automaticamente páginas de outros cursos quando o PDF contém todo o campus (ex.: 2027.1)
    let infoTitulo = null
    if (matchTituloCurso) {
      infoTitulo = matchTituloCurso(titulo)
      if (!infoTitulo.pertence) {
        paginasIgnoradasOutrosCursos++
        continue
      }
    }

    const pageKey = `${titulo}::${items.filter((it) => it.x > 45 && it.x < 605 && it.yTop > 120 && it.yTop < 570).map((it) => it.str).sort().join('|')}`
    if (paginasVistas.has(pageKey)) {
      avisos.push(`Página ${p} ("${titulo}") ignorada por ser duplicata de uma página anterior.`)
      continue
    }
    paginasVistas.add(pageKey)

    const cols = buildSlotColumns(items)
    const rows = buildDayRows(items)

    if (!cols || !rows) {
      avisos.push(`Página ${p} ("${titulo}") não segue o padrão de grade aSc TimeTables.`)
      continue
    }

    const origemMatch = titulo.match(/Horário:\s*(.+)$/i)
    const origemRaw = origemMatch ? origemMatch[1].trim() : `Pág ${p}`
    let origem = infoTitulo?.origem || origemRaw
    let paginaPeriodo = infoTitulo?.periodo ?? null
    if (!infoTitulo) {
      const ecMatch = origemRaw.match(/Eng\.\s*Computação\s*(\d+)/i)
      if (ecMatch) {
        paginaPeriodo = parseInt(ecMatch[1], 10)
        origem = `EC${String(paginaPeriodo).padStart(2, '0')}`
      }
    }

    const gridRightX = cols[cols.length - 1].end
    const disciplinasDaPagina = buildPageDisciplinas(items, gridRightX, rows[0].yStart - 6)
    const cards = extractGridCards(items, cols, rows)

    // Ignora silenciosamente páginas vazias (ex.: períodos pares em semestre ímpar)
    if (cards.length === 0) {
      continue
    }

    if (paginaPeriodo !== null) periodosSet.add(paginaPeriodo)

    paginasProcessadas.push({
      pagina: p,
      titulo,
      origem,
      disciplinas: disciplinasDaPagina.length,
      aulasExtraidas: cards.length,
    })

    for (const card of cards) {
      const discPdf = matchSiglaToPageDisciplinas(card.sigla, disciplinasDaPagina, cursoConfig)
      const discMatriz = discPdf ? matchDisciplinaToCurriculum(discPdf, grafo, cursoConfig) : null

      const codigo = discMatriz
        ? discMatriz.codigo
        : `PDF:${origem}:${card.sigla.replace(/\s+/g, '')}`

      if (!discMatriz) {
        avisos.push(`Sigla "${card.sigla}" (${origem}) não vinculada automaticamente à matriz ${cursoConfig?.sigla || 'COM2023'}.`)
      }

      if (!ofertasMap.has(codigo)) {
        const ehOpt = Boolean(infoTitulo?.ehOptativa) || /OPT|TE\b/i.test(origem)
        ofertasMap.set(codigo, {
          codigo,
          sigla: card.sigla.replace(/^OPT\s*-\s*/i, '').trim(),
          nome: discMatriz?.nome || discPdf?.nomePdf || card.sigla,
          nomePdf: discPdf?.nomePdf || card.sigla,
          natureza: discMatriz?.natureza || (ehOpt ? 'optativa' : 'obrigatoria'),
          periodo: discMatriz?.periodo ?? paginaPeriodo,
          carga_horaria: discMatriz?.carga_horaria ?? (discPdf?.quantidade ? discPdf.quantidade * 15 : null),
          quantidadeAulas: discPdf?.quantidade ?? null,
          vinculadaMatriz: Boolean(discMatriz),
          origens: new Set(),
          turmasMap: new Map(),
        })
      }

      const oferta = ofertasMap.get(codigo)
      oferta.origens.add(origem)

      const grupoLabel = card.grupo || 'Única'
      const isFlex = Boolean(infoTitulo?.ehFlex) || origem === 'FLEX'
      const turmaKey = isFlex ? `FLEX · ${grupoLabel}` : `${origem} · ${grupoLabel}`
      const turmaId = `${origem}:${grupoLabel}`

      if (!oferta.turmasMap.has(turmaId)) {
        oferta.turmasMap.set(turmaId, {
          id: turmaId,
          label: oferta.origens.size > 1 || isFlex ? turmaKey : grupoLabel,
          grupo: grupoLabel,
          origem,
          isFlex,
          encontros: [],
        })
      }

      const turma = oferta.turmasMap.get(turmaId)
      turma.encontros.push({
        dia: card.dia,
        slots: card.slots,
        sala: card.sala,
        professor: card.professor,
      })
    }
  }

  // Finalizar ofertas e ordenar turmas (ECxx antes de FLEX, Grupo 1 antes de Grupo 2)
  const ofertas = [...ofertasMap.values()].map((o) => {
    const turmas = [...o.turmasMap.values()]
      .map((t) => {
        const totalSlots = t.encontros.reduce((acc, e) => acc + e.slots.length, 0)
        const displayLabel =
          o.origens.size > 1 || t.isFlex
            ? `${t.origem} · ${t.grupo}`
            : t.grupo
        return {
          id: t.id,
          label: displayLabel,
          grupo: t.grupo,
          origem: t.origem,
          isFlex: t.isFlex,
          totalSlots,
          encontros: t.encontros.sort(
            (a, b) => DIAS_VALIDOS.indexOf(a.dia) - DIAS_VALIDOS.indexOf(b.dia),
          ),
        }
      })
      .sort((a, b) => {
        if (a.isFlex !== b.isFlex) return a.isFlex ? 1 : -1
        return a.label.localeCompare(b.label, 'pt-BR', { numeric: true })
      })

    return {
      codigo: o.codigo,
      sigla: o.sigla,
      nome: o.nome,
      nomePdf: o.nomePdf,
      natureza: o.natureza,
      periodo: o.periodo,
      carga_horaria: o.carga_horaria,
      quantidadeAulas: o.quantidadeAulas,
      vinculadaMatriz: o.vinculadaMatriz,
      origens: [...o.origens],
      turmas,
    }
  })

  // Ordenar por período (obrigatórias primeiro) e nome
  ofertas.sort((a, b) => {
    if (a.natureza !== b.natureza) return a.natureza === 'obrigatoria' ? -1 : 1
    if ((a.periodo ?? 99) !== (b.periodo ?? 99)) return (a.periodo ?? 99) - (b.periodo ?? 99)
    return a.nome.localeCompare(b.nome, 'pt-BR')
  })

  const periodosNoPdf = [...periodosSet].sort((a, b) => a - b)

  let temSabado = false
  let temNoite = false
  for (const o of ofertas) {
    for (const t of o.turmas || []) {
      for (const e of t.encontros || []) {
        if (e.dia === 'Sábado') temSabado = true
        if ((e.slots || []).some((s) => s.endsWith('N'))) temNoite = true
      }
    }
  }

  let paridadeDetectada = null
  if (periodosNoPdf.length > 0) {
    const impares = periodosNoPdf.filter((p) => p % 2 === 1).length
    const pares = periodosNoPdf.length - impares
    if (impares > 0 && pares === 0) paridadeDetectada = 'impar'
    else if (pares > 0 && impares === 0) paridadeDetectada = 'par'
  }

  const nomeCurso = cursoConfig?.nomeCurto || 'Eng. Computação'

  return {
    titulo: periodosNoPdf.length > 0 ? `${nomeCurso} · ${periodosNoPdf.map((p) => `${p}º`).join(', ')}` : 'Horários importados',
    criadoEm,
    periodosNoPdf,
    temSabado,
    temNoite,
    paridadeDetectada,
    paginasIgnoradasOutrosCursos,
    ofertas,
    paginasProcessadas,
    avisos: [...new Set(avisos)],
  }
}
