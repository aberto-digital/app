// Celular: aviso sai ao ser empurrado para cima, barra superior de vidro com o conteúdo por trás, e contraste do tema grafite.
// Rodar: node tests/acessibilidade/avisos-e-topo.test.js
const assert = require('assert')
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const RAIZ = path.resolve(__dirname, '../..')
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }
const servidor = http.createServer((req, res) => {
  const p = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html')
  if (!p.startsWith(RAIZ) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream' }); res.end(fs.readFileSync(p))
})
let n = 0; const falhas = [], erros = []
async function t(nome, f) { try { await f(); n++; console.log('ok -', nome) } catch (e) { falhas.push(nome); console.log('FALHOU -', nome, '\n   ', String(e.message).slice(0, 300)) } }

;(async () => {
  await new Promise((r) => servidor.listen(0, r))
  const browser = await chromium.launch()
  async function abre(vista, tema, largo) {
    const ctx = await browser.newContext(largo ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true })
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort())
    await ctx.addInitScript((x) => localStorage.setItem('abertocore-tema', x), tema || 'claro')
    const p = await ctx.newPage(); p.on('pageerror', (e) => erros.push(e.message))
    await p.goto('http://localhost:' + servidor.address().port + '/index.html#' + vista, { waitUntil: 'load' }); await p.waitForTimeout(700)
    return p
  }
  // liga o Agendamento, que mostra um aviso, e arrasta o aviso com o dedo
  async function arrasta(p, dy, passos) {
    await p.locator('#vista .chave').first().click()
    const a = p.locator('#aviso > div').last(); await a.waitFor(); await p.waitForTimeout(300)
    const r = await a.boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2, c = await p.context().newCDPSession(p)
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (let i = 1; i <= passos; i++) { await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + dy * i / passos }] }); await p.waitForTimeout(40) }
    const meio = await a.evaluate((e) => e.style.transform)
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(320)
    return meio
  }
  try {
    await t('Aviso: empurrado para cima acompanha o dedo e sai da tela', async () => {
      const p = await abre('agendamento'); assert.strictEqual(await arrasta(p, -44, 5), 'translateY(-44px)')
      assert.strictEqual(await p.locator('#aviso > div').count(), 0)
    })
    await t('Aviso: puxão curto ou para baixo volta ao lugar', async () => {
      for (const dy of [-9, 60]) {
        const p = await abre('agendamento'); await arrasta(p, dy, 5)
        assert.strictEqual(await p.locator('#aviso > div').count(), 1)
        assert.strictEqual(await p.locator('#aviso > div').evaluate((e) => e.style.transform), '')
      }
    })
    await t('Aviso: cabe na barra, deixa Voltar e sino livres, e o texto cortado abre inteiro no toque', async () => {
      const p = await abre('agendamento')
      await p.evaluate(() => { AC.aviso('Curto.'); AC.aviso('Este arquivo não pôde ser lido porque o formato não é aceito. Abra a planilha, salve de novo como CSV e tente enviar outra vez por esta mesma tela.') }); await p.waitForTimeout(350)
      const m = () => p.evaluate(() => { const q = (s) => document.querySelector(s).getBoundingClientRect(), l = [...document.querySelectorAll('#aviso > div')].map((e) => e.getBoundingClientRect()); return { topo: q('.topo').bottom, volta: q('#voltarCfg').right, sino: q('#sinoBtn').left, l: l.map((r) => ({ t: r.top, b: r.bottom, e: r.left, d: r.right })) } })
      const r = await m(); assert.strictEqual(r.l.length, 2)
      for (const a of r.l) assert.ok(a.t >= 0 && a.b <= r.topo && a.e >= r.volta && a.d <= r.sino, JSON.stringify(r))
      await p.locator('#aviso > div').last().tap(); const s = await p.locator('#aviso > div > span').last().evaluate((e) => e.scrollHeight - e.clientHeight)
      assert.ok(s <= 1 && (await m()).l[1].b > r.l[1].b)
    })
    await t('Barra superior: o conteúdo começa abaixo dela e passa por trás ao rolar', async () => {
      for (const [v, rola] of [['produtos', '#vista'], ['mensagens', '.inbox>.lista']]) {
        const p = await abre(v)
        const m = await p.evaluate((s) => {
          const topo = document.querySelector('.topo'), el = document.querySelector(s), b = topo.getBoundingClientRect().bottom
          const primeiro = [...el.querySelectorAll('input,button')].filter((e) => e.offsetParent)[0].getBoundingClientRect().top
          return { b, primeiro, rolaDesde: el.getBoundingClientRect().top, fundo: getComputedStyle(topo).backgroundColor, vidro: getComputedStyle(topo).backdropFilter }
        }, rola)
        assert.ok(m.primeiro >= m.b, v + ': conteúdo coberto'); assert.strictEqual(m.rolaDesde, 0)
        assert.match(m.fundo, /rgba\(.*0\.\d+\)/); assert.match(m.vidro, /blur/)
      }
    })
    await t('Barra superior no celular: AbertoCore no meio, página embaixo, Voltar à esquerda e sino à direita', async () => {
      const p = await abre('produtos')
      const m = await p.evaluate(() => { const q = (s) => document.querySelector(s).getBoundingClientRect(), g = q('.tit-marca'), h = q('#titulo'); return { meio: (g.left + g.right) / 2, meioH: (h.left + h.right) / 2, tela: innerWidth / 2, embaixo: h.top >= g.bottom, volta: q('#voltarCfg').right <= g.left, sino: q('#sinoBtn').left >= g.right, pagina: document.querySelector('#titulo').textContent } })
      assert.ok(Math.abs(m.meio - m.tela) <= 1 && Math.abs(m.meioH - m.tela) <= 1 && m.embaixo && m.volta && m.sino, JSON.stringify(m)); assert.strictEqual(m.pagina, 'Produtos')
    })
    await t('Conversas: lead da busca mostra "encontrado automaticamente" com a data inteira, também nos antigos', async () => {
      const p = await abre('mensagens')
      await p.evaluate(() => { const c = AC.S().contatos.find((x) => x.status !== 'finalizado'); c.msgs = [{ de: 'sis', txt: 'Lead trazido pela busca de leads em 31/12/2026 (fonte: Google Maps (servidor)). Nenhuma mensagem foi enviada.', ts: Date.now() }]; AC.abreContato(c.id) })
      await p.waitForTimeout(300)
      assert.strictEqual(await p.locator('.nota-sis').first().innerText(), 'Lead encontrado automaticamente em 31/12/2026')
      await p.evaluate(() => { document.querySelector('#inbox').classList.remove('mostra-conv') }); await p.waitForTimeout(200)
      const l = await p.locator('.item .ult', { hasText: 'encontrado automaticamente' }).first().evaluate((e) => ({ t: e.textContent, corta: e.scrollWidth > e.clientWidth }))
      assert.deepStrictEqual(l, { t: 'Lead encontrado automaticamente em 31/12/2026', corta: false })
    })
    await t('Conversas: a faixa do grupo para logo abaixo da barra', async () => {
      const p = await abre('mensagens'); await p.evaluate(() => { document.querySelector('.inbox>.lista').scrollTop = 175 }); await p.waitForTimeout(200)
      const d = await p.evaluate(() => document.querySelector('.faixa-fix.on .div-lista').getBoundingClientRect().top - document.querySelector('.topo').getBoundingClientRect().bottom)
      assert.ok(Math.abs(d) <= 1, 'distância ' + d)
    })
    await t('Tema grafite: textos com contraste de 4,5 ou mais e fundo sem tom azul', async () => {
      const p = await abre('mensagens', 'escuro', true)
      const v = await p.evaluate(() => { const s = getComputedStyle(document.documentElement), o = {}; for (const k of ['papel', 'branco', 'sup2', 'texto', 'sec', 'muted', 'ceu-t']) o[k] = s.getPropertyValue('--' + k).trim(); return o })
      const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16))
      const lum = (h) => { const c = rgb(h).map((x) => x / 255).map((x) => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
      for (const f of ['papel', 'branco', 'sup2']) {
        const c = rgb(v[f]); assert.ok(Math.max(...c) - Math.min(...c) <= 8, f + ' puxa para uma cor')
        for (const x of ['texto', 'sec', 'muted', 'ceu-t']) { const r = (lum(v[x]) + 0.05) / (lum(v[f]) + 0.05); assert.ok(r >= 4.5, x + ' em ' + f + ': ' + r.toFixed(2)) }
      }
    })
    await t('Nenhum erro de página', async () => assert.deepStrictEqual(erros, []))
  } finally { await browser.close(); servidor.close() }
  console.log(n + ' ok, ' + falhas.length + ' falha(s)')
  process.exit(falhas.length ? 1 : 0)
})()
