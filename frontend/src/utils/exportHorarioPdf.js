import { jsPDF } from 'jspdf'
import { DIAS, buildHorarioRows, getTurma } from './horariosEngine.js'
import { abreviarNome, codigoCurto } from './formatters.js'

const COLOR_MAP = {
  periodo_atual: { fill: [237, 243, 248], border: [43, 91, 132], text: [31, 58, 86] },
  optativa: { fill: [238, 246, 244], border: [58, 122, 108], text: [34, 80, 70] },
  dependencia: { fill: [251, 245, 230], border: [184, 140, 46], text: [110, 82, 20] },
  adiantamento: { fill: [238, 240, 248], border: [74, 85, 150], text: [48, 56, 105] },
  conflito: { fill: [251, 237, 239], border: [166, 38, 57], text: [120, 24, 38] },
}

export function exportarHorarioPDF({
  periodoAtual,
  regular,
  selecionadas,
  ofertasByCodigo,
  itemsPorCodigo,
  analise,
  curso = null,
  dias = DIAS,
}) {
  const sigla = curso?.sigla || 'COM2023'
  const nomeCurso = curso?.nome || 'Engenharia de Computação'
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const margin = 10

  // Fundo papel quente
  doc.setFillColor(247, 245, 240)
  doc.rect(0, 0, W, H, 'F')

  // Cabeçalho
  doc.setFillColor(30, 45, 61)
  doc.rect(0, 0, W, 16, 'F')
  doc.setTextColor(243, 246, 249)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text(`Horário Personalizado — ${periodoAtual}º Período (${regular ? 'Regular' : 'Irregular'})`, margin, 7.5)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.2)
  doc.setTextColor(169, 188, 207)
  doc.text(
    `${sigla} · ${nomeCurso} · ${analise.totalDisciplinas} disciplinas · ${analise.totalAulasSemana} aulas/sem · ${analise.totalHorasSemestre}h`,
    margin,
    12.5,
  )

  const statusText = analise.conflitos.length === 0
    ? 'Sem conflitos'
    : `${analise.conflitos.length} conflito(s)`
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(analise.conflitos.length === 0 ? 140 : 240, analise.conflitos.length === 0 ? 215 : 130, analise.conflitos.length === 0 ? 185 : 140)
  doc.text(statusText, W - margin, 10, { align: 'right' })

  // Mostrar noite apenas se houver alguma aula à noite e mesclar horários seguidos (ex.: 1M–2M, 3M–4M)
  const hasNoite = Object.keys(analise.ocupacaoPorCelula).some((k) => k.endsWith('N'))
  const rows = buildHorarioRows({
    ocupacaoPorCelula: analise.ocupacaoPorCelula,
    exibirNoite: hasNoite,
    dias,
  })

  const gridTop = 21
  const gridLeft = margin
  const timeColW = 22
  const dayColW = (W - margin * 2 - timeColW) / dias.length
  const headerH = 7.5
  const rowH = Math.min(22, (H - gridTop - headerH - 36) / Math.max(1, rows.length))

  // Cabeçalho dos dias
  doc.setFillColor(231, 238, 244)
  doc.rect(gridLeft, gridTop, timeColW + dayColW * dias.length, headerH, 'F')
  doc.setDrawColor(202, 215, 227)
  doc.setLineWidth(0.25)
  doc.rect(gridLeft, gridTop, timeColW + dayColW * dias.length, headerH, 'S')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.2)
  doc.setTextColor(31, 29, 26)
  doc.text('Horário', gridLeft + timeColW / 2, gridTop + 5, { align: 'center' })
  dias.forEach((dia, i) => {
    const x = gridLeft + timeColW + i * dayColW
    doc.line(x, gridTop, x, gridTop + headerH)
    doc.text(dia, x + dayColW / 2, gridTop + 5, { align: 'center' })
  })

  // Linhas de horário (blocos mesclados)
  rows.forEach((row, rIdx) => {
    const y = gridTop + headerH + rIdx * rowH
    doc.setFillColor(rIdx % 2 === 0 ? 255 : 250, rIdx % 2 === 0 ? 255 : 249, rIdx % 2 === 0 ? 255 : 246)
    doc.rect(gridLeft, y, timeColW + dayColW * dias.length, rowH, 'F')
    doc.setDrawColor(227, 224, 214)
    doc.line(gridLeft, y, gridLeft + timeColW + dayColW * dias.length, y)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.6)
    doc.setTextColor(31, 29, 26)
    doc.text(row.label, gridLeft + timeColW / 2, y + rowH * 0.44, { align: 'center' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.2)
    doc.setTextColor(115, 110, 102)
    doc.text(`${row.inicio}–${row.fim}`, gridLeft + timeColW / 2, y + rowH * 0.72, { align: 'center' })

    dias.forEach((dia, dIdx) => {
      const x = gridLeft + timeColW + dIdx * dayColW
      doc.setDrawColor(227, 224, 214)
      doc.line(x, y, x, y + rowH)

      const seen = new Set()
      const ocup = []
      for (const slotId of row.slots) {
        for (const entry of analise.ocupacaoPorCelula[`${dia}|${slotId}`] || []) {
          const k = `${entry.codigo}|${entry.turma.id}`
          if (seen.has(k)) continue
          seen.add(k)
          ocup.push(entry)
        }
      }
      if (ocup.length === 0) return

      const isConflict = ocup.length > 1
      const itemW = (dayColW - 1.8) / ocup.length
      ocup.forEach((entry, k) => {
        const pal = isConflict
          ? COLOR_MAP.conflito
          : COLOR_MAP[entry.categoria] || COLOR_MAP.periodo_atual
        const bx = x + 0.9 + k * itemW
        const by = y + 1.0
        const bw = itemW - (ocup.length > 1 ? 0.6 : 0)
        const bh = rowH - 2.0

        doc.setFillColor(...pal.fill)
        doc.setDrawColor(...pal.border)
        doc.setLineWidth(0.35)
        doc.roundedRect(bx, by, bw, bh, 1.2, 1.2, 'FD')

        doc.setTextColor(...pal.text)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(ocup.length > 1 ? 6.8 : 8.4)
        const title = abreviarNome(entry.nome)
        doc.text(title, bx + bw / 2, by + bh * 0.44, { align: 'center', maxWidth: bw - 1.8 })

        doc.setFont('helvetica', 'normal')
        doc.setFontSize(6.2)
        const meta = [
          entry.encontro.sala ? `Sala ${entry.encontro.sala}` : null,
          entry.encontro.professor,
          entry.turma.grupo !== 'Única' ? entry.turma.grupo.replace('Grupo ', 'G') : null,
        ]
          .filter(Boolean)
          .join(' · ')
        if (meta) {
          doc.text(meta, bx + bw / 2, by + bh * 0.74, { align: 'center', maxWidth: bw - 1.8 })
        }
      })
    })
  })

  // Borda externa da tabela
  const gridTotalH = headerH + rows.length * rowH
  doc.setDrawColor(190, 185, 174)
  doc.setLineWidth(0.35)
  doc.rect(gridLeft, gridTop, timeColW + dayColW * dias.length, gridTotalH, 'S')

  // Resumo compacto das disciplinas abaixo do grid
  const listTop = gridTop + gridTotalH + 5
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(31, 29, 26)
  doc.text('Disciplinas selecionadas:', gridLeft, listTop)

  const codigos = Object.keys(selecionadas || {}).filter((c) => ofertasByCodigo[c])
  const colCount = 3
  const colW = (W - margin * 2) / colCount
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.4)
  doc.setTextColor(70, 66, 60)

  codigos.slice(0, 18).forEach((cod, idx) => {
    const oferta = ofertasByCodigo[cod]
    const turma = getTurma(oferta, selecionadas[cod])
    const col = Math.floor(idx / 6)
    const row = idx % 6
    const x = gridLeft + col * colW
    const y = listTop + 4 + row * 3.6
    const shortCode = codigoCurto(cod)
    const label = `${oferta.sigla} · ${abreviarNome(oferta.nome)} (${shortCode}) — ${turma?.label || ''}`
    doc.text(label, x, y, { maxWidth: colW - 3 })
  })

  doc.setFontSize(6.5)
  doc.setTextColor(130, 124, 114)
  doc.text(`${sigla} · github.com/Felipe0132/grafo-curricular`, W - margin, H - 4, { align: 'right' })

  doc.save(`horario-${sigla}-${periodoAtual}P.pdf`)
}
