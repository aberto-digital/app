/* =====================================================================
   AbertoCore: abas "Buscar com a IA" e "Extensão do Chrome" da página Leads (plus).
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
    if (f.servidor) return 'Servidor: Google Maps' + (f.instagram ? ' + Instagram' : '');
    if (f.places !== false) a.push('Google Places'); if (f.apify) a.push('Instagram (extra)');
    if (f.navegador) a.push('Meu navegador' + (f.instagram ? ' + Instagram' : ''));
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
        (st.servidor ? blocoOnde() : '<div class="bl-fontes"><label class="bl-modo"><input type="checkbox" id="blNav"' + (proposto.fontes && proposto.fontes.navegador ? ' checked' : '') + '> Buscar também no meu navegador (extensão do Chrome, sem custo de API)</label>' +
        (proposto.fontes && proposto.fontes.navegador ? '<label class="bl-modo"><input type="checkbox" id="blIg"' + (proposto.fontes.instagram ? ' checked' : '') + '> Incluir Instagram</label>' + (proposto.fontes.instagram ? '<p class="bl-erro">O Instagram proíbe coleta automatizada e pode limitar a sua conta. A extensão só lê, devagar e com teto baixo, mas o risco é seu. Você vê o aviso completo ao conectar a extensão.</p>' : '') : '') + '</div>') +
        '<div class="bl-bts"><label class="bl-modo">Aprovação <select id="blModo"><option value="manual">Eu aprovo cada varredura</option><option value="auto">Automática</option></select></label>' +
        (noServidor(proposto) ? '' : '<button class="btn" id="blAmostra"' + (ocupado ? ' disabled' : '') + '>Rodar amostra</button>') +
        '<button class="btn pri" id="blSalva"' + (ocupado ? ' disabled' : '') + '>' + (editId ? 'Salvar alterações' : 'Salvar e rodar todo dia') + '</button></div></div>';
    }
    return '<section class="painel"><h2 class="bl-h">' + (editId ? 'Ajustar busca' : 'Nova busca') + '<small>conversa com a IA</small></h2>' +
      (msgs || '<p class="nota-bot">Conte quem você quer encontrar: o ramo, a cidade, quantos leads por dia e com que frequência. Ex.: "salões e barbearias em Arujá, 10 por dia, todo dia às 7h".</p>') + prop +
      (erro ? '<p class="bl-erro">' + esc(erro) + '</p>' : '') +
      '<form id="blForm" class="bl-prompt"><input id="blTxt" type="text" placeholder="Descreva ou ajuste a busca…" autocomplete="off"' + (ocupado ? ' disabled' : '') + '><button class="bl-send" aria-label="Enviar"' + (ocupado ? ' disabled' : '') + '>↑</button></form></section>';
  }
  // Onde a busca roda (só para quem tem a busca pelo servidor ligada).
  function noServidor(p) { return !!(p && p.fontes && p.fontes.servidor); }
  function blocoOnde() {
    var f = proposto.fontes = proposto.fontes || {}, op = function (v, on, t, d) { return '<label class="bl-op' + (on ? ' on' : '') + '"><input type="radio" name="blOnde" value="' + v + '"' + (on ? ' checked' : '') + '><span><b>' + t + '</b><small>' + d + '</small></span></label>'; };
    return '<fieldset class="bl-onde"><legend>Onde rodar</legend>' +
      op('servidor', !!f.servidor, 'Servidor', 'Roda sozinha, com o computador desligado. Usa a cota do Apify; se ela acabar antes da meta, o seu Chrome continua.') +
      op('navegador', !f.servidor, 'Meu Chrome', 'Usa a extensão, sem custo. O Chrome precisa ficar aberto.') + '</fieldset>' +
      '<div class="bl-fontes"><label class="bl-modo"><input type="checkbox" id="blIg"' + (f.instagram ? ' checked' : '') + '> Incluir Instagram</label></div>' +
      (f.servidor && !st.servidor.chave ? '<p class="bl-erro">Falta a chave do Apify para esta busca rodar. <button class="bl-link" data-ir="extensao">Colocar a chave</button></p>' : '') +
      (!f.servidor && f.instagram ? '<p class="bl-erro">O Instagram proíbe coleta automatizada e pode limitar a sua conta. A extensão só lê, devagar e com teto baixo, mas o risco é seu.</p>' : '');
  }
  function usd(n) { return 'US$ ' + (Number(n) || 0).toFixed(2).replace('.', ','); }
  function blocoServidor() {
    var s = st.servidor; if (!s || !st.agencia) return '';
    var c = s.cota, pct = c ? Math.min(100, Math.round(c.usado / c.teto * 100)) : 0;
    return '<section class="painel"><h2 class="bl-h">Busca pelo servidor<small>' + (s.chave ? 'pronta' : 'falta a chave') + '</small></h2>' +
      '<p class="nota-bot">Lê o Google Maps, o Google e perfis públicos do Instagram pelo Apify, sem o seu login e sem o Chrome aberto. Só a abertodigital vê esta parte.</p>' +
      (c ? '<div class="bl-bar"><i style="width:' + pct + '%"></i></div><div class="bl-meta"><span>Cota do mês: ' + usd(c.usado) + ' de ' + usd(c.teto) + '</span><span>' + (c.fim ? 'Renova em ' + esc(new Date(Date.parse(c.fim) + 1000).toLocaleDateString('pt-BR')) : '') + '</span></div>' : '') +
      '<p class="nota-bot">Ao chegar em ' + usd(c ? c.teto : 4.75) + ', a busca para até a cota renovar.</p>' +
      (s.chave ? '<div class="bl-bts"><button class="btn bl-del" id="blChaveApaga"' + (ocupado ? ' disabled' : '') + '>Remover a chave</button></div>' :
        '<form id="blChaveForm" class="bl-chave"><label for="blChave">Chave do Apify</label><div><input id="blChave" type="password" autocomplete="off" spellcheck="false" placeholder="apify_api_…"' + (ocupado ? ' disabled' : '') + '><button class="btn pri"' + (ocupado ? ' disabled' : '') + '>Salvar chave</button></div></form>' +
        ajuda('chave', 'Como pegar a chave', true, [
          'Crie a conta gratuita em <a href="https://console.apify.com/sign-up" target="_blank" rel="noopener">console.apify.com</a>. Não precisa de cartão.',
          'Abra <a href="https://console.apify.com/settings/integrations" target="_blank" rel="noopener">Settings, API &amp; Integrations</a>.',
          'Copie o token pessoal (Personal API token), que começa com apify_api_.',
          'Cole no campo acima e clique em <b>Salvar chave</b>. O app confere na hora e guarda só no servidor.'])) + '</section>';
  }
  // O que aconteceu com a busca pelo navegador: sem isso "Rodar agora" parece não fazer nada.
  function situacaoBusca(p) {
    if (recado && recado.id === p.id && recado.txt) return '<p class="nota-bot">' + esc(recado.txt) + '</p>';
    var srv = noServidor(p.perfil);
    if (!srv && !(p.perfil.fontes && p.perfil.fontes.navegador)) return '';
    if (srv && !(st.servidor && st.servidor.chave)) return '<p class="bl-erro">Falta a chave do Apify para esta busca rodar. <button class="bl-link" data-ir="extensao">Colocar a chave</button></p>';
    var t = ext && ext.tarefas.filter(function (x) { return x.perfil_id === p.id; })[0];
    if (!srv && ext && !ext.extensoes.length) return '<p class="bl-erro">Conecte a extensão do Chrome para esta busca rodar. <button class="bl-link" data-ir="extensao">Conectar</button></p>';
    if (!t) return '';
    if (esperaHora(t)) { // bateu o teto por hora sem chegar à meta: volta sozinha
      var a = t.resultado || {}, h0 = p.stats && p.stats.hoje && p.stats.hoje.dia === st.dia ? p.stats.hoje.novos : 0;
      return '<p class="nota-bot">' + (h0 ? '<b>' + h0 + (h0 === 1 ? ' lead novo' : ' leads novos') + '</b> até agora' : 'Nenhum lead novo até agora') + (a.atualizados ? ' e ' + a.atualizados + (a.atualizados === 1 ? ' contato' : ' contatos') + ' com dados novos' : '') + '. A busca continua sozinha às ' + horaTxt(t.depois) + ', com o Chrome aberto.' + (h0 ? { espera: ' O que já chegou espera a sua aprovação nesta tela.', leads: ' ' + verLeads(t), revisto: ' Você já revisou o que chegou.' }[ondeEstao(p, t)] : '') + '</p>';
    }
    if (t.estado === 'pendente' && t.passou) return '<p class="nota-bot">O limite do Apify acabou antes da meta. ' + (chromeAberto() ? 'O seu Chrome continua a busca em até 1 minuto.' : '<b>Abra o Chrome no computador</b> para a busca continuar por ele ainda hoje.') + '</p>';
    if (t.estado === 'pendente' && t.onde === 'servidor') return '<p class="nota-bot">Na fila: o servidor começa em até 1 minuto. Pode fechar o app e o computador.</p>';
    if (t.estado === 'pendente') return '<p class="nota-bot">Na fila: a extensão começa em até 1 minuto, com o Chrome aberto.</p>';
    if (t.estado === 'em_andamento') return aoVivo(t.progresso, t.iniciada, t.onde === 'servidor', !!st.servidor);
    if (t.estado === 'falhou') return '<p class="bl-erro">A busca de hoje falhou: ' + esc(motivoTxt(t.motivo)) + ' Clique em Rodar agora para tentar de novo.</p>';
    if (t.dia !== st.dia) return '';
    var r = t.resultado, mot = t.motivo ? ' ' + esc(t.motivo) : '';
    if (!r) return '<p class="nota-bot">Busca de hoje concluída.' + mot + '</p>';
    var pl = function (n, um, muitos) { return n + ' ' + (n === 1 ? um : muitos); }, partes = [];
    if (r.novos) partes.push('<b>' + pl(r.novos, 'lead novo', 'leads novos') + '</b>');
    if (r.atualizados) partes.push(pl(r.atualizados, 'contato com dados novos', 'contatos com dados novos'));
    if (!partes.length) return '<p class="nota-bot">Busca concluída sem leads novos' + (r.existentes ? ': ' + pl(r.existentes, 'encontrado já estava', 'encontrados já estavam') + ' na sua base' : ' para os filtros (' + esc(filtrosTxt(p.perfil)) + ')') + '.' + mot + '</p>';
    return '<p class="nota-bot">Busca concluída: ' + partes.join(' e ') + { espera: ', esperando a sua aprovação nesta tela.', leads: ' em Conversas > Leads. ' + verLeads(t), revisto: '. Você já revisou esta lista.' }[ondeEstao(p, t)] + mot + '</p>';
  }
  // Busca rodando agora: barra animada, o que a extensão está lendo e quanto já leu (vem da extensão a cada poucos segundos).
  // Placar de hoje de cada um dentro da busca: o que o servidor (Apify) trouxe e o que o Chrome trouxe.
  function chromeAberto() { return !!ext && ext.extensoes.some(function (x) { return Date.parse(String(x.ultimo_uso).replace(' ', 'T')) > Date.now() - 5 * 60000; }); }
  function placar(p) {
    if (!st.servidor || !ext) return '';
    var srv = noServidor(p.perfil); if (!srv && !(p.perfil.fontes && p.perfil.fontes.navegador)) return '';
    var t = ext.tarefas.filter(function (x) { return x.perfil_id === p.id && x.dia === st.dia; })[0] || null;
    var por = (t && t.por) || {}, agora = t ? t.onde : '', alvo = (t && t.alvo) || p.perfil.meta;
    var h = p.stats && p.stats.hoje; if (t && !t.por && h && h.dia === st.dia) por.navegador = { novos: h.novos || 0, lidos: 0 }; // tarefa de antes do placar: veio do Chrome
    var fim = function () { return { concluida: 'terminou por hoje', falhou: 'parou com erro' }[t.estado]; };
    var linha = function (k, nome, estado) {
      var d = por[k] || { novos: 0, lidos: 0 }, vivo = !!t && agora === k && t.estado === 'em_andamento', pr = (vivo && t.progresso) || {};
      var lidos = k === 'servidor' ? Math.max(d.lidos, pr.lidos || 0) : d.lidos + (pr.lidos || 0), pct = Math.min(100, Math.round(d.novos / alvo * 100));
      return '<div class="bl-fo ' + k + (vivo ? ' vivo' : '') + '"><div class="bl-fo-t"><b>' + nome + '</b><span>' + (vivo ? '<i class="bl-pulso"></i>buscando agora' : estado) + '</span></div>' +
        '<div class="bl-fo-b" role="progressbar" aria-label="' + nome + '" aria-valuemin="0" aria-valuemax="' + alvo + '" aria-valuenow="' + d.novos + '"><i style="width:' + pct + '%"></i></div>' +
        '<div class="bl-fo-n"><span><b>' + d.novos + '</b> ' + (d.novos === 1 ? 'lead novo' : 'leads novos') + '</span><span>' + lidos + (lidos === 1 ? ' lido' : ' lidos') + '</span></div></div>';
    };
    var o = '';
    if (srv || por.servidor) o += linha('servidor', 'Servidor (Apify)', !st.servidor.chave ? 'falta a chave' : !t ? 'ainda não rodou hoje' : agora === 'servidor' ? fim() || 'na fila' : t.passou ? 'limite atingido' : 'já rodou hoje');
    o += linha('navegador', 'Meu Chrome', !ext.extensoes.length ? 'não conectado' : agora !== 'navegador' ? (srv ? 'entra se o limite do Apify acabar' : 'ainda não rodou hoje') : fim() || (esperaHora(t) ? 'volta às ' + horaTxt(t.depois) : chromeAberto() ? 'na fila' : 'esperando o Chrome abrir'));
    return '<div class="bl-placar">' + o + '</div>';
  }
  function aoVivo(pr, iniciada, srv, comPlacar) {
    var seg = pr && pr.em ? Math.max(0, Math.round((Date.now() - Date.parse(pr.em)) / 1000)) : null;
    var txt = pr && pr.texto ? esc(pr.texto) : srv ? 'Começando a busca' : 'Abrindo a janela da busca';
    var cont = pr ? (comPlacar ? '' : '<span><b>' + (pr.lidos || 0) + '</b> lidos</span>') + '<span><b>' + (pr.candidatos || 0) + '</b> candidatos</span>' : '';
    var ini = iniciada ? '<span>desde ' + horaTxt(iniciada) + '</span>' : '';
    var vel = seg !== null && seg > 180 ? '<span class="bl-vel">sem sinal ' + (srv ? 'do servidor' : 'da extensão') + ' há ' + Math.round(seg / 60) + ' min' + (srv ? '' : ': confira se o Chrome está aberto') + '</span>' : '';
    return '<div class="bl-vivo" role="status"><div class="bl-vivo-t"><i class="bl-pulso"></i><b>Buscando agora</b></div><div class="bl-vivo-x">' + txt + '</div>' + (comPlacar ? '' : '<div class="bl-vivo-b"><i></i></div>') + '<div class="bl-vivo-n">' + cont + ini + vel + '</div><div class="bl-vivo-d">Pode fechar o aplicativo ou usar o celular: quando a busca terminar, você recebe um aviso aqui e uma notificação.' + (srv ? ' A busca roda no servidor: pode desligar o computador.' : ' Não feche a janela da busca no computador.') + '</div></div>';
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
  function motivoTxt(m) {
    m = String(m || '');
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
  function cartaoPerfil(p) {
    var s = p.stats || {}, h = s.hoje && s.hoje.dia === st.dia ? s.hoje : null, meta = p.perfil.meta;
    var pct = h ? Math.min(100, Math.round(h.novos / meta * 100)) : 0;
    return '<div class="bl-sp"><div class="bl-t"><b>' + esc(p.nome) + '</b><span class="bl-tag' + (p.ativo ? '' : ' off') + '">' + (p.ativo ? 'Ativa' : 'Pausada') + '</span></div>' +
      '<div class="bl-s">' + esc((p.perfil.cidades || []).join(', ')) + ' · ' + esc(filtrosTxt(p.perfil)) + ' · ' + esc(recorrTxt(p.perfil)) + '</div>' +
      '<div class="bl-num"><div><b>' + (s.encontrados || 0) + '</b><span>encontrados</span></div><div><b>' + (s.novos || 0) + '</b><span>novos</span></div><div><b>' + (s.atualizados || 0) + '</b><span>atualizados</span></div><div><b>' + (s.aprovados || 0) + '</b><span>aprovados</span></div></div>' +
      '<div class="bl-bar"><i style="width:' + pct + '%"></i></div><div class="bl-meta"><span>Hoje: ' + (h ? h.novos : 0) + ' de ' + meta + ' (meta)</span><span>Aprovação ' + (p.modo === 'auto' ? 'automática' : 'manual') + '</span></div>' +
      placar(p) + situacaoBusca(p) +
      '<div class="bl-bts"><button class="btn" data-rodar="' + p.id + '"' + (ocupado ? ' disabled' : '') + '>Rodar agora</button><button class="btn" data-edita="' + p.id + '">Editar</button><button class="btn" data-pausa="' + p.id + '">' + (p.ativo ? 'Pausar' : 'Reativar') + '</button><button class="btn bl-del" data-apaga="' + p.id + '">Apagar</button></div></div>';
  }
  function blocoSalvas() {
    var ativas = st.perfis.filter(function (p) { return p.ativo; }).length;
    return '<section class="painel"><h2 class="bl-h">Buscas salvas<small>' + ativas + ' ativa(s)</small></h2>' +
      (st.perfis.length ? '<div class="bl-lista">' + st.perfis.map(cartaoPerfil).join('') + '</div>' : '<p class="nota-bot">Nenhuma busca salva ainda. Crie a primeira na conversa acima.</p>') +
      '<p class="nota-bot">Uso do plano neste mês: ' + st.usado + ' de ' + st.teto + ' leads. Os aprovados vão para Conversas > Leads.</p></section>';
  }
  function blocoLote(l) {
    var p = st.perfis.filter(function (x) { return x.id === l.perfil_id; })[0];
    var s = sel[l.id] = sel[l.id] || (function () { var o = {}; l.itens.forEach(function (c) { if (c.situacao !== 'existente') o[c.id] = true; }); return o; })();
    var n = Object.keys(s).filter(function (k) { return s[k]; }).length;
    var rot = { novo: '<b class="bl-novo">Novo</b>', atualizacao: '<b class="bl-atu">Atualização: + ' + 'dados</b>', existente: '<span class="bl-ex">Já existia, sem novidade</span>' };
    return '<section class="painel"><h2 class="bl-h">Para aprovar · ' + esc(p ? p.nome : 'busca') + '<small>varredura de ' + esc(l.dia.split('-').reverse().join('/')) + '</small></h2>' +
      (l.erros.length ? '<p class="bl-erro">' + esc(l.erros.join(' ')) + '</p>' : '') +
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
        'Na aba <b>Buscar com a IA</b>, crie uma busca, ou clique em <b>Editar</b> em uma salva, e marque <b>' + (st.servidor ? 'Meu Chrome' : 'Buscar também no meu navegador') + '</b>. Ela roda com o Chrome aberto.']) +
      ajuda('atualizar', 'Como atualizar', false, [
        'Abra ' + pag + ' e veja a versão da extensão do AbertoCore. Se já for ' + VERSAO_EXT + ', está tudo certo.',
        'Se for menor, baixe o arquivo e substitua os arquivos da pasta onde você instalou pelos novos.',
        'Em chrome://extensions, clique no botão de recarregar da extensão. Ela continua conectada.']);
  }
  function blocoExtensao() {
    var conectada = ext && ext.extensoes.length;
    var u = ext && ext.tarefas.filter(function (x) { return x.onde !== 'servidor'; })[0];
    return '<section class="painel"><h2 class="bl-h">Extensão do Chrome<small>' + (conectada ? 'conectada' : 'não conectada') + '</small></h2>' +
      '<p class="nota-bot">Busca no seu navegador, com o seu login, sem custo de API. Só lê (Google Maps, Google e, se você ligar, Instagram) e funciona com o Chrome aberto. Os leads chegam na aba <button class="bl-link" data-ir="busca">Buscar com a IA</button>.</p>' +
      (conectada ? ext.extensoes.map(function (x) { return '<div class="bl-sp"><div class="bl-t"><b>' + esc(x.nome) + '</b><button class="btn bl-del" data-desc-ext="' + x.id + '">Desconectar</button></div><div class="bl-s">Última vez: ' + esc(x.ultimo_uso ? new Date(x.ultimo_uso).toLocaleString('pt-BR') : '—') + '</div></div>'; }).join('') : '') +
      (u ? '<p class="nota-bot">Última tarefa (' + esc(u.dia.split('-').reverse().join('/')) + '): ' + esc({ pendente: 'esperando a extensão', em_andamento: 'em andamento', concluida: 'concluída', falhou: 'falhou' }[u.estado] || u.estado) + (u.motivo ? ' · ' + esc(motivoTxt(u.motivo)) : '') + '</p>' : '') +
      (codigo ? '<div class="bl-perfil"><p style="margin:0 0 6px">Cole este código na extensão (vale ' + codigo.expira_em_min + ' minutos, uso único):</p><p style="font:700 22px/1.2 ui-monospace,monospace;letter-spacing:2px;margin:0">' + esc(codigo.codigo) + '</p></div>' : '') +
      (erro ? '<p class="bl-erro">' + esc(erro) + '</p>' : '') +
      '<div class="bl-bts"><a class="btn' + (conectada ? '' : ' pri') + '" id="blBaixa" href="' + ZIP_EXT + '" download="extensao-abertocore.zip">Baixar a extensão</a><button class="btn' + (conectada ? ' pri' : '') + '" id="blCodigo"' + (ocupado ? ' disabled' : '') + '>' + (conectada ? 'Conectar outro navegador' : 'Conectar extensão') + '</button></div>' +
      blocoInstalar(conectada) + '</section>';
  }
  function faixaExtensao() { // a configuração tem aba própria; aqui só o estado
    if (st.servidor) { var s = st.servidor; return '<div class="bl-faixa"><span><i class="bl-pt' + (s.chave ? ' on' : '') + '"></i>' + (s.chave ? 'Busca pelo servidor pronta' + (s.cota ? ' · ' + usd(s.cota.usado) + ' de ' + usd(s.cota.teto) + ' neste mês' : '') : 'Coloque a chave do Apify para buscar sem o Chrome aberto') + '</span><button class="bl-link" data-ir="extensao">Configurar</button></div>'; }
    if (!ext) return '';
    var on = ext.extensoes.length;
    return '<div class="bl-faixa"><span><i class="bl-pt' + (on ? ' on' : '') + '"></i>' + (on ? 'Extensão do Chrome conectada' : 'Conecte a extensão do Chrome para buscar no seu navegador, sem custo de API') + '</span><button class="bl-link" data-ir="extensao">' + (on ? 'Configurar' : 'Instalar e conectar') + '</button></div>';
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
    else el.innerHTML = parte === 'extensao' ? blocoReceitas() + blocoServidor() + blocoExtensao() : blocoConversa() + st.lotes.map(blocoLote).join('') + blocoSalvas() + faixaExtensao();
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
      roda(function () { return api('POST', '/servidor/chave', { token: v }).then(function () { aviso('Chave conferida e guardada. A busca pelo servidor está pronta.'); }); });
    };
    var ca = $('#blChaveApaga', el); if (ca) ca.onclick = function () { if (window.confirm('Remover a chave do Apify? As buscas pelo servidor param de rodar.')) roda(function () { return api('POST', '/servidor/chave', { apagar: true }); }); };
    var ig = $('#blIg', el); if (ig) ig.onchange = function () { proposto.fontes.instagram = ig.checked; desenha(); };
    var m = $('#blModo', el); if (m && editId) { var p = st.perfis.filter(function (x) { return x.id === editId; })[0]; if (p) m.value = p.modo; }
    Array.prototype.forEach.call(el.querySelectorAll('[data-rodar]'), function (b) {
      b.onclick = function () { roda(function () { return api('POST', '/rodar', { id: b.getAttribute('data-rodar') }).then(function (j) { recado = { id: b.getAttribute('data-rodar'), txt: j.tarefa ? '' : (j.erros || []).join(' ') || ('Varredura pronta: ' + j.stats.novos + ' novos, ' + j.stats.atualizados + ' atualizados.') }; aviso(j.servidor ? 'Busca enviada para o servidor.' : j.tarefa ? 'Busca enviada para a extensão do Chrome.' : 'Varredura pronta: <b>' + j.stats.novos + '</b> novos, <b>' + j.stats.atualizados + '</b> atualizados.'); puxaContatos(); }); }); };
    });
    Array.prototype.forEach.call(el.querySelectorAll('[data-edita]'), function (b) {
      b.onclick = function () {
        var p = st.perfis.filter(function (x) { return x.id === b.getAttribute('data-edita'); })[0]; if (!p) return;
        editId = p.id; proposto = Object.assign({ nome: p.nome }, p.perfil); amostra = null;
        hist = [{ de: 'ia', txt: 'Esta é a busca "' + p.nome + '". O que você quer mudar?' }]; desenha();
        var t = $('#blTxt'); if (t) t.focus();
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
    '.bl-onde{border:0;padding:0;margin:12px 0 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}.bl-onde legend{font-weight:700;font-size:14px;padding:0;margin-bottom:6px}.bl-op{display:flex;gap:10px;align-items:flex-start;padding:12px;border:1px solid var(--linha2);border-radius:12px;cursor:pointer}.bl-op.on{border-color:var(--ceu);background:color-mix(in srgb,var(--ceu) 9%,transparent)}.bl-op input{margin:3px 0 0}.bl-op b{display:block;font-size:14px}.bl-op span small{display:block;margin:0;font-weight:400;font-size:13px;line-height:1.4;color:var(--sec)}.bl-ajuda a{color:var(--ceu)}' +
    '.bl-chave{margin-top:12px}.bl-chave label{display:block;font-weight:700;font-size:14px;margin-bottom:6px}.bl-chave div{display:flex;gap:8px;flex-wrap:wrap}.bl-chave input{flex:1 1 220px;min-width:0;min-height:44px;padding:0 12px;border:1px solid var(--linha2);border-radius:10px;background:var(--papel);color:inherit;font:inherit;font-size:16px}' +
    '.bl-ajuda{border-top:1px solid var(--linha);padding:10px 0 0;margin-top:10px}.bl-ajuda summary{cursor:pointer;font-weight:700;font-size:14px}.bl-ajuda ol{margin:8px 0 0;padding-left:22px;font-size:14px;line-height:1.5}.bl-ajuda li{margin-bottom:6px;overflow-wrap:anywhere}' +
    '.bl-link{background:none;border:0;padding:0;font:inherit;font-weight:700;color:var(--azul,#2f6fed);text-decoration:underline;cursor:pointer}' +
    '.bl-h{display:flex;justify-content:space-between;align-items:baseline;gap:8px}.bl-h small{font-size:12.5px;font-weight:600;color:var(--sec)}.bl-plus{font-size:11px;font-weight:800;background:#FFF2D6;color:#8a5a00;padding:3px 8px;border-radius:99px}' +
    '.bl-msg{padding:10px 12px;border-radius:12px;margin:8px 0;max-width:92%}.bl-msg.eu{background:#EEF3FF;margin-left:auto}.bl-msg.ia{background:#FFF7E3;border:1px solid #F5DFA8}.bl-msg small{display:block;font-size:11px;font-weight:700;color:#8a5a00;margin-bottom:3px}' +
    '.bl-perfil{border:1px solid var(--linha2);border-radius:12px;padding:10px 12px;margin:6px 0;background:var(--papel)}.bl-perfil dl{display:grid;grid-template-columns:96px 1fr;gap:3px 8px;font-size:13px}.bl-perfil dt{color:var(--sec)}.bl-chip{display:inline-block;padding:2px 9px;margin:0 6px 4px 0;border-radius:99px;background:var(--branco);border:1px solid var(--linha2);font-size:12px;font-weight:600}' +
    '.bl-prompt{display:flex;gap:8px;align-items:center;border:1px solid var(--linha2);border-radius:14px;padding:6px 6px 6px 14px;margin-top:10px}.bl-prompt input{flex:1;border:0;outline:0;font:inherit;background:none;min-width:0}.bl-send{width:34px;height:34px;border-radius:50%;background:var(--ink);color:#fff;font-size:17px}' +
    '.bl-bts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center}.bl-modo{font-size:13px;color:var(--sec);display:flex;gap:6px;align-items:center}.bl-modo select{padding:7px;border:1px solid var(--linha2);border-radius:9px;background:var(--branco)}' +
    '.bl-tab{width:100%;border-collapse:collapse;font-size:13px;margin-top:6px}.bl-tab th{text-align:left;font-size:11.5px;color:var(--sec);padding:6px;border-bottom:1px solid var(--linha)}.bl-tab td{padding:8px 6px;border-bottom:1px solid var(--linha)}' +
    '.bl-vivo{margin:10px 0;padding:12px;border-radius:12px;background:color-mix(in srgb,var(--ceu) 9%,transparent);border:1px solid color-mix(in srgb,var(--ceu) 35%,transparent)}.bl-vivo-t{display:flex;align-items:center;gap:8px;font-size:14px}.bl-pulso{width:9px;height:9px;border-radius:50%;background:var(--ceu);animation:blPulso 1.2s ease-in-out infinite}@keyframes blPulso{0%,100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--ceu) 55%,transparent)}50%{box-shadow:0 0 0 7px transparent}}.bl-vivo-x{font-size:13.5px;margin:6px 0 8px;overflow-wrap:anywhere}.bl-vivo-b{height:5px;border-radius:9px;background:var(--linha);overflow:hidden;position:relative}.bl-vivo-b i{position:absolute;inset:0 auto 0 0;width:35%;border-radius:9px;background:var(--ceu);animation:blVai 1.6s ease-in-out infinite}@keyframes blVai{0%{left:-35%}100%{left:100%}}.bl-vivo-n{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12.5px;color:var(--sec);margin-top:8px}.bl-vivo-n b{color:var(--texto)}.bl-vel{color:#B26A00}.bl-vivo-d{font-size:11.5px;color:var(--muted);margin-top:6px}@media (prefers-reduced-motion:reduce){.bl-pulso,.bl-vivo-b i{animation:none}.bl-vivo-b i{width:100%}}' +
    '.bl-placar{display:grid;gap:12px;margin:12px 0;padding-top:12px;border-top:1px solid var(--linha)}.bl-fo{--cor:var(--ceu)}.bl-fo.navegador{--cor:var(--verde)}.bl-fo-t,.bl-fo-n{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;color:var(--sec)}.bl-fo-t b{font-size:13.5px;color:var(--texto)}.bl-fo-t span{text-align:right}.bl-fo-t .bl-pulso{display:inline-block;margin-right:7px;background:var(--cor)}.bl-fo-n b{color:var(--texto)}.bl-fo-b{height:8px;border-radius:9px;background:var(--linha);margin:5px 0 4px;overflow:hidden;position:relative}.bl-fo-b i{display:block;height:100%;border-radius:9px;background:var(--cor)}.bl-fo.vivo .bl-fo-b::after{content:"";position:absolute;inset:0 auto 0 0;width:30%;border-radius:9px;background:var(--cor);opacity:.4;animation:blVai 1.6s ease-in-out infinite}@media (prefers-reduced-motion:reduce){.bl-fo.vivo .bl-fo-b::after{animation:none;width:100%;opacity:.25}}' +
    '.bl-novo{color:var(--verde)}.bl-atu{color:#B26A00}.bl-ex{color:var(--muted)}.bl-erro{color:var(--vermelho);font-size:13px;margin:8px 0}' +
    '.bl-sp{border:1px solid var(--linha);border-radius:12px;padding:12px;margin:10px 0}.bl-t{display:flex;justify-content:space-between;gap:8px}.bl-tag{font-size:11px;font-weight:700;padding:2px 8px;border-radius:99px;background:#E4F5EA;color:var(--verde)}.bl-tag.off{background:var(--papel);color:var(--sec)}.bl-s{color:var(--sec);font-size:12.5px;margin:3px 0 8px}' +
    '.bl-num{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;text-align:center}.bl-num div{background:var(--papel);border-radius:8px;padding:6px 2px}.bl-num b{display:block;font-size:16px}.bl-num span{font-size:10.5px;color:var(--sec)}' +
    '.bl-bar{height:6px;border-radius:9px;background:var(--linha);margin:8px 0 2px}.bl-bar i{display:block;height:100%;background:var(--ceu);border-radius:9px}.bl-meta{font-size:12px;color:var(--sec);display:flex;justify-content:space-between}.bl-del{color:var(--vermelho)}.bl-pre{background:var(--papel);border-radius:8px;padding:8px;font-size:11.5px;overflow:auto;max-height:200px;margin:6px 0}.bl-fontes{margin-top:8px}.bl-fontes .bl-modo{margin:4px 0}';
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
