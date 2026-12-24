# Extensão do Chrome para buscar leads: plano

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** Fonte "Meu navegador" na busca de leads: extensão MV3 que executa tarefas do servidor (Maps, Google, Instagram) por receitas declarativas, com autoajuste das receitas aprovado pelo Julio.

**Architecture:** Servidor (`busca_ext.js` e `busca_ext.pb.js`) guarda pareamentos, tarefas, receitas e relatórios; a extensão (`extensao/`) lê páginas com o motor de receitas (`extensao/receita.js`) e devolve candidatos que passam por `classifica` e `fechaLote` (extraído de `rodaPerfil`).

**Spec:** `docs/superpowers/specs/2026-12-24-extensao-chrome-leads-design.md`

## Global Constraints
- A extensão só lê. Pausa 4 a 9 s entre páginas. Tetos diários padrão: Maps 40 leads, busca do Google 20 páginas, Instagram 20 perfis, teto por hora de um terço; a agência só baixa. Aviso ao cliente com aceite registrado antes de ligar.
- Nenhum dado real de lead no repositório: testes e receitas iniciais usam dados inventados.
- Receitas são JSON sem código. Chaves e token da extensão nunca no repositório; token guardado como hash.
- Esboço de página sem dados pessoais (marcadores no lugar), guardado 7 dias.
- Conserto de receita: o servidor valida só o formato. Modo seguro (padrão): receita candidata exige aprovação do Julio (abertodigital); falha da ativa devolve a anterior.

## Review Focus
- Código de pareamento usado ou vencido: recusado.
- Token revogado: a extensão perde acesso na hora.
- Tarefa que a extensão nunca devolve: volta a pendente depois de 30 min.
- Resultado enviado duas vezes: o lote não duplica.
- Receita candidata mal formada: descartada, não ativa.
- Captcha, login ou bloqueio: tarefa falha com motivo, sem tentar de novo no dia.

### Task 1: Motor de receitas (`extensao/receita.js`)
`leia(root, receita) -> {valores, faltando[]}`; campos `{sel, attr?, regex?, limpa?, num?, obrig?}`; `valida(receita) -> {ok, erro}`; `esboco(root) -> string` (HTML sem textos pessoais). Teste no navegador com HTML de exemplo (`tests/extensao/receita.test.js`).

### Task 2: Servidor
`busca_ext.js`: `criaCodigo`, `parear`, `autentica`, `proximaTarefa`, `recebeResultado`, `receitasAtivas`, `recebeRelatorio`, `consertaReceita`, `aprovaReceita`, `verificaFalha`; coleções `busca_extensoes`, `busca_pareamentos`, `busca_tarefas`, `busca_receitas`, `busca_relatorios`; rotas e cron de limpeza; `rodaPerfil` cria tarefa para `fontes.navegador`. Testes em `tests/busca-leads/extensao.test.js`.

### Task 3: Extensão (`extensao/`)
`manifest.json` (MV3), `background.js` (alarme de 1 min, fila, pausa, tetos), `leitor.js` (content script), `popup.html/js` (parear, estado). Receitas iniciais em `extensao/receitas-iniciais.json` (copiadas para o servidor pela migração).

### Task 4: App
Buscar leads: botão "Conectar extensão" com o código, fonte "Meu navegador" (com aviso do Instagram), estado da extensão e, para a abertodigital, cartão "Receitas para aprovar".

### Task 5: Documentação e PR 183 atualizado.
