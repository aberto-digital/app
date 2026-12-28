# Captura diária de leads (plus do AbertoCore)

Status: rascunho para aprovação do Julio.

## Intenção
Cada cliente do AbertoCore com o plus ligado conversa com a IA na aba Leads, define quem quer encontrar, salva isso como "perfil de busca" e recebe todo dia uma lista nova de leads, sem depender de planilha nem do computador do Julio. Hoje a varredura é uma tarefa do Claude no Chrome do Julio, só para a abertodigital.

## Metas
- Perfil de busca por empresa, criado por conversa e salvo com um clique.
- Busca diária automática no servidor (cron), por perfil salvo.
- Fonte padrão: APIs oficiais (Google Places, YouTube Data API) + Gemini lendo o site do negócio para achar @ do Instagram e e-mail.
- Extra pago "Instagram e redes" via Apify, ligado por empresa.
- Configuração na página de Leads; plus e extra ligados por empresa pela agência.
- Reaproveitar a fila existente (contatos da Prospecção) e a deduplicação por telefone, @ e nome de `importaLeads`.

## Não metas / anti-metas
- Sem raspadores do GitHub rodando no servidor do produto (risco de banimento e dos termos da Meta; o app está em App Review).
- Sem segunda fila de leads.
- Sem envio automático de mensagem ao lead: a captura só traz leads; a abordagem segue o fluxo atual da Prospecção.
- Anti-meta: custo da API sem teto por cliente.

## Restrições (verificadas no código)
- `importaLeads` hoje grava só na empresa "abertodigital" e é chamado com chave de sync; precisa passar a receber o id da empresa.
- Franquia de IA por pacote existe (`FRANQUIA_PLANO`, `perfil.iaFranquia`, `perfil.iaExtra`); cada chamada de IA do perfil conta nela.
- Crons ficam em `ia.pb.js` / `*.pb.js`; IA usa Gemini (`ia.js`) com ferramentas (`ia-ferramentas.js`).
- Google Places e Apify cobram da conta da abertodigital: precisa de teto mensal por empresa.

## Abordagens consideradas
1. Só APIs oficiais. Estável e legal; sem seguidores/posts do Instagram. **Escolhida (base).**
2. Oficial + raspadores do GitHub em servidor separado. Mais dados, mas banimento e manutenção. Descartada.
3. Oficial + Apify. O serviço assume o risco técnico e cobra por resultado. **Escolhida como extra pago.**

## Desenho
**Perfil de busca** (coleção nova `busca_perfis`, por empresa): nome, ramos/termos, cidades ou raio, filtros (tem site, nota mínima, sem Instagram etc.), meta de leads por dia (quantos leads novos a varredura tenta entregar; limitada pelo teto do plano), recorrência (diária, a cada N dias ou dias da semana escolhidos, e horário), fontes ligadas, ativo, última execução, histórico de contagens.

**Página de Leads (nova, separada da caixa de entrada e do Assistente):**
- Topo: campo de conversa no estilo prompt. A IA conduz perguntas curtas, devolve o perfil estruturado e roda uma amostra de 5 leads. Botões: Ajustar, Rodar agora, Salvar e rodar todo dia.
- Lista de perfis salvos, cada um com: nome, resumo dos critérios, ativo/pausado, última varredura e números (leads encontrados no total, novos, atualizados, aprovados, descartados, por varredura). Ações: editar (reabre a conversa com o perfil carregado), pausar, apagar.
- Aprovação, por perfil: **automática** (cada varredura entra direto na Prospecção) ou **manual**. No modo manual cada varredura vira um lote "para aprovar": aprovar o lote todo ou lead a lead, descartar o resto.

**Execução:** um cron de hora em hora olha os perfis ativos e roda os que estão na hora pela recorrência definida. Cada execução tenta chegar à meta de leads por dia e para ao atingi-la ou quando as fontes não têm mais resultados novos (o painel mostra "meta 12, achei 9"): busca no Places (e YouTube), remove quem já está nos contatos, enriquece com Gemini (site → @, e-mail), pontua pelo perfil, respeita a meta e os tetos. Com o extra Apify, soma Instagram/Google Maps via actors escolhidos pela agência.

**Entrega e duplicados:** antes de entrar no lote, cada lead é comparado com os contatos da empresa por telefone, @ e nome (regra de `importaLeads`). Lead novo vira "novo". Lead que já existe vira "atualização" se a varredura trouxe dado que faltava (site, telefone, @, e-mail, nota): preenche só campos vazios, nunca sobrescreve o que a equipe editou. Sem dado novo, é ignorado e conta como "já existia". Aprovado, o lead vai para a caixa de prospecção (Contatos, etapa "Novo contato").

**Plus e tetos:** flags por empresa em `perfil` (`leadsPlus`, `leadsApify`) e teto mensal de buscas e de leads. Ao chegar no teto, a busca pausa e avisa.

**Avisos:** push e mensagem do Assistente com o resumo do dia ("12 leads novos para aprovar").

## Decisões que ficam com o construtor
Formato exato das tabelas, quais actors do Apify, lista de termos por ramo, layout da tela. Os valores atuais de preço do Places e do Apify devem ser confirmados antes de definir os tetos padrão.

## Fora do escopo desta fase
Abordagem automática, scoring com histórico de conversão, busca por LinkedIn.
