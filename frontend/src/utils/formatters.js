export function codigoCurto(codigo, curso = null) {
  const rx = curso?.codigoPrefixRegex || /^G\d{2}/
  return (codigo || '').replace(rx, '').split('.')[0]
}

const NOME_MAP = {
  'CÁLCULO COM FUNÇÕES DE UMA VARIÁVEL REAL': 'Cálculo I',
  'CÁLCULO COM FUNÇÕES DE VÁRIAS VARIÁVEIS I': 'Cálculo II',
  'CÁLCULO COM FUNÇÕES DE VÁRIAS VARIÁVEIS II': 'Cálculo III',
  'GEOMETRIA ANALÍTICA E ÁLGEBRA LINEAR': 'GAAL',
  'INTRODUÇÃO À PROGRAMAÇÃO DE COMPUTADORES': 'Intro. Prog.',
  'LABORATÓRIO DE INTRODUÇÃO À PROGRAMAÇÃO DE COMPUTADORES': 'Lab. Prog.',
  'PROGRAMAÇÃO ORIENTADA À OBJETOS': 'POO',
  'PROGRAMAÇÃO ORIENTADA A OBJETOS': 'POO',
  'LABORATÓRIO DE PROGRAMAÇÃO ORIENTADA A OBJETOS': 'Lab. POO',
  'SISTEMAS DIGITAIS PARA COMPUTAÇÃO': 'Sist. Dig.',
  'LABORATÓRIO DE SISTEMAS DIGITAIS PARA COMPUTAÇÃO': 'Lab. SD',
  'CONTEXTO SOCIAL E PROFISSIONAL DA ENGENHARIA DE COMPUTAÇÃO': 'Ctx. Eng.',
  'FILOSOFIA DA TECNOLOGIA': 'Filosofia',
  'MATEMÁTICA DISCRETA': 'Mat. Disc.',
  'FUNDAMENTOS DE MECÂNICA': 'Mecânica',
  'INTEGRAÇÃO E SÉRIES': 'Integração',
  'INTRODUÇÃO À SOCIOLOGIA': 'Sociologia',
  'METODOLOGIA CIENTÍFICA': 'Met. Cient.',
  'ALGORITMOS E ESTRUTURAS DE DADOS I': 'AED I',
  'LABORATÓRIO DE ALGORITMOS E ESTRUTURAS DE DADOS I': 'Lab. AED I',
  'ALGORITMOS E ESTRUTURAS DE DADOS II': 'AED II',
  'ARQUITETURA E ORGANIZAÇÃO DE COMPUTADORES I': 'AOC I',
  'LABORATÓRIO DE ARQUITETURA E ORGANIZAÇÃO DE COMPUTADORES I': 'Lab. AOC I',
  'ARQUITETURA E ORGANIZAÇÃO DE COMPUTADORES II': 'AOC II',
  'LABORATÓRIO DE ARQUITETURA E ORGANIZAÇÃO DE COMPUTADORES II': 'Lab. AOC II',
  'EQUAÇÕES DIFERENCIAIS ORDINÁRIAS': 'EDO',
  'FÍSICA EXPERIMENTAL - MECÂNICA, OSCILAÇÕES, FLUIDOS E TERMODINÂMICA-(MOFT)': 'Fís. MOFT',
  'FUNDAMENTOS DE OSCILAÇÕES, FLUIDOS E TERMODINÂMICA - (OFT)': 'Fís. OFT',
  'ANÁLISE DE CIRCUITOS ELÉTRICOS': 'Circuitos',
  'FÍSICA EXPERIMENTAL - ELETROMAGNETISMO': 'Fís. Eletr.',
  'FUNDAMENTOS DE ELETROMAGNETISMO': 'Eletromag.',
  'LINGUAGENS DE PROGRAMAÇÃO': 'Ling. Prog.',
  'MÉTODOS NUMÉRICOS COMPUTACIONAIS': 'Mét. Num.',
  'BANCO DE DADOS I': 'BD I',
  'ELETRÔNICA': 'Eletrônica',
  'LABORATÓRIO DE ELETRÔNICA': 'Lab. Eletr.',
  'ENGENHARIA DE SOFTWARE': 'Eng. Soft.',
  'ESTATÍSTICA': 'Estatística',
  'SINAIS E SISTEMAS LINEARES': 'Sinais',
  'INTELIGÊNCIA ARTIFICIAL': 'IA',
  'LINGUAGENS FORMAIS E AUTÔMATOS': 'LFA',
  'REDES DE COMPUTADORES I': 'Redes I',
  'LABORATÓRIO DE REDES DE COMPUTADORES I': 'Lab. Redes',
  'TEORIA DE CONTROLE': 'Controle',
  'LABORATÓRIO DE TEORIA DE CONTROLE': 'Lab. Contr.',
  'SISTEMAS OPERACIONAIS': 'SO',
  'COMPILADORES': 'Compilad.',
  'INTELIGÊNCIA COMPUTACIONAL': 'Int. Comp.',
  'MICROPROCESSADORES E MICROCONTROLADORES': 'Microproc.',
  'LABORATÓRIO DE MICROPROCESSADORES E MICROCONTROLADORES': 'Lab. Micro',
  'PESQUISA OPERACIONAL': 'Pesq. Op.',
  'CIÊNCIA DOS DADOS': 'C. Dados',
  'COMPUTAÇÃO GRÁFICA': 'Comp. Gráf.',
  'GESTÃO ORGANIZACIONAL': 'Gestão Org.',
  'INTERAÇÃO HUMANO-COMPUTADOR': 'IHC',
  'SISTEMAS DISTRIBUÍDOS': 'Sist. Dist.',
  'EMPREENDEDORISMO E PLANO DE NEGÓCIOS': 'Empreend.',
  'METODOLOGIA DE PESQUISA': 'Met. Pesq.',
  'PSICOLOGIA APLICADA ÀS ORGANIZAÇÕES': 'Psicologia',
  'ATIVIDADE DE PROJETO FINAL DE CURSO I - ENGENHARIA DE COMPUTAÇÃO': 'TCC I',
  'ATIVIDADE DE PROJETO FINAL DE CURSO II - ENGENHARIA DE COMPUTAÇÃO': 'TCC II',
  'ATIVIDADE DE ESTÁGIO SUPERVISIONADO - ENGENHARIA COMPUTAÇÃO': 'Ativ. Est.',
  'ESTÁGIO CURRICULAR OBRIGATÓRIO - ENGENHARIA DE COMPUTAÇÃO': 'Estágio',
  'PROGRAMAÇÃO EM PYTHON': 'Python',
  'HEURÍSTICAS E META-HEURÍSTICAS': 'Metaheuríst.',
  'LABORATÓRIO DE QUÍMICA BÁSICA': 'Lab. Química',
  'QUÍMICA BÁSICA': 'Química Bás.',
}

export function abreviarNome(nome) {
  if (!nome) return ''
  const key = nome.trim().toUpperCase().replace(/\s+/g, ' ')
  if (NOME_MAP[key]) return NOME_MAP[key]

  const cleaned = nome
    .replace(/^T[ÓO]PICOS ESPECIAIS EM [^:]+:\s*/i, '')
    .trim()

  const shortened = cleaned
    .replace(/^LABORAT[ÓO]RIO DE /i, 'Lab. ')
    .replace(/^FUNDAMENTOS DE /i, 'Fund. ')
    .replace(/^INTRODU[ÇC][ÃA]O [ÀA] /i, 'Intro. ')
    .replace(/^PROGRAMA[ÇC][ÃA]O EM /i, 'Prog. ')
    .replace(/^ENGENHARIA DE /i, 'Eng. ')
    .replace(/^ORGANIZA[ÇC][ÃA]O DE /i, 'Org. ')
    .replace(/^AVALIA[ÇC][ÃA]O DE COMPET[ÊE]NCIAS EM ENGENHARIA DE COMPUTA[ÇC][ÃA]O/i, 'Aval. Comp.')
    .replace(/^PROJETOS INTEGRADORES PARA SOLU[ÇC][ÃA]O DE PROBLEMAS REAIS/i, 'Proj. Integr.')
    .replace(/^TECNOLOGIAS? SOCIAIS DIGITAIS/i, 'Tec. Sociais')
    .replace(/^APRENDIZADO DE M[ÁA]QUINA/i, 'Aprend. Máq.')

  if (shortened.length > 22) {
    return `${shortened.slice(0, 20).trimEnd()}…`
  }
  return shortened
}
