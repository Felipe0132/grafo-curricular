import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = path.resolve(__dirname, '../frontend/public')
const MANIFEST_PATH = path.join(PUBLIC_DIR, 'ultimo-horario-ufcimg.json')
const LOCAL_PDF_PATH = path.join(PUBLIC_DIR, 'horarios-exemplo-2026_2.pdf')

const UFCIMG_HORARIOS_PAGE =
  'https://www.eng-computacao.divinopolis.cefetmg.br/2019/03/18/horario-de-aulas/'

function normLabel(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function extrairLinkAula(listaHtml) {
  const links = [...listaHtml.matchAll(/<a[^>]+href=["']([^"']+\.pdf[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({
      url: m[1].trim(),
      titulo: m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
    }))
    .filter((l) => l.url && /\.pdf(\?|$)/i.test(l.url))
  if (links.length === 0) return null
  return (
    links.find((l) => {
      const n = normLabel(l.titulo)
      return n.includes('horario de aulas') && !n.includes('laboratorio') && !n.includes('sala')
    }) || links[0]
  )
}

function parseSection(html, sectionLabel) {
  const rx = new RegExp(`<p[^>]*>\\s*${sectionLabel}\\s*:<\\/p>\\s*<ul[^>]*>([\\s\\S]*?)<\\/ul>`, 'i')
  const match = html.match(rx)
  return match ? extrairLinkAula(match[1]) : null
}

async function main() {
  const resp = await fetch(UFCIMG_HORARIOS_PAGE, {
    signal: AbortSignal.timeout(10000),
    headers: { 'User-Agent': 'RelacaoMateriasBot/1.0' },
  })
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
  const html = await resp.text()

  const proximo = parseSection(html, 'Pr[óo]ximo')
  const atual = parseSection(html, 'Atual')
  if (!proximo && !atual) {
    throw new Error('Nenhum link de Próximo ou Atual encontrado na página oficial.')
  }

  const modMatch = html.match(/Última modificação:\s*<strong[^>]*>([\s\S]*?)<\/strong>/i)
  const ultimaModificacao = modMatch ? modMatch[1].replace(/<[^>]+>/g, '').trim() : null

  const origemSecao = proximo ? 'proximo' : 'atual'
  const selecionado = proximo || atual

  // Baixar PDF mais recente para fallback local sem CORS
  const pdfResp = await fetch(selecionado.url, { signal: AbortSignal.timeout(15000) })
  if (!pdfResp.ok) throw new Error(`Falha ao baixar PDF: HTTP ${pdfResp.status}`)
  const pdfBuf = Buffer.from(await pdfResp.arrayBuffer())
  fs.mkdirSync(PUBLIC_DIR, { recursive: true })
  fs.writeFileSync(LOCAL_PDF_PATH, pdfBuf)

  const manifest = {
    origemSecao,
    selecionado,
    proximo,
    atual,
    ultimaModificacao,
    paginaUrl: UFCIMG_HORARIOS_PAGE,
    localPdfUrl: './horarios-exemplo-2026_2.pdf',
  }
  fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`Sincronizado (${origemSecao}): ${selecionado.titulo} -> ${selecionado.url}`)
}

main().catch((err) => {
  console.warn(`Aviso: não foi possível sincronizar horário oficial (${err.message}). Mantendo cópia local.`)
  process.exit(0)
})
