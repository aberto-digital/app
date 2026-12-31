# Extensão do Chrome: captura de leads do AbertoCore

Lê o Google Maps, a busca do Google e perfis do Instagram no navegador do cliente, com o login dele, e manda os leads para aprovação em **Leads → Buscar com a IA**. Só lê: não envia mensagens, não segue, não curte. Desenho: `docs/superpowers/specs/2026-12-24-extensao-chrome-leads-design.md`.

## Instalar (por enquanto, à mão)
O cliente baixa o ZIP e vê o passo a passo em **Leads → Configurações do buscador de leads**. Mudou algo aqui? Suba a versão no `manifest.json` e em `VERSAO_EXT` (`core/busca-leads-ui.js`) e rode `extensao/empacota.sh`. Para testar a pasta direto:
1. Chrome → `chrome://extensions` → ligue o **Modo do desenvolvedor** → **Carregar sem compactação** → escolha esta pasta (`extensao/`).
2. No app, **Leads → Configurações do buscador de leads → Conectar extensão** mostra um código de 10 minutos.
3. Clique no ícone da extensão, leia e aceite o aviso e cole o código.
4. Num perfil de busca, marque **Buscar também no meu navegador**. As tarefas chegam sozinhas, com o Chrome aberto, e o lote aparece em Buscar leads.

## Como funciona
- Service worker (`background.js`) consulta uma tarefa por minuto e roda uma de cada vez numa janela minimizada.
- As páginas são lidas por **receitas** (`receita.js`): JSON com seletores, baixado do servidor. Quando uma receita quebra, a extensão manda um esboço da página sem dados pessoais, a IA propõe outra e a equipe da abertodigital aprova em Buscar leads.
- Tetos por dia (`limites.js`): Maps 40, Google 20, Instagram 20; por hora, um terço. Pausa de 4 a 9 s entre páginas. Captcha, pedido de login ou aviso de bloqueio param a tarefa e pausam aquela fonte por 24 h.

## Testes
```
node tests/extensao/receita.test.js
node tests/extensao/limites.test.js
node tests/extensao/pacote.test.js     # o ZIP de downloads/ é igual a esta pasta
node tests/extensao/tarefa.test.js     # Chrome com a extensão carregada, sites simulados (CHROMIUM=... se preciso)
node tests/busca-leads/extensao.test.js
```
Os testes só usam páginas e dados inventados. **Nenhum dado real de lead entra no repositório.**

## Ainda não validado
As receitas iniciais (`infra/pocketbase/pb_migrations/1766700000_busca_extensao.js`) foram escritas de memória e testadas só em páginas simuladas; precisam ser conferidas no Google Maps e no Instagram de verdade antes de liberar para clientes. A extensão não está na Chrome Web Store.
