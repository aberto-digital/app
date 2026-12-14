/* AbertoCore: dados de auditoria dos leads (planilha Leads da abertodigital).
   Usado pelo botão "Dados" do card do lead (modal) e pela página de auditoria (preenchimento inicial).
   Só a equipe da abertodigital recebe esses dados do servidor (GET /api/abertocore/leads-auditoria).
   Regra dos 3 estados: vazio = a confirmar (fica fora da nota); "não achei" = procurado e inexistente (vale zero);
   qualquer outro valor = verificado. Os nomes das colunas são os da aba Campos da auditoria da planilha. */
(function(){
  'use strict';

  /* Nomes provisórios dos perfis (a definir com o Julio). Mudar aqui muda no modal e na auditoria. */
  var PERFIS = {
    VITRINE:   {nome:'Vitrine sem porta',        desc:'O Instagram mostra o trabalho, mas quem não segue o perfil não acha. O WhatsApp é a única porta.'},
    PROCURADO: {nome:'Procurado, mas escondido', desc:'O negócio já é procurado e bem avaliado, mas falta uma casa própria na internet.'},
    ALUGADA:   {nome:'Casa alugada',             desc:'Os clientes chegam por plataformas de terceiros, e não por um canal do próprio negócio.'},
    INVISIVEL: {nome:'Invisível',                desc:'Hoje quem procura esse serviço no Google não encontra o negócio.'}
  };

  /* Grupos mostrados no modal */
  var GRUPOS = [
    {t:'Quem é', ic:'lead', c:['Contato (pessoa)','Ramo','Serviço/produto','Endereço','Bairro','Cidade','UF','País','Confiança do dono','Fonte do dono','Formalização','CNPJ (se houver)','Plataforma de terceiros (qual)']},
    {t:'Leitura do lead', ic:'lead', c:['Oportunidade','Serviços indicados','Ângulo','Score (0-10)','Fonte','Cadastrado em']},
    {t:'Captura da auditoria', ic:'status', c:['Data da captura (auditoria)','Perfil no Google (achado)','Link das evidências']},
    {t:'Google', c:['Google verificado','Nota Google','Avaliações Google','Fotos no Google','Responde avaliações','Última avaliação (data)','Novidades no Google (30 dias)','Posição no Maps','Horário e telefone no Google','Categoria e serviços no Google','Serviço elogiado (tema)','Site']},
    {t:'Instagram', c:['Instagram profissional','Seguidores Instagram','Última postagem (data)','Bio completa']},
    {t:'WhatsApp e atendimento', c:['WhatsApp comercial','Catálogo no WhatsApp','Agenda ou pedido online','Identidade visual igual','Tempo de resposta (min)']},
    {t:'Andamento', c:['Status','Último contato','Respondeu em','Motivo de perda','Última mensagem do lead','Observações']}
  ];


  /* Logos simples (SVG inline) para ilustrar os cards */
  var LOGO = {
    google:'<svg viewBox="0 0 24 24" width="22" height="22"><path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9c-.3 1.4-1 2.5-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.5-2.7c-1 .7-2.2 1-3.8 1-2.9 0-5.4-2-6.3-4.6H2.1v2.8C3.9 20.4 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.7 14c-.2-.7-.4-1.3-.4-2s.1-1.4.4-2V7.2H2.1C1.4 8.7 1 10.3 1 12s.4 3.3 1.1 4.8L5.7 14z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.1-3.1C17.5 2.2 15 1 12 1 7.700 1 3.900 3.600 2.100 7.200L5.700 10c.9-2.600 3.400-4.600 6.300-4.600z"/></svg>',
    instagram:'<svg viewBox="0 0 24 24" width="22" height="22"><defs><linearGradient id="igG" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#feda75"/><stop offset=".4" stop-color="#fa7e1e"/><stop offset=".7" stop-color="#d62976"/><stop offset="1" stop-color="#4f5bd5"/></linearGradient></defs><rect x="2" y="2" width="20" height="20" rx="6" fill="url(#igG)"/><circle cx="12" cy="12" r="4.5" fill="none" stroke="#fff" stroke-width="2"/><circle cx="17.3" cy="6.7" r="1.3" fill="#fff"/></svg>',
    whatsapp:'<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="12" r="10.5" fill="#25D366"/><path fill="#fff" d="M12 5.2a6.800 6.800 0 0 0-5.800 10.300L5.200 18.800l3.400-1A6.800 6.800 0 1 0 12 5.200zm3.600 9.600c-.2.500-1 .9-1.400 1-.4 0-.8.200-2.700-.600-2.300-1-3.700-3.300-3.800-3.500-.1-.2-.9-1.200-.9-2.300s.600-1.600.8-1.900c.2-.2.400-.3.600-.3h.4c.1 0 .3 0 .5.400l.700 1.700c.1.100.1.300 0 .400l-.3.400-.3.300c-.1.100-.2.300-.1.500.5.900 1.200 1.600 2.100 2.100.2.100.3.100.5-.1l.7-.8c.1-.2.300-.2.500-.1l1.600.8c.2.100.3.200.3.300 0 .1 0 .6-.2 1.100z"/></svg>',
    site:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#3b82f6" stroke-width="1.8"><circle cx="12" cy="12" r="9.500"/><path d="M2.500 12h19M12 2.500c3 3 3 16.500 0 19M12 2.500c-3 3-3 16.500 0 19"/></svg>',
    core:'<svg viewBox="0 0 24 24" width="22" height="22"><rect x="2" y="2" width="20" height="20" rx="6" fill="#3b82f6"/><path d="M7 17V11a5 5 0 0 1 10 0v6" fill="none" stroke="#fff" stroke-width="2.200" stroke-linecap="round"/></svg>',
    lead:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#8a94a8" stroke-width="1.800"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.500 4-6 8-6s7 1.500 8 6"/></svg>',
    status:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#8a94a8" stroke-width="1.800"><path d="M4 12l5 5L20 6"/></svg>'
  };

  /* Modal em 3 blocos: informações do lead, dores e soluções (o que a auditoria lê e o que entregamos), status do lead e auditoria */
  var BLOCOS = [
    {t:'1 · Informações do lead', cards:[
      {t:'Quem é', ic:'lead', c:['Confiança do dono','Fonte do dono','Formalização','CNPJ (se houver)']},
      {t:'Leitura do lead', ic:'lead', c:['Oportunidade','Serviços indicados','Ângulo','Fonte','Cadastrado em']}
    ]},
    {t:'2 · Dores e soluções', cards:[
      {t:'Como é encontrada', ic:'google', sol:'Perfil de Empresa no Google', c:['Perfil no Google (achado)','Google verificado','Posição no Maps','Categoria e serviços no Google','Horário e telefone no Google','Fotos no Google','Novidades no Google (30 dias)']},
      {t:'Como é vista e confiável', ic:'site', sol:'Site próprio', c:['Site','Identidade visual igual','Nota Google','Avaliações Google','Responde avaliações','Última avaliação (data)','Serviço elogiado (tema)']},
      {t:'Como atende', ic:'whatsapp', sol:'AbertoCore', c:['WhatsApp comercial','Catálogo no WhatsApp','Agenda ou pedido online','Plataforma de terceiros (qual)','Tempo de resposta (min)']},
      {t:'Redes sociais', ic:'instagram', c:['Instagram profissional','Seguidores Instagram','Última postagem (data)','Bio completa']}
    ]},
    {t:'3 · Status do lead e auditoria', cards:[
      {t:'Andamento do lead', ic:'status', c:['Status','Último contato','Respondeu em','Motivo de perda','Última mensagem do lead','Observações']},
      {t:'Captura da auditoria', ic:'status', c:['Data da captura (auditoria)','Link das evidências']}
    ]}
  ];

  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function norm(s){ return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[º°]/g, '').replace(/\s+/g, ' ').trim(); }
  function vazio(v){ return v === undefined || v === null || String(v).trim() === ''; }
  function naoAchei(v){ return /^n(a|ã)o achei$/i.test(String(v || '').trim()); }
  function estado(v){ return vazio(v) ? 'confirmar' : naoAchei(v) ? 'naoachei' : 'verificado'; }

  /* "3,1 mil" -> 3100; "6.986" -> 6986; "4,7" -> 4.7 */
  function num(s){
    if (vazio(s)) return null;
    var t = String(s).toLowerCase().replace(/\s/g, ''), mil = /mil/.test(t);
    t = t.replace(/mil|k/g, '');
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); else t = t.replace(',', '.');
    var n = parseFloat(t);
    if (isNaN(n)) return null;
    return mil ? Math.round(n * 1000) : n;
  }
  function data(s){
    if (vazio(s)) return null;
    var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/) ; if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    m = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    return null;
  }
  function diasEntre(a, b){ return Math.round((b - a) / 864e5); }
  function dataBR(d){ if (!d) return ''; return ('0' + d.getUTCDate()).slice(-2) + '/' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '/' + d.getUTCFullYear(); }

  /* mapa de valor da planilha para a opção do formulário da auditoria; "não achei" vira a pior opção */
  function opc(v, mapa, pior){
    if (vazio(v)) return undefined;
    if (naoAchei(v)) return pior;
    var k = norm(v);
    return mapa[k];
  }
  var SIM = {'sim':'Sim', 'parcial':'Parcial', 'nao':'Não'};

  /* Tempo de resposta a partir da conversa do contato: 1ª mensagem nossa até a 1ª resposta humana.
     Resposta automática não conta. Fora do horário (antes das 8h, depois das 20h, Brasília) conta a partir das 8h seguintes. */
  var AUTO = /(mensagem autom|resposta autom|obrigad[oa] pel[oa] (seu )?contato|recebemos sua mensagem|seja bem[- ]vind|cart[aã]o de contato|esta [eé] uma confirma|no momento n[aã]o (estamos|posso|podemos)|retornaremos|hor[aá]rio de atendimento|estamos ausentes|fora do hor[aá]rio)/i;
  function inicioConta(ts){
    var loc = new Date(ts - 3 * 36e5), h = loc.getUTCHours();
    if (h >= 8 && h < 20) return ts;
    var d = Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate(), 8, 0, 0);
    if (h >= 20) d += 864e5;
    return d + 3 * 36e5;
  }
  function tempoResposta(c){
    var ms = (c && c.msgs) || [], i0 = -1, i;
    for (i = 0; i < ms.length; i++){ if (ms[i].de === 'eq'){ i0 = i; break; } }
    if (i0 < 0) return null;
    var ini = inicioConta(ms[i0].ts);
    for (i = i0 + 1; i < ms.length; i++){
      var m = ms[i];
      if (m.de !== 'cli') continue;
      if (AUTO.test(m.txt || '') || /^📇/.test(m.txt || '')) continue;
      var min = Math.max(0, Math.round((m.ts - ini) / 6e4));
      return {min:min, canal:c.canal || '', de:ms[i0].ts, ate:m.ts};
    }
    if (Date.now() - ms[i0].ts >= 2 * 864e5) return {min:null, naoRespondeu:true, canal:c.canal || '', de:ms[i0].ts};
    return null;
  }
  function baldeTempo(t){
    if (!t) return undefined;
    if (t.naoRespondeu) return 'Não respondeu';
    return t.min <= 15 ? 'Até 15 min' : t.min <= 120 ? 'Até 2 horas' : 'Mais de 2 horas';
  }
  function txtTempo(t){
    if (!t) return '';
    if (t.naoRespondeu) return 'sem resposta em 2 dias úteis';
    var m = t.min;
    return m < 60 ? m + ' min' : m < 1440 ? Math.round(m / 6) / 10 + ' h' : Math.round(m / 144) / 10 + ' dias';
  }

  /* Respostas iniciais do formulário da auditoria (ids dos itens de auditoria/index.html).
     Devolve {r: respostas, avisos: [...]}. Só preenche o que está verificado ou "não achei". */
  function respostas(d, c){
    d = d || {};
    var r = {}, av = [];
    var cap = data(d['Data da captura (auditoria)']) || new Date();
    var pg = norm(d['Perfil no Google (achado)']);
    var semG = pg === 'nao achei';
    if (semG){
      r.g_perfil = 'Não tem'; r.g_busca = 'Não aparece'; r.g_fotos = 0; r.g_categoria = 'Não'; r.g_horario = 'Não'; r.g_posts = 'Não';
      r.nota = 0; r.aval = 0; r.resp = 'Nenhuma'; r.recente = 'Não';
    } else if (pg === 'confirmado'){
      var ver = norm(d['Google verificado']);
      if (ver === 'sim') r.g_perfil = 'Sim, verificado'; else if (ver === 'nao') r.g_perfil = 'Sim, sem verificar';
      var b = opc(d['Posição no Maps'], {'top 3':'Top 3', 'ate o 10':'Até o 10º', 'top 10':'Até o 10º', 'nao aparece':'Não aparece'}, 'Não aparece'); if (b) r.g_busca = b;
      var f = num(d['Fotos no Google']); if (f !== null) r.g_fotos = f; else if (naoAchei(d['Fotos no Google'])) r.g_fotos = 0;
      var ct = opc(d['Categoria e serviços no Google'], SIM, 'Não'); if (ct) r.g_categoria = ct;
      var hr = opc(d['Horário e telefone no Google'], SIM, 'Não'); if (hr) r.g_horario = hr;
      var po = opc(d['Novidades no Google (30 dias)'], {'sim':'Sim', 'nao':'Não'}, 'Não'); if (po) r.g_posts = po;
      var nt = num(d['Nota Google']); if (nt !== null) r.nota = nt;
      var av2 = num(d['Avaliações Google']); if (av2 !== null) r.aval = av2;
      var rs = opc(d['Responde avaliações'], {'todas':'Todas', 'algumas':'Algumas', 'nenhuma':'Nenhuma'}, 'Nenhuma'); if (rs) r.resp = rs;
      var ua = data(d['Última avaliação (data)']); if (ua) r.recente = diasEntre(ua, cap) <= 92 ? 'Sim' : 'Não';
    } else if (pg === 'provavel'){
      av.push('O perfil do Google é só "provável": confirme que é do lead antes de usar os itens do Google.');
    }
    // site
    var st = String(d['Site'] || '').toLowerCase();
    if (naoAchei(d['Site'])) r.site = 'Não';
    else if (!vazio(st)){
      if (/linktr|bio\.link|beacons/.test(st)) r.site = 'Só link de rede social';
      else if (/sem site|só instagram|so instagram|só whatsapp|so whatsapp|wa\.me|fora do ar/.test(st)) r.site = 'Não';
      else if (/[\w-]+\.(com|br|app|net|site|me)/.test(st)) r.site = 'Sim';
    }
    if (r.site === 'Não') r.site_mob = 'Não / sem site';
    // atendimento
    var ag = opc(d['Agenda ou pedido online'], {'sim':'Sim', 'so pelo whatsapp':'Só pelo WhatsApp', 'nao':'Não'}, 'Não'); if (ag) r.agenda = ag;
    var wb = opc(d['WhatsApp comercial'], {'sim':'Sim', 'nao':'Não'}, 'Não'); if (wb) r.wa_bus = wb;
    var ca = opc(d['Catálogo no WhatsApp'], SIM, 'Não'); if (ca) r.catalogo = ca;
    var vi = opc(d['Identidade visual igual'], SIM, 'Não'); if (vi) r.visual = vi;
    // redes
    var ig = opc(d['Instagram profissional'], {'sim':'Sim', 'pessoal':'Pessoal', 'nao':'Não'}, 'Não'); if (ig) r.ig = ig;
    var up = data(d['Última postagem (data)']);
    if (up){ var dd = diasEntre(up, cap); r.ultimo = dd <= 7 ? 'Até 7 dias' : dd <= 30 ? 'Até 30 dias' : 'Mais de 30 dias'; }
    else if (/^nunca/.test(norm(d['Última postagem (data)']))) r.ultimo = 'Nunca postou';
    var bi = opc(d['Bio completa'], SIM, 'Não'); if (bi) r.bio = bi;
    var sg = num(d['Seguidores Instagram']); if (sg !== null) r.seg = sg;
    // tempo de resposta: da conversa do AbertoCore
    var tr = tempoResposta(c), bt = baldeTempo(tr);
    if (bt) r.tempo = bt;
    return {r:r, avisos:av, tempo:tr};
  }

  /* Perfil sugerido (o Julio pode trocar na auditoria) */
  function perfil(r, d){
    d = d || {};
    if (!vazio(d['Plataforma de terceiros (qual)']) && !naoAchei(d['Plataforma de terceiros (qual)'])) return 'ALUGADA';
    var semSite = r.site === 'Não', seg = r.seg || 0, aval = r.aval;
    if (semSite && aval >= 100) return 'PROCURADO';
    if (semSite && seg >= 1000) return 'VITRINE';
    if (semSite && (r.g_perfil === 'Não tem' || (!r.g_perfil && aval !== undefined && aval < 30))) return 'INVISIVEL';
    if (semSite && r.agenda === 'Só pelo WhatsApp') return 'VITRINE';
    return '';
  }

  function carrega(c){
    var N = window.Nuvem;
    /* PDF gerado em iframe escondido (?pdf=1): o Nuvem fica desligado ali, então a central entrega a linha da captura já buscada */
    try { if (c && window.parent !== window && window.parent.__audLeads && window.parent.__audLeads[c.id]) return Promise.resolve(window.parent.__audLeads[c.id]); } catch (e) {}
    if (!N || !N.api || !c) return Promise.resolve(null);
    var q = '?tel=' + encodeURIComponent(c.tel || '') + '&ig=' + encodeURIComponent(c.usuario || (c.lead && c.lead.insta) || '') + '&nome=' + encodeURIComponent(c.negocio || '');
    return N.api('GET', '/api/abertocore/leads-auditoria' + q).then(function(j){ return j && j.lead ? j.lead : null; });
  }

  function css(){
    if (document.getElementById('audCss')) return;
    var s = document.createElement('style'); s.id = 'audCss';
    s.textContent = '.aud-modal{display:block}' +
      '.aud-top{display:flex;flex-wrap:wrap;gap:14px;align-items:center;padding:14px;border-radius:14px;background:rgba(127,138,160,.12);margin-bottom:12px}' +
      '.aud-av{flex:none;width:52px;height:52px;border-radius:50%;background:var(--accent,#3b82f6);color:#fff;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:700}' +
      '.aud-top h3{margin:0;font-size:18px}.aud-top .sub{color:var(--muted,#667);font-size:13px;margin-top:2px}' +
      '.aud-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.aud-chip{font-size:12px;border-radius:999px;padding:2px 10px;background:rgba(127,138,160,.2)}' +
      '.aud-chip.ok{background:rgba(30,142,90,.18);color:#1e8e5a}.aud-chip.no{background:rgba(192,57,43,.18);color:#c0392b}.aud-chip.am{background:rgba(255,176,32,.2)}' +
      '.aud-cols{columns:2 300px;column-gap:12px}.aud-g{display:flex;align-items:center;gap:8px}.aud-ic{display:inline-flex;flex:none}.aud-gt{flex:1}.aud-sol{float:none!important;margin-left:auto}.aud-perfil{display:flex;gap:10px;align-items:flex-start;flex:0 1 330px;min-width:240px;margin-left:auto;padding:10px 12px;border-radius:12px;background:rgba(59,130,246,.14);border:1px solid rgba(59,130,246,.35)}.aud-perfil b{display:block;font-size:14px}.aud-perfil span.d{display:block;font-size:12.5px;color:var(--muted,#667)}.aud-bl{font-size:15px;font-weight:700;margin:6px 0 8px}.aud-sol{float:right;text-transform:none;letter-spacing:0;font-weight:600;color:#1e8e5a;font-size:12px}' +
      '.aud-card{break-inside:avoid;border:1px solid rgba(127,138,160,.25);border-radius:12px;padding:10px 12px;margin:0 0 12px}' +
      '.aud-g{margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:var(--muted,#667);font-weight:600}' +
      '.aud-l{display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-top:1px solid rgba(127,138,160,.15);font-size:13.5px}.aud-l:first-of-type{border-top:0}' +
      '.aud-l>span:first-child{color:var(--muted,#667)}.aud-l>span:last-child{text-align:right;min-width:0}' +
      '.aud-l b{font-weight:600;word-break:break-word}.aud-l.vz b{font-weight:400;color:var(--muted,#667)}' +
      '.aud-e{font-size:11px;border-radius:10px;padding:1px 7px;margin-left:6px;white-space:nowrap}' +
      '.aud-e.v{background:rgba(30,142,90,.15);color:#1e8e5a}.aud-e.n{background:rgba(192,57,43,.15);color:#c0392b}.aud-e.c{background:rgba(127,138,160,.2);color:inherit}' +
      '.aud-aviso{background:rgba(255,176,32,.15);border-radius:8px;padding:8px 10px;font-size:13px;margin:8px 0}';
    document.head.appendChild(s);
  }

  function linha(rot, v){
    var e = estado(v), tag = e === 'verificado' ? '' : e === 'naoachei' ? '<span class="aud-e n">não achei</span>' : '<span class="aud-e c">a confirmar</span>';
    var val = e === 'confirmar' ? '–' : e === 'naoachei' ? '' : (/^https?:\/\//.test(String(v)) ? '<a href="' + esc(v) + '" target="_blank" rel="noopener">abrir</a>' : esc(v));
    return '<div class="aud-l' + (e === 'confirmar' ? ' vz' : '') + '"><span>' + esc(rot) + '</span><span><b>' + val + '</b>' + tag + '</span></div>';
  }

  var NO_CARD = ['Contato (pessoa)','Ramo','Serviço/produto','Endereço','Bairro','Cidade','UF','País','Score (0-10)'];
  function chip(t, k){ return '<span class="aud-chip' + (k ? ' ' + k : '') + '">' + esc(t) + '</span>'; }

  /* Cabeçalho: card do contato com os dados de "quem é" e os principais sinais */
  function topo(c, lead, d){
    var nome = c.negocio || c.nome || '?', pess = d['Contato (pessoa)'] || c.nome || '';
    var end = [d['Endereço'], d['Bairro'], d['Cidade'], d['UF']].filter(function(x){ return !vazio(x); }).join(' · ');
    var ch = '';
    if (!vazio(d['Score (0-10)'])) ch += chip('Score ' + d['Score (0-10)'] + '/10');
    var pg = norm(d['Perfil no Google (achado)']);
    if (pg === 'confirmado') ch += chip('Google confirmado', 'ok'); else if (pg === 'provavel') ch += chip('Google provável', 'am'); else if (pg === 'nao achei') ch += chip('Sem Google', 'no');
    if (!vazio(d['Nota Google']) && !naoAchei(d['Nota Google'])) ch += chip('★ ' + d['Nota Google'] + (vazio(d['Avaliações Google']) ? '' : ' (' + d['Avaliações Google'] + ')'));
    if (!vazio(d['Ramo'])) ch += chip(d['Ramo'] + (vazio(d['Serviço/produto']) ? '' : ' · ' + d['Serviço/produto']));
    var pf = '';
    if (lead){
      var pk = perfil(respostas(d, c).r || {}, d), P = PERFIS[pk];
      pf = P ? '<div class="aud-perfil"><span class="aud-ic">' + LOGO.core + '</span><div><span class="d">Perfil do lead</span><b>' + esc(P.nome) + '</b><span class="d">' + esc(P.desc) + '</span></div></div>' : '<div class="aud-perfil"><span class="aud-ic">' + LOGO.core + '</span><div><span class="d">Perfil do lead</span><b>A definir</b><span class="d">Faltam dados verificados para classificar.</span></div></div>';
    }
    return '<div class="aud-top"><div class="aud-av">' + esc(String(nome).trim().charAt(0).toUpperCase()) + '</div><div style="min-width:0;flex:1 1 300px"><h3>' + esc(nome) + '</h3>' +
      '<div class="sub">' + esc(pess) + (end ? ' · ' + esc(end) : '') + '</div>' +
      '<div class="sub">' + (lead ? 'lead ' + esc(lead.id) + ' · achado por ' + esc(lead.por) : 'Dados da auditoria') + '</div>' +
      (ch ? '<div class="aud-chips">' + ch + '</div>' : '') + '</div>' + pf + '</div>';
  }

  /* Modal "Dados da auditoria" do card do lead (só a equipe da abertodigital) */
  function modal(c){
    css();
    var M = document.getElementById('modal'); if (!M) return;
    var fecha = '<div class="bts"><button class="btn" value="cancelar">Fechar</button></div></form>';
    M.innerHTML = '<form method="dialog" class="aud-modal">' + topo(c, null, {}) + '<p>Carregando…</p>' + fecha;
    if (!M.open) M.showModal();
    carrega(c).then(function(lead){
      var tr = tempoResposta(c), d = lead ? (lead.dados || {}) : {}, h = '<form method="dialog" class="aud-modal">' + topo(c, lead, d);
      if (!lead){
        h += '<div class="aud-aviso">Não encontrei esse lead na planilha. Procurei pelo telefone, pelo @ do Instagram e pelo nome do negócio. A planilha é lida uma vez por dia.</div>';
      } else {
        var cap = data(d['Data da captura (auditoria)']), idade = cap ? diasEntre(cap, new Date()) : null;
        if (idade === null) h += '<div class="aud-aviso">Sem data de captura: os dados ainda não foram levantados.</div>';
        else if (idade > 14) h += '<div class="aud-aviso">Captura de ' + dataBR(cap) + ', há ' + idade + ' dias. Reler Google e Instagram antes de enviar a auditoria.</div>';
        BLOCOS.forEach(function(bl){
          h += '<div class="aud-bl">' + esc(bl.t) + '</div><div class="aud-cols">';
          bl.cards.forEach(function(g){
            var ls = g.c.map(function(col){
              if (col !== 'Tempo de resposta (min)') return linha(col, d[col]);
              return '<div class="aud-l' + (tr ? '' : ' vz') + '"><span>Tempo de resposta (da conversa)</span><span><b>' + (tr ? esc(txtTempo(tr)) + (tr.canal ? ' · ' + esc(tr.canal) : '') : '–') + '</b>' + (tr ? '<span class="aud-e v">medido</span>' : '<span class="aud-e c">a confirmar</span>') + '</span></div>';
            }).join('');
            h += '<div class="aud-card"><div class="aud-g"><span class="aud-ic">' + (LOGO[g.ic] || '') + '</span><span class="aud-gt">' + esc(g.t) + '</span>' + (g.sol ? '<span class="aud-sol">Solução: ' + esc(g.sol) + '</span>' : '') + '</div>' + ls + '</div>';
          });
          h += '</div>';
        });
      }
      M.innerHTML = h + fecha;
    }).catch(function(){
      M.innerHTML = '<form method="dialog" class="aud-modal"><h3>Dados da auditoria</h3><div class="aud-aviso">Não consegui ler os dados agora.</div>' + fecha;
    });
  }

  window.AudDados = {LOGO:LOGO, PERFIS:PERFIS, GRUPOS:GRUPOS, estado:estado, respostas:respostas, perfil:perfil, tempoResposta:tempoResposta, txtTempo:txtTempo, carrega:carrega, modal:modal, num:num, data:data};
})();
