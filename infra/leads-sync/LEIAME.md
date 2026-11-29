# Sincronização da planilha de leads (auditoria)

A planilha Leads (Google Sheets) manda 1x por dia, para o servidor do AbertoCore, os dados de auditoria dos leads que já têm "Data da captura (auditoria)". Sem conta de serviço e sem link público: o script roda na conta do dono da planilha.

Passo único (Julio):
1. No PocketBase (api.abertodigital.com/_/), coleção `leads_sync`: crie um registro com `chave` = texto aleatório de 32+ caracteres.
2. Na planilha: Extensões > Apps Script, cole `leads-sync.gs`.
3. Configurações do projeto > Propriedades do script: `SYNC_KEY` = a mesma chave.
4. Rode `criarDisparoDiario` uma vez (autorize) e `enviarAuditorias` para testar. A resposta mostra quantos leads entraram.

Os dados aparecem no botão "Dados" do card do lead e pré-preenchem a Auditoria. Só a equipe da abertodigital enxerga. Os dados dos leads não ficam neste repositório.


Feito em 29/11/2026: o script roda como projeto avulso na conta da abertodigital (lê a planilha pelo ID). Funções: `gerarChave` (cria a chave em Propriedades do script e mostra no registro de execução; copiar para `leads_sync.chave` no PocketBase), `criarDisparoDiario` (12h (Brasília)) e `enviarAuditorias`.
