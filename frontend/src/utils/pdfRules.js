export const SALA_REGEX = /^(?:\d{3}[A-Z]?(?:\s*,\s*\d{3}[A-Z]?)*|QP)$/

export function parseLinhaDisciplina(linhaTexto) {
  const limpo = String(linhaTexto || '').replace(/\s+/g, ' ').trim()
  if (!limpo) return null
  if (/^(Disciplinas|Quantidade|Aulas\/semana)/i.test(limpo)) return null

  const match = limpo.match(/^([A-Z]{2,6}\s*[-–]?\s*OPT|[A-Z]{2,5}\d{0,2})\s*[-–]\s*(.+?)(?:\s+(\*?\d+))?$/i)
  if (!match) return null

  return {
    prefixo: match[1].replace(/\s+/g, '').toUpperCase().trim(),
    nomePdf: match[2].trim(),
    quantidade: match[3] ? parseInt(match[3].replace('*', ''), 10) : null,
  }
}

export function matchTituloComputacao(titulo) {
  const txt = String(titulo || '').trim()
  const mPer = txt.match(/Hor[áa]rio:\s*Eng\.?\s*Computa[çc][ãa]o\s*[-–]?\s*(\d+)/i)
  if (mPer) {
    const periodo = parseInt(mPer[1], 10)
    return {
      pertence: true,
      ehOptativa: false,
      ehFlex: false,
      periodo,
      origem: `EC${String(periodo).padStart(2, '0')}`,
    }
  }
  if (/Hor[áa]rio:\s*EC\s*[-–]?\s*OPT\b/i.test(txt)) {
    return {
      pertence: true,
      ehOptativa: true,
      ehFlex: false,
      periodo: null,
      origem: 'EC-OPT',
    }
  }
  if (/Hor[áa]rio:\s*FLEX\b/i.test(txt)) {
    return {
      pertence: true,
      ehOptativa: false,
      ehFlex: true,
      periodo: null,
      origem: 'FLEX',
    }
  }
  return { pertence: false }
}

export function matchTituloMecatronica(titulo) {
  const txt = String(titulo || '').trim()
  const mPer = txt.match(/Hor[áa]rio:\s*Eng\.?\s*Mecatr[ôo]nica\s*[-–]?\s*(\d+)/i)
  if (mPer) {
    const periodo = parseInt(mPer[1], 10)
    return {
      pertence: true,
      ehOptativa: false,
      ehFlex: false,
      periodo,
      origem: `EM${String(periodo).padStart(2, '0')}`,
    }
  }
  if (/Hor[áa]rio:\s*EM\s*[-–]?\s*OPT\b/i.test(txt)) {
    return {
      pertence: true,
      ehOptativa: true,
      ehFlex: false,
      periodo: null,
      origem: 'EM-OPT',
    }
  }
  if (/Hor[áa]rio:\s*FLEX\b/i.test(txt)) {
    return {
      pertence: true,
      ehOptativa: false,
      ehFlex: true,
      periodo: null,
      origem: 'FLEX',
    }
  }
  return { pertence: false }
}

export function matchTituloModa(titulo) {
  const txt = String(titulo || '').trim()
  const mPer = txt.match(/Hor[áa]rio:\s*D\.?\s*de\s*Moda\s*[-–]\s*(\d+)/i)
  if (mPer) {
    const periodo = parseInt(mPer[1], 10)
    return {
      pertence: true,
      ehOptativa: false,
      ehFlex: false,
      periodo,
      origem: `DM${String(periodo).padStart(2, '0')}`,
    }
  }
  if (/Hor[áa]rio:\s*D\.?\s*de\s*Moda\s*[-–]\s*(Extra|TE\b)/i.test(txt)) {
    const isTarde = /tarde/i.test(txt)
    const isNoite = /noite/i.test(txt)
    const origem = isTarde ? 'DM-TE-T' : isNoite ? 'DM-TE-N' : 'DM-OPT'
    return {
      pertence: true,
      ehOptativa: true,
      ehFlex: false,
      periodo: null,
      origem,
    }
  }
  return { pertence: false }
}
