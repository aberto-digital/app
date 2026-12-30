/**
 * AbertoCore: rotina diária da planilha Leads (Apps Script, projeto avulso na conta da abertodigital).
 *
 *   8h  rotinaDiaria()      1) puxa do AbertoCore a situação das conversas e registra envios e respostas na aba Leads
 *                           2) atualiza a aba Painel (estoque, follow-ups, frescor da auditoria)
 *                           3) monta a Fila do dia SEM o texto das mensagens (a tarefa do Claude escreve G e H)
 *                           4) na sexta: pausa abertura com taxa menos que a metade da melhor (15+ envios)
 *   10h–18h enviarSeConfirmado()  a cada 30 min: quando a tarefa do Claude grava a conclusão da captura no Painel,
 *                           chama enviarAuditorias() (manda ao AbertoCore as linhas com "Data da captura (auditoria)");
 *                           sem confirmação, envia mesmo assim a partir das 15h
 *
 * A chave NÃO fica aqui: Configurações do projeto > Propriedades do script (SYNC_KEY).
 * Qualquer função pode ser testada sem escrever nada: rodarTeste() (só registra no log o que faria).
 */
var ID_PLANILHA = '1h9AagyfhrzuDn-T2rBtVQ0LcBJ3DWV3l-2TM6QNs8HM';
var ABA = 'Leads';
var ABA_FILA = 'Fila do dia';
var ABA_PAINEL = 'Painel';
var ABA_TEXTOS = 'Conhecimento';   // aba única: Afirmações, Argumentos, Textos e Aprendizados (coluna Tipo)
var ABA_APRENDIZADOS = 'Conhecimento';
var ABA_RESULTADOS = 'Números';
var URL_SYNC = 'https://api.abertodigital.com/api/abertocore/leads-auditoria/sync';
var URL_STATUS = 'https://api.abertodigital.com/api/abertocore/leads-status';
var URL_EDICOES = 'https://api.abertodigital.com/api/abertocore/leads-edicoes';
var URL_IMPORTAR = 'https://api.abertodigital.com/api/abertocore/leads-importar';
var TZ = 'America/Sao_Paulo';
var ROT_CAPT = 'Captura de auditorias concluída (a tarefa do Claude grava AAAA-MM-DD HH:MM)';
var ROT_ENV = 'Auditorias enviadas ao AbertoCore em';
var HORA_LIMITE_ENVIO = 15; // sem a confirmação do Claude, envia mesmo assim a partir das 15h

var LIM_NOVOS_ARUJA = 20, LIM_NOVOS_EUA = 10, LIM_POR_RAMO = 8;
var LIM_FOLLOWUPS_ARUJA = 25, LIM_FOLLOWUPS_EUA = 8; // por dia: os mais atrasados primeiro; o resto fica para os próximos dias
var ESTOQUE_MIN_ARUJA = 60, ESTOQUE_MIN_EUA = 30;
var DIAS_FOLLOWUP = [3, 7, 14];   // desde o 1º contato
var DIAS_ENTRE_FOLLOWUPS = 3;
var DIAS_AUDITORIA_VELHA = 14;
var DIAS_APOS_ASSUMIR = 3;        // lead Interessado que você já respondeu só volta ao Assumir depois disso
var MARCA_AC = 'AC: ';            // texto escrito pelo script em "Última mensagem do lead"

var COLUNAS = ['Empresa', 'Contato (pessoa)', 'Ramo', 'Endereço', 'Bairro', 'Cidade', 'UF', 'País', 'Nota Google', 'Avaliações Google', 'Seguidores Instagram', 'Site',
  'Fonte', 'Score (0-10)', 'Oportunidade', 'Serviços indicados', 'Observações', 'Cadastrado em', 'Serviço/produto',
  'Respondeu em', 'Motivo de perda', 'Última mensagem do lead', 'Ângulo',
  'Confiança do dono', 'Fonte do dono', 'Formalização', 'CNPJ (se houver)',
  'Data da captura (auditoria)', 'Link das evidências', 'Perfil no Google (achado)',
  'Google verificado', 'Fotos no Google', 'Responde avaliações', 'Última avaliação (data)', 'Novidades no Google (30 dias)',
  'Posição no Maps', 'Horário e telefone no Google', 'Serviço elogiado (tema)', 'Instagram profissional', 'Última postagem (data)',
  'Bio completa', 'WhatsApp comercial', 'Catálogo no WhatsApp', 'Identidade visual igual',
  'Tempo de resposta (min)', 'Categoria e serviços no Google', 'Agenda ou pedido online', 'Plataforma de terceiros (qual)',
  'Concorrente principal', 'Nota do concorrente', 'Avaliações do concorrente'];

/* ================= utilidades puras (testáveis fora do Google) ================= */

function digitos_(s) { return String(s || '').replace(/\D/g, ''); }
function tel_(s) {
  var d = digitos_(s);
  if (d.length > 11 && d.indexOf('55') === 0) d = d.slice(2);
  return d.length >= 10 ? d : '';
}
function ig_(s) {
  return String(s || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/^@/, '').replace(/[\/?#].*$/, '');
}
function nome_(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}
function pad_(n) { return (n < 10 ? '0' : '') + n; }
function diaBR_(ts) { return Utilities.formatDate(new Date(ts), TZ, 'yyyy-MM-dd'); }
function horaBR_(ts) { return Utilities.formatDate(new Date(ts), TZ, 'HH:mm'); }
function diasDesde_(isoA, isoB) { // B - A, em dias
  var a = isoA.split('-'), b = isoB.split('-');
  return Math.round((Date.UTC(+b[0], +b[1] - 1, +b[2]) - Date.UTC(+a[0], +a[1] - 1, +a[2])) / 864e5);
}
function somaDias_(iso, n) {
  var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
  return d.getUTCFullYear() + '-' + pad_(d.getUTCMonth() + 1) + '-' + pad_(d.getUTCDate());
}
function ehData_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '').trim()); }
function numero_(s) { var n = parseFloat(String(s || '').replace(',', '.')); return isNaN(n) ? 0 : n; }
// Status do funil (uma coluna só): etapas em ordem; os estados finais nunca são sobrescritos pelo script.
var STATUS_RANK = { 'Novo': 0, 'Novo (EUA)': 0, 'Contatado': 1, 'Respondeu': 2, 'Auditoria enviada': 3, 'Interessado': 4, 'Reunião marcada': 5, 'Cliente': 6 };
var STATUS_SEM_RESPOSTA = 'Sem resposta – retomar em 60 dias';
function statusFinal_(st) { st = String(st || '').trim(); return st === 'Perdido' || st === 'Não contatar' || st === 'Cliente' || st === STATUS_SEM_RESPOSTA || st.indexOf('Agrupado') === 0; }
function ultimoContato_(L) { var m = ''; ['Data 1º contato', 'Follow-up 1 (dia 3)', 'Follow-up 2 (dia 7)', 'Follow-up 3 (dia 14)'].forEach(function (c) { var v = String(L[c] || '').trim(); if (ehData_(v) && v > m) m = v; }); return m; }

/** Feriados nacionais do Brasil (2026-2027). */
function feriadoNacional_(iso) {
  var fixos = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];
  var moveis = ['2026-12-25', '2027-02-08', '2027-02-09', '2027-03-26', '2027-05-27'];
  return fixos.indexOf(iso.slice(5)) >= 0 || moveis.indexOf(iso) >= 0;
}

/** n horários crescentes entre ini e fim (minutos do dia), com 12+ min entre envios. */
function horarios_(n, ini, fim, rnd) {
  rnd = rnd || Math.random;
  var out = [], i;
  if (n <= 0) return out;
  var sobra = Math.max(0, (fim - ini) - (n - 1) * 12), pesos = [], total = 0;
  for (i = 0; i <= n; i++) { var w = 0.2 + rnd(); pesos.push(w); total += w; }
  var acum = 0;
  for (i = 0; i < n; i++) { acum += pesos[i]; out.push(Math.floor(ini + i * 12 + sobra * acum / total)); }
  return out;
}
function hhmm_(min) { return pad_(Math.floor(min / 60)) + ':' + pad_(min % 60); }

/** Índices para achar o lead de uma conversa: telefone, @ do Instagram, nome. Só valem os que não se repetem. */
function indiceLeads_(leads) {
  var idx = { tel: {}, ig: {}, nome: {} };
  function poe(mapa, chave, i) { if (!chave) return; mapa[chave] = (mapa[chave] === undefined) ? i : -1; }
  leads.forEach(function (l, i) {
    poe(idx.tel, tel_(l['WhatsApp']), i);
    var t2 = tel_(l['Telefone']);
    if (t2 && t2 !== tel_(l['WhatsApp'])) poe(idx.tel, t2, i);
    poe(idx.ig, ig_(l['Instagram']), i);
    var m = String(l['Contato (pessoa)'] || '').match(/@([A-Za-z0-9_.]+)/);
    if (m) poe(idx.ig, ig_(m[1]), i);
    poe(idx.nome, nome_(l['Empresa']), i);
  });
  return idx;
}
function achaLead_(idx, c) {
  var i = idx.tel[tel_(c.tel)];
  if (tel_(c.tel) && i !== undefined && i >= 0) return i;
  i = idx.ig[ig_(c.usuario)];
  if (ig_(c.usuario) && i !== undefined && i >= 0) return i;
  var ns = [nome_(c.negocio), nome_(c.nome)];
  for (var k = 0; k < ns.length; k++) {
    i = idx.nome[ns[k]];
    if (ns[k] && i !== undefined && i >= 0) return i;
  }
  return -1;
}

/**
 * Decide o que escrever na aba Leads a partir da situação das conversas.
 * leads: linhas como objetos {título: valor}. Devolve [{i, col, val}].
 * Regras: só preenche vazio; "Status" só sobe no funil e "Última mensagem" só troca se forem automáticos (nunca a edição manual).
 */
function atualizacoes_(leads, contatos, varianteFila, hoje) {
  var idx = indiceLeads_(leads), ups = [], sem = 0, vistos = {};
  contatos.forEach(function (c) {
    var i = achaLead_(idx, c);
    if (i < 0) { sem++; return; }
    if (vistos[i]) return; // dois contatos para o mesmo lead: vale o primeiro
    vistos[i] = true;
    var L = leads[i], id = L['ID'];
    function poe(col, val) { if (val !== '' && val !== undefined && String(L[col] || '') !== String(val)) { ups.push({ i: i, col: col, val: val }); L[col] = val; } }
    function poeVazio(col, val) { if (!String(L[col] || '').trim() && val) poe(col, val); }

    // 1) envios: 1ª DM e follow-ups
    var env = c.envios || [];
    if (env.length) {
      if (!String(L['Data 1º contato'] || '').trim()) {
        poe('Data 1º contato', diaBR_(env[0]));
        poe('Horário do envio', horaBR_(env[0]));
        poeVazio('Canal', 'Instagram');
        poeVazio('Texto (variante)', varianteFila[id] || '');
        if (['Novo', 'Novo (EUA)'].indexOf(L['Status']) >= 0) poe('Status', 'Contatado');
      }
      var cols = ['Follow-up 1 (dia 3)', 'Follow-up 2 (dia 7)', 'Follow-up 3 (dia 14)'];
      var ultimo = diaBR_(env[0]), k = 0, j;
      for (j = 1; j < env.length && k < 3; j++) {
        var dj = diaBR_(env[j]);
        if (diasDesde_(ultimo, dj) >= 2) { // gap de 2+ dias entre mensagens nossas = follow-up
          poeVazio(cols[k], dj); ultimo = dj; k++;
        }
      }
    }
    // lead que já tem conversa no AbertoCore nunca volta como "Novo" (ex.: DM enviada fora da fila)
    if (!env.length && ['Novo', 'Novo (EUA)'].indexOf(L['Status']) >= 0) poe('Status', 'Contatado');
    // resumo da conversa (IA do AbertoCore + fatos): só sobrescreve o que o próprio script escreveu (prefixo AC:) ou vazio
    var resAtual = String(L['Resumo da conversa'] || '');
    if (L['Resumo da conversa'] !== undefined && (!resAtual.trim() || resAtual.indexOf(MARCA_AC) === 0)) {
      var d1r = String(L['Data 1º contato'] || '').trim();
      var rs = MARCA_AC + (c.resumo ? String(c.resumo).replace(/\s+/g, ' ').slice(0, 350) + ' · ' : '') + (d1r ? '1ª DM ' + d1r : (env.length ? '1ª DM ' + diaBR_(env[0]) : 'sem DM registrada')) + (c.resp ? ' · respondeu ' + diaBR_(c.resp.ts) : ' · sem resposta');
      if (c.resumo || env.length || c.resp) poe('Resumo da conversa', rs);
    }
    // últimas mensagens dos dois lados (lead, equipe, IA): o script sempre reescreve; a tarefa 3 lê para saber quem falou por último
    if (L['Últimas mensagens'] !== undefined && c.ultimas && c.ultimas.length) {
      var NOMES_DE = { cli: 'Lead', eq: 'Equipe', ia: 'IA', bot: 'Chatbot' };
      poe('Últimas mensagens', c.ultimas.map(function (m) { return diaBR_(m.ts) + ' ' + (NOMES_DE[m.de] || m.de) + ': ' + m.txt; }).join('\n').slice(-1500));
    }
    // 2) resposta do lead
    if (c.resp) {
      poeVazio('Respondeu em', diaBR_(c.resp.ts));
      var texto = (c.resumo || (c.ultima && c.ultima.txt) || '');
      var atual = String(L['Última mensagem do lead'] || '');
      if (texto && (!atual.trim() || atual.indexOf(MARCA_AC) === 0)) poe('Última mensagem do lead', MARCA_AC + texto.slice(0, 220));
      var res = 'Respondeu';
      if (c.optout) res = 'Não contatar';
      else if (c.ignorado || c.etapa === 'Perdido') res = 'Perdido';
      else if (c.tipo === 'Cliente' || c.etapa === 'Fechado') res = 'Cliente';
      else if (['Qualificado', 'Proposta enviada', 'Negociação'].indexOf(c.etapa) >= 0) res = 'Interessado';
      var cur = String(L['Status'] || '').trim();
      if (res === 'Não contatar' || res === 'Perdido') {
        if (cur !== 'Cliente' && cur !== res) poe('Status', res);
        poeVazio('Motivo de perda', c.optout ? 'Pediu para não receber mensagens' : (c.motivoPerda || 'Perdido no AbertoCore'));
      } else if (!statusFinal_(cur) && (STATUS_RANK[res] || 0) > (STATUS_RANK[cur] || 0)) {
        poe('Status', res);
      } else if (res === 'Cliente' && cur !== 'Cliente') {
        poe('Status', 'Cliente');
      }
    }
    // auditoria prometida pela IA e ainda não enviada: a Tarefa 2 captura esses primeiro; o lead vira Interessado
    if (L['Auditoria pedida em'] !== undefined) {
      if (c.auditoriaPedida) {
        poeVazio('Auditoria pedida em', diaBR_(c.auditoriaPedida));
        var stP = String(L['Status'] || '').trim();
        if (!statusFinal_(stP) && (STATUS_RANK[stP] || 0) < STATUS_RANK['Interessado']) poe('Status', 'Interessado');
      } else if (String(L['Auditoria pedida em'] || '').trim() && /auditoria|audit/i.test(String((c.ultimas || []).filter(function (m) { return m.de === 'eq'; }).map(function (m) { return m.txt; }).join(' ')))) poe('Auditoria pedida em', 'enviada');
    }
    if (L['Último contato'] !== undefined) poe('Último contato', ultimoContato_(L));
  });
  return { ups: ups, semLead: sem };
}

/** Escolhe quem entra na fila de hoje e marca quem terminou os follow-ups sem resposta. */
function selecionaFila_(leads, hoje) {
  var r = { assumir: [], followups: [], novosAruja: [], novosEua: [], encerrar: [], estoqueAruja: 0, estoqueEua: 0, followupsElegiveis: 0, semData: 0 };
  leads.forEach(function (L, i) {
    var st = String(L['Status'] || '').trim(), eua = String(L['Conta de envio'] || '').indexOf('jrfinetattoo') >= 0;
    var d1 = String(L['Data 1º contato'] || '').trim();
    var item = { i: i, eua: eua };
    if (!String(L['ID'] || '').trim() || statusFinal_(st)) return; // Cliente, Perdido, Não contatar, Agrupado e Sem resposta nunca entram na fila
    if (st === 'Interessado' || st === 'Reunião marcada') {
      var ass = String(L['Assumido em'] || '').trim();
      if (ass && ehData_(ass) && diasDesde_(ass, hoje) < DIAS_APOS_ASSUMIR) return; // você já respondeu há pouco
      r.assumir.push(item); return;
    }
    var ig = ig_(L['Instagram']);
    if (!d1) {
      if (st === 'Contatado' || String(L['Canal'] || '').trim() || String(L['Texto (variante)'] || '').trim() || String(L['Horário do envio'] || '').trim()) { r.semData++; return; } // já contatado sem a data: não é novo
      if (st === 'Novo' && !eua && ig) { r.estoqueAruja++; r.novosAruja.push(item); }
      else if (st === 'Novo (EUA)') { r.estoqueEua++; r.novosEua.push(item); }
      return;
    }
    if (st !== 'Contatado' || String(L['Respondeu em'] || '').trim() || String(L['Motivo de perda'] || '').trim()) return;
    var f1 = String(L['Follow-up 1 (dia 3)'] || '').trim(), f2 = String(L['Follow-up 2 (dia 7)'] || '').trim(), f3 = String(L['Follow-up 3 (dia 14)'] || '').trim();
    if (!ehData_(d1)) return;
    var dd = diasDesde_(d1, hoje);
    if (!f1) { if (dd >= DIAS_FOLLOWUP[0]) { item.n = 1; r.followups.push(item); } }
    else if (!f2) { if (dd >= DIAS_FOLLOWUP[1] && ehData_(f1) && diasDesde_(f1, hoje) >= DIAS_ENTRE_FOLLOWUPS) { item.n = 2; r.followups.push(item); } }
    else if (!f3) { if (dd >= DIAS_FOLLOWUP[2] && ehData_(f2) && diasDesde_(f2, hoje) >= DIAS_ENTRE_FOLLOWUPS) { item.n = 3; r.followups.push(item); } }
    else if (ehData_(f3) && diasDesde_(f3, hoje) >= 3) r.encerrar.push(item);
  });
  r.followupsElegiveis = r.followups.length;
  // limite diário de follow-ups: os mais atrasados primeiro (dias desde o 1º contato)
  r.followups.forEach(function (it) { it.dd = diasDesde_(String(leads[it.i]['Data 1º contato']).trim(), hoje); });
  r.followups.sort(function (a, b) { return (b.dd - a.dd) || (a.i - b.i); });
  var nA = 0, nE = 0;
  r.followups = r.followups.filter(function (it) { if (it.eua) return (++nE) <= LIM_FOLLOWUPS_EUA; return (++nA) <= LIM_FOLLOWUPS_ARUJA; });
  function ordem(a, b) {
    var A = leads[a.i], B = leads[b.i];
    return (numero_(B['Score (0-10)']) - numero_(A['Score (0-10)'])) || (a.i - b.i);
  }
  r.novosAruja.sort(ordem); r.novosEua.sort(ordem);
  var porRamo = {}, escolhidos = [];
  r.novosAruja.forEach(function (it) {
    if (escolhidos.length >= LIM_NOVOS_ARUJA) return;
    var ramo = nome_(leads[it.i]['Ramo']) || '?';
    if ((porRamo[ramo] || 0) >= LIM_POR_RAMO) return;
    porRamo[ramo] = (porRamo[ramo] || 0) + 1; escolhidos.push(it);
  });
  // meta diária: se o teto por ramo deixou a fila abaixo de LIM_NOVOS_ARUJA, completa com o que sobrou (o teto por ramo é só preferência)
  r.novosAruja.forEach(function (it) { if (escolhidos.length < LIM_NOVOS_ARUJA && escolhidos.indexOf(it) < 0) escolhidos.push(it); });
  r.novosAruja = escolhidos;
  r.novosEua = r.novosEua.slice(0, LIM_NOVOS_EUA);
  return r;
}

/* ================= planilha (Google) ================= */

function planilha_() { return SpreadsheetApp.getActive() || SpreadsheetApp.openById(ID_PLANILHA); }
function chave_() {
  var k = PropertiesService.getScriptProperties().getProperty('SYNC_KEY');
  if (!k) throw new Error('Falta a propriedade SYNC_KEY.');
  return k;
}
function lerAba_(aba) {
  var v = aba.getDataRange().getDisplayValues();
  var h = {}; v[0].forEach(function (n, i) { if (n !== '') h[n] = i; });
  var linhas = [];
  for (var i = 1; i < v.length; i++) {
    var o = { _linha: i + 1 };
    for (var n in h) o[n] = v[i][h[n]];
    linhas.push(o);
  }
  return { h: h, linhas: linhas, valores: v };
}
var COLS_TEXTO_ = ['Assumido em', 'Data 1º contato', 'Horário do envio', 'Follow-up 1 (dia 3)', 'Follow-up 2 (dia 7)', 'Follow-up 3 (dia 14)', 'Respondeu em'];

function gravaCelulas_(aba, h, leads, ups, seco) {
  var n = 0;
  ups.forEach(function (u) {
    if (h[u.col] === undefined) throw new Error('Coluna não encontrada: ' + u.col);
    if (seco) { Logger.log('[teste] ' + leads[u.i]['ID'] + ' · ' + u.col + ' ← ' + String(u.val).slice(0, 80)); return; }
    var cel = aba.getRange(leads[u.i]._linha, h[u.col] + 1);
    if (COLS_TEXTO_.indexOf(u.col) >= 0) cel.setNumberFormat('@'); // mantém AAAA-MM-DD e HH:mm como texto
    cel.setValue(u.val); n++;
  });
  return n;
}

/** Edições feitas na auditoria do AbertoCore (dados do lead) -> aba Leads. O servidor as limpa quando a planilha já tem o valor. */
function aplicaEdicoes_(seco) {
  var res = UrlFetchApp.fetch(URL_EDICOES, { method: 'get', headers: { 'X-Sync-Key': chave_() }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('AbertoCore respondeu ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  var eds = JSON.parse(res.getContentText()).edicoes || [];
  if (!eds.length) return 0;
  var aba = planilha_().getSheetByName(ABA), L = lerAba_(aba), porId = {};
  L.linhas.forEach(function (l) { porId[String(l['ID'])] = l; });
  var n = 0;
  eds.forEach(function (e) {
    var l = porId[String(e.lead_id)];
    if (!l || L.h[e.campo] === undefined) return;
    if (String(l[e.campo]).trim() === String(e.valor).trim()) return;
    if (seco) { Logger.log('[teste] ' + e.lead_id + ' · ' + e.campo + ' ← ' + String(e.valor).slice(0, 80)); return; }
    var cel = aba.getRange(l._linha, L.h[e.campo] + 1);
    if (/\(data\)/.test(e.campo)) cel.setNumberFormat('@'); // datas ficam como texto AAAA-MM-DD
    cel.setValue(e.valor); n++;
  });
  return n;
}

/** Cria a coluna (no fim da aba Leads) se ainda não existir. */
/** Trava: o script novo só roda numa planilha com o layout novo (evita escrever na planilha errada). */
function checaLayout_() {
  var aba = planilha_().getSheetByName(ABA);
  var cab = aba ? aba.getRange(1, 1, 1, aba.getLastColumn()).getDisplayValues()[0] : [];
  if (cab.indexOf('Follow-up 1 (dia 3)') < 0 || cab.indexOf('Serviço/produto') < 0) throw new Error('Planilha errada ou com o layout antigo (confira ID_PLANILHA): não achei "Follow-up 1 (dia 3)" e "Serviço/produto" na aba ' + ABA + '. Nada foi gravado.');
}

function garanteColuna_(aba, nome) {
  var cab = aba.getRange(1, 1, 1, aba.getLastColumn()).getDisplayValues()[0];
  if (cab.indexOf(nome) >= 0) return;
  if (aba.getMaxColumns() <= aba.getLastColumn()) aba.insertColumnAfter(aba.getMaxColumns());
  aba.getRange(1, aba.getLastColumn() + 1).setValue(nome);
}

/** Monta o lead no formato que o AbertoCore espera (os mesmos campos da importação de arquivo). */
function leadParaApp_(l, hoje) {
  var st = String(l['Status'] || '').trim(), lead = {};
  for (var k in MAPA_LEAD_APP_) { var v = String(l[MAPA_LEAD_APP_[k]] || '').trim(); if (v) lead[k] = v; }
  if (lead.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email)) delete lead.email; // telefone digitado na coluna E-mail não vira e-mail no app
  var pc = String(l['Data 1º contato'] || '').trim(); if (pc) lead.primeiroContato = pc;
  lead.status = st; lead.importado = hoje; lead.arquivo = 'Planilha de leads';
  var sc = numero_(lead.score); if (lead.score) lead.prioridade = sc >= 8 ? 'A' : sc >= 5 ? 'B' : 'C';
  var eua = String(l['Conta de envio'] || '').indexOf('jrfinetattoo') >= 0;
  return { id: l['ID'], empresa: l['Empresa'], tel: [l['WhatsApp'], l['Telefone']].filter(function (v) { return /\d{8}/.test(String(v || '').replace(/\D/g, '')); })[0] || '', ig: l['Instagram'] || '', canal: l['Instagram'] ? 'Instagram' : 'WhatsApp', origem: eua ? 'Instagram' : 'Outro', nota: String(l['Próximo passo'] || ''), lead: lead };
}

/** Depois da captura da auditoria: telefone, dono, endereço, notas e site descobertos vão para o contato do app (só preenche o que estiver vazio lá). */
function enriquecerLeadsApp_() {
  var aba = planilha_().getSheetByName(ABA), L = lerAba_(aba), hoje = diaBR_(new Date()), lote = [];
  L.linhas.forEach(function (l) {
    if (!String(l['ID'] || '').trim() || !String(l['Empresa'] || '').trim()) return;
    if (String(l['Data da captura (auditoria)'] || '').trim() !== hoje || statusFinal_(String(l['Status'] || '').trim())) return;
    lote.push(leadParaApp_(l, hoje));
  });
  for (var j = 0; j < lote.length; j += 100) {
    var res = UrlFetchApp.fetch(URL_IMPORTAR, { method: 'post', contentType: 'application/json', headers: { 'X-Sync-Key': chave_() }, payload: JSON.stringify({ leads: lote.slice(j, j + 100) }), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('AbertoCore respondeu ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
    Logger.log(res.getContentText());
  }
  return lote.length;
}

/** Leads novos (Status Novo / Novo (EUA)) -> AbertoCore, já na Prospecção com score, oportunidade e demais dados. Cada lead vai uma vez (coluna "Enviado ao AbertoCore em"). */
var COL_ENVIADO_APP_ = 'Enviado ao AbertoCore em';
var MAPA_LEAD_APP_ = { contato: 'Contato (pessoa)', ramo: 'Ramo', servicoProduto: 'Serviço/produto', whatsapp: 'WhatsApp', telefone: 'Telefone', email: 'E-mail', insta: 'Instagram', site: 'Site', endereco: 'Endereço', bairro: 'Bairro', cidade: 'Cidade', uf: 'UF', pais: 'País', notaGoogle: 'Nota Google', avalGoogle: 'Avaliações Google', seguidores: 'Seguidores Instagram', fonte: 'Fonte', score: 'Score (0-10)', servicos: 'Serviços indicados', oportunidade: 'Oportunidade', capturado: 'Cadastrado em' };
function enviarLeadsNovos_(seco) {
  var aba = planilha_().getSheetByName(ABA);
  if (!seco) garanteColuna_(aba, COL_ENVIADO_APP_);
  var L = lerAba_(aba), hoje = diaBR_(new Date());
  var pend = [];
  L.linhas.forEach(function (l) {
    var st = String(l['Status'] || '').trim();
    // Contatado sem resposta também vai (uma vez): é o lead já abordado cuja conversa ficou sem nome no app ("Instagram 1234"); com os dados dele o app consegue parear
    var abordado = st === 'Contatado' && !String(l['Respondeu em'] || '').trim() && !String(l['Motivo de perda'] || '').trim();
    // Sem resposta, Interessado e Respondeu vão como "histórico": ficam em Arquivados só para o app reconhecer conversas soltas ("Instagram 1234") e guardar o que a planilha sabe
    var historico = st === STATUS_SEM_RESPOSTA || st === 'Interessado' || st === 'Respondeu';
    if (!String(l['ID'] || '').trim() || (st !== 'Novo' && st !== 'Novo (EUA)' && !abordado && !historico)) return;
    if (!String(l['Empresa'] || '').trim() || String(l[COL_ENVIADO_APP_] || '').trim()) return;
    if ((st === 'Novo (EUA)' || (abordado && String(l['Conta de envio'] || '').indexOf('jrfinetattoo') >= 0)) && !historico && !String(l['Instagram'] || '').trim()) return; // EUA: o primeiro contato é pelo Instagram, então sem @ o lead espera até alguém achar o perfil
    var o = leadParaApp_(l, hoje); o._linha = l._linha; if (historico) o.historico = true; pend.push(o);
  });
  if (!pend.length) return 0;
  if (seco) { Logger.log('[teste] ' + pend.length + ' lead(s) novo(s) iriam para o AbertoCore'); return pend.length; }
  var cab = aba.getRange(1, 1, 1, aba.getLastColumn()).getDisplayValues()[0], col = cab.indexOf(COL_ENVIADO_APP_) + 1;
  for (var j = 0; j < pend.length; j += 100) {
    var lote = pend.slice(j, j + 100);
    var res = UrlFetchApp.fetch(URL_IMPORTAR, {
      method: 'post', contentType: 'application/json', headers: { 'X-Sync-Key': chave_() },
      payload: JSON.stringify({ leads: lote.map(function (x) { var o = {}; for (var k in x) if (k !== '_linha') o[k] = x[k]; return o; }) }), muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) throw new Error('AbertoCore respondeu ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
    Logger.log(res.getContentText());
    lote.forEach(function (x) { var c = aba.getRange(x._linha, col); c.setNumberFormat('@'); c.setValue(hoje); });
  }
  return pend.length;
}

/** Fila do dia (aba Fila do dia, texto de copiar e colar) -> Prospecção do AbertoCore, para contatos que já existem lá. Só as linhas de hoje, ainda não enviadas. */
var URL_FILA = 'https://api.abertodigital.com/api/abertocore/leads-fila';
function enviarFilaAoApp_(seco) {
  var fila = planilha_().getSheetByName(ABA_FILA); if (!fila) return 0;
  var F = lerAba_(fila), hoje = diaBR_(Date.now()), itens = [];
  F.linhas.forEach(function (f) {
    if (String(f['Data da fila'] || '').trim() !== hoje || String(f['Enviado?']).toUpperCase() === 'TRUE') return;
    var txt = String(f['Mensagem (copiar e colar)'] || '').trim();
    if (!txt || /^N[ÃA]O ENVIAR/i.test(txt) || !String(f['Empresa'] || '').trim()) return;
    itens.push({ empresa: String(f['Empresa']).trim(), ig: String(f['Instagram'] || '').trim(), tipo: String(f['Tipo'] || '').trim(), txt: txt });
  });
  if (seco) { Logger.log('[teste] ' + itens.length + ' texto(s) da Fila de hoje iriam para a Prospecção do AbertoCore'); return itens.length; }
  for (var j = 0; j < itens.length; j += 100) {
    var res = UrlFetchApp.fetch(URL_FILA, { method: 'post', contentType: 'application/json', headers: { 'X-Sync-Key': chave_() }, payload: JSON.stringify({ itens: itens.slice(j, j + 100) }), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('AbertoCore respondeu ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
    Logger.log(res.getContentText());
  }
  return itens.length;
}
/** Manual: manda agora a Fila de hoje para a Prospecção do AbertoCore. */
function enviarFilaHoje() { return enviarFilaAoApp_(false); }

/** 1) Situação das conversas do AbertoCore -> aba Leads. */

/**
 * Leads que nasceram no AbertoCore (ex.: Buscar leads) e pediram a auditoria não têm linha na planilha, então a Tarefa 2 não os vê.
 * Devolve as linhas novas (objetos {coluna: valor}) para os contatos com auditoria pedida que não batem com nenhum lead da planilha.
 * leads: linhas atuais; contatos: o que o AbertoCore devolveu; hoje: AAAA-MM-DD.
 */
function linhasNovasDoApp_(leads, contatos, hoje) {
  var idx = indiceLeads_(leads), maior = 0, novas = [], vistos = {};
  leads.forEach(function (l) { var m = String(l['ID'] || '').match(/^L(\d+)$/); if (m) maior = Math.max(maior, Number(m[1])); });
  contatos.forEach(function (c) {
    if (!c.auditoriaPedida) return;
    var t = tel_(c.tel), g = ig_(c.usuario), n1 = nome_(c.negocio), n2 = nome_(c.nome);
    // qualquer chave já presente na planilha (mesmo repetida) = o lead existe: não cria linha duplicada
    if ((t && idx.tel[t] !== undefined) || (g && idx.ig[g] !== undefined) || (n1 && idx.nome[n1] !== undefined) || (n2 && idx.nome[n2] !== undefined)) return;
    var chave = t || g || n1 || n2; if (!chave || vistos[chave]) return; vistos[chave] = true;
    var empresa = String(c.negocio || c.nome || '').trim(); if (!empresa) return;
    var ld = c.lead || {};
    maior++;
    var o = { 'ID': 'L' + ('000' + maior).slice(-3), 'Empresa': empresa, 'WhatsApp': c.tel || '', 'Instagram': c.usuario || ld.insta || '', 'Ramo': ld.ramo || '',
      'Endereço': ld.endereco || '', 'Bairro': ld.bairro || '', 'Cidade': ld.cidade || '', 'UF': ld.uf || '', 'País': ld.pais || '', 'Site': ld.site || '',
      'Fonte': 'AbertoCore (lead criado no app)', 'Cadastrado em': hoje, 'Status': 'Interessado', 'Observações': 'Criado a partir do AbertoCore: auditoria pedida pelo lead.' };
    o[COL_ENVIADO_APP_] = hoje; // já está no app: não reenviar
    novas.push(o);
  });
  return novas;
}

/** Acrescenta no fim da aba Leads as linhas novas (só as colunas que existem). Devolve quantas. */
function acrescentaLinhas_(aba, novas, seco) {
  if (!novas.length) return 0;
  if (seco) { novas.forEach(function (o) { Logger.log('[teste] criaria a linha ' + o['ID'] + ' · ' + o['Empresa']); }); return novas.length; }
  var cab = aba.getRange(1, 1, 1, aba.getLastColumn()).getDisplayValues()[0], ini = aba.getLastRow() + 1;
  var vals = novas.map(function (o) { return cab.map(function (n) { return o[n] === undefined ? '' : o[n]; }); });
  var rng = aba.getRange(ini, 1, vals.length, cab.length);
  rng.setNumberFormat('@'); rng.setValues(vals);
  return novas.length;
}

function puxarStatus_(seco) {
  var res = UrlFetchApp.fetch(URL_STATUS, { method: 'get', headers: { 'X-Sync-Key': chave_() }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('AbertoCore respondeu ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  var contatos = JSON.parse(res.getContentText()).contatos || [];
  var ss = planilha_(), aba = ss.getSheetByName(ABA);
  if (!seco) { garanteColuna_(aba, 'Resumo da conversa'); garanteColuna_(aba, 'Assumido em'); garanteColuna_(aba, 'Mensagens enviadas'); garanteColuna_(aba, 'Últimas mensagens'); garanteColuna_(aba, 'Último contato'); garanteColuna_(aba, 'Auditoria pedida em'); }
  var L = lerAba_(aba);
  try { // lead que nasceu no app e pediu auditoria ganha linha na planilha, para a Tarefa 2 capturar
    var criadas = acrescentaLinhas_(aba, linhasNovasDoApp_(L.linhas, contatos, diaBR_(Date.now())), seco);
    if (criadas && !seco) L = lerAba_(aba);
    if (criadas) Logger.log('Linhas criadas para leads do AbertoCore: ' + criadas);
  } catch (e) { Logger.log('Linhas dos leads do app não criadas: ' + e.message); } // não derruba a rotina
  ['ID', 'Empresa', 'Status', 'Último contato', 'Data 1º contato', 'Score (0-10)', 'Motivo de perda', 'Última mensagem do lead', 'Follow-up 1 (dia 3)'].forEach(function (n) { if (L.h[n] === undefined) throw new Error('Coluna não encontrada: ' + n); });
  // variante do texto usada ontem (aba Fila do dia): coluna H, só das aberturas
  var variante = {}, fila = ss.getSheetByName(ABA_FILA);
  if (fila) {
    var F = lerAba_(fila);
    F.linhas.forEach(function (f) { if (/novo/i.test(f['Tipo']) && f['ID'] && f['Texto']) variante[f['ID']] = f['Texto']; });
    // Resultado e resposta coladas à mão na fila ainda valem
    var extras = [];
    var idxL = {}; L.linhas.forEach(function (l, i) { idxL[l['ID']] = i; });
    F.linhas.forEach(function (f) {
      var i = idxL[f['ID']]; if (i === undefined) return;
      var MAP_RES = { 'Interessado': 'Interessado', 'Respondeu': 'Respondeu', 'Reunião marcada': 'Reunião marcada', 'Virou cliente': 'Cliente', 'Pediu para parar': 'Não contatar', 'Não é o perfil': 'Não contatar' };
      var novoSt = MAP_RES[String(f['Resultado'] || '').trim()], stAtual = String(L.linhas[i]['Status'] || '').trim();
      if (novoSt && !statusFinal_(stAtual) && ((STATUS_RANK[novoSt] || 0) > (STATUS_RANK[stAtual] || 0) || novoSt === 'Não contatar')) {
        extras.push({ i: i, col: 'Status', val: novoSt }); L.linhas[i]['Status'] = novoSt;
        if (novoSt === 'Não contatar' && !String(L.linhas[i]['Motivo de perda'] || '').trim()) { extras.push({ i: i, col: 'Motivo de perda', val: f['Resultado'] }); L.linhas[i]['Motivo de perda'] = f['Resultado']; }
      }
      var rl = f['Resposta do lead (cole aqui)'];
      if (rl && !String(L.linhas[i]['Última mensagem do lead'] || '').trim()) { extras.push({ i: i, col: 'Última mensagem do lead', val: rl }); L.linhas[i]['Última mensagem do lead'] = rl; }
    });
    gravaCelulas_(aba, L.h, L.linhas, extras, seco);
  }
  var r = atualizacoes_(L.linhas, contatos, variante, diaBR_(Date.now()));
  var n = gravaCelulas_(aba, L.h, L.linhas, r.ups, seco);
  Logger.log('puxarStatus: ' + contatos.length + ' conversas, ' + r.ups.length + ' mudanças' + (seco ? ' (teste, nada gravado)' : ' gravadas: ' + n) + ', ' + r.semLead + ' conversas sem lead na planilha');
  return r;
}

/** 2) Painel: números do dia para a tarefa do Claude decidir. */
function painel_(seco) {
  var ss = planilha_(), L = lerAba_(ss.getSheetByName(ABA)), hoje = diaBR_(Date.now());
  var sel = selecionaFila_(L.linhas, hoje);
  var contatados = 0, resp = 0, interessados = 0, comAud = 0, velhas = 0, semAudNaFila = 0;
  L.linhas.forEach(function (l) {
    if (String(l['Data 1º contato']).trim()) contatados++;
    if (String(l['Respondeu em']).trim()) resp++;
    if (['Interessado', 'Reunião marcada'].indexOf(String(l['Status']).trim()) >= 0) interessados++;
    var d = String(l['Data da captura (auditoria)'] || '').trim();
    if (d) { comAud++; if (ehData_(d) && diasDesde_(d, hoje) > DIAS_AUDITORIA_VELHA) velhas++; }
  });
  [].concat(sel.novosAruja, sel.novosEua, sel.assumir).forEach(function (it) { if (!String(L.linhas[it.i]['Data da captura (auditoria)'] || '').trim()) semAudNaFila++; });
  var linhas = [
    ['Painel do dia', 'Atualizado em ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm')],
    ['', ''],
    ['Estoque de novos em Arujá (Instagram, nunca contatados)', sel.estoqueAruja],
    ['Varrer Arujá hoje? (abaixo de ' + ESTOQUE_MIN_ARUJA + ' no estoque ou sem fechar a meta de ' + LIM_NOVOS_ARUJA + ' novos na fila; hoje na fila: ' + sel.novosAruja.length + ', faltam ' + Math.max(0, LIM_NOVOS_ARUJA - sel.novosAruja.length) + ')', (sel.estoqueAruja < ESTOQUE_MIN_ARUJA || sel.novosAruja.length < LIM_NOVOS_ARUJA) ? 'SIM' : 'NÃO'],
    ['Estoque de novos nos EUA', sel.estoqueEua],
    ['Varrer EUA hoje? (abaixo de ' + ESTOQUE_MIN_EUA + ' no estoque ou sem fechar a meta de ' + LIM_NOVOS_EUA + ' novos na fila; hoje na fila: ' + sel.novosEua.length + ', faltam ' + Math.max(0, LIM_NOVOS_EUA - sel.novosEua.length) + ')', (sel.estoqueEua < ESTOQUE_MIN_EUA || sel.novosEua.length < LIM_NOVOS_EUA) ? 'SIM' : 'NÃO'],
    ['Follow-ups elegíveis hoje (a fila leva os ' + LIM_FOLLOWUPS_ARUJA + ' de Arujá e ' + LIM_FOLLOWUPS_EUA + ' dos EUA mais atrasados)', sel.followupsElegiveis],
    ['Contatados SEM "Data 1º contato" (preencha para gerar os follow-ups)', sel.semData],
    ['Para você assumir (interessados)', sel.assumir.length],
    ['Contatados no total', contatados],
    ['Responderam', resp],
    ['Interessados ou reunião', interessados],
    ['Leads com auditoria capturada', comAud],
    ['Auditorias com mais de ' + DIAS_AUDITORIA_VELHA + ' dias (recapturar)', velhas],
    ['Na fila de hoje sem auditoria capturada', semAudNaFila],
    ['Feriado nacional hoje?', feriadoNacional_(hoje) ? 'SIM' : 'NÃO'],
    ['', ''],
    [ROT_CAPT, ''],
    [ROT_ENV, '']
  ];
  if (seco) { Logger.log('[teste] painel: ' + JSON.stringify(linhas)); return sel; }
  var aba = ss.getSheetByName(ABA_PAINEL) || ss.insertSheet(ABA_PAINEL);
  aba.clearContents();
  aba.getRange(1, 1, linhas.length, 2).setValues(linhas);
  aba.getRange(1, 1).setFontWeight('bold');
  aba.getRange(linhas.length - 1, 2, 2, 1).setNumberFormat('@'); // texto puro: AAAA-MM-DD HH:MM não vira data
  aba.setColumnWidth(1, 430);
  return sel;
}


/**
 * "Enviado?" marcado na Fila do dia = você enviou (mesmo pelo celular, sem a conversa casar no AbertoCore).
 * Registra na aba Leads: Assumir -> "Assumido em"; Novo -> Contatado + Data 1º contato; Follow-up n -> data do follow-up.
 */
function registraEnviados_(L, F, seco) {
  var aba = planilha_().getSheetByName(ABA), porId = {}, ups = [], n = 0;
  if (!seco && L.h['Mensagens enviadas'] === undefined) { garanteColuna_(aba, 'Mensagens enviadas'); L = lerAba_(aba); }
  if (L.h['Assumido em'] === undefined) { if (seco) Logger.log('[teste] falta a coluna "Assumido em" na aba Leads'); else { garanteColuna_(aba, 'Assumido em'); L = lerAba_(aba); } }
  L.linhas.forEach(function (l) { porId[String(l['ID'])] = l; });
  F.linhas.forEach(function (f) {
    if (String(f['Enviado?']).toUpperCase() !== 'TRUE') return;
    var l = porId[String(f['ID'])]; if (!l) return;
    var dia = String(f['Data da fila'] || '').trim(), tipo = String(f['Tipo'] || '');
    if (!ehData_(dia)) return;
    function poe(col, val) { if (L.h[col] !== undefined && val && String(l[col] || '').trim() !== String(val)) { ups.push({ i: l._linha - 2, col: col, val: val }); l[col] = val; } }
    function poeVazio(col, val) { if (!String(l[col] || '').trim()) poe(col, val); }
    // guarda o que foi enviado (coluna G da Fila, que é apagada todo dia) em "Mensagens enviadas", mantendo os últimos ~1800 caracteres
    var gtxt = String(f['Mensagem (copiar e colar)'] || '').replace(/\s+/g, ' ').trim();
    if (L.h['Mensagens enviadas'] !== undefined && gtxt && gtxt !== 'NÃO ENVIAR') {
      var atualM = String(l['Mensagens enviadas'] || ''), reg = dia.slice(8, 10) + '/' + dia.slice(5, 7) + ' ' + tipo.replace(/^EUA – /, '') + ': ' + gtxt.slice(0, 320);
      if (atualM.indexOf(dia.slice(8, 10) + '/' + dia.slice(5, 7) + ' ' + tipo.replace(/^EUA – /, '') + ': ' + gtxt.slice(0, 40)) < 0) poe('Mensagens enviadas', (atualM ? atualM + ' | ' : '') + reg);
      if (String(l['Mensagens enviadas'] || '').length > 1800) { var cortada = String(l['Mensagens enviadas']).slice(-1800); poe('Mensagens enviadas', cortada.slice(cortada.indexOf(' | ') >= 0 ? cortada.indexOf(' | ') + 3 : 0)); }
    }
    poe('Último contato', dia > String(l['Último contato'] || '') ? dia : '');
    if (/Assumir/.test(tipo)) poe('Assumido em', dia);
    else if (/Novo/.test(tipo)) {
      poeVazio('Data 1º contato', dia); poeVazio('Canal', 'Instagram'); poeVazio('Texto (variante)', String(f['Texto'] || '').trim() === 'livre' ? '' : String(f['Texto'] || '').trim());
      if (['Novo', 'Novo (EUA)'].indexOf(String(l['Status'])) >= 0) poe('Status', 'Contatado');
    } else if (/Follow-up/.test(tipo)) {
      var col = ['Follow-up 1 (dia 3)', 'Follow-up 2 (dia 7)', 'Follow-up 3 (dia 14)'][parseInt(tipo.replace(/\D/g, ''), 10) - 1];
      if (col) poeVazio(col, dia);
    }
  });
  n = gravaCelulas_(aba, L.h, L.linhas, ups, seco);
  Logger.log('registraEnviados: ' + ups.length + ' campos a partir do "Enviado?" da Fila (' + n + ' gravados).');
  return L;
}

/** 3) Fila do dia sem texto: Assumir, follow-ups e novos, com horários e links. */
function montarFila_(seco, forcar) {
  var ss = planilha_(), hoje = diaBR_(Date.now()), aba = ss.getSheetByName(ABA), L = lerAba_(aba), fila = ss.getSheetByName(ABA_FILA);
  var F = lerAba_(fila);
  var jaTemTexto = F.linhas.some(function (f) { return f['Data da fila'] === hoje && String(f['Mensagem (copiar e colar)']).trim(); });
  if (jaTemTexto && !forcar) { Logger.log('montarFila: a fila de hoje já tem mensagens escritas; nada foi alterado.'); return; }
  L = registraEnviados_(L, F, seco);
  var sel = selecionaFila_(L.linhas, hoje), feriado = feriadoNacional_(hoje), linhas = L.linhas;
  function usuario(l, eua) {
    if (eua) { var m = String(l['Contato (pessoa)'] || '').match(/@([A-Za-z0-9_.]+)/); if (m) return m[1]; }
    return ig_(l['Instagram']);
  }
  function linhaFila(l, eua, hora, tipo, nota, res, ultima) {
    var u = usuario(l, eua);
    return [hora, (eua ? 'EUA – ' : '') + tipo, l['ID'], l['Empresa'], u ? '@' + u : '', u ? 'https://ig.me/m/' + u : '', '', '', false, res || '', ultima || '', nota || '', hoje];
  }
  var rows = [];
  sel.assumir.forEach(function (it) {
    var l = linhas[it.i];
    rows.push(linhaFila(l, it.eua, 'Hoje', 'Assumir', 'Preencher o próximo passo (ver Argumentos Ativos).', l['Status'], l['Última mensagem do lead']));
  });
  // Arujá: follow-ups primeiro, depois os novos
  var aruja = [].concat(sel.followups.filter(function (x) { return !x.eua; }).map(function (x) { return { it: x, tipo: 'Follow-up ' + x.n }; }),
    sel.novosAruja.map(function (x) { return { it: x, tipo: 'Novo' }; }));
  if (feriado) rows.push(['Hoje', 'Aviso', '', 'Feriado nacional: sem fila de Arujá hoje.', '', '', '', '', false, '', '', '', hoje]);
  else {
    var h = horarios_(aruja.length, 9 * 60, 18 * 60);
    aruja.forEach(function (x, k) {
      var l = linhas[x.it.i], bio = /bio ainda n[aã]o conferida/i.test(l['Observações']) ? 'Conferir a bio antes de enviar.' : '';
      rows.push(linhaFila(l, false, hhmm_(h[k]), x.tipo, bio));
    });
  }
  // EUA (horário da Flórida)
  var eua = [].concat(sel.followups.filter(function (x) { return x.eua; }).map(function (x) { return { it: x, tipo: 'Follow-up ' + x.n }; }),
    sel.novosEua.map(function (x) { return { it: x, tipo: 'Novo' }; }));
  var he = horarios_(eua.length, 10 * 60, 19 * 60);
  eua.forEach(function (x, k) {
    var l = linhas[x.it.i], u = usuario(l, true), neg = ig_(l['Instagram']);
    rows.push(linhaFila(l, true, hhmm_(he[k]) + ' (FL)', x.tipo, 'Enviar pelo @jrfinetattoo' + (u && neg && u !== neg ? ' na conversa com @' + u : '')));
  });
  // quem terminou os 3 follow-ups sem resposta
  var enc = sel.encerrar.map(function (it) { return { i: it.i, col: 'Status', val: STATUS_SEM_RESPOSTA }; });
  if (seco) { Logger.log('[teste] fila: ' + rows.length + ' linhas (' + sel.assumir.length + ' assumir, ' + aruja.length + ' Arujá, ' + eua.length + ' EUA); encerrar ' + enc.length); rows.slice(0, 40).forEach(function (r) { Logger.log(r.slice(0, 5).join(' | ') + ' | ' + r[11]); }); gravaCelulas_(aba, L.h, L.linhas, enc, true); return; }
  gravaCelulas_(aba, L.h, L.linhas, enc, false);
  var ultima = Math.max(fila.getLastRow(), 2);
  fila.getRange(2, 1, ultima - 1, 13).clearContent();
  if (rows.length) {
    fila.getRange(2, 1, rows.length, 13).setValues(rows);
    // link "Abrir DM" como texto com link (a fórmula HYPERLINK dava #ERROR! por causa do idioma da planilha)
    fila.getRange(2, 6, rows.length, 1).setRichTextValues(rows.map(function (r) {
      var b = SpreadsheetApp.newRichTextValue();
      return [/^https:\/\//.test(r[5]) ? b.setText('Abrir DM').setLinkUrl(r[5]).build() : b.setText('').build()];
    }));
    fila.getRange(2, 9, rows.length, 1).insertCheckboxes();
    fila.getRange(2, 9, rows.length, 1).setValue(false);
    fila.getRange(2, 13, rows.length, 1).setNumberFormat('@').setValues(rows.map(function () { return [hoje]; }));
    fila.getRange(2, 1, rows.length, 1).setNumberFormat('@').setValues(rows.map(function (r) { return [r[0]]; }));
  }
  Logger.log('montarFila: ' + rows.length + ' linhas (' + sel.assumir.length + ' assumir, ' + aruja.length + ' Arujá, ' + eua.length + ' EUA).');
}

/** 4) Sexta: pausa abertura com taxa menor que a metade da melhor (15+ envios). */
function ajustaTextos_(seco) {
  var ss = planilha_(), aba = ss.getSheetByName(ABA_TEXTOS), T = lerAba_(aba), hoje = diaBR_(Date.now());
  var base = T.linhas.filter(function (t) { return t['Tipo'] === 'Abertura' && ['Ativo', 'Teste'].indexOf(t['Status']) >= 0 && numero_(t['Enviados']) >= 15; });
  base.forEach(function (t) { t._taxa = numero_(t['Respostas']) / numero_(t['Enviados']); });
  if (base.length < 2) { Logger.log('ajustaTextos: poucos textos com 15+ envios.'); return; }
  var melhor = base.reduce(function (m, t) { return Math.max(m, t._taxa); }, 0);
  base.forEach(function (t) {
    if (t._taxa >= melhor / 2) return;
    var msg = 'Texto ' + t['ID'] + ' pausado: taxa ' + Math.round(t._taxa * 100) + '% em ' + t['Enviados'] + ' envios, menos da metade da melhor (' + Math.round(melhor * 100) + '%).';
    if (seco) { Logger.log('[teste] ' + msg); return; }
    aba.getRange(t._linha, T.h['Status'] + 1).setValue('Pausado');
    planilha_().getSheetByName(ABA_APRENDIZADOS).appendRow(['Aprendizado', '', 'Registrado', msg, 'Texto com resposta bem abaixo da melhor sai da rotação.', t['ID'] + ' para Pausado (automático)', '', '', '', '', hoje, 'Script']);
  });
}

/** Resumo semanal (sexta): funil e melhores textos/horários, na aba Painel. */
function resumoSemanal_(seco) {
  var ss = planilha_(), r = ss.getSheetByName(ABA_RESULTADOS);
  if (!r) return;
  var v = r.getRange(1, 1, Math.min(r.getLastRow(), 120), 3).getDisplayValues(), funil = [], secao = '', melhor = {};
  v.forEach(function (x) {
    if (x[0] === 'Por texto de abertura') secao = 'texto'; else if (x[0] === 'Por horário do envio') secao = 'hora';
    else if (x[0] === 'Texto' || x[0] === 'Hora' || !x[0]) { if (!x[0] && secao) secao = secao + '_fim'; }
    else if (!secao) funil.push([x[0], x[1]]);
    else if (secao === 'texto' || secao === 'hora') {
      var en = numero_(x[1]), rs = numero_(x[2]);
      if (en >= 10 && (!melhor[secao] || rs / en > melhor[secao].t)) melhor[secao] = { n: x[0], t: rs / en };
    }
  });
  var linhas = [['Resumo semanal', Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd')]].concat(funil.slice(1));
  if (melhor.texto) linhas.push(['Melhor texto (10+ envios)', melhor.texto.n + ' · ' + Math.round(melhor.texto.t * 100) + '%']);
  if (melhor.hora) linhas.push(['Melhor horário (10+ envios)', melhor.hora.n + ' · ' + Math.round(melhor.hora.t * 100) + '%']);
  if (seco) { Logger.log('[teste] resumo semanal: ' + JSON.stringify(linhas)); return; }
  var aba = ss.getSheetByName(ABA_PAINEL) || ss.insertSheet(ABA_PAINEL);
  aba.getRange(20, 1, linhas.length, 2).setValues(linhas);
  aba.getRange(20, 1).setFontWeight('bold');
}

/* ================= pontos de entrada ================= */

/** Gatilho das 8h (Brasília). */
function rotinaDiaria() {
  checaLayout_();
  try { aplicaEdicoes_(false); } catch (e) { Logger.log('Edições não aplicadas: ' + e.message); } // não derruba a rotina
  try { enviarLeadsNovos_(false); } catch (e) { Logger.log('Leads novos não enviados ao AbertoCore: ' + e.message); } // não derruba a rotina
  puxarStatus_(false);
  painel_(false);
  montarFila_(false, false);
  try { enviarFilaAoApp_(false); } catch (e) { Logger.log('Fila não enviada ao AbertoCore: ' + e.message); } // não derruba a rotina
  if (Number(Utilities.formatDate(new Date(), TZ, 'u')) === 5) { ajustaTextos_(false); resumoSemanal_(false); } // sexta
}

/** Teste: mostra no registro de execução o que a rotina faria, sem gravar nada. */
function rodarTeste() {
  checaLayout_();
  try { aplicaEdicoes_(true); } catch (e) { Logger.log('Edições: ' + e.message); }
  try { enviarLeadsNovos_(true); } catch (e) { Logger.log('Leads novos: ' + e.message); }
  puxarStatus_(true);
  painel_(true);
  montarFila_(true, true);
  try { enviarFilaAoApp_(true); } catch (e) { Logger.log('Fila: ' + e.message); }
  ajustaTextos_(true);
  resumoSemanal_(true);
}

/** Valor da linha do Painel cujo rótulo começa com `rot` (texto exibido) e a linha dela. */
function painelCelula_(rot) {
  var aba = planilha_().getSheetByName(ABA_PAINEL);
  if (!aba) return { aba: null, linha: 0, valor: '' };
  var v = aba.getDataRange().getDisplayValues(), pref = rot.slice(0, 20);
  for (var i = 0; i < v.length; i++) if (String(v[i][0]).indexOf(pref) === 0) return { aba: aba, linha: i + 1, valor: String(v[i][1] || '').trim() };
  return { aba: aba, linha: 0, valor: '' };
}

/**
 * Gatilho a cada 30 min (Brasília), das 10h às 18h: envia as auditorias só quando a tarefa do Claude
 * gravou a conclusão da captura de hoje no Painel. Reenvia se ela confirmar de novo depois do envio.
 * Sem confirmação, envia mesmo assim a partir das HORA_LIMITE_ENVIO (e avisa no Painel).
 */
function enviarSeConfirmado() {
  var agora = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'), hoje = agora.slice(0, 10), hora = Number(agora.slice(11, 13));
  if (hora < 10 || hora > 18) return;
  var capt = painelCelula_(ROT_CAPT), env = painelCelula_(ROT_ENV);
  if (!capt.linha || !env.linha) return; // Painel ainda não foi montado hoje (rotina das 8h)
  // a marca vale se estiver no Painel OU na aba "Controle das tarefas" (B3 = Tarefa 2, captura + bios)
  var ctrl = '';
  try { var aC = planilha_().getSheetByName('Controle') || planilha_().getSheetByName('Controle das tarefas'); if (aC) ctrl = String(aC.getRange('B3').getDisplayValue() || '').trim(); } catch (e) { ctrl = ''; }
  if (ctrl.slice(0, 10) === hoje && ctrl > capt.valor) capt.valor = ctrl;
  var confirmou = capt.valor.slice(0, 10) === hoje;
  var jaEnviou = env.valor.slice(0, 10) === hoje;
  var novaConfirmacao = confirmou && jaEnviou && capt.valor.slice(0, 16) > env.valor.slice(0, 16);
  if (jaEnviou && !novaConfirmacao) return;
  if (!confirmou && hora < HORA_LIMITE_ENVIO) return; // espera a tarefa do Claude terminar
  enviarAuditorias();
  env.aba.getRange(env.linha, 2).setValue(agora + (confirmou ? '' : ' (sem confirmação do Claude)'));
}

/** Envia ao AbertoCore as auditorias capturadas (manual, ou chamada por enviarSeConfirmado). */
function enviarAuditorias() {
  try { aplicaEdicoes_(false); } catch (e) { Logger.log('Edições não aplicadas: ' + e.message); } // edições feitas na auditoria entram na planilha antes de enviar
  var chave = chave_();
  var fol = planilha_().getSheetByName(ABA);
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
  try { enriquecerLeadsApp_(); } catch (e) { Logger.log('Enriquecimento do app não enviado: ' + e.message); }
}

/** Rode uma vez para criar os disparos: 8h rotina diária e, a cada 30 min, a checagem de envio (age só das 10h às 18h). */
/** Gatilho das 19h: atualiza o resumo da conversa e os envios a partir do AbertoCore (sem montar a fila). */
function atualizaResumos() { puxarStatus_(false); }

function criarDisparoDiario() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['enviarAuditorias', 'enviarSeConfirmado', 'rotinaDiaria', 'atualizaResumos', 'rotinaNoite', 'rotinaEnvio'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('rotinaDiaria').timeBased().inTimezone(TZ).everyDays(1).atHour(8).create();
  ScriptApp.newTrigger('atualizaResumos').timeBased().inTimezone(TZ).everyDays(1).atHour(19).create();
  ScriptApp.newTrigger('enviarSeConfirmado').timeBased().inTimezone(TZ).everyMinutes(30).create();
  ScriptApp.newTrigger('rotinaEnvio').timeBased().inTimezone(TZ).everyDays(1).atHour(14).nearMinute(30).create();
}

/** 14h30: depois da varredura (10h30) e da captura da auditoria (12h), manda os leads e o que foi descoberto ao AbertoCore; às 22h o servidor deixa as mensagens prontas para o dia seguinte. */
function rotinaEnvio() {
  checaLayout_();
  try { aplicaEdicoes_(false); } catch (e) { Logger.log('Edições não aplicadas: ' + e.message); }
  try { enviarLeadsNovos_(false); } catch (e) { Logger.log('Leads novos não enviados ao AbertoCore: ' + e.message); }
  try { enviarAuditorias(); } catch (e) { Logger.log('Auditorias não enviadas: ' + e.message); }
  try { enviarFilaAoApp_(false); } catch (e) { Logger.log('Fila não enviada ao AbertoCore: ' + e.message); }
}

/** Rode uma vez para consertar a coluna F da Fila de hoje sem apagar as mensagens (G e H): refaz o link "Abrir DM" a partir do @ da coluna E. */
function corrigirLinksFila() {
  var fila = planilha_().getSheetByName(ABA_FILA), n = fila.getLastRow() - 1;
  if (n < 1) return;
  var e = fila.getRange(2, 5, n, 1).getValues();
  fila.getRange(2, 6, n, 1).setRichTextValues(e.map(function (r) {
    var u = String(r[0] || '').replace(/^@/, '').trim(), b = SpreadsheetApp.newRichTextValue();
    return [u ? b.setText('Abrir DM').setLinkUrl('https://ig.me/m/' + u).build() : b.setText('').build()];
  }));
}

/** Diagnóstico (só leitura): conversas do AbertoCore que NÃO casaram com nenhum lead. Rode e leia o registro de execução. */
function diagnosticoSemLead() {
  var res = UrlFetchApp.fetch(URL_STATUS, { method: 'get', headers: { 'X-Sync-Key': chave_() }, muteHttpExceptions: true });
  var contatos = JSON.parse(res.getContentText()).contatos || [];
  var L = lerAba_(planilha_().getSheetByName(ABA)), idx = indiceLeads_(L.linhas), sem = [];
  contatos.forEach(function (c) { if (achaLead_(idx, c) < 0) sem.push(c); });
  Logger.log('conversas: ' + contatos.length + ' · sem lead: ' + sem.length);
  sem.slice(0, 60).forEach(function (c) {
    Logger.log('SEM LEAD | ' + c.nome + ' | ' + c.negocio + ' | @' + c.usuario + ' | tel ' + c.tel + ' | envios ' + (c.envios || []).length + (c.envios && c.envios[0] ? ' 1º ' + diaBR_(c.envios[0]) : ''));
  });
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
