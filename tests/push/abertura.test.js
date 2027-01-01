// O que o app abre ao tocar numa notificação (aparelho) ou no sino: conversa, mensagem, assistente, leads, agenda.
// Rodar: node tests/push/abertura.test.js   (servidor de mentira; nenhum pedido sai da máquina)
const assert = require('assert'), http = require('http'), fs = require('fs'), path = require('path')
const { chromium } = require('playwright')
const RAIZ = path.resolve(__dirname, '../..'), TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }
const servidor = http.createServer((req, res) => {
  const p = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html')
  if (!p.startsWith(RAIZ) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream' }); res.end(fs.readFileSync(p))
})
let n = 0; const falhas = [], erros = [], AGORA = Date.now()
const hojeMais = (d) => new Date(Date.now() - 3 * 36e5 + d * 864e5).toISOString().slice(0, 10)
function dados() {
  const ct = (id, nome, mais) => ({ id: 'c' + id, empresa: 'e1', local_id: id, dados: Object.assign({ id, nome, tipo: 'Lead', etapa: 'Novo contato', status: 'entrada', canal: 'WhatsApp', tel: '1199999' + String(1000 + id), valor: 0, naoLidas: 0, msgs: [{ de: 'cli', txt: 'Oi, sou ' + nome, ts: AGORA - id * 6e5 }] }, mais) })
  const c = []; for (let i = 1; i <= 45; i++) c.push(ct(i, 'Contato ' + i))
  const longa = []; for (let i = 0; i < 40; i++) longa.push({ de: i % 2 ? 'eq' : 'cli', txt: 'Mensagem número ' + i, ts: AGORA - 9e6 + i * 1000 })
  c[4].dados.msgs = longa; c[4].dados.nome = 'Marina Alves'
  for (let i = 50; i < 53; i++) c.push(ct(i, 'Lead ' + i, { status: 'prospeccao', origem: 'Busca de leads', criadoTs: AGORA, lead: { rodada: '2027-01-01-p1-1' }, msgs: [] }))
  return { contatos: c, eventos: [{ id: 'ev9', empresa: 'e1', local_id: 9, dados: { id: 9, contato: 5, data: hojeMais(1), hora: '10:00', tipo: 'Visita', titulo: 'Reunião', status: 'confirmado' } }],
    chat: [{ id: 'm1', de: 'ia', tipo: 'aviso', txt: 'Primeiro aviso', autor: '', ts: AGORA - 5e6 }, { id: 'm2', de: 'ia', tipo: 'aviso', txt: 'Uma coisa qualquer', autor: '', ts: AGORA - 4e6 }] }
}
async function main() {
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok))
  const base = 'http://127.0.0.1:' + servidor.address().port + '/index.html', b = await chromium.launch()
  async function cena(nome, movel, f, o) {
    o = o || {}
    const c = await b.newContext(movel ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' } : { viewport: { width: 1360, height: 850 }, serviceWorkers: 'block' }), db = dados(), pedidos = []
    if (o.prepara) o.prepara(db)
    await c.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
      const u = new URL(r.request().url()), m = u.pathname.match(/collections\/(\w+)\/records(\/.+)?$/); pedidos.push(u.pathname)
      const j = m ? (m[2] ? (m[1] === 'empresas' ? { id: 'e1', nome: 'Teste', perfil: { catalogo: false } } : { id: 'x' }) : { items: db[m[1]] || [], page: 1, totalPages: 1 }) : /\/ia\/chat$/.test(u.pathname) ? { msgs: db.chat } : /abertocore\/ia$/.test(u.pathname) ? { conectada: true, uso: { chamadas: 90 }, franquia: 100 } : {}
      return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(j) })
    })
    await c.addInitScript(() => localStorage.setItem('abertocore-auth-v1', JSON.stringify({ token: 'f', id: 'u1', email: 't@e.invalid', empresa: 'e1', papel: 'dono' })))
    const p = await c.newPage(); p.on('pageerror', (e) => erros.push(nome + ': ' + e.message))
    const abre = (alvo) => p.goto(base + (alvo ? '#ir=' + encodeURIComponent(JSON.stringify({ alvo, q: Date.now() })) : ''))
    const quer = (ex, arg) => p.waitForFunction(ex, arg, { timeout: 15000 })
    const toca = (alvo) => p.evaluate((a) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { abertocoreNotif: true, alvo: a, q: Date.now() } })), alvo)
    const aberta = (nm) => quer((x) => { const e = document.querySelector('#conversa .conv-topo .nm'); return e && e.textContent === x && (innerWidth > 760 || document.querySelector('#inbox').classList.contains('mostra-conv')) }, nm)
    const assenta = async () => { await p.waitForTimeout(2500) }
    try { await f({ p, abre, quer, toca, aberta, db, assenta, pedidos }); n++; console.log('ok -', nome) } catch (e) { falhas.push(nome); console.log('FALHOU -', nome, '\n   ', String(e.message).slice(0, 300)) }
    await c.close()
  }
  const acesa = (sel) => (s) => { const e = document.querySelector(s); return e && e.classList.contains('dq') && e.getBoundingClientRect().height > 0 }
  const testes = []
  for (const movel of [true, false]) {
    const ap = movel ? 'celular' : 'computador', T = (nome, f, o) => testes.push(() => cena(ap + ': ' + nome, movel, f, o))
    T('app fechado, primeira vez no aparelho (recarrega sozinho): abre a conversa com a mensagem acesa', async ({ p, abre, quer, aberta, assenta }) => {
      await abre({ c: 5, m: AGORA - 9e6 + 38000 }); await aberta('Marina Alves')
      await quer(acesa(), '#fio .msg[data-t="' + (AGORA - 9e6 + 38000) + '"]')
      if (!movel) await quer(acesa(), '#itens .item[data-id="5"]')
      await assenta(); await aberta('Marina Alves'); assert.strictEqual(new URL(p.url()).hash, '#mensagens')
    })
    T('app aberto em outra tela: vai à conversa, e mensagem antiga rola até aparecer', async ({ p, abre, quer, toca, aberta, assenta }) => {
      await abre(); await assenta(); await p.evaluate(() => AC.vai('agenda')); await toca({ c: 5, m: AGORA - 9e6 }); await aberta('Marina Alves')
      await quer((t) => { const e = document.querySelector('#fio .msg[data-t="' + t + '"]'), f = document.querySelector('#fio'); if (!e) return false; const r = e.getBoundingClientRect(), q = f.getBoundingClientRect(); return r.top >= q.top - 2 && r.bottom <= q.bottom && e.classList.contains('dq') }, AGORA - 9e6)
    })
    T('contato que ainda não chegou ao aparelho: espera e abre', async ({ p, abre, toca, aberta, db, assenta }) => {
      await abre(); await assenta()
      const novo = JSON.parse(JSON.stringify(db.contatos[0])); novo.id = 'c99'; novo.local_id = novo.dados.id = 99; novo.dados.nome = 'Gente Nova'; novo.dados.tel = '11888887777'; db.contatos.push(novo)
      await toca({ c: 99, m: novo.dados.msgs[0].ts }); await aberta('Gente Nova')
    })
    T('mensagem que chega depois da conversa: aparece acesa', async ({ p, abre, quer, toca, aberta, db, assenta }) => {
      await abre(); await assenta(); const ts = Date.now(); db.contatos[1].dados.msgs.push({ de: 'cli', txt: 'Acabei de escrever', ts }); db.contatos[1].dados.naoLidas = 1
      await toca({ c: 2, m: ts }); await aberta('Contato 2'); await quer(acesa(), '#fio .msg[data-t="' + ts + '"]')
      await quer(() => !AC.contato(2).naoLidas)
    })
    T('conversa já aberta: o texto digitado continua', async ({ p, abre, quer, toca, aberta, assenta }) => {
      await abre({ c: 3 }); await aberta('Contato 3'); await assenta(); await p.fill('#texto', 'rascunho'); await toca({ c: 3 }); await quer(acesa(), '#fio .msg.cli'); assert.strictEqual(await p.inputValue('#texto'), 'rascunho')
    })
    T('aviso do assistente: abre na mensagem; com contato, abre a conversa', async ({ p, abre, quer, toca, aberta, assenta }) => {
      await abre({ ia: 'm1', t: 'Primeiro aviso', ts: 1 }); await quer(() => { const e = document.querySelector('#fio [data-m="m1"]'); return e && e.classList.contains('achou') }); await assenta()
      assert.ok(await p.evaluate(() => document.querySelector('#conversa').dataset.c === 'ia' && (innerWidth > 760 || document.querySelector('#inbox').classList.contains('mostra-conv'))))
      await toca({ ia: 'm2', c: 4, t: 'Contato 4 mandou mensagem há 3 horas', ts: 1 }); await aberta('Contato 4')
    })
    T('leads, compromisso, uso da IA', async ({ p, abre, quer, toca, assenta }) => {
      await abre({ l: '2027-01-01-p1-1' }); await assenta(); await quer(() => document.querySelectorAll('.pane[data-pane="prospeccao"] .item').length === 3)
      await toca({ e: 9 }); await quer(() => { const e = document.querySelector('#vista .ev[data-evid="9"]'); return e && e.classList.contains('achou') })
      await toca({ v: 'assistente', s: 'uso' }); await quer(() => { const e = document.querySelector('#usoIA > *'); return e && e.classList.contains('achou') })
    })
    T('clique guardado pelo service worker (app estava suspenso) abre uma vez só', async ({ p, abre, quer, aberta, assenta }) => {
      await abre(); await assenta()
      await p.evaluate(async () => { const c = await caches.open('abertocore-notif'); await c.put('__clique', new Response(JSON.stringify({ alvo: { c: 6 }, q: Date.now() }))); document.dispatchEvent(new Event('visibilitychange')) })
      await aberta('Contato 6'); assert.ok(!(await p.evaluate(async () => (await caches.open('abertocore-notif')).match('__clique'))))
    })
    T('toque da pessoa depois de abrir: a recarga não volta à notificação', async ({ p, abre, aberta, assenta }) => {
      await abre({ c: 5 }); await aberta('Marina Alves'); await assenta(); await p.click(movel ? '#voltar' : '#sinoBtn'); assert.strictEqual(await p.evaluate(() => sessionStorage.getItem('abertocore-ir')), null)
    })
    T('sino: nova mensagem abre a conversa com o contato aceso', async ({ p, abre, quer, aberta, assenta }) => {
      await abre(); await assenta(); await p.evaluate(() => { dispatchEvent(new CustomEvent('nuvem:atualizado', { detail: { novas: 1, nome: 'Contato 40', id: 40, canal: 'WhatsApp' } })); AC.vai('funil') })
      await p.click('#sinoBtn'); await p.click('#sinoLista .sino-it'); await aberta('Contato 40'); await quer(acesa(), movel ? '#fio .msg.cli' : '#itens .item[data-id="40"]')
    })
    T('contato que não existe mais: avisa', async ({ p, abre, quer, assenta, toca }) => {
      await abre(); await assenta(); await toca({ c: 777 }); await p.waitForFunction(() => /não existe mais/.test(document.querySelector('#aviso').textContent), null, { timeout: 25000 })
    })
  }
  // três de cada vez
  await Promise.all([0, 1, 2].map(async () => { while (testes.length) await testes.shift()() }))
  await b.close(); servidor.close()
  if (erros.length) console.log('erros de página:', [...new Set(erros)])
  console.log(n + ' ok, ' + falhas.length + ' falharam'); process.exit(falhas.length || erros.length ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
