/* =====================================================================
   AbertoCore: sincronização com o servidor (api.abertodigital.com)

   - Sem login: modo demonstração, dados só neste navegador (como antes).
   - Com login: os dados da empresa do usuário são baixados do servidor e
     cada alteração salva no navegador é enviada ao servidor em seguida.
   - Cada usuário só enxerga a própria empresa (regras no PocketBase).

   O app continua lendo e gravando no localStorage (core/dados.js); este
   arquivo só copia essas gravações para o servidor e vice-versa.
   ===================================================================== */
(function () {
  'use strict';
  // página aberta escondida só para gerar PDF: não sincroniza nada
  if (/[?&]pdf=1/.test(location.search) && window.parent !== window) return;
  var BASE = localStorage.getItem('abertocore-api') || 'https://api.abertodigital.com';
  var CHAVE = 'abertocore-demo-v1';
  var CHAVE_CONTRATADA = 'abertocore-contratada-v1';
  var CHAVE_AUTH = 'abertocore-auth-v1';
  var CHAVE_SYNC = 'abertocore-sync-v1';
  var CHAVE_PERFIL = 'abertocore-perfil-v1'; // perfil da empresa (etapas, tipos de horário...) lido pelo app ao abrir
  var COLS = ['contatos', 'eventos', 'produtos'];

  var auth = ler(CHAVE_AUTH);
  var mapa = ler(CHAVE_SYNC) || {};
  var timer = null, enviando = false, pendente = false, aplicandoRemoto = false, travado = false, emCurso = null;
  var estado = 'local';
  var pronto = !auth, esperando = false; // com login, só envia depois de baixar o que está no servidor

  function ler(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  var setOriginal = Storage.prototype.setItem;
  function gravar(k, v) { setOriginal.call(localStorage, k, typeof v === 'string' ? v : JSON.stringify(v)); }
  // Texto do objeto com as chaves em ordem: dois objetos iguais com chaves em outra ordem dão o mesmo texto
  function canon(o) {
    if (o === null || typeof o !== 'object') return JSON.stringify(o);
    if (Array.isArray(o)) return '[' + o.map(canon).join(',') + ']';
    return '{' + Object.keys(o).sort().filter(function (k) { return o[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + canon(o[k]); }).join(',') + '}';
  }
  function igual(a, b) { return canon(a) === canon(b); }
  function hash(o) { var s = JSON.stringify(o), h = 0; if (s === undefined) s = 'u'; for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; } return String(h); }

  // conta pedidos em andamento (a tela mostra uma barra fina se demorar)
  var emAndamento = 0;
  function ocupa(d) { emAndamento = Math.max(0, emAndamento + d); try { window.dispatchEvent(new CustomEvent('nuvem:ocupado', { detail: { n: emAndamento } })); } catch (e) {} }
  function api(metodo, caminho, corpo) {
    var op = { method: metodo, headers: {} };
    if (auth && auth.token) op.headers.Authorization = auth.token;
    if (typeof FormData !== 'undefined' && corpo instanceof FormData) op.body = corpo;
    else if (corpo !== undefined) { op.headers['Content-Type'] = 'application/json'; op.body = JSON.stringify(corpo); }
    ocupa(1);
    return fetch(BASE + caminho, op).then(function (r) { ocupa(-1); return r; }, function (e) { ocupa(-1); throw e; }).then(function (r) {
      if (r.status === 401 || r.status === 403) { limpaDados(); setTimeout(function () { location.reload(); }, 1500); throw new Error('Sessão expirada. Entre de novo.'); }
      if (r.status === 204) return null;
      return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.message || ('Erro ' + r.status)); return j; });
    });
  }
  function listarTudo(col) {
    var itens = [];
    function pagina(n) {
      return api('GET', '/api/collections/' + col + '/records?perPage=500&page=' + n).then(function (j) {
        itens = itens.concat(j.items || []);
        return n < (j.totalPages || 1) ? pagina(n + 1) : itens;
      });
    }
    return pagina(1);
  }

  /* ---------- login ---------- */
  function entrar(email, senha) {
    return fetch(BASE + '/api/collections/users/auth-with-password', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: email, password: senha })
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error('E-mail ou senha incorretos.'); return j; }); })
      .then(entrarComResposta);
  }
  // resposta de login do PocketBase (senha ou convite)
  function entrarComResposta(j) {
    if (!j || !j.record || !j.record.empresa) throw new Error('Este usuário ainda não está ligado a uma empresa.');
    // entrou numa empresa diferente da última deste navegador: nada da anterior pode ficar nem subir para a nova
    var ult = localStorage.getItem('abertocore-ult-empresa');
    if (ult && ult !== j.record.empresa) limpaDados();
    localStorage.setItem('abertocore-ult-empresa', j.record.empresa);
    auth = { token: j.token, id: j.record.id, email: j.record.email, empresa: j.record.empresa, papel: j.record.papel };
    gravar(CHAVE_AUTH, auth);
    mapa = {}; gravar(CHAVE_SYNC, mapa); pronto = true;
    return baixarPerfil().then(primeiraSincronizacao);
  }
  // perfil da empresa: devolve true se mudou desde a última vez
  function baixarPerfil() {
    if (!auth) return Promise.resolve(false);
    return api('GET', '/api/collections/empresas/records/' + auth.empresa).then(function (r) {
      var nomeAntes = localStorage.getItem('abertocore-empresa-nome') || '', nomeAgora = r && r.nome ? String(r.nome) : '';
      if (nomeAgora) localStorage.setItem('abertocore-empresa-nome', nomeAgora);
      var p = r && r.perfil && typeof r.perfil === 'object' && Object.keys(r.perfil).length ? r.perfil : null;
      var antes = localStorage.getItem(CHAVE_PERFIL), depois = p ? JSON.stringify(p) : null;
      if (antes === depois) return nomeAgora !== nomeAntes;
      if (depois) gravar(CHAVE_PERFIL, depois); else localStorage.removeItem(CHAVE_PERFIL);
      return true;
    }).catch(function () { return false; });
  }
  // chamada genérica à API (publico = sem login, não derruba a sessão em 401)
  function req(metodo, caminho, corpo, publico) {
    if (!publico) return api(metodo, caminho, corpo);
    var op = { method: metodo, headers: {} };
    if (typeof FormData !== 'undefined' && corpo instanceof FormData) op.body = corpo;
    else if (corpo !== undefined) { op.headers['Content-Type'] = 'application/json'; op.body = JSON.stringify(corpo); }
    return fetch(BASE + caminho, op).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j && j.message || ('Erro ' + r.status)); return j; });
    });
  }
  function sairLocal() { auth = null; localStorage.removeItem(CHAVE_AUTH); localStorage.removeItem(CHAVE_SYNC); localStorage.removeItem(CHAVE_PERFIL); localStorage.removeItem('abertocore-empresa-nome'); mapa = {}; marca('local'); }
  // dados de uma empresa neste navegador: contatos, mensagens, avisos, perfil. Preferências do aparelho (tema, idioma, largura) ficam.
  var CHAVES_DADOS = ['abertocore-demo-v1', 'abertocore-contratada-v1', 'abertocore-notifs', 'abertocore-vistos', 'abertocore-aba', 'abertocore-dash-p', 'abertocore-push-prefs', 'abertocore-ult-empresa'];
  function limpaDados() { sairLocal(); CHAVES_DADOS.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} }); }
  // sem login mas com dados de uma empresa neste navegador (sessão expirada, saída interrompida): volta para a demonstração com o mockup
  if (!auth && localStorage.getItem('abertocore-ult-empresa')) limpaDados();
  function sair() {
    // envia o que ainda não foi salvo, apaga tudo deste navegador e recarrega
    var fim = function () { limpaDados(); location.reload(); };
    try { enviarAgora(true).then(fim, fim); } catch (e) { fim(); }
  }

  /* ---------- baixar do servidor ---------- */
  function baixar() {
    return Promise.all(COLS.map(listarTudo).concat([listarTudo('configuracoes')])).then(function (res) {
      var S = { contatos: [], eventos: [], produtos: [] }, novoMapa = { contatos: {}, eventos: {}, produtos: {}, config: null };
      COLS.forEach(function (col, i) {
        res[i].forEach(function (r) {
          var item = r.dados || {}; item.id = r.local_id;
          S[col].push(item);
          novoMapa[col][r.local_id] = { rid: r.id, h: hash(item) };
        });
        S[col].sort(function (a, b) { return a.id - b.id; });
      });
      var cfg = res[3][0];
      var c = (cfg && cfg.dados) || {};
      S.ia = c.ia; S.bot = c.bot; S.email = c.email; S.agenda = c.agenda; S.respostas = c.respostas; S.msgsCanal = c.msgsCanal || {}; S.prox = c.prox; S.catalogoV = c.catalogoV; S.fid = c.fid; S.enterpriseMigrado = c.enterpriseMigrado;
      if (cfg) novoMapa.config = { rid: cfg.id, h: hash(c), hk: hashesCfg(c) };
      return { S: S, mapa: novoMapa, contratada: c.contratada, vazio: !res.some(function (l) { return l.length; }) };
    });
  }
  function aplicarRemoto(r) {
    aplicandoRemoto = true;
    var S = r.S;
    if (!S.prox) {
      var m = function (L) { return L.reduce(function (x, i) { return (i.id || 0) >= 1000000 ? x : Math.max(x, i.id || 0); }, 0) + 1; };
      S.prox = { c: m(S.contatos), e: m(S.eventos), p: m(S.produtos) };
    }
    gravar(CHAVE, S);
    if (r.contratada) gravar(CHAVE_CONTRATADA, r.contratada);
    mapa = r.mapa; gravar(CHAVE_SYNC, mapa);
    aplicandoRemoto = false;
  }

  function primeiraSincronizacao() {
    marca('sincronizando');
    return baixar().then(function (r) {
      if (r.vazio) {
        // Servidor vazio: envia o que está neste navegador (se houver)
        var local = ler(CHAVE) || {};
        var n = (local.contatos || []).length;
        var nm = localStorage.getItem('abertocore-empresa-nome') || '';
        if (nm && !/^abertodigital$/i.test(nm.trim())) {
          // empresa cliente nova: começa vazia, sem os dados da demonstração nem o catálogo da abertodigital
          aplicandoRemoto = true;
          gravar(CHAVE, { contatos: [], eventos: [], produtos: [], ia: { ativo: true, nome: 'Assistente', tom: 'Próximo e direto', horario: '', base: '', humano: true, agendar: true }, msgsCanal: {}, prox: { c: 1, e: 1, p: 1 } });
          aplicandoRemoto = false;
          return enviarAgora(true).then(function () { marca('ok'); return 'vazio'; });
        }
        var levar = n && confirm('A conta ainda está vazia no servidor.\n\nEste navegador tem ' + n + ' contatos (podem ser os dados de exemplo da demonstração).\n\nOK = enviar esses contatos para o servidor\nCancelar = começar com o sistema vazio (mantém produtos e configurações)');
        if (!levar) {
          aplicandoRemoto = true;
          gravar(CHAVE, { contatos: [], eventos: [], produtos: local.produtos || [], ia: local.ia, msgsCanal: {}, prox: { c: 1, e: 1, p: (local.prox && local.prox.p) || 1 }, catalogoV: local.catalogoV });
          aplicandoRemoto = false;
        }
        return enviarAgora(true).then(function () { marca('ok'); return 'vazio'; });
      }
      aplicarRemoto(r); marca('ok'); return 'baixado';
    });
  }

  /* ---------- enviar para o servidor ---------- */
  function configDe(S) {
    return { ia: S.ia, bot: S.bot, email: S.email, agenda: S.agenda, respostas: S.respostas, msgsCanal: S.msgsCanal, prox: S.prox, catalogoV: S.catalogoV, fid: S.fid, enterpriseMigrado: S.enterpriseMigrado, contratada: ler(CHAVE_CONTRATADA) || undefined };
  }
  function campos(col, item) {
    if (col === 'contatos') return { nome: item.nome || '', telefone: item.tel || '', canal: item.canal || '', etapa: item.etapa || '' };
    if (col === 'eventos') return { titulo: item.titulo || '', data: item.data || '' };
    return { nome: item.nome || '', tipo: item.tipo || '' };
  }
  /* Configuração (S.ia etc.) vai por campo: um aparelho com a cópia antiga não pode apagar o que outro salvou.
     hk guarda o hash de cada chave (e de cada campo de ia) na última sincronização; só o que mudou aqui é enviado, o resto fica como está no servidor. */
  function hashesCfg(c) {
    var hk = { top: {}, ia: {} };
    Object.keys(c || {}).forEach(function (k) { hk.top[k] = hash(c[k]); });
    Object.keys((c && c.ia) || {}).forEach(function (f) { hk.ia[f] = hash(c.ia[f]); });
    return hk;
  }
  function mesclaCfg(local, srv, base) {
    var out = Object.assign({}, srv || {});
    Object.keys(local).forEach(function (k) {
      if (local[k] === undefined) return;
      if (hash(local[k]) === (base.top || {})[k]) return; // não mudou aqui: vale o servidor
      if (k === 'ia' && local.ia && typeof local.ia === 'object') {
        var ia = Object.assign({}, out.ia || {});
        Object.keys(local.ia).forEach(function (f) { if (hash(local.ia[f]) !== (base.ia || {})[f]) ia[f] = local.ia[f]; });
        out.ia = ia;
      } else out[k] = local[k];
    });
    return out;
  }
  function enviarAgora(forcar) {
    if (!auth) return Promise.resolve();
    if (enviando || travado) { pendente = true; return emCurso || Promise.resolve(); }
    var S = ler(CHAVE); if (!S) return Promise.resolve();
    enviando = true;
    var ops = [];
    COLS.forEach(function (col) {
      mapa[col] = mapa[col] || {};
      var vistos = {};
      (S[col] || []).forEach(function (item) {
        if (item.id == null) return;
        vistos[item.id] = true;
        var h = hash(item), atual = mapa[col][item.id];
        if (!forcar && atual && atual.h === h) return;
        var corpo = Object.assign({ empresa: auth.empresa, local_id: item.id, dados: item }, campos(col, item));
        ops.push(function () {
          var p = atual && atual.rid ? api('PATCH', '/api/collections/' + col + '/records/' + atual.rid, corpo)
            : api('POST', '/api/collections/' + col + '/records', corpo);
          return p.then(function (rec) { mapa[col][item.id] = { rid: rec.id, h: h }; });
        });
      });
      Object.keys(mapa[col]).forEach(function (lid) {
        if (vistos[lid]) return;
        var rid = mapa[col][lid].rid;
        ops.push(function () { return api('DELETE', '/api/collections/' + col + '/records/' + rid).catch(function () {}).then(function () { delete mapa[col][lid]; }); });
      });
    });
    var cfg = configDe(S), hc = hash(cfg);
    if (forcar || !mapa.config || mapa.config.h !== hc) {
      ops.push(function () {
        if (mapa.config && mapa.config.rid && mapa.config.hk){
          // lê o que está no servidor agora e envia só o que mudou neste aparelho
          return api('GET', '/api/collections/configuracoes/records/' + mapa.config.rid).then(function (srv) {
            var fim = mesclaCfg(cfg, srv.dados || {}, mapa.config.hk);
            return api('PATCH', '/api/collections/configuracoes/records/' + mapa.config.rid, { empresa: auth.empresa, dados: fim }).then(function (rec) {
              // a base passa a ser o que ESTE aparelho tem (não o que veio do servidor): uma cópia antiga na memória nunca conta como mudança
              mapa.config = { rid: rec.id, h: hc, hk: hashesCfg(cfg) };
            });
          });
        }
        var corpo = { empresa: auth.empresa, dados: cfg };
        var p = mapa.config && mapa.config.rid ? api('PATCH', '/api/collections/configuracoes/records/' + mapa.config.rid, corpo)
          : api('POST', '/api/collections/configuracoes/records', corpo);
        return p.then(function (rec) { mapa.config = { rid: rec.id, h: hc, hk: hashesCfg(cfg) }; });
      });
    }
    // nada a enviar: não pisca "salvando" à toa
    if (!ops.length) { enviando = false; marca('ok'); if (pendente) { pendente = false; agenda(); } return Promise.resolve(); }
    marca('sincronizando');
    // em sequência, 4 por vez
    var i = 0;
    function lote() {
      var bloco = ops.slice(i, i + 4); i += 4;
      if (!bloco.length) return Promise.resolve();
      return Promise.all(bloco.map(function (f) { return f(); })).then(lote);
    }
    emCurso = lote().then(function () {
      gravar(CHAVE_SYNC, mapa); enviando = false; marca('ok');
      if (pendente) { pendente = false; agenda(); }
    }).catch(function (e) {
      gravar(CHAVE_SYNC, mapa); enviando = false; marca('erro', e.message);
    }).then(function () { emCurso = null; });
    return emCurso;
  }
  // Juntar dois contatos: espera o envio em andamento, manda só o que mudou e segura os envios
  // automáticos enquanto o servidor junta (senão uma gravação antiga desfaz a mescla).
  function juntarContatos(manter, juntar) {
    return (emCurso || Promise.resolve())
      .then(function () { return enviarAgora(false); })
      .then(function () { travado = true; return api('POST', '/api/abertocore/contatos/juntar', { manter: manter, juntar: juntar }); })
      .then(function (r) { travado = false; agenda(); return r; }, function (e) { travado = false; agenda(); throw e; });
  }
  // Desfaz uma mescla: o servidor recria o contato juntado a partir da foto guardada na hora de juntar
  function separarContato(contato, juntado) {
    return (emCurso || Promise.resolve())
      .then(function () { return enviarAgora(false); })
      .then(function () { travado = true; return api('POST', '/api/abertocore/contatos/separar', { contato: contato, juntado: juntado }); })
      .then(function (r) { travado = false; agenda(); return r; }, function (e) { travado = false; agenda(); throw e; });
  }
  function agenda() { if (!auth) return; if (!pronto) { esperando = true; return; } clearTimeout(timer); timer = setTimeout(function () { enviarAgora(false); }, 1200); }

  // Toda gravação do app no navegador dispara o envio
  Storage.prototype.setItem = function (k, v) {
    setOriginal.call(this, k, v);
    if (this === localStorage && !aplicandoRemoto && (k === CHAVE || k === CHAVE_CONTRATADA)) agenda();
  };


  /* ---------- tempo real e WhatsApp ---------- */
  var wa = { conectado: false, numero: '' };
  function chaveMsg(m) { return m.k || m.wa || (m.de + '|' + m.ts + '|' + m.txt); }
  function unirMsgs(a, b) {
    var vistos = {}, out = [];
    (a || []).concat(b || []).forEach(function (m) {
      if (!m) return;
      var k = chaveMsg(m);
      if (vistos[k] !== undefined) { var i = vistos[k]; out[i] = Object.assign({}, out[i], m); if (!(out[i].pend && m.pend)) delete out[i].pend; return; }
      vistos[k] = out.length; out.push(m);
    });
    out.sort(function (x, y) { return (x.ts || 0) - (y.ts || 0); });
    return out;
  }
  // Junta um contato que veio do servidor com o que está no navegador
  var ETAPAS_ORD = (function () { var p = ler(CHAVE_PERFIL); return p && p.etapas || ['Novo contato', 'Qualificado', 'Proposta enviada', 'Negociação', 'Fechado', 'Perdido']; })();
  // canal da última mensagem do cliente (wamid = WhatsApp, em: = e-mail, o resto da Meta = Instagram ou Messenger)
  function canalDaUltima(c) {
    var m = (c.msgs || []).filter(function (x) { return x.de === 'cli'; }).pop();
    var w = m ? String(m.wa || '') : '';
    if (/^wamid/i.test(w)) return 'WhatsApp';
    if (/^em:/.test(w)) return 'E-mail';
    if (w && !/^cm:/.test(w)) {
      var ids = (c.ids || []).concat([String(c.social || '').split(':')[0]]);
      if (ids.indexOf('ig') >= 0) return 'Instagram';
      if (ids.indexOf('fb') >= 0) return 'Messenger';
    }
    return c.canal || 'WhatsApp';
  }
  // Junta um contato do servidor no estado S (em memória). Não grava: quem chama grava uma vez só.
  function mesclaContato(S, rec) {
    var srv = rec.dados || {}; srv.id = rec.local_id;
    var i = -1;
    for (var j = 0; j < S.contatos.length; j++) if (S.contatos[j].id === rec.local_id) { i = j; break; }
    var antes = i >= 0 ? S.contatos[i] : null;
    var cliAntes = antes ? (antes.msgs || []).filter(function (m) { return m.de === 'cli'; }).length : 0;
    var final;
    if (!antes) final = srv;
    else {
      var localMudou = !mapa.contatos || !mapa.contatos[rec.local_id] || mapa.contatos[rec.local_id].h !== hash(antes);
      final = localMudou ? Object.assign({}, antes) : Object.assign({}, srv);
      final.msgs = unirMsgs(antes.msgs, srv.msgs);
      var cliDepois = final.msgs.filter(function (m) { return m.de === 'cli'; }).length;
      if (cliDepois > cliAntes) { final.naoLidas = Math.max(final.naoLidas || 0, srv.naoLidas || 0); final.status = 'entrada'; }
      if (srv.wa) final.wa = srv.wa;
      if (srv.social) final.social = srv.social;
      if (srv.usuario && (!localMudou || !final.usuario)) final.usuario = srv.usuario; // edição feita aqui e ainda não enviada vale mais que o @ antigo do servidor
      // etiquetas que o servidor pôs (automações, site), menos as que a equipe tirou aqui
      if ((srv.etiquetas || []).length) {
        var fora = final.etiqFora || [], tem = final.etiquetas || [];
        final.etiquetas = tem.concat(srv.etiquetas.filter(function (x) { return tem.indexOf(x) < 0; })).filter(function (x) { return fora.indexOf(x) < 0; });
      }
      // histórico de etapas: junta o do servidor (IA) com o daqui
      if ((srv.hist || []).length) {
        var hv = {}, hs = [];
        (final.hist || []).concat(srv.hist).forEach(function (x) { var k = x && (x.e + '|' + x.ts); if (k && !hv[k]) { hv[k] = 1; hs.push(x); } });
        hs.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
        final.hist = hs.slice(-40);
        if (srv.etapaTs && srv.etapa === final.etapa && (final.etapaTs || 0) < srv.etapaTs) final.etapaTs = srv.etapaTs;
      }
      // mensagem de prospecção que a IA deixou pronta à noite (some quando a equipe a usa)
      if (srv.rascunho && srv.rascunho.txt && (!final.rascunho || (final.rascunho.ts || 0) < (srv.rascunho.ts || 0)) && (srv.rascunho.ts || 0) > (final.rascunhoUsado || 0) && (srv.rascunho.n || 0) === (final.msgs || []).filter(function (m) { return m.de === 'eq' && !m.erro; }).length) final.rascunho = srv.rascunho;
      // o que a IA preencheu no servidor vale sobre uma cópia local mais antiga
      if (srv.ia && (!final.ia || (final.ia.ts || 0) < (srv.ia.ts || 0))) {
        final.ia = srv.ia;
        if (!(final.valor > 0) && srv.valor > 0) final.valor = srv.valor;
        if (!final.followup && srv.followup) final.followup = srv.followup;
        if (srv.etapa && ETAPAS_ORD.indexOf(final.etapa) < ETAPAS_ORD.indexOf(srv.etapa)) final.etapa = srv.etapa;
      }
    }
    var mesmo = antes && igual(antes, final);
    if (mesmo) return;
    if (i >= 0) S.contatos[i] = final; else { S.contatos.push(final); S.prox = S.prox || {}; S.prox.c = Math.max(S.prox.c || 1, rec.local_id + 1); }
    mapa.contatos = mapa.contatos || {};
    mapa.contatos[rec.local_id] = { rid: rec.id, h: hash(srv) };
    var novas = (final.msgs || []).filter(function (m) { return m.de === 'cli'; }).length - cliAntes;
    // enviar: o navegador tinha alterações que o servidor ainda não tem
    return { enviar: !igual(final, srv), detail: { novas: novas > 0 && !final.ignorado ? novas : 0, nome: final.nome, canal: canalDaUltima(final) } };
  }
  function aplicaContato(rec) {
    var S = ler(CHAVE); if (!S || !S.contatos) return;
    var r = mesclaContato(S, rec); if (!r) return;
    aplicandoRemoto = true; gravar(CHAVE, S); gravar(CHAVE_SYNC, mapa); aplicandoRemoto = false;
    if (r.enviar) agenda();
    window.dispatchEvent(new CustomEvent('nuvem:atualizado', { detail: r.detail }));
  }
  // evento criado ou mudado no servidor (agendamento online, cancelamento pelo cliente)
  function mesclaEvento(S, rec) {
    var srv = rec.dados || {}; srv.id = rec.local_id;
    var i = -1; for (var j = 0; j < S.eventos.length; j++) if (S.eventos[j].id === rec.local_id) { i = j; break; }
    if (i >= 0 && JSON.stringify(S.eventos[i]) === JSON.stringify(srv)) return;
    if (i >= 0) S.eventos[i] = srv; else S.eventos.push(srv);
    mapa.eventos = mapa.eventos || {};
    mapa.eventos[rec.local_id] = { rid: rec.id, h: hash(srv) };
    return { detail: { novas: 0, evento: srv.id } };
  }
  function aplicaEvento(rec) {
    var S = ler(CHAVE); if (!S || !S.eventos) return;
    var r = mesclaEvento(S, rec); if (!r) return;
    aplicandoRemoto = true; gravar(CHAVE, S); gravar(CHAVE_SYNC, mapa); aplicandoRemoto = false;
    window.dispatchEvent(new CustomEvent('nuvem:atualizado', { detail: r.detail }));
  }
  // Tudo de uma vez: lê o estado uma vez, junta todos os contatos e eventos que mudaram e grava uma vez só
  // (antes cada contato relia e regravava o estado inteiro: com centenas de leads o celular travava).
  function aplicaLote(contatos, eventos, pulaIguais) {
    var S = ler(CHAVE), mudou = [], enviar = false;
    if (S && S.contatos) {
      contatos.forEach(function (rec) {
        var m = mapa.contatos && mapa.contatos[rec.local_id], srv = rec.dados || {}; srv.id = rec.local_id;
        if (pulaIguais && m && m.rid === rec.id && m.h === hash(srv)) return; // já está igual: evita reler tudo à toa
        var x = mesclaContato(S, rec); if (!x) return;
        if (x.enviar) enviar = true; mudou.push(x.detail);
      });
    }
    if (S && S.eventos) {
      eventos.forEach(function (rec) { var x = mesclaEvento(S, rec); if (x) mudou.push(x.detail); });
    }
    if (!mudou.length) return;
    aplicandoRemoto = true; gravar(CHAVE, S); gravar(CHAVE_SYNC, mapa); aplicandoRemoto = false;
    if (enviar) agenda();
    var comNovas = mudou.filter(function (d) { return d.novas && d.nome; });
    if (!comNovas.length) window.dispatchEvent(new CustomEvent('nuvem:atualizado', { detail: { novas: 0 } }));
    comNovas.slice(0, 3).forEach(function (d) { window.dispatchEvent(new CustomEvent('nuvem:atualizado', { detail: d })); });
  }
  // Tempo real: muitas alterações seguidas (a IA preparando mensagens à noite) viram um único lote
  var filaRT = { c: {}, e: {}, t: null };
  function enfileiraRT(tipo, rec) {
    filaRT[tipo][rec.local_id] = rec;
    if (filaRT.t) return;
    filaRT.t = setTimeout(function () {
      var c = Object.keys(filaRT.c).map(function (k) { return filaRT.c[k]; }), e = Object.keys(filaRT.e).map(function (k) { return filaRT.e[k]; });
      filaRT = { c: {}, e: {}, t: null };
      aplicaLote(c, e, true);
    }, 300);
  }
  /* Puxar para atualizar: busca contatos e eventos no servidor e junta com o que está aqui (mesma regra do tempo real). */
  function atualizar() {
    if (!auth) return Promise.resolve(0);
    return (emCurso || Promise.resolve()).then(function () {
      return Promise.all([listarTudo('contatos'), listarTudo('eventos')]);
    }).then(function (r) {
      aplicaLote(r[0], r[1], true);
      return r[0].length;
    });
  }
  var es = null;
  function tempoReal() {
    if (!auth || !window.EventSource || es) return;
    es = new EventSource(BASE + '/api/realtime');
    es.addEventListener('PB_CONNECT', function (ev) {
      var id; try { id = JSON.parse(ev.data).clientId; } catch (e) { return; }
      fetch(BASE + '/api/realtime', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: auth.token }, body: JSON.stringify({ clientId: id, subscriptions: ['contatos', 'ia_chat', 'eventos'] }) }).catch(function () {});
    });
    es.addEventListener('contatos', function (ev) {
      var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
      if (!d || !d.record || d.record.empresa !== auth.empresa) return;
      if (d.action === 'create' || d.action === 'update') enfileiraRT('c', d.record);
    });
    es.addEventListener('eventos', function (ev) {
      var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
      if (!d || !d.record || d.record.empresa !== auth.empresa) return;
      if (d.action === 'create' || d.action === 'update') enfileiraRT('e', d.record);
    });
    es.addEventListener('ia_chat', function (ev) {
      var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
      if (!d || !d.record || d.record.empresa !== auth.empresa || d.action !== 'create') return;
      var r = d.record;
      window.dispatchEvent(new CustomEvent('nuvem:iachat', { detail: { id: r.id, de: r.de, tipo: r.tipo, txt: r.txt, autor: r.autor, contato: r.contato || null, ts: r.ts } }));
    });
  }
  function statusWa() {
    if (!auth) return Promise.resolve(wa);
    return api('GET', '/api/abertocore/whatsapp').then(function (j) { wa = j || wa; return wa; }).catch(function () { return wa; })
      .then(function (w) { window.dispatchEvent(new CustomEvent('nuvem:pronto')); return w; });
  }
  /* ---------- canais (Instagram, Messenger, e-mail, WhatsApp) ---------- */
  var canaisSt = { canais: [], meta: null, pode: false };
  function statusCanais() {
    if (!auth) return Promise.resolve(canaisSt);
    return api('GET', '/api/abertocore/canais').then(function (j) { canaisSt = j || canaisSt; window.dispatchEvent(new CustomEvent('nuvem:canais')); return canaisSt; })
      .catch(function () { return canaisSt; });
  }
  function canalLigado(tipo) { return (canaisSt.canais || []).some(function (c) { return c.tipo === tipo; }); }
  // envio por um canal do servidor (social ou e-mail), com a mesma lógica do WhatsApp
  function enviarPorCanal(rota, localId, corpo) {
    clearTimeout(timer);
    corpo.contato = localId;
    function tenta() { return api('POST', rota, corpo); }
    return enviarAgora(false).then(tenta).catch(function (e) {
      if (!/não encontrado/i.test(e.message)) throw e;
      return new Promise(function (ok) { setTimeout(ok, 1500); }).then(function () { return enviarAgora(false); }).then(tenta);
    }).then(function (j) {
      if (j && j.dados) aplicaContato({ local_id: localId, id: (mapa.contatos && mapa.contatos[localId] || {}).rid, dados: j.dados });
      return j;
    });
  }
  function enviarWhatsApp(localId, texto, k) {
    // garante que o contato já está no servidor antes de enviar
    clearTimeout(timer);
    function tenta() { return api('POST', '/api/abertocore/whatsapp/enviar', { contato: localId, texto: texto, k: k }); }
    return enviarAgora(false).then(tenta).catch(function (e) {
      if (!/não encontrado/i.test(e.message)) throw e;
      return new Promise(function (ok) { setTimeout(ok, 1500); }).then(function () { return enviarAgora(false); }).then(tenta);
    }).then(function (j) {
      if (j && j.dados) aplicaContato({ local_id: localId, id: (mapa.contatos && mapa.contatos[localId] || {}).rid, dados: j.dados });
      return j;
    });
  }

  /* ---------- indicador e tela de login ---------- */
  var css = '.nv-chip{position:fixed;left:84px;bottom:14px;z-index:9999;font:600 12px/1 Inter,system-ui,sans-serif;padding:8px 11px;border-radius:999px;border:1px solid #d7dde6;background:#fff;color:#1E3050;cursor:pointer;box-shadow:0 2px 8px rgba(15,27,45,.08)}' +
    '.nv-chip i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:#9aa6b6;vertical-align:0}' +
    '.nv-chip.ok i{background:#1f9d55}.nv-chip.sincronizando i{background:#FFB020}.nv-chip.erro i{background:#d64545}' +
    '@media (max-width:760px){.nv-chip{left:auto;right:10px;bottom:74px}}' +
    '.nv-chip.local{background:#2F6FED;border-color:#2F6FED;color:#fff;font-size:13px;padding:9px 14px}.nv-chip.local i{display:none}' +
    '.topo .dir .nv-chip,.barra .dir .nv-chip{position:static;box-shadow:none;white-space:nowrap}.barra .dir .nv-ponto{margin:0 4px}' +
    '.nv-ponto{flex:none;width:10px;height:10px;padding:0;margin-left:7px;border:0;border-radius:50%;background:#9aa6b6;cursor:pointer;box-shadow:0 0 0 3px rgba(154,166,182,.18)}' +
    '.nv-ponto.ok{background:#1f9d55;box-shadow:0 0 0 3px rgba(31,157,85,.18)}.nv-ponto.sincronizando{background:#FFB020;box-shadow:0 0 0 3px rgba(255,176,32,.2)}.nv-ponto.erro{background:#d64545;box-shadow:0 0 0 3px rgba(214,69,69,.2)}' +
    '.nv-fundo{position:fixed;inset:0;background:rgba(8,14,24,.6);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px}' +
    '.nv-caixa{background:var(--branco,#fff);border:1px solid var(--linha,transparent);border-radius:14px;padding:22px;width:100%;max-width:360px;font:15px/1.4 Inter,system-ui,sans-serif;color:var(--texto,#0F1B2D)}' +
    '.nv-caixa h2{font-size:18px;margin:0 0 4px}.nv-caixa p{color:var(--sec,#5b6779);font-size:13px;margin:0 0 14px}' +
    '.nv-caixa label{display:block;font-size:12px;font-weight:600;margin:10px 0 4px}.nv-caixa input{width:100%;box-sizing:border-box;font-size:16px;padding:10px 12px;border:1px solid var(--linha2,#d7dde6);border-radius:10px;background:var(--papel,#fff);color:var(--texto,#0F1B2D)}.nv-caixa input:focus{outline:2px solid #2F6FED;outline-offset:1px;border-color:#2F6FED}' +
    '.nv-caixa .nv-acoes{display:flex;gap:8px;margin-top:16px}.nv-caixa button{flex:1;font:600 14px Inter,system-ui,sans-serif;padding:11px;border-radius:10px;border:1px solid var(--linha2,#d7dde6);background:var(--branco,#fff);color:var(--texto,#0F1B2D);cursor:pointer}' +
    '.nv-caixa button.nv-pri{background:#2F6FED;color:#fff;border-color:#2F6FED}.nv-erro{color:#d64545;font-size:13px;margin-top:10px;min-height:1em}';
  var chip;
  function marca(e, msg) {
    var mudou = estado !== e;
    estado = e;
    if (mudou) setTimeout(function () { window.dispatchEvent(new CustomEvent('nuvem:estado', { detail: { estado: e } })); }, 0);
    if (!chip) return;
    var txt = !auth ? 'Entrar' : e === 'ok' ? 'Salvo no servidor' : e === 'sincronizando' ? 'Salvando…' : e === 'erro' ? 'Sem conexão · tentar de novo' : 'Servidor';
    chip.title = msg || (auth ? txt + ' · ' + auth.email + (e === 'erro' ? '. Toque para tentar de novo.' : '') : 'Os dados estão só neste navegador. Clique para entrar.');
    if (chip.classList.contains('nv-ponto') || chip.getAttribute('data-ponto')) {
      chip.className = 'nv-ponto ' + e; chip.setAttribute('aria-label', chip.title); chip.innerHTML = '';
    } else {
      chip.className = 'nv-chip ' + e; chip.innerHTML = '<i></i>' + txt;
    }
  }
  function telaLogin() {
    var f = document.createElement('div'); f.className = 'nv-fundo';
    f.innerHTML = '<form class="nv-caixa"><h2>Entrar no AbertoCore</h2><p>Seus dados ficam salvos no servidor e aparecem em qualquer aparelho.</p>' +
      '<label for="nv-email">E-mail</label><input id="nv-email" type="email" autocomplete="username" required>' +
      '<label for="nv-senha">Senha</label><input id="nv-senha" type="password" autocomplete="current-password" required>' +
      '<div class="nv-erro" id="nv-erro"></div><div class="nv-acoes"><button type="button" id="nv-cancela">Cancelar</button><button class="nv-pri" type="submit">Entrar</button></div></form>';
    document.body.appendChild(f);
    f.querySelector('#nv-email').focus();
    f.querySelector('#nv-cancela').onclick = function () { f.remove(); };
    f.querySelector('form').onsubmit = function (ev) {
      ev.preventDefault();
      var b = f.querySelector('.nv-pri'); b.disabled = true; b.textContent = 'Entrando…';
      entrar(f.querySelector('#nv-email').value.trim(), f.querySelector('#nv-senha').value).then(function (r) {
        f.remove(); location.reload();
      }).catch(function (e) { f.querySelector('#nv-erro').textContent = /fetch|network/i.test(e.message) ? 'Sem conexão com o servidor. Verifique a internet e tente de novo.' : e.message; b.disabled = false; b.textContent = 'Entrar'; });
    };
  }
  function iniciaUI() {
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    chip = document.createElement('button'); chip.type = 'button';
    chip.onclick = function () {
      if (!auth) return telaLogin();
      if (estado === 'erro') return enviarAgora(true);
      if (window.dispatchEvent(new CustomEvent('nuvem:status', { cancelable: true, detail: { texto: chip.title } }))) alert(chip.title);
    };
    var dir = document.querySelector('.topo .dir') || document.querySelector('.barra .dir'), mt = document.querySelector('.marca-topo');
    if (auth && mt) { chip.setAttribute('data-ponto', '1'); chip.className = 'nv-ponto'; mt.appendChild(chip); }
    else if (auth && dir) { chip.setAttribute('data-ponto', '1'); chip.className = 'nv-ponto'; dir.insertBefore(chip, dir.firstChild); }
    else if (dir) dir.insertBefore(chip, dir.firstChild); else document.body.appendChild(chip);
    marca(auth ? 'sincronizando' : 'local');
    if (auth) {
      // Atualiza com o que está no servidor ao abrir a página
      baixarPerfil().then(function (mudouPerfil) {
        if (mudouPerfil && !sessionStorage.getItem('nv-perfil')) { sessionStorage.setItem('nv-perfil', '1'); location.reload(); return new Promise(function () {}); }
        sessionStorage.removeItem('nv-perfil');
        return baixar();
      }).then(function (r) {
        pronto = true;
        var local = ler(CHAVE);
        if (r.vazio) { tempoReal(); statusWa(); statusCanais(); return enviarAgora(true); }
        var mudou = JSON.stringify(r.S.contatos) !== JSON.stringify((local || {}).contatos) || JSON.stringify(r.S.eventos) !== JSON.stringify((local || {}).eventos) || JSON.stringify(r.S.produtos) !== JSON.stringify((local || {}).produtos);
        aplicarRemoto(r); marca('ok'); tempoReal(); statusWa(); statusCanais();
        if (mudou && !sessionStorage.getItem('nv-recarregou')) { sessionStorage.setItem('nv-recarregou', '1'); location.reload(); }
        else { sessionStorage.removeItem('nv-recarregou'); if (esperando) { esperando = false; agenda(); } }
      }).catch(function (e) { marca('erro', e.message); });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciaUI); else iniciaUI();

  window.Nuvem = { atualizar: atualizar, entrar: entrar, sair: sair, enviar: function () { return enviarAgora(true); }, juntar: juntarContatos, separar: separarContato, logado: function () { return !!auth; }, usuario: function () { return auth; }, empresaNome: function () { try { return localStorage.getItem('abertocore-empresa-nome') || ''; } catch (e) { return ''; } },
    waConectado: function () { return !!wa.conectado; }, estado: function () { return estado; }, telaLogin: telaLogin,
    req: req, entrarComResposta: entrarComResposta,
    site: function (metodo, caminho) { return api(metodo, '/api/abertocore/site-metricas' + (caminho || '')); },
    ia: function (metodo, caminho, corpo) { return api(metodo, '/api/abertocore/ia' + (caminho || ''), corpo); }, waNumero: function () { return wa.numero; }, enviarWhatsApp: enviarWhatsApp,
    canais: function () { return canaisSt; }, statusCanais: statusCanais, canalLigado: canalLigado,
    enviarSocial: function (localId, texto, k, via) { return enviarPorCanal('/api/abertocore/social/enviar', localId, { texto: texto, k: k, via: via }); },
    enviarEmail: function (localId, texto, k, assunto) { return enviarPorCanal('/api/abertocore/email/enviar', localId, { texto: texto, k: k, assunto: assunto }); },
    enviarArquivo: function (localId, arquivo, texto, k) { return enviarPorCanal('/api/abertocore/arquivo/enviar', localId, { arquivo: arquivo, texto: texto, k: k }); },
    arquivos: function (filtro) { return api('GET', '/api/collections/arquivos/records?perPage=200&sort=-created' + (filtro ? '&filter=' + encodeURIComponent(filtro) : '')).then(function (j) { return j.items || []; }); },
    sobeArquivo: function (arq, nome, tipo, contato) {
      var f = new FormData(); f.append('empresa', auth.empresa); f.append('nome', nome); f.append('tipo', tipo || 'biblioteca');
      if (contato) f.append('contato', String(contato)); f.append('arquivo', arq, nome);
      return api('POST', '/api/collections/arquivos/records', f);
    },
    apagaArquivo: function (id) { return api('DELETE', '/api/collections/arquivos/records/' + id); },
    urlFoto: function (p) { return BASE + '/api/files/' + p + '?thumb=96x96'; },
    urlArquivo: function (r) { return BASE + '/api/files/arquivos/' + r.id + '/' + encodeURIComponent(r.arquivo); },
    api: api };
})();
