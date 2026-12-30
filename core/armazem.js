/* Armazenamento comprimido dos dados grandes do app no navegador.
   O Safari do iPhone limita o localStorage a cerca de 5 MB (2,5 milhões de caracteres) por site. Com centenas de leads os dados passam disso e o app
   deixa de salvar ("The quota has been exceeded"). Aqui o texto grande é comprimido (LZW, 15 bits por caractere) ao gravar e descomprimido ao ler,
   de forma transparente para o resto do app: ele continua usando localStorage.getItem/setItem como sempre.
   Só as chaves de dados grandes passam por aqui, e só quando o texto é grande. Texto pequeno continua gravado puro.
   Este arquivo precisa ser o primeiro a carregar. */
(function () {
  'use strict';
  if (typeof Storage === 'undefined' || !window.TextEncoder || !window.TextDecoder) return;
  var GRANDES = { 'abertocore-demo-v1': 1, 'abertocore-contratada-v1': 1 };
  var MARCA = '\u0001lzw1\u0001';
  var LIMITE = 400000; // abaixo disso grava puro
  var MAX = 32768, E = MAX - 256; // dicionário de 15 bits; recomeça quando enche

  function comprime(str) {
    var bytes = new TextEncoder().encode(str), n = bytes.length;
    var out = new Uint16Array(n + 1), no = 0, prox = 256, w = -1;
    // dicionário em tabela de endereçamento aberto (vetores tipados): mesma saída do Map anterior, bem mais rápido em textos grandes
    var TAM = 1 << 16, MASC = TAM - 1, chaves = new Int32Array(TAM).fill(-1), valores = new Uint16Array(TAM);
    for (var i = 0; i < n; i++) {
      var b = bytes[i];
      if (w < 0) { w = b; continue; }
      var k = w * 256 + b, h = (Math.imul(k, -1640531535) >>> 16) & MASC;
      while (chaves[h] !== -1 && chaves[h] !== k) h = (h + 1) & MASC;
      if (chaves[h] === k) { w = valores[h]; continue; }
      out[no++] = w;
      chaves[h] = k; valores[h] = prox++;
      if (prox === MAX) { chaves.fill(-1); prox = 256; }
      w = b;
    }
    if (w >= 0) out[no++] = w;
    var partes = [];
    for (var j = 0; j < no; j += 8192) {
      var f = out.subarray(j, Math.min(no, j + 8192)), a = new Array(f.length);
      for (var q = 0; q < f.length; q++) a[q] = f[q] + 32;
      partes.push(String.fromCharCode.apply(null, a));
    }
    return MARCA + partes.join('');
  }

  function descomprime(txt) {
    var s = txt.slice(MARCA.length), tot = s.length;
    var pref = new Int32Array(MAX), suf = new Uint8Array(MAX), prim = new Uint8Array(MAX), comp = new Int32Array(MAX);
    for (var z = 0; z < 256; z++) { suf[z] = z; prim[z] = z; comp[z] = 1; pref[z] = -1; }
    var out = new Uint8Array(Math.max(1024, tot * 4)), no = 0, prox = 256, prev = -1, desdeRecomeco = 0;
    function garante(mais) { if (no + mais > out.length) { var o2 = new Uint8Array(Math.max(out.length * 2, no + mais)); o2.set(out.subarray(0, no)); out = o2; } }
    function escreve(c) { // expande o código de trás para frente
      var l = comp[c]; garante(l); var p = no + l - 1, x = c;
      while (x >= 0) { out[p--] = suf[x]; x = pref[x]; }
      no += l;
    }
    for (var i = 0; i < tot; i++) {
      var c = s.charCodeAt(i) - 32;
      if (prev < 0) { escreve(c); prev = c; desdeRecomeco = 1; }
      else {
        var novo = prox;
        if (c < prox) { suf[novo] = prim[c]; } else if (c === prox) { suf[novo] = prim[prev]; } else throw new Error('armazem: dado corrompido');
        pref[novo] = prev; prim[novo] = prim[prev]; comp[novo] = comp[prev] + 1;
        prox++;
        escreve(c);
        prev = c; desdeRecomeco++;
      }
      if (desdeRecomeco === E) { prox = 256; prev = -1; desdeRecomeco = 0; }
    }
    return new TextDecoder().decode(out.subarray(0, no));
  }

  var getOrig = Storage.prototype.getItem, setOrig = Storage.prototype.setItem, remOrig = Storage.prototype.removeItem;
  var cache = {}, timer = null;

  function grava(k) {
    var raw = cache[k]; if (raw === undefined) return;
    var ok = false;
    if (raw.length >= LIMITE) {
      try {
        var z = comprime(raw);
        if (descomprime(z) === raw) { setOrig.call(localStorage, k, z); ok = true; } // só guarda comprimido se voltar idêntico
      } catch (e) { ok = false; }
    }
    if (!ok) setOrig.call(localStorage, k, raw);
    delete cache[k];
  }
  function descarrega() { clearTimeout(timer); timer = null; Object.keys(cache).forEach(function (k) { try { grava(k); } catch (e) {} }); }

  Storage.prototype.getItem = function (k) {
    if (this === localStorage && GRANDES[k]) {
      if (cache[k] !== undefined) return cache[k];
      var v = getOrig.call(this, k);
      if (typeof v === 'string' && v.indexOf(MARCA) === 0) { try { return descomprime(v); } catch (e) { return null; } }
      return v;
    }
    return getOrig.call(this, k);
  };
  Storage.prototype.setItem = function (k, v) {
    if (this === localStorage && GRANDES[k]) {
      v = String(v);
      if (v.length < LIMITE) { delete cache[k]; return setOrig.call(this, k, v); }
      cache[k] = v; // guarda na memória; vai comprimido para o navegador logo depois, sem travar a digitação
      clearTimeout(timer); timer = setTimeout(descarrega, 3000);
      return;
    }
    return setOrig.call(this, k, v);
  };
  Storage.prototype.removeItem = function (k) {
    if (this === localStorage && GRANDES[k]) delete cache[k];
    return remOrig.call(this, k);
  };
  window.addEventListener('pagehide', descarrega);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') descarrega(); });
  window.__armazem = { comprime: comprime, descomprime: descomprime, descarrega: descarrega, cru: function (k) { return getOrig.call(localStorage, k); } };
})();
