/* =====================================================================
   AbertoCore: telas de Recompensas e indicações, Estoque e Notas.
   As regras ficam em core/fidelidade.js (Fid). O CRM entrega o contexto
   em window.AC (estado, salvar, redesenhar, avisos) antes de abrir uma tela.
   ===================================================================== */
(function () {
  'use strict';
  var Fid = window.Fid, AC = null, V = {};

  function ctx() { return AC || (AC = window.AC); }
  function S() { return ctx().S(); }
  function esc(s) { return ctx().esc(s); }
  function $(s, r) { return (r || document).querySelector(s); }
  function hoje() { return ctx().hoje(); }
  function brl(v) { return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function dataBR(iso) { return iso ? String(iso).split('-').reverse().join('/') : ''; }
  function num(v) { v = parseFloat(String(v).replace(',', '.')); return isFinite(v) ? v : null; }
  function modal() { return document.getElementById('modal'); }
  function salvaEDesenha(msg) { ctx().salva(); if (msg) ctx().aviso(msg); ctx().desenha(); }
  function contatoPor(id) { return ctx().contato(id); }
  function foneWa(tel) { var d = String(tel || '').replace(/\D/g, ''); if (d.length <= 11) d = '55' + d; return d; }
  function linkWa(tel, txt) { return 'https://wa.me/' + foneWa(tel) + '?text=' + encodeURIComponent(txt); }
  function opcoesContatos(sel) { return S().contatos.map(function (c) { return '<option value="' + c.id + '"' + (c.id === sel ? ' selected' : '') + '>' + esc(c.nome) + '</option>'; }).join(''); }

  /* estilo próprio, com as cores do app */
  var css = document.createElement('style');
  css.textContent = '.fd-frase{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:44px;text-align:left;font-size:14px;line-height:1.5}.fd-frase::after{content:"";flex:none;width:8px;height:8px;margin-right:4px;border:solid var(--muted);border-width:0 2px 2px 0;transform:rotate(45deg)}.fd-frase[aria-expanded=true]::after{transform:rotate(-135deg)}.fd-regra{align-content:start}.fd-regra.off .fd-frase{opacity:.5}.fd-campos{display:grid;gap:8px;border-top:1px solid var(--linha);padding-top:10px}.fd-campos[hidden]{display:none}.fd{display:grid;gap:14px}.fd .painel p.nota-bot{margin:0 0 10px}' +
    '.fd-regras{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px}' +
    '.fd-regra{border:1px solid var(--linha);border-radius:12px;padding:12px 14px;display:grid;gap:8px}.fd-regra h3{font-size:14px;margin:0;display:flex;justify-content:space-between;gap:8px;align-items:center}' +
    '.fd-regra input[type=number],.fd-regra input[type=text]{border:1px solid var(--linha);border-radius:8px;padding:6px 8px;background:var(--branco);color:inherit;font:inherit}.fd-regra label.lin{display:flex;gap:8px;align-items:center;font-size:13.5px;flex-wrap:wrap}.fd-regra input[type=number]{width:72px}.fd-regra input[type=text]{flex:1;min-width:120px}' +
    '.fd-tb{width:100%;border-collapse:collapse;font-size:13.5px}.fd-tb th{text-align:left;font-size:12px;color:var(--sec);font-weight:600;padding:6px 8px;border-bottom:1px solid var(--linha)}.fd-tb td{padding:9px 8px;border-bottom:1px solid var(--linha);vertical-align:middle}' +
    '.fd-tb .num{text-align:right;font-variant-numeric:tabular-nums}.fd-vazio{color:var(--sec);font-size:13.5px;padding:8px 0}' +
    '.fd-st{display:inline-block;font-size:12px;font-weight:600;padding:2px 8px;border-radius:6px;background:#EEF1F6;color:#425066}.fd-st.ok{background:#E3F6EA;color:#17713F}.fd-st.av{background:#FFF1D6;color:#8A5A00}.fd-st.er{background:#FDE6E4;color:#B42318}' +
    '.fd-bl{border:1px solid var(--linha);border-radius:12px;padding:12px 14px;margin:12px 0;display:grid;gap:8px}.fd-bl h4{margin:0;font-size:13px;color:var(--sec);font-weight:700;text-transform:uppercase;letter-spacing:.04em}' +
    '.fd-bl .lin{display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:13.5px}.fd-it{display:grid;grid-template-columns:1fr 64px 92px 32px;gap:6px;align-items:center;margin-bottom:6px}' +
    '@media (max-width:760px){.fd-tb thead{display:none}.fd-tb tr{display:block;border:1px solid var(--linha);border-radius:12px;padding:6px 10px;margin-bottom:8px}.fd-tb td{display:flex;justify-content:space-between;gap:10px;border:0;padding:4px 0;text-align:right}.fd-tb td::before{content:attr(data-l);color:var(--sec);font-size:12px;text-align:left}.fd-it{grid-template-columns:1fr 56px 84px 32px}}';
  document.head.appendChild(css);

  /* ============================== RECOMPENSAS E INDICAÇÕES ============================== */
  var ST_IND = { enviado: ['Aguardando 1ª sessão', 'av'], fechou: ['Fechou', 'ok'], expirou: ['Venceu', 'er'] };

  function valeSel(id, v) { return '<select id="' + id + '"><option value="ambos"' + (v === 'ambos' ? ' selected' : '') + '>serviços e produtos</option><option value="servico"' + (v === 'servico' ? ' selected' : '') + '>só serviços</option><option value="produto"' + (v === 'produto' ? ' selected' : '') + '>só produtos</option></select>'; }
  /* cada regra aparece como frase pronta; os campos só abrem em Editar */
  var aberta = {};
  function pl(n, um, varios) { return n + ' ' + (+n === 1 ? um : varios); }
  function valeTx(v) { return v === 'servico' ? 'só serviços' : v === 'produto' ? 'só produtos' : 'serviços e produtos'; }
  function fraseVolta(R) { var r = R.recompensa; return 'A cada <b>' + pl(r.sessoes, 'sessão', 'sessões') + '</b>, o cliente ganha <b>' + esc(r.brinde) + '</b>. Vale para ' + valeTx(r.vale) + (r.repete ? ' e repete a cada ciclo.' : ', uma vez só.'); }
  function fraseIndica(R) { var r = R.indicacao; return 'Quem traz <b>' + pl(r.amigos, 'amigo que fecha', 'amigos que fecham') + '</b> em até ' + pl(r.dias, 'dia', 'dias') + ' ganha <b>' + (r.tipo === 'brinde' ? esc(r.brinde) : r.descontoProxima + '% na próxima sessão') + '</b>. Vale para ' + valeTx(r.vale) + '.'; }
  function fraseAmigo(R) { return 'O amigo recebe um código com <b>' + R.codigo.desconto + '% na 1ª sessão</b>, válido por ' + pl(R.codigo.validadeDias, 'dia', 'dias') + '.'; }
  function regra(k, nome, liga, on, frase, campos) {
    return '<div class="fd-regra' + (on ? '' : ' off') + '" data-regra="' + k + '"><h3>' + nome + (liga ? '<button type="button" class="chave" role="switch" data-liga="' + liga + '" aria-checked="' + !!on + '" aria-label="' + nome + '"></button>' : '') + '</h3>' +
      '<button type="button" class="fd-frase" data-edita="' + k + '" aria-expanded="' + !!aberta[k] + '"><span>' + frase + '</span></button>' +
      '<div class="fd-campos"' + (aberta[k] ? '' : ' hidden') + '>' + campos + '</div></div>';
  }
  V.fidelidade = function () {
    var rb = $('#rBarra'); if (rb && !rb.hidden) return; // mudança em andamento: a sincronização não redesenha por cima
    var s = S(), R = Fid.regras(s), f = Fid.garante(s); Fid.expira(s, hoje());
    var inds = f.indicacoes.slice().reverse();
    var pend = s.contatos.filter(function (c) { return c.fid && (Fid.brindesPendentes(c).length || (c.fid.descontoProxima && !c.fid.descontoProxima.usadoEm)); });
    $('#vista').innerHTML = '<div class="fd">' +
      '<section class="painel"><h2>Regras</h2><p class="nota-bot">Valem para todos os clientes. Mude e salve quando quiser; o que já foi ganho continua com o cliente.</p><div class="fd-regras">' +
        regra('volta', 'Cliente que volta', 'recompensa', R.recompensa.ativo, fraseVolta(R),
          '<label class="lin">A cada <input type="number" id="rN" min="1" value="' + R.recompensa.sessoes + '"> sessões</label>' +
          '<label class="lin">o cliente ganha <input type="text" id="rB" value="' + esc(R.recompensa.brinde) + '" maxlength="60"></label>' +
          '<label class="lin">Conta compra de ' + valeSel('rV', R.recompensa.vale) + '</label>' +
          '<label class="lin"><input type="checkbox" id="rR"' + (R.recompensa.repete ? ' checked' : '') + '> repete a cada ciclo (desmarque para dar só uma vez)</label>') +
        regra('indica', 'Quem indica', 'indicacao', R.indicacao.ativo, fraseIndica(R),
          '<label class="lin">Indicando <input type="number" id="iA" min="1" value="' + R.indicacao.amigos + '"> amigos que fecham uma sessão</label>' +
          '<label class="lin">em até <input type="number" id="iD" min="1" value="' + R.indicacao.dias + '"> dias da indicação,</label>' +
          '<label class="lin">quem indicou ganha <select id="iT"><option value="desconto"' + (R.indicacao.tipo === 'desconto' ? ' selected' : '') + '>desconto na próxima sessão</option><option value="brinde"' + (R.indicacao.tipo === 'brinde' ? ' selected' : '') + '>um brinde</option></select></label>' +
          '<label class="lin">A 1ª compra do amigo conta se for de ' + valeSel('iV', R.indicacao.vale) + '</label>' +
          '<label class="lin" id="iPL">Desconto de <input type="number" id="iP" min="0" max="100" value="' + R.indicacao.descontoProxima + '">%</label>' +
          '<label class="lin" id="iBL">Brinde: <input type="text" id="iB" maxlength="60" value="' + esc(R.indicacao.brinde) + '"></label>') +
        regra('amigo', 'Quem é indicado', '', true, fraseAmigo(R),
          '<label class="lin">Código com <input type="number" id="cP" min="0" max="100" value="' + R.codigo.desconto + '">% na 1ª sessão</label>' +
          '<label class="lin">válido por <input type="number" id="cD" min="1" value="' + R.codigo.validadeDias + '"> dias</label>') +
      '</div><div class="barra-salvar" id="rBarra" style="margin-top:12px" hidden><span>Mudanças não salvas</span><button class="btn pri" id="rSalva">Salvar</button></div></section>' +
      '<section class="painel"><h2>Indicações <button class="btn pri peq" id="novaInd">' + ctx().ic('mais') + 'Nova indicação</button></h2>' +
        (inds.length ? '<table class="fd-tb"><thead><tr><th>Indicado</th><th>Quem indicou</th><th>Código</th><th>Desconto</th><th>Validade</th><th>Situação</th><th></th></tr></thead><tbody>' + inds.map(function (i) {
          var a = contatoPor(i.indicador), b = contatoPor(i.indicado), st = ST_IND[i.status] || ['', ''];
          return '<tr><td data-l="Indicado">' + esc(b ? b.nome : '(removido)') + '</td><td data-l="Quem indicou">' + esc(a ? a.nome : '(removido)') + '</td><td data-l="Código"><b>' + esc(i.codigo) + '</b></td><td data-l="Desconto">' + i.pct + '%</td><td data-l="Validade">' + dataBR(i.validoAte) + '</td>' +
            '<td data-l="Situação"><span class="fd-st ' + st[1] + '">' + st[0] + (i.premiado ? ' · já premiou' : '') + '</span></td><td>' + (b && b.tel && i.status === 'enviado' ? '<a class="btn peq" target="_blank" rel="noopener" href="' + esc(linkWa(b.tel, Fid.textoConvite(s, i, a || { nome: '' }, b.nome, ctx().empresa()))) + '">Enviar no WhatsApp</a>' : '') + '</td></tr>';
        }).join('') + '</tbody></table>' : '<div class="fd-vazio">Nenhuma indicação ainda. Quando um cliente indicar um amigo, cadastre aqui ou no contato do cliente.</div>') + '</section>' +
      '<section class="painel"><h2>Clientes com algo a receber</h2>' + (pend.length ? '<table class="fd-tb"><thead><tr><th>Cliente</th><th>Sessões</th><th>A receber</th></tr></thead><tbody>' + pend.map(function (c) {
          var r = Fid.resumoCliente(s, c, hoje()), L = r.brindes.map(function (b) { return esc(b.nome); });
          if (r.descontoProxima) L.push(r.descontoProxima.pct + '% na próxima sessão');
          return '<tr><td data-l="Cliente"><button class="btn peq" data-abre="' + c.id + '">' + esc(c.nome) + '</button></td><td data-l="Sessões">' + r.sessoes + '</td><td data-l="A receber">' + L.join(' · ') + '</td></tr>';
        }).join('') + '</tbody></table>' : '<div class="fd-vazio">Ninguém com brinde ou desconto pendente. As sessões concluídas no contato do cliente contam aqui.</div>') + '</section></div>';
    $('#rSalva').onclick = function () {
      var c = { recompensa: { ativo: Fid.regras(s).recompensa.ativo, sessoes: num($('#rN').value) || 3, brinde: $('#rB').value.trim() || 'Personalização', repete: $('#rR').checked, vale: $('#rV').value },
        indicacao: { ativo: Fid.regras(s).indicacao.ativo, amigos: num($('#iA').value) || 3, dias: num($('#iD').value) || 30, vale: $('#iV').value, tipo: $('#iT').value, brinde: $('#iB').value.trim() || 'Brinde da casa', descontoProxima: num($('#iP').value) == null ? 50 : num($('#iP').value) },
        codigo: { desconto: num($('#cP').value) == null ? 10 : num($('#cP').value), validadeDias: num($('#cD').value) || 30 } };
      c.estoque = f.cfg.estoque; f.cfg = c; aberta = {}; $('#rBarra').hidden = true; salvaEDesenha('Regras salvas.');
    };
    function tipoInd() { var b = $('#iT').value === 'brinde'; $('#iPL').style.display = b ? 'none' : ''; $('#iBL').style.display = b ? '' : 'none'; }
    $('#iT').onchange = tipoInd; tipoInd();
    $('#novaInd').onclick = function () { modalIndicacao(); };
    var regras = $('.fd-regras'), mudou = function () { $('#rBarra').hidden = false; };
    regras.addEventListener('input', mudou); regras.addEventListener('change', mudou);
    $('#vista').onclick = function (e) {
      var a = e.target.closest('[data-abre]'); if (a) { ctx().abreContato(+a.getAttribute('data-abre')); return; }
      var ed = e.target.closest('[data-edita]'), li = e.target.closest('[data-liga]');
      if (ed) { var k = ed.getAttribute('data-edita'), cp = $('.fd-campos', ed.closest('.fd-regra')); aberta[k] = cp.hidden; cp.hidden = !aberta[k]; ed.setAttribute('aria-expanded', !!aberta[k]); }
      if (li) { // liga e desliga salvam na hora, sem levar junto o que está em edição
        var g = li.getAttribute('data-liga'), on = li.getAttribute('aria-checked') !== 'true';
        f.cfg[g] = Object.assign({}, f.cfg[g], { ativo: on }); ctx().salva(); li.setAttribute('aria-checked', on); li.closest('.fd-regra').classList.toggle('off', !on);
        ctx().aviso(li.getAttribute('aria-label') + ' ' + (on ? '<b>ligado</b>' : '<b>desligado</b>') + '.');
      }
    };
  };

  function modalIndicacao(indicadorId) {
    var M = modal();
    M.innerHTML = '<form method="dialog"><h3>Nova indicação</h3>' +
      '<div class="campo"><label for="nI">Quem indicou</label><select id="nI">' + opcoesContatos(indicadorId) + '</select></div>' +
      '<div class="campo"><label for="nN">Nome do amigo indicado</label><input id="nN" required></div>' +
      '<div class="campo"><label for="nT">Telefone com DDD</label><input id="nT" type="tel" required placeholder="(11) 90000-0000"></div>' +
      '<p class="nota-bot" id="nErro" style="color:#B42318" hidden></p>' +
      '<div class="bts"><button class="btn" value="cancelar" formnovalidate>Cancelar</button><button class="btn pri" value="ok">Criar código</button></div></form>';
    M.onclose = null;
    $('form', M).onsubmit = function (ev) {
      if (ev.submitter && ev.submitter.value === 'cancelar') return;
      var r = Fid.indicar(S(), +$('#nI').value, { nome: $('#nN').value, tel: $('#nT').value, empresa: ctx().empresa() }, hoje());
      if (r.erro) { ev.preventDefault(); var er = $('#nErro'); er.textContent = r.erro; er.hidden = false; return; }
      ctx().salva(); M.close();
      mostraConvite(r);
    };
    M.returnValue = ''; M.showModal();
  }
  function mostraConvite(r) {
    var M = modal();
    M.innerHTML = '<form method="dialog"><h3>Código criado: ' + esc(r.indicacao.codigo) + '</h3><p class="nota-bot">' + esc(r.contato.nome) + ' entrou como lead (canal Indicação). Mande a mensagem abaixo:</p>' +
      '<div class="campo"><textarea id="cvT" rows="4">' + esc(r.texto) + '</textarea></div>' +
      '<div class="bts"><button class="btn" value="ok">Fechar</button><a class="btn pri" id="cvWa" target="_blank" rel="noopener" href="' + esc(linkWa(r.contato.tel, r.texto)) + '">Enviar no WhatsApp</a></div></form>';
    $('#cvT').oninput = function () { $('#cvWa').href = linkWa(r.contato.tel, this.value); };
    M.onclose = function () { M.onclose = null; ctx().desenha(); };
    M.showModal();
  }

  /* ============================== bloco no contato ============================== */
  function blocoContato(c) {
    var s = S(), r = Fid.resumoCliente(s, c, hoje()), R = Fid.regras(s);
    var L = [];
    L.push('<div class="lin"><b>' + r.sessoes + '</b> sessão(ões) concluída(s)' + (R.recompensa.ativo ? ' · faltam <b>' + r.faltamParaBrinde + '</b> para ganhar ' + esc(R.recompensa.brinde) : '') + '</div>');
    r.brindes.forEach(function (b) { L.push('<div class="lin"><span class="fd-st ok">Brinde disponível</span> ' + esc(b.nome) + '</div>'); });
    if (r.descontoProxima) L.push('<div class="lin"><span class="fd-st ok">' + r.descontoProxima.pct + '% na próxima sessão</span> por indicações</div>');
    if (r.indicadoPor) L.push('<div class="lin">Indicado por <b>' + esc(r.indicadoPor.nome) + '</b>' + (r.desconto && r.desconto.tipo === 'codigo' ? ' · ' + esc(r.desconto.rotulo) + ': ' + r.desconto.pct + '% na 1ª sessão' : '') + '</div>');
    if (R.indicacao.ativo && r.indicacoes.length) L.push('<div class="lin">Indicou ' + r.indicacoes.length + ' amigo(s) · ' + r.fechadasSemPremio + ' fecharam · faltam ' + r.faltamAmigos + ' para ganhar ' + (R.indicacao.tipo === 'brinde' ? esc(R.indicacao.brinde) : R.indicacao.descontoProxima + '% na próxima sessão') + '</div>');
    var novoCod = !Fid.fidDe(c).codigo, cod = (c.tipo === 'Cliente' || r.sessoes) ? Fid.codigoPessoal(s, c) : '';
    if (novoCod && cod) ctx().salva();
    if (cod) L.push('<div class="lin">Código pessoal: <b>' + esc(cod) + '</b> <button class="btn peq" type="button" id="fdCopia">Copiar</button> <a class="btn peq" id="fdEnvia" target="_blank" rel="noopener" href="' + esc(c.tel ? linkWa(c.tel, 'Oi, ' + String(c.nome).split(' ')[0] + '! Seu código para indicar amigos' + (ctx().empresa() ? ' na ' + ctx().empresa() : '') + ' é ' + cod + '. Quem usar ganha ' + R.codigo.desconto + '% na primeira compra.') : '#') + '">Enviar ao cliente</a></div>');
    if (!c.indicadoPor && !r.sessoes) L.push('<div class="lin"><input id="fdCod" placeholder="Veio com um código?" style="flex:1;min-width:120px"><button class="btn peq" type="button" id="fdVincula">Vincular</button></div>');
    return '<div class="fd-bl" id="fdBloco"><h4>Recompensas e indicações</h4>' + L.join('') +
      '<div class="lin"><button class="btn peq pri" type="button" id="fdConcluir">' + ctx().ic('ok') + 'Concluir sessão</button><button class="btn peq" type="button" id="fdIndicar">Indicar amigo</button></div></div>';
  }
  function ligaContato(c) {
    var a = $('#fdConcluir'), b = $('#fdIndicar');
    if (a) a.onclick = function () { modalSessao(c.id); };
    if (b) b.onclick = function () { modalIndicacao(c.id); };
    var cp = $('#fdCopia'); if (cp) cp.onclick = function () { var t = Fid.fidDe(c).codigo; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { ctx().aviso('Código ' + esc(t) + ' copiado.'); }, function () { ctx().aviso('Código: ' + esc(t)); }); };
    var vb = $('#fdVincula'); if (vb) vb.onclick = function () {
      var r = Fid.vincularCodigo(S(), c.id, $('#fdCod').value, hoje());
      if (r.erro) { ctx().aviso(esc(r.erro)); return; }
      ctx().salva(); ctx().aviso('Indicado por <b>' + esc(r.indicador.nome) + '</b>. Ganha ' + r.indicacao.pct + '% na 1ª compra, até ' + dataBR(r.indicacao.validoAte) + '.'); ctx().desenha();
    };
  }

  /* ============================== concluir sessão ============================== */
  function modalSessao(cid) {
    var s = S(), c = contatoPor(cid), f = Fid.fidDe(c), M = modal();
    var evs = s.eventos.filter(function (e) { return e.contato === cid && e.data <= ctx().addDias(1) && e.status !== 'cancelado' && e.status !== 'recusado' && !f.sessoes.some(function (x) { return x.evento === e.id; }); })
      .sort(function (a, b) { return a.data < b.data ? 1 : -1; }).slice(0, 8);
    var controlados = s.produtos.filter(function (p) { return p.ativo !== false && p.estoque != null; });
    var brindes = Fid.brindesPendentes(c), servicos = s.produtos.filter(function (p) { return p.ativo !== false && p.consumo && p.consumo.length; });
    M.innerHTML = '<form method="dialog" id="fSes"><h3>Concluir sessão de ' + esc(c.nome) + '</h3>' +
      (evs.length ? '<div class="campo"><label for="sEv">Compromisso da agenda</label><select id="sEv"><option value="">Sem compromisso (sessão avulsa)</option>' + evs.map(function (e) { return '<option value="' + e.id + '">' + esc(e.titulo) + ' · ' + dataBR(e.data) + ' ' + esc(e.hora || '') + '</option>'; }).join('') + '</select></div>' : '') +
      (servicos.length ? '<div class="campo"><label for="sS">Serviço feito <span class="nota-bot">(baixa o estoque que ele consome)</span></label><select id="sS"><option value="">Nenhum em especial</option>' + servicos.map(function (p) { return '<option value="' + p.id + '">' + esc(p.nome) + '</option>'; }).join('') + '</select></div>' : '') +
      '<div class="campo"><label for="sN">O que o cliente fez</label><select id="sN"><option value="servico">Serviço</option><option value="produto">Compra de produto</option></select></div>' +
      '<div class="duas"><div class="campo"><label for="sV">Valor (R$)</label><input id="sV" type="number" min="0" step="0.01" required></div>' +
      '<div class="campo"><label for="sD">Data</label><input id="sD" type="date" value="' + hoje() + '"></div></div>' +
      '<p class="nota-bot" id="sPrev"></p>' +
      (brindes.length ? '<div class="campo"><label for="sB">Usar brinde nesta sessão</label><select id="sB"><option value="">Não usar</option>' + brindes.map(function (b) { return '<option value="' + b.id + '">' + esc(b.nome) + '</option>'; }).join('') + '</select></div>' : '') +
      (controlados.length ? '<div class="campo"><label>Produtos e insumos usados (baixa no estoque)</label><div id="sItens">' + controlados.map(function (p) { return '<div class="fd-it" style="grid-template-columns:1fr 72px"><span>' + esc(p.nome) + ' <small class="nota-bot">(saldo ' + p.estoque + ')</small></span><input type="number" min="0" step="1" data-p="' + p.id + '" placeholder="0"></div>'; }).join('') + '</div></div>' : '') +
      '<label style="display:flex;gap:8px;font-size:13.5px;margin-bottom:12px"><input type="checkbox" id="sNota"> Já criar a nota deste atendimento</label>' +
      '<div class="bts"><button class="btn" value="cancelar" formnovalidate>Cancelar</button><button class="btn pri" value="ok">Concluir</button></div></form>';
    function prev() {
      var v = num($('#sV').value) || 0, nat = $('#sN').value, d = Fid.descontoDisponivel(s, c, $('#sD').value || hoje(), nat), p = $('#sPrev'), R = Fid.regras(s), nc = f.sessoes.filter(function (x) { return x.conta !== false; }).length + 1;
      p.textContent = d ? d.rotulo + ': ' + d.pct + '% de desconto. O cliente paga ' + brl(v - v * d.pct / 100) + '.' : (R.recompensa.vale === 'ambos' || R.recompensa.vale === nat) && R.recompensa.ativo && (R.recompensa.repete ? nc % R.recompensa.sessoes === 0 : nc === R.recompensa.sessoes) ? 'Esta é a ' + nc + 'ª compra que conta: o cliente ganha ' + R.recompensa.brinde + '.' : '';
    }
    var sS = $('#sS'); if (sS) sS.onchange = function () { var p = s.produtos.filter(function (x) { return x.id === +sS.value; })[0]; if (p && p.setup != null && !$('#sV').value) $('#sV').value = p.setup; prev(); };
    $('#sN').onchange = prev;
    $('#sV').oninput = prev; $('#sD').onchange = prev;
    var sEv = $('#sEv'); if (sEv) sEv.onchange = function () { var e = s.eventos.filter(function (x) { return x.id === +sEv.value; })[0]; if (e) $('#sD').value = e.data; prev(); };
    prev();
    $('#fSes').onsubmit = function (ev) {
      if (ev.submitter && ev.submitter.value === 'cancelar') return;
      var itens = Array.prototype.map.call(M.querySelectorAll('[data-p]'), function (i) { return { produto: +i.getAttribute('data-p'), qtd: num(i.value) || 0 }; }).filter(function (i) { return i.qtd > 0; });
      var r = Fid.concluirSessao(s, { contato: cid, valor: num($('#sV').value) || 0, data: $('#sD').value || hoje(), evento: sEv && sEv.value ? +sEv.value : null, natureza: $('#sN').value, servico: sS && sS.value ? +sS.value : null, usarBrinde: $('#sB') && $('#sB').value ? +$('#sB').value : null, itens: itens }, hoje());
      if (r.erro) { ev.preventDefault(); ctx().aviso(esc(r.erro)); return; }
      var evento = sEv && sEv.value ? s.eventos.filter(function (x) { return x.id === +sEv.value; })[0] : null; if (evento) evento.concluido = true;
      var partes = ['Sessão concluída.'];
      if (r.desconto) partes.push(r.desconto.pct + '% de desconto aplicado.');
      r.brindesGanhos.forEach(function (b) { partes.push(esc(c.nome.split(' ')[0]) + ' ganhou: ' + esc(b.nome) + '.'); });
      if (r.premioIndicacao && r.premioIndicacao.ganhou) { var ind = contatoPor(r.premioIndicacao.indicador); partes.push((ind ? esc(ind.nome) : 'Quem indicou') + ' ganhou ' + (r.premioIndicacao.tipo === 'brinde' ? esc(r.premioIndicacao.brinde) : r.premioIndicacao.pct + '% na próxima sessão') + '.'); }
      r.alertas.forEach(function (a) { partes.push(esc(a)); });
      var criarNota = $('#sNota').checked;
      ctx().salva(); M.close();
      ctx().aviso(partes.join(' '));
      if (criarNota) { V._notaDeSessao = { contato: cid, valor: r.sessao.final, itens: itens, sessao: r.sessao.n, desc: c.nome }; ctx().vai('notas'); return; }
      ctx().desenha();
    };
    M.onclose = null; M.returnValue = ''; M.showModal();
  }

  /* ============================== ESTOQUE ============================== */
  V.estoque = function () {
    var s = S(), ctl = s.produtos.filter(function (p) { return p.estoque != null; }), sem = s.produtos.filter(function (p) { return p.estoque == null && (p.tipo === 'Produto' || p.tipo === 'Insumo') && p.ativo !== false; }), baixo = Fid.baixoEstoque(s), rec = Fid.listaRecompra(s, hoje()), RE = Fid.regras(s).estoque, servs = s.produtos.filter(function (p) { return p.estoque == null && p.ativo !== false && p.tipo === 'Serviço'; });
    $('#vista').innerHTML = '<div class="fd">' +
      (baixo.length ? '<section class="painel" style="border-color:#F5D58B;background:#FFFAEE"><h2>Atenção ao estoque</h2><div class="fd-vazio" style="color:#8A5A00">' + baixo.map(function (p) { return '<b>' + esc(p.nome) + '</b>: ' + (p.estoque === 0 ? 'acabou' : 'restam ' + p.estoque + ' ' + esc(Fid.unidade(p)) + ' (mínimo ' + Fid.minimoDe(s, p) + ')'); }).join(' · ') + '</div></section>' : '') +
      '<section class="painel"><h2>Estoque <span class="nota-bot" style="font-weight:400">' + ctl.length + ' em controle</span><button class="btn pri peq" id="eNovo">' + ctx().ic('mais') + 'Novo item de consumo</button></h2>' +
        '<p class="nota-bot">Usa a mesma lista de Produtos. Serviços não têm estoque (são ilimitados): ligue o serviço ao que ele gasta em "Consumo por serviço". Itens só de consumo (luva, tinta, agulha) entram em "Novo item de consumo".</p>' +
        (ctl.length ? '<table class="fd-tb"><thead><tr><th>Produto</th><th class="num">Saldo</th><th class="num">Mínimo</th><th>Dura</th><th>Situação</th><th></th></tr></thead><tbody>' + ctl.map(function (p) {
          var mn = Fid.minimoDe(s, p), st = p.estoque === 0 ? ['Acabou', 'er'] : (mn != null && p.estoque <= mn) ? ['Baixo', 'av'] : ['Ok', 'ok'];
          return '<tr><td data-l="Produto"><b>' + esc(p.nome) + '</b></td><td class="num" data-l="Saldo">' + p.estoque + ' ' + esc(Fid.unidade(p)) + '</td><td class="num" data-l="Mínimo">' + (Fid.minimoDe(s, p) == null ? '-' : Fid.minimoDe(s, p)) + '</td><td data-l="Dura">' + (Fid.diasRestantes(p, hoje()) == null ? '-' : '~' + Fid.diasRestantes(p, hoje()) + ' dias') + '</td><td data-l="Situação"><span class="fd-st ' + st[1] + '">' + st[0] + '</span></td>' +
            '<td><button class="btn peq" data-en="' + p.id + '">Entrada</button> <button class="btn peq" data-ac="' + p.id + '">Contagem</button> <button class="btn peq" data-hi="' + p.id + '">Histórico</button></td></tr>';
        }).join('') + '</tbody></table>' : '<div class="fd-vazio">Nenhum produto com estoque ainda. Escolha um abaixo para começar a controlar.</div>') + '</section>' +
      (rec.length ? '<section class="painel"><h2>Lista de recompra <button class="btn peq" id="eCopia">Copiar lista</button></h2><table class="fd-tb"><thead><tr><th>Item</th><th class="num">Saldo</th><th>Dura</th><th class="num">Comprar</th></tr></thead><tbody>' + rec.map(function (x) {
        return '<tr><td data-l="Item"><b>' + esc(x.produto.nome) + '</b></td><td class="num" data-l="Saldo">' + x.saldo + ' ' + esc(Fid.unidade(x.produto)) + '</td><td data-l="Dura">' + (x.dias == null ? '-' : '~' + x.dias + ' dias') + '</td><td class="num" data-l="Comprar">' + (x.comprar == null ? 'defina "repor até"' : x.comprar + ' ' + esc(Fid.unidade(x.produto))) + '</td></tr>'; }).join('') + '</tbody></table><p class="nota-bot" style="margin-top:8px">Sugestão: repor até o nível definido em Histórico > "Repor até"; sem nível, cobre 30 dias no ritmo de consumo.</p></section>' : '') +
      '<section class="painel"><h2>Regras do estoque</h2>' +
        '<div class="linha-ch"><div class="t">Avisar quando ficar baixo</div><button type="button" class="chave" role="switch" id="eAv" aria-checked="' + !!RE.aviso + '" aria-label="Avisar quando ficar baixo"></button></div>' +
        '<div class="linha-ch"><div><div class="t">Mínimo padrão</div><div class="d">Para produtos sem mínimo próprio</div></div><input type="number" inputmode="numeric" id="eMin" min="0" style="width:96px" aria-label="Mínimo padrão" value="' + (RE.minPadrao == null ? '' : RE.minPadrao) + '" placeholder="Nenhum"></div>' +
        '<div class="linha-ch"><div><div class="t">Baixar sozinho</div><div class="d">Desconta o que o serviço consome ao concluir a sessão</div></div><button type="button" class="chave" role="switch" id="eBx" aria-checked="' + !!RE.baixaAuto + '" aria-label="Baixar sozinho"></button></div></section>' +
      (ctl.length && servs.length ? '<section class="painel"><h2>Consumo por serviço</h2><p class="nota-bot">Diga quanto de cada produto um serviço gasta. Ao concluir a sessão com esse serviço, o estoque baixa sozinho.</p><table class="fd-tb"><thead><tr><th>Serviço</th><th>Consome</th><th></th></tr></thead><tbody>' + servs.map(function (p) {
        return '<tr><td data-l="Serviço"><b>' + esc(p.nome) + '</b></td><td data-l="Consome">' + ((p.consumo || []).map(function (k) { var q = s.produtos.filter(function (x) { return x.id === k.produto; })[0]; return q ? k.qtd + ' ' + esc(Fid.unidade(q)) + ' de ' + esc(q.nome) : ''; }).filter(Boolean).join(', ') || '-') + '</td><td><button class="btn peq" data-co="' + p.id + '">Editar consumo</button></td></tr>'; }).join('') + '</tbody></table></section>' : '') +
      (sem.length ? '<section class="painel"><h2>Passar a controlar</h2><p class="nota-bot">Produtos (tipo Produto) sem estoque. Ao controlar, o saldo cai quando você conclui a sessão com o produto e some da página online quando zerar.</p><div class="lin" style="display:flex;gap:8px;flex-wrap:wrap">' +
        sem.map(function (p) { return '<button class="btn peq" data-ct="' + p.id + '">' + esc(p.nome) + '</button>'; }).join('') + '</div></section>' : '') + '</div>';
    $('#eNovo').onclick = function () { modalItem(); };
    var ec = $('#eCopia'); if (ec) ec.onclick = function () { var t = 'Lista de compras:\n' + rec.map(function (x) { return '- ' + x.produto.nome + (x.comprar != null ? ': ' + x.comprar + ' ' + Fid.unidade(x.produto) : ''); }).join('\n'); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { ctx().aviso('Lista copiada.'); }, function () { ctx().aviso('Não consegui copiar. Selecione e copie manualmente.'); }); };
    function gravaRegra(k, v, msg) { var c = Fid.garante(s).cfg; c.estoque = Object.assign({}, Fid.regras(s).estoque, c.estoque); c.estoque[k] = v; salvaEDesenha(msg); }
    $('#eAv').onclick = function () { gravaRegra('aviso', !RE.aviso, 'Aviso de estoque baixo ' + (RE.aviso ? '<b>desligado</b>.' : '<b>ligado</b>.')); };
    $('#eBx').onclick = function () { gravaRegra('baixaAuto', !RE.baixaAuto, 'Baixa automática ' + (RE.baixaAuto ? '<b>desligada</b>.' : '<b>ligada</b>.')); };
    $('#eMin').onchange = function () { var v = num(this.value); gravaRegra('minPadrao', v == null ? null : Math.max(0, v), 'Mínimo padrão: salvo.'); };
    $('#vista').onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-co')) { modalConsumo(+b.getAttribute('data-co')); return; }
      var id = +(b.getAttribute('data-en') || b.getAttribute('data-ac') || b.getAttribute('data-hi') || b.getAttribute('data-ct')), p = s.produtos.filter(function (x) { return x.id === id; })[0]; if (!p) return;
      if (b.hasAttribute('data-ct')) modalNumero('Controlar ' + p.nome, 'Saldo atual (unidades)', 0, function (v, mot, min) { p.estoque = Math.max(0, v); p.estmov = []; if (min != null) p.estmin = Math.max(0, min); return 'Estoque de ' + esc(p.nome) + ' em controle.'; }, true);
      else if (b.hasAttribute('data-en')) entradaDe(p);
      else if (b.hasAttribute('data-ac')) modalNumero('Contagem de ' + p.nome, 'Quantidade contada agora', p.estoque, function (v, mot, min) { Fid.acerta(p, v, hoje()); if (min != null) p.estmin = Math.max(0, min); return 'Saldo ajustado para ' + p.estoque + '.'; }, true);
      else if (b.hasAttribute('data-hi')) modalHistorico(p);
    };
  };
  function modalNumero(titulo, rotulo, ini, aplica, comMin, motivo) {
    var M = modal();
    M.innerHTML = '<form method="dialog"><h3>' + esc(titulo) + '</h3><div class="campo"><label for="nV">' + esc(rotulo) + '</label><input id="nV" type="number" min="0" step="1" value="' + ini + '" required></div>' +
      (comMin ? '<div class="campo"><label for="nM">Avisar quando chegar em <span class="nota-bot">(mínimo, opcional)</span></label><input id="nM" type="number" min="0" step="1"></div>' : '') +
      (motivo ? '<div class="campo"><label for="nO">Motivo</label><input id="nO" value="' + esc(motivo) + '"></div>' : '') +
      '<div class="bts"><button class="btn" value="cancelar" formnovalidate>Cancelar</button><button class="btn pri" value="ok">Salvar</button></div></form>';
    M.onclose = function () {
      if (M.returnValue === 'ok') {
        var v = num($('#nV').value); if (v == null) { M.onclose = null; return; }
        var msg = aplica(v, $('#nO') && $('#nO').value, $('#nM') ? num($('#nM').value) : null);
        M.onclose = null; salvaEDesenha(msg);
      } else M.onclose = null;
    };
    M.returnValue = ''; M.showModal();
  }
  function entradaDe(p) { modalNumero('Entrada de ' + p.nome, 'Quantidade que chegou', 1, function (v, mot) { Fid.entrada(p, v, mot || 'Entrada', hoje()); return 'Entrada registrada. Saldo: ' + p.estoque + '.'; }, false, 'Compra do fornecedor'); }
  function modalItem() {
    var M = modal();
    M.innerHTML = '<form method="dialog"><h3>Novo item de consumo</h3><p class="nota-bot">Para o que você usa e não vende, como luvas, tinta ou agulhas. Aparece em Produtos como "Insumo" e nunca nas páginas online.</p>' +
      '<div class="campo"><label for="iNm">Nome</label><input id="iNm" required placeholder="Luva nitrílica"></div>' +
      '<div class="duas"><div class="campo"><label for="iUn">Unidade</label><input id="iUn" maxlength="12" placeholder="par, un., ml"></div><div class="campo"><label for="iSd">Saldo agora</label><input id="iSd" type="number" min="0" step="any" value="0"></div></div>' +
      '<div class="duas"><div class="campo"><label for="iMn">Avisar em</label><input id="iMn" type="number" min="0" step="any" placeholder="Mínimo"></div><div class="campo"><label for="iId">Repor até</label><input id="iId" type="number" min="0" step="any" placeholder="Nível ideal"></div></div>' +
      '<p class="nota-bot" id="iEr" style="color:#B42318" hidden></p><div class="bts"><button class="btn" value="cancelar" formnovalidate>Cancelar</button><button class="btn pri" value="ok">Criar item</button></div></form>';
    M.onclose = null;
    $('form', M).onsubmit = function (ev) {
      if (ev.submitter && ev.submitter.value === 'cancelar') return;
      var r = Fid.novoItem(S(), { nome: $('#iNm').value, unidade: $('#iUn').value, saldo: num($('#iSd').value), minimo: num($('#iMn').value), ideal: num($('#iId').value) }, hoje());
      if (r.erro) { ev.preventDefault(); var e = $('#iEr'); e.textContent = r.erro; e.hidden = false; return; }
      ctx().salva(); M.close(); ctx().aviso('Item criado. Agora ligue-o a um serviço em "Consumo por serviço".'); ctx().desenha();
    };
    M.returnValue = ''; M.showModal();
  }
  function modalConsumo(id) {
    var s = S(), p = s.produtos.filter(function (x) { return x.id === id; })[0], M = modal(), ctl = s.produtos.filter(function (x) { return x.estoque != null; });
    M.innerHTML = '<form method="dialog"><h3>Consumo de ' + esc(p.nome) + '</h3><p class="nota-bot">Quanto de cada produto uma sessão deste serviço gasta. Deixe vazio o que não é usado.</p>' + ctl.map(function (q) {
      var k = (p.consumo || []).filter(function (x) { return x.produto === q.id; })[0];
      return '<div class="fd-it" style="grid-template-columns:1fr 90px"><span>' + esc(q.nome) + ' <small class="nota-bot">(' + esc(Fid.unidade(q)) + ')</small></span><input type="number" min="0" step="any" data-k="' + q.id + '" value="' + (k ? k.qtd : '') + '"></div>'; }).join('') +
      '<div class="bts"><button class="btn" value="cancelar" formnovalidate>Cancelar</button><button class="btn pri" value="ok">Salvar</button></div></form>';
    M.onclose = function () {
      if (M.returnValue === 'ok') { p.consumo = Array.prototype.map.call(M.querySelectorAll('[data-k]'), function (i) { return { produto: +i.getAttribute('data-k'), qtd: num(i.value) || 0 }; }).filter(function (k) { return k.qtd > 0; }); if (!p.consumo.length) p.consumo = undefined; M.onclose = null; salvaEDesenha('Consumo salvo.'); } else M.onclose = null;
    };
    M.returnValue = ''; M.showModal();
  }
  function modalHistorico(p) {
    var M = modal(), L = p.estmov || [];
    M.innerHTML = '<form method="dialog"><h3>Histórico de ' + esc(p.nome) + '</h3>' + (L.length ? '<table class="fd-tb"><thead><tr><th>Data</th><th class="num">Movimento</th><th class="num">Saldo</th><th>Motivo</th></tr></thead><tbody>' + L.slice(0, 30).map(function (m) {
      return '<tr><td data-l="Data">' + dataBR(m.data) + '</td><td class="num" data-l="Movimento">' + (m.delta > 0 ? '+' : '') + m.delta + '</td><td class="num" data-l="Saldo">' + m.saldo + '</td><td data-l="Motivo">' + esc(m.motivo) + '</td></tr>'; }).join('') + '</tbody></table>' : '<div class="fd-vazio">Sem movimentos ainda.</div>') +
      '<div class="duas" style="margin-top:12px"><div class="campo"><label for="hM">Mínimo para avisar</label><input id="hM" type="number" min="0" step="1" value="' + (p.estmin == null ? '' : p.estmin) + '" placeholder="Padrão da empresa"></div>' +
      '<div class="campo"><label for="hU">Unidade</label><input id="hU" maxlength="12" value="' + esc(Fid.unidade(p)) + '" placeholder="un., ml, g"></div></div>' +
      '<div class="campo"><label for="hI">Repor até <span class="nota-bot">(nível ideal para a lista de recompra)</span></label><input id="hI" type="number" min="0" step="any" value="' + (p.estideal == null ? '' : p.estideal) + '"></div>' +
      '<div class="bts"><button class="btn" value="cancelar" formnovalidate>Fechar</button><button class="btn pri" value="ok">Salvar ajustes</button></div></form>';
    M.onclose = function () { if (M.returnValue === 'ok') { var v = num($('#hM').value); p.estmin = v == null ? undefined : Math.max(0, v); p.unidade = $('#hU').value.trim() || undefined; var ideal = num($('#hI').value); p.estideal = ideal == null ? undefined : Math.max(0, ideal); M.onclose = null; salvaEDesenha('Ajustes salvos.'); } else M.onclose = null; };
    M.returnValue = ''; M.showModal();
  }

  /* ============================== NOTAS ============================== */
  var ST_NOTA = { rascunho: ['Rascunho', ''], enviada: ['Enviada ao provedor', 'av'], emitida: ['Emitida', 'ok'], cancelada: ['Cancelada', 'er'], erro: ['Erro na emissão', 'er'] };
  V.notas = function () {
    var s = S(), f = Fid.garante(s), L = f.notas.slice().reverse();
    $('#vista').innerHTML = '<div class="fd"><section class="painel"><h2>Notas <button class="btn pri peq" id="nNova">' + ctx().ic('mais') + 'Nova nota</button></h2>' +
      '<p class="nota-bot">Rascunho e espelho não têm valor fiscal. Só vira nota de verdade depois de emitida pelo provedor fiscal da empresa.</p>' +
      (L.length ? '<table class="fd-tb"><thead><tr><th>Nº</th><th>Cliente</th><th>Tipo</th><th class="num">Total</th><th>Data</th><th>Situação</th><th></th></tr></thead><tbody>' + L.map(function (n) {
        var st = ST_NOTA[n.status] || ['', ''];
        return '<tr><td data-l="Nº">' + n.id + '</td><td data-l="Cliente">' + esc(n.tomador.nome) + '</td><td data-l="Tipo">' + n.tipo + '</td><td class="num" data-l="Total">' + brl(n.total) + '</td><td data-l="Data">' + dataBR(n.criadaEm) + '</td><td data-l="Situação"><span class="fd-st ' + st[1] + '">' + st[0] + '</span></td>' +
          '<td><button class="btn peq" data-es="' + n.id + '">Espelho</button> ' + (n.status === 'rascunho' || n.status === 'erro' ? '<button class="btn peq" data-ed="' + n.id + '">Dados</button> <button class="btn peq perigo" data-ds="' + n.id + '">Descartar</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="fd-vazio">Nenhuma nota ainda.</div>') + '</section></div>';
    $('#nNova').onclick = function () { modalNota(); };
    $('#vista').onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var id = +(b.getAttribute('data-es') || b.getAttribute('data-ed') || b.getAttribute('data-ds')), n = f.notas.filter(function (x) { return x.id === id; })[0]; if (!n) return;
      if (b.hasAttribute('data-es')) espelho(n);
      else if (b.hasAttribute('data-ed')) modalNota(n);
      else if (b.hasAttribute('data-ds') && confirm('Descartar a nota ' + n.id + ' de ' + n.tomador.nome + '?')) { Fid.cancelaRascunho(s, n.id); salvaEDesenha('Nota descartada.'); }
    };
    if (V._notaDeSessao) { var d = V._notaDeSessao; V._notaDeSessao = null; modalNota(null, d); }
  };
  function linhaItem(i) {
    return '<div class="fd-it"><input class="iD" placeholder="Descrição" value="' + esc(i.desc || '') + '"><input class="iQ" type="number" min="0" step="1" value="' + (i.qtd == null ? 1 : i.qtd) + '"><input class="iU" type="number" min="0" step="0.01" placeholder="Valor" value="' + (i.unit == null ? '' : i.unit) + '"><button type="button" class="btn peq" data-rm aria-label="Tirar item">&times;</button></div>';
  }
  function modalNota(n, pre) {
    var s = S(), M = modal(), c = n && n.contato != null ? contatoPor(n.contato) : (pre ? contatoPor(pre.contato) : null);
    var itens = n ? n.itens : pre ? [{ desc: 'Sessão: ' + pre.desc, qtd: 1, unit: pre.valor }].concat(Fid.itensDaSessao(s, pre.itens)) : [{ desc: '', qtd: 1, unit: '' }];
    var t = n ? n.tomador : { nome: c ? c.nome : '', doc: '', email: '', endereco: '' };
    M.innerHTML = '<form method="dialog" id="fNota"><h3>' + (n ? 'Dados da nota ' + n.id : 'Nova nota') + '</h3>' +
      '<div class="duas"><div class="campo"><label for="tC">Contato</label><select id="tC"><option value="">Sem contato</option>' + opcoesContatos(c ? c.id : null) + '</select></div>' +
      '<div class="campo"><label for="tT">Tipo</label><select id="tT"><option value="NFS-e"' + (n && n.tipo === 'NFS-e' ? ' selected' : '') + '>NFS-e (serviço)</option><option value="NF-e"' + (n && n.tipo === 'NF-e' ? ' selected' : '') + '>NF-e (produto)</option></select></div></div>' +
      '<div class="duas"><div class="campo"><label for="tN">Nome na nota</label><input id="tN" required value="' + esc(t.nome) + '"></div><div class="campo"><label for="tD">CPF ou CNPJ</label><input id="tD" inputmode="numeric" value="' + esc(t.doc) + '"></div></div>' +
      '<div class="duas"><div class="campo"><label for="tE">E-mail</label><input id="tE" type="email" value="' + esc(t.email) + '"></div><div class="campo"><label for="tA">Endereço <span class="nota-bot">(NF-e)</span></label><input id="tA" value="' + esc(t.endereco) + '"></div></div>' +
      '<div class="campo"><label>Itens</label><div id="tIt">' + itens.map(linhaItem).join('') + '</div><button type="button" class="btn peq" id="tMais">+ Item</button></div>' +
      '<div class="duas"><div class="campo"><label for="tDs">Desconto (R$)</label><input id="tDs" type="number" min="0" step="0.01" value="' + (n ? n.desconto : 0) + '"></div><div class="campo"><label>Total</label><div id="tTot" style="padding:9px 0;font-weight:700"></div></div></div>' +
      '<div class="bts"><button class="btn" value="cancelar" formnovalidate>Cancelar</button><button class="btn pri" value="ok">Salvar rascunho</button></div></form>';
    function lerItens() { return Array.prototype.map.call(M.querySelectorAll('.fd-it'), function (r) { return { desc: $('.iD', r).value, qtd: num($('.iQ', r).value) || 0, unit: num($('.iU', r).value) || 0 }; }); }
    function total() { var b = Fid.totalItens(lerItens()), d = Math.min(b, num($('#tDs').value) || 0); $('#tTot').textContent = brl(b - d); }
    $('#tC').onchange = function () { var x = contatoPor(+this.value); if (x && !$('#tN').value) $('#tN').value = x.nome; };
    $('#tMais').onclick = function () { $('#tIt').insertAdjacentHTML('beforeend', linhaItem({})); };
    M.oninput = total;
    M.onclick = function (e) { var r = e.target.closest('[data-rm]'); if (r) { r.parentNode.remove(); total(); } };
    total();
    $('#fNota').onsubmit = function (ev) {
      if (ev.submitter && ev.submitter.value === 'cancelar') { M.oninput = null; M.onclick = null; return; }
      var d = { tipo: $('#tT').value, contato: $('#tC').value ? +$('#tC').value : null, tomador: { nome: $('#tN').value, doc: $('#tD').value, email: $('#tE').value, endereco: $('#tA').value }, itens: lerItens(), desconto: num($('#tDs').value) || 0, sessao: pre ? pre.sessao : (n ? n.sessao : null) };
      if (n) {
        var tmp = { contatos: s.contatos, fid: { notas: [], cfg: {}, indicacoes: [] } }, r = Fid.criaNota(tmp, d, n.criadaEm);
        if (r.erro) { ev.preventDefault(); ctx().aviso(esc(r.erro)); return; }
        ['tipo', 'contato', 'tomador', 'itens', 'bruto', 'desconto', 'total'].forEach(function (k) { n[k] = r.nota[k]; }); if (n.status === 'erro') { n.status = 'rascunho'; n.erro = undefined; }
      } else {
        var r2 = Fid.criaNota(s, d, hoje()); if (r2.erro) { ev.preventDefault(); ctx().aviso(esc(r2.erro)); return; }
      }
      M.oninput = null; M.onclick = null; ctx().salva(); M.close(); ctx().aviso('Rascunho salvo.'); ctx().desenha();
    };
    M.onclose = function () { M.oninput = null; M.onclick = null; M.onclose = null; };
    M.returnValue = ''; M.showModal();
  }
  function espelho(n) {
    var s = S(), emp = esc(ctx().empresa()), pend = Fid.pendenciasNota(n);
    var w = window.open('', '_blank'); if (!w) { ctx().aviso('Libere as janelas pop-up para ver o espelho.'); return; }
    w.document.write('<!doctype html><meta charset="utf-8"><title>Espelho da nota ' + n.id + '</title><style>body{font:14px system-ui,sans-serif;max-width:720px;margin:24px auto;padding:0 16px;color:#1b2430}h1{font-size:20px}table{width:100%;border-collapse:collapse}th,td{padding:8px;border-bottom:1px solid #ddd;text-align:left}td.n,th.n{text-align:right}.aviso{background:#FFF1D6;border:1px solid #F5D58B;padding:10px 12px;border-radius:8px;margin:12px 0}</style>' +
      '<h1>' + emp + ' · Espelho de ' + n.tipo + ' nº ' + n.id + '</h1><div class="aviso"><b>Documento sem valor fiscal.</b> Serve só para conferir os dados antes da emissão.' + (pend.length ? ' Falta: ' + esc(pend.join(', ')) + '.' : '') + '</div>' +
      '<p><b>Cliente:</b> ' + esc(n.tomador.nome) + (n.tomador.doc ? ' · ' + esc(n.tomador.doc) : '') + (n.tomador.email ? '<br>' + esc(n.tomador.email) : '') + (n.tomador.endereco ? '<br>' + esc(n.tomador.endereco) : '') + '<br><b>Data:</b> ' + dataBR(n.criadaEm) + '</p>' +
      '<table><tr><th>Descrição</th><th class="n">Qtd</th><th class="n">Valor</th><th class="n">Total</th></tr>' + n.itens.map(function (i) { return '<tr><td>' + esc(i.desc) + '</td><td class="n">' + i.qtd + '</td><td class="n">' + brl(i.unit) + '</td><td class="n">' + brl(i.qtd * i.unit) + '</td></tr>'; }).join('') +
      (n.desconto ? '<tr><td colspan="3" class="n">Desconto</td><td class="n">- ' + brl(n.desconto) + '</td></tr>' : '') + '<tr><td colspan="3" class="n"><b>Total</b></td><td class="n"><b>' + brl(n.total) + '</b></td></tr></table>' + (n.obs ? '<p>' + esc(n.obs) + '</p>' : '') + '<p><button onclick="print()">Imprimir</button></p>');
    w.document.close();
  }

  window.FidUI = { vistas: V, bloco: blocoContato, liga: ligaContato, sessao: modalSessao, entrada: function (id) { var p = S().produtos.filter(function (x) { return x.id === id; })[0]; if (p) entradaDe(p); } };
})();
