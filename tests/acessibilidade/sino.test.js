// Sino: só guarda o que importa, cada notificação abre o que aconteceu, e a junção automática pode ser conferida e desfeita ali mesmo.
// Rodar: node tests/acessibilidade/sino.test.js   (servidor de mentira; nenhum pedido sai da máquina)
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
  res.writeHead(200, { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream' }); // a junção automática está pausada no app (JUNTA_AUTO_PAUSADA); aqui ela roda ligada, para o recurso continuar testado
  res.end(path.basename(p) === 'index.html' ? fs.readFileSync(p, 'utf8').replace('JUNTA_AUTO_PAUSADA = true', 'JUNTA_AUTO_PAUSADA = false') : fs.readFileSync(p))
})
let n = 0; const falhas = [], erros = []
async function t(nome, f) { try { await f(); n++; console.log('ok -', nome) } catch (e) { falhas.push(nome); console.log('FALHOU -', nome, '\n   ', String(e.message).slice(0, 400)) } }
const copia = (x) => JSON.parse(JSON.stringify(x)), AGORA = Date.now()
const chave = (m) => m.k || m.wa || (m.de + '|' + m.ts + '|' + m.txt)

// contatos no servidor: 1 e 2 têm o mesmo telefone (o app junta sozinho); 3 espera retomada
function criaApi() {
  const ct = (id, nome, mais) => ({ id: 'c' + id, empresa: 'e1', local_id: id, dados: Object.assign({ id, nome, tipo: 'Lead', etapa: 'Novo contato', status: 'entrada', canal: 'Instagram', valor: 0, naoLidas: 0, msgs: [] }, mais) })
  const col = {
    contatos: [
      ct(1, 'Studio Bela', { tel: '11999990001', canal: 'WhatsApp', msgs: [{ de: 'cli', txt: 'Oi, quero um site', ts: AGORA - 9e6 }] }),
      ct(2, 'Bela Prado', { tel: '11999990001', usuario: 'studiobela', msgs: [{ de: 'cli', txt: 'Vocês fazem agenda?', ts: AGORA - 8e6 }] }),
      ct(3, 'Carlos Lima', { ia: { ts: 1, retomada: { txt: 'Oi Carlos', ts: AGORA - 60000 } }, msgs: [{ de: 'cli', txt: 'Depois eu vejo', ts: AGORA - 7e6 }] }),
    ], eventos: [], configuracoes: [], produtos: [],
  }
  const chamadas = []; let seq = 0
  function responde(metodo, u, corpo) {
    const p = u.pathname.split('/').filter(Boolean); chamadas.push(metodo + ' ' + u.pathname)
    const acha = (l) => col.contatos.find((r) => r.local_id === l)
    if (u.pathname.endsWith('/contatos/juntar')) {
      const A = acha(corpo.manter), B = acha(corpo.juntar), da = A.dados, antes = copia(da); delete antes.msgs; delete antes.juntados
      const foto = { ts: Date.now(), a: { reg: {}, dados: antes, chaves: da.msgs.map(chave) }, b: { local_id: B.local_id, reg: {}, dados: copia(B.dados) } }
      da.msgs = da.msgs.concat(B.dados.msgs); da.usuario = da.usuario || B.dados.usuario; da.juntados = [foto]
      col.contatos = col.contatos.filter((r) => r !== B); return [200, { ok: true, contato: da }]
    }
    if (u.pathname.endsWith('/contatos/separar')) {
      const A = acha(corpo.contato), f = (A.dados.juntados || []).find((x) => x.b.local_id === corpo.juntado); if (!f) return [404, { message: 'Não tenho o registro dessa mescla.' }]
      A.dados = Object.assign({}, f.a.dados, { msgs: A.dados.msgs.filter((m) => f.a.chaves.includes(chave(m))), juntados: [] })
      col.contatos.push({ id: 'novo' + corpo.juntado, empresa: 'e1', local_id: corpo.juntado, dados: copia(f.b.dados) })
      return [200, { ok: true, a: A.dados, b: f.b.dados }]
    }
    if (u.pathname.endsWith('/conhecimento')) return [200, { itens: [{ id: 'b', tipo: 'argumento', quando: 'Achou caro', texto: 'Parcelamos', status: 'proposto' }] }]
    if (p[1] !== 'collections' || !col[p[2]]) return [200, { items: [], page: 1, totalPages: 1, mensagens: [] }]
    const l = col[p[2]], r = p[4] && l.find((x) => x.id === p[4])
    if (metodo === 'GET' && !p[4]) { const f = /local_id = (\d+)/.exec(u.searchParams.get('filter') || ''); return [200, { items: f ? l.filter((x) => x.local_id === +f[1]) : l, page: 1, totalPages: 1 }] }
    if (metodo === 'POST') { if (l.some((x) => x.local_id === corpo.local_id && p[2] === 'contatos')) return [400, { message: 'repetido' }]; const x = Object.assign({ id: 'n' + (++seq) }, corpo); l.push(x); return [200, x] }
    if (!r) return [404, { message: 'não achou' }]
    if (metodo === 'PATCH') Object.assign(r, corpo)
    if (metodo === 'DELETE') l.splice(l.indexOf(r), 1)
    return [200, r]
  }
  return { col, chamadas, responde }
}

;(async () => {
  await new Promise((r) => servidor.listen(0, r))
  const browser = await chromium.launch()
  async function abre(vista, api, notifs, largo) {
    const ctx = await browser.newContext(largo ? { viewport: { width: 1280, height: 850 } } : { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    await ctx.route(/^https?:\/\/(?!localhost)/, async (r) => {
      const u = new URL(r.request().url()); if (!api || !u.host.includes('api.abertodigital')) return r.abort()
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
      if (u.pathname.endsWith('/realtime')) return r.abort()
      const [st, j] = api.responde(r.request().method(), u, JSON.parse(r.request().postData() || '{}'))
      return r.fulfill({ status: st, contentType: 'application/json', headers: cors, body: JSON.stringify(j) })
    })
    await ctx.addInitScript(([logado, nt]) => {
      const st = window.setTimeout; window.setTimeout = (f, ms, ...r) => st(f, ms === 8000 && /juntaAutomatica/.test(String(f)) ? 1200 : ms, ...r) // a junção automática roda 8 s depois de abrir
      if (logado) localStorage.setItem('abertocore-auth-v1', JSON.stringify({ token: 'falso', id: 'u1', email: 'teste@exemplo.invalid', empresa: 'e1', papel: 'dono' }))
      if (nt && !localStorage.getItem('abertocore-notifs')) localStorage.setItem('abertocore-notifs', JSON.stringify(nt))
    }, [!!api, notifs || null])
    const p = await ctx.newPage(); p.on('pageerror', (e) => erros.push(vista + ': ' + e.message))
    await p.goto('http://localhost:' + servidor.address().port + '/index.html#' + vista, { waitUntil: 'load' }); await p.waitForTimeout(api ? 1500 : 700)
    return p
  }
  const guardadas = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('abertocore-notifs') || '[]').map((x) => x.h))
  const toca = async (p, txt) => { await p.click('#sinoBtn'); await p.locator('.sino-it', { hasText: txt }).first().click() }
  const nt = (h, a) => ({ id: String(Math.random()), h, ts: AGORA, a: a || null, nova: true })
  try {
    await t('Confirmação de botão aparece na tela, mas não vai para o sino', async () => {
      const p = await abre('agendamento'); await p.locator('#vista .chave').first().click()
      assert.strictEqual(await p.locator('#aviso > div').count(), 1); assert.deepStrictEqual(await guardadas(p), [])
      assert.ok(await p.locator('#sinoN').isHidden())
    })
    await t('Confirmações antigas somem do sino; avisos de verdade continuam', async () => {
      const p = await abre('mensagens', null, [nt('Ativo. A IA já usa nas próximas respostas.'), nt('Quem indica <b>desligado</b>.'), nt('<b>9 leads</b> importados para a aba Leads.', { v: 'mensagens' }), nt('Nova mensagem de <b>Ana</b>.', { c: 1 }), nt('<b>Assistente:</b> o resumo do dia chegou.')])
      await p.click('#sinoBtn'); assert.strictEqual(await p.locator('.sino-it').count(), 2)
    })
    await t('Cada notificação abre o lugar certo', async () => {
      const api = criaApi(); api.col.contatos.splice(1, 1)
      const p = await abre('config', api, [nt('Nova mensagem de <b>Studio Bela</b>.', { c: 1 }), nt('<b>Assistente:</b> 1 contato está na hora de retomar.'), nt('<b>Assistente:</b> Aprendi com as conversas: 1 sugestão nova espera a sua decisão em Conhecimento da IA.'), nt('<b>Assistente:</b> o resumo do dia chegou.'), nt('Nova mensagem de <b>Sumiu</b>.', { c: 99 })])
      await toca(p, 'Studio Bela'); assert.match(await p.locator('.conv-topo .nm').innerText(), /Studio Bela/)
      await p.evaluate(() => { location.hash = 'config' }); await p.waitForTimeout(300)
      await toca(p, 'hora de retomar'); assert.match(await p.locator('.faixa-rodada').innerText(), /1 lead.*para retomar/)
      await toca(p, 'Aprendi'); await p.locator('.ck-sec-prop', { hasText: 'Parcelamos' }).waitFor({ timeout: 4000 })
      await toca(p, 'resumo do dia'); assert.strictEqual(await p.locator('#conversa').getAttribute('data-c'), 'ia')
      await p.evaluate(() => { location.hash = 'config' }); await p.waitForTimeout(300)
      await toca(p, 'Sumiu'); await p.locator('#aviso', { hasText: 'não existe mais' }).waitFor({ timeout: 6000 }); assert.match(await p.locator('#aviso').innerText(), /não existe mais/)
    })
    await t('Junção automática: mostra os dois, desfaz ali mesmo e não junta de novo', async () => {
      const api = criaApi(), p = await abre('mensagens', api)
      await p.waitForFunction(() => /Juntei/.test(localStorage.getItem('abertocore-notifs') || ''), null, { timeout: 6000 })
      const ha = (l) => api.col.contatos.filter((c) => c.local_id === l).length; assert.deepStrictEqual([ha(1), ha(2)], [1, 0])
      await toca(p, 'Juntei'); const m = p.locator('#fJd'); const txt = await m.innerText()
      for (const x of ['Studio Bela', 'Bela Prado', 'Oi, quero um site', 'Vocês fazem agenda?', 'telefone', '@studiobela']) assert.ok(txt.toLowerCase().includes(x.toLowerCase()), 'faltou ' + x + '\n' + txt)
      assert.ok(await p.evaluate(() => { const e = document.querySelector('#modal'); return e.scrollWidth <= e.clientWidth + 1 }), 'janela mais larga que a tela')
      await m.getByRole('button', { name: 'Desfazer junção' }).click(); await m.getByText('são dois contatos de novo').waitFor()
      await p.waitForTimeout(2500)
      const um = api.col.contatos.find((c) => c.local_id === 1).dados, dois = api.col.contatos.find((c) => c.local_id === 2).dados
      assert.deepStrictEqual(um.msgs.filter((x) => x.de === 'cli').map((x) => x.txt), ['Oi, quero um site']); assert.deepStrictEqual(dois.msgs.map((x) => x.txt), ['Vocês fazem agenda?'])
      assert.deepStrictEqual([um.naoJuntar, dois.naoJuntar], [[2], [1]]) // gravado no servidor
      await p.reload(); await p.waitForTimeout(3000)
      assert.strictEqual(api.chamadas.filter((c) => c.endsWith('/juntar')).length, 1); assert.deepStrictEqual([ha(1), ha(2)], [1, 1])
    })
    await t('Nenhum erro de página', async () => assert.deepStrictEqual(erros, []))
  } finally { await browser.close(); servidor.close() }
  console.log(n + ' ok, ' + falhas.length + ' falha(s)')
  process.exit(falhas.length ? 1 : 0)
})()
