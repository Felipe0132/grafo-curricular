# Relação de Matérias — Engenharia de Computação (UFCIMG / Divinópolis)

Visualização interativa em grafo (DAG) das disciplinas, pré-requisitos e co-requisitos da matriz **`COM2023`** (`2023.1`) de **Engenharia de Computação da UFCIMG (CEFET-MG), Campus Divinópolis**.

O projeto substitui a navegação individual por abas e pop-ups do SIGAA por uma visão única do 1º ao 10º período, com cálculo de impacto de reprovação, penalidade por oferta par/ímpar, tabela de análises críticas e catálogo pesquisável das optativas.

> **Nota sobre o desenvolvimento:** este é o meu primeiro projeto escrito **100% por IA**, conduzido e direcionado por mim passo a passo. A ideia foi testar na prática como ferramentas de IA funcionam em um projeto real e, ao mesmo tempo, entregar algo rápido e simples para tirar dúvidas comuns sobre pré-requisitos, co-requisitos e travamentos da grade.

## O que o projeto entrega

- **Grade & Grafo (1º–10º):** 62 disciplinas obrigatórias organizadas em raias por período com ordenação baricêntrica (estilo Sugiyama) para aproximar matérias da mesma trilha e manter pares Teoria ↔ Laboratório juntos. Todas as ligações são desenhadas em curvas Bézier SVG com tooltips flutuantes ao passar o mouse em qualquer matéria ou seta.
- **Simulação de reprovação:** selecione uma ou mais matérias (inclusive *apenas* um laboratório) para ver quantas disciplinas ficam travadas direta e indiretamente, quais períodos são atingidos e qual o atraso estimado.
- **Análises:** painel com 4 pontos gerais da matriz, tabela comparativa com as **Top 10 mais perigosas de reprovar**, as **Top 10 menos perigosas que ainda travam alguma matéria** e o índice das **32 matérias terminais** (sem dependentes obrigatórias).
- **Optativas (78):** busca por nome, código ou requisito, filtros (*Todas*, *Com requisitos*, *Sem requisitos*), ordenação por código, período mínimo ou carga horária e chips clicáveis que levam direto à obrigatória correspondente no grafo.
- **Tema claro/escuro e guia rápido (`?`):** alternância salva em `localStorage` com paleta adaptada baseada em *ColorBrewer* / *Paul Tol Muted* e modal explicando os pesos e métricas.

## Como os dados foram coletados no SIGAA

Na tela **Detalhes da Estrutura Curricular** do SIGAA (`COM2023`), todas as abas (`Optativos`, `Complementares` e `1º` a `10º`) usam `RichFaces.switchTab(...)` no lado do cliente — ou seja, a lista de disciplinas já está presente no HTML carregado. Os pré-requisitos, co-requisitos, equivalências e ementas, porém, não vêm no HTML inicial: cada clique no código chama:

```text
/sigaa/graduacao/componente/view_painel.jsf?ajaxRequest=true&id=<sigaa_id>
```

Com a página da estrutura curricular aberta e autenticada no navegador, executamos o script abaixo no **Console (F12)** para ler todas as abas, consultar os detalhes de cada componente e baixar o JSON completo (`materias_COM2023.json`):

```js
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => (s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

  function parseExpressao(raw) {
    const txt = clean(raw);
    if (!txt || txt === '-') return { expressao: null, codigos: [] };
    const matches = txt.match(/[A-Z][A-Z0-9]{2,}(?:\.[A-Z0-9]+)?/g) || [];
    const codigos = [...new Set(matches.filter((c) => /\d/.test(c)))];
    return { expressao: txt, codigos };
  }

  // 1) Metadados da estrutura curricular
  const metadados = {};
  document.querySelectorAll('table.formulario > tbody > tr').forEach((tr) => {
    const th = tr.querySelector(':scope > th.rotulo');
    const td = tr.querySelector(':scope > td');
    if (!th || !td) return;
    const k = clean(th.textContent);
    const v = clean(td.textContent);
    if (k.startsWith('Código')) metadados.codigo_matriz = v;
    else if (k.startsWith('Matriz Curricular')) metadados.matriz_curricular = v;
    else if (k.startsWith('Período Letivo')) metadados.periodo_entrada_vigor = v;
  });

  // 2) Coleta todas as matérias de todas as abas (1º..10º, Optativos, Complementares)
  const materias = [];
  document.querySelectorAll('table.rich-tabpanel td.rich-tabpanel-content').forEach((aba) => {
    const tituloEl = aba.querySelector('span[style*="font-weight: bold"]');
    if (!tituloEl) return;
    const titulo = clean(tituloEl.textContent);

    let periodo = null;
    let natureza = 'obrigatoria';
    if (/optativ/i.test(titulo)) {
      natureza = 'optativa';
    } else if (/complementar/i.test(titulo)) {
      natureza = 'complementar';
    } else {
      const m = titulo.match(/(\d+)/);
      periodo = m ? parseInt(m[1], 10) : null;
    }

    aba.querySelectorAll('table.rich-table tbody tr.rich-table-row').forEach((tr) => {
      const cells = tr.querySelectorAll('td.rich-table-cell');
      if (cells.length < 3) return;

      const label = cells[0].querySelector('label');
      const onclick = label ? label.getAttribute('onclick') || '' : '';
      const idMatch = onclick.match(/PainelComponente\.show\(\s*(\d+)/);
      const sigaaId = idMatch ? parseInt(idMatch[1], 10) : null;
      const codigo = clean(cells[0].textContent);

      const nomeCh = clean(cells[1].textContent);
      const mCh = nomeCh.match(/^(.*?)\s*-\s*(\d+)\s*h$/i);
      const nome = mCh ? clean(mCh[1]) : nomeCh;
      const cargaHoraria = mCh ? parseInt(mCh[2], 10) : null;
      const modalidade = clean(cells[2].textContent);

      materias.push({
        sigaa_id: sigaaId,
        codigo,
        nome,
        periodo,
        natureza,
        carga_horaria: cargaHoraria,
        modalidade,
        tipo_componente: null,
        unidade_responsavel: null,
        prerequisitos: { expressao: null, codigos: [] },
        corequisitos: { expressao: null, codigos: [] },
        equivalencias: { expressao: null, codigos: [] },
        ementa: null,
      });
    });
  });

  // 3) Busca pré-requisitos, co-requisitos, equivalências, tipo e ementa
  const parser = new DOMParser();
  let erros = 0;

  for (let i = 0; i < materias.length; i++) {
    const m = materias[i];
    if (!m.sigaa_id) continue;

    try {
      const url = `/sigaa/graduacao/componente/view_painel.jsf?ajaxRequest=true&id=${m.sigaa_id}`;
      const res = await fetch(url, { credentials: 'same-origin' });
      const buf = await res.arrayBuffer();
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const charset = ct.includes('iso-8859') || ct.includes('latin') ? 'iso-8859-1' : 'utf-8';
      const html = new TextDecoder(charset).decode(buf);
      const doc = parser.parseFromString(html, 'text/html');

      const tabela = doc.querySelector('table.visualizacao');
      if (tabela) {
        tabela.querySelectorAll(':scope > tbody > tr').forEach((tr) => {
          const th = tr.querySelector(':scope > th');
          const td = tr.querySelector(':scope > td');
          if (th && td) {
            const k = clean(th.textContent).toLowerCase();
            const v = clean(td.textContent);
            if (k.startsWith('unidade respons')) m.unidade_responsavel = v;
            else if (k.startsWith('tipo do componente')) m.tipo_componente = v;
            else if (k.startsWith('pré-requisitos') || k.startsWith('pre-requisitos')) m.prerequisitos = parseExpressao(v);
            else if (k.startsWith('co-requisitos')) m.corequisitos = parseExpressao(v);
            else if (k.startsWith('equival')) m.equivalencias = parseExpressao(v);
          } else if (tr.classList.contains('secao') && /ementa/i.test(tr.textContent)) {
            const prox = tr.nextElementSibling;
            if (prox) m.ementa = clean(prox.textContent);
          }
        });
      }
    } catch (e) {
      erros++;
      console.warn(`Erro em ${m.codigo} (id=${m.sigaa_id}):`, e);
    }

    if ((i + 1) % 10 === 0 || i === materias.length - 1) {
      console.log(`Progresso: ${i + 1}/${materias.length} (erros: ${erros})`);
    }
    await sleep(150);
  }

  // 4) Baixa o JSON consolidado
  const resultado = {
    metadados: {
      ...metadados,
      total_materias: materias.length,
      coletado_em: new Date().toISOString(),
    },
    materias,
  };

  const blob = new Blob([JSON.stringify(resultado, null, 2)], { type: 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `materias_${metadados.codigo_matriz || 'sigaa'}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
})();
```

> **Ajuste após o download:** o `Prototype.js` carregado pelo SIGAA serializa arrays internos como texto escapado dentro do `JSON.stringify`. O arquivo `dataset/materias_COM2023.json` salvo no repositório já passou por decodificação para arrays reais e validação dos totais: **62 obrigatórias (`3105h`)** e **78 optativas (`3795h`)**, sem erros de acentuação.

## Construção do grafo, métricas e pesos

O script `backend/coleta/grafo.py` lê `dataset/materias_COM2023.json`, gera `backend/banco/grafo_COM2023.json` e valida a ausência de ciclos por ordenação topológica.

- **Nós e arestas (obrigatórias):** `62` nós e `89` arestas — `74` pré-requisitos (`41` com `gap = 1`, `10` com `gap = 2`, `23` com `gap ≥ 3`), `12` pares de co-requisito mútuo (`Teoria ↔ Lab`) e `3` co-requisitos unidirecionais. Os `3` códigos externos presentes apenas em ramos `OU` antigos (`SEM.002`, `G05PCOM1.01`, `G05LPCO1.01`) são ignorados na montagem do grafo obrigatório.
- **Regra Teoria ↔ Laboratório:** co-requisitos mútuos não entram na travessia do DAG para evitar ciclos de 2 nós, mas cada laboratório mantém suas próprias arestas de pré-requisito para os períodos seguintes. Assim, se o estudante passa na teoria e reprova só no laboratório, a simulação continua bloqueando os dependentes que exigem aquele laboratório.
- **Base acadêmica das métricas:** `blocking_factor`, `delay_factor` e `cruciality` seguem o modelo de *Curricular Analytics* proposto por Heileman, Abdallah, Slim e Hickman (2018), disponível em [arXiv:1811.09676](https://arxiv.org/abs/1811.09676). No projeto, essas três métricas se somam a um peso próprio de periodicidade para refletir a oferta par/ímpar do curso:

| Tipo de ligação | `gap` (períodos) | Peso | Classificação | Efeito prático na oferta par/ímpar |
| --- | ---: | ---: | --- | --- |
| Pré-requisito | `1` | `3.0` | Crítica | Trava no período seguinte (atraso mínimo de 1 ano / 2 semestres) |
| Pré-requisito | `2` | `1.8` | Alta | Mesma paridade, janela justa para recuperação |
| Pré-requisito | `3` | `1.0` | Moderada | Permite refazer antes do período da dependente |
| Pré-requisito | `≥ 4` | `0.6` | Baixa | Folga ampla de recuperação |
| Co-requisito mútuo (`Teoria ↔ Lab`) | `0` | `2.0` | Alta | Par simultâneo no mesmo período (fora da recursão do DAG) |
| Co-requisito direcionado | variável | `1.5` | Moderada | Exigido junto ou antes da dependente |

O **`score_criticidade` (0–100)** em `backend/coleta/grafo.py` é a média normalizada entre:
- `50%` de `cruciality` (`blocking_factor + delay_factor`);
- `50%` de `risco_periodicidade` (soma de `peso × (1 + 0,35 × blocking_factor_do_filho)` nas arestas de saída, com acréscimo de `0,5` quando há par co-requisito mútuo).

### Exemplos reais na matriz `COM2023`

| Disciplina | Período | Score | Bloqueia | Delay | Atraso estimado |
| --- | ---: | ---: | ---: | ---: | --- |
| `G05IPCO0.01` — Introdução à Programação | 1º | `100.0` | `29` | `6` | 2 semestres (1 ano) |
| `G05LIPC0.01` — Lab. de Introdução à Programação | 1º | `100.0` | `29` | `6` | 2 semestres (1 ano) |
| `G05CFVR1.01` — Cálculo I | 1º | `72.4` | `19` | `7` | 2 semestres (1 ano) |
| `G05MDIS0.02` — Matemática Discreta | 1º | `7.8` | `2` | `3` | 0 semestres (`gap 5` até LFA) |

A maior cadeia de pré-requisitos da matriz tem **`7` períodos**. Entre as `78` optativas, **`51`** possuem pré ou co-requisitos registrados e **`27`** não exigem requisitos.

## Estrutura do repositório

```text
.
├── dataset/
│   └── materias_COM2023.json        # Dados brutos normalizados extraídos do SIGAA (140 matérias)
├── backend/
│   ├── coleta/
│   │   ├── __init__.py
│   │   └── grafo.py                 # Constrói o DAG, métricas, simulações e análises críticas
│   ├── banco/
│   │   └── grafo_COM2023.json       # Saída consolidada usada pela API
│   ├── main.py                      # API FastAPI
│   └── requirements.txt             # fastapi>=0.115,<1, uvicorn>=0.34,<1
└── frontend/
    ├── package.json                 # React 19 + Vite 7
    ├── vite.config.js               # Proxy de /api para http://127.0.0.1:8000
    └── src/
        ├── main.jsx
        ├── App.jsx                  # Grade & Grafo, Análises, Optativas, simulação e modal (?)
        └── style.css                # Tema claro/escuro (ColorBrewer / Paul Tol Muted)
```

## Endpoints da API

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/api/health` | Verifica se o servidor está ativo |
| `GET` | `/api/grafo` | Retorna metadados, resumo, períodos, nós e arestas das 62 obrigatórias |
| `GET` | `/api/materias/{codigo}` | Detalhes completos de uma obrigatória (`404` se não existir) |
| `GET` | `/api/simular-reprovacao?codigos=...` | Simula o bloqueio em cascata para códigos separados por vírgula |
| `GET` | `/api/analises` | Retorna insights gerais, Top 10 mais/menos perigosas com trava e 32 terminais |
| `GET` | `/api/optativas?busca=...` | Lista as 78 optativas com filtro opcional por nome, código ou requisito |

## Como rodar localmente

Requisitos usados no desenvolvimento: Python `3.12.3` (`fastapi 0.166.0`, `uvicorn 0.56.0`) e Node `24.15.0`.

**1. Backend (FastAPI)**

```bash
# A partir da raiz do projeto
.venv/bin/python -m backend.coleta.grafo   # Opcional: regenera backend/banco/grafo_COM2023.json
.venv/bin/uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

**2. Frontend (React + Vite)**

```bash
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

Abra `http://127.0.0.1:5173` no navegador. O proxy em `frontend/vite.config.js` encaminha `/api` automaticamente para `http://127.0.0.1:8000`.
