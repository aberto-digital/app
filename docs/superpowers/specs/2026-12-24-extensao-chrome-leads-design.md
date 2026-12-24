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

## Proteções (valores iniciais, ajustáveis em constantes)
- Pausa aleatória de 4 a 9 s entre páginas; nenhum passo em paralelo.
- Instagram: no máximo 25 perfis por dia por cliente e 1 tarefa de Instagram por dia; só com o cliente logado e a aba do Instagram numa janela normal.
- Para na hora, marca a tarefa como "falhou: <motivo>" e avisa na tela se achar captcha, "tráfego incomum", pedido de login, "ação bloqueada" ou mudança de layout (os campos esperados não aparecem). Não tenta de novo no mesmo dia.
- Ligar o Instagram exige uma confirmação com aviso de que a Meta proíbe coleta automatizada e que o risco é da conta do cliente. O aviso fica registrado no perfil.
- O token só vale para a extensão e é revogado em "Desconectar".

## Restrições
- Chrome Manifest V3, JavaScript puro, sem dependências. Permissões mínimas: `alarms`, `storage`, `tabs`, `scripting` e acesso aos hosts `google.com/maps`, `google.com/search`, `instagram.com`, ao site da API e ao site dos negócios para ler a página inicial.
- Seletores fixos, em um único arquivo por site, com uma "checagem de saúde" que avisa quando mudam. Não usa IA para ler páginas nesta fase (custo e lentidão).
- Segue as regras do PR 183: lead existente só recebe campos vazios; teto mensal de leads do plano; plus ligado por empresa.
- Distribuição inicial: pasta instalável (modo desenvolvedor) para o Julio e clientes piloto; Chrome Web Store (não listada) depois, quando os seletores estiverem estáveis.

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
