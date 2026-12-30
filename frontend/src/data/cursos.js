import grafoCOM2023 from './grafo_COM2023.json'
import {
  matchTituloComputacao,
  matchTituloMecatronica,
  matchTituloModa,
} from '../utils/pdfRules.js'

export const CURSOS = [
  {
    id: 'computacao',
    sigla: 'COM2023',
    siglaCurta: 'COM',
    nome: 'Engenharia de Computação',
    nomeCurto: 'Eng. Computação',
    campus: 'UFCIMG Divinópolis',
    disponivel: true,
    totalPeriodos: 10,
    turnoPadrao: 'diurno',
    chObrigatoriaPadrao: 3105,
    chOptativaMinimaPadrao: 240,
    chSemestrePadrao: 360,
    ofertaParImparPadrao: true,
    codigoPrefixRegex: /^G05/,
    temaStorageKey: 'com2023-tema',
    arquivoDatasetEsperado: 'dataset/materias_COM2023.json',
    seedP1: [
      'G05CFVR1.01',
      'G05GAAL0.01',
      'G05IPCO0.01',
      'G05LIPC0.01',
      'G05MDIS0.02',
      'G05CSPEC0.02',
      'G05FITE0.01',
    ],
    pdf: {
      matchTitulo: matchTituloComputacao,
      prefixoPeriodoRegex: /^EC(\d{2})$/,
      aliasesNome: {
        'trabalho de conclusao de curso i': 'G05PFCOMP1.01',
        'trabalho de conclusao de curso ii': 'G05PFCOMP2.01',
        'python': 'G05PPYT0.01',
        'metaheuristicas multiobjetivos': 'G05HMHE0.01',
        'heuristicas e metaheuristicas': 'G05HMHE0.01',
        'programacao de computadores ii': 'G05POOB0.01',
        'laboratorio programacao de computadores ii': 'G05LPOO0.01',
        'laboratorio de programacao de computadores ii': 'G05LPOO0.01',
        'aprendizado de maquina': 'GT05SIN011.1',
        'estrategias em aprendizado de maquina e aplicacoes': 'GT05SIN011.1',
        'avaliacao de competencias em engenharia de computacao': 'GT05PPI006.1',
        'avaliacao de competencias em engenharia de': 'GT05PPI006.1',
        'programacao em linux': 'GT05FEC001.1',
        'projetos integradores para solucao de problemas reais': 'GT05PPI005.1',
        'tecnologias sociais digitais': 'GT05FEC002.1',
        'tecnologia sociais digitais': 'GT05FEC002.1',
        'programacao para dispositivos moveis': 'G05PDMO0.01',
        'lab de introducao de prog comp': 'G05LIPC0.01',
        'eng software i': 'G05ESOF0.01',
        'startups': 'GT05CSA001.1',
      },
      aliasesSigla: {
        filtec: 'filosofia da tecnologia',
        matdisc: 'matematica discreta',
        ipc: 'introducao a programacao de computadores',
        lipc: 'lab de introducao de prog comp',
        esi: 'eng software',
        bd1: 'banco de dados i',
        lelet: 'lab de eletronica',
        elet: 'eletronica',
        lmm: 'laboratorio de microprocessadores',
        mm: 'microprocessadores e microcontroladores',
        mp: 'metodologia de pesquisa',
        psico: 'psicologia aplicada',
        soc: 'introducao a sociologia',
        emp: 'empreendedorismo',
        ml: 'aprendizado de maquina',
        hm: 'heuristicas e metaheuristicas',
        vc: 'visao computacional',
        gf: 'gestao financeira',
        pfh: 'programacao de fpgas',
        pl: 'programacao em linux',
        pdm: 'programacao para dispositivos moveis',
        pw: 'programacao web',
        sa: 'sensores e aplicacoes',
        lsa: 'laboratorio de sensores e aplicacoes',
        startups: 'startups',
        femoft: 'fisica experimental moft',
        aedi: 'algoritmos e estruturas de dados i',
        laedi: 'lab de algoritmos e estruturas de dados i',
        aoci: 'arquitetura e organizacao de computadores i',
        laoci: 'lab de arquitetura e organizacao de computadores i',
      },
    },
    horariosOficiais: {
      paginaUrl: 'https://www.eng-computacao.divinopolis.cefetmg.br/2019/03/18/horario-de-aulas/',
      wpApiUrl: 'https://www.eng-computacao.divinopolis.cefetmg.br/wp-json/wp/v2/posts/53',
      manifestUrl: './ultimo-horario-ufcimg.json',
      localPdfUrl: './horarios-exemplo-2026_2.pdf',
      altLocalPdfUrl: './horarios-geral-2027_1.pdf',
      altTitulo: 'Horário Geral 2027.1 (Campus)',
      fallbackTitulo: 'Horário de Aulas 2026.2',
      fallbackUrl: 'https://www.eng-computacao.divinopolis.cefetmg.br/wp-content/uploads/sites/205/2026/07/Horarios-2026-2-Engenharia-de-Computacao.pdf',
      fallbackModificacao: 'Terça-feira, 28 de julho de 2026',
    },
    loadGrafo: async () => grafoCOM2023,
  },
  {
    id: 'mecatronica',
    sigla: 'MCT2023',
    siglaCurta: 'MECA',
    nome: 'Engenharia Mecatrônica',
    nomeCurto: 'Eng. Mecatrônica',
    campus: 'UFCIMG Divinópolis',
    disponivel: true,
    totalPeriodos: 10,
    turnoPadrao: 'diurno',
    chObrigatoriaPadrao: 3465,
    chOptativaMinimaPadrao: 240,
    chSemestrePadrao: 360,
    ofertaParImparPadrao: true,
    codigoPrefixRegex: /^G05/,
    temaStorageKey: 'com2023-tema',
    arquivoDatasetEsperado: 'dataset/materias_MCT2023.json',
    seedP1: null,
    pdf: {
      matchTitulo: matchTituloMecatronica,
      prefixoPeriodoRegex: /^EM(\d{2})$/,
      aliasesNome: {
        'fisica experimental moft': 'G05FEMOFT.01',
        'lab fenomeno transporte': 'G05LFTR0.01',
        'laboratorio fenomeno transporte': 'G05LFTR0.01',
        'lab de usinagem': 'G05LUMA0.01',
        'laboratorio de usinagem': 'G05LUMA0.01',
        'maquinas eletricas': 'G05MELE1.01',
        'lab sensores e atuadores para a mecatronica': 'G05LSAM0.01',
        'laboratorio sensores e atuadores para a mecatronica': 'G05LSAM0.01',
        'banco de dados para aplicacoes iot': 'GT05PCC018.1',
        'modelagem de sistemas de energia eletrica': 'GT05CEE004.1',
        'modelagem e controle de conversores eletronicos de potencia': 'GT05CEE005.1',
        'laboratorio de sinais e sistemas': 'GT05MCP011.1',
        'telecomunicacoes aplicadas a mecatronica': 'GT05CEE003.1',
        'refrigeracao industrial': 'GT05TER001.3',
      },
      aliasesSigla: {
        mecfrfa: 'mecanica da fratura e fadiga',
        telamec: 'telecomunicacoes aplicadas a mecatronica',
        crelefin: 'criterios de resistencia usando elementos finitos',
        mdinveic: 'modelos dinamicos veiculares',
        bdiot: 'banco de dados para aplicacoes iot',
        cpbmod: 'controle preditivo baseado em modelo',
        ingiv: 'ingles iv',
        lqba: 'laboratorio de quimica basica',
        ldses: 'laboratorio de sinais e sistemas',
        labsmec: 'laboratorio de sistemas mecatronicos',
        labsapm: 'lab sensores e atuadores para a mecatronica',
        modsee: 'modelagem de sistemas de energia eletrica',
        mccep: 'modelagem e controle de conversores eletronicos de potencia',
        refind: 'refrigeracao industrial',
        tecfabii: 'tecnologia de fabricacao mecanica ii',
        usimii: 'usinagem dos materiais ii',
        indir: 'introducao ao direito',
        oueip: 'operacoes unitarias e equipamentos industriais',
        lpta: 'leitura e producao de textos academicos',
        cspem: 'contexto social e profissional da engenharia mecatronica',
      },
    },
    horariosOficiais: {
      paginaUrl: 'https://www.divinopolis.cefetmg.br/horarios-graduacao/',
      wpApiUrl: null,
      manifestUrl: null,
      localPdfUrl: './horarios-geral-2027_1.pdf',
      fallbackTitulo: 'Horário Geral 2027.1 (Eng. Mecatrônica)',
      fallbackUrl: null,
      fallbackModificacao: '25/11/2026',
    },
    loadGrafo: () => import('./grafo_MCT2023.json').then((m) => m.default),
  },
  {
    id: 'moda',
    sigla: 'DM2023',
    siglaCurta: 'MODA',
    nome: 'Design de Moda',
    nomeCurto: 'Design de Moda',
    campus: 'UFCIMG Divinópolis',
    disponivel: true,
    totalPeriodos: 8,
    turnoPadrao: 'noturno',
    chObrigatoriaPadrao: 2265,
    chOptativaMinimaPadrao: 180,
    chSemestrePadrao: 300,
    ofertaParImparPadrao: true,
    codigoPrefixRegex: /^G05/,
    temaStorageKey: 'com2023-tema',
    arquivoDatasetEsperado: 'dataset/materias_DM2023.json',
    seedP1: null,
    pdf: {
      matchTitulo: matchTituloModa,
      prefixoPeriodoRegex: /^DM(\d+)$/,
      aliasesNome: {
        'planejamento e desenvolvimeto de colecao comercial': 'G05PDCCO0.01',
        'planejamento e desenvolvimento de colecao comercial': 'G05PDCCO0.01',
        'educacao empreendedorismo e inovacao': 'G05EEIN0.02',
        'corsets': 'GT05PIM022.1',
        'ilustracao de calcados bols e acess': 'GT05DMO003.1',
        'maquinas especiais': 'GT05PIM023.1',
        'tecidos': 'GT05PIM025.1',
        'moda inclusiva diversidade e representatividade': 'G05MIDR0.01',
        'introducao ao direito': 'G05IDIR0.01',
      },
      aliasesSigla: {
        tep_ii: 'tecnologia da producao ii',
        mod_ii: 'modelagem industrial ii',
        pim_i: 'projeto integrador de moda i',
        minclusiva: 'moda inclusiva diversidade e representatividade',
        direi: 'introducao ao direito',
        ilucba: 'ilustracao de calcados',
        vitrin: 'vitrinismo e visual merchandising',
        defm: 'desenho de expressao e da figura de moda',
        erg: 'ergonomia aplicada a moda',
        had: 'historia da arte e do design',
        ipi: 'introducao a producao industrial',
        is: 'introducao a sociologia',
        tmt: 'tecnologia de materiais texteis',
        tfd: 'teoria e fundamentos do design',
        dmd: 'desenho de moda digital',
        dim: 'desenho e ilustracao de moda',
        msc: 'moda semiotica e comunicacao',
        fim: 'fotografia e imagem de moda',
        gfin: 'gestao financeira',
        mkt: 'marketing e comunicacao de moda',
        moul: 'moulage',
        pdcc: 'planejamento e desenvolvimeto de colecao comercial',
        prodm: 'producao de moda',
        pmb: 'pesquisa de mercado e branding',
        gpc: 'gestao de producao e custos',
        eei: 'educacao empreendedorismo e inovacao',
        csp: 'contexto social e profissional',
        maqe: 'maquinas especiais',
        cors: 'corsets',
        tecid: 'tecidos',
      },
    },
    horariosOficiais: {
      paginaUrl: 'https://www.divinopolis.cefetmg.br/horarios-graduacao/',
      wpApiUrl: null,
      manifestUrl: null,
      localPdfUrl: './horarios-geral-2027_1.pdf',
      fallbackTitulo: 'Horário Geral 2027.1 (Design de Moda)',
      fallbackUrl: null,
      fallbackModificacao: '25/11/2026',
    },
    loadGrafo: () => import('./grafo_DM2023.json').then((m) => m.default),
  },
]

export const CURSOS_BY_ID = Object.fromEntries(CURSOS.map((c) => [c.id, c]))

const CURSO_STORAGE_KEY = 'grafo-curso-ativo'

export function getCursoInicial() {
  try {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      const fromUrl = params.get('curso')
      if (fromUrl) {
        const mapped =
          fromUrl === 'com' ? 'computacao'
            : fromUrl === 'meca' ? 'mecatronica'
              : fromUrl
        if (CURSOS_BY_ID[mapped]) return mapped
      }
      const saved = localStorage.getItem(CURSO_STORAGE_KEY)
      if (saved && CURSOS_BY_ID[saved]) return saved
    }
  } catch {
    // ignora restrição de storage
  }
  return 'computacao'
}

export function salvarCursoAtivo(cursoId) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CURSO_STORAGE_KEY, cursoId)
    }
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      url.searchParams.set('curso', cursoId)
      window.history.replaceState({}, '', url.toString())
    }
  } catch {
    // ignora
  }
}

export async function carregarGrafoCurso(cursoId) {
  const curso = CURSOS_BY_ID[cursoId]
  if (!curso || !curso.disponivel || typeof curso.loadGrafo !== 'function') {
    return null
  }
  return curso.loadGrafo()
}
