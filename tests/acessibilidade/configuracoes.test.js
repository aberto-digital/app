// Configurações no celular: menu com estado e busca, explicação no botão "i", Agendamento em partes e Atendimento da IA em abas.
// Rodar: node tests/acessibilidade/configuracoes.test.js
// Abre o app num servidor local temporário; todo pedido a outro endereço é bloqueado ou simulado.
const assert = require('assert')
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const RAIZ = path.resolve(__dirname, '../..')
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' }
const servidor = http.createServer((req, res) => {
  const p = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html')
  if (!p.startsWith(RAIZ) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream' }); res.end(fs.readFileSync(p))
})
let n = 0; const falhas = [], erros = []
async function t(nome, f) { try { await f(); n++; console.log('ok -', nome) } catch (e) { falhas.push(nome); console.log('FALHOU -', nome, '\n   ', String(e.message).slice(0, 300)) } }

;(async () => {
  await new Promise((r) => servidor.listen(0, r))
  const base = 'http://localhost:' + servidor.address().port + '/index.html'
  const browser = await chromium.launch()
  async function abre(vista, logado) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => {
      const u = r.request().url()
      if (!logado || !u.includes('api.abertodigital.com')) return r.abort()
      const j = u.includes('/conhecimento') ? { itens: [{ id: 'b', tipo: 'argumento', quando: 'Achou caro', texto: 'Parcelamos', status: 'proposto' }] } : u.includes('/canais') ? { canais: [{ id: '1', tipo: 'instagram', nome: '@exemplo' }], meta: {}, pode: true } : { items: [], page: 1, totalPages: 1, totalItems: 0 }
      return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(j) })
    })
    if (logado) await ctx.addInitScript(() => localStorage.setItem('abertocore-auth-v1', JSON.stringify({ token: 'falso', id: 'u1', email: 'teste@exemplo.invalid', empresa: 'e1', papel: 'dono' })))
    const p = await ctx.newPage(); p.on('pageerror', (e) => erros.push(vista + ': ' + e.message))
    await p.goto(base + '#' + vista, { waitUntil: 'load' }); await p.waitForTimeout(logado ? 1800 : 700)
    return p
  }
  const agenda = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('abertocore-demo-v1') || '{}').agenda || {})
  try {
    await t('Menu: mostra o estado, a busca filtra e Canais abre em tela própria', async () => {
      const p = await abre('config')
      assert.match(await p.locator('[data-v=produtos] .d').innerText(), /\d+ ativos?/)
      await p.fill('#cfgQ', 'canais'); assert.strictEqual(await p.locator('.cfg-item:visible').count(), 1)
      await p.click('[data-v=canais]'); assert.strictEqual(await p.locator('#titulo').innerText(), 'Canais')
      assert.ok(await p.locator('.canal-card').count() > 3)
    })
    await t('Botão "i": abre e fecha a explicação sem mexer no interruptor', async () => {
      const p = await abre('assistente')
      const linha = p.locator('.linha-ch', { has: p.locator('#iaHum') }), i = linha.locator('.aj-i'), d = linha.locator('.d')
      const antes = await p.getAttribute('#iaHum', 'aria-checked')
      assert.ok(await d.isHidden()); await i.click(); assert.ok(await d.isVisible())
      assert.strictEqual(await i.getAttribute('aria-expanded'), 'true'); assert.strictEqual(await p.getAttribute('#iaHum', 'aria-checked'), antes)
      await i.click(); assert.ok(await d.isHidden())
    })
    await t('Aviso do que falta fazer continua à vista', async () => {
      const p = await abre('agendamento'); await p.click('[data-passo="3"]')
      assert.ok(await p.getByText('Conecte o e-mail da empresa em Canais').isVisible())
    })
    await t('Agendamento: Salvar só aparece com mudança; ligar salva na hora e só isso', async () => {
      const p = await abre('agendamento')
      assert.ok(await p.locator('#agBarra').isHidden())
      await p.click('[data-passo="3"]'); await p.fill('#agAviso', 'Chegue antes'); assert.ok(await p.locator('#agBarra').isVisible())
      await p.click('[data-passo="0"]'); await p.click('#agAtivo')
      let a = await agenda(p); assert.strictEqual(a.ativo, true); assert.ok(!a.aviso)
      await p.click('#agSalva'); a = await agenda(p); assert.strictEqual(a.aviso, 'Chegue antes'); assert.strictEqual(a.ativo, true)
      assert.ok(await p.locator('#agBarra').isHidden())
    })
    await t('Atendimento da IA com login: uma fileira de abas, sem abas repetidas', async () => {
      const p = await abre('assistente', true)
      assert.deepStrictEqual((await p.locator('.ck-uma .ck-aba').allInnerTexts()).map((x) => x.replace(/\s*\d+$/, '').trim()), ['Geral', 'Como atende', 'O que sabe', 'Instagram', 'Chatbot'])
      assert.strictEqual(await p.locator('.at-pag > .cfg-abas:visible').count(), 0)
      await p.locator('.ck-uma .ck-aba', { hasText: 'O que sabe' }).click(); assert.ok(await p.getByText('Parcelamos').isVisible())
      await p.locator('.ck-uma .ck-aba', { hasText: 'Chatbot' }).click(); assert.ok(await p.locator('[data-at=bot]').isVisible()); assert.ok(await p.locator('[data-at=geral]').isHidden())
    })
    await t('Menu com login: Canais conta os conectados quando a resposta chega', async () => {
      const p = await abre('config', true); assert.strictEqual(await p.locator('[data-v=canais] .d').innerText(), '1 conectado')
    })
    await t('Nenhum erro de script', async () => assert.deepStrictEqual(erros, []))
  } finally { await browser.close(); servidor.close() }
  console.log(n + ' ok, ' + falhas.length + ' falha(s)'); process.exit(falhas.length ? 1 : 0)
})()
