// Lista no fim na página Leads, no celular, com servidor simulado. Dados inventados.
// Rodar: node tests/busca-leads/tela.test.js  (FOTOS=/pasta grava as telas)
const assert = require('assert'), http = require('http'), fs = require('fs'), path = require('path')
const { chromium } = require('playwright')
const RAIZ = path.resolve(__dirname, '../..'), TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }
const servidor = http.createServer((q, r) => { const p = path.join(RAIZ, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'); if (!p.startsWith(RAIZ) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r) })
;(async () => {
  await new Promise((r) => servidor.listen(0, r))
  const base = 'http://localhost:' + servidor.address().port + '/index.html', b = await chromium.launch(), posts = [], erros = []
  const perfil = { ramos: ['Estética'], cidades: ['Cidade Teste'], filtros: { temInsta: true }, meta: 30, recorr: { tipo: 'diaria', hora: 7 }, fontes: { servidor: true, instagram: true, navegador: false, places: false } }
  let lista = { estado: 'acabou', cidades: ['Cidade Vizinha', 'Outra Cidade'], ramos: ['Manicure'] }, estado = 'concluida'
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark', deviceScaleFactor: process.env.FOTOS ? 2 : 1 })
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => {
    const u = r.request().url(), c = r.request().method() === 'POST' ? r.request().postDataJSON() : null
    if (!u.includes('api.abertodigital.com')) return r.abort()
    let j = { conectada: true, items: [], totalPages: 1, itens: [], msgs: [], canais: [], automacoes: [] }
    if (u.includes('/busca')) {
      if (c) { posts.push([u.split('/busca')[1], c]); if (/perfil$/.test(u)) { perfil.cidades = c.perfil.cidades; lista = null } if (/rodar$/.test(u)) estado = 'em_andamento'; j = { ok: true, tarefa: true, servidor: true } }
      else if (/estado$/.test(u)) j = { extensoes: [], tarefas: [{ id: 't', perfil_id: 'p1', dia: '2027-01-01', estado, onde: 'servidor', por: { servidor: { novos: 0, lidos: 0 } }, alvo: 30, motivo: 'Todos os negócios encontrados para esta busca já foram lidos.' }], totais: null }
      else if (/busca$/.test(u)) j = { plus: true, agencia: false, servidor: { chave: true }, teto: 600, usado: 40, perfis: [{ id: 'p1', nome: 'Estética Teste', perfil, ativo: true, modo: 'auto', stats: {}, lista }], lotes: [], rodando: [], dia: '2027-01-01' }
    }
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(j) })
  })
  await ctx.addInitScript(() => localStorage.setItem('abertocore-auth-v1', JSON.stringify({ token: 'falso', id: 'u1', email: 'teste@exemplo.invalid', empresa: 'e1', papel: 'dono' })))
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => erros.push(e.message))
  try {
    await p.goto(base + '#buscaleads'); await p.reload(); await p.waitForSelector('.bl-fim')
    const t = await p.innerText('.bl-lista'); assert.match(t, /Nenhum lead novo hoje\. Todos os negócios/); assert.match(t, /A lista desta busca acabou/)
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mais largo que a tela')
    if (process.env.FOTOS) { await p.locator('.bl-sp').scrollIntoViewIfNeeded(); await p.locator('.bl-sp').screenshot({ path: path.join(process.env.FOTOS, 'lista-acabou.png') }) }
    console.log('ok - mostra o motivo e as sugestões')
    await p.click('[data-valor="Cidade Vizinha"]'); await p.waitForSelector('.bl-fim', { state: 'detached' })
    assert.deepStrictEqual(posts.map((x) => x[0]), ['/perfil', '/rodar']); assert.deepStrictEqual(posts[0][1].perfil.cidades, ['Cidade Teste', 'Cidade Vizinha']); assert.strictEqual(posts[0][1].modo, 'auto')
    console.log('ok - um toque inclui a cidade e roda'); assert.deepStrictEqual(erros, [])
  } finally { await b.close(); servidor.close() }
})().catch((e) => { console.error(e); process.exit(1) })
