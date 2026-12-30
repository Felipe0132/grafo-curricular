export const UFCIMG_HORARIOS_PAGE =
  'https://www.eng-computacao.divinopolis.cefetmg.br/2019/03/18/horario-de-aulas/'

export const UFCIMG_WP_API =
  'https://www.eng-computacao.divinopolis.cefetmg.br/wp-json/wp/v2/posts/53'

const FALLBACK_INFO = {
  origemSecao: 'atual',
  selecionado: {
    titulo: 'Horário de Aulas 2026.2',
    url: 'https://www.eng-computacao.divinopolis.cefetmg.br/wp-content/uploads/sites/205/2026/07/Horarios-2026-2-Engenharia-de-Computacao.pdf',
  },
  proximo: null,
  atual: {
    titulo: 'Horário de Aulas 2026.2',
    url: 'https://www.eng-computacao.divinopolis.cefetmg.br/wp-content/uploads/sites/205/2026/07/Horarios-2026-2-Engenharia-de-Computacao.pdf',
  },
  ultimaModificacao: 'Terça-feira, 28 de julho de 2026',
  paginaUrl: UFCIMG_HORARIOS_PAGE,
  localPdfUrl: './horarios-exemplo-2026_2.pdf',
  aoVivo: false,
}

function normLabel(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function extrairLinkAulaDaLista(listaHtml) {
  if (!listaHtml) return null
  const links = [...listaHtml.matchAll(/<a[^>]+href=["']([^"']+\.pdf[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({
      url: m[1].trim(),
      titulo: m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(),
    }))
    .filter((l) => l.url && /\.pdf(\?|$)/i.test(l.url))

  if (links.length === 0) return null

  const preferido = links.find((l) => {
    const n = normLabel(l.titulo)
    return n.includes('horario de aulas') && !n.includes('laboratorio') && !n.includes('sala')
  })
  return preferido || links[0]
}

function parseSectionRegex(html, sectionLabel) {
  const pattern = new RegExp(
    `<p[^>]*>\\s*${sectionLabel}\\s*:<\\/p>\\s*<ul[^>]*>([\\s\\S]*?)<\\/ul>`,
    'i',
  )
  const match = html.match(pattern)
  if (!match) return null
  return extrairLinkAulaDaLista(match[1])
}

export function parseUfcimgHorariosHtml(html) {
  if (!html || typeof html !== 'string') return null

  let proximo = null
  let atual = null
  let ultimaModificacao = null

  const modMatch = html.match(/Última modificação:\s*<strong[^>]*>([\s\S]*?)<\/strong>/i)
  if (modMatch) {
    ultimaModificacao = modMatch[1].replace(/<[^>]+>/g, '').trim()
  }

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const paras = [...doc.querySelectorAll('p')]
    for (const p of paras) {
      const txt = normLabel(p.textContent)
      if (txt !== 'proximo:' && txt !== 'atual:') continue
      let sib = p.nextElementSibling
      while (sib && sib.tagName.toLowerCase() !== 'ul' && sib.tagName.toLowerCase() !== 'hr') {
        sib = sib.nextElementSibling
      }
      if (!sib || sib.tagName.toLowerCase() !== 'ul') continue
      const link = extrairLinkAulaDaLista(sib.innerHTML)
      if (txt === 'proximo:') proximo = link
      if (txt === 'atual:') atual = link
    }
  } else {
    proximo = parseSectionRegex(html, 'Pr[óo]ximo')
    atual = parseSectionRegex(html, 'Atual')
  }

  if (!proximo && !atual) return null

  const origemSecao = proximo ? 'proximo' : 'atual'
  const selecionado = proximo || atual

  return {
    origemSecao,
    selecionado,
    proximo,
    atual,
    ultimaModificacao,
    paginaUrl: UFCIMG_HORARIOS_PAGE,
  }
}

export function formatarDataModificacao(isoStr) {
  if (!isoStr) return null
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })
}

export async function buscarUltimoHorarioUfcimg(curso = null) {
  const cfg = curso?.horariosOficiais
  if (cfg && !cfg.manifestUrl && !cfg.wpApiUrl) {
    if (cfg.localPdfUrl) {
      return {
        origemSecao: 'proximo',
        selecionado: {
          titulo: cfg.fallbackTitulo || 'Horário Geral 2027.1',
          url: cfg.localPdfUrl,
        },
        proximo: {
          titulo: cfg.fallbackTitulo || 'Horário Geral 2027.1',
          url: cfg.localPdfUrl,
        },
        atual: null,
        ultimaModificacao: cfg.fallbackModificacao || null,
        paginaUrl: cfg.paginaUrl,
        localPdfUrl: cfg.localPdfUrl,
        isLocalOnly: true,
        aoVivo: false,
      }
    }
    return {
      origemSecao: null,
      selecionado: null,
      proximo: null,
      atual: null,
      ultimaModificacao: null,
      paginaUrl: cfg.paginaUrl,
      localPdfUrl: null,
      aoVivo: false,
    }
  }

  let info = {
    ...FALLBACK_INFO,
    ...(cfg?.paginaUrl ? { paginaUrl: cfg.paginaUrl } : {}),
    ...(cfg?.localPdfUrl !== undefined ? { localPdfUrl: cfg.localPdfUrl } : {}),
  }

  // 1. Manifesto local (garante funcionamento instantâneo mesmo sem CORS)
  try {
    const manifestUrl = cfg?.manifestUrl || './ultimo-horario-ufcimg.json'
    const localResp = await fetch(manifestUrl, { cache: 'no-store' })
    if (localResp.ok) {
      const localJson = await localResp.json()
      if (localJson?.selecionado?.url) {
        info = { ...info, ...localJson, aoVivo: false }
      }
    }
  } catch {
    // mantém FALLBACK_INFO
  }

  // 2. Tentativa ao vivo via WordPress REST API (timeout curto)
  const wpApiUrl = cfg?.wpApiUrl || UFCIMG_WP_API
  if (wpApiUrl && typeof AbortController !== 'undefined') {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4000)
    try {
      const resp = await fetch(wpApiUrl, { signal: controller.signal })
      if (resp.ok) {
        const post = await resp.json()
        const rendered = post?.content?.rendered || ''
        const parsed = parseUfcimgHorariosHtml(rendered)
        if (parsed?.selecionado?.url) {
          const mesmaUrl = parsed.selecionado.url === info.selecionado?.url
          info = {
            ...info,
            ...parsed,
            ultimaModificacao:
              parsed.ultimaModificacao ||
              formatarDataModificacao(post.modified) ||
              info.ultimaModificacao,
            localPdfUrl: mesmaUrl ? info.localPdfUrl : null,
            aoVivo: true,
          }
        }
      }
    } catch {
      // site indisponível ou CORS bloqueado — mantém manifesto local silenciosamente
    } finally {
      clearTimeout(timer)
    }
  }

  return info
}

export async function carregarPdfOficialUfcimg(info) {
  const alvo = info || FALLBACK_INFO
  const nomeArquivo = (() => {
    try {
      const parts = new URL(alvo.selecionado.url).pathname.split('/')
      return decodeURIComponent(parts[parts.length - 1] || '') || 'horario-ufcimg.pdf'
    } catch {
      return `${alvo.selecionado.titulo}.pdf`
    }
  })()

  // Se há cópia local sincronizada da exata mesma URL (sem CORS), carrega direto
  if (alvo.localPdfUrl) {
    const resp = await fetch(alvo.localPdfUrl)
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    return { buffer: await resp.arrayBuffer(), fileName: nomeArquivo }
  }

  // Se veio ao vivo de uma URL nova, tenta fetch direto; se CORS bloquear, cai para local (quando existir)
  try {
    const resp = await fetch(alvo.selecionado.url)
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    return { buffer: await resp.arrayBuffer(), fileName: nomeArquivo }
  } catch (remoteErr) {
    if (alvo.localPdfUrl) {
      const resp = await fetch(alvo.localPdfUrl)
      if (!resp.ok) throw remoteErr
      return { buffer: await resp.arrayBuffer(), fileName: nomeArquivo }
    }
    throw new Error(
      `O navegador bloqueou o download direto de "${alvo.selecionado.titulo}". Baixe o PDF pela página oficial e envie no campo abaixo.`,
    )
  }
}
