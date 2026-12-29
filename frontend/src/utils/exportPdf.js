import { jsPDF } from 'jspdf'

const SVG_W = 1680
const SVG_H = 1188

const HEADER_H = 48
const FOOTER_TOP = 1158

const COLORS = {
  bg: '#ffffff',
  ink: '#0f172a',
  slate: '#334155',
  muted: '#64748b',
  hairline: '#e2e8f0',
  nodeStroke: '#94a3b8',
  labBg: '#f8fafc',
  labStroke: '#818cf8',
  preImediato: '#b91c1c',
  preLongo: '#475569',
  coMutuo: '#4f46e5',
  coUni: '#0284c7',
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function styleAresta(edge) {
  if (edge.bidirecional) {
    return { key: 'coMutuo', color: COLORS.coMutuo, width: 1.6, dash: '4 3', opacity: 0.9, priority: 3 }
  }
  if (edge.tipo === 'corequisito') {
    return { key: 'coUni', color: COLORS.coUni, width: 1.45, dash: '4 3', opacity: 0.85, priority: 2 }
  }
  if (edge.gap_periodos <= 1) {
    return { key: 'preImediato', color: COLORS.preImediato, width: 1.75, dash: '', opacity: 0.9, priority: 4 }
  }
  return { key: 'preLongo', color: COLORS.preLongo, width: 1.35, dash: '', opacity: 0.72, priority: 1 }
}

function wrapLines(text, maxChars = 16, maxLines = 2) {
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
      const x = r1.cx
      return `M ${x.toFixed(1)} ${upper.bottom.toFixed(1)} L ${x.toFixed(1)} ${lower.top.toFixed(1)}`
    }
    const sx = r1.right
    const sy = r1.cy
    const tx = r2.left
    const ty = r2.cy
    const dx = Math.max(24, Math.abs(tx - sx) * 0.45)
    return `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${(sx + dx).toFixed(1)} ${sy.toFixed(1)}, ${(tx - dx).toFixed(1)} ${ty.toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`
  }

  const sx = r1.right
  const sy = r1.cy + outOff
  const tx = r2.left
  const ty = r2.cy + inOff

  const leadOut = sx + 7
  const leadIn = tx - 8
  const span = tx - sx

  if (edge.gap_periodos >= 2) {
    const dir = ty >= sy ? 1 : -1
    const dy = Math.abs(ty - sy)
    const arch = Math.min(46, Math.max(24, edge.gap_periodos * 9.5))
    const offset = dy < 22 ? -arch : dir * arch * 0.62
    const c1x = leadOut + (leadIn - leadOut) * 0.28
    const c2x = leadIn - (leadIn - leadOut) * 0.28
    const c1y = sy + offset
    const c2y = ty + offset
    return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${leadOut.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${leadIn.toFixed(1)} ${ty.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`
  }

  const tension = Math.max(20, Math.min(48, span * 0.48))
  return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${leadOut.toFixed(1)} ${sy.toFixed(1)} C ${(leadOut + tension).toFixed(1)} ${sy.toFixed(1)}, ${(leadIn - tension).toFixed(1)} ${ty.toFixed(1)}, ${leadIn.toFixed(1)} ${ty.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`
}

function buildSvg({ grafo, nodesPorPeriodo, abreviarNome, codigoCurto }) {
  const padX = 28
  const colGap = 44
  const numCols = 10
  const colW = (SVG_W - padX * 2 - colGap * (numCols - 1)) / numCols
  const cardH = 60
  const rowGap = 52
  const maxSlots = 9
  const gridTotalH = maxSlots * cardH + (maxSlots - 1) * rowGap
  const cardTopStart = 96 + (1046 - gridTotalH) / 2

  const rects = {}
  const labelMarkup = []
  const nodeMarkup = []

  grafo.periodos.forEach((per, idx) => {
    const x = padX + idx * (colW + colGap)
    const cx = x + colW / 2

    labelMarkup.push(`
      <text x="${cx.toFixed(1)}" y="74" text-anchor="middle" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="12" font-weight="700" fill="${COLORS.slate}">${per.periodo}º</text>
      <line x1="${(x + 16).toFixed(1)}" y1="81" x2="${(x + colW - 16).toFixed(1)}" y2="81" stroke="${COLORS.hairline}" stroke-width="1" />
    `)

    const list = nodesPorPeriodo[per.periodo] || []
    list.forEach((node, rowIdx) => {
      const cyTop = cardTopStart + rowIdx * (cardH + rowGap)
      rects[node.codigo] = {
        left: x,
        right: x + colW,
        top: cyTop,
        bottom: cyTop + cardH,
        cx,
        cy: cyTop + cardH / 2,
      }

      const isLab = Boolean(node.eh_laboratorio)
      const fill = isLab ? COLORS.labBg : COLORS.bg
      const stroke = isLab ? COLORS.labStroke : COLORS.nodeStroke
      const lines = wrapLines(abreviarNome(node.nome), 16, 2)
      const sub = `${codigoCurto(node.codigo)}${isLab ? ' · Lab' : ''}`
      const titleY = lines.length === 1 ? cyTop + 27 : cyTop + 21

      nodeMarkup.push(`
        <g>
          <rect x="${x.toFixed(1)}" y="${cyTop.toFixed(1)}" width="${colW.toFixed(1)}" height="${cardH.toFixed(1)}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.2" />
          ${lines
            .map(
              (line, li) =>
                `<text x="${cx.toFixed(1)}" y="${(titleY + li * 13).toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="10.8" font-weight="600" fill="${COLORS.ink}">${esc(line)}</text>`
            )
            .join('')}
          <text x="${cx.toFixed(1)}" y="${(cyTop + cardH - 10).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8" font-weight="500" fill="${COLORS.muted}">${esc(sub)}</text>
        </g>
      `)
    })
  })

  // Port fan-out (±10px) so multiple edges leaving/entering a node never overlap
  const outGroups = {}
  const inGroups = {}
  const directedEdges = grafo.edges.filter((e) => !e.bidirecional && rects[e.source] && rects[e.target])
  for (const e of directedEdges) {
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
      const span = Math.min(20, (list.length - 1) * 5.4)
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
      const sa = styleAresta(a)
      const sb = styleAresta(b)
      return sa.priority - sb.priority || (b.gap_periodos || 0) - (a.gap_periodos || 0)
    })

  const edgeMarkup = sortedEdges
    .map((edge) => {
      const r1 = rects[edge.source]
      const r2 = rects[edge.target]
      const st = styleAresta(edge)
      const d = buildEdgePath(edge, r1, r2, outOffsets[edge.id] || 0, inOffsets[edge.id] || 0)
      const dashAttr = st.dash ? ` stroke-dasharray="${st.dash}"` : ''
      const markerAttr = edge.bidirecional ? '' : ` marker-end="url(#flow-arrow-${st.key})"`

      return `
        <g>
          <path d="${d}" fill="none" stroke="${COLORS.bg}" stroke-width="${(st.width + 3.2).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" />
          <path d="${d}" fill="none" stroke="${st.color}" stroke-width="${st.width.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" opacity="${st.opacity}"${dashAttr}${markerAttr} />
        </g>
      `
    })
    .join('')

  const markerDefs = [
    ['preImediato', COLORS.preImediato],
    ['preLongo', COLORS.preLongo],
    ['coUni', COLORS.coUni],
  ]
    .map(
      ([key, color]) => `
        <marker id="flow-arrow-${key}" markerWidth="9" markerHeight="9" refX="7.5" refY="4.5" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M 1 1.4 L 8 4.5 L 1 7.6 L 2.8 4.5 Z" fill="${color}" />
        </marker>
      `
    )
    .join('')

  const legend = [
    { label: 'Pré-req. imediato (próx. per.)', color: COLORS.preImediato, dashed: false, arrow: true, x: 1126 },
    { label: 'Pré-req. (2+ per.)', color: COLORS.preLongo, dashed: false, arrow: true, x: 1334 },
    { label: 'Co-req. (Teoria ↔ Lab)', color: COLORS.coMutuo, dashed: true, arrow: false, x: 1482 },
  ]
    .map(
      (item) => `
        <g transform="translate(${item.x}, 25)">
          <line x1="0" y1="0" x2="20" y2="0" stroke="${item.color}" stroke-width="2" stroke-linecap="round"${item.dashed ? ' stroke-dasharray="4 2.5"' : ''} />
          ${item.arrow ? `<path d="M 15 -3.4 L 22 0 L 15 3.4 Z" fill="${item.color}" />` : ''}
          <text x="${item.arrow ? 28 : 26}" y="3.5" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="10.5" font-weight="500" fill="${COLORS.slate}">${esc(item.label)}</text>
        </g>
      `
    )
    .join('')

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_W} ${SVG_H}" width="${SVG_W}" height="${SVG_H}">
      <defs>${markerDefs}</defs>

      <!-- Pure White Canvas -->
      <rect x="0" y="0" width="${SVG_W}" height="${SVG_H}" fill="${COLORS.bg}" />

      <!-- Minimal Header -->
      <text x="${padX}" y="30" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="16.5" font-weight="700" fill="${COLORS.ink}">Fluxograma de Ligações — Engenharia de Computação (COM2023)</text>
      ${legend}
      <line x1="${padX}" y1="${HEADER_H}" x2="${SVG_W - padX}" y2="${HEADER_H}" stroke="${COLORS.hairline}" stroke-width="1" />

      <!-- Minimal Period Labels -->
      ${labelMarkup.join('')}

      <!-- Clean Connection Lines (under nodes with white crossing halos) -->
      ${edgeMarkup}

      <!-- Minimalist Course Nodes -->
      ${nodeMarkup.join('')}

      <!-- Minimal Footer -->
      <line x1="${padX}" y1="${FOOTER_TOP}" x2="${SVG_W - padX}" y2="${FOOTER_TOP}" stroke="${COLORS.hairline}" stroke-width="1" />
      <text x="${padX}" y="${SVG_H - 12}" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="9.5" fill="${COLORS.muted}">UFCIMG Divinópolis · Engenharia de Computação · COM2023 · ${grafo.resumo?.total_obrigatorias ?? 62} obrigatórias · ${grafo.edges.length} ligações</text>
      <text x="${SVG_W - padX}" y="${SVG_H - 12}" text-anchor="end" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="9.5" fill="${COLORS.muted}">Felipe Silva (@Felipe0132) · felipe0132.github.io/grafo-curricular</text>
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
      image.onerror = () => reject(new Error('Falha ao renderizar o SVG do fluxograma para PDF.'))
      image.src = url
    })

    const outW = 3780
    const outH = 2673
    const canvas = document.createElement('canvas')
    canvas.width = outW
    canvas.height = outH

    const ctx = canvas.getContext('2d')
    ctx.fillStyle = COLORS.bg
    ctx.fillRect(0, 0, outW, outH)
    ctx.drawImage(img, 0, 0, outW, outH)

    const pngDataUrl = canvas.toDataURL('image/png')
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    pdf.addImage(pngDataUrl, 'PNG', 0, 0, 297, 210, undefined, 'FAST')
    pdf.save('fluxograma-eng-computacao-COM2023.pdf')
  } finally {
    URL.revokeObjectURL(url)
  }
}
