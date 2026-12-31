// Observação do atendimento no celular (Atendimento da IA > Como atende), com servidor simulado. Dados inventados.
// Rodar: node tests/observacao/tela.test.js  (FOTOS=/pasta grava as telas)
const assert = require('assert'), http = require('http'), fs = require('fs'), path = require('path')
const { chromium } = require('playwright')
const RAIZ = path.resolve(__dirname, '../..'), TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' }
const servidor = http.createServer((q, r) => { const p = path.join(RAIZ, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'); if (!p.startsWith(RAIZ) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)) })
;(async () => {
  await new Promise((r) => servidor.listen(0, r))
  const base = 'http://localhost:' + servidor.address().port + '/index.html', b = await chromium.launch()
  let obs = null, posts = []; const erros = []
  let itens = [{ id: 'c1', tipo: 'afirmacao', status: 'proposto', texto: 'A sessão custa R$ 200', condicao: 'A equipe disse valores diferentes: 200 e 250', origem: 'Confirmar: 2026-12-31 · 2 conversas', pode_usar: true }]
  const viva = (x) => Object.assign({ estado: 'ativa', dias: 15, dia: 1, faltam: 15, conversas: 0, minimo: 30, poucas: true, sug: {}, lendo: false, nunca: 'milagre em 7 dias' }, x)
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: process.env.FOTOS ? 2 : 1 })
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => {
    const u = r.request().url(), m = r.request().method()
    if (!u.includes('api.abertodigital.com')) return r.abort()
    let j = { conectada: true, items: [], totalPages: 1, itens: [], msgs: [], canais: [], automacoes: [] }
    const c = m === 'POST' ? r.request().postDataJSON() : null
    if (u.includes('/observacao')) {
      if (c) { posts.push(c); obs = c.acao === 'comecar' ? viva({ dias: c.dias }) : c.acao === 'ler' ? viva({ lendo: true }) : c.acao === 'continuar' ? viva({ dias: 22, dia: 16 }) : Object.assign({}, obs, { estado: 'encerrada' }) }
      j = { obs }
    } else if (u.includes('/conhecimento')) { if (c) { posts.push(c); itens = itens.map((i) => i.id === c.id ? Object.assign({}, i, c, { origem: 'Observação' }) : i) } j = { itens } }
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(j) })
  })
  await ctx.addInitScript(() => localStorage.setItem('abertocore-auth-v1', JSON.stringify({ token: 'falso', id: 'u1', email: 'teste@exemplo.invalid', empresa: 'e1', papel: 'dono' })))
  const p = await ctx.newPage(); p.setDefaultTimeout(5000); p.on('pageerror', (e) => erros.push(e.message)); p.on('dialog', (d) => d.accept())
  const foto = (n) => process.env.FOTOS ? p.screenshot({ path: path.join(process.env.FOTOS, n + '.png') }) : null
  const cabe = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mais largo que a tela')
  const abre = async (aba) => { await p.goto(base + '#assistente'); await p.reload(); await p.waitForSelector('.ck-aba'); await p.click('.ck-aba:has-text("' + aba + '")') }
  try {
    await abre('Como atende'); await foto('1-convite'); await p.click('#obsAbre')
    await p.click('#obsComeca'); assert.strictEqual(posts.length, 0, 'sem o que mais importa não começa')
    await p.fill('#obsFoco', 'capricho'); await p.fill('#obsNunca', 'milagre em 7 dias'); await foto('2-perguntas'); await cabe()
    await p.click('#obsComeca'); await p.waitForSelector('.obs-on')
    assert.deepStrictEqual(posts.pop(), { acao: 'comecar', foco: 'capricho', nunca: 'milagre em 7 dias', trato: '', dias: 15 })
    assert.match(await p.innerText('.obs-on'), /dia 1 de 15[\s\S]*não responde os clientes/)
    console.log('ok - começa com 3 perguntas e 15 dias')
    await p.click('#obsLer'); await p.waitForSelector('#obsLer[disabled]'); assert.strictEqual(posts.pop().acao, 'ler')
    obs = viva({ dia: 6, conversas: 24, sug: { afirmacao: 4, argumento: 3 } }); await abre('Como atende'); await foto('3-andamento'); await cabe()
    await p.click('.ck-aba:has-text("O que sabe")'); assert.strictEqual(await p.locator('.obs-on').count(), 1); assert.strictEqual(await p.locator('#obsFim').count(), 0)
    console.log('ok - acompanha os dias e pede leitura')
    assert.strictEqual(await p.locator('[data-st=ativo][data-id=c1]').count(), 0); await foto('4-valores')
    await p.click('[data-ed=c1]'); await p.fill('#ckT', 'A sessão custa R$ 250'); await foto('5-escolher'); await p.click('#ckSalva'); await p.waitForFunction(() => !document.querySelector('#ckForm'))
    const [salvou, aprovou] = posts.splice(0); assert.strictEqual(salvou.condicao, ''); assert.strictEqual(salvou.texto, 'A sessão custa R$ 250'); assert.deepStrictEqual(aprovou, { id: 'c1', status: 'ativo' })
    console.log('ok - valores diferentes: o dono escreve o certo e salvar aprova')
    obs = viva({ estado: 'terminou', dia: 15, conversas: 41, poucas: false, sug: { afirmacao: 9, argumento: 6 }, resumo: { aprendeu: 'A equipe acolhe antes de falar de preço.', falta: ['Quais formas de pagamento você aceita?'] } })
    await abre('Como atende'); await foto('6-fim'); await cabe(); await p.click('#obsMais'); await p.waitForSelector('#obsLer'); assert.strictEqual(posts.pop().acao, 'continuar')
    obs = viva({ estado: 'terminou', poucas: false }); await abre('Como atende'); await p.click('#obsLiga'); await p.waitForSelector('#obsAbre'); assert.strictEqual(posts.pop().acao, 'encerrar')
    const ia = await p.evaluate(() => JSON.parse(localStorage.getItem('abertocore-demo-v1')).ia); assert.strictEqual(ia.ativo, true); assert.match(ia.nunca, /milagre em 7 dias/)
    console.log('ok - no fim: observa mais 7 dias ou liga a IA com o que nunca prometer')
    assert.deepStrictEqual(erros, [])
  } catch (e) { console.log('FALHOU -', e.message); process.exitCode = 1 } finally { await b.close(); servidor.close() }
})()
