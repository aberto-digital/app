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
  var estado = 'local', ultimoErro = '';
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
    return fetch(BASE + caminho, op).then(function (r) { ocupa(-1); return r; }, function () { ocupa(-1); throw new Error('Sem conexão com o servidor. Confira a internet e tente de novo.'); }).then(function (r) {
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
      S.ia = c.ia; S.bot = c.bot; S.email = c.email; S.agenda = c.agenda; S.respostas = c.respostas; S.msgsCanal = c.msgsCanal || {}; S.prox = c.prox; S.catalogoV = c.catalogoV; S.fid = c.fid; S.enterpriseMigrado = c.enterpriseMigrado; S.filtros = c.filtros;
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
    var apag = mapa && mapa.apagados; mapa = r.mapa; if (apag) mapa.apagados = apag; // o que a pessoa apagou e ainda não subiu continua marcado
    gravar(CHAVE_SYNC, mapa);
    aplicandoRemoto = false;
  }

  /* Ao abrir a página: baixa o servidor e aplica no navegador. */
  function baixaEAplica() {
    return baixar().then(function (r) {
      var local = ler(CHAVE);
      if (r.vazio) return { vazio: true };
      var pend = mesclaAbertura(r, local);
      var mudou = JSON.stringify(r.S.contatos) !== JSON.stringify((local || {}).contatos) || JSON.stringify(r.S.eventos) !== JSON.stringify((local || {}).eventos) || JSON.stringify(r.S.produtos) !== JSON.stringify((local || {}).produtos);
      aplicarRemoto(r);
      return { vazio: false, mudou: mudou, pend: pend };
    });
  }
  /* O que foi alterado aqui e ainda não subiu ao servidor não pode ser apagado pelo download da abertura.
     Isso acontece quando a página congela antes do envio agendado (o iPhone faz isso ao abrir o Instagram para mandar uma mensagem).
     Item mudado aqui (hash diferente do da última sincronização) ou criado aqui: contato junta com o do servidor (mesclaContato, a mesma regra do tempo real);
     evento e produto ficam como estão aqui se o servidor não mexeu neles. Se o servidor tem outro item com o mesmo número, vale o do servidor.
     Devolve true se sobrou algo para enviar. Altera r.S; quem chama grava. */
  function mesclaAbertura(r, local) {
    if (!local || !r || !r.S) return false;
    var pend = false, velho = mapa || {};
    COLS.forEach(function (col) {
      var lista = r.S[col] || [], porId = {};
      lista.forEach(function (x, i) { porId[x.id] = i; });
      (local[col] || []).forEach(function (it) {
        var m = (velho[col] || {})[it.id], i = porId[it.id], nm = (r.mapa[col] || {})[it.id];
        if (m && m.h === hash(it)) return; // igual à última sincronização: vale o servidor
        if (i === undefined) { if (!m) { lista.push(it); pend = true; } return; } // criado aqui e ainda não enviado; se já estava sincronizado e sumiu do servidor, outro aparelho apagou
        if (!m) return; // número já usado no servidor por outro item: o do servidor vale
        if (col === 'contatos') {
          var temp = { contatos: [it], prox: {} };
          mesclaContato(temp, { id: nm && nm.rid, local_id: it.id, dados: lista[i] });
          if (!igual(temp.contatos[0], lista[i])) { lista[i] = temp.contatos[0]; pend = true; }
        } else if (nm && nm.h === m.h) { lista[i] = it; pend = true; } // o servidor não mexeu: vale a alteração daqui
      });
      var ap = (velho.apagados || {})[col] || {};
      var antes = lista.length;
      lista = lista.filter(function (x) { return !ap[x.id]; }); // apagado aqui de propósito e ainda não enviado: não volta do servidor
      if (lista.length !== antes) pend = true; // e o apagamento ainda precisa subir
      lista.sort(function (a, b) { return a.id - b.id; });
      r.S[col] = lista;
    });
    return pend;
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
    return { ia: S.ia, bot: S.bot, email: S.email, agenda: S.agenda, respostas: S.respostas, msgsCanal: S.msgsCanal, prox: S.prox, catalogoV: S.catalogoV, fid: S.fid, enterpriseMigrado: S.enterpriseMigrado, filtros: S.filtros, contratada: ler(CHAVE_CONTRATADA) || undefined };
  }
  function campos(col, item) {
    if (col === 'contatos') return { nome: item.nome || '', telefone: item.tel || '', canal: item.canal || '', etapa: item.etapa || '' };
    if (col === 'eventos') return { titulo: item.titulo || '', data: item.data || '' };
    return { nome: item.nome || '', tipo: item.tipo || '' };
  }
  /* Configuração (S.ia etc.) vai por campo: um aparelho com a cópia antiga não pode apagar o que outro salvou.
     hk guarda o hash de cada chave (e de cada campo de ia) na última sincronização; só o que mudou aqui é enviado, o resto fica como está no servidor. */
  function hashesCfg(c) {
    var hk = { top: {}, ia: {}, fil: {} };
    Object.keys(c || {}).forEach(function (k) { hk.top[k] = hash(c[k]); });
    Object.keys((c && c.ia) || {}).forEach(function (f) { hk.ia[f] = hash(c.ia[f]); });
    Object.keys((c && c.filtros) || {}).forEach(function (u) { hk.fil[u] = hash(c.filtros[u]); });
    return hk;
  }
  function mesclaCfg(local, srv, base) {
    var out = Object.assign({}, srv || {});
    Object.keys(local).forEach(function (k) {
      if (local[k] === undefined) return;
      if (hash(local[k]) === (base.top || {})[k]) return; // não mudou aqui: vale o servidor
      if (k === 'filtros' && local.filtros && typeof local.filtros === 'object') { // filtros por pessoa: cada um só troca o seu
        var fl = Object.assign({}, out.filtros || {});
        Object.keys(local.filtros).forEach(function (u) { if (hash(local.filtros[u]) !== (base.fil || {})[u]) fl[u] = local.filtros[u]; });
        out.filtros = fl; return;
      }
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
    // a última gravação local falhou (memória do aparelho cheia): esta cópia está defasada e não vai ao servidor
    if (window.__salvaFalhou) { marca('erro', 'A memória deste aparelho está cheia. Atualize a página ou limpe o armazenamento do navegador.'); return Promise.resolve(); }
    enviando = true;
    var ops = [], cargaIncompleta = false;
    // Envio de tudo (sair, tentar de novo): uma lista só em vez de uma leitura por contato
    var listaSrv = null;
    function srvDoContato(rid) {
      if (!forcar) return api('GET', '/api/collections/contatos/records/' + rid);
      listaSrv = listaSrv || listarTudo('contatos').then(function (l) { var m = {}; l.forEach(function (r) { m[r.id] = r; }); return m; });
      return listaSrv.then(function (m) { return m[rid] || null; });
    }
    COLS.forEach(function (col) {
      mapa[col] = mapa[col] || {};
      var vistos = {};
      (S[col] || []).forEach(function (item) {
        if (item.id == null) return;
        vistos[item.id] = true;
        var h = hash(item), atual = mapa[col][item.id];
        if (!forcar && atual && atual.h === h) return;
        var corpo = Object.assign({ empresa: auth.empresa, local_id: item.id, dados: item }, campos(col, item));
        function enviaItem(c, hh) {
          var p = atual && atual.rid ? api('PATCH', '/api/collections/' + col + '/records/' + atual.rid, c) : api('POST', '/api/collections/' + col + '/records', c);
          return p.then(function (rec) { mapa[col][item.id] = { rid: rec.id, h: hh }; });
        }
        ops.push(function () {
          // Contato que já existe no servidor: o PATCH leva o contato inteiro, então antes confere se o servidor mudou
          // desde a última leitura (mensagem que chegou pelo webhook e o tempo real não entregou) e junta, para não apagá-la.
          if (col === 'contatos' && atual && atual.rid) {
            return srvDoContato(atual.rid).then(function (srv) {
              if (!srv) return enviaItem(corpo, h);
              var dsrv = srv.dados || {}; dsrv.id = srv.local_id;
              var Sx = hash(dsrv) !== atual.h ? ler(CHAVE) : null, r = Sx && Sx.contatos ? mesclaContato(Sx, srv) : null;
              if (!r) return enviaItem(corpo, h);
              aplicandoRemoto = true; gravar(CHAVE, Sx); aplicandoRemoto = false;
              var junto = null; Sx.contatos.forEach(function (c) { if (c.id === item.id) junto = c; });
              window.dispatchEvent(new CustomEvent('nuvem:atualizado', { detail: r.detail }));
              return enviaItem(Object.assign({}, corpo, { dados: junto }, campos(col, junto)), hash(junto));
            });
          }
          return enviaItem(corpo, h);
        });
      });
      // Um item só some do servidor quando uma pessoa o apagou de propósito (Nuvem.apagou, chamado onde o app exclui).
      // Sumir da cópia deste aparelho NÃO apaga no servidor: cópia defasada, armazenamento cortado ou versão antiga não podem
      // decidir isso. O que sumiu sem ninguém apagar volta do servidor. Em 31/12/2026 um iPad apagou 127 contatos assim.
      var marcas = (mapa.apagados && mapa.apagados[col]) || {};
      Object.keys(mapa[col]).forEach(function (lid) {
        if (vistos[lid]) { delete marcas[lid]; return; }
        if (!marcas[lid]) { cargaIncompleta = true; return; }
        var rid = mapa[col][lid].rid;
        ops.push(function () { return api('DELETE', '/api/collections/' + col + '/records/' + rid).then(function () { delete mapa[col][lid]; delete marcas[lid]; }, function (e) { if (/404|n[ãa]o encontrad|not found/i.test(String(e && e.message))) { delete mapa[col][lid]; delete marcas[lid]; } /* recusado pelo servidor: continua lá e volta para este aparelho */ else { delete marcas[lid]; cargaIncompleta = true; } }); });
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
    if (cargaIncompleta) {
      // este aparelho está com bem menos itens que o servidor: nada foi apagado lá; puxa o que falta e avisa
      try { window.dispatchEvent(new CustomEvent('nuvem:cargaIncompleta')); } catch (e) {}
      setTimeout(function () { (emCurso || Promise.resolve()).then(baixaEAplica).then(function () { try { window.dispatchEvent(new CustomEvent('nuvem:atualizado', { detail: {} })); } catch (e) {} }).catch(function () {}); }, 0);
    }
    // nada a enviar: não pisca "salvando" à toa
    if (!ops.length) { enviando = false; marca('ok'); if (pendente) { pendente = false; agenda(); } return Promise.resolve(); }
    marca('sincronizando');
    // em sequência, 4 por vez
    var i = 0, primeiroErro = null;
    function lote() {
      var bloco = ops.slice(i, i + 4); i += 4;
      if (!bloco.length) return Promise.resolve();
      // um item que o servidor recusa não segura os outros: o erro é guardado e mostrado no fim
      return Promise.all(bloco.map(function (f) { return f().catch(function (e) { if (!primeiroErro) primeiroErro = e; }); })).then(lote);
    }
    emCurso = lote().then(function () {
      if (primeiroErro) throw primeiroErro;
      gravar(CHAVE_SYNC, mapa); enviando = false; marca('ok');
      if (pendente) { pendente = false; agenda(); }
    }).catch(function (e) {
      gravar(CHAVE_SYNC, mapa); enviando = false; marca('erro', e.message);
    }).then(function () { emCurso = null; });
    return emCurso;
  }
  // A pessoa apagou este item de propósito (excluir conversa, produto): só assim o envio apaga no servidor.
  function apagou(col, id) {
    if (!auth) return;
    mapa.apagados = mapa.apagados || {}; mapa.apagados[col] = mapa.apagados[col] || {}; mapa.apagados[col][id] = 1;
    try { gravar(CHAVE_SYNC, mapa); } catch (e) {}
  }
  // Juntar dois contatos: espera o envio em andamento, manda só o que mudou e segura os envios
  // automáticos enquanto o servidor junta (senão uma gravação antiga desfaz a mescla).
  function juntarContatos(manter, juntar) {
    return (emCurso || Promise.resolve())
      .then(function () { return enviarAgora(false); })
      .then(function () { travado = true; return api('POST', '/api/abertocore/contatos/juntar', { manter: manter, juntar: juntar }); })
      .then(function (r) { travado = false; try { if (mapa.contatos) { delete mapa.contatos[juntar]; gravar(CHAVE_SYNC, mapa); } } catch (e) {} agenda(); return r; }, function (e) { travado = false; agenda(); throw e; });
  }
  // Desfaz uma mescla: o servidor recria o contato juntado a partir da foto guardada na hora de juntar
  function separarContato(contato, juntado) {
    return (emCurso || Promise.resolve())
      .then(function () { return enviarAgora(false); })
      .then(function () { travado = true; return api('POST', '/api/abertocore/contatos/separar', { contato: contato, juntado: juntado }); })
      // o contato recriado já existe no servidor: guarda qual é o registro, para o próximo envio atualizar em vez de criar outro
      .then(function (r) {
        return api('GET', '/api/collections/contatos/records?perPage=1&filter=' + encodeURIComponent('local_id = ' + (+juntado))).then(function (j) {
          var rec = (j.items || [])[0]; if (!rec || rec.local_id !== +juntado) return;
          var d = rec.dados || {}; d.id = rec.local_id;
          mapa.contatos = mapa.contatos || {}; mapa.contatos[juntado] = { rid: rec.id, h: hash(d) }; gravar(CHAVE_SYNC, mapa);
        }).catch(function () {}).then(function () { return r; });
      })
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
      if (cliDepois > cliAntes) { 
        final.naoLidas = Math.max(final.naoLidas || 0, srv.naoLidas || 0);
        // só vai para "Para responder" se a última fala é do cliente; se a IA já respondeu no servidor, vale o status de lá
        var falas = final.msgs.filter(function (m) { return m.de !== 'sis'; });
        final.status = falas[falas.length - 1].de === 'cli' ? 'entrada' : (srv.status || final.status);
      }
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
    return { enviar: !igual(final, srv), detail: { novas: novas > 0 && !final.ignorado ? novas : 0, nome: final.nome, id: final.id, canal: canalDaUltima(final) } };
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
      window.dispatchEvent(new CustomEvent('nuvem:iachat', { detail: { id: r.id, de: r.de, tipo: r.tipo, txt: r.txt, autor: r.autor, contato: r.contato || null, alvo: r.alvo || '', ts: r.ts } }));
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
    '.nv-marca svg{display:block;height:30px;width:auto;margin:0 0 16px}.nv-caixa h2{font-size:18px;margin:0 0 4px}.nv-caixa p{color:var(--sec,#5b6779);font-size:13px;margin:0 0 14px}' +
    '.nv-caixa label{display:block;font-size:12px;font-weight:600;margin:10px 0 4px}.nv-caixa input{width:100%;box-sizing:border-box;font-size:16px;padding:10px 12px;border:1px solid var(--linha2,#d7dde6);border-radius:10px;background:var(--papel,#fff);color:var(--texto,#0F1B2D)}.nv-caixa input:focus{outline:2px solid #2F6FED;outline-offset:1px;border-color:#2F6FED}' +
    '.nv-caixa .nv-acoes{display:flex;gap:8px;margin-top:16px}.nv-caixa button{flex:1;font:600 14px Inter,system-ui,sans-serif;padding:11px;border-radius:10px;border:1px solid var(--linha2,#d7dde6);background:var(--branco,#fff);color:var(--texto,#0F1B2D);cursor:pointer}' +
    '.nv-caixa button.nv-pri{background:#2F6FED;color:#fff;border-color:#2F6FED}.nv-erro{color:#d64545;font-size:13px;margin-top:10px;min-height:1em}';
  var chip;
  function marca(e, msg) {
    var mudou = estado !== e || (e === 'erro' && ultimoErro !== (msg || ''));
    estado = e; ultimoErro = e === 'erro' ? String(msg || '') : '';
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
    f.innerHTML = '<form class="nv-caixa" role="dialog" aria-modal="true" aria-labelledby="nv-titulo"><div class="nv-marca"><svg viewBox="217 201 2314 322" role="img" aria-label="AbertoCore"><linearGradient id="nvmg" gradientUnits="userSpaceOnUse" x1="400" y1="340" x2="860" y2="871"><stop stop-color="#FFC81E"/><stop offset=".55" stop-color="#FF9E08"/><stop offset="1" stop-color="#FFC62A"/></linearGradient><linearGradient id="nvmb" gradientUnits="userSpaceOnUse" x1="660" y1="0" x2="774" y2="0"><stop stop-color="#20B4FF"/><stop offset=".4" stop-color="#0A6CFF"/><stop offset="1" stop-color="#0046D2"/></linearGradient><linearGradient id="nvmc" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#FFC21A"/><stop offset="1" stop-color="#FF9A12"/></linearGradient><g transform="translate(-7.72 8.16) scale(0.58802)"><path d="M481 848V574a146.5 146.5 0 0 1 293 0v274z" fill="#0B1B33"/><path d="M660 805V430.8A146.5 146.5 0 0 1 774 574v274z" fill="url(#nvmb)"/><path d="M481 848l179-43 114 43z" fill="#148CFF"/><path d="M382 871V578a246.5 246.5 0 0 1 493 0v293l-101-23V574a146.5 146.5 0 0 0-293 0v274z" fill="url(#nvmg)"/></g><path transform="translate(1591.6 506.8) rotate(-90)" d="M33.7,286.8V143.4A109.7,109.7 0 0 1 253.1,143.4V286.8" fill="none" stroke="url(#nvmc)" stroke-width="67.3"/><path fill="currentColor" d="M664.4 506.4Q644.8 506.4 628.4 498.2Q612 490 601.6 476.2Q591.2 462.4 589.6 445.2V363.2Q591.2 346 601.6 332.6Q612 319.2 628.4 311.6Q644.8 304 664.4 304Q692 304 713.4 317.2Q734.8 330.4 747 353.2Q759.2 376 759.2 405.2Q759.2 434.4 747 457.2Q734.8 480 713.4 493.2Q692 506.4 664.4 506.4ZM552.4 502.4V212H613.6V355.6L603.6 402.8L612.8 450V502.4ZM653.6 451.2Q666.4 451.2 676.2 445.2Q686 439.2 691.6 428.8Q697.2 418.4 697.2 405.2Q697.2 391.6 691.6 381.2Q686 370.8 676.2 365Q666.4 359.2 653.6 359.2Q640.8 359.2 630.8 365Q620.8 370.8 615.4 381.2Q610 391.6 610 405.2Q610 418.8 615.6 429.2Q621.2 439.6 631 445.4Q640.8 451.2 653.6 451.2ZM886.4 506.8Q854.8 506.8 830.2 493.8Q805.6 480.8 791.6 457.6Q777.6 434.4 777.6 405.2Q777.6 376 791.4 353Q805.2 330 828.8 316.8Q852.4 303.6 882 303.6Q910.8 303.6 932.8 316Q954.8 328.4 967.4 350.4Q980 372.4 980 400.8Q980 406 979.4 411.8Q978.8 417.6 977.2 425.2L809.6 425.6V383.6L951.2 383.2L924.8 400.8Q924.4 384 919.6 373Q914.8 362 905.4 356.2Q896 350.4 882.4 350.4Q868 350.4 857.4 357Q846.8 363.6 841 375.6Q835.2 387.6 835.2 404.8Q835.2 422 841.4 434.2Q847.6 446.4 859 453Q870.4 459.6 886 459.6Q900.4 459.6 912 454.6Q923.6 449.6 932.4 439.6L966 473.2Q951.6 490 931.2 498.4Q910.8 506.8 886.4 506.8ZM1009.6 502.4V308H1070.8V502.4ZM1070.8 395.6 1045.2 375.6Q1052.8 341.6 1070.8 322.8Q1088.8 304 1120.8 304Q1134.8 304 1145.4 308.2Q1156 312.4 1164 321.2L1127.6 367.2Q1123.6 362.8 1117.6 360.4Q1111.6 358 1104 358Q1088.8 358 1079.8 367.4Q1070.8 376.8 1070.8 395.6ZM1214.8 502.4V227.6H1276V502.4ZM1170.8 360V308H1320V360ZM1440.4 506.8Q1410.4 506.8 1386.2 493.4Q1362 480 1348 456.8Q1334 433.6 1334 404.8Q1334 376 1348 353.2Q1362 330.4 1386 317Q1410 303.6 1440.4 303.6Q1470.8 303.6 1494.8 316.8Q1518.8 330 1532.8 353Q1546.8 376 1546.8 404.8Q1546.8 433.6 1532.8 456.8Q1518.8 480 1494.8 493.4Q1470.8 506.8 1440.4 506.8ZM1440.4 451.2Q1453.6 451.2 1463.6 445.4Q1473.6 439.6 1479 429Q1484.4 418.4 1484.4 404.8Q1484.4 391.2 1478.8 381Q1473.2 370.8 1463.4 365Q1453.6 359.2 1440.4 359.2Q1427.6 359.2 1417.6 365Q1407.6 370.8 1402 381.2Q1396.4 391.6 1396.4 405.2Q1396.4 418.4 1402 429Q1407.6 439.6 1417.6 445.4Q1427.6 451.2 1440.4 451.2ZM2017.6 506.8Q1987.6 506.8 1963.4 493.4Q1939.2 480 1925.2 456.8Q1911.2 433.6 1911.2 404.8Q1911.2 376 1925.2 353.2Q1939.2 330.4 1963.2 317Q1987.2 303.6 2017.6 303.6Q2048 303.6 2072 316.8Q2096 330 2110 353Q2124 376 2124 404.8Q2124 433.6 2110 456.8Q2096 480 2072 493.4Q2048 506.8 2017.6 506.8ZM2017.6 451.2Q2030.8 451.2 2040.8 445.4Q2050.8 439.6 2056.2 429Q2061.6 418.4 2061.6 404.8Q2061.6 391.2 2056 381Q2050.4 370.8 2040.6 365Q2030.8 359.2 2017.6 359.2Q2004.8 359.2 1994.8 365Q1984.8 370.8 1979.2 381.2Q1973.6 391.6 1973.6 405.2Q1973.6 418.4 1979.2 429Q1984.8 439.6 1994.8 445.4Q2004.8 451.2 2017.6 451.2ZM2154.4 502.4V308H2215.6V502.4ZM2215.6 395.6 2190 375.6Q2197.6 341.6 2215.6 322.8Q2233.6 304 2265.6 304Q2279.6 304 2290.2 308.2Q2300.8 312.4 2308.8 321.2L2272.4 367.2Q2268.4 362.8 2262.4 360.4Q2256.4 358 2248.8 358Q2233.6 358 2224.6 367.4Q2215.6 376.8 2215.6 395.6ZM2428 506.8Q2396.4 506.8 2371.8 493.8Q2347.2 480.8 2333.2 457.6Q2319.2 434.4 2319.2 405.2Q2319.2 376 2333 353Q2346.8 330 2370.4 316.8Q2394 303.6 2423.6 303.6Q2452.4 303.6 2474.4 316Q2496.4 328.4 2509 350.4Q2521.6 372.4 2521.6 400.8Q2521.6 406 2521 411.8Q2520.4 417.6 2518.8 425.2L2351.2 425.6V383.6L2492.8 383.2L2466.4 400.8Q2466 384 2461.2 373Q2456.4 362 2447 356.2Q2437.6 350.4 2424 350.4Q2409.6 350.4 2399 357Q2388.4 363.6 2382.6 375.6Q2376.8 387.6 2376.8 404.8Q2376.8 422 2383 434.2Q2389.2 446.4 2400.6 453Q2412 459.6 2427.6 459.6Q2442 459.6 2453.6 454.6Q2465.2 449.6 2474 439.6L2507.6 473.2Q2493.2 490 2472.8 498.4Q2452.4 506.8 2428 506.8Z"/></svg></div><h2 id="nv-titulo">Entrar no AbertoCore</h2><p>Seus dados ficam salvos no servidor e aparecem em qualquer aparelho.</p>' +
      '<label for="nv-email">E-mail</label><input id="nv-email" type="email" autocomplete="username" required>' +
      '<label for="nv-senha">Senha</label><input id="nv-senha" type="password" autocomplete="current-password" required>' +
      '<div class="nv-erro" id="nv-erro" role="alert"></div><div class="nv-acoes"><button type="button" id="nv-cancela">Cancelar</button><button class="nv-pri" type="submit">Entrar</button></div></form>';
    var voltaA = document.activeElement; // o foco volta para quem abriu a janela
    function fecha() { f.remove(); if (voltaA && voltaA.focus && document.contains(voltaA)) voltaA.focus(); }
    document.body.appendChild(f);
    f.querySelector('#nv-email').focus();
    f.onkeydown = function (ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); return fecha(); }
      if (ev.key !== 'Tab') return;
      var itens = [].slice.call(f.querySelectorAll('input,button')).filter(function (x) { return !x.disabled; });
      if (!itens.length) return;
      var ini = itens[0], fim = itens[itens.length - 1];
      if (ev.shiftKey && (document.activeElement === ini || !f.contains(document.activeElement))) { ev.preventDefault(); fim.focus(); }
      else if (!ev.shiftKey && (document.activeElement === fim || !f.contains(document.activeElement))) { ev.preventDefault(); ini.focus(); }
    };
    f.querySelector('#nv-cancela').onclick = fecha;
    f.querySelector('form').onsubmit = function (ev) {
      ev.preventDefault();
      var b = f.querySelector('.nv-pri'); b.disabled = true; b.textContent = 'Entrando…';
      entrar(f.querySelector('#nv-email').value.trim(), f.querySelector('#nv-senha').value).then(function (r) {
        f.remove(); location.reload();
      }).catch(function (e) { f.querySelector('#nv-erro').textContent = /fetch|network/i.test(e.message) ? 'Sem conexão com o servidor. Verifique a internet e tente de novo.' : e.message; b.disabled = false; b.textContent = 'Entrar'; f.querySelector('#nv-senha').focus(); });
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
        return baixaEAplica();
      }).then(function (x) {
        pronto = true;
        if (x.vazio) { tempoReal(); statusWa(); statusCanais(); return enviarAgora(true); }
        marca('ok'); tempoReal(); statusWa(); statusCanais();
        if (x.pend) agenda(); // havia alterações feitas aqui e ainda não enviadas: seguem para o servidor
        if (x.mudou && !sessionStorage.getItem('nv-recarregou')) { sessionStorage.setItem('nv-recarregou', '1'); location.reload(); }
        else { sessionStorage.removeItem('nv-recarregou'); if (esperando) { esperando = false; agenda(); } }
      }).catch(function (e) { marca('erro', e.message); });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciaUI); else iniciaUI();

  window.Nuvem = { apagou: apagou, _abre: function () { pronto = true; return baixaEAplica().then(function (x) { if (x.pend) agenda(); return x; }); }, atualizar: atualizar, entrar: entrar, sair: sair, enviar: function () { return enviarAgora(true); }, juntar: juntarContatos, separar: separarContato, logado: function () { return !!auth; }, usuario: function () { return auth; }, empresaNome: function () { try { return localStorage.getItem('abertocore-empresa-nome') || ''; } catch (e) { return ''; } },
    waConectado: function () { return !!wa.conectado; }, estado: function () { return estado; }, erroMsg: function () { return ultimoErro; }, telaLogin: telaLogin,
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
