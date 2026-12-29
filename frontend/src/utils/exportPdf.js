import { jsPDF } from 'jspdf'

const SVG_W = 1680
const SVG_H = 1188

const HEADER_H = 80
const FOOTER_H = 36
const CANVAS_TOP = HEADER_H
const CANVAS_BOTTOM = SVG_H - FOOTER_H

const COLORS = {
  navy: '#1e2d3d',
  navyMid: '#27394d',
  navyBorder: '#2f455c',
  navyAccent: '#7fb3d5',
  navyText: '#f3f6f9',
  navyMuted: '#b7c8da',
  paper: '#f7f5f0',
  colBg: '#fcfbf8',
  colBorder: '#d8d3c8',
  colHeaderBg: '#e7eef4',
  colHeaderBorder: '#cad7e3',
  cardBg: '#ffffff',
  text: '#1f1d1a',
  textMuted: '#5c574f',
  textSubtle: '#7e786e',
  critico: '#a62639',
  criticoSoft: '#fbedef',
  alto: '#c45d27',
  altoSoft: '#fdf1e9',
  moderado: '#b88c2e',
  moderadoSoft: '#fbf5e6',
  baixo: '#5f8d7b',
  baixoSoft: '#eef5f2',
  coMutuo: '#4a5596',
  coUni: '#3b6e8c',
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function corRisco(nivel) {
  if (nivel === 'critico') return { bar: COLORS.critico, soft: COLORS.criticoSoft }
  if (nivel === 'alto') return { bar: COLORS.alto, soft: COLORS.altoSoft }
  if (nivel === 'moderado') return { bar: COLORS.moderado, soft: COLORS.moderadoSoft }
  return { bar: COLORS.baixo, soft: COLORS.baixoSoft }
}

function corAresta(edge) {
  if (edge.bidirecional) return { key: 'coMutuo', color: COLORS.coMutuo, width: 1.8, dash: '4 3', priority: 3 }
  if (edge.tipo === 'corequisito') return { key: 'coUni', color: COLORS.coUni, width: 1.5, dash: '4 3', priority: 2 }
  if (edge.gap_periodos <= 1) return { key: 'gap1', color: COLORS.critico, width: 2.0, dash: '', priority: 4 }
  if (edge.gap_periodos === 2) return { key: 'gap2', color: COLORS.alto, width: 1.65, dash: '', priority: 2 }
  return { key: 'gap3', color: COLORS.moderado, width: 1.35, dash: '', priority: 1 }
}

function wrapLines(text, maxChars = 17, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ['']
  const lines = []
  let current = ''

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (candidate.length <= maxChars || !current) {
      current = candidate
    } else {
      lines.push(current)
      current = word
      if (lines.length === maxLines - 1) break
    }
  }

  const consumed = lines.join(' ').split(/\s+/).filter(Boolean).length
  const rest = words.slice(consumed).join(' ')
  if (rest) {
    lines.push(rest.length > maxChars ? `${rest.slice(0, maxChars - 1).trim()}…` : rest)
  } else if (current && lines.length < maxLines) {
    lines.push(current)
  }

  return lines.slice(0, maxLines)
}

function buildEdgePath(edge, r1, r2, outOff, inOff) {
  if (edge.bidirecional) {
    const sameCol = Math.abs(r1.cx - r2.cx) < 12
    if (sameCol) {
      const upper = r1.top < r2.top ? r1 : r2
      const lower = r1.top < r2.top ? r2 : r1
      const x = r1.right - 22
      return `M ${x} ${upper.bottom} L ${x} ${lower.top}`
    }
    const sx = r1.right
    const sy = r1.cy
    const tx = r2.left
    const ty = r2.cy
    const dx = Math.max(24, Math.abs(tx - sx) * 0.45)
    return `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`
  }

  const sx = r1.right
  const sy = r1.cy + outOff
  const tx = r2.left
  const ty = r2.cy + inOff

  const leadOut = sx + 6
  const leadIn = tx - 7
  const span = tx - sx

  if (edge.gap_periodos >= 2) {
    const dir = ty >= sy ? 1 : -1
    const dy = Math.abs(ty - sy)
    const arch = Math.min(34, Math.max(18, edge.gap_periodos * 8))
    const offset = dy < 16 ? -arch : dir * arch * 0.55
    const midX = (leadOut + leadIn) / 2
    const c1y = sy + offset
    const c2y = ty + offset
    return `M ${sx} ${sy} L ${leadOut} ${sy} C ${midX * 0.55 + leadOut * 0.45} ${c1y}, ${midX * 0.55 + leadIn * 0.45} ${c2y}, ${leadIn} ${ty} L ${tx} ${ty}`
  }

  const tension = Math.max(20, Math.min(54, span * 0.48))
  return `M ${sx} ${sy} L ${leadOut} ${sy} C ${leadOut + tension} ${sy}, ${leadIn - tension} ${ty}, ${leadIn} ${ty} L ${tx} ${ty}`
}

function buildSvg({ grafo, nodesPorPeriodo, abreviarNome, codigoCurto }) {
  const padX = 22
  const colGap = 24
  const numCols = 10
  const colW = (SVG_W - padX * 2 - colGap * (numCols - 1)) / numCols
  const colInnerPad = 7
  const colHeaderH = 38
  const colTop = CANVAS_TOP + 16
  const colH = CANVAS_BOTTOM - CANVAS_TOP - 32
  const cardTopStart = colTop + colHeaderH + 10
  const availCardsH = colTop + colH - colInnerPad - cardTopStart
  const maxSlots = 9
  const rowGap = 14
  const cardH = (availCardsH - rowGap * (maxSlots - 1)) / maxSlots
  const cardW = colW - colInnerPad * 2

  const rects = {}
  const colMarkup = []
  const cardMarkup = []

  grafo.periodos.forEach((per, idx) => {
    const x = padX + idx * (colW + colGap)
    const parityLabel = per.paridade === 'impar' ? 'Ímpar' : 'Par'
    const parityColor = per.paridade === 'impar' ? COLORS.coUni : COLORS.coMutuo

    colMarkup.push(`
      <g>
        <rect x="${x.toFixed(1)}" y="${colTop.toFixed(1)}" width="${colW.toFixed(1)}" height="${colH.toFixed(1)}" rx="6" fill="${COLORS.colBg}" stroke="${COLORS.colBorder}" stroke-width="1" />
        <path d="M ${x.toFixed(1)} ${(colTop + 6).toFixed(1)} Q ${x.toFixed(1)} ${colTop.toFixed(1)} ${(x + 6).toFixed(1)} ${colTop.toFixed(1)} L ${(x + colW - 6).toFixed(1)} ${colTop.toFixed(1)} Q ${(x + colW).toFixed(1)} ${colTop.toFixed(1)} ${(x + colW).toFixed(1)} ${(colTop + 6).toFixed(1)} L ${(x + colW).toFixed(1)} ${(colTop + colHeaderH).toFixed(1)} L ${x.toFixed(1)} ${(colTop + colHeaderH).toFixed(1)} Z" fill="${COLORS.colHeaderBg}" />
        <line x1="${x.toFixed(1)}" y1="${(colTop + colHeaderH).toFixed(1)}" x2="${(x + colW).toFixed(1)}" y2="${(colTop + colHeaderH).toFixed(1)}" stroke="${COLORS.colHeaderBorder}" stroke-width="1" />
        <text x="${(x + colW / 2).toFixed(1)}" y="${(colTop + 17).toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="13" font-weight="700" fill="${COLORS.text}">${per.periodo}º Período</text>
        <text x="${(x + colW / 2).toFixed(1)}" y="${(colTop + 31).toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="9.5" fill="${COLORS.textSubtle}">
          <tspan fill="${parityColor}" font-weight="600">${parityLabel}</tspan> · ${per.carga_horaria_total}h
        </text>
      </g>
    `)

    const list = nodesPorPeriodo[per.periodo] || []
    list.forEach((node, rowIdx) => {
      const cxLeft = x + colInnerPad
      const cyTop = cardTopStart + rowIdx * (cardH + rowGap)
      rects[node.codigo] = {
        left: cxLeft,
        right: cxLeft + cardW,
        top: cyTop,
        bottom: cyTop + cardH,
        cx: cxLeft + cardW / 2,
        cy: cyTop + cardH / 2,
      }

      const risco = corRisco(node.metricas?.nivel_risco)
      const lines = wrapLines(abreviarNome(node.nome), 17, 2)
      const score = Number(node.metricas?.score_criticidade ?? 0).toFixed(0)
      const sub = `${codigoCurto(node.codigo)}${node.eh_laboratorio ? ' · Lab' : ''}`
      const textCenterX = cxLeft + cardW / 2 + 1
      const titleY = lines.length === 1 ? cyTop + cardH * 0.48 : cyTop + cardH * 0.34

      cardMarkup.push(`
        <g>
          <rect x="${cxLeft.toFixed(1)}" y="${cyTop.toFixed(1)}" width="${cardW.toFixed(1)}" height="${cardH.toFixed(1)}" rx="5" fill="${COLORS.cardBg}" stroke="${COLORS.colBorder}" stroke-width="1" />
          <path d="M ${cxLeft.toFixed(1)} ${(cyTop + 5).toFixed(1)} Q ${cxLeft.toFixed(1)} ${cyTop.toFixed(1)} ${(cxLeft + 4).toFixed(1)} ${cyTop.toFixed(1)} L ${(cxLeft + 4).toFixed(1)} ${(cyTop + cardH).toFixed(1)} Q ${cxLeft.toFixed(1)} ${(cyTop + cardH).toFixed(1)} ${cxLeft.toFixed(1)} ${(cyTop + cardH - 5).toFixed(1)} Z" fill="${risco.bar}" />
          ${lines
            .map(
              (line, li) =>
                `<text x="${textCenterX.toFixed(1)}" y="${(titleY + li * 13.5).toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="11.2" font-weight="600" fill="${COLORS.text}">${esc(line)}</text>`
            )
            .join('')}
          <text x="${(cxLeft + 9).toFixed(1)}" y="${(cyTop + cardH - 11).toFixed(1)}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8.6" font-weight="500" fill="${COLORS.textSubtle}">${esc(sub)}</text>
          <rect x="${(cxLeft + cardW - 26).toFixed(1)}" y="${(cyTop + cardH - 21).toFixed(1)}" width="20" height="13" rx="3" fill="${risco.soft}" />
          <text x="${(cxLeft + cardW - 16).toFixed(1)}" y="${(cyTop + cardH - 11.5).toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="8.2" font-weight="700" fill="${risco.bar}">${esc(score)}</text>
        </g>
      `)
    })
  })

  // Port fan-out so multiple lines leaving/entering the same card stay separated
  const outGroups = {}
  const inGroups = {}
  const validEdges = grafo.edges.filter((e) => !e.bidirecional && rects[e.source] && rects[e.target])
  for (const e of validEdges) {
    ;(outGroups[e.source] ||= []).push(e)
    ;(inGroups[e.target] ||= []).push(e)
  }

  const outOffsets = {}
  const inOffsets = {}
  const assignOffsets = (groups, isOut, target) => {
    for (const list of Object.values(groups)) {
      if (list.length <= 1) {
        target[list[0].id] = 0
        continue
      }
      list.sort((a, b) => {
        const ra = rects[isOut ? a.target : a.source]
        const rb = rects[isOut ? b.target : b.source]
        return (ra?.cy || 0) - (rb?.cy || 0)
      })
      const span = Math.min(20, (list.length - 1) * 5.2)
      list.forEach((e, idx) => {
        const frac = idx / (list.length - 1) - 0.5
        target[e.id] = Math.max(-10, Math.min(10, frac * span))
      })
    }
  }
  assignOffsets(outGroups, true, outOffsets)
  assignOffsets(inGroups, false, inOffsets)

  const sortedEdges = [...grafo.edges]
    .filter((e) => rects[e.source] && rects[e.target])
    .sort((a, b) => {
      const sa = corAresta(a)
      const sb = corAresta(b)
      return sa.priority - sb.priority || (b.gap_periodos || 0) - (a.gap_periodos || 0)
    })

  const edgeMarkup = sortedEdges
    .map((edge) => {
      const r1 = rects[edge.source]
      const r2 = rects[edge.target]
      const st = corAresta(edge)
      const d = buildEdgePath(edge, r1, r2, outOffsets[edge.id] || 0, inOffsets[edge.id] || 0)
      const dashAttr = st.dash ? ` stroke-dasharray="${st.dash}"` : ''
      const markerAttr = edge.bidirecional ? '' : ` marker-end="url(#pdf-arrow-${st.key})"`
      const opacity = edge.bidirecional ? 0.9 : edge.gap_periodos <= 1 ? 0.88 : edge.gap_periodos === 2 ? 0.78 : 0.66

      return `
        <g>
          <path d="${d}" fill="none" stroke="${COLORS.paper}" stroke-width="${(st.width + 2.8).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.88" />
          <path d="${d}" fill="none" stroke="${st.color}" stroke-width="${st.width.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"${dashAttr}${markerAttr} />
        </g>
      `
    })
    .join('')

  const markerDefs = [
    ['gap1', COLORS.critico],
    ['gap2', COLORS.alto],
    ['gap3', COLORS.moderado],
    ['coUni', COLORS.coUni],
  ]
    .map(
      ([key, color]) => `
        <marker id="pdf-arrow-${key}" markerWidth="9" markerHeight="9" refX="7.5" refY="4.5" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M 1 1.4 L 8 4.5 L 1 7.6 L 2.8 4.5 Z" fill="${color}" />
        </marker>
      `
    )
    .join('')

  const legendItems = [
    { label: 'Crítico · gap 1', color: COLORS.critico, dashed: false, arrow: true },
    { label: 'Alto · gap 2', color: COLORS.alto, dashed: false, arrow: true },
    { label: 'Moderado · gap 3+', color: COLORS.moderado, dashed: false, arrow: true },
    { label: 'Baixo', color: COLORS.baixo, dashed: false, arrow: false },
    { label: 'Co-req Teoria ↔ Lab', color: COLORS.coMutuo, dashed: true, arrow: false },
  ]

  let lx = SVG_W - 22 - 568
  const legendMarkup = legendItems
    .map((item) => {
      const x = lx
      lx += item.label.length * 5.8 + 34
      if (!item.arrow && !item.dashed) {
        return `
          <g transform="translate(${x.toFixed(1)}, 42)">
            <circle cx="5" cy="0" r="4" fill="${item.color}" />
            <text x="14" y="3.5" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="10" font-weight="500" fill="${COLORS.navyText}">${esc(item.label)}</text>
          </g>
        `
      }
      return `
        <g transform="translate(${x.toFixed(1)}, 42)">
          <line x1="0" y1="0" x2="18" y2="0" stroke="${item.color}" stroke-width="2.4" stroke-linecap="round"${item.dashed ? ' stroke-dasharray="4 2.5"' : ''} />
          ${item.arrow ? `<path d="M 14 -3.2 L 20 0 L 14 3.2 Z" fill="${item.color}" />` : ''}
          <text x="25" y="3.5" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="10" font-weight="500" fill="${COLORS.navyText}">${esc(item.label)}</text>
        </g>
      `
    })
    .join('')

  const dataStr = new Date().toLocaleDateString('pt-BR')

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_W} ${SVG_H}" width="${SVG_W}" height="${SVG_H}">
      <defs>${markerDefs}</defs>

      <!-- Background Paper -->
      <rect x="0" y="0" width="${SVG_W}" height="${SVG_H}" fill="${COLORS.paper}" />

      <!-- Header (Prussian Navy) -->
      <rect x="0" y="0" width="${SVG_W}" height="${HEADER_H}" fill="${COLORS.navy}" />
      <rect x="22" y="19" width="76" height="22" rx="4" fill="${COLORS.navyAccent}" />
      <text x="60" y="34" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="700" fill="#0f1720">COM2023</text>
      <text x="110" y="36" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="19" font-weight="700" fill="${COLORS.navyText}">Engenharia de Computação — Grade Curricular (UFCIMG · Divinópolis)</text>
      <text x="22" y="61" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="12" fill="${COLORS.navyMuted}">62 obrigatórias · 3105h · 89 ligações (74 pré-requisitos, 12 pares Teoria ↔ Lab, 3 co-req.) · Maior cadeia: ${grafo.resumo?.maior_cadeia_periodos ?? 7} períodos</text>

      <!-- Inline Legend -->
      <rect x="${(SVG_W - 606).toFixed(1)}" y="24" width="584" height="36" rx="6" fill="${COLORS.navyMid}" stroke="${COLORS.navyBorder}" stroke-width="1" />
      ${legendMarkup}

      <!-- Columns -->
      ${colMarkup.join('')}

      <!-- Edges -->
      ${edgeMarkup}

      <!-- Course Cards -->
      ${cardMarkup.join('')}

      <!-- Footer -->
      <rect x="0" y="${SVG_H - FOOTER_H}" width="${SVG_W}" height="${FOOTER_H}" fill="${COLORS.navy}" />
      <text x="22" y="${SVG_H - 14}" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="10.5" fill="${COLORS.navyMuted}">Matriz COM2023 (2023.1) · Dados: SIGAA · Curricular Analytics · Gerado em ${dataStr}</text>
      <text x="${SVG_W - 22}" y="${SVG_H - 14}" text-anchor="end" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="10.5" fill="${COLORS.navyText}">Feito por <tspan font-weight="700">Felipe Silva</tspan> · <tspan fill="${COLORS.navyAccent}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">@Felipe0132</tspan> · felipe0132.github.io/grafo-curricular</text>
    </svg>
  `.trim()
}

export async function exportarGrafoPDF({ grafo, nodesPorPeriodo, abreviarNome, codigoCurto }) {
  const svgStr = buildSvg({ grafo, nodesPorPeriodo, abreviarNome, codigoCurto })
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)

  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error('Falha ao renderizar o SVG do grafo para PDF.'))
      image.src = url
    })

    const outW = 3780
    const outH = 2673
    const canvas = document.createElement('canvas')
    canvas.width = outW
    canvas.height = outH

    const ctx = canvas.getContext('2d')
    ctx.fillStyle = COLORS.paper
    ctx.fillRect(0, 0, outW, outH)
    ctx.drawImage(img, 0, 0, outW, outH)

    const pngDataUrl = canvas.toDataURL('image/png')
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    pdf.addImage(pngDataUrl, 'PNG', 0, 0, 297, 210, undefined, 'FAST')
    pdf.save('grade-eng-computacao-COM2023.pdf')
  } finally {
    URL.revokeObjectURL(url)
  }
}
