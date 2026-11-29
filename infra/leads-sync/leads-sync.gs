/**
 * AbertoCore: envio diário dos dados de auditoria da planilha Leads para o servidor.
 * Colar em Extensões > Apps Script da planilha de leads (script ligado à planilha).
 * A chave NÃO fica aqui: vai em Configurações do projeto > Propriedades do script (SYNC_KEY).
 * Só sobem linhas com "Data da captura (auditoria)" preenchida, e só as colunas da lista COLUNAS.
 */
var ID_PLANILHA = '1bDMFM5MGj0C0wR6eHcmwzh9uYDrBFaL589YPEw6iBuE';
var ABA = 'Leads';
var URL_SYNC = 'https://api.abertodigital.com/api/abertocore/leads-auditoria/sync';
var COLUNAS = ['Contato (pessoa)', 'Ramo', 'Endereço', 'Bairro', 'Cidade', 'Nota Google', 'Avaliações Google', 'Seguidores Instagram', 'Site',
  'Fonte', 'Prioridade', 'Score (0-10)', 'Oportunidade', 'Serviços indicados', 'Observações', 'Data de captura',
  'Respondeu em', 'Resultado', 'Motivo de perda', 'Última mensagem do lead', 'Ângulo',
  'Confiança do dono', 'Fonte do dono', 'Formalização', 'CNPJ (se houver)',
  'Data da captura (auditoria)', 'Link das evidências', 'Perfil no Google (achado)',
  'Google verificado', 'Fotos no Google', 'Responde avaliações', 'Última avaliação (data)', 'Novidades no Google (30 dias)',
  'Posição no Maps', 'Horário e telefone no Google', 'Serviço elogiado (tema)', 'Instagram profissional', 'Última postagem (data)',
  'Bio completa', 'WhatsApp comercial', 'Catálogo no WhatsApp', 'Identidade visual igual',
  'Tempo de resposta (min)', 'Categoria e serviços no Google', 'Agenda ou pedido online', 'Plataforma de terceiros (qual)'];

function enviarAuditorias() {
  var chave = PropertiesService.getScriptProperties().getProperty('SYNC_KEY');
  if (!chave) throw new Error('Falta a propriedade SYNC_KEY.');
  var fol = (SpreadsheetApp.getActive() || SpreadsheetApp.openById(ID_PLANILHA)).getSheetByName(ABA);
  var v = fol.getDataRange().getDisplayValues();
  var h = {}; v[0].forEach(function (n, i) { h[n] = i; });
  ['ID', 'Empresa', 'Data da captura (auditoria)'].forEach(function (n) { if (h[n] === undefined) throw new Error('Coluna não encontrada: ' + n); });
  var linhas = [];
  for (var i = 1; i < v.length; i++) {
    var r = v[i];
    if (!r[h['ID']] || !r[h['Data da captura (auditoria)']]) continue;
    var dados = {};
    COLUNAS.forEach(function (c) { if (h[c] !== undefined && r[h[c]] !== '') dados[c] = r[h[c]]; });
    linhas.push({ id: r[h['ID']], empresa: r[h['Empresa']], tel: r[h['WhatsApp']] || r[h['Telefone']] || '', ig: r[h['Instagram']] || '', dados: dados });
  }
  for (var j = 0; j < linhas.length; j += 500) {
    var res = UrlFetchApp.fetch(URL_SYNC, {
      method: 'post', contentType: 'application/json', headers: { 'X-Sync-Key': chave },
      payload: JSON.stringify({ linhas: linhas.slice(j, j + 500) }), muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) throw new Error('Servidor respondeu ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
    Logger.log(res.getContentText());
  }
}

/** Rode uma vez para criar o disparo diário (10h de Brasília, depois da captura das 9h). */
function criarDisparoDiario() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'enviarAuditorias') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('enviarAuditorias').timeBased().inTimezone('America/Sao_Paulo').everyDays(1).atHour(10).create();
}

/** Rode uma vez: cria a chave e guarda em Propriedades do script. Copie a chave do registro de execução para o PocketBase (coleção leads_sync, campo chave). */
function gerarChave() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('SYNC_KEY')) { Logger.log('A chave já existe. Para ver: verChave()'); return; }
  var k = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  p.setProperty('SYNC_KEY', k);
  Logger.log('CHAVE: ' + k);
}
function verChave() { Logger.log('CHAVE: ' + PropertiesService.getScriptProperties().getProperty('SYNC_KEY')); }
