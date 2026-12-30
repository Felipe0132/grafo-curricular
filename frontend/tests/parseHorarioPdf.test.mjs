import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SALA_REGEX,
  matchTituloComputacao,
  matchTituloMecatronica,
  matchTituloModa,
  parseLinhaDisciplina,
} from '../src/utils/pdfRules.js'

test('filtra corretamente títulos do PDF unificado 2027.1 por curso', () => {
  assert.deepEqual(matchTituloComputacao('Horário: Eng. Computação 5'), {
    pertence: true,
    ehOptativa: false,
    ehFlex: false,
    periodo: 5,
    origem: 'EC05',
  })
  assert.equal(matchTituloComputacao('Horário: EC-OPT').ehOptativa, true)
  assert.equal(matchTituloComputacao('Horário: FLEX').ehFlex, true)
  assert.equal(matchTituloComputacao('Horário: T. Int. Informática 1').pertence, false)
  assert.equal(matchTituloComputacao('Horário: PPGMMC').pertence, false)

  assert.deepEqual(matchTituloMecatronica('Horário: Eng. Mecatrônica - 1'), {
    pertence: true,
    ehOptativa: false,
    ehFlex: false,
    periodo: 1,
    origem: 'EM01',
  })
  assert.equal(matchTituloMecatronica('Horário: EM-OPT').ehOptativa, true)
  assert.equal(matchTituloMecatronica('Horário: D. de Moda - 1').pertence, false)

  assert.deepEqual(matchTituloModa('Horário: D. de Moda - 3'), {
    pertence: true,
    ehOptativa: false,
    ehFlex: false,
    periodo: 3,
    origem: 'DM03',
  })
  assert.equal(matchTituloModa('Horário: D. De Moda - TE- Tarde').origem, 'DM-TE-T')
  assert.equal(matchTituloModa('Horário: D. de Moda - TE - Noite - 1').origem, 'DM-TE-N')
  assert.equal(matchTituloModa('Horário: T. Int. Prod. Moda 1').pertence, false)
})

test('reconhece múltiplas salas separadas por vírgula e quadra', () => {
  assert.ok(SALA_REGEX.test('308,304,306'))
  assert.ok(SALA_REGEX.test('411,402'))
  assert.ok(SALA_REGEX.test('602,616'))
  assert.ok(SALA_REGEX.test('604'))
  assert.ok(SALA_REGEX.test('QP'))
  assert.ok(!SALA_REGEX.test('Renato V.'))
})

test('parseia linhas de disciplina com ou sem espaço ao redor do hífen', () => {
  assert.deepEqual(parseLinhaDisciplina('EM02-Integração de Séries 4'), {
    prefixo: 'EM02',
    nomePdf: 'Integração de Séries',
    quantidade: 4,
  })
  assert.deepEqual(parseLinhaDisciplina('EMOPT-Telecomunicações Aplicadas à Mecatrônica *4'), {
    prefixo: 'EMOPT',
    nomePdf: 'Telecomunicações Aplicadas à Mecatrônica',
    quantidade: 4,
  })
  assert.deepEqual(parseLinhaDisciplina('ECOPT - Gestão Financeira *2'), {
    prefixo: 'ECOPT',
    nomePdf: 'Gestão Financeira',
    quantidade: 2,
  })
})
