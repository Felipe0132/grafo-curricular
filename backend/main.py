from __future__ import annotations

import os
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from backend.coleta.grafo import construir_grafo, salvar_grafo, simular_reprovacao

app = FastAPI(title="Relação de Matérias — COM2023")

origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
frontend_origin = os.getenv("FRONTEND_ORIGIN")
if frontend_origin:
    origins.append(frontend_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

GRAFO = construir_grafo()
salvar_grafo(GRAFO)
NODES_BY_CODE = {n["codigo"]: n for n in GRAFO["nodes"]}


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/grafo")
def obter_grafo() -> dict:
    return {
        "metadados": GRAFO["metadados"],
        "resumo": GRAFO["resumo"],
        "periodos": GRAFO["periodos"],
        "nodes": GRAFO["nodes"],
        "edges": GRAFO["edges"],
    }


@app.get("/api/materias/{codigo}")
def obter_materia(codigo: str) -> dict:
    node = NODES_BY_CODE.get(codigo.strip().upper())
    if node is None:
        raise HTTPException(
            status_code=404,
            detail=f"Matéria obrigatória '{codigo}' não encontrada na matriz COM2023.",
        )
    return node


@app.get("/api/simular-reprovacao")
def api_simular_reprovacao(
    codigos: str = Query(..., description="Códigos separados por vírgula")
) -> dict:
    lista = [c.strip() for c in codigos.split(",") if c.strip()]
    return simular_reprovacao(GRAFO, lista)


@app.get("/api/analises")
def obter_analises() -> dict:
    return GRAFO["analises"]


@app.get("/api/optativas")
def listar_optativas(busca: str | None = Query(default=None)) -> dict:
    itens = GRAFO["optativas"]
    if busca and busca.strip():
        termo = busca.strip().lower()
        filtrados = []
        for opt in itens:
            if termo in opt["codigo"].lower() or termo in opt["nome"].lower():
                filtrados.append(opt)
                continue
            reqs = opt["prerequisitos"] + opt["corequisitos"]
            if any(
                termo in (r["codigo"] or "").lower()
                or termo in (r["nome"] or "").lower()
                for r in reqs
            ):
                filtrados.append(opt)
        itens = filtrados

    return {
        "total": len(itens),
        "optativas": itens,
    }
