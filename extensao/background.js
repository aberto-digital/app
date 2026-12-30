/* AbertoCore: service worker da extensão. A cada minuto pergunta ao servidor se há tarefa, executa uma por vez e devolve o resultado.
   Só lê páginas: nunca clica em seguir, curtir, comentar nem envia mensagem. Para ao primeiro sinal de bloqueio. */
importScripts('limites.js');
var API = 'https://api.abertodigital.com/api/abertocore/busca/extensao';
var rodando = false;

function guarda(o) { return chrome.storage.local.set(o); }
function le(ks) { return chrome.storage.local.get(ks); }
function espera(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
async function api(metodo, caminho, corpo) {
  var s = await le(['token']);
  var r = await fetch(API + caminho, { method: metodo, headers: { 'Content-Type': 'application/json', 'X-Ext-Token': s.token || '' }, body: corpo ? JSON.stringify(corpo) : undefined });
  var j = await r.json().catch(function () { return {}; });
  if (r.status === 401) { await guarda({ token: '' }); throw new Error('desconectada'); }
  if (!r.ok) throw new Error(j.message || ('Erro ' + r.status));
  return j;
}

// ---------- leitura de páginas ----------
async function carregaReceitas() {
  var s = await le(['receitas', 'receitasEm', 'receitasV']), v = chrome.runtime.getManifest().version;
  if (s.receitas && s.receitasV === v && Date.now() - (s.receitasEm || 0) < 3600000) return s.receitas;
  var j = await api('GET', '/receitas');
  var m = {}; j.receitas.forEach(function (r) { m[r.site + '/' + r.passo] = r; });
  await guarda({ receitas: m, receitasEm: Date.now(), receitasV: v });
  return m;
}
// Janela normal, sem roubar o foco: minimizada, o Chrome pode não desenhar a página e a leitura vem vazia.
async function abreAba(url) {
  var janela = await chrome.windows.create({ url: url, focused: false, state: 'normal', type: 'normal', width: 640, height: 760 });
  var tab = janela.tabs[0];
  await new Promise(function (ok) {
    var fim = setTimeout(ok, 20000);
    chrome.tabs.onUpdated.addListener(function f(id, info) { if (id === tab.id && info.status === 'complete') { chrome.tabs.onUpdated.removeListener(f); clearTimeout(fim); ok(); } });
  });
  return { tabId: tab.id, janelaId: janela.id };
}
async function vai(tabId, url) {
  await chrome.tabs.update(tabId, { url: url });
  await new Promise(function (ok) {
    var fim = setTimeout(ok, 20000);
    chrome.tabs.onUpdated.addListener(function f(id, info) { if (id === tabId && info.status === 'complete') { chrome.tabs.onUpdated.removeListener(f); clearTimeout(fim); ok(); } });
  });
}
async function executa(tabId, func, args, arquivos) {
  if (arquivos) await chrome.scripting.executeScript({ target: { tabId: tabId }, files: arquivos });
  var r = await chrome.scripting.executeScript({ target: { tabId: tabId }, func: func, args: args || [] });
  return r && r[0] && r[0].result;
}
function bloqueio(tabId) { return executa(tabId, Limites.detectaBloqueio, [], ['limites.js']).then(function (r) { return r || null; }); }
// Lê uma página com a receita; tenta por até 10 s porque Maps e Instagram carregam em partes.
async function leitura(tabId, receita) {
  var ultimo = { valores: {}, faltando: [] };
  for (var i = 0; i < 5; i++) {
    ultimo = await executa(tabId, function (r) { return Receita.leia(document, r); }, [receita], i === 0 ? ['receita.js'] : null) || ultimo;
    var pronto = (receita.aguarda || []).every(function (k) { return ultimo.valores[k]; }); // ex.: a grade de posts chega depois do nome
    if (!ultimo.faltando.length && (pronto || i === 4)) { await espera(1500); return await executa(tabId, function (r) { return Receita.leia(document, r); }, [receita], null) || ultimo; } // o nome aparece antes do telefone e do site
    await espera(2000);
  }
  return ultimo;
}
// Rola a lista até achar "max" resultados que ainda não foram lidos, ou até ela parar de crescer.
async function lista(tabId, receita, max, vistos) {
  await executa(tabId, function () { return 1; }, [], ['receita.js']);
  var novos = [], antes = -1, parado = 0;
  for (var i = 0; i < 20; i++) {
    var itens = await executa(tabId, function (r) { return Receita.lista(document, r); }, [receita]) || [];
    novos = itens.filter(function (u) { return !vistos[chaveMaps(u)]; });
    if (novos.length > max) break;
    parado = itens.length === antes ? parado + 1 : 0; antes = itens.length;
    if (parado >= 3) break;
    await executa(tabId, function (sel) { var f = document.querySelector(sel); if (f) f.scrollTop = f.scrollHeight; }, [receita.rolagem || 'div[role="feed"]']);
    await espera(1500);
  }
  return { itens: novos.slice(0, max), total: antes < 0 ? novos.length : Math.max(antes, novos.length), sobrou: novos.length > max };
}
async function relata(tabId, site, passo, faltando) {
  var esb = await executa(tabId, function () { return Receita.esboco(document.body); }, []);
  await api('POST', '/relatorio', { site: site, passo: passo, esboco: esb, faltando: faltando });
}
function cand(v, fonte, ramo, cidade, chave) { return { empresa: v.nome, tel: v.telefone, site: v.site, endereco: v.endereco, nota: v.nota, avaliacoes: v.avaliacoes, ramo: ramo, cidade: cidade, fonte: fonte, chave: chave }; }

// ---------- memória: o que já foi lido, para cada hora (e cada dia) seguir de onde parou ----------
var DIAS_VISTO = 30;
// O endereço do Maps muda a cada visita; o código do lugar dentro dele, não.
function chaveMaps(u) { var m = String(u).match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i); return 'm:' + (m ? m[1].toLowerCase() : String(u).split('?')[0].slice(0, 150)); }
async function abreMemoria(passos, id) {
  var tudo = (await le(['memoria'])).memoria || {}, k = (passos.perfil || id) + '|' + JSON.stringify([passos.ramos, passos.cidades]), hoje = Limites.diaBR();
  var corte = Limites.diaBR(Date.now() - DIAS_VISTO * 86400000);
  Object.keys(tudo).forEach(function (q) { if ((tudo[q].uso || '') < corte) delete tudo[q]; });
  var m = tudo[k] = tudo[k] || { v: {}, fila: [], g: {} };
  Object.keys(m.v).forEach(function (q) { if (m.v[q] < corte) delete m.v[q]; });
  m.uso = hoje;
  // g: até que página do Google cada busca já foi hoje; em outro dia recomeça da primeira
  if (m.gDia !== hoje) { m.g = {}; m.gDia = hoje; }
  return { m: m, salva: function () { return guarda({ memoria: tudo }); } };
}

// A pessoa pode fechar a janela da busca no meio do trabalho.
function janelaSumiu(e) { return /No tab with id|No window with id|Frame with ID .* was removed|tab was closed/i.test(String((e && e.message) || '')); }

// Conta ao app o que está fazendo (no máximo a cada 4 s), para a tela mostrar a busca ao vivo. Nunca atrapalha a busca.
var progUlt = 0;
function conta_(tarefa, texto, fonte, lidos, candidatos, forca) {
  var agora = Date.now(); if (!forca && agora - progUlt < 4000) return; progUlt = agora;
  api('POST', '/progresso', { tarefa: tarefa, texto: texto, fonte: fonte, lidos: lidos, candidatos: candidatos }).catch(function () {});
}

// ---------- uma tarefa ----------
var PAGINAS_GOOGLE = 5;
async function rodaTarefa(t) {
  var rec = await carregaReceitas();
  var s = await le(['contadores', 'pausas']);
  var cont = Limites.atualiza(s.contadores), pausas = s.pausas || {};
  var candidatos = [], avisos = [], falhas = { total: 0, quebradas: 0 }, lidos = [], parou = false, mapsSobrou = false;
  var mem = await abreMemoria(t.passos, t.id), M = mem.m, alvo = t.passos.meta * 3;
  var aba = await abreAba('about:blank');
  var tab = aba.tabId, reabriu = false;
  function prog(texto, fonte, forca) { conta_(t.id, texto, fonte, lidos.length, candidatos.length, forca); }
  prog('Abrindo a janela da busca', '', true);
  // Roda um passo; se a janela sumiu, abre outra uma única vez e repete o passo.
  async function passo(f) {
    try { return await f(); } catch (e) {
      if (!janelaSumiu(e)) throw e;
      if (reabriu) throw { tipo: 'janela', msg: 'A janela da busca foi fechada antes de terminar.' };
      reabriu = true; aba = await abreAba('about:blank'); tab = aba.tabId;
      return passo(f);
    }
  }
  async function para(tipo, msg, fonte) { pausas = Limites.pausaPorBloqueio(pausas, fonte); await guarda({ pausas: pausas, contadores: cont }); throw { tipo: tipo, msg: msg }; }
  async function conta(fonte) { cont = Limites.conta(cont, fonte, 1); await guarda({ contadores: cont }); } // grava a cada leitura: se o Chrome fechar no meio, o teto continua valendo
  function podeLer(fonte) { return !Limites.fontePausada(pausas, fonte) && Limites.restante(cont, fonte) > 0; }
  var comInsta = !!(t.passos.instagram && rec['google/busca'] && rec['instagram/perfil']), buscas = [];
  t.passos.ramos.forEach(function (r) { t.passos.cidades.forEach(function (c) { buscas.push({ ramo: r, cidade: c, k: r + '|' + c }); }); });
  // buscas do Google que ainda têm página para ver hoje
  function abertas() { return buscas.filter(function (b) { var g = M.g[b.k] || {}; return !g.fim && (g.pg || 0) < PAGINAS_GOOGLE; }); }
  try {
    // Google Maps
    for (var i = 0; i < buscas.length; i++) {
      var ramo = buscas[i].ramo, cidade = buscas[i].cidade;
      if (!rec['maps/lista'] || !rec['maps/negocio']) break;
      if (!podeLer('maps') || candidatos.length >= alvo) { mapsSobrou = true; break; } // ainda há buscas para ver na próxima rodada
      prog('Google Maps: "' + ramo + ' em ' + cidade + '"', 'maps', true);
      var links = await passo(async function () {
        await vai(tab, 'https://www.google.com/maps/search/' + encodeURIComponent(ramo + ' em ' + cidade) + '?hl=pt-BR');
        await espera(4000);
        var b = await bloqueio(tab); if (b) await para(b.tipo, b.msg, 'maps');
        return lista(tab, rec['maps/lista'].receita, Limites.restante(cont, 'maps'), M.v);
      });
      if (!links.total) {
        avisos.push('O Google Maps não mostrou resultados para "' + ramo + ' em ' + cidade + '".');
        await relata(tab, 'maps', 'lista', ['lista']).catch(function () {});
      }
      if (links.sobrou) mapsSobrou = true;
      for (var k = 0; k < links.itens.length; k++) {
        if (!podeLer('maps') || candidatos.length >= alvo) { mapsSobrou = true; break; }
        await espera(Limites.pausa());
        prog('Lendo negócios no Google Maps (' + ramo + ', ' + cidade + ')', 'maps');
        var r = await passo(async function () {
          await vai(tab, links.itens[k]);
          var b = await bloqueio(tab); if (b) await para(b.tipo, b.msg, 'maps');
          return leitura(tab, rec['maps/negocio'].receita);
        });
        await conta('maps'); falhas.total++;
        var ch = chaveMaps(links.itens[k]);
        if (r.faltando.length) { falhas.quebradas++; if (falhas.quebradas === 1) await relata(tab, 'maps', 'negocio', r.faltando).catch(function () {}); } else { candidatos.push(cand(r.valores, 'Google Maps (navegador)', ramo, cidade, ch)); lidos.push(ch); }
        if (falhas.total >= 3 && falhas.quebradas / falhas.total > 0.3) throw { tipo: 'layout', msg: 'O Google Maps mudou de layout; a equipe foi avisada.' };
      }
    }
    var pm = mapsSobrou && Limites.motivoParada(cont, pausas, 'maps'); if (pm) avisos.push(pm);
    // Instagram: descobre os @ pela busca do Google, guarda na fila e lê cada perfil
    if (comInsta && podeLer('instagram')) {
      while (M.fila.length < Limites.restante(cont, 'instagram') && abertas().length && podeLer('google')) {
        var q = abertas().sort(function (a, b) { return ((M.g[a.k] || {}).pg || 0) - ((M.g[b.k] || {}).pg || 0); })[0], g = M.g[q.k] = M.g[q.k] || { pg: 0 };
        await espera(Limites.pausa());
        prog('Procurando Instagram de "' + q.ramo + ' em ' + q.cidade + '" no Google', 'google');
        var hs = await passo(async function () {
          await vai(tab, 'https://www.google.com/search?hl=pt-BR&start=' + g.pg * 10 + '&q=' + encodeURIComponent('site:instagram.com "' + q.ramo + '" "' + q.cidade + '"'));
          var b = await bloqueio(tab); if (b) await para(b.tipo, b.msg, 'google');
          return await executa(tab, function (r) { return Receita.lista(document, r); }, [rec['google/busca'].receita], ['receita.js']) || [];
        });
        await conta('google'); g.pg++;
        hs = hs.filter(function (h) { return !/^(p|reel|reels|explore|accounts|tv|stories|popular)$/i.test(h); });
        if (!hs.length) g.fim = true; // acabaram os resultados desta busca
        hs.forEach(function (h) { h = h.toLowerCase(); if (!M.v['i:' + h] && !M.fila.some(function (x) { return x.h === h; })) M.fila.push({ h: h, ramo: q.ramo, cidade: q.cidade }); });
        await mem.salva();
      }
      var ig = 0, iFalhas = 0;
      while (M.fila.length && podeLer('instagram')) {
        var x = M.fila[0];
        await espera(Limites.pausa());
        prog('Lendo perfil @' + x.h + ' no Instagram', 'instagram');
        var p = await passo(async function () {
          await vai(tab, 'https://www.instagram.com/' + encodeURIComponent(x.h) + '/');
          var b = await bloqueio(tab); if (b) await para(b.tipo, b.msg, 'instagram');
          return leitura(tab, rec['instagram/perfil'].receita);
        });
        await conta('instagram'); ig++; M.fila.shift();
        if (p.faltando.length) { M.v['i:' + x.h] = Limites.diaBR(); iFalhas++; if (iFalhas === 1) await relata(tab, 'instagram', 'perfil', p.faltando).catch(function () {}); if (ig >= 3 && iFalhas / ig > 0.3) throw { tipo: 'layout', msg: 'O Instagram mudou de layout; a equipe foi avisada.' }; continue; }
        var v = p.valores;
        candidatos.push({ empresa: v.nome, ig: x.h, link: v.link || '', whats: v.whatsapp || '', bio: v.bio || '', seguidores: v.seguidores || '', posts: v.posts || '', fonte: 'Instagram (navegador)', ramo: x.ramo, cidade: x.cidade, chave: 'i:' + x.h });
        lidos.push('i:' + x.h);
      }
    }
    if (comInsta && (M.fila.length || abertas().length)) { var pi = Limites.motivoParada(cont, pausas, 'instagram') || (M.fila.length ? '' : Limites.motivoParada(cont, pausas, 'google')); if (pi) avisos.push(pi); }
  } catch (e) { // parou no meio: o que já foi lido não se perde
    parou = true;
    if (!candidatos.length) throw e;
    avisos.push('A busca parou antes do fim: ' + ((e && (e.msg || e.message)) || e));
  } finally { chrome.windows.remove(aba.janelaId).catch(function () {}); }
  // Ainda dá para achar mais hoje? O servidor decide se volta, conforme a meta.
  var volta = [];
  if (!parou) {
    if (mapsSobrou) volta.push(Limites.volta(cont, pausas, 'maps'));
    if (comInsta && M.fila.length) volta.push(Limites.volta(cont, pausas, 'instagram'));
    else if (comInsta && abertas().length && Limites.volta(cont, pausas, 'instagram')) volta.push(Limites.volta(cont, pausas, 'instagram') === 'hora' ? 'hora' : Limites.volta(cont, pausas, 'google'));
  }
  return {
    corpo: { tarefa: t.id, candidatos: candidatos, avisos: avisos, continua: volta.indexOf('ja') >= 0 && lidos.length ? 'ja' : volta.some(Boolean) ? 'hora' : '' },
    // só vira "visto" depois que o servidor recebeu; o que passou da meta fica para a próxima
    confirma: async function (resp) {
      var sobras = (resp && resp.sobras) || [], hoje = Limites.diaBR();
      lidos.forEach(function (c) { if (sobras.indexOf(c) < 0) M.v[c] = hoje; });
      candidatos.forEach(function (c) { if (c.ig && sobras.indexOf(c.chave) >= 0) M.fila.push({ h: c.ig, ramo: c.ramo, cidade: c.cidade }); });
      await mem.salva();
    },
  };
}

async function tick() {
  if (rodando) return; rodando = true;
  try {
    var s = await le(['token']); if (!s.token) return;
    var j = await api('GET', '/tarefa'); if (!j.tarefa) return;
    var res, confirma = null;
    try { var f = await rodaTarefa(j.tarefa); res = f.corpo; confirma = f.confirma; }
    catch (e) { res = { tarefa: j.tarefa.id, erro: { tipo: (e && e.tipo) || 'outro', msg: (e && e.msg) || String((e && e.message) || e) } }; }
    var resp = await api('POST', '/resultado', res);
    if (confirma) await confirma(resp);
    await guarda({ ultima: { quando: Date.now(), ok: !res.erro, n: (res.candidatos || []).length, erro: res.erro || null, continua: resp.continua || '' } });
  } catch (e) { await guarda({ ultima: { quando: Date.now(), ok: false, n: 0, erro: { tipo: 'rede', msg: String(e && e.message || e) } } }); }
  finally { rodando = false; }
}
chrome.alarms.create('tick', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(function (a) { if (a.name === 'tick') tick(); });
chrome.runtime.onMessage.addListener(function (m, _s, resp) {
  if (m && m.tipo === 'tick') { tick().then(function () { resp({ ok: true }); }); return true; }
});
