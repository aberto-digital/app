/* AbertoCore: motor de receitas da extensão. Uma receita é JSON com seletores e regras de leitura, nunca código.
   Roda no content script e nos testes (tests/extensao/receita.test.js). */
(function (raiz) {
  'use strict';
  function texto(el, c) {
    var v = c.attr ? el.getAttribute(c.attr) : el.textContent;
    v = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    if (c.limpa) v = v.replace(new RegExp(c.limpa, 'i'), '').trim();
    if (c.regex) { var m = v.match(new RegExp(c.regex, 'i')); v = m ? (m[1] != null ? m[1] : m[0]) : ''; }
    if (c.num) { var n = v.replace(/[^\d.,]/g, ''); v = n; }
    return v;
  }
  // Lê os campos de uma receita dentro de root. faltando = campos obrigatórios que não apareceram.
  function leia(root, receita) {
    var valores = {}, faltando = [];
    Object.keys(receita.campos || {}).forEach(function (k) {
      var c = receita.campos[k], el = null;
      try { el = root.querySelector(c.sel); } catch (e) { el = null; }
      var v = c.todos ? lista(root, { lista: c }).slice(0, c.todos).join(' ') : el ? texto(el, c) : ''; // todos: N = junta os N primeiros valores
      if (v) valores[k] = v; else if (c.obrig) faltando.push(k);
    });
    return { valores: valores, faltando: faltando };
  }
  // Passo "lista": devolve os valores (normalmente links) de todos os itens achados.
  function lista(root, receita) {
    var l = receita.lista; if (!l) return [];
    var out = [];
    try { Array.prototype.forEach.call(root.querySelectorAll(l.sel), function (el) { var v = texto(el, l); if (v && out.indexOf(v) < 0) out.push(v); }); } catch (e) {}
    return out;
  }
  // Confere só o formato (o servidor não tem navegador para rodar a receita).
  function valida(r) {
    if (!r || typeof r !== 'object') return { ok: false, erro: 'Receita vazia.' };
    var temCampos = r.campos && typeof r.campos === 'object' && Object.keys(r.campos).length, temLista = r.lista && typeof r.lista.sel === 'string';
    if (!temCampos && !temLista) return { ok: false, erro: 'Sem campos nem lista.' };
    var erro = '', obrig = 0;
    function confere(nome, c) {
      if (!c || typeof c.sel !== 'string' || !c.sel.trim() || c.sel.length > 200) { erro = 'Seletor inválido em ' + nome + '.'; return; }
      if (/[{};]|javascript:/i.test(c.sel)) { erro = 'Seletor com caracteres não permitidos em ' + nome + '.'; return; }
      ['regex', 'limpa'].forEach(function (k) { if (c[k] != null) { try { new RegExp(String(c[k])); } catch (e) { erro = 'Expressão inválida em ' + nome + '.'; } } });
      if (c.attr != null && !/^[a-z][a-z0-9-]*$/i.test(String(c.attr))) erro = 'Atributo inválido em ' + nome + '.';
      if (c.obrig) obrig++;
    }
    Object.keys(r.campos || {}).forEach(function (k) { if (!erro) confere(k, r.campos[k]); });
    if (!erro && temLista) confere('lista', r.lista);
    if (erro) return { ok: false, erro: erro };
    if (temCampos && !obrig) return { ok: false, erro: 'Marque pelo menos um campo como obrigatório.' };
    return { ok: true };
  }
  // Esboço da página para relatar quebras: estrutura sim, dados pessoais não.
  function limpaTexto(t) {
    t = String(t).replace(/\s+/g, ' ').trim();
    if (!t) return '';
    var rot = t.match(/^([^:]{1,25}):\s*(.+)$/); // "Telefone: (11) ..." fica "Telefone: [valor]": o rótulo ajuda a achar o campo, o valor não
    if (rot) return rot[1] + ': [valor]';
    t = t.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]').replace(/@[\w.]{2,}/g, '[@]').replace(/\+?\d[\d\s().-]{7,}\d/g, '[tel]');
    return t.length > 30 ? t.slice(0, 30) + '…' : t;
  }
  function esboco(root) {
    var clone = root.cloneNode(true);
    Array.prototype.forEach.call(clone.querySelectorAll('script,style,svg,img,iframe,noscript,video,audio'), function (n) { n.remove(); });
    var w = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT), nos = [];
    while (w.nextNode()) nos.push(w.currentNode);
    nos.forEach(function (n) { var t = limpaTexto(n.nodeValue); if (t) n.nodeValue = t; else n.remove(); });
    Array.prototype.forEach.call(clone.querySelectorAll('*'), function (el) {
      Array.prototype.slice.call(el.attributes).forEach(function (a) {
        var n = a.name;
        if (n === 'class' || n === 'id' || n === 'role' || n === 'type' || /^data-(item-id|testid|index)$/.test(n)) return;
        if (/^aria-/.test(n) || n === 'alt' || n === 'title' || n === 'placeholder') { el.setAttribute(n, limpaTexto(a.value)); return; }
        if (n === 'href') { el.setAttribute('href', /instagram\.com|google\.[a-z.]+\/maps/.test(a.value) ? '[link]' : '[externo]'); return; }
        el.removeAttribute(n);
      });
    });
    return clone.outerHTML.slice(0, 60000);
  }
  var api = { leia: leia, lista: lista, valida: valida, esboco: esboco };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Receita = api;
})(typeof window !== 'undefined' ? window : this);
