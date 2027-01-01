/* =====================================================================
   AbertoCore: abas "Buscar com a IA" e "Configurações do buscador de leads" da página Leads (plus).
   Fala com /api/abertocore/busca (infra/pocketbase/pb_hooks/busca_leads.pb.js).
   O CRM entrega o contexto em window.AC antes de abrir a tela.
   ===================================================================== */
(function () {
  'use strict';
  var st = null;          // resposta de GET /busca
  var hist = [];          // conversa: {de:'eu'|'ia', txt}
  var proposto = null;    // perfil montado pela IA, ainda não salvo
  var amostra = null;     // {itens, erros} da amostra do perfil proposto
  var editId = null;      // id da busca salva que está sendo ajustada
  var recado = null, relogio = 0; // resposta do último "Rodar agora" e o relógio que acompanha a extensão
  var parte = 'busca', aoMudar = null, escrito = ''; // aba mostrada, aviso à página Leads e o que está sendo digitado na conversa
  var ocupado = false, carregando = false, erro = '';
  var sel = {};           // lote id -> {item id: true}
  var ext = null, receitas = [], codigo = null; // extensão do Chrome: estado, receitas candidatas (só agência) e código de pareamento mostrado

  var VERSAO_EXT = '0.3.0', ZIP_EXT = 'downloads/extensao-abertocore.zip?v=' + VERSAO_EXT; // gerado por extensao/empacota.sh
  var ajudaAberta = {}; // quais passo a passo a pessoa abriu ou fechou: a tela se redesenha sozinha

  function AC() { return window.AC; }
  function esc(s) { return AC().esc(s); }
  function $(s, r) { return (r || document).querySelector(s); }
  function api(m, c, b) { return window.Nuvem.req(m, '/api/abertocore/busca' + c, b); }
  function aviso(h, alvo) { AC().aviso(h, alvo); }
  function msgErro(e) { return String((e && e.message) || e || 'Não deu certo agora. Tente de novo.'); }

  var DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  function recorrTxt(p) {
    var r = p.recorr || {}, h = (r.hora == null ? 7 : r.hora) + 'h';
    if (r.tipo === 'dias') return (r.dias || []).map(function (d) { return DIAS[d]; }).join(', ') + ' às ' + h;
    if (r.tipo === 'cada') return 'a cada ' + r.cada + ' dias às ' + h;
    return 'todos os dias às ' + h;
  }
  function filtrosTxt(p) {
    var f = p.filtros || {}, a = [];
    if (f.semSite) a.push('sem site'); if (f.temInsta) a.push('com Instagram'); if (f.notaMin) a.push('nota ≥ ' + String(f.notaMin).replace('.', ','));
    return a.join(' · ') || 'sem filtros';
  }
  function quadro(p) {
    return '<div class="bl-perfil"><dl>' +
      '<dt>Ramos</dt><dd>' + (p.ramos || []).map(function (r) { return '<span class="bl-chip">' + esc(r) + '</span>'; }).join('') + '</dd>' +
      '<dt>Cidades</dt><dd>' + esc((p.cidades || []).join(', ')) + '</dd>' +
      '<dt>Filtros</dt><dd>' + esc(filtrosTxt(p)) + '</dd>' +
      '<dt>Meta</dt><dd>' + p.meta + ' leads por dia</dd>' +
      '<dt>Recorrência</dt><dd>' + esc(recorrTxt(p)) + '</dd>' +
      '<dt>Fontes</dt><dd>' + fontesTxt(p) + '</dd></dl></div>';
  }
  function fontesTxt(p) {
    var f = p.fontes || {}, a = [];
    if (f.servidor) return 'Busca automática' + (f.instagram ? ' + Instagram' : '');
    if (f.places !== false) a.push('Google Places'); if (f.apify) a.push('Instagram (extra)');
    if (f.navegador) a.push('Buscas manuais' + (f.instagram ? ' + Instagram' : ''));
    return a.join(' · ') || 'nenhuma';
  }
  function tabela(itens) {
    if (!itens.length) return '<p class="nota-bot">Nenhum lead novo nesta busca.</p>';
    return '<table class="bl-tab"><tr><th>Negócio</th><th>Cidade</th><th>Nota</th><th>Contato</th></tr>' + itens.map(function (c) {
      return '<tr><td>' + esc(c.empresa) + '</td><td>' + esc(c.cidade || '') + '</td><td>' + esc(c.nota || '') + '</td><td>' + esc(c.tel || (c.ig ? '@' + c.ig : '') || '') + '</td></tr>';
    }).join('') + '</table>';
  }

  /* ---------- peças da tela ---------- */
  function blocoConversa() {
    var msgs = hist.map(function (m) { return '<div class="bl-msg ' + m.de + '">' + (m.de === 'ia' ? '<small>IA de busca</small>' : '') + esc(m.txt) + '</div>'; }).join('');
    var prop = '';
    if (proposto) {
      prop = '<div class="bl-msg ia"><small>Perfil montado</small>' + quadro(proposto) +
        (amostra ? '<p class="nota-bot" style="margin:8px 0 4px">Amostra: ' + amostra.itens.length + ' lead(s) que se encaixam.</p>' + tabela(amostra.itens) + (amostra.erros.length ? '<p class="nota-bot">' + esc(amostra.erros.join(' ')) + '</p>' : '') : '') +
        (st.servidor ? blocoOnde() : '<div class="bl-fontes"><label class="bl-modo"><input type="checkbox" id="blNav"' + (proposto.fontes && proposto.fontes.navegador ? ' checked' : '') + '> Buscar também pelo meu Chrome</label>' +
        (proposto.fontes && proposto.fontes.navegador ? '<label class="bl-modo"><input type="checkbox" id="blIg"' + (proposto.fontes.instagram ? ' checked' : '') + '> Incluir Instagram</label>' + (proposto.fontes.instagram ? '<p class="bl-erro">O Instagram proíbe coleta automatizada e pode limitar a sua conta. A extensão só lê, devagar e com teto baixo, mas o risco é seu. Você vê o aviso completo ao conectar a extensão.</p>' : '') : '') + '</div>') +
        '<div class="bl-bts"><label class="bl-modo">Aprovação <select id="blModo"><option value="manual">Eu aprovo cada varredura</option><option value="auto">Automática</option></select></label>' +
        (noServidor(proposto) ? '' : '<button class="btn" id="blAmostra"' + (ocupado ? ' disabled' : '') + '>Rodar amostra</button>') +
        '<button class="btn pri" id="blSalva"' + (ocupado ? ' disabled' : '') + '>' + (editId ? 'Salvar alterações' : 'Salvar e rodar todo dia') + '</button></div></div>';
    }
    return '<section class="painel"><h2 class="bl-h">' + (editId ? 'Ajustar busca' : 'Nova busca') + '<small>conversa com a IA</small></h2>' +
      (msgs || '<p class="nota-bot">Ex.: "salões e barbearias em Arujá, 10 por dia, todo dia às 7h".</p>') + prop +
      (erro ? '<p class="bl-erro">' + esc(erro) + '</p>' : '') +
      '<form id="blForm" class="bl-prompt"><input id="blTxt" type="text" placeholder="Quem você quer encontrar?" autocomplete="off"' + (ocupado ? ' disabled' : '') + '><button class="bl-send" aria-label="Enviar"' + (ocupado ? ' disabled' : '') + '>↑</button></form></section>';
  }
  // Onde a busca roda (só para quem tem a busca pelo servidor ligada).
  function noServidor(p) { return !!(p && p.fontes && p.fontes.servidor); }
  function blocoOnde() {
    var f = proposto.fontes = proposto.fontes || {}, op = function (v, on, t, d) { return '<label class="bl-op' + (on ? ' on' : '') + '"><input type="radio" name="blOnde" value="' + v + '"' + (on ? ' checked' : '') + '><span><b>' + t + '</b><small>' + d + '</small></span></label>'; };
    return '<fieldset class="bl-onde"><legend>Onde rodar</legend>' +
      op('servidor', !!f.servidor, 'Busca automática', 'Roda sozinha, com o computador desligado.') +
      op('navegador', !f.servidor, 'Buscas manuais', 'Usa o seu Chrome aberto no computador.') + '</fieldset>' +
      '<div class="bl-fontes"><label class="bl-modo"><input type="checkbox" id="blIg"' + (f.instagram ? ' checked' : '') + '> Incluir Instagram</label></div>' +
      (f.servidor && !st.servidor.chave ? '<p class="bl-erro">Falta configurar a busca automática. <button class="bl-link" data-ir="extensao">Configurar</button></p>' : '') +
      (!f.servidor && f.instagram ? '<p class="bl-erro">O Instagram proíbe coleta automatizada e pode limitar a sua conta. A extensão só lê, devagar e com teto baixo, mas o risco é seu.</p>' : '');
  }
  function usd(n) { return 'US$ ' + (Number(n) || 0).toFixed(2).replace('.', ','); }
  function blocoUso() {
    var pct = st.teto ? Math.min(100, Math.round(st.usado / st.teto * 100)) : 0;
    return '<section class="painel" data-plano><h2 class="bl-h">Uso do plano</h2><div class="bl-meta"><span>Leads neste mês</span><b>' + st.usado + ' de ' + st.teto + '</b></div><div class="bl-bar"><i style="width:' + pct + '%"></i></div></section>';
  }
  function blocoServidor() {
    var s = st.servidor; if (!s || !st.agencia) return '';
    var c = s.cota, pct = c ? Math.min(100, Math.round(c.usado / c.teto * 100)) : 0;
    return '<section class="painel"><h2 class="bl-h">Busca automática<small>' + (s.chave ? 'pronta' : 'falta a chave') + '</small></h2>' +
      (c ? '<div class="bl-meta"><span>Custo neste mês</span><b>' + usd(c.usado) + ' de ' + usd(c.teto) + '</b></div><div class="bl-bar"><i style="width:' + pct + '%"></i></div>' + (c.fim ? '<p class="nota-bot" style="margin-top:8px">Renova em ' + esc(new Date(Date.parse(c.fim) + 1000).toLocaleDateString('pt-BR')) + '.</p>' : '') : '') +
      (s.chave ? '<div class="bl-bts"><button class="btn bl-del" id="blChaveApaga"' + (ocupado ? ' disabled' : '') + '>Remover a chave</button></div>' :
        '<form id="blChaveForm" class="bl-chave"><label for="blChave">Chave da busca automática</label><div><input id="blChave" type="password" autocomplete="off" spellcheck="false" placeholder="Cole a chave aqui"' + (ocupado ? ' disabled' : '') + '><button class="btn pri"' + (ocupado ? ' disabled' : '') + '>Salvar chave</button></div></form>' +
        ajuda('chave', 'Como pegar a chave', true, [
          'Crie a conta gratuita em <a href="https://console.apify.com/sign-up" target="_blank" rel="noopener">console.apify.com</a>. Não precisa de cartão.',
          'Abra <a href="https://console.apify.com/settings/integrations" target="_blank" rel="noopener">Settings, API &amp; Integrations</a>.',
          'Copie o token pessoal (Personal API token).',
          'Cole no campo acima e clique em <b>Salvar chave</b>. O app confere na hora e guarda só no servidor.'])) + '</section>';
  }
  // O que aconteceu com a busca pelo navegador: sem isso "Rodar agora" parece não fazer nada.
  function situacaoBusca(p) {
    if (recado && recado.id === p.id && recado.txt) return '<p class="nota-bot">' + esc(semNome(recado.txt)) + '</p>';
    var srv = noServidor(p.perfil), ir = function (txt, bt) { return '<p class="bl-erro">' + txt + ' <button class="bl-link" data-ir="extensao">' + bt + '</button></p>'; };
    if (!srv && !(p.perfil.fontes && p.perfil.fontes.navegador)) return '';
    if (srv && !(st.servidor && st.servidor.chave)) return ir('Falta configurar a busca automática.', 'Configurar');
    if (!srv && ext && !ext.extensoes.length) return ir('Conecte o seu Chrome para esta busca rodar.', 'Conectar');
    var t = ext && ext.tarefas.filter(function (x) { return x.perfil_id === p.id; })[0];
    if (!t) return '';
    if (t.estado === 'falhou') return '<p class="bl-erro">A busca de hoje falhou: ' + esc(motivoTxt(t.motivo)) + '</p>';
    if (t.estado === 'em_andamento') return aoVivo(t.progresso, t.onde === 'servidor');
    if (t.estado === 'pendente' && t.onde !== 'servidor' && !esperaHora(t) && !chromeAberto()) return '<p class="nota-bot">Abra o Chrome no computador para a busca continuar.</p>';
    if (t.dia !== st.dia) return '';
    var h = p.stats && p.stats.hoje && p.stats.hoje.dia === st.dia ? p.stats.hoje.novos : 0;
    var pq = t.estado === 'concluida' && t.onde === 'servidor' && t.motivo ? esc(motivoTxt(t.motivo)) : '';
    if (!h) return t.estado === 'concluida' ? '<p class="nota-bot">Nenhum lead novo hoje.' + (pq ? ' ' + pq : '') + '</p>' : '';
    if (pq && h < p.perfil.meta) pq = '<p class="nota-bot">' + pq + '</p>'; else pq = '';
    return pq + { espera: '<p class="nota-bot">Os leads esperam a sua aprovação.</p>', leads: '<p class="bl-ver">' + verLeads(t) + '</p>', revisto: '' }[ondeEstao(p, t)];
  }
  function chromeAberto() { return !!ext && ext.extensoes.some(function (x) { return Date.parse(String(x.ultimo_uso).replace(' ', 'T')) > Date.now() - 5 * 60000; }); }
  // As barrinhas de hoje de cada tipo dentro da busca. servidor = busca automática; navegador = buscas manuais (pelo Chrome da pessoa).
  var NOMES = { servidor: 'Busca automática', navegador: 'Buscas manuais' };
  function placar(p) {
    if (!ext) return '';
    var srv = noServidor(p.perfil), nav = !!(p.perfil.fontes && p.perfil.fontes.navegador); if (!srv && !nav) return '';
    var t = ext.tarefas.filter(function (x) { return x.perfil_id === p.id && x.dia === st.dia; })[0] || null;
    var por = (t && t.por) || {}, agora = t ? t.onde : '', alvo = (t && t.alvo) || p.perfil.meta;
    if (t && !t.por && t.resultado) por[agora] = { novos: t.resultado.novos || 0, lidos: 0 };
    var fim = function () { return /limite|cota/i.test(t.motivo || '') && t.estado === 'concluida' ? 'limite atingido' : { concluida: 'terminou por hoje', falhou: 'parou com erro' }[t.estado]; };
    var linha = function (k, estado) {
      var d = por[k] || { novos: 0 }, vivo = !!t && agora === k && t.estado === 'em_andamento', pct = Math.min(100, Math.round(d.novos / alvo * 100));
      return '<div class="bl-fo ' + k + (vivo ? ' vivo' : '') + '"><div class="bl-fo-t"><b>' + NOMES[k] + '</b><span>' + (vivo ? '<i class="bl-pulso"></i>buscando agora' : estado) + '</span></div>' +
        '<div class="bl-fo-l"><div class="bl-fo-b" role="progressbar" aria-label="' + NOMES[k] + ' hoje" aria-valuemin="0" aria-valuemax="' + alvo + '" aria-valuenow="' + d.novos + '"><i style="width:' + pct + '%"></i></div><b>' + d.novos + '</b></div></div>';
    };
    var o = '';
    if (srv || por.servidor) o += linha('servidor', !(st.servidor && st.servidor.chave) ? 'não configurada' : !t ? 'ainda não rodou hoje' : agora === 'servidor' ? fim() || 'na fila' : t.passou ? 'limite atingido' : '');
    o += linha('navegador', !ext.extensoes.length ? 'não conectado' : agora !== 'navegador' ? (srv ? '' : 'ainda não rodou hoje') : fim() || (esperaHora(t) ? 'volta às ' + horaTxt(t.depois) : chromeAberto() ? 'na fila' : 'esperando o Chrome'));
    return '<div class="bl-placar">' + o + '</div>';
  }
  // Quantos leads cada tipo já trouxe: total até hoje e a soma por dia. O servidor manda até 7 dias, desde o primeiro dia de busca.
  function blocoTotais() {
    var x = ext && ext.totais; if (!x) return '';
    var ks = ['servidor', 'navegador'].filter(function (k) { return x[k].total || (k === 'servidor' ? st.servidor : st.perfis.some(function (p) { return p.perfil.fontes && p.perfil.fontes.navegador; })); });
    if (!ks.length || !x[ks[0]].dias.length && !ks.some(function (k) { return x[k].total; })) return '';
    var topo = Math.max.apply(null, [1].concat(ks.map(function (k) { return Math.max.apply(null, [0].concat(x[k].dias.map(function (d) { return d.novos; }))); })));
    return '<section class="painel bl-kpis" aria-label="Leads encontrados por tipo de busca">' + ks.map(function (k) {
      var d = x[k].dias, n = d.length, s = d.reduce(function (a, b) { return a + b.novos; }, 0);
      return '<div class="bl-kpi ' + k + '"><h2>' + NOMES[k] + '</h2><div class="bl-kpi-n"><b>' + x[k].total + '</b><span>' + (x[k].total === 1 ? 'lead' : 'leads') + ' até hoje</span></div>' +
        (n ? '<div class="bl-dias" aria-hidden="true">' + d.map(function (i) {
          return '<div><b>' + i.novos + '</b><i style="height:' + (i.novos ? Math.max(4, Math.round(i.novos / topo * 44)) : 2) + 'px"></i><span>' + (i.dia === st.dia ? 'hoje' : DIAS[new Date(i.dia + 'T12:00:00Z').getUTCDay()]) + '</span></div>'; }).join('') + '</div>' +
          '<p><b>' + s + '</b> ' + (n === 1 ? 'hoje' : 'nos últimos ' + n + ' dias') + '</p>' : '') + '</div>';
    }).join('') + '</section>';
  }
  // Busca rodando agora: o que está sendo lido (vem a cada poucos segundos) e o aviso quando o sinal some.
  function aoVivo(pr, srv) {
    var seg = pr && pr.em ? Math.max(0, Math.round((Date.now() - Date.parse(pr.em)) / 1000)) : null;
    return '<p class="nota-bot" role="status">' + (pr && pr.texto ? esc(semNome(pr.texto)) : 'Começando a busca') + (pr && pr.lidos ? ' · ' + pr.lidos + (pr.lidos === 1 ? ' lido' : ' lidos') : '') + '</p>' +
      (seg !== null && seg > 180 ? '<p class="bl-vel">Sem sinal há ' + Math.round(seg / 60) + ' min' + (srv ? '.' : '. Confira se o Chrome está aberto.') + '</p>' : '');
  }
  function rodadasDe(t) { return t.dia + '-' + t.perfil_id + '-'; } // todas as rodadas de hoje desta busca
  function verLeads(t) { return '<button class="bl-link" data-ver-leads="' + esc(rodadasDe(t)) + '">Ver os leads</button>'; }
  // Onde está o que a busca de hoje achou: no lote para aprovar, já em Leads, ou revisto (descartado, ou aprovado antes de existir a marca da busca).
  function ondeEstao(p, t) {
    if (st.lotes.some(function (l) { return l.perfil_id === p.id; })) return 'espera';
    if (p.modo === 'auto') return 'leads';
    return AC().S().contatos.some(function (c) { return c.lead && String(c.lead.rodada || '').indexOf(rodadasDe(t)) === 0; }) ? 'leads' : 'revisto';
  }
  function esperaHora(t) { return t.estado === 'pendente' && Date.parse(t.depois || '') > Date.now(); }
  function horaTxt(iso) { return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
  function semNome(m) { // textos guardados antes de 31/12/2026 citavam a ferramenta por trás da busca automática
    return String(m || '').replace(/cota gratuita do Apify/gi, 'cota da busca automática').replace(/\bdo Apify\b/gi, 'da busca automática').replace(/\b(o )?Apify\b/gi, function (x, o) { return (o === 'O ' ? 'A ' : o ? 'a ' : '') + 'busca automática'; });
  }
  function motivoTxt(m) {
    m = semNome(m);
    if (/^janela|No tab with id/i.test(m)) return 'a janela da busca foi fechada antes de terminar.';
    return m.replace(/^\w+:\s*/, '') || 'motivo não informado.';
  }
  // Enquanto houver busca na fila ou rodando, a tela se atualiza sozinha.
  function acompanha() {
    clearTimeout(relogio);
    if (!ext || !ext.tarefas.some(function (t) { return t.estado === 'pendente' || t.estado === 'em_andamento'; })) return;
    var perto = ext.tarefas.some(function (t) { return (t.estado === 'pendente' && !esperaHora(t)) || t.estado === 'em_andamento'; });
    relogio = setTimeout(function () { if (!document.getElementById('blRaiz')) return; var k = document.getElementById('blChave'); if (ocupado || document.hidden || (k && k.value)) return acompanha(); carrega(true); }, perto ? 6000 : 120000);
  }
  // A lista está no fim: cada sugestão entra na busca com um toque, e ela já roda.
  function blocoLista(p) {
    var l = p.lista; if (!l || !p.ativo) return '';
    var b = function (k, v) { return '<button class="btn" data-inclui="' + p.id + '" data-campo="' + k + '" data-valor="' + esc(v) + '"' + (ocupado ? ' disabled' : '') + '>+ ' + esc(v) + '</button>'; };
    var o = l.cidades.map(function (v) { return b('cidades', v); }).concat(l.ramos.map(function (v) { return b('ramos', v); }));
    return '<div class="bl-fim"><b>' + (l.estado === 'acabou' ? 'A lista desta busca acabou' : 'A lista desta busca está acabando') + '</b><p class="nota-bot">' + (o.length ? 'Toque para incluir e buscar mais:' : 'Toque em Editar e inclua outra cidade ou ramo.') + '</p>' + (o.length ? '<div class="bl-bts">' + o.join('') + '</div>' : '') + '</div>';
  }
  function cartaoPerfil(p) {
    var s = p.stats || {}, h = s.hoje && s.hoje.dia === st.dia ? s.hoje.novos : 0;
    return '<div class="bl-sp"><div class="bl-t"><b>' + esc(p.nome) + '</b><span class="bl-tag' + (p.ativo ? '' : ' off') + '">' + (p.ativo ? 'Ativa' : 'Pausada') + '</span></div>' +
      '<div class="bl-s">' + esc((p.perfil.cidades || []).join(', ')) + (filtrosTxt(p.perfil) === 'sem filtros' ? '' : ' · ' + esc(filtrosTxt(p.perfil))) + ' · ' + esc(recorrTxt(p.perfil)) + '</div>' +
      '<div class="bl-hoje"><b>' + h + '</b> de ' + p.perfil.meta + ' leads hoje</div>' +
      placar(p) + situacaoBusca(p) + blocoLista(p) +
      '<div class="bl-bts"><button class="btn" data-rodar="' + p.id + '"' + (ocupado ? ' disabled' : '') + '>Rodar agora</button><button class="btn" data-edita="' + p.id + '">Editar</button><button class="btn" data-pausa="' + p.id + '">' + (p.ativo ? 'Pausar' : 'Reativar') + '</button><button class="btn bl-del" data-apaga="' + p.id + '">Apagar</button></div></div>';
  }
  function blocoSalvas() { // ativas primeiro; as pausadas ficam em um bloco próprio, só quando houver
    return [['Buscas ativas', true], ['Buscas pausadas', false]].map(function (g) {
      var l = st.perfis.filter(function (p) { return !!p.ativo === g[1]; });
      return l.length ? '<section class="painel"><h2 class="bl-h">' + g[0] + (l.length > 1 ? '<small>' + l.length + '</small>' : '') + '</h2><div class="bl-lista">' + l.map(cartaoPerfil).join('') + '</div></section>' : '';
    }).join('');
  }
  function blocoLote(l) {
    var p = st.perfis.filter(function (x) { return x.id === l.perfil_id; })[0];
    var s = sel[l.id] = sel[l.id] || (function () { var o = {}; l.itens.forEach(function (c) { if (c.situacao !== 'existente') o[c.id] = true; }); return o; })();
    var n = Object.keys(s).filter(function (k) { return s[k]; }).length;
    var rot = { novo: '<b class="bl-novo">Novo</b>', atualizacao: '<b class="bl-atu">Atualização: + ' + 'dados</b>', existente: '<span class="bl-ex">Já existia, sem novidade</span>' };
    return '<section class="painel"><h2 class="bl-h">Para aprovar · ' + esc(p ? p.nome : 'busca') + '<small>varredura de ' + esc(l.dia.split('-').reverse().join('/')) + '</small></h2>' +
      (l.erros.length ? '<p class="bl-erro">' + esc(semNome(l.erros.join(' '))) + '</p>' : '') +
      '<table class="bl-tab"><tr><th></th><th>Negócio</th><th>Situação</th><th>Contato</th><th>Nota</th><th>Score</th></tr>' + l.itens.map(function (c) {
        var tx = c.situacao === 'atualizacao' ? '<b class="bl-atu">Atualização: + ' + esc((c.mudou || []).join(', ')) + '</b>' : rot[c.situacao];
        return '<tr><td><input type="checkbox" data-sel="' + l.id + '" value="' + esc(c.id) + '"' + (s[c.id] ? ' checked' : '') + (c.situacao === 'existente' ? ' disabled' : '') + '></td><td>' + esc(c.empresa) + '</td><td>' + tx + '</td><td>' + esc(c.tel || (c.ig ? '@' + c.ig : '') || '—') + '</td><td>' + esc(c.nota || '') + '</td><td title="' + esc(c.motivo || '') + '">' + (c.score == null ? '' : esc(c.score)) + '</td></tr>';
      }).join('') + '</table>' +
      '<div class="bl-bts"><button class="btn pri" data-ap-sel="' + l.id + '"' + (n && !ocupado ? '' : ' disabled') + '>Aprovar selecionados (' + n + ')</button><button class="btn" data-ap-todos="' + l.id + '"' + (ocupado ? ' disabled' : '') + '>Aprovar o lote todo</button><button class="btn" data-desc="' + l.id + '"' + (ocupado ? ' disabled' : '') + '>Descartar</button></div></section>';
  }
  function ajuda(id, titulo, aberta, passos) {
    var ab = ajudaAberta[id] == null ? aberta : ajudaAberta[id];
    return '<details class="bl-ajuda" data-ajuda="' + id + '"' + (ab ? ' open' : '') + '><summary>' + titulo + '</summary><ol>' + passos.map(function (p) { return '<li>' + p + '</li>'; }).join('') + '</ol></details>';
  }
  function blocoInstalar(conectada) {
    var pag = '<b>chrome://extensions</b> <button class="bl-link" data-copia-ext>Copiar endereço</button>';
    return '<p class="nota-bot" style="margin:10px 0 0">Versão ' + VERSAO_EXT + ', para o Chrome no computador (Windows, Mac ou Linux). Não funciona no celular.</p>' +
      ajuda('instalar', 'Como instalar', !conectada, [
        'Baixe o arquivo e extraia o ZIP em um lugar fixo, como Documentos. Não apague essa pasta depois: o Chrome usa a extensão a partir dela.',
        'No Chrome, digite ' + pag + ' na barra de endereço e tecle Enter.',
        'Ligue o <b>Modo do desenvolvedor</b>, no canto superior direito.',
        'Clique em <b>Carregar sem compactação</b> e escolha a pasta <b>abertocore-extensao</b>.',
        'Aqui, clique em <b>Conectar extensão</b> para gerar o código.',
        'Clique no ícone da extensão, ao lado da barra de endereço, leia o aviso, marque que aceita e cole o código.',
        'Na aba <b>Buscar com a IA</b>, crie uma busca, ou clique em <b>Editar</b> em uma salva, e marque <b>' + (st.servidor ? 'Buscas manuais' : 'Buscar também pelo meu Chrome') + '</b>. Ela roda com o Chrome aberto.']) +
      ajuda('atualizar', 'Como atualizar', false, [
        'Abra ' + pag + ' e veja a versão da extensão do AbertoCore. Se já for ' + VERSAO_EXT + ', está tudo certo.',
        'Se for menor, baixe o arquivo e substitua os arquivos da pasta onde você instalou pelos novos.',
        'Em chrome://extensions, clique no botão de recarregar da extensão. Ela continua conectada.']);
  }
  function blocoExtensao() {
    var conectada = ext && ext.extensoes.length;
    var u = ext && ext.tarefas.filter(function (x) { return x.onde !== 'servidor'; })[0];
    return '<section class="painel"><h2 class="bl-h">Buscas manuais<small>' + (conectada ? 'conectada' : 'não conectada') + '</small></h2>' +
      '<p class="nota-bot">Faz as buscas manuais pelo seu Chrome, com ele aberto no computador.</p>' +
      (conectada ? ext.extensoes.map(function (x) { return '<div class="bl-sp"><div class="bl-t"><b>' + esc(x.nome) + '</b><button class="btn bl-del" data-desc-ext="' + x.id + '">Desconectar</button></div><div class="bl-s">Última vez: ' + esc(x.ultimo_uso ? new Date(x.ultimo_uso).toLocaleString('pt-BR') : '—') + '</div></div>'; }).join('') : '') +
      (u ? '<p class="nota-bot">Última tarefa (' + esc(u.dia.split('-').reverse().join('/')) + '): ' + esc({ pendente: 'esperando a extensão', em_andamento: 'em andamento', concluida: 'concluída', falhou: 'falhou' }[u.estado] || u.estado) + (u.motivo ? ' · ' + esc(motivoTxt(u.motivo)) : '') + '</p>' : '') +
      (codigo ? '<div class="bl-perfil"><p style="margin:0 0 6px">Cole este código na extensão (vale ' + codigo.expira_em_min + ' minutos, uso único):</p><p style="font:700 22px/1.2 ui-monospace,monospace;letter-spacing:2px;margin:0">' + esc(codigo.codigo) + '</p></div>' : '') +
      (erro ? '<p class="bl-erro">' + esc(erro) + '</p>' : '') +
      '<div class="bl-bts"><a class="btn' + (conectada ? '' : ' pri') + '" id="blBaixa" href="' + ZIP_EXT + '" download="extensao-abertocore.zip">Baixar a extensão</a><button class="btn' + (conectada ? ' pri' : '') + '" id="blCodigo"' + (ocupado ? ' disabled' : '') + '>' + (conectada ? 'Conectar outro navegador' : 'Conectar extensão') + '</button></div>' +
      blocoInstalar(conectada) + '</section>';
  }
  function faixaExtensao() { // só aparece quando falta configurar; o resto fica na aba de configurações
    if (st.servidor ? st.servidor.chave : !ext || ext.extensoes.length) return '';
    return '<div class="bl-faixa"><span><i class="bl-pt"></i>' + (st.servidor ? 'Falta configurar a busca automática' : 'Conecte o seu Chrome para buscar leads') + '</span><button class="bl-link" data-ir="extensao">Configurar</button></div>';
  }
  function resumo() { return { plus: !!st.plus, receitas: st.agencia ? receitas.length : 0, aprovar: (st.lotes || []).length }; }
  function blocoReceitas() {
    if (!st.agencia || !receitas.length) return '';
    return '<section class="painel"><h2 class="bl-h">Receitas para aprovar<small>só a equipe da abertodigital</small></h2><p class="nota-bot">Uma página do Google ou do Instagram mudou e a IA propôs uma receita nova. Aprovada, ela vale para todos os clientes na próxima tarefa; se falhar, o servidor volta sozinho para a anterior.</p>' +
      receitas.map(function (r) {
        return '<div class="bl-sp"><div class="bl-t"><b>' + esc(r.site + ' / ' + r.passo) + ' · versão ' + r.versao + '</b></div><div class="bl-s">' + esc(r.motivo || '') + '</div>' +
          '<details><summary>Antes</summary><pre class="bl-pre">' + esc(JSON.stringify(r.ativa, null, 1)) + '</pre></details><details open><summary>Depois</summary><pre class="bl-pre">' + esc(JSON.stringify(r.nova, null, 1)) + '</pre></details>' +
          '<div class="bl-bts"><button class="btn pri" data-rec-ok="' + r.id + '"' + (ocupado ? ' disabled' : '') + '>Aprovar</button><button class="btn" data-rec-no="' + r.id + '"' + (ocupado ? ' disabled' : '') + '>Recusar</button></div></div>';
      }).join('') + '</section>';
  }
  function semPlus() {
    return '<section class="painel"><h2 class="bl-h">Buscar leads <span class="bl-plus">PLUS</span></h2><p class="nota-bot">Receba todos os dias uma lista de clientes em potencial do seu ramo e da sua região. Você conversa com a IA, ela monta a busca, e os leads aprovados entram na aba Prospecção. Para ligar este recurso, fale com a abertodigital.</p></section>';
  }

  /* ---------- desenho e ações ---------- */
  function desenha() {
    var el = document.getElementById('blRaiz'); if (!el) return;
    var foco = document.activeElement && document.activeElement.id === 'blTxt';
    if (!st) el.innerHTML = '<p class="nota-bot">' + (carregando ? 'Carregando…' : esc(erro || 'Sem dados.')) + '</p>';
    else if (!st.plus) el.innerHTML = semPlus();
    else el.innerHTML = parte === 'extensao' ? blocoReceitas() + blocoUso() + blocoServidor() + blocoExtensao() : blocoConversa() + blocoTotais() + st.lotes.map(blocoLote).join('') + blocoSalvas() + faixaExtensao();
    el.setAttribute('data-ok', '1');
    liga(el);
    var i = $('#blTxt', el); if (i) { i.value = escrito; i.oninput = function () { escrito = i.value; }; if (foco) i.focus(); }
  }
  function carrega(manterErro) {
    carregando = true;
    return api('GET', '').then(function (j) {
      st = j; if (!manterErro) erro = '';
      if (!j.plus) return;
      return Promise.all([
        api('GET', '/extensao/estado').then(function (x) { ext = x; }).catch(function () { ext = null; }),
        j.agencia ? api('GET', '/receitas/pendentes').then(function (x) { receitas = x.receitas || []; }).catch(function () { receitas = []; }) : Promise.resolve()
      ]);
    }).catch(function (e) { erro = msgErro(e); }).then(function () { carregando = false; desenha(); acompanha(); if (st && aoMudar) aoMudar(resumo()); });
  }
  function roda(f) { // executa uma ação do servidor com a tela travada e redesenha
    ocupado = true; erro = ''; desenha();
    return f().catch(function (e) { erro = msgErro(e); }).then(function () { ocupado = false; return carrega(true); });
  }
  function puxaContatos() { try { if (window.Nuvem && Nuvem.atualizar) Nuvem.atualizar(); } catch (e) {} }
  function liga(el) {
    var f = $('#blForm', el);
    if (f) f.onsubmit = function (ev) {
      ev.preventDefault();
      var txt = $('#blTxt', el).value.trim(); if (!txt || ocupado) return;
      hist.push({ de: 'eu', txt: txt }); escrito = ''; ocupado = true; erro = ''; desenha();
      api('POST', '/conversa', { historico: hist.slice(0, -1), texto: txt }).then(function (j) {
        hist.push({ de: 'ia', txt: j.resposta });
        if (j.perfil) { // a IA não decide onde a busca roda: vale o que já estava marcado (ou o servidor, se estiver pronto)
          var a = proposto && proposto.fontes; proposto = j.perfil; amostra = null;
          if (a) proposto.fontes = a; else if (st.servidor) proposto.fontes = { servidor: !!st.servidor.chave, navegador: !st.servidor.chave, places: false, instagram: true };
        }
      }).catch(function (e) { erro = msgErro(e); }).then(function () { ocupado = false; desenha(); });
    };
    el.querySelectorAll('[data-ir]').forEach(function (b) { b.onclick = function () { AC().abaLeads(b.getAttribute('data-ir')); }; });
    var am = $('#blAmostra', el);
    if (am) am.onclick = function () {
      ocupado = true; erro = ''; desenha();
      api('POST', '/amostra', { perfil: proposto }).then(function (j) { amostra = j; }).catch(function (e) { erro = msgErro(e); }).then(function () { ocupado = false; desenha(); });
    };
    var sv = $('#blSalva', el);
    if (sv) sv.onclick = function () {
      var modo = $('#blModo', el).value;
      roda(function () {
        return api('POST', '/perfil', { id: editId, nome: proposto.nome, perfil: proposto, modo: modo, ativo: true }).then(function () {
          aviso('Busca salva. Ela roda ' + esc(recorrTxt(proposto)) + '.'); proposto = null; amostra = null; editId = null; hist = [];
        });
      });
    };
    var nv = $('#blNav', el); if (nv) nv.onchange = function () { proposto.fontes = proposto.fontes || {}; proposto.fontes.navegador = nv.checked; if (!nv.checked) proposto.fontes.instagram = false; if (nv.checked && proposto.fontes.places === undefined) proposto.fontes.places = true; desenha(); };
    el.querySelectorAll('[name="blOnde"]').forEach(function (r) { r.onchange = function () { var s = r.value === 'servidor'; proposto.fontes = { servidor: s, navegador: !s, places: false, instagram: !!proposto.fontes.instagram }; amostra = null; desenha(); }; });
    var ch = $('#blChaveForm', el); if (ch) ch.onsubmit = function (ev) {
      ev.preventDefault(); var v = $('#blChave', el).value.trim(); if (!v || ocupado) return;
      roda(function () { return api('POST', '/servidor/chave', { token: v }).then(function () { aviso('Chave conferida e guardada. A busca automática está pronta.'); }); });
    };
    var ca = $('#blChaveApaga', el); if (ca) ca.onclick = function () { if (window.confirm('Remover a chave? A busca automática para de rodar.')) roda(function () { return api('POST', '/servidor/chave', { apagar: true }); }); };
    var ig = $('#blIg', el); if (ig) ig.onchange = function () { proposto.fontes.instagram = ig.checked; desenha(); };
    var m = $('#blModo', el); if (m && editId) { var p = st.perfis.filter(function (x) { return x.id === editId; })[0]; if (p) m.value = p.modo; }
    Array.prototype.forEach.call(el.querySelectorAll('[data-rodar]'), function (b) {
      b.onclick = function () { roda(function () { return api('POST', '/rodar', { id: b.getAttribute('data-rodar') }).then(function (j) { recado = { id: b.getAttribute('data-rodar'), txt: j.tarefa ? '' : (j.erros || []).join(' ') || ('Varredura pronta: ' + j.stats.novos + ' novos, ' + j.stats.atualizados + ' atualizados.') }; aviso(j.servidor ? 'Busca automática iniciada.' : j.tarefa ? 'Busca enviada para o seu Chrome.' : 'Varredura pronta: <b>' + j.stats.novos + '</b> novos, <b>' + j.stats.atualizados + '</b> atualizados.'); puxaContatos(); }); }); };
    });
    Array.prototype.forEach.call(el.querySelectorAll('[data-edita]'), function (b) {
      b.onclick = function () {
        var p = st.perfis.filter(function (x) { return x.id === b.getAttribute('data-edita'); })[0]; if (!p) return;
        editId = p.id; proposto = Object.assign({ nome: p.nome }, p.perfil); amostra = null;
        hist = [{ de: 'ia', txt: 'Esta é a busca "' + p.nome + '". O que você quer mudar?' }]; desenha();
        var t = $('#blTxt'); if (t) t.focus();
      };
    });
    el.querySelectorAll('[data-inclui]').forEach(function (b) {
      b.onclick = function () {
        var p = st.perfis.filter(function (x) { return x.id === b.getAttribute('data-inclui'); })[0], k = b.getAttribute('data-campo'), v = b.getAttribute('data-valor'); if (!p || ocupado) return;
        if (p.perfil[k].length >= 10) { aviso('Esta busca já tem 10 ' + k + '. Crie uma busca nova para <b>' + esc(v) + '</b>.'); return; }
        var n = Object.assign({}, p.perfil); n[k] = n[k].concat([v]);
        roda(function () {
          return api('POST', '/perfil', { id: p.id, nome: p.nome, perfil: n, modo: p.modo, ativo: p.ativo }).then(function () { return api('POST', '/rodar', { id: p.id }); }).then(function () { recado = null; aviso('<b>' + esc(v) + '</b> entrou na busca, e ela já está rodando.'); });
        });
      };
    });
    Array.prototype.forEach.call(el.querySelectorAll('[data-pausa]'), function (b) {
      b.onclick = function () {
        var p = st.perfis.filter(function (x) { return x.id === b.getAttribute('data-pausa'); })[0]; if (!p) return;
        roda(function () { return api('POST', '/perfil', { id: p.id, nome: p.nome, perfil: p.perfil, modo: p.modo, ativo: !p.ativo }); });
      };
    });
    Array.prototype.forEach.call(el.querySelectorAll('[data-apaga]'), function (b) {
      b.onclick = function () {
        var p = st.perfis.filter(function (x) { return x.id === b.getAttribute('data-apaga'); })[0];
        if (!p || !window.confirm('Apagar a busca "' + p.nome + '"? Os leads já aprovados continuam na Prospecção.')) return;
        roda(function () { return api('POST', '/perfil/apagar', { id: p.id }); });
      };
    });
    Array.prototype.forEach.call(el.querySelectorAll('[data-sel]'), function (c) {
      c.onchange = function () { sel[c.getAttribute('data-sel')][c.value] = c.checked; desenha(); };
    });
    Array.prototype.forEach.call(el.querySelectorAll('[data-ver-leads]'), function (b) { b.onclick = function () { puxaContatos(); AC().abreLeads(b.getAttribute('data-ver-leads'), true); }; });
    el.querySelectorAll('[data-ajuda]').forEach(function (d) { d.querySelector('summary').onclick = function () { ajudaAberta[d.getAttribute('data-ajuda')] = !d.open; }; });
    el.querySelectorAll('[data-copia-ext]').forEach(function (b) {
      b.onclick = function () { // o Chrome não deixa uma página abrir chrome://, só copiar
        Promise.resolve().then(function () { return navigator.clipboard.writeText('chrome://extensions'); }).then(function () { aviso('Endereço copiado. Cole na barra de endereço do Chrome.'); }, function () { aviso('Não consegui copiar. Digite <b>chrome://extensions</b> na barra de endereço.'); });
      };
    });
    var cb = $('#blCodigo', el); if (cb) cb.onclick = function () { roda(function () { return api('POST', '/extensao/codigo').then(function (j) { codigo = j; }); }); };
    Array.prototype.forEach.call(el.querySelectorAll('[data-desc-ext]'), function (b) {
      b.onclick = function () { if (window.confirm('Desconectar este navegador? A extensão para de receber tarefas.')) roda(function () { return api('POST', '/extensao/desconectar', { id: b.getAttribute('data-desc-ext') }).then(function () { codigo = null; }); }); };
    });
    Array.prototype.forEach.call(el.querySelectorAll('[data-rec-ok]'), function (b) {
      b.onclick = function () { roda(function () { return api('POST', '/receitas/aprovar', { id: b.getAttribute('data-rec-ok') }).then(function () { aviso('Receita aprovada. A próxima tarefa é o teste real.'); }); }); };
    });
    Array.prototype.forEach.call(el.querySelectorAll('[data-rec-no]'), function (b) {
      b.onclick = function () { roda(function () { return api('POST', '/receitas/recusar', { id: b.getAttribute('data-rec-no') }); }); };
    });
    function aprova(id, ids) {
      roda(function () {
        return api('POST', '/lote/aprovar', { id: id, itens: ids }).then(function (j) { aviso('<b>' + j.criados + '</b> lead(s) novo(s) na Prospecção e <b>' + j.atualizados + '</b> atualizado(s).', j.rodada && j.criados + j.atualizados ? { l: j.rodada } : null); puxaContatos(); });
      });
    }
    Array.prototype.forEach.call(el.querySelectorAll('[data-ap-sel]'), function (b) {
      b.onclick = function () { var id = b.getAttribute('data-ap-sel'); aprova(id, Object.keys(sel[id]).filter(function (k) { return sel[id][k]; })); };
    });
    Array.prototype.forEach.call(el.querySelectorAll('[data-ap-todos]'), function (b) { b.onclick = function () { aprova(b.getAttribute('data-ap-todos'), null); }; });
    Array.prototype.forEach.call(el.querySelectorAll('[data-desc]'), function (b) {
      b.onclick = function () { roda(function () { return api('POST', '/lote/descartar', { id: b.getAttribute('data-desc') }); }); };
    });
  }

  var css = document.createElement('style');
  css.textContent = '.bl-lista{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:12px;margin:10px 0}.bl-lista .bl-sp{margin:0}.bl-faixa{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:4px 6px 20px;font-size:13.5px;color:var(--sec)}.bl-pt{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--linha2);margin-right:8px}.bl-pt.on{background:var(--verde)}' +
    '.bl-onde{border:0;padding:0;margin:12px 0 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}.bl-onde legend{font-weight:700;font-size:14px;padding:0;margin-bottom:6px}.bl-op{display:flex;gap:10px;align-items:flex-start;padding:12px;border:1px solid var(--linha2);border-radius:12px;cursor:pointer}.bl-op.on{border-color:var(--ceu);background:color-mix(in srgb,var(--ceu) 9%,transparent)}.bl-op input{margin:3px 0 0}.bl-op b{display:block;font-size:14px}.bl-op.bl-op span small{display:block;margin:0;font-weight:400;font-size:13px;line-height:1.4;color:var(--sec)}.bl-ajuda a{color:var(--ceu-t,var(--ceu))}' +
    '.bl-chave{margin-top:12px}.bl-chave label{display:block;font-weight:700;font-size:14px;margin-bottom:6px}.bl-chave div{display:flex;gap:8px;flex-wrap:wrap}.bl-chave input{flex:1 1 220px;min-width:0;min-height:44px;padding:0 12px;border:1px solid var(--linha2);border-radius:10px;background:var(--papel);color:inherit;font:inherit;font-size:16px}' +
    '.bl-ajuda{border-top:1px solid var(--linha);padding:10px 0 0;margin-top:10px}.bl-ajuda summary{cursor:pointer;font-weight:700;font-size:14px}.bl-ajuda ol{margin:8px 0 0;padding-left:22px;font-size:14px;line-height:1.5}.bl-ajuda li{margin-bottom:6px;overflow-wrap:anywhere}' +
    '.bl-link{background:none;border:0;padding:0;font:inherit;font-weight:700;color:var(--ceu-t,#2f6fed);text-decoration:underline;cursor:pointer}' +
    '.bl-h{display:flex;justify-content:space-between;align-items:baseline;gap:8px}.bl-h small{font-size:12.5px;font-weight:600;color:var(--sec)}.bl-plus{font-size:11px;font-weight:800;background:#FFF2D6;color:#8a5a00;padding:3px 8px;border-radius:99px}' +
    '.bl-msg{padding:10px 12px;border-radius:12px;margin:8px 0;max-width:92%}.bl-msg.eu{background:#EEF3FF;margin-left:auto}.bl-msg.ia{background:#FFF7E3;border:1px solid #F5DFA8}.bl-msg small{display:block;font-size:11px;font-weight:700;color:#8a5a00;margin-bottom:3px}' +
    '.bl-perfil{border:1px solid var(--linha2);border-radius:12px;padding:10px 12px;margin:6px 0;background:var(--papel)}.bl-perfil dl{display:grid;grid-template-columns:96px 1fr;gap:3px 8px;font-size:13px}.bl-perfil dt{color:var(--sec)}.bl-chip{display:inline-block;padding:2px 9px;margin:0 6px 4px 0;border-radius:99px;background:var(--branco);border:1px solid var(--linha2);font-size:12px;font-weight:600}' +
    '.bl-prompt{display:flex;gap:8px;align-items:center;border:1px solid var(--linha2);border-radius:14px;padding:6px 6px 6px 14px;margin-top:10px}.bl-prompt input{flex:1;border:0;outline:0;font:inherit;background:none;min-width:0}.bl-send{width:34px;height:34px;border-radius:50%;background:var(--ink);color:#fff;font-size:17px}' +
    '.bl-bts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center}.bl-modo{font-size:13px;color:var(--sec);display:flex;gap:6px;align-items:center}.bl-modo select{padding:7px;border:1px solid var(--linha2);border-radius:9px;background:var(--branco)}' +
    '.bl-tab{width:100%;border-collapse:collapse;font-size:13px;margin-top:6px}.bl-tab th{text-align:left;font-size:11.5px;color:var(--sec);padding:6px;border-bottom:1px solid var(--linha)}.bl-tab td{padding:8px 6px;border-bottom:1px solid var(--linha)}' +
    '.bl-pulso{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--ceu);animation:blPulso 1.2s ease-in-out infinite}@keyframes blPulso{0%,100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--ceu) 55%,transparent)}50%{box-shadow:0 0 0 7px transparent}}@keyframes blVai{0%{left:-35%}100%{left:100%}}.bl-vel{color:var(--ambar);font-size:13px;margin:4px 0}@media (prefers-reduced-motion:reduce){.bl-pulso{animation:none}}' +
    '.bl-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:0}.bl-kpi{--cor:var(--ceu);min-width:0}.bl-kpi.navegador{--cor:var(--verde)}.bl-kpi+.bl-kpi{border-left:1px solid var(--linha);padding-left:16px}.bl-kpi:not(:last-child){padding-right:16px}.bl-kpi h2{display:flex;align-items:center;justify-content:flex-start;gap:7px;margin:0;font:inherit;font-size:13px;font-weight:700;color:var(--sec);white-space:nowrap}.bl-kpi h2::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:var(--cor)}.bl-kpi-n{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 7px;margin:4px 0 10px}.bl-kpi-n b{font-size:34px;line-height:1.1;font-weight:800;font-variant-numeric:tabular-nums}.bl-kpi-n span{font-size:12.5px;color:var(--sec)}' +
    '.bl-dias{display:flex;align-items:flex-end;gap:4px;min-height:82px;max-width:260px}.bl-dias div{flex:0 1 34px;min-width:0;text-align:center;font-size:11px;color:var(--sec)}.bl-dias b,.bl-dias span{display:block}.bl-dias b{color:var(--texto)}.bl-dias i{display:block;margin:3px 0 4px;border-radius:4px;background:var(--cor)}.bl-kpi p{margin:8px 0 0;font-size:13px;color:var(--sec)}.bl-kpi p b{color:var(--texto)}@media(max-width:359px){.bl-dias{gap:3px}.bl-dias span{font-size:8.5px}}' +
    '.bl-placar{display:grid;gap:12px;margin:12px 0;padding-top:12px;border-top:1px solid var(--linha)}.bl-fo{--cor:var(--ceu)}.bl-fo.navegador{--cor:var(--verde)}.bl-fo-t{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;color:var(--sec)}.bl-fo-t b{font-size:13.5px;color:var(--texto)}.bl-fo-t span{text-align:right}.bl-fo-t .bl-pulso{display:inline-block;margin-right:7px;background:var(--cor)}.bl-fo-l{display:flex;align-items:center;gap:10px;margin-top:4px}.bl-fo-l>b{min-width:20px;text-align:right;font-size:14px}.bl-fo-b{flex:1;height:8px;border-radius:9px;background:var(--linha);overflow:hidden;position:relative}.bl-fo-b i{display:block;height:100%;border-radius:9px;background:var(--cor)}.bl-fo.vivo .bl-fo-b::after{content:"";position:absolute;inset:0 auto 0 0;width:30%;border-radius:9px;background:var(--cor);opacity:.4;animation:blVai 1.6s ease-in-out infinite}@media (prefers-reduced-motion:reduce){.bl-fo.vivo .bl-fo-b::after{animation:none;width:100%;opacity:.25}}' +
    '.bl-novo{color:var(--verde)}.bl-atu{color:#B26A00}.bl-ex{color:var(--muted)}.bl-erro{color:var(--vermelho);font-size:13px;margin:8px 0}' +
    '.bl-sp{border:1px solid var(--linha);border-radius:12px;padding:12px;margin:10px 0}.bl-t{display:flex;justify-content:space-between;gap:8px}.bl-tag{font-size:11px;font-weight:700;padding:2px 8px;border-radius:99px;background:#E4F5EA;color:var(--verde)}.bl-tag.off{background:var(--papel);color:var(--sec)}.bl-s{color:var(--sec);font-size:12.5px;margin:3px 0 8px}' +
    '.bl-fim{margin-top:14px;padding-top:12px;border-top:1px solid var(--linha);font-size:14px}.bl-fim p{margin:4px 0 0}.bl-fim .btn{min-height:44px;max-width:100%;white-space:normal}' +
    '.bl-hoje{font-size:14px;color:var(--sec);margin-top:10px}.bl-hoje b{font-size:20px;color:var(--texto)}.bl-ver{margin:10px 0 0}' +
    '.bl-bar{height:6px;border-radius:9px;background:var(--linha);margin:8px 0 2px}.bl-bar i{display:block;height:100%;background:var(--ceu);border-radius:9px}.bl-meta{font-size:13.5px;margin-top:8px;color:var(--sec);display:flex;justify-content:space-between}.bl-del{color:var(--vermelho)}.bl-pre{background:var(--papel);border-radius:8px;padding:8px;font-size:11.5px;overflow:auto;max-height:200px;margin:6px 0}.bl-fontes{margin-top:8px}.bl-fontes .bl-modo{margin:4px 0}';
  css.textContent += '@media(max-width:760px){.bl-tab th:nth-child(5),.bl-tab td:nth-child(5){display:none}.bl-tab td{overflow-wrap:anywhere}}';
  css.textContent += 'html[data-tema="escuro"] .bl-msg.eu{background:#22345A}html[data-tema="escuro"] .bl-msg.ia{background:var(--sup2);border-color:var(--linha2)}html[data-tema="escuro"] .bl-msg small{color:var(--ambar)}html[data-tema="escuro"] .bl-send{background:var(--ceu)}html[data-tema="escuro"] .bl-tag:not(.off){background:rgba(31,157,85,.18)}html[data-tema="escuro"] .bl-atu{color:var(--ambar)}';
  document.head.appendChild(css);

  window.BuscaLeadsUI = {
    vista: function (host, k, cb) { // k: aba da página Leads; planilha e roteiros só querem saber do plus e do que há para aprovar
      var logado = window.Nuvem && Nuvem.logado();
      aoMudar = cb;
      if (k !== 'busca' && k !== 'extensao') {
        if (logado && st) cb(resumo()); else if (logado && !carregando) carrega();
        return;
      }
      var ja = document.getElementById('blRaiz');
      if (ja && ja.getAttribute('data-ok') === '1') return; // a sincronização pede para redesenhar: não perde o que está sendo digitado
      parte = k;
      host.innerHTML = '<div id="blRaiz"></div>';
      if (!logado) { document.getElementById('blRaiz').innerHTML = '<section class="painel"><p class="nota-bot">Entre na sua conta para usar a busca de leads.</p></section>'; return; }
      if (!carregando) { var p = carrega(); desenha(); return p; }
      desenha();
    },
  };
})();
