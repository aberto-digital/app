# Extensão do Chrome para buscar leads (Google Maps, Google e Instagram)

Status: rascunho para aprovação do Julio. Continua o desenho de `2026-12-24-captura-diaria-leads-design.md` (PR 183), que já traz perfis de busca, lotes para aprovar e deduplicação.

## Intenção
Cada cliente do AbertoCore com o plus pode escolher a fonte "Meu navegador": uma extensão do Chrome da AbertoCore faz a busca no navegador do próprio cliente, com o login dele, sem API paga. Os resultados chegam à página Buscar leads como lote para aprovar, igual aos da nuvem.

## Metas
- Mesmo fluxo de hoje: perfil salvo, meta por dia, recorrência, lote para aprovar ou automático.
- Fonte nova por perfil: `fontes.navegador` (além de `places` e `apify`).
- Google Maps e busca do Google sem login e sem API.
- Instagram: achar e ler perfis com a conta do cliente logada, só leitura.
- Instalação simples: parear a extensão com a conta por um código gerado no app.

## Não metas / anti-metas
- A extensão nunca envia mensagem, segue, curte ou comenta. Só lê.
- Sem coleta em massa do Instagram: nada de varrer hashtags, seguidores ou listas.
- Anti-meta: a conta do cliente ser restringida por uso da extensão. O ritmo e os tetos abaixo existem para isso.
- Fora do escopo: Firefox, celular, Facebook, LinkedIn.

## Como funciona
1. **Pareamento.** Em Buscar leads, "Conectar extensão" gera um código de uso único (válido 10 minutos). O cliente cola na extensão, que recebe um token só dessa empresa, com poderes limitados (ler tarefas e enviar resultados).
2. **Tarefas.** Quando um perfil com `fontes.navegador` está na hora (o mesmo `devido` do cron), o servidor cria uma tarefa em `busca_tarefas` (empresa, perfil, estado pendente|em_andamento|concluida|falhou, passos). A extensão consulta a cada minuto (`chrome.alarms`) enquanto o Chrome estiver aberto e executa uma tarefa por vez, numa janela própria minimizada.
3. **Passos de uma tarefa.**
   - *Maps:* abre "ramo em cidade" no Google Maps, rola a lista, abre cada negócio e lê nome, endereço, telefone, site, nota e avaliações. Até a meta do dia, no máximo 40 negócios por tarefa.
   - *Instagram, descoberta pelo Google:* busca `site:instagram.com "ramo" "cidade"` no Google e junta os @ dos resultados; não usa a busca interna do Instagram.
   - *Instagram, leitura:* abre o perfil de cada @ conhecido (do Google, do site do negócio ou do Maps) e lê bio, seguidores, data da última postagem, link de WhatsApp e se é conta comercial.
   - Se o negócio tem site, lê a página inicial atrás de @ e e-mail (como o servidor já faz).
4. **Resultado.** A extensão envia os candidatos ao servidor, que aplica `classifica` (novo, atualização, existente), grava o lote e avisa como hoje. Modo automático ou manual segue o perfil.

## Proteções, tetos padrão e aviso ao cliente
- **Tetos diários padrão** (por cliente, fuso de Brasília, contadores que não zeram ao reabrir o navegador): Maps 40 leads, busca do Google 20 páginas, Instagram 20 perfis; teto por hora de um terço do diário. A agência pode baixar os tetos de um cliente, nunca subir acima do padrão.
- Pausa aleatória de 4 a 9 s entre páginas; nenhum passo em paralelo. No máximo 1 tarefa de Instagram por dia.
- **Parada automática** ao ver captcha, "tráfego incomum", pedido de login, "ação bloqueada" ou mudança de layout: a tarefa falha com o motivo, a fonte pausa por 24 h e nada tenta contornar o bloqueio.
- **Aviso ao cliente** (aparece ao conectar a extensão e a cada versão nova; só continua com o aceite, que fica registrado com data e versão). Texto para revisão do Julio antes de publicar:
  > **Leia antes de usar.** Esta extensão lê páginas do Google e do Instagram com a sua conta, no seu navegador. O Google e o Instagram (Meta) proíbem coleta automatizada nos termos de uso e podem pedir verificação, limitar ou bloquear temporariamente a sua conta ou o seu IP e, em casos graves, suspendê-la. Para reduzir o risco, a extensão trabalha devagar, tem teto diário baixo e para sozinha ao ver qualquer aviso. Mesmo assim o risco existe e é seu: use uma conta que você aceite ter limitada, não tente aumentar os limites por fora e pare ao primeiro aviso da plataforma. A abertodigital não se responsabiliza por bloqueios. A extensão só lê: não envia mensagens, não segue nem curte nada, e você aprova cada lead antes de ele entrar na Prospecção.
- O token só vale para a extensão e é revogado em "Desconectar".

## Dados e privacidade
- A extensão guarda só o token, os contadores e o resultado em montagem (apagado ao enviar). Fala apenas com o servidor do AbertoCore, sem analytics nem terceiros.
- Telefone e e-mail de pessoa física são dados pessoais (LGPD): o servidor guarda só o que o lote precisa, descarta lotes pendentes com mais de 30 dias e cada lead mostra a fonte.
- **Nenhum dado real de lead entra no repositório.** Testes, receitas iniciais e capturas de exemplo usam HTML e dados sintéticos, com nomes e telefones inventados.

## Restrições
- Chrome Manifest V3, JavaScript puro, sem dependências. Permissões mínimas: `alarms`, `storage`, `tabs`, `scripting` e acesso aos hosts `google.com/maps`, `google.com/search`, `instagram.com`, ao site da API e ao site dos negócios para ler a página inicial.
- A extensão lê as páginas por **receitas**: arquivos JSON declarativos (seletores e regras de leitura, nunca código) servidos pelo servidor, uma por site e passo, com versão. Isso permite corrigir sem republicar a extensão e respeita a regra da Chrome Web Store de não baixar código executável. A IA só trabalha no conserto das receitas, nunca na leitura de cada página.
- Segue as regras do PR 183: lead existente só recebe campos vazios; teto mensal de leads do plano; plus ligado por empresa.
- Distribuição inicial: pasta instalável (modo desenvolvedor) para o Julio e clientes piloto; Chrome Web Store (não listada) depois, quando os seletores estiverem estáveis.

## Autoajuste (Google ou Instagram mudam de layout)
1. **Checagem de saúde.** Cada passo declara os campos esperados (ex.: no Maps, nome e endereço sempre; telefone na maioria). Se os campos obrigatórios não aparecem em páginas que carregaram normalmente, a tarefa para com "layout mudou" (diferente de captcha ou login, que são detectados antes).
2. **Relatório.** A extensão envia ao servidor um esboço da página com a estrutura do HTML (tags, classes, atributos e textos de rótulo), sem textos de conteúdo pessoal: nomes, telefones, e-mails e @ são trocados por marcadores. Nada disso é guardado além de 7 dias.
3. **Conserto.** O servidor pede ao Gemini (chave da abertodigital, não do cliente) uma receita nova a partir do esboço e da receita antiga. O servidor só confere o formato (JSON válido, seletores como texto, todos os campos obrigatórios presentes); ele não tem navegador para rodar a receita. Até 3 tentativas se o formato vier errado.
4. **Aprovação e teste real.** A receita nova vira "candidata" e o Julio recebe um aviso com o antes e depois. Ao aprovar (modo seguro, o padrão), ela vira ativa e a próxima tarefa de qualquer cliente é o teste real. Se essa tarefa falhar de novo, o servidor volta sozinho para a receita anterior e avisa o Julio. No modo automático, a candidata vira ativa direto, com o mesmo teste e a mesma volta.
5. **Limites honestos.** Mudança grande (página nova, fluxo de login, bloqueio do Instagram) não se resolve com receita: a tarefa continua falhando e o aviso vai ao Julio. A extensão em si só é republicada se precisar de uma permissão nova.
6. **Aviso ao cliente.** Enquanto a receita estiver quebrada, a tela mostra "Estamos ajustando a busca do Instagram; volta em breve" em vez de um erro técnico.

Partes do servidor extras: coleções `busca_receitas` (site, passo, versão, estado ativa|candidata|antiga, json, motivo) e `busca_relatorios` (esboços, 7 dias); rotas `GET /busca/extensao/receitas` e `POST /busca/extensao/relatorio`; função de conserto `consertaReceita(app, relatorio)` com a chamada ao Gemini e o teste.

## Abordagens consideradas
1. **Extensão com tarefas vindas do servidor (escolhida).** Reaproveita perfis, recorrência e lotes; o app continua sendo o centro.
2. Extensão que o cliente aciona à mão num botão. Mais simples, mas perde a busca diária automática.
3. Agente de IA controlando o navegador (como o Claude faz). Entende qualquer layout, mas custa ações de IA em cada página, é lento e depende de uma permissão que não temos como entregar ao cliente.

## Partes do servidor
- Coleção `busca_tarefas` e `busca_pareamentos` (código, empresa, expira, usado).
- Rotas: `POST /busca/extensao/codigo` (app), `POST /busca/extensao/parear` (extensão, troca código por token), `GET /busca/extensao/tarefa`, `POST /busca/extensao/resultado`, `POST /busca/extensao/desconectar`.
- `rodaPerfil` ganha a fonte navegador: em vez de buscar, cria a tarefa; o resultado entra por `classifica` e `gravaLote` já existentes.

## Decisões que ficam com o construtor
Seletores exatos de Maps, Google e Instagram, formato do token, textos das telas da extensão e o ícone.

## Fora desta fase
Extensão na Chrome Web Store, enriquecimento de leads antigos, outras redes.
