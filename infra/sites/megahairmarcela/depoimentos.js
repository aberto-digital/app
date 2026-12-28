/* Depoimentos da Marcela: faixa na home (cartões 9x16 em pilha, em loop) e visualizador em stories.
   Os depoimentos vêm do AbertoCore (só os aprovados pela Marcela). Sem aprovados, a faixa fica escondida. */
(function(){
  'use strict';
  var API = /^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? 'http://127.0.0.1:8099' : 'https://api.abertodigital.com';
  var CHAVE = 'megahairmarcela';
  var sec = document.getElementById('depoimentos');
  if (!sec) return;
  var D = null, deck = null, cards = [], idx = 0, timerDeck = 0, pausadoDeck = false, noViewport = true, ocupado = false;
  var reduz = matchMedia('(prefers-reduced-motion:reduce)').matches;

  function esc(t){ return String(t == null ? '' : t).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function nota1(n){ return (Math.round(n * 10) / 10).toFixed(1).replace('.', ','); }
  function estrelas(n){ n = Math.max(0, Math.min(5, n | 0)); var s = '★★★★★'; return s.slice(0, n) + (n < 5 ? '<span style="opacity:.3">' + s.slice(n) + '</span>' : ''); }
  function quando(ts){
    var d = (Date.now() - ts) / 86400000;
    if (d < 1) return 'hoje';
    if (d < 7) return 'há ' + Math.floor(d) + (Math.floor(d) === 1 ? ' dia' : ' dias');
    if (d < 30) { var s = Math.floor(d / 7); return 'há ' + s + (s === 1 ? ' semana' : ' semanas'); }
    if (d < 365) { var m = Math.floor(d / 30); return 'há ' + m + (m === 1 ? ' mês' : ' meses'); }
    var a = Math.floor(d / 365); return 'há ' + a + (a === 1 ? ' ano' : ' anos');
  }
  function curto(ts){ return quando(ts).replace('semanas', 'sem.').replace('semana', 'sem.').replace('meses', 'meses'); }
  function url(m){ return m ? (/^https?:/.test(m) ? m : API + m) : ''; }
  /* no visualizador o @ abre o perfil no Instagram; no cartão da faixa (que já é um botão) é só texto */
  function quem(it, curta){
    var arroba = curta ? '<span class="ig">@' + esc(it.instagram) + '</span>'
      : '<a class="ig" href="https://www.instagram.com/' + encodeURIComponent(it.instagram) + '/" target="_blank" rel="noopener" aria-label="Abrir o Instagram de ' + esc(it.nome) + '">@' + esc(it.instagram) + '</a>';
    return '<div class="dp-quem"><div><b>' + esc(it.nome) + '</b>' + arroba + '</div>' +
      '<em><span class="dp-estrelas">' + estrelas(it.nota) + '</span>' + esc(curta ? curto(it.ts) : quando(it.ts)) + '</em></div>';
  }

  /* depoimentos só de texto (curtos) vão de dois em dois, para o quadro 9x16 não ficar vazio.
     Devolve uma lista de quadros; cada quadro tem 1 ou 2 depoimentos. */
  function grupos(l){
    var out = [], aberto = null;
    l.forEach(function(it){
      if (it.midia || it.texto.length > 160){ out.push([it]); return; }
      if (aberto){ aberto.push(it); aberto = null; } else { aberto = [it]; out.push(aberto); }
    });
    return out;
  }
  function dupla(g, curta){
    return g.map(function(it){ return '<div class="dp-um"><p>“' + esc(it.texto) + '”</p>' + quem(it, curta) + '</div>'; }).join('');
  }

  /* ---------- faixa ---------- */
  function cartao(g){
    var it = g[0], b = document.createElement('button');
    b.type = 'button'; b.className = 'dp-card' + (it.midia ? '' : ' sem-midia');
    if (g.length > 1){
      b.setAttribute('aria-label', 'Depoimentos de ' + g[0].nome + ' e ' + g[1].nome + '. Abrir depoimentos');
      b.innerHTML = '<div class="fundo"></div><div class="dp-dupla">' + dupla(g, true) + '</div>';
      return b;
    }
    b.setAttribute('aria-label', 'Depoimento de ' + it.nome + ', ' + it.nota + ' estrelas. Abrir depoimentos');
    var fundo = it.midia && it.midia_tipo === 'foto' ? '<img class="fundo" src="' + esc(url(it.midia)) + '" alt="" loading="lazy">'
      : it.midia && it.midia_tipo === 'video' ? '<video class="fundo" src="' + esc(url(it.midia)) + '#t=0.1" preload="metadata" muted playsinline></video>'
      : '<div class="fundo"></div>';
    b.innerHTML = fundo + (it.midia ? '' : '<div class="cit">“' + esc(it.texto.length > 140 ? it.texto.slice(0, 137) + '…' : it.texto) + '”</div>') +
      (it.midia_tipo === 'video' ? '<span class="dp-play" aria-hidden="true">▶</span>' : '') +
      '<div class="dp-info">' + quem(it, true) + (it.midia ? '<p>“' + esc(it.texto) + '”</p>' : '') + '</div>';
    return b;
  }
  function posiciona(){
    var n = cards.length;
    cards.forEach(function(c, k){
      var rel = (k - idx + n) % n, cl = 'pn';
      if (rel === 0) cl = 'p0'; else if (rel === 1) cl = 'p1'; else if (rel === 2 && n > 3) cl = 'p2'; else if (rel === n - 1 && n > 2) cl = 'pl';
      c.className = c.className.replace(/\b(p0|p1|p2|pl|pn)\b/g, '').trim() + ' ' + cl;
    });
    var pts = deck.querySelectorAll('.dp-pontos i'); pts.forEach(function(p, k){ p.classList.toggle('on', k === idx % pts.length); });
  }
  function avanca(){
    if (cards.length < 2 || ocupado) return;
    ocupado = true;
    var f = cards[idx]; f.classList.add('sai');
    setTimeout(function(){
      f.style.transition = 'none'; f.classList.remove('sai');
      idx = (idx + 1) % cards.length; posiciona();
      void f.offsetWidth; f.style.transition = ''; ocupado = false;
    }, 560);
  }
  function agendaDeck(){
    clearInterval(timerDeck);
    if (reduz || cards.length < 2) return;
    timerDeck = setInterval(function(){ if (!pausadoDeck && noViewport && !document.hidden) avanca(); }, 6000);
  }
  function monta(){
    var nota = nota1(D.media), tot = D.total;
    sec.querySelector('.dp-nota-num').textContent = nota;
    sec.querySelector('.dp-nota-qtd').textContent = tot + (tot === 1 ? ' avaliação' : ' avaliações');
    sec.querySelectorAll('.dp-estrelas.nota').forEach(function(e){ e.innerHTML = estrelas(Math.round(D.media)); });
    var lista = grupos(D.itens).slice(0, 12);
    deck = sec.querySelector('.dp-deck');
    deck.innerHTML = '<div class="dp-resumo" aria-hidden="true"><b>' + nota + '</b><span class="dp-estrelas">' + estrelas(Math.round(D.media)) + '</span><small>' + tot + '<br>' + (tot === 1 ? 'avaliação' : 'avaliações') + '</small></div>';
    cards = lista.map(function(g){ var c = cartao(g); deck.appendChild(c); return c; });
    var pts = document.createElement('div'); pts.className = 'dp-pontos'; pts.setAttribute('aria-hidden', 'true');
    pts.innerHTML = lista.map(function(){ return '<i></i>'; }).join('');
    deck.parentNode.insertBefore(pts, deck.nextSibling);
    posiciona();
    deck.addEventListener('click', function(){ abre(lista[idx][0]); });
    deck.addEventListener('mouseenter', function(){ pausadoDeck = true; }); deck.addEventListener('mouseleave', function(){ pausadoDeck = false; });
    sec.querySelector('.dp-todos').addEventListener('click', function(){ abre(); });
    if ('IntersectionObserver' in window) new IntersectionObserver(function(en){ noViewport = en[0].isIntersecting; }).observe(deck);
    agendaDeck();
    sec.hidden = false; var nd = document.getElementById('navDep'); if (nd) nd.hidden = false;
  }

  /* ---------- stories ---------- */
  /* ícones do visualizador (traço fino, na cor do botão) */
  function svg(d){ return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; }
  var IC_FILTRO = svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>');
  var IC_MUDO = svg('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/>');
  var IC_SOM = svg('<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>');

  var st = null, S = {itens: [], k: 0, f: {ordem: 'recentes', mostrar: 'todos', metodo: ''}, pausa: 0, ini: 0, dur: 6000, raf: 0, video: null, abertoPainel: false, foco: null};
  function monstaStories(){
    st = document.createElement('div'); st.className = 'st'; st.setAttribute('role', 'dialog'); st.setAttribute('aria-modal', 'true'); st.setAttribute('aria-label', 'Depoimentos das clientes');
    st.innerHTML = '<button class="st-fecha" type="button" aria-label="Fechar">✕</button><button class="st-seta a" type="button" aria-label="Depoimento anterior">‹</button><button class="st-seta p" type="button" aria-label="Próximo depoimento">›</button>' +
      '<div class="st-palco"><div class="st-midia"></div><div class="st-sombra"></div><div class="st-seg"></div>' +
      '<div class="st-topo"><div class="st-nota"><b></b><div><span class="dp-estrelas"></span><small></small></div></div><button class="st-filtro" type="button" aria-label="Filtros" title="Filtros" aria-expanded="false">' + IC_FILTRO + '</button></div>' +
      '<div class="st-zonas"><div></div><div></div></div><div class="st-base"></div><button class="st-som" type="button" aria-label="Ligar o som">' + IC_MUDO + '</button>' +
      '<div class="st-veu"></div><div class="st-painel" role="group" aria-label="Filtros"></div></div>';
    document.body.appendChild(st);
    var palco = st.querySelector('.st-palco');
    st.querySelector('.st-fecha').onclick = fecha;
    st.querySelector('.st-seta.a').onclick = function(){ vai(S.k - 1); };
    st.querySelector('.st-seta.p').onclick = function(){ vai(S.k + 1); };
    st.querySelector('.st-filtro').onclick = function(){ painel(!S.abertoPainel); };
    st.querySelector('.st-veu').onclick = function(){ painel(false); };
    st.querySelector('.st-som').onclick = function(){ if (S.video){ S.video.muted = !S.video.muted; this.innerHTML = S.video.muted ? IC_MUDO : IC_SOM; this.setAttribute('aria-label', S.video.muted ? 'Ligar o som' : 'Desligar o som'); } };
    st.addEventListener('click', function(e){ if (e.target === st) fecha(); });
    /* toque: esquerda volta, direita avança; segurar pausa; arrastar para baixo fecha */
    var g = null;
    palco.addEventListener('pointerdown', function(e){
      if (e.target.closest('button,a,.st-painel,.rola')) return;
      g = {x: e.clientX, y: e.clientY, t: Date.now(), dy: 0, arr: false}; pausa(true);
      try { palco.setPointerCapture(e.pointerId); } catch (x) {}
    });
    palco.addEventListener('pointermove', function(e){
      if (!g) return;
      var dy = e.clientY - g.y, dx = e.clientX - g.x;
      if (!g.arr && dy > 12 && Math.abs(dy) > Math.abs(dx)) g.arr = true;
      if (g.arr){ g.dy = Math.max(0, dy); palco.style.transform = 'translateY(' + g.dy + 'px) scale(' + (1 - Math.min(g.dy / 1500, .12)) + ')'; palco.style.opacity = String(1 - Math.min(g.dy / 500, .5)); }
    });
    function solta(e){
      if (!g) return; var q = g; g = null;
      palco.style.transform = ''; palco.style.opacity = '';
      if (q.arr && q.dy > 110){ fecha(); return; }
      pausa(false);
      if (!q.arr && Date.now() - q.t < 260 && Math.abs(e.clientX - q.x) < 12){
        var r = palco.getBoundingClientRect(); vai((e.clientX - r.left) / r.width < .35 ? S.k - 1 : S.k + 1);
      }
    }
    palco.addEventListener('pointerup', solta); palco.addEventListener('pointercancel', function(e){ if (g){ g = null; palco.style.transform = ''; palco.style.opacity = ''; pausa(false); } });
    document.addEventListener('keydown', function(e){
      if (!st.classList.contains('aberto')) return;
      if (e.key === 'Escape') { if (S.abertoPainel) painel(false); else fecha(); }
      else if (e.key === 'ArrowRight') vai(S.k + 1); else if (e.key === 'ArrowLeft') vai(S.k - 1);
    });
    window.addEventListener('popstate', function(){ if (st.classList.contains('aberto')) fecha(true); });
  }
  function ordena(){
    var f = S.f, l = D.itens.slice();
    l = l.filter(function(i){
      if (f.mostrar === 'video' && i.midia_tipo !== 'video') return false;
      if (f.mostrar === 'foto' && i.midia_tipo !== 'foto') return false;
      if (f.mostrar === 'n5' && i.nota !== 5) return false;
      if (f.mostrar === 'n4' && i.nota !== 4) return false;
      if (f.mostrar === 'n3' && i.nota > 3) return false;
      if (f.metodo && i.metodo !== f.metodo) return false;
      return true;
    });
    l.sort(function(a, b){
      if (f.ordem === 'antigos') return a.ts - b.ts;
      if (f.ordem === 'melhor') return b.nota - a.nota || b.ts - a.ts;
      if (f.ordem === 'pior') return a.nota - b.nota || b.ts - a.ts;
      return b.ts - a.ts;
    });
    S.itens = grupos(l);
  }
  function abre(alvo){
    if (!st) monstaStories();
    S.f = {ordem: 'recentes', mostrar: 'todos', metodo: ''}; ordena();
    S.k = 0; S.itens.forEach(function(g, i){ if (g.indexOf(alvo) > -1) S.k = i; });
    S.foco = document.activeElement;
    st.querySelector('.st-nota b').textContent = nota1(D.media);
    st.querySelector('.st-nota .dp-estrelas').innerHTML = estrelas(Math.round(D.media));
    st.querySelector('.st-nota small').textContent = D.total + (D.total === 1 ? ' avaliação' : ' avaliações');
    st.classList.add('aberto'); document.documentElement.style.overflow = 'hidden';
    try { history.pushState({st: 1}, ''); } catch (e) {}
    pintaPainel(); mostra(); st.querySelector('.st-fecha').focus({preventScroll: true});
  }
  function fecha(doPop){
    if (!st || !st.classList.contains('aberto')) return;
    cancelAnimationFrame(S.raf); limpaMidia(); painel(false);
    st.classList.remove('aberto'); document.documentElement.style.overflow = '';
    if (doPop !== true) { try { if (history.state && history.state.st) history.back(); } catch (e) {} }
    if (S.foco && S.foco.focus) S.foco.focus({preventScroll: true});
  }
  function limpaMidia(){
    S.video = null; var m = st.querySelector('.st-midia'); m.innerHTML = ''; st.classList.remove('com-video');
  }
  function vai(k){
    var n = S.itens.length; if (!n) return;
    S.k = (k + n) % n; mostra();
  }
  function mostra(){
    cancelAnimationFrame(S.raf); limpaMidia();
    var n = S.itens.length, palco = st.querySelector('.st-palco'), base = st.querySelector('.st-base'), seg = st.querySelector('.st-seg');
    if (!n){
      seg.innerHTML = ''; base.innerHTML = ''; st.querySelector('.st-midia').innerHTML = '<div class="fundo"></div><div class="st-vazio">Nenhum depoimento com esse filtro.</div>'; return;
    }
    var g = S.itens[S.k], it = g[0], m = st.querySelector('.st-midia');
    base.classList.toggle('dupla', g.length > 1);
    if (it.midia_tipo === 'video'){
      m.innerHTML = '<video class="fundo" src="' + esc(url(it.midia)) + '" muted playsinline preload="auto"></video>';
      S.video = m.firstChild; st.classList.add('com-video');
      var som = st.querySelector('.st-som'); som.innerHTML = IC_MUDO; som.setAttribute('aria-label', 'Ligar o som');
      S.video.addEventListener('ended', function(){ vai(S.k + 1); });
      var p = S.video.play(); if (p && p.catch) p.catch(function(){});
    } else if (it.midia_tipo === 'foto'){
      m.innerHTML = '<img class="fundo" src="' + esc(url(it.midia)) + '" alt="Foto enviada por ' + esc(it.nome) + '">';
    } else {
      m.innerHTML = '<div class="fundo"></div>';
    }
    base.innerHTML = g.length > 1 ? dupla(g, false) : quem(it, false) + '<p>' + esc(it.texto) + '</p>' + (it.link_post ? '<a class="ver-ig" href="' + esc(it.link_post) + '" target="_blank" rel="noopener">Ver no Instagram ↗</a>' : '');
    var h = ''; for (var i = 0; i < n; i++) h += '<i class="' + (i < S.k ? 'f' : '') + '"><b></b></i>';
    seg.innerHTML = h;
    S.ini = performance.now(); S.pausa = 0; if (g.length < 2) ajustaTexto(base.querySelector('p'), !it.midia);
    S.dur = g.length > 1 ? 11000 : Math.min(45000, Math.max(6000, it.texto.length * 55)); /* texto longo fica mais tempo na tela */
    tick();
  }
  /* texto longo: diminui a letra até caber; se mesmo na menor letra não couber, dá para rolar com o dedo */
  function ajustaTexto(p, soTexto){
    p.classList.toggle('alto', soTexto);
    var tam = 17.6;
    p.style.fontSize = '';
    while (tam > 13.6 && p.scrollHeight > p.clientHeight + 1){ tam -= .8; p.style.fontSize = tam + 'px'; }
    p.classList.toggle('rola', p.scrollHeight > p.clientHeight + 1);
  }
  var pausadoDesde = 0, pausadoTotal = 0;
  function pausa(sim){
    var v = S.video;
    if (sim){ if (!pausadoDesde) pausadoDesde = performance.now(); if (v) v.pause(); }
    else { if (pausadoDesde){ pausadoTotal += performance.now() - pausadoDesde; pausadoDesde = 0; } if (v && !S.abertoPainel) { var p = v.play(); if (p && p.catch) p.catch(function(){}); } }
  }
  function tick(){
    pausadoDesde = 0; pausadoTotal = 0; S.ini = performance.now();
    (function passo(){
      S.raf = requestAnimationFrame(passo);
      var b = st.querySelectorAll('.st-seg i')[S.k]; if (!b) return;
      var fr;
      if (S.video && S.video.duration) fr = S.video.currentTime / S.video.duration;
      else if (S.video) fr = 0;
      else {
        var agora = pausadoDesde || performance.now();
        fr = (agora - S.ini - pausadoTotal) / S.dur;
        if (fr >= 1){ vai(S.k + 1); return; }
      }
      b.firstChild.style.width = Math.min(100, fr * 100) + '%';
    })();
  }
  function painel(abre){
    S.abertoPainel = abre;
    st.querySelector('.st-painel').classList.toggle('aberto', abre); st.querySelector('.st-veu').classList.toggle('aberto', abre);
    st.querySelector('.st-filtro').setAttribute('aria-expanded', abre);
    pausa(abre);
  }
  function pintaPainel(){
    var f = S.f, p = st.querySelector('.st-painel');
    function chips(lista, atual, chave){ return '<div class="st-chips">' + lista.map(function(o){ return '<button type="button" class="' + (atual === o[0] ? 'on' : '') + '" data-k="' + chave + '" data-v="' + esc(o[0]) + '">' + esc(o[1]) + '</button>'; }).join('') + '</div>'; }
    var metodos = []; D.itens.forEach(function(i){ if (i.metodo && metodos.indexOf(i.metodo) < 0) metodos.push(i.metodo); });
    var barras = [5, 4, 3, 2, 1].map(function(s){ var q = D.dist[s] || 0; return '<div>' + s + '<span><i style="width:' + (D.total ? q / D.total * 100 : 0) + '%"></i></span>' + q + '</div>'; }).join('');
    p.innerHTML = '<h3>Filtros</h3><label>Ordenar por</label>' +
      chips([['recentes', 'Mais recentes'], ['antigos', 'Mais antigos'], ['melhor', 'Melhor avaliados'], ['pior', 'Pior avaliados']], f.ordem, 'ordem') +
      '<label>Mostrar</label>' + chips([['todos', 'Todos'], ['video', 'Com vídeo'], ['foto', 'Com foto'], ['n5', '5 ★'], ['n4', '4 ★'], ['n3', '3 ★ ou menos']], f.mostrar, 'mostrar') +
      (metodos.length ? '<label>Método</label>' + chips([['', 'Todos']].concat(metodos.map(function(x){ return [x, x]; })), f.metodo, 'metodo') : '') +
      '<label>Resumo das notas</label><div class="st-barras">' + barras + '</div>';
    p.onclick = function(e){
      var b = e.target.closest('button[data-k]'); if (!b) return;
      S.f[b.getAttribute('data-k')] = b.getAttribute('data-v'); ordena(); S.k = 0; pintaPainel(); mostra(); painel(false);
    };
  }

  /* ---------- carrega ---------- */
  fetch(API + '/api/site/depoimentos?chave=' + CHAVE).then(function(r){ return r.ok ? r.json() : null; }).then(function(j){
    if (!j || !j.total) return;
    D = j; monta();
    /* links dos stories: #todos abre o visualizador; #d-<id> abre aquele depoimento */
    var m = location.hash.match(/^#(todos|d-([A-Za-z0-9]+))$/);
    if (m){
      var alvo = m[2] ? D.itens.filter(function(i){ return i.id === m[2]; })[0] : null;
      abre(alvo);
    }
  }).catch(function(){});
})();
