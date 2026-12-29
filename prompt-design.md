# Prompt de Design — Visualização de Dados e Grafos Interativos

Use este prompt em novos projetos de interface, dashboards ou grafos interativos para replicar o processo de pesquisa, hierarquia visual e acabamento aplicados neste projeto.

---

## Prompt pronto para copiar

```text
Quero projetar e implementar o front-end desta aplicação com visual limpo, harmônico, funcional e responsivo, evitando estética genérica de IA. Siga exatamente esta metodologia e estas restrições:

1. Pesquisa dupla antes de desenhar
   - Primeiro, pesquise referências humanas consolidadas feitas há 2+ anos (antes do boom de UIs geradas por IA): Edward Tufte, Stephen Few, Dieter Rams, tipografia suíça, Luke Wroblewski, Brad Frost, ColorBrewer e Paul Tol.
   - Depois, pesquise práticas modernas atuais para o tipo de componente do projeto (ex.: React Flow / FigJam para grafos e setas, bottom sheets para inspeção no mobile).
   - Combine a clareza estrutural e editorial das referências clássicas com a fluidez das interações modernas.

2. Layout limpo, sem cortes de tela e com espaços bem resolvidos
   - Planeje os espaçamentos para caber confortavelmente em desktop (1440×900) sem cortes de tela e sem sobrar vazios desconexos à direita.
   - Mantenha painéis laterais e inspetores ocultos no estado inicial — abra-os apenas sob demanda (ao clicar em um item ou ativar uma simulação), dando prioridade máxima ao conteúdo principal.
   - Agrupe visualmente cabeçalhos e itens relacionados (ex.: raias/colunas verticais conectando o título do período às matérias).

3. Cores harmoniosas, acessíveis e tema claro/escuro
   - Faça uma busca específica por paletas harmoniosas e seguras para daltônicos (ex.: ColorBrewer / Paul Tol Muted) sobre fundos confortáveis (papel claro quente no tema claro e grafite editorial no tema escuro).
   - Evite rótulos coloridos em excesso: centralize as cores onde têm significado semântico real (nível de risco, tipo de ligação, estado ativo).
   - Implemente alternância entre tema claro e escuro com persistência em localStorage.

4. Tipografia, abreviações e hierarquia nos cards
   - Use fontes legíveis com números tabulares (`tabular-nums`) em métricas, códigos, cargas horárias e rankings.
   - Abrevie nomes longos de forma inteligente para liberar respiro visual entre colunas e facilitar a leitura das conexões, mantendo o nome completo no tooltip e no inspetor.
   - Centralize o conteúdo dos cards com pouca informação (no máximo 2 linhas principais + metadado discreto), preservando espaço generoso entre eles.

5. Setas, curvas e tooltips (para grafos e relações)
   - Busque modelos e configurações ideais de renderização de arestas antes de implementar (curvas Bézier suaves, saída/entrada horizontal a 0°, pontas compactas, halo/casing na cor do fundo nos cruzamentos e separação de portas para não sobrepor linhas).
   - Ofereça controle para deixar todas as arestas sempre visíveis ou apenas no foco do item selecionado.
   - Mostre um tooltip flutuante e translúcido (opacidade reduzida com leve blur e borda destacada) ao passar o mouse tanto em nós quanto em qualquer seta, explicando a relação exata entre os itens sem bloquear a leitura do que está atrás.

6. Explicabilidade e transparência
   - Coloque um botão `?` estratégico na barra superior que abra um modal claro explicando pesos, fórmulas, critérios de risco, casos especiais e dicas rápidas de navegação (fechável por `Esc`, clique fora ou `✕`).

7. Análises e rankings harmônicos
   - Estruture a tela de análises com visual editorial: faixa de resumo executivo com divisórias finas, seletor segmentado para alternar visões (ex.: Top mais críticos, Top menos críticos com impacto e lista de itens terminais).
   - Use tabelas sem linhas verticais, com micro-barras horizontais embutidas, alinhamento numérico à direita e uma leitura crítica curta e direta explicando cada item.

8. Responsividade completa (desktop, tablet e celular)
   - Desktop: aproveite a largura total com navegação em linha única e inspetor lateral sob demanda.
   - Tablet/telas médias: quebre cabeçalho e legenda de forma limpa, permitindo rolagem horizontal suave sem esmagar textos.
   - Celular:
     - Organize abas em faixa rolável de fácil alcance.
     - Para grafos largos, mantenha rolagem horizontal fluida com atalhos rápidos de salto entre etapas/períodos.
     - Converta o inspetor lateral em bottom sheet contextual com botão de fechar e suporte a `safe-area-inset-bottom`.
     - Desative tooltips de hover em telas de toque (`@media (hover: none), (pointer: coarse)`).
     - Em tabelas largas, habilite scroll horizontal com aviso discreto de deslize lateral.
     - Garanta alvos de toque confortáveis nos botões, filtros e inputs.

9. Assinatura discreta
   - Adicione um rodapé enxuto (32px) presente em todas as telas com identificação do projeto à esquerda e crédito discreto do autor (`Feito por <Nome> · @<handle>`) com link para o repositório à direita, sem roubar espaço do conteúdo principal.
```
