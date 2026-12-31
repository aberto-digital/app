/* =====================================================================
   AbertoCore: anúncios da Meta (Facebook e Instagram Ads), dados e contas

   Sem tela. A tela fica na aba Painel > Anúncios (index.html, vDashAds).
   Hoje roda com DADOS DE EXEMPLO (provedor "exemplo"), gerados aqui, para
   mostrar como o painel vai ficar. Quando a Meta liberar a permissão ads_read,
   basta o servidor expor GET /api/abertocore/ads-meta devolvendo as linhas do
   Graph API (ver "FORMATO DO GRAPH" abaixo) e criar Nuvem.ads(): o carrega()
   passa a usar o provedor "meta" sozinho, e a tela não muda.

   FORMATO DO GRAPH que o servidor deve devolver (um objeto):
     { conta: {id, nome, moeda},
       campanhas: [{id, name, objective, status}],
       anuncios:  [{id, campaign_id, name, status, formato}],
       insights:  [ linhas de GET /act_<id>/insights?level=ad&time_increment=1&
                    fields=date_start,campaign_id,ad_id,spend,impressions,reach,
                    inline_link_clicks,actions ] }
   Linha de insights do Graph: valores vêm como texto ("12.34") e as ações
   numa lista {action_type, value}. Aqui viram a linha interna:
     {d, camp, ad, gasto, impr, alcance, cliques, conversas, leads}
   Os testes ficam em tests/ads-meta/.
   ===================================================================== */
(function (raiz, fabrica) {
  var A = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = A;
  else raiz.AdsMeta = A;
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var DIA = 864e5;
  // tipos de ação do Graph que contam como "conversa" e como "lead"
  var ACOES_CONVERSA = ['onsite_conversion.messaging_conversation_started_7d', 'onsite_conversion.messaging_first_reply'];
  var ACOES_LEAD = ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'];

  function num(x) { var n = parseFloat(x); return isFinite(n) ? n : 0; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(ts) { var d = new Date(ts); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function ts(s) { return Date.parse(s + 'T12:00:00Z'); }
  /* a Meta repete a mesma conversa em dois tipos de ação: vale a maior contagem, não a soma */
  function maior(acoes, tipos) {
    var m = 0; (acoes || []).forEach(function (a) { if (tipos.indexOf(a.action_type) >= 0) m = Math.max(m, num(a.value)); });
    return m;
  }

  /* Linha do Graph -> linha interna. */
  function normalizaLinha(r) {
    return {
      d: String(r.date_start || r.d || '').slice(0, 10), camp: String(r.campaign_id || r.camp || ''), ad: String(r.ad_id || r.ad || ''),
      gasto: num(r.spend != null ? r.spend : r.gasto), impr: num(r.impressions != null ? r.impressions : r.impr), alcance: num(r.reach != null ? r.reach : r.alcance),
      cliques: num(r.inline_link_clicks != null ? r.inline_link_clicks : r.cliques),
      conversas: r.actions ? maior(r.actions, ACOES_CONVERSA) : num(r.conversas), leads: r.actions ? maior(r.actions, ACOES_LEAD) : num(r.leads)
    };
  }
  function normaliza(j) {
    j = j || {};
    var STATUS = { ACTIVE: 'ativo', PAUSED: 'pausado', ARCHIVED: 'arquivado', DELETED: 'arquivado', ativo: 'ativo', pausado: 'pausado', arquivado: 'arquivado' };
    var OBJ = { OUTCOME_LEADS: 'Cadastros', OUTCOME_ENGAGEMENT: 'Conversas', OUTCOME_TRAFFIC: 'Visitas ao site', OUTCOME_AWARENESS: 'Alcance', OUTCOME_SALES: 'Vendas', MESSAGES: 'Conversas' };
    return {
      provedor: j.provedor || 'meta', conta: j.conta || {}, geradoEm: j.geradoEm || null,
      campanhas: (j.campanhas || []).map(function (c) { return { id: String(c.id), nome: c.nome || c.name || '', objetivo: OBJ[c.objective] || c.objetivo || '', status: STATUS[c.status] || 'ativo' }; }),
      anuncios: (j.anuncios || []).map(function (a) { return { id: String(a.id), camp: String(a.campaign_id || a.camp || ''), nome: a.nome || a.name || '', formato: a.formato || '', status: STATUS[a.status] || 'ativo', cor: a.cor || 0 }; }),
      linhas: (j.insights || j.linhas || []).map(normalizaLinha)
    };
  }

  /* ---------- dados de exemplo (determinísticos: o mesmo dia dá os mesmos números) ---------- */
  function semente(n) { var s = n >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  var EX_CAMPANHAS = [
    { id: 'c1', name: 'Auditoria grátis (Arujá)', objective: 'OUTCOME_LEADS', status: 'ACTIVE', base: 22, cpm: 17, ctr: 0.021, tx: 0.11, tipo: 'lead' },
    { id: 'c2', name: 'Conversas no WhatsApp (salão e estética)', objective: 'OUTCOME_ENGAGEMENT', status: 'ACTIVE', base: 30, cpm: 21, ctr: 0.016, tx: 0.19, tipo: 'conversa' },
    { id: 'c3', name: 'Remarketing de quem viu o site', objective: 'OUTCOME_TRAFFIC', status: 'PAUSED', base: 9, cpm: 14, ctr: 0.012, tx: 0.05, tipo: 'conversa' }
  ];
  var EX_ANUNCIOS = [
    { id: 'a1', campaign_id: 'c1', name: 'Flyer: “Seu negócio aparece no Google?”', formato: 'Imagem', status: 'ACTIVE', cor: 0, peso: 0.5, forca: 1.15 },
    { id: 'a2', campaign_id: 'c1', name: 'Reels: nota da auditoria', formato: 'Vídeo', status: 'ACTIVE', cor: 1, peso: 0.35, forca: 1.0 },
    { id: 'a3', campaign_id: 'c1', name: 'Carrossel: 3 erros do Instagram', formato: 'Carrossel', status: 'ACTIVE', cor: 2, peso: 0.15, forca: 0.6 },
    { id: 'a4', campaign_id: 'c2', name: 'Reels: IA que responde às 23h', formato: 'Vídeo', status: 'ACTIVE', cor: 3, peso: 0.55, forca: 1.2 },
    { id: 'a5', campaign_id: 'c2', name: 'Imagem: agenda cheia sem ficar no celular', formato: 'Imagem', status: 'ACTIVE', cor: 4, peso: 0.45, forca: 0.9 },
    { id: 'a6', campaign_id: 'c3', name: 'Imagem: volte e peça sua auditoria', formato: 'Imagem', status: 'PAUSED', cor: 5, peso: 1, forca: 0.7 }
  ];

  /* Gera o mesmo formato que o Graph devolve, para os últimos `dias` dias terminando em `hoje` (AAAA-MM-DD). */
  function exemplo(dias, hoje) {
    dias = Math.max(1, dias || 90); hoje = hoje || iso(Date.now());
    var linhas = [], fimTs = ts(hoje);
    EX_CAMPANHAS.forEach(function (c, ci) {
      EX_ANUNCIOS.filter(function (a) { return a.campaign_id === c.id; }).forEach(function (a, ai) {
        var rnd = semente(1000 + ci * 37 + ai * 11);
        for (var k = dias - 1; k >= 0; k--) {
          var t = fimTs - k * DIA, dsem = new Date(t).getUTCDay(), r = rnd();
          if (c.status === 'PAUSED' && k < 12) continue; // pausada há 12 dias: sem gasto
          var fds = dsem === 0 || dsem === 6 ? 0.8 : 1;
          var gasto = c.base * a.peso * fds * (0.8 + r * 0.4);
          var impr = Math.round(gasto / c.cpm * 1000 * (0.92 + rnd() * 0.16));
          var alc = Math.round(impr * (0.72 + rnd() * 0.08));
          var cl = Math.round(impr * c.ctr * a.forca * (0.85 + rnd() * 0.3));
          var res = Math.round(cl * c.tx * a.forca * (0.6 + rnd() * 0.8));
          var acoes = [];
          if (res) acoes.push(c.tipo === 'lead' ? { action_type: 'lead', value: String(res) } : { action_type: 'onsite_conversion.messaging_conversation_started_7d', value: String(res) });
          linhas.push({ date_start: iso(t), campaign_id: c.id, ad_id: a.id, spend: gasto.toFixed(2), impressions: String(impr), reach: String(alc), inline_link_clicks: String(cl), actions: acoes });
        }
      });
    });
    return normaliza({
      provedor: 'exemplo', geradoEm: hoje, conta: { id: 'act_0000000000', nome: 'Conta de anúncios (exemplo)', moeda: 'BRL' },
      campanhas: EX_CAMPANHAS, anuncios: EX_ANUNCIOS.map(function (a) { return { id: a.id, campaign_id: a.campaign_id, name: a.name, formato: a.formato, status: a.status, cor: a.cor }; }),
      insights: linhas
    });
  }

  /* ---------- contas do período ---------- */
  function vazio() { return { gasto: 0, impr: 0, alcance: 0, cliques: 0, conversas: 0, leads: 0 }; }
  function acumula(t, l) { t.gasto += l.gasto; t.impr += l.impr; t.alcance += l.alcance; t.cliques += l.cliques; t.conversas += l.conversas; t.leads += l.leads; return t; }
  function derivados(t) {
    var res = t.conversas + t.leads;
    return Object.assign({}, t, {
      resultados: res, ctr: t.impr ? t.cliques / t.impr * 100 : null, cpc: t.cliques ? t.gasto / t.cliques : null,
      cpm: t.impr ? t.gasto / t.impr * 1000 : null, custoResultado: res ? t.gasto / res : null
    });
  }
  /* Variação em % entre o período e o anterior; null quando não dá para comparar. */
  function variacao(atual, antes) { return antes ? (atual - antes) / antes * 100 : null; }

  /* Resumo de `P` dias terminando em `hoje`, comparado com os `P` dias anteriores. */
  function resumo(dados, P, hoje) {
    hoje = hoje || iso(Date.now());
    var fim = ts(hoje), ini = iso(fim - (P - 1) * DIA), iniAnt = iso(fim - (2 * P - 1) * DIA), fimAnt = iso(fim - P * DIA);
    var tot = vazio(), ant = vazio(), porDia = {}, porCamp = {}, porAd = {};
    dados.linhas.forEach(function (l) {
      if (l.d >= ini && l.d <= hoje) {
        acumula(tot, l); acumula(porDia[l.d] || (porDia[l.d] = vazio()), l);
        acumula(porCamp[l.camp] || (porCamp[l.camp] = vazio()), l); acumula(porAd[l.ad] || (porAd[l.ad] = vazio()), l);
      } else if (l.d >= iniAnt && l.d <= fimAnt) acumula(ant, l);
    });
    var T = derivados(tot), N = derivados(ant), serie = [];
    for (var k = P - 1; k >= 0; k--) { var d = iso(fim - k * DIA); serie.push(Object.assign({ d: d }, derivados(porDia[d] || vazio()))); }
    function lista(itens, mapa, extra) {
      return itens.map(function (i) { return Object.assign({ id: i.id, nome: i.nome, status: i.status }, extra(i), derivados(mapa[i.id] || vazio())); })
        .filter(function (i) { return i.gasto > 0; });
    }
    var campanhas = lista(dados.campanhas, porCamp, function (c) { return { objetivo: c.objetivo }; }).sort(function (a, b) { return b.gasto - a.gasto; });
    var anuncios = lista(dados.anuncios, porAd, function (a) { return { camp: a.camp, formato: a.formato, cor: a.cor }; });
    // melhor anúncio = menor custo por resultado, entre os que tiveram pelo menos 3 resultados
    var rank = anuncios.filter(function (a) { return a.resultados >= 3; }).sort(function (a, b) { return a.custoResultado - b.custoResultado; });
    anuncios.sort(function (a, b) { return b.gasto - a.gasto; });
    return {
      de: ini, ate: hoje, total: T, anterior: N, serie: serie, campanhas: campanhas, anuncios: anuncios, melhor: rank[0] || null, pior: rank.length > 2 ? rank[rank.length - 1] : null,
      delta: { gasto: variacao(T.gasto, N.gasto), alcance: variacao(T.alcance, N.alcance), cliques: variacao(T.cliques, N.cliques), resultados: variacao(T.resultados, N.resultados), custoResultado: N.custoResultado ? variacao(T.custoResultado || 0, N.custoResultado) : null }
    };
  }

  /* ---------- provedor ---------- */
  /* Devolve uma Promise com os dados normalizados. Usa o servidor quando Nuvem.ads existir (e a conta estiver ligada); senão, o exemplo. */
  function carrega(opc) {
    opc = opc || {};
    var N = opc.nuvem !== undefined ? opc.nuvem : (typeof window !== 'undefined' ? window.Nuvem : null);
    var hoje = opc.hoje || iso(Date.now());
    if (N && typeof N.ads === 'function' && (!N.logado || N.logado())) {
      return N.ads('GET').then(function (j) {
        if (j && j.ativo !== false && (j.insights || j.linhas)) return normaliza(j);
        return exemplo(opc.dias || 90, hoje);
      });
    }
    return Promise.resolve(exemplo(opc.dias || 90, hoje));
  }

  return { exemplo: exemplo, normaliza: normaliza, normalizaLinha: normalizaLinha, resumo: resumo, variacao: variacao, carrega: carrega, ACOES_CONVERSA: ACOES_CONVERSA, ACOES_LEAD: ACOES_LEAD };
});
