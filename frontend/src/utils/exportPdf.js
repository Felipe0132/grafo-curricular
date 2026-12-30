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
  gap1: '#b91c1c',
  gap2: '#c2410c',
  gap3: '#0f766e',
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
    return { key: 'coMutuo', color: COLORS.coMutuo, width: 2.2, dash: '5 3', opacity: 0.95, priority: 4 }
  }
  if (edge.tipo === 'corequisito') {
    return { key: 'coUni', color: COLORS.coUni, width: 1.7, dash: '5 3', opacity: 0.9, priority: 3 }
  }
  if (edge.gap_periodos <= 1) {
    return { key: 'gap1', color: COLORS.gap1, width: 2.1, dash: '', opacity: 0.96, priority: 5 }
  }
  if (edge.gap_periodos === 2) {
    return { key: 'gap2', color: COLORS.gap2, width: 1.75, dash: '', opacity: 0.9, priority: 2 }
  }
  return { key: 'gap3', color: COLORS.gap3, width: 1.55, dash: '', opacity: 0.85, priority: 1 }
}

function wrapLines(text, maxChars = 19, maxLines = 2) {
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

function roundedOrthogonal(rawPoints, maxR = 9) {
  const pts = []
  for (const p of rawPoints) {
    const prev = pts[pts.length - 1]
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.5) {
      pts.push(p)
    }
  }
  if (pts.length < 2) return ''
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]
    const curr = pts[i]
    const next = pts[i + 1]

    const d1 = Math.hypot(curr.x - prev.x, curr.y - prev.y)
    const d2 = Math.hypot(next.x - curr.x, next.y - curr.y)
    const r = Math.min(maxR, d1 / 2, d2 / 2)

    if (r < 0.5) {
      d += ` L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`
      continue
    }

    const ux1 = (curr.x - prev.x) / d1
    const uy1 = (curr.y - prev.y) / d1
    const ux2 = (next.x - curr.x) / d2
    const uy2 = (next.y - curr.y) / d2

    const enterX = curr.x - ux1 * r
    const enterY = curr.y - uy1 * r
    const exitX = curr.x + ux2 * r
    const exitY = curr.y + uy2 * r

    d += ` L ${enterX.toFixed(1)} ${enterY.toFixed(1)} Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}, ${exitX.toFixed(1)} ${exitY.toFixed(1)}`
  }

  const last = pts[pts.length - 1]
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`
  return d
}

function buildSharedChrome(grafo, subtitulo, curso = null) {
  const nomeCurso = curso?.nomeCurto || curso?.nome || 'Eng. de Computação'
  const nomeCursoLongo = curso?.nome || 'Engenharia de Computação'
  const sigla = curso?.sigla || grafo?.metadados?.codigo_matriz || 'COM2023'
  const padX = 28
  const markerDefs = [
    ['gap1', COLORS.gap1],
    ['gap2', COLORS.gap2],
    ['gap3', COLORS.gap3],
    ['coUni', COLORS.coUni],
  ]
    .map(
      ([key, color]) => `
        <marker id="flow-arrow-${key}" markerWidth="11" markerHeight="11" refX="9" refY="5.5" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M 1 1.5 L 10 5.5 L 1 9.5 L 3.3 5.5 Z" fill="${color}" />
        </marker>
      `
    )
    .join('')

  const legend = [
    { label: 'Gap 1 (1 ano)', color: COLORS.gap1, dashed: false, arrow: true, x: 1140 },
    { label: 'Gap 2', color: COLORS.gap2, dashed: false, arrow: true, x: 1272 },
    { label: 'Gap 3+', color: COLORS.gap3, dashed: false, arrow: true, x: 1364 },
    { label: 'Co-req. Teoria ↔ Lab', color: COLORS.coMutuo, dashed: true, arrow: false, x: 1464 },
  ]
    .map(
      (item) => `
        <g transform="translate(${item.x}, 25)">
          <line x1="0" y1="0" x2="20" y2="0" stroke="${item.color}" stroke-width="2.2" stroke-linecap="round"${item.dashed ? ' stroke-dasharray="4.5 2.5"' : ''} />
          ${item.arrow ? `<path d="M 15 -3.6 L 22 0 L 15 3.6 Z" fill="${item.color}" />` : ''}
          <text x="${item.arrow ? 28 : 26}" y="3.5" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="10.5" font-weight="600" fill="${COLORS.slate}">${esc(item.label)}</text>
        </g>
      `
    )
    .join('')

  return {
    padX,
    markerDefs,
    header: `
      <text x="${padX}" y="30" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="16" font-weight="700" fill="${COLORS.ink}">Fluxograma de Ligações — ${esc(nomeCurso)} (${esc(sigla)} · ${esc(subtitulo)})</text>
      ${legend}
      <line x1="${padX}" y1="${HEADER_H}" x2="${SVG_W - padX}" y2="${HEADER_H}" stroke="${COLORS.hairline}" stroke-width="1" />
    `,
    footer: `
      <line x1="${padX}" y1="${FOOTER_TOP}" x2="${SVG_W - padX}" y2="${FOOTER_TOP}" stroke="${COLORS.hairline}" stroke-width="1" />
      <text x="${padX}" y="${SVG_H - 12}" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="9.5" fill="${COLORS.muted}">UFCIMG Divinópolis · ${esc(nomeCursoLongo)} · ${esc(sigla)} · ${grafo.resumo?.total_obrigatorias ?? grafo.nodes?.length ?? 0} obrigatórias · ${grafo.edges.length} ligações</text>
      <text x="${SVG_W - padX}" y="${SVG_H - 12}" text-anchor="end" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="9.5" fill="${COLORS.muted}">Felipe Silva (@Felipe0132) · felipe0132.github.io/grafo-curricular</text>
    `,
  }
}

function buildSvgHorizontal({ grafo, nodesPorPeriodo, abreviarNome, codigoCurto, curso }) {
  const { markerDefs, header, footer } = buildSharedChrome(grafo, 'Horizontal', curso)
  const padX = 28
  const gridLeft = 68
  const gridRight = SVG_W - padX
  const usableW = gridRight - gridLeft
  const maxCols = 9
  const colGap = 40
  const cardW = (usableW - colGap * (maxCols - 1)) / maxCols

  const gridTop = 76
  const cardH = 52
  const rowGap = 58

  const corridorMidX = (k) => gridLeft + k * (cardW + colGap) + cardW + colGap / 2

  const rects = {}
  const labelMarkup = []
  const nodeMarkup = []

  labelMarkup.push(`
    <line x1="56" y1="${gridTop}" x2="56" y2="${(gridTop + grafo.periodos.length * cardH + (grafo.periodos.length - 1) * rowGap).toFixed(1)}" stroke="${COLORS.hairline}" stroke-width="1" />
  `)

  grafo.periodos.forEach((per, rowIdx) => {
    const y = gridTop + rowIdx * (cardH + rowGap)
    const cy = y + cardH / 2

    labelMarkup.push(`
      <text x="36" y="${(cy + 4).toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="12" font-weight="700" fill="${COLORS.slate}">${per.periodo}º</text>
    `)

    const list = nodesPorPeriodo[per.periodo] || []
    list.forEach((node, colIdx) => {
      const x = gridLeft + colIdx * (cardW + colGap)
      rects[node.codigo] = {
        left: x,
        right: x + cardW,
        top: y,
        bottom: y + cardH,
        cx: x + cardW / 2,
        cy,
        rowIdx,
        colIdx,
      }

      const isLab = Boolean(node.eh_laboratorio)
      const fill = isLab ? COLORS.labBg : COLORS.bg
      const stroke = isLab ? COLORS.labStroke : COLORS.nodeStroke
      const lines = wrapLines(abreviarNome(node.nome), 19, 2)
      const sub = `${codigoCurto(node.codigo)}${isLab ? ' · Lab' : ''}`
      const titleY = lines.length === 1 ? y + 23 : y + 17.5

      nodeMarkup.push(`
        <g>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cardW.toFixed(1)}" height="${cardH.toFixed(1)}" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="1.25" />
          ${lines
            .map(
              (line, li) =>
                `<text x="${(x + cardW / 2).toFixed(1)}" y="${(titleY + li * 12).toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="10.5" font-weight="600" fill="${COLORS.ink}">${esc(line)}</text>`
            )
            .join('')}
          <text x="${(x + cardW / 2).toFixed(1)}" y="${(y + cardH - 8).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8" font-weight="500" fill="${COLORS.muted}">${esc(sub)}</text>
        </g>
      `)
    })
  })

  const outGroups = {}
  const inGroups = {}
  const directedEdges = grafo.edges.filter((e) => !e.bidirecional && rects[e.source] && rects[e.target])
  for (const e of directedEdges) {
    ;(outGroups[e.source] ||= []).push(e)
    ;(inGroups[e.target] ||= []).push(e)
  }

  const outOffsets = {}
  const inOffsets = {}
  const outSlots = {}
  const inSlots = {}

  const assignPorts = (groups, isOut, offTarget, slotTarget) => {
    for (const list of Object.values(groups)) {
      list.sort((a, b) => {
        const ra = rects[isOut ? a.target : a.source]
        const rb = rects[isOut ? b.target : b.source]
        return (ra?.cx || 0) - (rb?.cx || 0) || (ra?.rowIdx || 0) - (rb?.rowIdx || 0)
      })
      if (list.length <= 1) {
        offTarget[list[0].id] = 0
        slotTarget[list[0].id] = 0
        continue
      }
      const span = Math.min(40, (list.length - 1) * 9.5)
      list.forEach((e, idx) => {
        const frac = idx / (list.length - 1) - 0.5
        offTarget[e.id] = Math.max(-20, Math.min(20, frac * span))
        slotTarget[e.id] = idx
      })
    }
  }
  assignPorts(outGroups, true, outOffsets, outSlots)
  assignPorts(inGroups, false, inOffsets, inSlots)

  const corridorEdgeList = directedEdges
    .filter((e) => Math.abs(rects[e.target].rowIdx - rects[e.source].rowIdx) >= 2)
    .sort((a, b) => {
      const ra1 = rects[a.source]
      const ra2 = rects[a.target]
      const rb1 = rects[b.source]
      const rb2 = rects[b.target]
      return ra1.rowIdx - rb1.rowIdx || (rb2.rowIdx - rb1.rowIdx) - (ra2.rowIdx - ra1.rowIdx)
    })

  const corridorLanes = Array.from({ length: maxCols - 1 }, () => [])
  const edgeCorridorMeta = {}

  for (const e of corridorEdgeList) {
    const r1 = rects[e.source]
    const r2 = rects[e.target]
    const startRow = Math.min(r1.rowIdx, r2.rowIdx)
    const endRow = Math.max(r1.rowIdx, r2.rowIdx)
    const k = Math.max(0, Math.min(maxCols - 2, Math.floor((r1.colIdx + r2.colIdx) / 2)))
    const lanes = corridorLanes[k]

    let chosenLane = -1
    for (let li = 0; li < lanes.length; li++) {
      const conflict = lanes[li].some((it) => startRow < it.end && endRow > it.start)
      if (!conflict) {
        chosenLane = li
        break
      }
    }
    if (chosenLane === -1) {
      chosenLane = lanes.length
      lanes.push([])
    }
    lanes[chosenLane].push({ start: startRow, end: endRow })
    edgeCorridorMeta[e.id] = { k, lane: chosenLane }
  }

  const getCorridorX = (id) => {
    const meta = edgeCorridorMeta[id]
    if (!meta) return 0
    const total = corridorLanes[meta.k].length
    const step = total > 1 ? Math.min(5.5, (colGap - 12) / (total - 1)) : 0
    const offset = total > 1 ? (meta.lane - (total - 1) / 2) * step : 0
    return corridorMidX(meta.k) + offset
  }

  const sortedEdges = [...grafo.edges]
    .filter((e) => rects[e.source] && rects[e.target])
    .sort((a, b) => {
      const sa = styleAresta(a)
      const sb = styleAresta(b)
      return sa.priority - sb.priority || (b.gap_periodos || 0) - (a.gap_periodos || 0)
    })

  const edgeMarkup = []
  const dotMarkup = []

  sortedEdges.forEach((edge, idx) => {
    const r1 = rects[edge.source]
    const r2 = rects[edge.target]
    const st = styleAresta(edge)
    const dashAttr = st.dash ? ` stroke-dasharray="${st.dash}"` : ''
    const markerAttr = edge.bidirecional ? '' : ` marker-end="url(#flow-arrow-${st.key})"`

    let d = ''
    if (edge.bidirecional) {
      if (r1.rowIdx === r2.rowIdx) {
        const leftNode = r1.left < r2.left ? r1 : r2
        const rightNode = r1.left < r2.left ? r2 : r1
        const y = r1.cy
        d = `M ${leftNode.right.toFixed(1)} ${y.toFixed(1)} L ${rightNode.left.toFixed(1)} ${y.toFixed(1)}`
        dotMarkup.push(`<circle cx="${leftNode.right.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="${st.color}" />`)
        dotMarkup.push(`<circle cx="${rightNode.left.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="${st.color}" />`)
      } else {
        const sx = r1.cx
        const sy = r1.bottom
        const tx = r2.cx
        const ty = r2.top
        const dy = Math.max(20, Math.abs(ty - sy) * 0.45)
        d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${sx.toFixed(1)} ${(sy + dy).toFixed(1)}, ${tx.toFixed(1)} ${(ty - dy).toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`
        dotMarkup.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="2.6" fill="${st.color}" />`)
        dotMarkup.push(`<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="2.6" fill="${st.color}" />`)
      }
    } else {
      const sx = r1.cx + (outOffsets[edge.id] || 0)
      const sy = r1.bottom
      const tx = r2.cx + (inOffsets[edge.id] || 0)
      const ty = r2.top
      const rowSpan = Math.abs(r2.rowIdx - r1.rowIdx)

      dotMarkup.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="2.6" fill="${st.color}" />`)

      if (rowSpan >= 2 && edgeCorridorMeta[edge.id]) {
        const xCor = getCorridorX(edge.id)
        const y1 = r1.bottom + 12 + ((outSlots[edge.id] || 0) % 4) * 6
        const y2 = r2.top - 14 - ((inSlots[edge.id] || 0) % 4) * 6
        d = roundedOrthogonal(
          [
            { x: sx, y: sy },
            { x: sx, y: y1 },
            { x: xCor, y: y1 },
            { x: xCor, y: y2 },
            { x: tx, y: y2 },
            { x: tx, y: ty },
          ],
          9
        )
      } else {
        const leadOut = sy + 7
        const leadIn = ty - 9
        const span = leadIn - leadOut
        const jitter = ((idx % 3) - 1) * 4.5
        const c1y = leadOut + span * 0.45 + jitter
        const c2y = leadIn - span * 0.45 + jitter
        d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${sx.toFixed(1)} ${leadOut.toFixed(1)} C ${sx.toFixed(1)} ${c1y.toFixed(1)}, ${tx.toFixed(1)} ${c2y.toFixed(1)}, ${tx.toFixed(1)} ${leadIn.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`
      }
    }

    edgeMarkup.push(`
      <g>
        <path d="${d}" fill="none" stroke="${COLORS.bg}" stroke-width="${(st.width + 4.4).toFixed(2)}" stroke-linecap="butt" stroke-linejoin="round" opacity="0.98" />
        <path d="${d}" fill="none" stroke="${st.color}" stroke-width="${st.width.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" opacity="${st.opacity}"${dashAttr}${markerAttr} />
      </g>
    `)
  })

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_W} ${SVG_H}" width="${SVG_W}" height="${SVG_H}">
      <defs>${markerDefs}</defs>
      <rect x="0" y="0" width="${SVG_W}" height="${SVG_H}" fill="${COLORS.bg}" />
      ${header}
      ${labelMarkup.join('')}
      ${nodeMarkup.join('')}
      ${edgeMarkup.join('')}
      ${dotMarkup.join('')}
      ${footer}
    </svg>
  `.trim()
}

function buildSvgVertical({ grafo, nodesPorPeriodo, abreviarNome, codigoCurto, curso }) {
  const { markerDefs, header, footer } = buildSharedChrome(grafo, 'Vertical', curso)
  const padX = 28
  const colGap = 44
  const numCols = 10
  const colW = (SVG_W - padX * 2 - colGap * (numCols - 1)) / numCols
  const cardH = 58
  const rowGap = 54
  const maxSlots = 9
  const cardTopStart = 122

  const corridorMidY = (k) => cardTopStart + k * (cardH + rowGap) + cardH + rowGap / 2

  const rects = {}
  const labelMarkup = []
  const nodeMarkup = []

  grafo.periodos.forEach((per, colIdx) => {
    const x = padX + colIdx * (colW + colGap)
    const cx = x + colW / 2

    labelMarkup.push(`
      <text x="${cx.toFixed(1)}" y="74" text-anchor="middle" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="12" font-weight="700" fill="${COLORS.slate}">${per.periodo}º</text>
      <line x1="${(x + 14).toFixed(1)}" y1="81" x2="${(x + colW - 14).toFixed(1)}" y2="81" stroke="${COLORS.hairline}" stroke-width="1" />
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
        colIdx,
        rowIdx,
      }

      const isLab = Boolean(node.eh_laboratorio)
      const fill = isLab ? COLORS.labBg : COLORS.bg
      const stroke = isLab ? COLORS.labStroke : COLORS.nodeStroke
      const lines = wrapLines(abreviarNome(node.nome), 16, 2)
      const sub = `${codigoCurto(node.codigo)}${isLab ? ' · Lab' : ''}`
      const titleY = lines.length === 1 ? cyTop + 26 : cyTop + 20

      nodeMarkup.push(`
        <g>
          <rect x="${x.toFixed(1)}" y="${cyTop.toFixed(1)}" width="${colW.toFixed(1)}" height="${cardH.toFixed(1)}" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="1.25" />
          ${lines
            .map(
              (line, li) =>
                `<text x="${cx.toFixed(1)}" y="${(titleY + li * 12.6).toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="10.6" font-weight="600" fill="${COLORS.ink}">${esc(line)}</text>`
            )
            .join('')}
          <text x="${cx.toFixed(1)}" y="${(cyTop + cardH - 9).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8" font-weight="500" fill="${COLORS.muted}">${esc(sub)}</text>
        </g>
      `)
    })
  })

  const outGroups = {}
  const inGroups = {}
  const directedEdges = grafo.edges.filter((e) => !e.bidirecional && rects[e.source] && rects[e.target])
  for (const e of directedEdges) {
    ;(outGroups[e.source] ||= []).push(e)
    ;(inGroups[e.target] ||= []).push(e)
  }

  const outOffsets = {}
  const inOffsets = {}
  const outSlots = {}
  const inSlots = {}

  const assignPorts = (groups, isOut, offTarget, slotTarget) => {
    for (const list of Object.values(groups)) {
      list.sort((a, b) => {
        const ra = rects[isOut ? a.target : a.source]
        const rb = rects[isOut ? b.target : b.source]
        return (ra?.cy || 0) - (rb?.cy || 0) || (ra?.colIdx || 0) - (rb?.colIdx || 0)
      })
      if (list.length <= 1) {
        offTarget[list[0].id] = 0
        slotTarget[list[0].id] = 0
        continue
      }
      const span = Math.min(24, (list.length - 1) * 6.5)
      list.forEach((e, idx) => {
        const frac = idx / (list.length - 1) - 0.5
        offTarget[e.id] = Math.max(-12, Math.min(12, frac * span))
        slotTarget[e.id] = idx
      })
    }
  }
  assignPorts(outGroups, true, outOffsets, outSlots)
  assignPorts(inGroups, false, inOffsets, inSlots)

  const corridorEdgeList = directedEdges
    .filter((e) => Math.abs(rects[e.target].colIdx - rects[e.source].colIdx) >= 2)
    .sort((a, b) => {
      const ra1 = rects[a.source]
      const ra2 = rects[a.target]
      const rb1 = rects[b.source]
      const rb2 = rects[b.target]
      return ra1.colIdx - rb1.colIdx || (rb2.colIdx - rb1.colIdx) - (ra2.colIdx - ra1.colIdx)
    })

  const corridorLanes = Array.from({ length: maxSlots - 1 }, () => [])
  const edgeCorridorMeta = {}

  for (const e of corridorEdgeList) {
    const r1 = rects[e.source]
    const r2 = rects[e.target]
    const startCol = Math.min(r1.colIdx, r2.colIdx)
    const endCol = Math.max(r1.colIdx, r2.colIdx)
    const k = Math.max(0, Math.min(maxSlots - 2, Math.floor((r1.rowIdx + r2.rowIdx) / 2)))
    const lanes = corridorLanes[k]

    let chosenLane = -1
    for (let li = 0; li < lanes.length; li++) {
      const conflict = lanes[li].some((it) => startCol < it.end && endCol > it.start)
      if (!conflict) {
        chosenLane = li
        break
      }
    }
    if (chosenLane === -1) {
      chosenLane = lanes.length
      lanes.push([])
    }
    lanes[chosenLane].push({ start: startCol, end: endCol })
    edgeCorridorMeta[e.id] = { k, lane: chosenLane }
  }

  const getCorridorY = (id) => {
    const meta = edgeCorridorMeta[id]
    if (!meta) return 0
    const total = corridorLanes[meta.k].length
    const step = total > 1 ? Math.min(5.5, (rowGap - 14) / (total - 1)) : 0
    const offset = total > 1 ? (meta.lane - (total - 1) / 2) * step : 0
    return corridorMidY(meta.k) + offset
  }

  const sortedEdges = [...grafo.edges]
    .filter((e) => rects[e.source] && rects[e.target])
    .sort((a, b) => {
      const sa = styleAresta(a)
      const sb = styleAresta(b)
      return sa.priority - sb.priority || (b.gap_periodos || 0) - (a.gap_periodos || 0)
    })

  const edgeMarkup = []
  const dotMarkup = []

  sortedEdges.forEach((edge, idx) => {
    const r1 = rects[edge.source]
    const r2 = rects[edge.target]
    const st = styleAresta(edge)
    const dashAttr = st.dash ? ` stroke-dasharray="${st.dash}"` : ''
    const markerAttr = edge.bidirecional ? '' : ` marker-end="url(#flow-arrow-${st.key})"`

    let d = ''
    if (edge.bidirecional) {
      if (r1.colIdx === r2.colIdx) {
        const upper = r1.top < r2.top ? r1 : r2
        const lower = r1.top < r2.top ? r2 : r1
        const x = r1.cx
        d = `M ${x.toFixed(1)} ${upper.bottom.toFixed(1)} L ${x.toFixed(1)} ${lower.top.toFixed(1)}`
        dotMarkup.push(`<circle cx="${x.toFixed(1)}" cy="${upper.bottom.toFixed(1)}" r="2.6" fill="${st.color}" />`)
        dotMarkup.push(`<circle cx="${x.toFixed(1)}" cy="${lower.top.toFixed(1)}" r="2.6" fill="${st.color}" />`)
      } else {
        const sx = r1.right
        const sy = r1.cy
        const tx = r2.left
        const ty = r2.cy
        const dx = Math.max(20, Math.abs(tx - sx) * 0.45)
        d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${(sx + dx).toFixed(1)} ${sy.toFixed(1)}, ${(tx - dx).toFixed(1)} ${ty.toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`
        dotMarkup.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="2.6" fill="${st.color}" />`)
        dotMarkup.push(`<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="2.6" fill="${st.color}" />`)
      }
    } else {
      const sx = r1.right
      const sy = r1.cy + (outOffsets[edge.id] || 0)
      const tx = r2.left
      const ty = r2.cy + (inOffsets[edge.id] || 0)
      const colSpan = Math.abs(r2.colIdx - r1.colIdx)

      dotMarkup.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="2.6" fill="${st.color}" />`)

      if (colSpan >= 2 && edgeCorridorMeta[edge.id]) {
        const yCor = getCorridorY(edge.id)
        const x1 = r1.right + 10 + ((outSlots[edge.id] || 0) % 4) * 5
        const x2 = r2.left - 12 - ((inSlots[edge.id] || 0) % 4) * 5
        d = roundedOrthogonal(
          [
            { x: sx, y: sy },
            { x: x1, y: sy },
            { x: x1, y: yCor },
            { x: x2, y: yCor },
            { x: x2, y: ty },
            { x: tx, y: ty },
          ],
          9
        )
      } else {
        const leadOut = sx + 6
        const leadIn = tx - 9
        const span = leadIn - leadOut
        const jitter = ((idx % 3) - 1) * 4
        const c1x = leadOut + span * 0.45 + jitter
        const c2x = leadIn - span * 0.45 + jitter
        d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${leadOut.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${sy.toFixed(1)}, ${c2x.toFixed(1)} ${ty.toFixed(1)}, ${leadIn.toFixed(1)} ${ty.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`
      }
    }

    edgeMarkup.push(`
      <g>
        <path d="${d}" fill="none" stroke="${COLORS.bg}" stroke-width="${(st.width + 4.4).toFixed(2)}" stroke-linecap="butt" stroke-linejoin="round" opacity="0.98" />
        <path d="${d}" fill="none" stroke="${st.color}" stroke-width="${st.width.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" opacity="${st.opacity}"${dashAttr}${markerAttr} />
      </g>
    `)
  })

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_W} ${SVG_H}" width="${SVG_W}" height="${SVG_H}">
      <defs>${markerDefs}</defs>
      <rect x="0" y="0" width="${SVG_W}" height="${SVG_H}" fill="${COLORS.bg}" />
      ${header}
      ${labelMarkup.join('')}
      ${nodeMarkup.join('')}
      ${edgeMarkup.join('')}
      ${dotMarkup.join('')}
      ${footer}
    </svg>
  `.trim()
}

export async function exportarGrafoPDF({
  grafo,
  nodesPorPeriodo,
  abreviarNome,
  codigoCurto,
  orientacao = 'horizontal',
  curso = null,
}) {
  const isVertical = orientacao === 'vertical'
  const svgStr = isVertical
    ? buildSvgVertical({ grafo, nodesPorPeriodo, abreviarNome, codigoCurto, curso })
    : buildSvgHorizontal({ grafo, nodesPorPeriodo, abreviarNome, codigoCurto, curso })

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
    const sigla = curso?.sigla || grafo?.metadados?.codigo_matriz || 'COM2023'
    pdf.save(isVertical ? `fluxograma-vertical-${sigla}.pdf` : `fluxograma-horizontal-${sigla}.pdf`)
  } finally {
    URL.revokeObjectURL(url)
  }
}
