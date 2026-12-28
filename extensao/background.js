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
  var s = await le(['receitas', 'receitasEm']);
  if (s.receitas && Date.now() - (s.receitasEm || 0) < 3600000) return s.receitas;
  var j = await api('GET', '/receitas');
  var m = {}; j.receitas.forEach(function (r) { m[r.site + '/' + r.passo] = r; });
  await guarda({ receitas: m, receitasEm: Date.now() });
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
    if (!ultimo.faltando.length) { await espera(1500); return await executa(tabId, function (r) { return Receita.leia(document, r); }, [receita], null) || ultimo; } // o nome aparece antes do telefone e do site
    await espera(2000);
  }
  return ultimo;
}
async function lista(tabId, receita, max) {
  await executa(tabId, function (sel, vezes) {
    var feed = document.querySelector(sel); if (!feed) return 0;
    return new Promise(function (ok) { var n = 0; (function passo() { feed.scrollTop = feed.scrollHeight; if (++n >= vezes) return ok(n); setTimeout(passo, 1500); })(); });
  }, [receita.rolagem || 'div[role="feed"]', 6], ['receita.js']);
  var itens = await executa(tabId, function (r) { return Receita.lista(document, r); }, [receita]) || [];
  return itens.slice(0, max);
}
async function relata(tabId, site, passo, faltando) {
  var esb = await executa(tabId, function () { return Receita.esboco(document.body); }, []);
  await api('POST', '/relatorio', { site: site, passo: passo, esboco: esb, faltando: faltando });
}
function cand(v, fonte, ramo, cidade) { return { empresa: v.nome, tel: v.telefone, site: v.site, endereco: v.endereco, nota: v.nota, avaliacoes: v.avaliacoes, ramo: ramo, cidade: cidade, fonte: fonte }; }

// A pessoa pode fechar a janela da busca no meio do trabalho.
function janelaSumiu(e) { return /No tab with id|No window with id|Frame with ID .* was removed|tab was closed/i.test(String((e && e.message) || '')); }

// ---------- uma tarefa ----------
async function rodaTarefa(t) {
  var rec = await carregaReceitas();
  var s = await le(['contadores', 'pausas']);
  var cont = Limites.atualiza(s.contadores), pausas = s.pausas || {};
  var candidatos = [], avisos = [], falhas = { total: 0, quebradas: 0 }, handles = [];
  var aba = await abreAba('about:blank');
  var tab = aba.tabId, reabriu = false;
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
  try {
    for (var i = 0; i < t.passos.ramos.length; i++) for (var j = 0; j < t.passos.cidades.length; j++) {
      var ramo = t.passos.ramos[i], cidade = t.passos.cidades[j];
      // Google Maps
      if (!Limites.fontePausada(pausas, 'maps') && Limites.restante(cont, 'maps') > 0 && rec['maps/lista'] && rec['maps/negocio']) {
        var links = await passo(async function () {
          await vai(tab, 'https://www.google.com/maps/search/' + encodeURIComponent(ramo + ' em ' + cidade) + '?hl=pt-BR');
          await espera(4000);
          var b = await bloqueio(tab); if (b) await para(b.tipo, b.msg, 'maps');
          return lista(tab, rec['maps/lista'].receita, Math.min(Limites.restante(cont, 'maps'), Math.max(t.passos.meta * 3, 10)));
        });
        if (!links.length) {
          avisos.push('O Google Maps não mostrou resultados para "' + ramo + ' em ' + cidade + '".');
          await relata(tab, 'maps', 'lista', ['lista']).catch(function () {});
        }
        for (var k = 0; k < links.length && Limites.restante(cont, 'maps') > 0 && candidatos.length < t.passos.meta * 3; k++) {
          await espera(Limites.pausa());
          var r = await passo(async function () {
            await vai(tab, links[k]);
            var b = await bloqueio(tab); if (b) await para(b.tipo, b.msg, 'maps');
            return leitura(tab, rec['maps/negocio'].receita);
          });
          cont = Limites.conta(cont, 'maps', 1); falhas.total++;
          if (r.faltando.length) { falhas.quebradas++; if (falhas.quebradas === 1) await relata(tab, 'maps', 'negocio', r.faltando).catch(function () {}); } else candidatos.push(cand(r.valores, 'Google Maps (navegador)', ramo, cidade));
          if (falhas.total >= 3 && falhas.quebradas / falhas.total > 0.3) throw { tipo: 'layout', msg: 'O Google Maps mudou de layout; a equipe foi avisada.' };
        }
        await guarda({ contadores: cont });
      }
      // Instagram: descobre os @ pela busca do Google e lê cada perfil
      if (t.passos.instagram && !Limites.fontePausada(pausas, 'google') && Limites.restante(cont, 'google') > 0 && rec['google/busca']) {
        await espera(Limites.pausa());
        var hs = await passo(async function () {
          await vai(tab, 'https://www.google.com/search?hl=pt-BR&q=' + encodeURIComponent('site:instagram.com "' + ramo + '" "' + cidade + '"'));
          var b = await bloqueio(tab); if (b) await para(b.tipo, b.msg, 'google');
          return await executa(tab, function (r) { return Receita.lista(document, r); }, [rec['google/busca'].receita], ['receita.js']) || [];
        });
        cont = Limites.conta(cont, 'google', 1);
        hs.forEach(function (h) { if (!/^(p|reel|explore|accounts|tv|stories)$/i.test(h) && handles.indexOf(h) < 0) handles.push(h); });
      }
    }
    // Parou por limite ou pausa: diz qual, senão a busca "termina" sem explicar por que veio pouco.
    if (candidatos.length < t.passos.meta * 3) { var pm = Limites.motivoParada(cont, pausas, 'maps'); if (pm) avisos.push(pm); }
    if (t.passos.instagram) { var pg = Limites.motivoParada(cont, pausas, 'google'); if (pg) avisos.push(pg); }
    if (t.passos.instagram && handles.length && !Limites.fontePausada(pausas, 'instagram') && rec['instagram/perfil']) {
      var ig = 0, iFalhas = 0;
      for (var m = 0; m < handles.length && Limites.restante(cont, 'instagram') > 0 && ig < 20; m++) {
        await espera(Limites.pausa());
        var p = await passo(async function () {
          await vai(tab, 'https://www.instagram.com/' + encodeURIComponent(handles[m]) + '/');
          var b = await bloqueio(tab); if (b) await para(b.tipo, b.msg, 'instagram');
          return leitura(tab, rec['instagram/perfil'].receita);
        });
        cont = Limites.conta(cont, 'instagram', 1); ig++;
        if (p.faltando.length) { iFalhas++; if (iFalhas === 1) await relata(tab, 'instagram', 'perfil', p.faltando).catch(function () {}); if (ig >= 3 && iFalhas / ig > 0.3) throw { tipo: 'layout', msg: 'O Instagram mudou de layout; a equipe foi avisada.' }; continue; }
        candidatos.push({ empresa: p.valores.nome, ig: handles[m], fonte: 'Instagram (navegador)', ramo: t.passos.ramos[0], cidade: t.passos.cidades[0], site: p.valores.whatsapp || '' });
      }
      await guarda({ contadores: cont });
    }
    if (t.passos.instagram && (ig || 0) < handles.length) { var pi = Limites.motivoParada(cont, pausas, 'instagram'); if (pi) avisos.push(pi); }
  } catch (e) { // parou no meio: o que já foi lido não se perde
    await guarda({ contadores: cont });
    if (!candidatos.length) throw e;
    avisos.push('A busca parou antes do fim: ' + ((e && (e.msg || e.message)) || e));
  } finally { chrome.windows.remove(aba.janelaId).catch(function () {}); }
  return { tarefa: t.id, candidatos: candidatos, avisos: avisos };
}

async function tick() {
  if (rodando) return; rodando = true;
  try {
    var s = await le(['token']); if (!s.token) return;
    var j = await api('GET', '/tarefa'); if (!j.tarefa) return;
    var res;
    try { res = await rodaTarefa(j.tarefa); }
    catch (e) { res = { tarefa: j.tarefa.id, erro: { tipo: (e && e.tipo) || 'outro', msg: (e && e.msg) || String((e && e.message) || e) } }; }
    await api('POST', '/resultado', res);
    await guarda({ ultima: { quando: Date.now(), ok: !res.erro, n: (res.candidatos || []).length, erro: res.erro || null } });
  } catch (e) { await guarda({ ultima: { quando: Date.now(), ok: false, n: 0, erro: { tipo: 'rede', msg: String(e && e.message || e) } } }); }
  finally { rodando = false; }
}
chrome.alarms.create('tick', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(function (a) { if (a.name === 'tick') tick(); });
chrome.runtime.onMessage.addListener(function (m, _s, resp) {
  if (m && m.tipo === 'tick') { tick().then(function () { resp({ ok: true }); }); return true; }
});
