import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { parseHistoricoLinhas } from './historicoRules.js'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export { parseHistoricoLinhas }

export async function parseHistoricoPdf(arrayBuffer, grafo) {
  const data = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer)
  const doc = await pdfjsLib.getDocument({ data }).promise
  const todasLinhas = []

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
      }))
      .sort((a, b) => a.yTop - b.yTop || a.x - b.x)

    const grupos = []
    for (const it of items) {
      const last = grupos[grupos.length - 1]
      if (last && Math.abs(last.y - it.yTop) <= 3.5) {
        last.parts.push(it)
      } else {
        grupos.push({ y: it.yTop, parts: [it] })
      }
    }

    for (const g of grupos) {
      g.parts.sort((a, b) => a.x - b.x)
      todasLinhas.push(g.parts.map((x) => x.str).join(' '))
    }
  }

  return parseHistoricoLinhas(todasLinhas, grafo)
}
