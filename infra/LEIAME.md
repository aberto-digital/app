# Infraestrutura da VPS (Hostinger KVM 2, São Paulo, Ubuntu 26.04)

Sem senhas ou chaves neste repositório: elas ficam só no servidor.

- `bootstrap.sh`: configuração inicial (atualizações automáticas, swap, firewall, fail2ban, Docker) e sobe os serviços.
- `docker-compose.yml`: Caddy (HTTPS automático) + PocketBase da abertodigital, com limite de memória por projeto.
- `Caddyfile`: domínios. `api.abertodigital.com` → PocketBase.
- Dados ficam em `/srv/abertodigital` e `/srv/tradingjourney` (separados). Backups em `/srv/backups`.

Para atualizar: commit na `main` mexendo em `infra/`. O GitHub Actions roda o deploy na VPS sozinho (`deploy-vps infra` → `atualiza.sh`). Na mão: `bash /srv/infra/atualiza.sh`.

- `atualiza.sh`: baixa `infra/` do GitHub, sobe os containers e recarrega o Caddy.
- `deploy-vps.sh`: único comando que a chave do GitHub Actions pode rodar (`infra` ou `tradingjourney`). Instalado em `/usr/local/bin/deploy-vps`.
- `deploy-chave.sh`: cria a chave do deploy (uma vez) e mostra a chave privada para colar no secret `VPS_SSH_KEY`.
- `sites/<cliente>/`: sites estáticos dos clientes (servidos pelo Caddy). Checklist de cliente novo no README da raiz.


## Busca diária de leads (plus do AbertoCore)

A tela **Buscar leads** (Configurações, Negócio) deixa o cliente conversar com a IA, salvar buscas e aprovar os lotes diários. Código: `infra/pocketbase/pb_hooks/busca_leads.js` (lógica) e `busca_leads.pb.js` (rotas e cron de hora em hora), coleções `busca_perfis` e `busca_lotes`.

**Variáveis de ambiente do servidor** (nunca no repositório):
- `ABERTOCORE_PLACES_KEY`: chave da Google Places API (New). Ative "Places API (New)" no Google Cloud; telefone e site entram na faixa Enterprise da cobrança.
- Busca pelo servidor (só a abertodigital): a chave do Apify entra pelo app, em Leads > Extensão do Chrome, e fica na coleção fechada `busca_servidor`. O teto é US$ 4,75 por mês (`TETO_MES` em `busca_servidor.js`). Se o limite acabar antes da meta, a extensão conectada continua a busca do dia (`passaAoChrome` em `busca_ext.js`). Para usar variável de ambiente no lugar, defina `ABERTOCORE_APIFY_TOKEN`.
- `ABERTOCORE_APIFY_ACTOR` e `ABERTOCORE_APIFY_TOKEN`: só para o extra Instagram. O actor escolhido precisa devolver nome, telefone, site, @ do Instagram e e-mail; ajuste a tradução em `buscaApify` se o formato for outro.

**Ligar para uma empresa:** no registro da empresa (coleção `empresas`), campo `perfil` (JSON): `{"leadsPlus": true}`; o extra Instagram é `"leadsApify": true`; o teto mensal de leads (novos + atualizados) é `"leadsTeto"` (padrão 600). A abertodigital tem tudo ligado. A IA da conversa usa a chave de Atendimento da IA da própria empresa.

### Extensão do Chrome (fonte "Meu navegador")
Coleções `busca_pareamentos`, `busca_extensoes`, `busca_tarefas`, `busca_receitas` e `busca_relatorios` (migração `1766700000_busca_extensao.js`, com as receitas iniciais) e rotas em `busca_ext.pb.js`. Quando uma receita quebra, a IA da abertodigital (a chave de Atendimento da IA da empresa abertodigital) propõe a nova; ela só vale depois que a equipe da abertodigital aprova em Buscar leads. Detalhes e instalação em `extensao/LEIAME.md`.
