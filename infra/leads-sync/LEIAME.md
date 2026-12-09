# Rotina diária da planilha de leads

O script (`leads-sync.gs`) roda no Apps Script da conta da abertodigital (projeto avulso, lê a planilha pelo ID). Sem conta de serviço e sem link público. Os dados dos leads não ficam neste repositório.

## O que roda e quando (horário de Brasília)

| Hora | Função | O que faz |
|---|---|---|
| 8h | `rotinaDiaria` | 0) envia ao AbertoCore os leads com Status Novo / Novo (EUA) ainda não enviados (coluna **Enviado ao AbertoCore em**, criada sozinha): viram contatos da Prospecção já com score, oportunidade e demais dados; quem já existe no app (telefone, @ ou nome) só recebe/atualiza os dados do lead (`POST /api/abertocore/leads-importar`, mesma chave). 1) busca no AbertoCore a situação das conversas e registra na aba Leads: 1ª DM e follow-ups enviados, resposta, resumo, resultado, perdido/cliente. 2) atualiza a aba **Painel** (estoque, follow-ups, frescor da auditoria). 3) monta a **Fila do dia** sem o texto das mensagens. 4) na sexta, pausa textos de abertura fracos e escreve o resumo semanal. |
| ~9h | tarefa do Claude | varre perfis se o Painel mandar, captura a auditoria, escreve as mensagens (colunas G e H da Fila) e propõe argumentos. |
| 10h às 18h, a cada 30 min | `enviarSeConfirmado` | só age se a tarefa do Claude gravou, no Painel, "Captura de auditorias concluída" com a data de hoje; então chama `enviarAuditorias` (manda ao AbertoCore as linhas com "Data da captura (auditoria)" preenchida) e grava "Auditorias enviadas ao AbertoCore em". Se o Claude confirmar de novo depois, reenvia. Sem confirmação, envia mesmo assim a partir das 15h e avisa no Painel. |

## Regras importantes

- O script só preenche campos vazios. "Última mensagem do lead" escrita por ele começa com `AC: `; uma edição sua (sem `AC: `) nunca é trocada. "Resultado" só sobe (Respondeu → Interessado) e nunca sobrescreve Reunião marcada, Pediu para parar ou Virou cliente.
- Envios: a 1ª mensagem nossa na conversa vira Data 1º contato, Horário e Status "Contatado"; as seguintes, com 2+ dias de intervalo, viram Follow-up 1, 2 e 3. Você não precisa mais marcar "Enviado?".
- A fila de hoje não é refeita se a tarefa do Claude já escreveu mensagens nela.
- Feriados nacionais: sem fila de Arujá (os EUA continuam).
- A conversa é ligada ao lead por telefone, @ do Instagram ou nome da empresa. Se dois leads coincidirem, nada é preenchido.
- `rodarTeste()` mostra no registro de execução o que a rotina faria, sem gravar nada.

## Passo único (Julio)

1. PocketBase (api.abertodigital.com/_/), coleção `leads_sync`: um registro com `chave` = texto aleatório de 32+ caracteres (a mesma de `SYNC_KEY`). Já feito.
2. Apps Script: cole `leads-sync.gs`, Propriedades do script: `SYNC_KEY` (já feito).
3. Rode `rodarTeste` (autoriza e mostra o que seria feito), depois `criarDisparoDiario` uma vez para criar os dois gatilhos.

`gerarChave` e `verChave` só servem se precisar criar ou ver a chave de novo.

O servidor expõe `GET /api/abertocore/leads-status` (mesma chave, só leitura) para o script das 8h.


## Regras da fila (atualizado em 30/11/2026)
- Nunca entra como "Novo": lead com conversa no AbertoCore (vira Contatado), com Status Contatado, Canal, Horário ou Texto preenchidos sem a data do 1º contato (aparece no Painel como "Contatados SEM Data 1º contato": informe a data na aba Leads para gerar os follow-ups).
- Nunca entra na fila: Resultado "Não é o perfil" ou "Pediu para parar".
- Follow-ups: os mais atrasados primeiro, até 25 de Arujá e 8 dos EUA por dia; o Painel mostra quantos estão elegíveis.

## Registro de envios e resumo da conversa
- "Enviado?" marcado na Fila: às 8h o script registra na aba Leads (Assumir: coluna "Assumido em", o lead some da fila por 3 dias; Novo: Contatado + Data 1º contato; Follow-up n: data do follow-up).
- Coluna "Resumo da conversa" (criada sozinha): resumo da IA do AbertoCore + datas. Atualizada às 8h e às 19h (`atualizaResumos`). Texto que o Claude reescrever (sem o prefixo "AC:") não é sobrescrito.
- Rode `criarDisparoDiario()` uma vez para criar o gatilho das 19h.


## Rotina do meio do dia (09/12/2026)
Fluxo: 10h30 Tarefa 1 (varredura), 12h Tarefa 2 (captura da auditoria e bios), ambas no Chrome do Julio com o computador ligado; 14h30 `rotinaEnvio` (envia os leads novos e o que a captura descobriu ao AbertoCore; rode `criarDisparoDiario` uma vez para criar o gatilho); 22h o servidor deixa pronta a mensagem (abertura ou follow-up) de cada lead da Prospecção que será trabalhado no dia seguinte. De manhã a lista já está pronta no app; os leads novos de hoje entram na lista para amanhã.
