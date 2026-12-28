# Captura diária de leads (plus) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Página "Buscar leads" no AbertoCore: conversa com a IA cria perfis de busca salvos, um cron roda cada perfil e entrega lotes para aprovar (ou aprovação automática), sem duplicar contatos e atualizando os existentes.

**Architecture:** Lógica pura em `infra/pocketbase/pb_hooks/busca_leads.js` (testável com app falso), rotas e cron em `busca_leads.pb.js`, duas coleções novas (`busca_perfis`, `busca_lotes`), tela em `core/busca-leads-ui.js` ligada por `window.AC`, como `fidelidade-ui.js`.

**Tech Stack:** PocketBase JSVM hooks, Google Places API (New) Text Search, Apify (extra, por variável de ambiente), Gemini via `ia.js` `chama`, JS puro no front, testes `node tests/<pasta>/x.test.js`.

**Spec:** `docs/superpowers/specs/2026-12-24-captura-diaria-leads-design.md`

## Global Constraints
- Chaves só em variáveis de ambiente do servidor: `ABERTOCORE_PLACES_KEY`, `ABERTOCORE_APIFY_TOKEN`, `ABERTOCORE_APIFY_ACTOR`. Nunca no repositório nem no app.
- Plus por empresa: `empresas.perfil.leadsPlus === true`; Apify extra: `perfil.leadsApify === true`; teto mensal de leads: `perfil.leadsTeto` (padrão 600). A empresa "abertodigital" tem o plus sempre.
- Lead que já existe só recebe campos vazios; nunca sobrescreve edição da equipe.
- Nenhuma mensagem é enviada ao lead. Aprovado = contato na Prospecção, etapa "Novo contato".
- Hora do Brasil (UTC-3) para recorrência e "hoje".
- A tela nova é a vista `buscaleads` (nome "Buscar leads"); a vista `leads` ("Importar leads") continua como está.

## Review Focus
- Perfil sem ramo ou sem cidade: a IA pergunta, não salva.
- Meta maior que o teto do plano: usa o teto e avisa.
- Mesmo lead vindo de duas fontes na mesma varredura: aparece uma vez.
- Lead sem telefone e sem @: entra, mas só com o nome casando para deduplicar (nome com mais de 3 letras).
- Fonte fora do ar ou sem chave: varredura registra o erro no lote e não derruba as outras fontes.
- Empresa sem plus tentando chamar a API: 403.
- Aprovar o mesmo lote duas vezes não cria contatos repetidos.

---
### Task 1: Núcleo da busca (`busca_leads.js`) e coleções
**Files:** Create `infra/pocketbase/pb_hooks/busca_leads.js`, `infra/pocketbase/pb_migrations/1766600000_busca_leads.js`, `tests/busca-leads/busca-leads.test.js`
**Interfaces — Produces:**
- `normalizaPerfil(o) -> {ok, erro?, perfil}`; perfil = `{ramos[], cidades[], filtros:{temInsta,semSite,notaMin}, meta, recorr:{tipo:'diaria'|'dias'|'cada', dias[], cada, hora}, fontes:{places, apify}}`
- `devido(perfilRec, agora:Date) -> bool` (respeita hora, recorrência e `ultima_exec`)
- `classifica(app, empresaId, cands) -> [{...cand, situacao:'novo'|'atualizacao'|'existente', mudou:[campos]}]` (deduplica entre si e contra `contatos` por telefone, @ e nome)
- `aprovaItens(app, empresaId, itens) -> {criados, atualizados}`
- [ ] Testes: normalizaPerfil (rejeita sem ramo/cidade, limita meta a 50), devido (diária, dias da semana, a cada N, já rodou hoje), classifica (novo, existente sem novidade, atualização com telefone novo, duplicata interna), aprovaItens idempotente.
- [ ] Rodar: `node tests/busca-leads/busca-leads.test.js` → falha; implementar; passa.
- [ ] Migração: `busca_perfis` (empresa, nome, perfil json, ativo bool, modo select auto|manual, ultima_exec text, stats json) e `busca_lotes` (empresa, perfil_id, dia text, status select pendente|aprovado|descartado, itens json, stats json, erros json). Regras de lista/visualização só da própria empresa; escrita só pelo servidor.
- [ ] Commit.

### Task 2: Fontes (Places, Apify) e execução
**Files:** Modify `busca_leads.js`; Test `tests/busca-leads/fontes.test.js`
**Interfaces — Produces:**
- `buscaPlaces(perfil, limite, http) -> cands[]` (Text Search "{ramo} em {cidade}", FieldMask com nome, telefone, site, nota, avaliações, endereço; `http` injetável)
- `enriquece(cand, http)` lê o site e extrai @ do Instagram e e-mail por regex (sem custo de IA)
- `buscaApify(perfil, limite, http)` só se `ABERTOCORE_APIFY_ACTOR` e token existirem
- `rodaPerfil(app, rec, opts) -> lote` : respeita meta e teto mensal, filtra, classifica, grava lote; modo auto aprova na hora; erro de uma fonte vai em `erros`
- [ ] Testes com `http` falso: Places paginado até a meta, filtro semSite/notaMin, erro de fonte não derruba, teto mensal, modo auto aprova.
- [ ] Implementar, rodar, commit.

### Task 3: Rotas, conversa com a IA e cron
**Files:** Create `busca_leads.pb.js`; Modify `busca_leads.js` (`conversa`); Test `tests/busca-leads/conversa.test.js`
**Rotas** (auth `users`, exigem plus, só dono altera): `GET /api/abertocore/busca`, `POST .../busca/conversa {historico, texto}`, `POST .../busca/perfil`, `POST .../busca/perfil/apagar`, `POST .../busca/rodar {id}`, `POST .../busca/lote/aprovar {id, itens?}`, `POST .../busca/lote/descartar {id}`. Cron `busca-leads` `5 * * * *` roda perfis `devido`.
- [ ] `conversa(app, cfg, historico, texto) -> {resposta, perfil|null}` via `ia.chama(..., json=true)`; só devolve perfil quando `normalizaPerfil` aceita. Teste com `chama` falso.
- [ ] Avisos: push e mensagem do Assistente com "N leads novos para aprovar" (padrão de `leads-importar`).
- [ ] Commit.

### Task 4: Tela "Buscar leads"
**Files:** Create `core/busca-leads-ui.js`; Modify `index.html` (VISTAS, mapa de vistas, script)
- [ ] Vista `buscaleads` no topo da barra, com selo PLUS, conversa estilo prompt, buscas salvas (números, meta do dia, modo, Editar/Pausar/Apagar), lote "Para aprovar" (checkbox por lead, Aprovar selecionados/lote/Descartar), uso do mês. Sem plus: cartão explicando o recurso.
- [ ] Teste de fumaça no navegador (Playwright) com respostas da API simuladas e screenshot.
- [ ] Commit.

### Task 5: Documentação e PR
- [ ] Seção no `README.md` e `infra/LEIAME.md` (variáveis de ambiente, como ligar o plus). Abrir PR.
