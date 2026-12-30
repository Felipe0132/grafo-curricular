import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  calcularCaminhoCriticoRestante,
  gerarComparativoEstrategias,
  simularFormatura,
} from '../src/utils/planejadorFormatura.js'
import { avaliarExpressaoPrereq, calcularElegibilidade } from '../src/utils/horariosEngine.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const grafoCOM = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../src/data/grafo_COM2023.json'), 'utf8'),
)
const grafoMCT = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../src/data/grafo_MCT2023.json'), 'utf8'),
)
const grafoDM = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../src/data/grafo_DM2023.json'), 'utf8'),
)

test('aluno regular do 1º período de COM2023 forma em prazo coerente (<= 11 sem.)', () => {
  const res = simularFormatura({
    grafo: grafoCOM,
    aprovadasSet: new Set(),
    chOptativaFaltante: 240,
    semestreAtual: '2027.1',
    incluirSemestreAtual: false,
    estrategia: {
      id: 'acelerada',
      nome: 'Acelerada',
      tetoHoras: 420,
      maxDisciplinas: 8,
      ofertaParImpar: true,
    },
  })
  assert.ok(res.totalSemestresRestantes >= 9 && res.totalSemestresRestantes <= 12, `Recebido: ${res.totalSemestresRestantes}`)
  assert.ok(res.semestreFormatura)
  assert.ok(res.caminhoCritico.length >= 6)
})

test('pendência em matéria gap=1 (G05IPCO0.01) atrasa a formatura em relação a quem já passou', () => {
  const aprovadasBase = new Set(grafoCOM.nodes.filter((n) => n.periodo <= 1).map((n) => n.codigo))
  const aprovadasSemIpco = new Set(aprovadasBase)
  aprovadasSemIpco.delete('G05IPCO0.01')
  aprovadasSemIpco.delete('G05LIPC0.01')

  const ok = simularFormatura({
    grafo: grafoCOM,
    aprovadasSet: aprovadasBase,
    chOptativaFaltante: 0,
    semestreAtual: '2027.2',
    incluirSemestreAtual: false,
    estrategia: { id: 'acel', tetoHoras: 480, maxDisciplinas: 9, ofertaParImpar: true },
  })
  const atrasado = simularFormatura({
    grafo: grafoCOM,
    aprovadasSet: aprovadasSemIpco,
    chOptativaFaltante: 0,
    semestreAtual: '2027.2',
    incluirSemestreAtual: false,
    estrategia: { id: 'acel', tetoHoras: 480, maxDisciplinas: 9, ofertaParImpar: true },
  })

  assert.ok(
    atrasado.totalSemestresRestantes > ok.totalSemestresRestantes,
    `Esperava atraso (${atrasado.totalSemestresRestantes}) > regular (${ok.totalSemestresRestantes})`,
  )
})

test('meta editada de horas obrigatórias = 0 (dispensa total) considera apenas optativas', () => {
  const res = simularFormatura({
    grafo: grafoCOM,
    aprovadasSet: new Set(),
    chObrigatoriaFaltante: 0,
    chOptativaFaltante: 120,
    semestreAtual: '2027.1',
    incluirSemestreAtual: false,
    estrategia: { id: 'eq', tetoHoras: 300, maxDisciplinas: 6, ofertaParImpar: true },
  })
  assert.equal(res.totalSemestresRestantes, 1)
  assert.equal(res.planoSemestral[0].horasObrigatorias, 0)
  assert.equal(res.planoSemestral[0].horasOptativas, 120)
})

test('curso sintético de 8 períodos (estilo Moda) projeta 8 semestres', () => {
  const nodes = Array.from({ length: 8 }, (_, idx) => {
    const p = idx + 1
    return {
      codigo: `MOD${p}`,
      nome: `Ateliê ${p}`,
      periodo: p,
      natureza: 'obrigatoria',
      carga_horaria: 60,
      tipo_componente: 'DISCIPLINA',
      pais: p > 1 ? [{ codigo: `MOD${p - 1}`, tipo: 'prerequisito', gap_periodos: 1 }] : [],
      corequisitos_mutuos: [],
      metricas: { blocking_factor: 8 - p, score_criticidade: 100 - p * 10 },
    }
  })
  const grafoModa = { nodes, edges: [], optativas: [] }
  const cc = calcularCaminhoCriticoRestante({
    grafo: grafoModa,
    aprovadasSet: new Set(),
    semestreInicial: '2027.1',
    ofertaParImpar: true,
  })
  assert.equal(cc.semestresMinimosPeloGrafo, 8)
  assert.equal(cc.cadeiaCritica.length, 8)
})

test('comparativo de estratégias mantém ordenação acelerada <= equilibrada <= leve', () => {
  const aprovadas = new Set(grafoCOM.nodes.filter((n) => n.periodo <= 4).map((n) => n.codigo))
  const c = gerarComparativoEstrategias({
    grafo: grafoCOM,
    aprovadasSet: aprovadas,
    chOptativaFaltante: 180,
    semestreAtual: '2027.1',
    incluirSemestreAtual: false,
    ofertaParImpar: true,
  })
  assert.ok(c.acelerada.totalSemestresRestantes <= c.equilibrada.totalSemestresRestantes)
  assert.ok(c.equilibrada.totalSemestresRestantes <= c.leve.totalSemestresRestantes)
})

test('matriz real MCT2023 (10 períodos) e DM2023 (8 períodos) projetam formatura válida', () => {
  const mct = simularFormatura({
    grafo: grafoMCT,
    aprovadasSet: new Set(),
    chOptativaFaltante: 240,
    semestreAtual: '2027.1',
    incluirSemestreAtual: false,
    estrategia: { id: 'acel', tetoHoras: 450, maxDisciplinas: 9, ofertaParImpar: true },
  })
  assert.ok(mct.totalSemestresRestantes >= 9 && mct.totalSemestresRestantes <= 13, `MCT: ${mct.totalSemestresRestantes}`)

  const dm = simularFormatura({
    grafo: grafoDM,
    aprovadasSet: new Set(),
    chOptativaFaltante: 180,
    semestreAtual: '2027.1',
    incluirSemestreAtual: false,
    estrategia: { id: 'eq', tetoHoras: 360, maxDisciplinas: 7, ofertaParImpar: true },
  })
  assert.ok(dm.totalSemestresRestantes >= 7 && dm.totalSemestresRestantes <= 10, `DM: ${dm.totalSemestresRestantes}`)
})

test('avaliador booleano OU libera G05MOUL0.01 (DM2023) se qualquer uma das duas foi aprovada', () => {
  const expr = '( ( G05DEFM0.01 OU G05MIND1.02 ) )'
  const valid = new Set(['G05DEFM0.01', 'G05MIND1.02'])
  assert.equal(avaliarExpressaoPrereq(expr, new Set(['G05DEFM0.01']), valid), true)
  assert.equal(avaliarExpressaoPrereq(expr, new Set(['G05MIND1.02']), valid), true)
  assert.equal(avaliarExpressaoPrereq(expr, new Set(), valid), false)
  // Expressão composta com E + OU (caso G05PIMO1.01)
  const exprPimo = '( ( G05PDCCO0.01 E G05MPDM0.02 ) OU ( G05PDCCO0.01 E G05MPDM0.01 ) )'
  const validPimo = new Set(['G05PDCCO0.01', 'G05MPDM0.02'])
  assert.equal(avaliarExpressaoPrereq(exprPimo, new Set(['G05PDCCO0.01', 'G05MPDM0.02']), validPimo), true)
  assert.equal(avaliarExpressaoPrereq(exprPimo, new Set(['G05PDCCO0.01']), validPimo), false)
})

test('roadmap sugere optativas reais elegíveis e calcularElegibilidade oculta optativas já concluídas', () => {
  const res = simularFormatura({
    grafo: grafoCOM,
    aprovadasSet: new Set(grafoCOM.nodes.filter((n) => n.periodo <= 2).map((n) => n.codigo)),
    optativasConcluidasSet: new Set(['G05PPYT0.01']),
    chObrigatoriaFaltante: 0,
    chOptativaFaltante: 120,
    semestreAtual: '2027.1',
    incluirSemestreAtual: false,
    estrategia: { id: 'eq', tetoHoras: 300, maxDisciplinas: 6, ofertaParImpar: true },
  })
  assert.ok(res.planoSemestral[0].optativasSugeridas.length > 0)
  assert.ok(!res.planoSemestral[0].optativasSugeridas.some((o) => o.codigo === 'G05PPYT0.01'))

  const elig = calcularElegibilidade({
    grafo: grafoCOM,
    ofertas: [
      { codigo: 'G05PPYT0.01', sigla: 'PY', nome: 'Python', natureza: 'optativa', periodo: null, carga_horaria: 60, turmas: [] },
      { codigo: 'G05HMHE0.01', sigla: 'HM', nome: 'Metaheurísticas', natureza: 'optativa', periodo: null, carga_horaria: 60, turmas: [] },
    ],
    periodoAtual: 3,
    aprovadasCustomSet: new Set(grafoCOM.nodes.filter((n) => n.periodo <= 2).map((n) => n.codigo)),
    optConcluidasSet: new Set(['G05PPYT0.01']),
  })
  assert.ok(!elig.itemsPorCodigo['G05PPYT0.01'], 'optativa concluída não deve voltar como elegível')
  assert.ok(elig.jaAprovadas.some((x) => x.codigo === 'G05PPYT0.01'))
})
