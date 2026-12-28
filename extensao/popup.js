/* AbertoCore: janela da extensão: conectar com o código do app, ver o estado e desconectar. */
var AVISO_VERSAO = '1';
var AVISO = '<b>Leia antes de usar.</b> Esta extensão lê páginas do Google e do Instagram com a sua conta, no seu navegador. O Google e o Instagram (Meta) proíbem coleta automatizada nos termos de uso e podem pedir verificação, limitar ou bloquear temporariamente a sua conta ou o seu IP e, em casos graves, suspendê-la. Para reduzir o risco, a extensão trabalha devagar, tem teto diário baixo e para sozinha ao ver qualquer aviso. Mesmo assim o risco existe e é seu: use uma conta que você aceite ter limitada, não tente aumentar os limites por fora e pare ao primeiro aviso da plataforma. A abertodigital não se responsabiliza por bloqueios. A extensão só lê: não envia mensagens, não segue nem curte nada, e você aprova cada lead antes de ele entrar na Prospecção.';
var API = 'https://api.abertodigital.com/api/abertocore/busca/extensao';
var raiz = document.getElementById('raiz');
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

async function desenha(msg, cls, manter) {
  var s = await chrome.storage.local.get(['token', 'contadores', 'ultima', 'pausas']);
  if (!s.token) {
    raiz.innerHTML = '<h1>Conectar ao AbertoCore</h1><div class="aviso">' + AVISO + '</div>' +
      '<label><input type="checkbox" id="aceite"> Li e aceito o aviso acima.</label>' +
      '<label>Código do app (Buscar leads, "Conectar extensão")<input type="text" id="codigo" maxlength="12" autocomplete="off"></label>' +
      '<button class="pri" id="liga">Conectar</button><p class="' + (cls || 'erro') + '" id="msg">' + esc(msg || '') + '</p>';
    document.getElementById('liga').onclick = parear;
    if (manter) { document.getElementById('codigo').value = manter.codigo; document.getElementById('aceite').checked = manter.aceite; } // erro não apaga o que a pessoa digitou
    return;
  }
  var c = Limites.atualiza(s.contadores), T = Limites.TETO_DIA, u = s.ultima;
  var pausadas = Object.keys(s.pausas || {}).filter(function (k) { return Limites.fontePausada(s.pausas, k); });
  raiz.innerHTML = '<h1>Conectada ao AbertoCore</h1><p class="mut">Hoje (teto diário):</p><div class="n"><div><b>' + (c.n.maps || 0) + '/' + T.maps + '</b><span>Maps</span></div><div><b>' + (c.n.google || 0) + '/' + T.google + '</b><span>Google</span></div><div><b>' + (c.n.instagram || 0) + '/' + T.instagram + '</b><span>Instagram</span></div></div>' +
    (pausadas.length ? '<p class="erro">Em pausa por 24 h após um aviso da plataforma: ' + esc(pausadas.join(', ')) + '.</p>' : '') +
    (u ? '<p class="' + (u.ok ? 'ok' : 'erro') + '">Última tarefa: ' + (u.ok ? u.n + ' perfil(is) lido(s) e enviado(s) ao AbertoCore.' + (u.continua && Date.parse(u.continua) > Date.now() ? ' Continua sozinha às ' + new Date(u.continua).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '.' : '') : esc((u.erro && u.erro.msg) || 'falhou.')) + '</p>' : '<p class="mut">Nenhuma tarefa ainda. Elas chegam sozinhas, com o Chrome aberto.</p>') +
    '<button id="agora">Buscar tarefa agora</button> <button id="sai">Desconectar</button><p class="' + (cls || 'ok') + '">' + esc(msg || '') + '</p>';
  document.getElementById('agora').onclick = function () { this.disabled = true; chrome.runtime.sendMessage({ tipo: 'tick' }, function () { desenha('Verificado.'); }); };
  document.getElementById('sai').onclick = async function () { await chrome.storage.local.clear(); desenha('Desconectada.', 'ok'); };
}
async function parear() {
  var codigo = document.getElementById('codigo').value.trim(), aceite = document.getElementById('aceite').checked, manter = { codigo: codigo, aceite: aceite };
  if (!aceite) return desenha('Marque que leu e aceita o aviso.', 'erro', manter);
  if (!codigo) return desenha('Cole o código que o app mostrou.', 'erro', manter);
  try {
    var r = await fetch(API + '/parear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: codigo, nome: 'Chrome', aceite: { versao: AVISO_VERSAO } }) });
    var j = await r.json();
    if (!r.ok) throw new Error(j.message || 'Não deu certo.');
    await chrome.storage.local.set({ token: j.token });
    desenha('Conectada. As tarefas chegam sozinhas.', 'ok');
  } catch (e) { desenha(String(e.message || e), 'erro', manter); }
}
desenha();
