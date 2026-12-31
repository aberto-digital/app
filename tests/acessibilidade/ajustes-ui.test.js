// Ajustes de UI/UX da revisão de 30/12/2026: janela Entrar, foco da busca, contraste e aviso no celular.
// Rodar: node tests/acessibilidade/ajustes-ui.test.js
// Abre o app em modo demonstração num servidor local temporário; todo pedido a outro endereço é bloqueado.
const assert = require('assert')
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const RAIZ = path.resolve(__dirname, '../..')
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/json' }
const servidor = http.createServer((req, res) => {
  const p = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html')
  if (!p.startsWith(RAIZ) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream' }); res.end(fs.readFileSync(p))
})

const lum = (hex) => { const c = hex.replace('#', ''); const v = [0, 2, 4].map((i) => parseInt(c.substr(i, 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] }
const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const rgbHex = (s) => '#' + (s.match(/\d+/g) || []).slice(0, 3).map((n) => (+n).toString(16).padStart(2, '0')).join('')

let n = 0; const falhas = []
async function t(nome, f) { try { await f(); n++; console.log('ok -', nome) } catch (e) { falhas.push(nome); console.log('FALHOU -', nome, '\n   ', String(e.message).split('\n')[0].slice(0, 200)) } }

async function abre(browser, url, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 600, isMobile: w < 600 })
  await ctx.route('**/*', (r) => (/^http:\/\/localhost:/.test(r.request().url()) ? r.continue() : r.abort()))
  const page = await ctx.newPage()
  await page.goto(url, { waitUntil: 'load' }); await page.waitForTimeout(600)
  return { ctx, page }
}
const ativo = (page) => page.evaluate(() => { const a = document.activeElement; return a.id || a.tagName + ':' + (a.innerText || '').trim().slice(0, 20) })

;(async () => {
  await new Promise((r) => servidor.listen(0, r))
  const base = 'http://localhost:' + servidor.address().port + '/index.html'
  const browser = await chromium.launch()
  try {
    const cel = await abre(browser, base + '#mensagens', 390, 844)
    const p = cel.page

    await t('Entrar: a janela se anuncia como diálogo modal com nome', async () => {
      await p.getByRole('button', { name: /^Entrar$/ }).first().click(); await p.waitForTimeout(300)
      const d = await p.evaluate(() => { const c = document.querySelector('.nv-caixa'); const id = c && c.getAttribute('aria-labelledby'); return { role: c && c.getAttribute('role'), modal: c && c.getAttribute('aria-modal'), nome: id && document.getElementById(id) && document.getElementById(id).innerText } })
      assert.deepStrictEqual(d, { role: 'dialog', modal: 'true', nome: 'Entrar no AbertoCore' })
    })
    await t('Entrar: o foco começa no e-mail e o Tab não sai da janela', async () => {
      assert.strictEqual(await ativo(p), 'nv-email')
      const vistos = []
      for (let i = 0; i < 8; i++) { await p.keyboard.press('Tab'); vistos.push(await p.evaluate(() => !!document.activeElement.closest('.nv-fundo'))) }
      assert.ok(vistos.every(Boolean), 'o foco saiu da janela: ' + vistos.join(','))
      for (let i = 0; i < 3; i++) { await p.keyboard.press('Shift+Tab'); assert.ok(await p.evaluate(() => !!document.activeElement.closest('.nv-fundo'))) }
    })
    await t('Entrar: o erro é anunciado e o foco volta ao campo de senha', async () => {
      await p.fill('#nv-email', 'teste@exemplo.invalid'); await p.fill('#nv-senha', 'x')
      await p.keyboard.press('Enter'); await p.waitForFunction(() => document.querySelector('#nv-erro') && document.querySelector('#nv-erro').innerText.length > 0, null, { timeout: 8000 })
      assert.strictEqual(await p.getAttribute('#nv-erro', 'role'), 'alert')
      await p.waitForTimeout(200)
      assert.strictEqual(await ativo(p), 'nv-senha')
    })
    await t('Entrar: Esc fecha a janela e o foco volta ao botão que a abriu', async () => {
      await p.keyboard.press('Escape'); await p.waitForTimeout(250)
      assert.strictEqual(await p.locator('.nv-fundo').count(), 0)
      assert.strictEqual(await p.evaluate(() => document.activeElement.innerText.trim()), 'Entrar')
    })
    await t('Entrar: o Cancelar também devolve o foco', async () => {
      await p.getByRole('button', { name: /^Entrar$/ }).first().click(); await p.waitForTimeout(200)
      await p.click('#nv-cancela'); await p.waitForTimeout(200)
      assert.strictEqual(await p.locator('.nv-fundo').count(), 0)
      assert.strictEqual(await p.evaluate(() => document.activeElement.innerText.trim()), 'Entrar')
    })

    await t('aviso de mensagem no celular cabe na barra superior e não cobre Voltar nem Notificações', async () => {
      await p.evaluate(() => { const d = document.createElement('div'); d.className = 'clica'; d.textContent = 'Nova mensagem de Teste'; document.querySelector('#aviso').appendChild(d) })
      await p.waitForTimeout(450) // espera a animação de entrada terminar
      const r = await p.evaluate(() => { const q = (s) => document.querySelector(s).getBoundingClientRect(); const a = q('#aviso .clica'); return { baixo: a.bottom, topo: q('.topo').bottom, esq: a.left, dir: a.right, marca: q('#iaTopo svg').right, sino: q('#sinoBtn').left } })
      assert.ok(r.baixo <= r.topo && r.esq >= r.marca && r.dir <= r.sino, JSON.stringify(r))
    })
    await cel.ctx.close()

    const desk = await abre(browser, base + '#mensagens', 1440, 900)
    const d = desk.page
    await t('busca de Conversas mostra o foco', async () => {
      const antes = await d.evaluate(() => { const b = document.querySelector('.lista .busca'); const c = getComputedStyle(b); return c.boxShadow + '|' + c.outlineStyle + '|' + c.borderColor })
      await d.locator('#busca').focus(); await d.waitForTimeout(250)
      const depois = await d.evaluate(() => { const b = document.querySelector('.lista .busca'); const c = getComputedStyle(b); return { s: c.boxShadow + '|' + c.outlineStyle + '|' + c.borderColor, anel: (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) || c.boxShadow !== 'none' } })
      assert.notStrictEqual(depois.s, antes, 'nada mudou com o foco')
      assert.ok(depois.anel, 'sem anel visível')
    })
    await t('o cinza dos textos pequenos passa de 4,5 para 1 no branco e no fundo do app', async () => {
      const m = await d.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--muted').trim())
      assert.ok(contraste(m, '#FFFFFF') >= 4.5, '--muted ' + m + ' no branco: ' + contraste(m, '#FFFFFF').toFixed(2))
      assert.ok(contraste(m, '#F6F7F9') >= 4.5, '--muted ' + m + ' no papel: ' + contraste(m, '#F6F7F9').toFixed(2))
    })
    await t('o verde de "sobre os 30 dias anteriores" passa de 4,5 para 1', async () => {
      const cor = await d.evaluate(() => { const k = document.createElement('div'); k.className = 'kpi'; k.innerHTML = '<span class="s up">+16%</span>'; document.body.appendChild(k); const c = getComputedStyle(k.querySelector('.s')).color; k.remove(); return c })
      assert.ok(contraste(rgbHex(cor), '#FFFFFF') >= 4.5, cor + ': ' + contraste(rgbHex(cor), '#FFFFFF').toFixed(2))
    })
    await desk.ctx.close()
  } finally {
    await browser.close(); servidor.close()
  }
  console.log(n + ' testes passaram, ' + falhas.length + ' falharam')
  if (falhas.length) process.exit(1)
})().catch((e) => { console.error('FALHOU:', e.message); servidor.close(); process.exit(1) })
