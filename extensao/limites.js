/* AbertoCore: tetos, ritmo e detecção de bloqueio da extensão. Parte pura, testada em tests/extensao/limites.test.js.
   Os valores abaixo são o padrão do desenho (docs/superpowers/specs/2026-12-24-extensao-chrome-leads-design.md): a agência só pode baixar, nunca subir. */
(function (raiz) {
  'use strict';
  var TETO_DIA = { maps: 40, google: 20, instagram: 20 };
  var PAUSA_MIN_MS = 4000, PAUSA_MAX_MS = 9000, PAUSA_BLOQUEIO_H = 24;

  function diaBR(agora) { return new Date((agora || Date.now()) - 3 * 3600000).toISOString().slice(0, 10); }
  function horaBR(agora) { return new Date((agora || Date.now()) - 3 * 3600000).toISOString().slice(0, 13); }
  // Contadores guardados em chrome.storage: {dia, h, dia_n:{maps,...}, hora_n:{...}}; zeram sozinhos quando o dia ou a hora mudam.
  function atualiza(c, agora) {
    c = c || {};
    if (c.dia !== diaBR(agora)) c = { dia: diaBR(agora), h: horaBR(agora), n: {}, hn: {} };
    else if (c.h !== horaBR(agora)) { c.h = horaBR(agora); c.hn = {}; }
    c.n = c.n || {}; c.hn = c.hn || {};
    return c;
  }
  // Quantos itens ainda dá para ler agora nesta fonte: o menor entre o que resta do dia e do teto por hora (um terço do dia).
  function restante(c, fonte, agora, tetos) {
    c = atualiza(c, agora); tetos = tetos || TETO_DIA;
    var dia = tetos[fonte] - (c.n[fonte] || 0), hora = Math.ceil(tetos[fonte] / 3) - (c.hn[fonte] || 0);
    return Math.max(0, Math.min(dia, hora));
  }
  var NOME = { maps: 'Google Maps', google: 'Google', instagram: 'Instagram' };
  // Por que uma fonte não foi (ou deixou de ser) lida agora: pausa depois de bloqueio, teto do dia ou teto da hora. '' = pode ler.
  function motivoParada(c, pausas, fonte, agora) {
    if (fontePausada(pausas, fonte, agora)) return NOME[fonte] + ' em pausa por 24 h depois de um aviso da plataforma.';
    if (restante(c, fonte, agora) > 0) return '';
    c = atualiza(c, agora);
    if ((c.n[fonte] || 0) >= TETO_DIA[fonte]) return 'Limite de hoje no ' + NOME[fonte] + ' atingido (' + TETO_DIA[fonte] + '). Continua amanhã.';
    return 'Limite por hora no ' + NOME[fonte] + ' atingido (' + Math.ceil(TETO_DIA[fonte] / 3) + ').';
  }
  // Esta fonte ainda pode ser lida hoje? 'ja' = agora mesmo, 'hora' = só depois da virada da hora, '' = hoje não.
  function volta(c, pausas, fonte, agora) {
    if (fontePausada(pausas, fonte, agora)) return '';
    if (restante(c, fonte, agora) > 0) return 'ja';
    c = atualiza(c, agora);
    return (c.n[fonte] || 0) < TETO_DIA[fonte] ? 'hora' : '';
  }
  function conta(c, fonte, n, agora) { c = atualiza(c, agora); c.n[fonte] = (c.n[fonte] || 0) + n; c.hn[fonte] = (c.hn[fonte] || 0) + n; return c; }
  function pausa(rand) { return Math.round(PAUSA_MIN_MS + (rand == null ? Math.random() : rand) * (PAUSA_MAX_MS - PAUSA_MIN_MS)); }
  function fontePausada(pausas, fonte, agora) { return !!(pausas && pausas[fonte] && pausas[fonte] > (agora || Date.now())); }
  function pausaPorBloqueio(pausas, fonte, agora) { pausas = pausas || {}; pausas[fonte] = (agora || Date.now()) + PAUSA_BLOQUEIO_H * 3600000; return pausas; }

  // Roda DENTRO da página (por isso é autocontida): devolve {tipo, msg} se achar captcha, login ou bloqueio, ou null.
  function detectaBloqueio() {
    var u = location.href, t = (document.body && document.body.innerText || '').slice(0, 4000);
    if (/google\.[a-z.]+\/sorry\//.test(u) || /tráfego incomum|unusual traffic|não sou um robô|not a robot/i.test(t) || document.querySelector('iframe[src*="recaptcha"],#captcha-form')) return { tipo: 'captcha', msg: 'O Google pediu verificação.' };
    if (/instagram\.com\/accounts\/login|instagram\.com\/challenge/.test(u) || (/instagram\.com/.test(u) && document.querySelector('input[name="username"]'))) return { tipo: 'login', msg: 'O Instagram pediu login ou verificação.' };
    if (/ação bloqueada|action blocked|tente novamente mais tarde|try again later|suspicious activity|atividade suspeita/i.test(t)) return { tipo: 'bloqueio', msg: 'A plataforma avisou de limite ou bloqueio.' };
    return null;
  }
  var api = { TETO_DIA: TETO_DIA, diaBR: diaBR, atualiza: atualiza, restante: restante, conta: conta, pausa: pausa, motivoParada: motivoParada, volta: volta, fontePausada: fontePausada, pausaPorBloqueio: pausaPorBloqueio, detectaBloqueio: detectaBloqueio };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Limites = api;
})(typeof self !== 'undefined' ? self : this);
