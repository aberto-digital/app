/* =====================================================================
   AbertoCore: recompensas, indicações, estoque e notas (regras puras)

   Sem tela e sem acesso ao navegador: recebe o estado S (o mesmo do CRM) e
   as datas em texto AAAA-MM-DD, e devolve o que mudou. A tela fica em
   core/fidelidade-ui.js. Os testes ficam em tests/fidelidade/.

   Onde cada coisa é guardada (tudo sincroniza com o servidor):
     c.fid          no contato: sessões feitas, brindes e desconto da próxima sessão
     S.fid.cfg      regras da empresa (podem ser mudadas na tela Recompensas)
     S.fid.indicacoes  cada indicação, com o código promocional do indicado
     S.fid.notas    notas fiscais (rascunho, enviada, emitida, cancelada)
     p.estoque      saldo do produto (vazio = sem controle), p.estmin = mínimo, p.estmov = histórico
   ===================================================================== */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Fid = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PADRAO = {
    recompensa: { ativo: true, sessoes: 3, brinde: 'Personalização', repete: true, vale: 'ambos' },
    indicacao: { ativo: true, amigos: 3, dias: 30, vale: 'ambos', tipo: 'desconto', descontoProxima: 50, brinde: 'Brinde da casa' },
    codigo: { desconto: 10, validadeDias: 30 },
    estoque: { aviso: true, minPadrao: null, baixaAuto: true }
  };
  var MAX_MOV = 100;

  function copia(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, pad) { v = Number(v); return isFinite(v) ? v : pad; }
  function arred(v) { return Math.round(v * 100) / 100; }
  function soDigitos(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }
  function addDias(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function diasEntre(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5); }
  function maxId(L) { return L.reduce(function (m, x) { return Math.max(m, x.id || 0); }, 0); }

  /* ---------- estado e regras ---------- */
  function garante(S) {
    S.fid = S.fid || {};
    S.fid.cfg = S.fid.cfg || {};
    S.fid.indicacoes = S.fid.indicacoes || [];
    S.fid.notas = S.fid.notas || [];
    return S.fid;
  }
  function regras(S) {
    var f = garante(S), r = copia(PADRAO);
    ['recompensa', 'indicacao', 'codigo', 'estoque'].forEach(function (k) { Object.keys(f.cfg[k] || {}).forEach(function (c) { r[k][c] = f.cfg[k][c]; }); });
    r.recompensa.sessoes = Math.max(1, Math.round(num(r.recompensa.sessoes, 3)));
    r.indicacao.amigos = Math.max(1, Math.round(num(r.indicacao.amigos, 3)));
    r.indicacao.dias = Math.max(1, Math.round(num(r.indicacao.dias, 30)));
    r.indicacao.descontoProxima = Math.min(100, Math.max(0, num(r.indicacao.descontoProxima, 50)));
    r.recompensa.repete = r.recompensa.repete !== false;
    ['recompensa', 'indicacao'].forEach(function (k) { if (['servico', 'produto'].indexOf(r[k].vale) < 0) r[k].vale = 'ambos'; });
    r.indicacao.tipo = r.indicacao.tipo === 'brinde' ? 'brinde' : 'desconto';
    r.indicacao.brinde = String(r.indicacao.brinde || 'Brinde da casa');
    r.estoque.aviso = r.estoque.aviso !== false; r.estoque.baixaAuto = r.estoque.baixaAuto !== false;
    r.estoque.minPadrao = r.estoque.minPadrao == null || r.estoque.minPadrao === '' ? null : Math.max(0, num(r.estoque.minPadrao, 0));
    r.codigo.desconto = Math.min(100, Math.max(0, num(r.codigo.desconto, 10)));
    r.codigo.validadeDias = Math.max(1, Math.round(num(r.codigo.validadeDias, 30)));
    return r;
  }
  function fidDe(c) {
    c.fid = c.fid || {};
    c.fid.sessoes = c.fid.sessoes || [];
    c.fid.brindes = c.fid.brindes || [];
    return c.fid;
  }
  function vale(regra, natureza) { return regra === 'ambos' || regra === natureza; }
  function contadas(f, campo) { return f.sessoes.filter(function (x) { return x[campo] !== false; }).length; }
  function acha(L, id) { for (var i = 0; i < L.length; i++) if (L[i].id === id) return L[i]; return null; }

  /* ---------- código promocional ---------- */
  var LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem O, I, L, 0 e 1 para não confundir
  function gerarCodigo(S, rng) {
    rng = rng || Math.random;
    var usados = garante(S).indicacoes.map(function (i) { return i.codigo; }), cod;
    do {
      cod = 'AB-';
      for (var i = 0; i < 5; i++) cod += LETRAS.charAt(Math.floor(rng() * LETRAS.length));
    } while (usados.indexOf(cod) >= 0);
    return cod;
  }
  function chave(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function semAcento(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  /* Código pessoal do cliente, criado uma vez a partir do perfil (primeiro nome + 3 caracteres). */
  function codigoPessoal(S, c, rng) {
    rng = rng || Math.random;
    var f = fidDe(c); if (f.codigo) return f.codigo;
    var usados = {}; S.contatos.forEach(function (x) { if (x.fid && x.fid.codigo) usados[chave(x.fid.codigo)] = 1; });
    garante(S).indicacoes.forEach(function (i) { usados[chave(i.codigo)] = 1; });
    var nome = semAcento(String(c.nome || '').trim().split(/\s+/)[0]).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) || 'CLI', cod;
    do { cod = nome + '-'; for (var i = 0; i < 3; i++) cod += LETRAS.charAt(Math.floor(rng() * LETRAS.length)); } while (usados[chave(cod)]);
    f.codigo = cod; return cod;
  }
  function dono(S, codigo) {
    var k = chave(codigo); if (!k) return null;
    return S.contatos.filter(function (x) { return x.fid && x.fid.codigo && chave(x.fid.codigo) === k; })[0] || null;
  }
  /* Amigo que chegou com o código pessoal de um cliente: registra quem indicou e quem foi indicado. */
  function vincularCodigo(S, indicadoId, codigo, hoje) {
    var f = garante(S), R = regras(S), novo = acha(S.contatos, indicadoId);
    if (!novo) return { erro: 'Contato não encontrado.' };
    if (!chave(codigo)) return { erro: 'Digite o código.' };
    var ja = f.indicacoes.filter(function (i) { return i.indicado === indicadoId; })[0];
    if (ja) return { erro: 'Esse contato já tem uma indicação registrada (' + ja.codigo + ').' };
    if (contadas(fidDe(novo), 'contaInd')) return { erro: 'Esse cliente já comprou antes, então não conta como indicação nova.' };
    var ind = dono(S, codigo);
    if (!ind) return { erro: 'Código não encontrado.' };
    if (ind.id === novo.id) return { erro: 'Um cliente não pode usar o próprio código.' };
    var reg = { id: maxId(f.indicacoes) + 1, indicador: ind.id, indicado: novo.id, codigo: ind.fid.codigo, pct: R.codigo.desconto, criadoEm: hoje, validoAte: addDias(hoje, R.codigo.validadeDias), status: 'enviado', premiado: false, via: 'codigo' };
    f.indicacoes.push(reg); novo.indicadoPor = ind.id;
    return { indicacao: reg, indicador: ind };
  }
  function normCodigo(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^AB/, 'AB-'); }

  /* ---------- indicação ---------- */
  /* Quem indica envia o contato (nome e telefone). Cria o indicado como Lead e o código dele. */
  function indicar(S, indicadorId, dados, hoje, rng) {
    var f = garante(S), R = regras(S), ind = acha(S.contatos, indicadorId);
    if (!ind) return { erro: 'Contato que indica não encontrado.' };
    var nome = String(dados && dados.nome || '').trim(), tel = soDigitos(dados && dados.tel);
    if (!nome) return { erro: 'Informe o nome de quem foi indicado.' };
    if (tel.length < 10) return { erro: 'Informe o telefone com DDD.' };
    var igual = S.contatos.filter(function (c) { var t = soDigitos(c.tel); return t.length >= 10 && t.slice(-10) === tel.slice(-10); })[0];
    if (igual) return { erro: igual.id === indicadorId ? 'Esse é o telefone de quem indica.' : (igual.nome || 'Esse contato') + ' já está cadastrado, então não conta como indicação nova.' };
    S.prox = S.prox || {}; var cid = S.prox.c || (maxId(S.contatos) + 1); S.prox.c = cid + 1;
    var codigo = gerarCodigo(S, rng);
    var contato = { id: cid, nome: nome, negocio: '', tel: dados.tel.trim(), canal: 'Indicação', tipo: 'Lead', etapa: 'Novo contato', status: 'entrada', msgs: [], indicadoPor: ind.id, criado: hoje };
    S.contatos.push(contato);
    var reg = { id: maxId(f.indicacoes) + 1, indicador: ind.id, indicado: cid, codigo: codigo, pct: R.codigo.desconto, criadoEm: hoje, validoAte: addDias(hoje, R.codigo.validadeDias), status: 'enviado', premiado: false };
    f.indicacoes.push(reg);
    return { indicacao: reg, contato: contato, texto: textoConvite(S, reg, ind, nome, dados.empresa) };
  }
  function textoConvite(S, reg, indicador, nomeIndicado, empresa) {
    var emp = String(empresa || '').trim();
    return 'Oi, ' + String(nomeIndicado).split(' ')[0] + '! ' + String(indicador.nome).split(' ')[0] + ' indicou você' + (emp ? ' para a ' + emp : '') + '. ' +
      'Use o código ' + reg.codigo + ' e ganhe ' + reg.pct + '% de desconto na sua primeira sessão. Vale até ' + reg.validoAte.split('-').reverse().join('/') + '.';
  }
  function indicacaoAberta(S, c, hoje) {
    var L = garante(S).indicacoes.filter(function (i) { return i.indicado === c.id && i.status === 'enviado'; });
    return L.length ? L[0] : null;
  }
  /* Marca como vencidas as indicações cujo código passou da validade sem fechar sessão. */
  function expira(S, hoje) {
    var n = 0;
    garante(S).indicacoes.forEach(function (i) { if (i.status === 'enviado' && i.validoAte < hoje) { i.status = 'expirou'; n++; } });
    return n;
  }
  function validaCodigo(S, codigo, hoje) {
    var cod = chave(codigo), dn = dono(S, codigo);
    if (dn) return { ok: true, pessoal: true, indicador: dn, pct: regras(S).codigo.desconto };
    var i = garante(S).indicacoes.filter(function (x) { return chave(x.codigo) === cod && x.via !== 'codigo'; })[0];
    if (!i) return { erro: 'Código não encontrado.' };
    if (i.status === 'fechou') return { erro: 'Esse código já foi usado.' };
    if (i.validoAte < hoje) return { erro: 'Esse código venceu em ' + i.validoAte.split('-').reverse().join('/') + '.' };
    return { ok: true, indicacao: i, pct: i.pct };
  }

  /* ---------- sessão concluída ---------- */
  /* Desconto aplicável a uma sessão do cliente: o maior entre o código do indicado e o desconto
     ganho por indicações. Não acumulam; o que não for usado continua valendo. */
  function descontoDisponivel(S, c, hoje, natureza) {
    var R = regras(S), f = fidDe(c), cand = [];
    if (natureza && !vale(R.indicacao.vale, natureza)) return null;
    var ab = indicacaoAberta(S, c, hoje);
    if (ab && ab.validoAte >= hoje && !contadas(f, 'contaInd')) cand.push({ tipo: 'codigo', pct: ab.pct, rotulo: 'Código ' + ab.codigo, ref: ab });
    if (f.descontoProxima && !f.descontoProxima.usadoEm) cand.push({ tipo: 'indicacoes', pct: f.descontoProxima.pct, rotulo: 'Indicações (' + f.descontoProxima.pct + '% na sessão)', ref: f.descontoProxima });
    cand.sort(function (a, b) { return b.pct - a.pct; });
    return cand[0] || null;
  }
  function brindesPendentes(c) { return fidDe(c).brindes.filter(function (b) { return !b.usadoEm; }); }

  /* d: {contato, data, valor, itens:[{produto, qtd}], usarBrinde:id|null, evento}
     Devolve {sessao, desconto, brindesGanhos, premioIndicacao, alertas} ou {erro}. */
  function concluirSessao(S, d, hoje) {
    var c = acha(S.contatos, d.contato);
    if (!c) return { erro: 'Contato não encontrado.' };
    var R = regras(S), f = fidDe(c), data = d.data || hoje;
    if (d.evento != null && f.sessoes.some(function (s) { return s.evento === d.evento; })) return { erro: 'Essa sessão já foi concluída.' };
    var bruto = Math.max(0, arred(num(d.valor, 0))), desc = null, valorDesc = 0;
    var natureza = d.natureza === 'produto' ? 'produto' : 'servico';
    var conta = vale(R.recompensa.vale, natureza), contaInd = vale(R.indicacao.vale, natureza);
    var disp = descontoDisponivel(S, c, data, natureza);
    if (disp && d.semDesconto !== true) {
      desc = { tipo: disp.tipo, pct: disp.pct, rotulo: disp.rotulo };
      valorDesc = arred(bruto * disp.pct / 100);
      disp.ref.usadoEm = data;
    }
    var brindeUsado = null;
    if (d.usarBrinde != null) {
      brindeUsado = acha(f.brindes, d.usarBrinde);
      if (!brindeUsado || brindeUsado.usadoEm) return { erro: 'Esse brinde não está disponível.' };
      brindeUsado.usadoEm = data;
    }
    var sessao = { n: f.sessoes.length + 1, data: data, evento: d.evento == null ? null : d.evento, valor: bruto, desconto: valorDesc, final: arred(bruto - valorDesc), natureza: natureza, conta: conta, contaInd: contaInd, descTipo: desc ? desc.tipo : null, brinde: brindeUsado ? brindeUsado.nome : null };
    f.sessoes.push(sessao);
    var res = { sessao: sessao, desconto: desc ? { tipo: desc.tipo, pct: desc.pct, rotulo: desc.rotulo, valor: valorDesc } : null, brindeUsado: brindeUsado, brindesGanhos: [], premioIndicacao: null, alertas: [], baixas: [] };

    // recompensa por frequência: a cada N sessões, um brinde
    var nc = contadas(f, 'conta');
    if (conta && R.recompensa.ativo && (R.recompensa.repete ? nc % R.recompensa.sessoes === 0 : nc === R.recompensa.sessoes)) {
      var b = { id: maxId(f.brindes) + 1, nome: R.recompensa.brinde, ganhoEm: data, usadoEm: null, aposSessoes: nc };
      f.brindes.push(b); res.brindesGanhos.push(b);
    }
    // indicação que fechou: a 1ª sessão do indicado, dentro da validade do código
    var ab = indicacaoAberta(S, c, data);
    if (ab && contaInd && contadas(f, 'contaInd') === 1) {
      if (ab.validoAte >= data) {
        ab.status = 'fechou'; ab.fechouEm = data;
        var ind = acha(S.contatos, ab.indicador);
        if (ind && R.indicacao.ativo) res.premioIndicacao = premiaIndicador(S, ind, R, data);
      } else { ab.status = 'expirou'; }
    }
    // estoque: o que foi marcado à mão e o consumo cadastrado no serviço
    var itens = (d.itens || []).slice(), srv = d.servico != null ? acha(S.produtos || [], d.servico) : null;
    if (srv && R.estoque.baixaAuto) (srv.consumo || []).forEach(function (k) { if (!itens.some(function (i) { return i.produto === k.produto; })) itens.push({ produto: k.produto, qtd: k.qtd }); });
    itens.forEach(function (it) {
      var p = acha(S.produtos || [], it.produto);
      if (!p || p.estoque == null) return;
      var r = baixa(p, num(it.qtd, 1), 'Sessão de ' + c.nome, data, c.id);
      res.baixas.push({ produto: p.id, nome: p.nome, qtd: r.baixou, saldo: p.estoque, faltou: r.faltou });
      if (r.faltou) res.alertas.push('Faltou ' + r.faltou + ' ' + unidade(p) + ' de ' + p.nome + ' no estoque.');
      else if (R.estoque.aviso && minimoDe(S, p) != null && p.estoque <= minimoDe(S, p)) res.alertas.push(p.nome + ' chegou ao mínimo (' + p.estoque + ' ' + unidade(p) + ').');
    });
    return res;
  }
  /* Conta os amigos que fecharam e ainda não premiaram; ao chegar na meta, dá o desconto da próxima sessão. */
  function premiaIndicador(S, ind, R, hoje) {
    var f = fidDe(ind), L = garante(S).indicacoes.filter(function (i) { return i.indicador === ind.id && i.status === 'fechou' && !i.premiado; });
    if (L.length < R.indicacao.amigos) return { faltam: R.indicacao.amigos - L.length, indicador: ind.id };
    L.slice(0, R.indicacao.amigos).forEach(function (i) { i.premiado = true; });
    if (R.indicacao.tipo === 'brinde') {
      var b = { id: maxId(f.brindes) + 1, nome: R.indicacao.brinde, ganhoEm: hoje, usadoEm: null, origem: 'indicacao' };
      f.brindes.push(b);
      return { ganhou: true, indicador: ind.id, tipo: 'brinde', brinde: b.nome };
    }
    f.descontoProxima = { pct: R.indicacao.descontoProxima, ganhoEm: hoje, usadoEm: null };
    return { ganhou: true, indicador: ind.id, tipo: 'desconto', pct: R.indicacao.descontoProxima };
  }
  function resumoCliente(S, c, hoje) {
    var R = regras(S), f = fidDe(c), g = garante(S);
    var feitas = contadas(f, 'conta'), falta = R.recompensa.sessoes - (feitas % R.recompensa.sessoes);
    var ind = g.indicacoes.filter(function (i) { return i.indicador === c.id; });
    var fechadas = ind.filter(function (i) { return i.status === 'fechou' && !i.premiado; }).length;
    return {
      sessoes: feitas, faltamParaBrinde: R.recompensa.ativo ? falta : null, brindes: brindesPendentes(c),
      indicacoes: ind, fechadasSemPremio: fechadas, faltamAmigos: Math.max(0, R.indicacao.amigos - fechadas),
      descontoProxima: f.descontoProxima && !f.descontoProxima.usadoEm ? f.descontoProxima : null,
      desconto: descontoDisponivel(S, c, hoje), indicadoPor: c.indicadoPor ? acha(S.contatos, c.indicadoPor) : null
    };
  }

  /* ---------- estoque ---------- */
  function movimenta(p, delta, motivo, hoje, ref) {
    p.estmov = p.estmov || [];
    p.estoque = Math.max(0, Math.round((num(p.estoque, 0) + delta) * 1000) / 1000);
    p.estmov.unshift({ data: hoje, delta: delta, saldo: p.estoque, motivo: motivo || '', ref: ref == null ? null : ref });
    if (p.estmov.length > MAX_MOV) p.estmov.length = MAX_MOV;
    return p;
  }
  /* Baixa até onde há saldo. Devolve quanto saiu e quanto faltou. */
  function baixa(p, qtd, motivo, hoje, ref) {
    qtd = Math.max(0, num(qtd, 0));
    var tem = Math.max(0, num(p.estoque, 0)), sai = Math.min(tem, qtd);
    if (sai > 0) movimenta(p, -sai, motivo, hoje, ref);
    return { baixou: sai, faltou: Math.round((qtd - sai) * 1000) / 1000 };
  }
  function entrada(p, qtd, motivo, hoje) { qtd = num(qtd, 0); if (qtd <= 0) return p; return movimenta(p, qtd, motivo || 'Entrada', hoje); }
  /* Acerto de contagem: leva o saldo ao número contado e registra a diferença. */
  function acerta(p, contado, hoje) {
    contado = Math.max(0, num(contado, 0)); var dif = contado - num(p.estoque, 0);
    if (dif !== 0) movimenta(p, dif, 'Contagem', hoje); else if (p.estoque == null) p.estoque = contado;
    return p;
  }
  function unidade(p) { return String(p.unidade || 'un.'); }
  /* Mínimo do produto; se não tiver, vale o mínimo padrão da empresa. */
  function minimoDe(S, p) { return p.estmin != null ? p.estmin : regras(S).estoque.minPadrao; }
  /* Item só de consumo (luva, tinta, agulha...): entra na lista de Produtos como tipo Insumo, não aparece nas páginas online. */
  function novoItem(S, d, hoje) {
    var nome = String(d.nome || '').trim();
    if (!nome) return { erro: 'Informe o nome do item.' };
    if ((S.produtos || []).some(function (p) { return String(p.nome).toLowerCase() === nome.toLowerCase(); })) return { erro: 'Já existe um item com esse nome. Use o que já está cadastrado.' };
    S.prox = S.prox || {}; var id = S.prox.p || (maxId(S.produtos) + 1); S.prox.p = id + 1;
    var p = { id: id, nome: nome, tipo: 'Insumo', setup: null, mensal: null, ds: '', ativo: true, estoque: Math.max(0, num(d.saldo, 0)), unidade: String(d.unidade || '').trim() || undefined,
      estmin: d.minimo == null || d.minimo === '' ? undefined : Math.max(0, num(d.minimo, 0)), estideal: d.ideal == null || d.ideal === '' ? undefined : Math.max(0, num(d.ideal, 0)), estmov: [] };
    S.produtos.push(p);
    if (p.estoque > 0) p.estmov.unshift({ data: hoje, delta: p.estoque, saldo: p.estoque, motivo: 'Saldo inicial', ref: null });
    return { produto: p };
  }
  /* Quanto sai por dia, pela média das baixas dos últimos dias. */
  function consumoDiario(p, hoje, dias) {
    dias = dias || 30; var de = addDias(hoje, -dias), t = 0;
    (p.estmov || []).forEach(function (m) { if (m.delta < 0 && m.data > de && m.data <= hoje && m.motivo !== 'Contagem') t += -m.delta; });
    return t / dias;
  }
  function diasRestantes(p, hoje) { var c = consumoDiario(p, hoje); return c > 0 ? Math.floor(num(p.estoque, 0) / c) : null; }
  /* Lista de recompra: o que está no mínimo ou acabando (até 7 dias). Sugestão: repor até o nível ideal; sem ideal, cobre 30 dias de consumo. */
  function listaRecompra(S, hoje) {
    var out = [];
    (S.produtos || []).forEach(function (p) {
      if (p.ativo === false || p.estoque == null) return;
      var m = minimoDe(S, p), dias = diasRestantes(p, hoje), baixo = p.estoque === 0 || (m != null && p.estoque <= m), acabando = dias != null && dias <= 7;
      if (!baixo && !acabando) return;
      var comprar = p.estideal != null ? p.estideal - p.estoque : dias != null ? Math.ceil(consumoDiario(p, hoje) * 30 - p.estoque) : null;
      out.push({ produto: p, saldo: p.estoque, dias: dias, comprar: comprar != null && comprar > 0 ? Math.ceil(comprar) : null });
    });
    return out;
  }
  function baixoEstoque(S) {
    if (!regras(S).estoque.aviso) return [];
    return (S.produtos || []).filter(function (p) { var m = minimoDe(S, p); return p.ativo !== false && p.estoque != null && (p.estoque === 0 || (m != null && p.estoque <= m)); });
  }

  /* ---------- notas ---------- */
  function totalItens(itens) { return arred((itens || []).reduce(function (a, i) { return a + num(i.qtd, 1) * num(i.unit, 0); }, 0)); }
  /* d: {tipo:'NFS-e'|'NF-e', contato, tomador:{nome,doc,email,endereco}, itens:[{desc, qtd, unit, produto}], desconto, obs, sessao}
     A nota nasce como rascunho. Quem emite (o servidor, com o provedor fiscal) muda o status. */
  function criaNota(S, d, hoje) {
    var f = garante(S), itens = (d.itens || []).filter(function (i) { return String(i.desc || '').trim() && num(i.qtd, 1) > 0; })
      .map(function (i) { return { desc: String(i.desc).trim(), qtd: num(i.qtd, 1), unit: arred(num(i.unit, 0)), produto: i.produto == null ? null : i.produto }; });
    if (!itens.length) return { erro: 'Coloque ao menos um item na nota.' };
    var t = d.tomador || {}, c = d.contato != null ? acha(S.contatos, d.contato) : null;
    var tomador = { nome: String(t.nome || (c && c.nome) || '').trim(), doc: soDigitos(t.doc), email: String(t.email || '').trim(), endereco: String(t.endereco || '').trim() };
    if (!tomador.nome) return { erro: 'Informe o nome do cliente da nota.' };
    var bruto = totalItens(itens), desc = Math.min(bruto, Math.max(0, arred(num(d.desconto, 0))));
    var nota = { id: maxId(f.notas) + 1, tipo: d.tipo === 'NF-e' ? 'NF-e' : 'NFS-e', status: 'rascunho', contato: c ? c.id : null, tomador: tomador, itens: itens, bruto: bruto, desconto: desc, total: arred(bruto - desc), obs: String(d.obs || '').slice(0, 500), sessao: d.sessao == null ? null : d.sessao, criadaEm: hoje };
    f.notas.push(nota);
    return { nota: nota };
  }
  function validaDoc(doc) { doc = soDigitos(doc); return doc.length === 11 || doc.length === 14; }
  /* O que falta para poder emitir de verdade. */
  function pendenciasNota(n) {
    var p = [];
    if (!validaDoc(n.tomador.doc)) p.push('CPF ou CNPJ do cliente');
    if (n.tipo === 'NF-e' && !n.tomador.endereco) p.push('endereço do cliente');
    if (!(n.total > 0)) p.push('valor maior que zero');
    return p;
  }
  function cancelaRascunho(S, id) {
    var n = acha(garante(S).notas, id);
    if (!n) return { erro: 'Nota não encontrada.' };
    if (n.status !== 'rascunho' && n.status !== 'erro') return { erro: 'Só rascunho ou nota com erro pode ser descartada aqui. Nota emitida precisa ser cancelada no provedor fiscal.' };
    n.status = 'cancelada'; return { nota: n };
  }
  function itensDaSessao(S, itens) {
    return (itens || []).map(function (i) { var p = acha(S.produtos || [], i.produto); return p ? { desc: p.nome, qtd: num(i.qtd, 1), unit: num(p.setup, 0), produto: p.id } : null; }).filter(Boolean);
  }

  return { PADRAO: PADRAO, garante: garante, regras: regras, fidDe: fidDe, gerarCodigo: gerarCodigo, normCodigo: normCodigo, codigoPessoal: codigoPessoal, vincularCodigo: vincularCodigo, dono: dono, indicar: indicar, textoConvite: textoConvite,
    validaCodigo: validaCodigo, expira: expira, descontoDisponivel: descontoDisponivel, brindesPendentes: brindesPendentes, concluirSessao: concluirSessao,
    resumoCliente: resumoCliente, movimenta: movimenta, baixa: baixa, entrada: entrada, acerta: acerta, baixoEstoque: baixoEstoque, minimoDe: minimoDe, unidade: unidade, novoItem: novoItem, consumoDiario: consumoDiario, diasRestantes: diasRestantes, listaRecompra: listaRecompra,
    totalItens: totalItens, criaNota: criaNota, pendenciasNota: pendenciasNota, validaDoc: validaDoc, cancelaRascunho: cancelaRascunho, itensDaSessao: itensDaSessao, addDias: addDias, diasEntre: diasEntre };
});
