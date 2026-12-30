import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { classificarStatusLinha, parseHistoricoLinhas } from '../src/utils/historicoRules.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const grafoCOM = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../src/data/grafo_COM2023.json'), 'utf8'),
)

test('classifica corretamente status de linhas do histórico SIGAA', () => {
  assert.equal(classificarStatusLinha('2025.1 G05CFVR1.01 CALCULO I 90 80.0 APR'), 'aprovada')
  assert.equal(classificarStatusLinha('2025.1 G05GAAL0.01 GAAL 60 -- DISP'), 'aprovada')
  assert.equal(classificarStatusLinha('2025.1 G05FITE0.01 FILOSOFIA 30 -- CUMP'), 'aprovada')
  assert.equal(classificarStatusLinha('2026.2 G05AEDA1.02 AED I 60 -- MATR'), 'em_curso')
  assert.equal(classificarStatusLinha('2025.1 G05EDOR0.01 EDO 60 32.0 REP'), 'reprovada')
  assert.equal(classificarStatusLinha('2025.2 G05IPCO0.01 IPCO 60 -- TRANC'), 'reprovada')
})

test('reconhece obrigatórias aprovadas por código e nome e optativas, ignorando reprovadas', () => {
  const linhas = [
    '2025.1 G05CFVR1.01 CALCULO COM FUNCOES DE UMA VARIAVEL REAL 90 75.0 APR',
    '2025.1 GEOMETRIA ANALITICA E ALGEBRA LINEAR 60 -- DISP',
    '2025.1 G05IPCO0.01 INTRODUCAO A PROGRAMACAO DE COMPUTADORES 60 40.0 REP',
    '2025.2 G05IPCO0.01 INTRODUCAO A PROGRAMACAO DE COMPUTADORES 60 88.0 APR',
    '2025.2 G05LIPC0.01 LAB DE INTRODUCAO A PROGRAMACAO 30 30.0 REPF',
    '2026.1 G05PPYT0.01 PROGRAMACAO EM PYTHON 60 90.0 APR',
    '2026.2 G05AEDA1.02 ALGORITMOS E ESTRUTURAS DE DADOS I 60 -- MATR',
    '2026.1 G05FMEC0.01 FUNDAMENTOS DE MECANICA 60 -- TRANC',
  ]

  const res = parseHistoricoLinhas(linhas, grafoCOM)
  assert.ok(res.aprovadasObrigatorias.includes('G05CFVR1.01'))
  assert.ok(res.aprovadasObrigatorias.includes('G05GAAL0.01'))
  assert.ok(res.aprovadasObrigatorias.includes('G05IPCO0.01'), 'reprovou antes mas aprovou depois')
  assert.ok(!res.aprovadasObrigatorias.includes('G05LIPC0.01'), 'reprovou e não aprovou depois')
  assert.ok(!res.aprovadasObrigatorias.includes('G05FMEC0.01'), 'trancada não conta como aprovada')
  assert.ok(res.optativasAprovadas.includes('G05PPYT0.01'))
  assert.ok(res.emCurso.includes('G05AEDA1.02'))
  assert.ok(res.periodoSugerido >= 1 && res.periodoSugerido <= 10)
})
