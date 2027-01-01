// Aviso do assistente que chegou com o app fechado ou suspenso entra no sino quando ele volta. Dados inventados.
// Rodar: node tests/acessibilidade/sino-em-dia.test.js
const assert = require('assert'), http = require('http'), fs = require('fs'), path = require('path')
const { chromium } = require('playwright')
const RAIZ = path.resolve(__dirname, '../..'), TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }
const servidor = http.createServer((q, r) => { const p = path.join(RAIZ, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'); if (!p.startsWith(RAIZ) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r) })
;(async () => {
  await new Promise((r) => servidor.listen(0, r))
  const base = 'http://localhost:' + servidor.address().port + '/index.html', b = await chromium.launch(), erros = [], AGORA = Date.now()
  const m = (id, min, txt) => ({ id, de: 'ia', tipo: 'aviso', txt, autor: '', contato: null, alvo: 'tela:buscaleads', ts: AGORA - min * 60000 })
  let msgs = [m('a0', 3000, 'Aviso velho, de dois dias atrás'), m('a1', 5, 'A busca "Oficinas Teste" de hoje terminou: 10 leads novos.')]
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => {
    const u = r.request().url(); if (!u.includes('api.abertodigital.com') || u.includes('/realtime')) return r.abort()
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(/\/chat(\?|$)/.test(u) ? { msgs } : { conectada: true, items: [], totalPages: 1, itens: [], canais: [], automacoes: [] }) })
  })
  await ctx.addInitScript((t) => { localStorage.setItem('abertocore-auth-v1', JSON.stringify({ token: 'falso', id: 'u1', email: 'teste@exemplo.invalid', empresa: 'e1', papel: 'dono' })); if (!localStorage.getItem('abertocore-ia-lido')) localStorage.setItem('abertocore-ia-lido', String(t)) }, AGORA - 3600000)
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => erros.push(e.message))
  const sino = () => p.evaluate(() => JSON.parse(localStorage.getItem('abertocore-notifs') || '[]').map((n) => [n.h, n.nova, n.a && n.a.v]))
  const espera = (q) => p.waitForFunction((q) => JSON.parse(localStorage.getItem('abertocore-notifs') || '[]').length === q, q)
  try {
    await p.goto(base + '#mensagens'); await espera(1)
    const l = await sino(); assert.match(l[0][0], /Oficinas Teste/); assert.deepStrictEqual(l[0].slice(1), [true, 'buscaleads']); assert.strictEqual(await p.innerText('#sinoN'), '1')
    console.log('ok - o aviso perdido entra no sino, marcado como novo; o velho não')
    await p.reload(); await p.waitForTimeout(1500); assert.strictEqual((await sino()).length, 1); console.log('ok - abrir de novo não repete')
    msgs = msgs.concat(m('a2', 0, 'Outra busca terminou.')); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await espera(2); assert.match((await sino())[0][0], /Outra busca/)
    console.log('ok - voltar ao app traz o que chegou enquanto ele estava suspenso')
    await p.evaluate((x) => window.dispatchEvent(new CustomEvent('nuvem:iachat', { detail: x })), m('a3', -0.05, 'Chegou ao vivo.')); await espera(3); assert.strictEqual(await p.locator('#aviso .clica').count(), 1)
    console.log('ok - ao vivo aparece na tela e entra uma vez no sino'); assert.deepStrictEqual(erros, [])
  } finally { await b.close(); servidor.close() }
})().catch((e) => { console.error(e); process.exit(1) })
