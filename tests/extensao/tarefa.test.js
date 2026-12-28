// Teste de ponta a ponta da extensão carregada no Chrome, com Google Maps, Google e servidor SIMULADOS (páginas e dados inventados).
// Valida a orquestração (tarefa, leitura por receita, tetos, devolução do resultado), não os sites reais.
// Rodar: PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1 node tests/extensao/tarefa.test.js   (FECHA=1 ou FECHA=2 simula a janela fechada no meio; CHROMIUM=/caminho/do/chromium se não for o padrão)
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1'
const { chromium } = require('playwright'), assert = require('assert'), path = require('path'), fs = require('fs'), os = require('os')
const dir = path.resolve(__dirname, '../../extensao')
const mig = fs.readFileSync(path.resolve(__dirname, '../../infra/pocketbase/pb_migrations/1766700000_busca_extensao.js'), 'utf8')
// receitas iniciais: lidas da própria migração, para o teste usar as mesmas que irão ao servidor
const iniciais = eval('(' + mig.slice(mig.indexOf('const iniciais = ') + 'const iniciais = '.length, mig.indexOf('  iniciais.forEach')).trim().replace(/,\s*$/, '') + ')')
const receitas = iniciais.map((x, i) => ({ site: x[0], passo: x[1], versao: 1, receita: x[2] }))
const lugar = (i) => `<!doctype html><meta charset="utf-8"><h1>Salão Teste ${i}</h1><button data-item-id="address" aria-label="Endereço: Rua Inventada ${i}, Cidade Teste - SP"></button>
<button data-item-id="phone:tel:11900000${i}" aria-label="Telefone: (11) 90000-000${i}"></button><div role="img" aria-label="4,${i} estrelas"></div><button aria-label="${10 + Number(i)} avaliações"></button>`
const lista = `<!doctype html><meta charset="utf-8"><div role="feed" style="height:50px;overflow:auto">${[1, 2, 3, 4].map((i) => `<a class="hfpxzc" href="https://www.google.com/maps/place/teste${i}">x</a>`).join('')}</div>`
;(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'extperfil-')), { executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', headless: false, args: ['--headless=new', '--no-sandbox', '--disable-extensions-except=' + dir, '--load-extension=' + dir] })
  const pedidos = [], resultados = []
  let entregue = false, fechou = 0
  await ctx.route('https://api.abertodigital.com/**', (r) => {
    const u = r.request().url(), m = r.request().method(); pedidos.push(m + ' ' + u.split('/extensao')[1])
    const ok = (o) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) })
    if (u.endsWith('/receitas')) return ok({ receitas })
    if (u.endsWith('/tarefa')) { if (entregue) return ok({ tarefa: null }); entregue = true; return ok({ tarefa: { id: 'T1', passos: { ramos: ['salão'], cidades: ['Cidade Teste'], meta: 2, instagram: false } } }) }
    if (u.endsWith('/resultado')) { resultados.push(JSON.parse(r.request().postData())); return ok({ ok: true }) }
    return ok({ ok: true })
  })
  await ctx.route('https://www.google.com/**', async (r) => {
    const u = r.request().url()
    // FECHA=n: a pessoa fecha a janela da busca n vezes, no 2º negócio
    if (/teste2/.test(u) && fechou < Number(process.env.FECHA || 0)) { fechou++; return r.request().frame().page().close() }
    r.fulfill({ status: 200, contentType: 'text/html', body: /\/maps\/search\//.test(u) ? lista : /\/maps\/place\/teste(\d)/.test(u) ? lugar(u.match(/teste(\d)/)[1]) : '<p>ok</p>' })
  })
  let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 })
  await sw.evaluate(() => chrome.storage.local.set({ token: 'T'.repeat(40) }))
  await sw.evaluate(() => new Promise((ok) => chrome.runtime.onMessage.hasListeners() && ok()))
  const popup = await ctx.newPage(); await popup.goto(`chrome-extension://${sw.url().split('/')[2]}/popup.html`)
  await popup.evaluate(() => new Promise((ok) => chrome.runtime.sendMessage({ tipo: 'tick' }, ok)))
  const ult = await sw.evaluate(() => chrome.storage.local.get('ultima')); assert.strictEqual(resultados.length, 1, 'a extensão devolveu o resultado: ' + JSON.stringify(ult) + ' ' + pedidos.join(','))
  const r = resultados[0]
  assert.strictEqual(r.tarefa, 'T1'); assert.ok(!r.erro, JSON.stringify(r.erro))
  if (process.env.FECHA === '2') { // fechada duas vezes: entrega o que já leu, com o motivo
    assert.strictEqual(r.candidatos.length, 1); assert.ok(/janela da busca foi fechada/.test(r.avisos.join())); console.log('ok - janela fechada duas vezes: resultado parcial'); return ctx.close()
  }
  assert.ok(r.candidatos.length >= 2, 'leu os negócios: ' + JSON.stringify(r.candidatos))
  assert.strictEqual(r.candidatos[0].empresa, 'Salão Teste 1'); assert.strictEqual(r.candidatos[0].tel, '(11) 90000-0001'); assert.strictEqual(r.candidatos[0].nota, '4,1'); assert.strictEqual(r.candidatos[0].avaliacoes, '11')
  const c = await sw.evaluate(() => chrome.storage.local.get('contadores')); assert.ok(c.contadores.n.maps >= 2)
  console.log('ok - tarefa de ponta a ponta:', r.candidatos.length, 'leads lidos;', 'contador Maps =', c.contadores.n.maps)
  await ctx.close()
})().catch((e) => { console.error(e.message || e); process.exit(1) })
