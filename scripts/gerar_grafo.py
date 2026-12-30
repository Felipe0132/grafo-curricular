from __future__ import annotations

import argparse
import json
from collections import defaultdict, deque
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[1]
DATASET_PATH = ROOT_DIR / "dataset" / "materias_COM2023.json"
CONFIG_PATH = ROOT_DIR / "dataset" / "cursos_config.json"
OUTPUT_DIR = ROOT_DIR / "frontend" / "src" / "data"
OUTPUT_PATH = OUTPUT_DIR / "grafo_COM2023.json"


def _peso_prerequisito(gap_periodos: int) -> tuple[float, str]:
    if gap_periodos <= 1:
        return 3.0, "critica"
    if gap_periodos == 2:
        return 1.8, "alta"
    if gap_periodos == 3:
        return 1.0, "moderada"
    return 0.6, "baixa"


def _nivel_risco(score: float) -> str:
    if score >= 70.0:
        return "critico"
    if score >= 45.0:
        return "alto"
    if score >= 20.0:
        return "moderado"
    return "baixo"


def _ordenacao_topologica(nodes: list[str], adj: dict[str, list[str]]) -> list[str]:
    indegree = {u: 0 for u in nodes}
    for u in nodes:
        for v in adj[u]:
            indegree[v] += 1

    queue = deque(sorted(u for u, deg in indegree.items() if deg == 0))
    ordem: list[str] = []
    while queue:
        u = queue.popleft()
        ordem.append(u)
        for v in adj[u]:
            indegree[v] -= 1
            if indegree[v] == 0:
                queue.append(v)

    if len(ordem) != len(nodes):
        ciclo = sorted(set(nodes) - set(ordem))
        raise ValueError(f"O grafo DAG contém ciclo envolvendo: {ciclo}")
    return ordem


def _descendentes(inicio: str, adj: dict[str, list[str]]) -> set[str]:
    visitados: set[str] = set()
    fila = deque(adj[inicio])
    while fila:
        atual = fila.popleft()
        if atual in visitados or atual == inicio:
            continue
        visitados.add(atual)
        for nxt in adj[atual]:
            if nxt not in visitados:
                fila.append(nxt)
    return visitados


def _resolver_requisito(cod: str, todas_por_codigo: dict[str, dict[str, Any]]) -> dict[str, Any]:
    ref = todas_por_codigo.get(cod)
    if ref is None:
        return {
            "codigo": cod,
            "nome": None,
            "periodo": None,
            "natureza": None,
            "carga_horaria": None,
            "externa": True,
        }
    return {
        "codigo": ref["codigo"],
        "nome": ref["nome"],
        "periodo": ref["periodo"],
        "natureza": ref["natureza"],
        "carga_horaria": ref["carga_horaria"],
        "externa": False,
    }


def _eh_lab(materia: dict[str, Any]) -> bool:
    nome = (materia.get("nome") or "").upper()
    return nome.startswith("LABORATÓRIO DE ") or nome.startswith("FÍSICA EXPERIMENTAL")


def _unescape_deep(obj: Any) -> Any:
    if isinstance(obj, str):
        s = obj.strip()
        if (s.startswith("[") and s.endswith("]")) or (s.startswith("{") and s.endswith("}")):
            try:
                return _unescape_deep(json.loads(s))
            except Exception:
                return obj
        return obj
    if isinstance(obj, list):
        return [_unescape_deep(x) for x in obj]
    if isinstance(obj, dict):
        return {k: _unescape_deep(v) for k, v in obj.items()}
    return obj


def construir_grafo(dataset_path: Path = DATASET_PATH) -> dict[str, Any]:
    with dataset_path.open("r", encoding="utf-8") as f:
        raw = _unescape_deep(json.load(f))

    metadados_originais = raw.get("metadados", {})
    materias: list[dict[str, Any]] = raw.get("materias", [])
    todas_por_codigo = {m["codigo"]: m for m in materias}

    obr_list = [m for m in materias if m.get("natureza") == "obrigatoria"]
    opt_list = [m for m in materias if m.get("natureza") == "optativa"]

    obr_list.sort(key=lambda m: (m.get("periodo") or 99, m["codigo"]))
    opt_list.sort(key=lambda m: m["codigo"])

    obr_por_codigo = {m["codigo"]: m for m in obr_list}
    obr_codigos = [m["codigo"] for m in obr_list]

    edges: list[dict[str, Any]] = []
    dag_adj: dict[str, list[str]] = {c: [] for c in obr_codigos}
    dag_rev: dict[str, list[str]] = {c: [] for c in obr_codigos}
    dag_out_edges: dict[str, list[dict[str, Any]]] = {c: [] for c in obr_codigos}
    coreq_mutuos_map: dict[str, list[dict[str, Any]]] = {c: [] for c in obr_codigos}

    edges_seen: set[tuple[str, str, str]] = set()
    mutual_pairs_seen: set[tuple[str, str]] = set()

    # 1) Arestas de pré-requisito (source -> target: target exige source)
    for target in obr_list:
        t_code = target["codigo"]
        t_per = target["periodo"]
        for s_code in target.get("prerequisitos", {}).get("codigos", []):
            if s_code not in obr_por_codigo or s_code == t_code:
                continue
            key = (s_code, t_code, "prerequisito")
            if key in edges_seen:
                continue
            edges_seen.add(key)

            source = obr_por_codigo[s_code]
            gap = (t_per or 0) - (source.get("periodo") or 0)
            peso, severidade = _peso_prerequisito(gap)

            edge = {
                "id": f"pre:{s_code}->{t_code}",
                "source": s_code,
                "target": t_code,
                "tipo": "prerequisito",
                "bidirecional": False,
                "gap_periodos": gap,
                "peso": peso,
                "severidade": severidade,
            }
            edges.append(edge)
            dag_adj[s_code].append(t_code)
            dag_rev[t_code].append(s_code)
            dag_out_edges[s_code].append(edge)

    # 2) Arestas de co-requisito (mútuas vs unidirecionais)
    for target in obr_list:
        t_code = target["codigo"]
        t_per = target["periodo"]
        t_coreqs = set(target.get("corequisitos", {}).get("codigos", []))

        for s_code in sorted(t_coreqs):
            if s_code not in obr_por_codigo or s_code == t_code:
                continue
            source = obr_por_codigo[s_code]
            s_coreqs = set(source.get("corequisitos", {}).get("codigos", []))
            eh_mutuo = t_code in s_coreqs

            if eh_mutuo:
                pair = tuple(sorted((s_code, t_code)))
                if pair in mutual_pairs_seen:
                    continue
                mutual_pairs_seen.add(pair)
                a_code, b_code = pair
                a_mat, b_mat = obr_por_codigo[a_code], obr_por_codigo[b_code]
                edge = {
                    "id": f"co_mut:{a_code}<->{b_code}",
                    "source": a_code,
                    "target": b_code,
                    "tipo": "corequisito",
                    "bidirecional": True,
                    "gap_periodos": 0,
                    "peso": 2.0,
                    "severidade": "alta",
                }
                edges.append(edge)
                coreq_mutuos_map[a_code].append(
                    {
                        "codigo": b_code,
                        "nome": b_mat["nome"],
                        "periodo": b_mat["periodo"],
                    }
                )
                coreq_mutuos_map[b_code].append(
                    {
                        "codigo": a_code,
                        "nome": a_mat["nome"],
                        "periodo": a_mat["periodo"],
                    }
                )
            else:
                key = (s_code, t_code, "corequisito")
                if key in edges_seen:
                    continue
                edges_seen.add(key)
                gap = (t_per or 0) - (source.get("periodo") or 0)
                edge = {
                    "id": f"co:{s_code}->{t_code}",
                    "source": s_code,
                    "target": t_code,
                    "tipo": "corequisito",
                    "bidirecional": False,
                    "gap_periodos": gap,
                    "peso": 1.5,
                    "severidade": "moderada",
                }
                edges.append(edge)
                dag_adj[s_code].append(t_code)
                dag_rev[t_code].append(s_code)
                dag_out_edges[s_code].append(edge)

    # Ordena listas de adjacência para saída determinística
    for c in obr_codigos:
        dag_adj[c].sort()
        dag_rev[c].sort()
        coreq_mutuos_map[c].sort(key=lambda x: x["codigo"])

    # 3) Valida DAG e calcula Delay Factor (maior caminho passando por cada nó)
    ordem_topo = _ordenacao_topologica(obr_codigos, dag_adj)

    max_path_to = {c: 1 for c in obr_codigos}
    for u in ordem_topo:
        for v in dag_adj[u]:
            if max_path_to[u] + 1 > max_path_to[v]:
                max_path_to[v] = max_path_to[u] + 1

    max_path_from = {c: 1 for c in obr_codigos}
    for u in reversed(ordem_topo):
        for v in dag_adj[u]:
            if max_path_from[v] + 1 > max_path_from[u]:
                max_path_from[u] = max_path_from[v] + 1

    desc_map = {c: _descendentes(c, dag_adj) for c in obr_codigos}
    blocking_map = {c: len(desc_map[c]) for c in obr_codigos}
    delay_map = {c: max_path_to[c] + max_path_from[c] - 1 for c in obr_codigos}
    cruciality_map = {c: blocking_map[c] + delay_map[c] for c in obr_codigos}

    risco_per_map: dict[str, float] = {}
    for u in obr_codigos:
        soma_arestas = sum(
            e["peso"] * (1.0 + 0.35 * blocking_map[e["target"]])
            for e in dag_out_edges[u]
        )
        bonus_mutuo = 0.5 if coreq_mutuos_map[u] else 0.0
        risco_per_map[u] = round(soma_arestas + bonus_mutuo, 3)

    max_cruciality = max(cruciality_map.values(), default=0)
    max_risco_per = max(risco_per_map.values(), default=0.0)

    # Mapas de pais/filhos direcionados (pré-requisitos + co-requisitos unidirecionais)
    pais_map: dict[str, list[dict[str, Any]]] = defaultdict(list)
    filhos_map: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for e in edges:
        if e["bidirecional"]:
            continue
        s, t = e["source"], e["target"]
        s_mat, t_mat = obr_por_codigo[s], obr_por_codigo[t]
        pais_map[t].append(
            {
                "codigo": s,
                "nome": s_mat["nome"],
                "periodo": s_mat["periodo"],
                "tipo": e["tipo"],
                "bidirecional": False,
                "gap_periodos": e["gap_periodos"],
                "peso": e["peso"],
                "severidade": e["severidade"],
            }
        )
        filhos_map[s].append(
            {
                "codigo": t,
                "nome": t_mat["nome"],
                "periodo": t_mat["periodo"],
                "tipo": e["tipo"],
                "bidirecional": False,
                "gap_periodos": e["gap_periodos"],
                "peso": e["peso"],
                "severidade": e["severidade"],
            }
        )

    nodes: list[dict[str, Any]] = []
    for m in obr_list:
        c = m["codigo"]
        norm_c = (cruciality_map[c] / max_cruciality) if max_cruciality > 0 else 0.0
        norm_r = (risco_per_map[c] / max_risco_per) if max_risco_per > 0 else 0.0
        score = round(100.0 * (0.5 * norm_c + 0.5 * norm_r), 1)

        pais = sorted(pais_map[c], key=lambda x: (x["periodo"] or 0, x["codigo"]))
        filhos = sorted(filhos_map[c], key=lambda x: (x["periodo"] or 0, x["codigo"]))
        desc_ordenados = sorted(
            desc_map[c], key=lambda dc: (obr_por_codigo[dc]["periodo"] or 0, dc)
        )

        # Códigos externos presentes apenas em expressões OU antigas
        ext_pre = [
            x
            for x in m.get("prerequisitos", {}).get("codigos", [])
            if x not in obr_por_codigo
        ]
        ext_co = [
            x
            for x in m.get("corequisitos", {}).get("codigos", [])
            if x not in obr_por_codigo
        ]

        nodes.append(
            {
                "codigo": c,
                "nome": m["nome"],
                "periodo": m["periodo"],
                "natureza": m["natureza"],
                "carga_horaria": m["carga_horaria"],
                "modalidade": m.get("modalidade"),
                "tipo_componente": m.get("tipo_componente"),
                "unidade_responsavel": m.get("unidade_responsavel"),
                "eh_laboratorio": _eh_lab(m),
                "ementa": m.get("ementa"),
                "expressao_prerequisitos": m.get("prerequisitos", {}).get("expressao"),
                "expressao_corequisitos": m.get("corequisitos", {}).get("expressao"),
                "requisitos_externos_ignorados": sorted(set(ext_pre + ext_co)),
                "sem_pais": len(pais) == 0,
                "pais": pais,
                "filhos": filhos,
                "corequisitos_mutuos": coreq_mutuos_map[c],
                "descendentes": desc_ordenados,
                "metricas": {
                    "blocking_factor": blocking_map[c],
                    "bloqueio_direto": len(dag_adj[c]),
                    "delay_factor": delay_map[c],
                    "cruciality": cruciality_map[c],
                    "risco_periodicidade": risco_per_map[c],
                    "score_criticidade": score,
                    "nivel_risco": _nivel_risco(score),
                },
            }
        )

    # 4) Relação das optativas e seus requisitos
    optativas: list[dict[str, Any]] = []
    for m in opt_list:
        pre_resolvidos = [
            _resolver_requisito(c, todas_por_codigo)
            for c in m.get("prerequisitos", {}).get("codigos", [])
        ]
        co_resolvidos = [
            _resolver_requisito(c, todas_por_codigo)
            for c in m.get("corequisitos", {}).get("codigos", [])
        ]

        candidatos_periodo = [1]
        for r in pre_resolvidos:
            if r["natureza"] == "obrigatoria" and r["periodo"] is not None:
                candidatos_periodo.append(r["periodo"] + 1)
        for r in co_resolvidos:
            if r["natureza"] == "obrigatoria" and r["periodo"] is not None:
                candidatos_periodo.append(r["periodo"])

        optativas.append(
            {
                "codigo": m["codigo"],
                "nome": m["nome"],
                "carga_horaria": m["carga_horaria"],
                "modalidade": m.get("modalidade"),
                "tipo_componente": m.get("tipo_componente"),
                "unidade_responsavel": m.get("unidade_responsavel"),
                "ementa": m.get("ementa"),
                "expressao_prerequisitos": m.get("prerequisitos", {}).get("expressao"),
                "expressao_corequisitos": m.get("corequisitos", {}).get("expressao"),
                "prerequisitos": pre_resolvidos,
                "corequisitos": co_resolvidos,
                "tem_requisitos": bool(pre_resolvidos or co_resolvidos),
                "periodo_minimo_recomendado": max(candidatos_periodo),
            }
        )

    # 5) Agrupamento por período e resumo
    periodos_map: dict[int, list[str]] = defaultdict(list)
    for n in nodes:
        periodos_map[n["periodo"]].append(n["codigo"])

    periodos = [
        {
            "periodo": p,
            "paridade": "impar" if p % 2 == 1 else "par",
            "total_materias": len(periodos_map[p]),
            "carga_horaria_total": sum(
                obr_por_codigo[c]["carga_horaria"] or 0 for c in periodos_map[p]
            ),
            "codigos": periodos_map[p],
        }
        for p in sorted(periodos_map)
    ]

    top_criticas = sorted(
        nodes,
        key=lambda n: (-n["metricas"]["score_criticidade"], -n["metricas"]["cruciality"], n["codigo"]),
    )[:10]

    arestas_pre = [e for e in edges if e["tipo"] == "prerequisito"]
    arestas_co_mut = [e for e in edges if e["tipo"] == "corequisito" and e["bidirecional"]]
    arestas_co_uni = [e for e in edges if e["tipo"] == "corequisito" and not e["bidirecional"]]

    resumo = {
        "total_obrigatorias": len(nodes),
        "total_optativas": len(optativas),
        "optativas_com_requisitos": sum(1 for o in optativas if o["tem_requisitos"]),
        "carga_horaria_obrigatoria_total": sum(n["carga_horaria"] or 0 for n in nodes),
        "total_periodos": max((n["periodo"] or 0 for n in nodes), default=0),
        "total_arestas": len(edges),
        "arestas_prerequisito": len(arestas_pre),
        "arestas_prerequisito_gap1": sum(1 for e in arestas_pre if e["gap_periodos"] <= 1),
        "arestas_prerequisito_gap2": sum(1 for e in arestas_pre if e["gap_periodos"] == 2),
        "arestas_prerequisito_gap3_mais": sum(1 for e in arestas_pre if e["gap_periodos"] >= 3),
        "pares_corequisito_mutuos": len(arestas_co_mut),
        "arestas_corequisito_unidirecionais": len(arestas_co_uni),
        "maior_cadeia_periodos": max(delay_map.values(), default=0),
        "top_gargalos": [
            {
                "codigo": n["codigo"],
                "nome": n["nome"],
                "periodo": n["periodo"],
                "score_criticidade": n["metricas"]["score_criticidade"],
                "blocking_factor": n["metricas"]["blocking_factor"],
                "delay_factor": n["metricas"]["delay_factor"],
                "cruciality": n["metricas"]["cruciality"],
            }
            for n in top_criticas
        ],
    }

    grafo = {
        "metadados": {
            **metadados_originais,
            "dag_valido": True,
            "criterio_periodicidade": {
                "gap_1": {"peso": 3.0, "severidade": "critica", "descricao": "Trava 1 ano (oferta par/ímpar)"},
                "gap_2": {"peso": 1.8, "severidade": "alta", "descricao": "Janela justa (mesma paridade)"},
                "gap_3": {"peso": 1.0, "severidade": "moderada", "descricao": "Permite recuperar antes"},
                "gap_4_mais": {"peso": 0.6, "severidade": "baixa", "descricao": "Folga ampla de recuperação"},
                "corequisito_mutuo": {"peso": 2.0, "severidade": "alta", "descricao": "Par Teoria ↔ Lab (não gera ciclo no DAG)"},
                "corequisito_unidirecional": {"peso": 1.5, "severidade": "moderada", "descricao": "Co-requisito direcionado"},
            },
        },
        "resumo": resumo,
        "periodos": periodos,
        "nodes": nodes,
        "edges": edges,
        "optativas": optativas,
    }
    grafo["analises"] = construir_analises(grafo)
    return grafo


def _resumo_analise(grafo: dict[str, Any], n: dict[str, Any]) -> dict[str, Any]:
    sim = simular_reprovacao(grafo, [n["codigo"]])
    m = n["metricas"]
    filhos = n["filhos"]
    min_gap = min((f["gap_periodos"] for f in filhos), default=99)
    max_gap = max((f["gap_periodos"] for f in filhos), default=0)
    total_bloqueadas = len(sim["bloqueadas_total"])
    qtd_diretas = len(sim["bloqueadas_diretas"])
    atraso = sim["atraso_estimado_semestres"]
    mutuos = n["corequisitos_mutuos"]

    if min_gap <= 1:
        criticas = [f for f in filhos if f["gap_periodos"] <= 1]
        nomes_crit = ", ".join(f"{f['codigo']} ({f['periodo']}º)" for f in criticas[:3])
        if len(criticas) > 3:
            nomes_crit += f" +{len(criticas) - 3}"
        partes = [
            f"Trava imediatamente no período seguinte ({nomes_crit}). "
            f"Pela oferta par/ímpar, reprovar atrasa pelo menos 1 ano (2 semestres) e bloqueia "
            f"{qtd_diretas} direta(s) / {total_bloqueadas} no total."
        ]
        if n["eh_laboratorio"] and mutuos:
            par = mutuos[0]["codigo"]
            partes.append(
                f"Armadilha de Lab: mesmo passando na teoria ({par}), reprovar neste laboratório trava todo o fluxo."
            )
        elif mutuos:
            par = mutuos[0]["codigo"]
            partes.append(f"Forma par Teoria ↔ Lab com {par}; ambas precisam ser aprovadas para avançar.")
        analise_texto = " ".join(partes)
    elif min_gap == 2:
        ex = ", ".join(f"{f['codigo']} ({f['periodo']}º)" for f in filhos[:3])
        analise_texto = (
            f"Janela justa de 2 períodos (mesma paridade) até {ex}. "
            f"Bloqueia {qtd_diretas} direta(s) / {total_bloqueadas} no total — "
            f"exige aprovação na primeira chance de recuperação para não atrasar {atraso} semestre(s)."
        )
    else:
        ex = ", ".join(f"{f['codigo']} ({f['periodo']}º)" for f in filhos[:2])
        analise_texto = (
            f"Folga de {min_gap} períodos até {ex}. "
            f"Permite refazer na mesma paridade antes de precisar da matéria dependente "
            f"— atraso estimado de {atraso} semestre(s), bloqueando apenas {total_bloqueadas} disciplina(s)."
        )

    return {
        "codigo": n["codigo"],
        "nome": n["nome"],
        "periodo": n["periodo"],
        "carga_horaria": n["carga_horaria"],
        "eh_laboratorio": n["eh_laboratorio"],
        "score_criticidade": m["score_criticidade"],
        "nivel_risco": m["nivel_risco"],
        "blocking_factor": m["blocking_factor"],
        "bloqueio_direto": m["bloqueio_direto"],
        "delay_factor": m["delay_factor"],
        "cruciality": m["cruciality"],
        "atraso_estimado_semestres": atraso,
        "periodos_afetados": sim["periodos_afetados"],
        "max_gap": max_gap,
        "corequisitos_mutuos": [
            {"codigo": x["codigo"], "nome": x["nome"]} for x in mutuos
        ],
        "materias_travadas_diretas": filhos,
        "analise_critica": analise_texto,
    }


def construir_analises(grafo: dict[str, Any]) -> dict[str, Any]:
    nodes = grafo["nodes"]
    resumo = grafo["resumo"]

    top_10_mais = sorted(
        nodes,
        key=lambda n: (
            -n["metricas"]["score_criticidade"],
            -n["metricas"]["blocking_factor"],
            -n["metricas"]["cruciality"],
            n["codigo"],
        ),
    )[:10]

    com_trava = [n for n in nodes if n["metricas"]["blocking_factor"] > 0]
    sem_trava = [n for n in nodes if n["metricas"]["blocking_factor"] == 0]

    def _max_gap_node(n: dict[str, Any]) -> int:
        return max((f["gap_periodos"] for f in n["filhos"]), default=0)

    top_10_menos = sorted(
        com_trava,
        key=lambda n: (
            n["metricas"]["score_criticidade"],
            n["metricas"]["blocking_factor"],
            -_max_gap_node(n),
            n["codigo"],
        ),
    )[:10]

    terminais_lista = [
        {
            "codigo": n["codigo"],
            "nome": n["nome"],
            "periodo": n["periodo"],
            "carga_horaria": n["carga_horaria"],
        }
        for n in sorted(sem_trava, key=lambda x: (x["periodo"] or 0, x["codigo"]))
    ]

    # Gera textos dinâmicos com base nos dados reais de cada matriz curricular
    top_periodos = sorted({n["periodo"] for n in top_10_mais[:5] if n.get("periodo") is not None})
    if not top_periodos:
        destaque_gargalos = "—"
    elif len(top_periodos) == 1:
        destaque_gargalos = f"{top_periodos[0]}º per."
    else:
        destaque_gargalos = f"{top_periodos[0]}º e {top_periodos[1]}º per."

    resumo_top = []
    for n in top_10_mais[:3]:
        resumo_top.append(
            f"{n['codigo']} (score {n['metricas']['score_criticidade']:.1f}, bloqueia {n['metricas']['blocking_factor']})"
        )
    texto_top = (
        f"Os maiores gargalos da matriz são {', '.join(resumo_top)}, sustentando grande parte do fluxo de pré-requisitos."
        if resumo_top
        else "Nenhum gargalo crítico identificado nesta matriz."
    )

    total_pre = max(1, resumo["arestas_prerequisito"])
    prop_gap1 = "Mais da metade" if resumo["arestas_prerequisito_gap1"] * 2 > total_pre else "Parte significativa"

    com_folga = [n for n in com_trava if _max_gap_node(n) >= 3]
    exemplo_folga = (
        f" (ex.: {sorted(com_folga, key=lambda n: (-_max_gap_node(n), n['metricas']['score_criticidade']))[0]['nome']})"
        if com_folga
        else ""
    )

    pares_qtd = resumo["pares_corequisito_mutuos"]
    lab_ex = next((n for n in top_10_mais if n["eh_laboratorio"] and n["corequisitos_mutuos"]), None)
    texto_lab = (
        f"Existem {pares_qtd} par(es) Teoria ↔ Lab obrigatórios. Mesmo sendo aprovado na teoria, "
        f"reprovar somente no laboratório"
        + (f" (como {lab_ex['codigo']})" if lab_ex else "")
        + " bloqueia a mesma cadeia de dependentes."
        if pares_qtd > 0
        else "Esta matriz não possui pares Teoria ↔ Lab cadastrados como co-requisitos mútuos."
    )

    analise_geral = [
        {
            "titulo": "Principais Gargalos",
            "destaque": destaque_gargalos,
            "texto": texto_top,
        },
        {
            "titulo": "Efeito Par/Ímpar",
            "destaque": f"{resumo['arestas_prerequisito_gap1']} arestas gap=1",
            "texto": (
                f"{prop_gap1} dos pré-requisitos exige a matéria no período imediatamente seguinte "
                f"({resumo['arestas_prerequisito_gap1']} de {resumo['arestas_prerequisito']}). "
                "Quando a oferta segue paridade par/ímpar, uma reprovação nessas arestas gera atraso mínimo de 1 ano."
            ),
        },
        {
            "titulo": "Armadilha dos Laboratórios",
            "destaque": f"{pares_qtd} pares",
            "texto": texto_lab,
        },
        {
            "titulo": "Folga de Recuperação",
            "destaque": f"{len(terminais_lista)} terminais",
            "texto": (
                f"Há {resumo['arestas_prerequisito_gap3_mais']} ligação(ões) com folga de 3+ períodos{exemplo_folga} "
                f"e {len(terminais_lista)} disciplina(s) terminal(is) que não travam nenhuma outra obrigatória."
            ),
        },
    ]

    return {
        "top_10_mais_perigosas": [_resumo_analise(grafo, n) for n in top_10_mais],
        "top_10_menos_perigosas_com_trava": [_resumo_analise(grafo, n) for n in top_10_menos],
        "terminais_sem_trava": {
            "total": len(terminais_lista),
            "materias": terminais_lista,
        },
        "analise_geral": analise_geral,
    }


def simular_reprovacao(grafo: dict[str, Any], codigos: list[str]) -> dict[str, Any]:
    nodes_by_code = {n["codigo"]: n for n in grafo["nodes"]}
    limpos: list[str] = []
    for c in codigos:
        code = c.strip().upper()
        if code in nodes_by_code and code not in limpos:
            limpos.append(code)

    if not limpos:
        return {
            "reprovadas": [],
            "bloqueadas_diretas": [],
            "bloqueadas_indiretas": [],
            "bloqueadas_total": [],
            "periodos_afetados": [],
            "atraso_estimado_semestres": 0,
            "motivo_atraso": "Nenhuma disciplina obrigatória válida informada.",
            "pares_corequisito_alerta": [],
        }

    dag_edges = [e for e in grafo["edges"] if not e["bidirecional"]]
    dag_adj: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for e in dag_edges:
        dag_adj[e["source"]].append(e)

    failed_set = set(limpos)

    # Diretas: filhos diretos no DAG que não estão já entre as reprovadas
    diretas_set: set[str] = set()
    arestas_diretas: list[dict[str, Any]] = []
    for u in limpos:
        for e in dag_adj[u]:
            if e["target"] not in failed_set:
                diretas_set.add(e["target"])
                arestas_diretas.append(e)

    # Indiretas: alcançáveis a partir das diretas (ou reprovadas) excluindo reprovadas e diretas
    alcacaveis: set[str] = set()
    fila = deque(diretas_set)
    while fila:
        atual = fila.popleft()
        if atual in alcacaveis:
            continue
        alcacaveis.add(atual)
        for e in dag_adj[atual]:
            nxt = e["target"]
            if nxt not in failed_set and nxt not in alcacaveis:
                fila.append(nxt)

    indiretas_set = alcacaveis - diretas_set
    total_set = diretas_set | indiretas_set

    # Verifica se há aresta com gap <= 1 dentro do subgrafo bloqueado (efeito cascata)
    tem_cadeia_gap1 = any(
        e["gap_periodos"] <= 1
        for src in total_set
        for e in dag_adj[src]
        if e["target"] in total_set
    )

    if not arestas_diretas:
        atraso = 0
        motivo = (
            "As matérias reprovadas não travam diretamente nenhuma outra disciplina obrigatória "
            "(mas ainda precisam ser refeitas na mesma paridade par/ímpar)."
        )
    else:
        min_gap = min(e["gap_periodos"] for e in arestas_diretas)
        criticas_gap1 = sorted(
            {
                f"{e['source']} → {e['target']}"
                for e in arestas_diretas
                if e["gap_periodos"] <= 1
            }
        )
        if min_gap <= 1:
            atraso = 2
            exemplos = ", ".join(criticas_gap1[:3])
            extra = f" e mais {len(criticas_gap1) - 3}" if len(criticas_gap1) > 3 else ""
            motivo = (
                f"Há travamento imediato no período seguinte ({exemplos}{extra}). "
                "Como as disciplinas são ofertadas apenas em semestres pares ou ímpares, "
                "o atraso estimado é de pelo menos 2 semestres (1 ano)."
            )
        elif min_gap == 2:
            if tem_cadeia_gap1:
                atraso = 2
                motivo = (
                    "Os dependentes diretos têm intervalo de 2 períodos (mesma paridade), "
                    "mas há cadeia sequencial (gap = 1) logo adiante — risco de atraso de até 2 semestres."
                )
            else:
                atraso = 1
                motivo = (
                    "Os dependentes diretos têm intervalo de 2 períodos (mesma paridade), "
                    "deixando margem apertada (atraso estimado de 1 semestre caso a oferta não coincida)."
                )
        else:
            atraso = 0
            motivo = (
                f"Todos os dependentes diretos têm intervalo de {min_gap}+ períodos, "
                "permitindo refazer a disciplina antes de chegar às matérias dependentes."
            )

    def _resumo_no(codigo: str) -> dict[str, Any]:
        n = nodes_by_code[codigo]
        return {
            "codigo": n["codigo"],
            "nome": n["nome"],
            "periodo": n["periodo"],
            "carga_horaria": n["carga_horaria"],
            "eh_laboratorio": n["eh_laboratorio"],
            "score_criticidade": n["metricas"]["score_criticidade"],
            "nivel_risco": n["metricas"]["nivel_risco"],
        }

    # Alerta explícito para pares Teoria ↔ Lab (ex.: reprovar só o Lab)
    pares_alerta: list[dict[str, Any]] = []
    for u in limpos:
        n = nodes_by_code[u]
        for par in n["corequisitos_mutuos"]:
            if par["codigo"] not in failed_set:
                pares_alerta.append(
                    {
                        "reprovada": u,
                        "reprovada_nome": n["nome"],
                        "parceira": par["codigo"],
                        "parceira_nome": par["nome"],
                        "mensagem": (
                            f"Mesmo passando em {par['codigo']}, reprovar em {u} já bloqueia "
                            f"{len(diretas_set | indiretas_set)} dependente(s) no fluxo que exigem {u}."
                            if n["filhos"]
                            else f"{u} possui co-requisito mútuo com {par['codigo']}."
                        ),
                    }
                )

    def _sort_key(c: str) -> tuple[int, str]:
        return (nodes_by_code[c]["periodo"] or 0, c)

    bloqueadas_diretas = [_resumo_no(c) for c in sorted(diretas_set, key=_sort_key)]
    bloqueadas_indiretas = [_resumo_no(c) for c in sorted(indiretas_set, key=_sort_key)]
    bloqueadas_total = [_resumo_no(c) for c in sorted(total_set, key=_sort_key)]
    periodos_afetados = sorted({n["periodo"] for n in bloqueadas_total if n["periodo"] is not None})

    return {
        "reprovadas": [_resumo_no(c) for c in sorted(limpos, key=_sort_key)],
        "bloqueadas_diretas": bloqueadas_diretas,
        "bloqueadas_indiretas": bloqueadas_indiretas,
        "bloqueadas_total": bloqueadas_total,
        "periodos_afetados": periodos_afetados,
        "atraso_estimado_semestres": atraso,
        "motivo_atraso": motivo,
        "pares_corequisito_alerta": pares_alerta,
    }


def salvar_grafo(grafo: dict[str, Any], output_path: Path = OUTPUT_PATH) -> Path:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as f:
        json.dump(grafo, f, ensure_ascii=False, indent=2)
    return output_path


def _processar_curso(input_path: Path, output_path: Path, label: str | None = None) -> None:
    if not input_path.exists():
        print(f"[AVISO] Dataset não encontrado para {label or input_path.name}: {input_path} — pulando.")
        return

    grafo = construir_grafo(input_path)
    caminho = salvar_grafo(grafo, output_path)
    resumo = grafo["resumo"]
    print(f"Grafo salvo em: {caminho}")
    print(
        f"Obrigatórias: {resumo['total_obrigatorias']} ({resumo['carga_horaria_obrigatoria_total']}h, {resumo['total_periodos']} per.) "
        f"| Optativas: {resumo['total_optativas']} "
        f"| Arestas: {resumo['total_arestas']} (pré={resumo['arestas_prerequisito']}, "
        f"co_mút={resumo['pares_corequisito_mutuos']}, co_uni={resumo['arestas_corequisito_unidirecionais']})"
    )
    print(
        f"Gaps pré-req -> gap=1: {resumo['arestas_prerequisito_gap1']}, "
        f"gap=2: {resumo['arestas_prerequisito_gap2']}, gap>=3: {resumo['arestas_prerequisito_gap3_mais']}"
    )
    print(f"Maior cadeia: {resumo['maior_cadeia_periodos']} períodos")
    print("\nTop 10 gargalos curriculares:")
    for i, item in enumerate(resumo["top_gargalos"], start=1):
        print(
            f"  {i:2d}. [{item['periodo']}º] {item['codigo']:<14} "
            f"score={item['score_criticidade']:5.1f}  "
            f"block={item['blocking_factor']:2d}  delay={item['delay_factor']}  "
            f"cruc={item['cruciality']:2d}  | {item['nome']}"
        )
    print()


def main() -> None:
    parser = argparse.ArgumentParser(description="Gera grafos curriculares a partir dos JSONs do SIGAA.")
    parser.add_argument("--input", type=Path, help="Caminho do JSON de entrada (materias_*.json).")
    parser.add_argument("--output", type=Path, help="Caminho do JSON de saída (grafo_*.json).")
    parser.add_argument("--all", action="store_true", help="Processa todos os cursos configurados em dataset/cursos_config.json.")
    args = parser.parse_args()

    if args.all:
        if not CONFIG_PATH.exists():
            raise FileNotFoundError(f"Arquivo de configuração não encontrado: {CONFIG_PATH}")
        with CONFIG_PATH.open("r", encoding="utf-8") as f:
            config = json.load(f)
        for curso in config.get("cursos", []):
            inp = ROOT_DIR / curso["input"]
            out = ROOT_DIR / curso["output"]
            _processar_curso(inp, out, label=curso.get("nome") or curso.get("id"))
        return

    input_path = args.input or DATASET_PATH
    output_path = args.output or OUTPUT_PATH
    _processar_curso(input_path, output_path)


if __name__ == "__main__":
    main()
