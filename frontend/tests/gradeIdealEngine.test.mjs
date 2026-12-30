import test from 'node:test'
import assert from 'node:assert/strict'
import { montarGradesIdeais, turmaParaBitmask } from '../src/utils/gradeIdealEngine.js'
import { calcularElegibilidade } from '../src/utils/horariosEngine.js'

function makeGrafoSintetico() {
  return {
    nodes: [
      {
        codigo: 'A1',
        nome: 'Cálculo I',
        periodo: 1,
        natureza: 'obrigatoria',
        carga_horaria: 90,
        tipo_componente: 'DISCIPLINA',
        pais: [],
        corequisitos_mutuos: [],
        metricas: { blocking_factor: 10, score_criticidade: 95 },
      },
      {
        codigo: 'B1',
        nome: 'Programação',
        periodo: 1,
        natureza: 'obrigatoria',
        carga_horaria: 60,
        tipo_componente: 'DISCIPLINA',
        pais: [],
        corequisitos_mutuos: [{ codigo: 'B1L', nome: 'Lab Prog', periodo: 1 }],
        metricas: { blocking_factor: 8, score_criticidade: 90 },
      },
      {
        codigo: 'B1L',
        nome: 'Lab Prog',
        periodo: 1,
        natureza: 'obrigatoria',
        carga_horaria: 30,
        tipo_componente: 'DISCIPLINA',
        pais: [],
        corequisitos_mutuos: [{ codigo: 'B1', nome: 'Programação', periodo: 1 }],
        metricas: { blocking_factor: 8, score_criticidade: 90 },
      },
      {
        codigo: 'A2',
        nome: 'Cálculo II',
        periodo: 2,
        natureza: 'obrigatoria',
        carga_horaria: 60,
        tipo_componente: 'DISCIPLINA',
        pais: [{ codigo: 'A1', tipo: 'prerequisito', gap_periodos: 1 }],
        corequisitos_mutuos: [],
        metricas: { blocking_factor: 4, score_criticidade: 60 },
      },
      {
        codigo: 'C1',
        nome: 'Filosofia',
        periodo: 1,
        natureza: 'obrigatoria',
        carga_horaria: 30,
        tipo_componente: 'DISCIPLINA',
        pais: [],
        corequisitos_mutuos: [],
        metricas: { blocking_factor: 0, score_criticidade: 5 },
      },
    ],
    edges: [],
    optativas: [
      { codigo: 'OP1', nome: 'Python', carga_horaria: 60, prerequisitos: [], corequisitos: [] },
      { codigo: 'OP2', nome: 'Música (Noite)', carga_horaria: 60, prerequisitos: [], corequisitos: [] },
    ],
  }
}

function makeOfertas() {
  return [
    {
      codigo: 'A1',
      sigla: 'C1',
      nome: 'Cálculo I',
      natureza: 'obrigatoria',
      periodo: 1,
      carga_horaria: 90,
      turmas: [
        { id: 'EC01:Única', label: 'Única', grupo: 'Única', origem: 'EC01', isFlex: false, encontros: [{ dia: 'Segunda', slots: ['1M', '2M'] }] },
      ],
    },
    {
      codigo: 'C1', // conflita exatamente com A1!
      sigla: 'FIL',
      nome: 'Filosofia',
      natureza: 'obrigatoria',
      periodo: 1,
      carga_horaria: 30,
      turmas: [
        { id: 'EC01:Única', label: 'Única', grupo: 'Única', origem: 'EC01', isFlex: false, encontros: [{ dia: 'Segunda', slots: ['1M', '2M'] }] },
      ],
    },
    {
      codigo: 'B1',
      sigla: 'IP',
      nome: 'Programação',
      natureza: 'obrigatoria',
      periodo: 1,
      carga_horaria: 60,
      turmas: [
        { id: 'EC01:Única', label: 'Única', grupo: 'Única', origem: 'EC01', isFlex: false, encontros: [{ dia: 'Terça', slots: ['1M', '2M'] }] },
      ],
    },
    {
      codigo: 'B1L',
      sigla: 'LIP',
      nome: 'Lab Prog',
      natureza: 'obrigatoria',
      periodo: 1,
      carga_horaria: 30,
      turmas: [
        { id: 'EC01:G1', label: 'Grupo 1', grupo: 'Grupo 1', origem: 'EC01', isFlex: false, encontros: [{ dia: 'Terça', slots: ['1M', '2M'] }] }, // conflita com B1!
        { id: 'EC01:G2', label: 'Grupo 2', grupo: 'Grupo 2', origem: 'EC01', isFlex: false, encontros: [{ dia: 'Quarta', slots: ['3M', '4M'] }] },
      ],
    },
    {
      codigo: 'OP1',
      sigla: 'PY',
      nome: 'Python',
      natureza: 'optativa',
      periodo: null,
      carga_horaria: 60,
      turmas: [
        { id: 'EC-OPT:Única', label: 'Única', grupo: 'Única', origem: 'EC-OPT', isFlex: false, encontros: [{ dia: 'Quinta', slots: ['1T', '2T'] }] },
      ],
    },
    {
      codigo: 'OP2',
      sigla: 'MUS',
      nome: 'Música (Noite)',
      natureza: 'optativa',
      periodo: null,
      carga_horaria: 60,
      turmas: [
        { id: 'EC-OPT:Única', label: 'Única', grupo: 'Única', origem: 'EC-OPT', isFlex: false, encontros: [{ dia: 'Sexta', slots: ['1N', '2N'] }] },
      ],
    },
  ]
}

test('zero conflitos, co-requisito mútuo indivisível e caminho crítico vence terminal', () => {
  const grafo = makeGrafoSintetico()
  const ofertas = makeOfertas()
  const elegibilidade = calcularElegibilidade({ grafo, ofertas, periodoAtual: 1, regular: true })

  const res = montarGradesIdeais({
    grafo,
    elegibilidade,
    aprovadasSet: new Set(),
    chObrigatoriaFaltante: 240,
    chOptativaFaltante: 60,
    semestreAtual: '2027.1',
    opcoes: {
      objetivo: 'formatura',
      metaHoras: 300,
      maxDisciplinas: 6,
      turnosPermitidos: ['M', 'T'],
      incluirOptativas: true,
      incluirAdiantamento: true,
    },
  })

  assert.ok(res.opcoes.length > 0)
  const melhor = res.opcoes[0]
  // A1 (caminho crítico) deve estar selecionada e C1 (terminal em conflito) não
  assert.ok(melhor.selecionadas.A1, 'A1 (caminho crítico) deveria entrar')
  assert.ok(!melhor.selecionadas.C1, 'C1 não deveria entrar por conflitar com A1')
  // B1 e B1L devem vir juntas e B1L deve usar Grupo 2 (sem conflito com B1)
  assert.ok(melhor.selecionadas.B1)
  assert.equal(melhor.selecionadas.B1L, 'EC01:G2')
  // Turno bloqueado (N) impede OP2
  assert.ok(!melhor.selecionadas.OP2, 'OP2 (Noite) não deveria entrar com turno N bloqueado')
  // OP1 cabe porque falta 60h de optativa
  assert.ok(melhor.selecionadas.OP1, 'OP1 deveria entrar para abater optativa')

  // Checa zero conflitos via bitmask
  let acc = 0n
  for (const [cod, tid] of Object.entries(melhor.selecionadas)) {
    const oferta = ofertas.find((o) => o.codigo === cod)
    const turma = oferta.turmas.find((t) => t.id === tid)
    const mask = turmaParaBitmask(turma)
    assert.equal(acc & mask, 0n, `Conflito detectado em ${cod}`)
    acc |= mask
  }
})

test('respeita matérias fixadas e excluídas', () => {
  const grafo = makeGrafoSintetico()
  const ofertas = makeOfertas()
  const elegibilidade = calcularElegibilidade({ grafo, ofertas, periodoAtual: 1, regular: true })

  const res = montarGradesIdeais({
    grafo,
    elegibilidade,
    aprovadasSet: new Set(),
    chObrigatoriaFaltante: 240,
    chOptativaFaltante: 0,
    semestreAtual: '2027.1',
    opcoes: {
      objetivo: 'equilibrada',
      metaHoras: 240,
      maxDisciplinas: 5,
      turnosPermitidos: ['M', 'T', 'N'],
      fixadas: ['C1'],
      excluidas: ['OP1'],
    },
  })

  assert.ok(res.opcoes.length > 0)
  const melhor = res.opcoes[0]
  assert.ok(melhor.selecionadas.C1, 'C1 fixada deve estar presente')
  assert.ok(!melhor.selecionadas.OP1, 'OP1 excluída não deve aparecer')
})
