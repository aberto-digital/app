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
    await t('Roteiros de ligação: linhas com chave, editor com Salvar só na mudança e exclusão confirmada', async () => {
      const p = await abre('leads'), ro = () => p.evaluate(() => JSON.parse(localStorage.getItem('abertocore-demo-v1')).ligRot)
      await p.click('[data-ld-aba=roteiros]'); assert.strictEqual(await p.locator('#ajRoteiros textarea, #ajRoteiros input').count(), 0); assert.strictEqual(await p.locator('[data-ro]').count(), 3)
      await p.locator('[data-ro-ed]').first().click(); assert.ok(await p.locator('#iaEdB').isHidden())
      await p.fill('#roT', 'Oi '); await p.locator('#roT').press('End'); await p.click('[data-var=nome]'); assert.strictEqual(await p.inputValue('#roT'), 'Oi {nome}')
      await p.fill('#roN', ''); await p.click('#iaEdS'); assert.match(await p.locator('#iaEdM').innerText(), /nome/); await p.fill('#roN', 'Teste <b>'); await p.click('#iaEdS')
      let r = await ro(); assert.deepStrictEqual([r[0].nome, r[0].txt], ['Teste <b>', 'Oi {nome}']); assert.match(await p.locator('[data-ro-ed] .t').first().innerText(), /Teste <b>/)
      for (const i of [0, 1, 2]) await p.locator('[data-ro-on]').nth(i).click()
      assert.deepStrictEqual((await ro()).map((x) => x.ativo), [false, false, true], 'o último ligado não desliga')
      p.on('dialog', (d) => d.accept()); await p.locator('[data-ro-ed]').nth(1).click(); await p.click('#iaEdA'); assert.strictEqual((await ro()).length, 2)
      await p.click('#roNovo'); await p.fill('#roN', 'Novo'); await p.click('#iaEdS'); r = await ro(); assert.strictEqual(r.length, 3); assert.strictEqual(new Set(r.map((x) => x.id)).size, 3)
    })
    await t('Chatbot: cada item abre o próprio editor e salva sozinho', async () => {
      const p = await abre('assistente', true), bot = () => p.evaluate(() => JSON.parse(localStorage.getItem('abertocore-demo-v1')).bot)
      await p.locator('#vista .ck-aba', { hasText: 'Chatbot' }).click(); await p.click('[data-mestre=bot]')
      await p.click('[data-bot=saud]'); await p.fill('#botT', 'Oi da {empresa}'); await p.click('#iaEdS'); assert.strictEqual((await bot()).saudacao, 'Oi da {empresa}')
      const n0 = (await bot()).opcoes.length; await p.click('#botAdd'); await p.fill('#opT', 'Preços'); await p.fill('#opR', 'Já te mando'); await p.click('#opH'); await p.click('#iaEdS')
      assert.deepStrictEqual((await bot()).opcoes[n0], { titulo: 'Preços', resposta: 'Já te mando', humano: true })
      await p.click('[data-e=texto]'); await p.selectOption('#botP', '24'); const b = await bot(); assert.deepStrictEqual([b.estilo, b.pausaHoras, b.ativo], ['texto', 24, true])
      await p.fill('#bT', 'oi'); await p.locator('#bF .envia').click(); await p.waitForTimeout(700); assert.match(await p.locator('#bFio').innerText(), /Oi da .*Preços/s)
    })
    await t('Estoque: regras salvam na hora, sem botão Salvar', async () => {
      const p = await abre('estoque'), e = () => p.evaluate(() => JSON.parse(localStorage.getItem('abertocore-demo-v1')).fid.cfg.estoque)
      const era = await p.getAttribute('#eBx', 'aria-checked'); await p.click('#eBx'); await p.fill('#eMin', '3'); await p.locator('#eMin').press('Tab')
      const x = await e(); assert.deepStrictEqual([String(x.baixaAuto), x.minPadrao], [era === 'true' ? 'false' : 'true', 3]); assert.strictEqual(await p.locator('#eSalva').count(), 0)
    })
    await t('Horários do Agendamento têm contraste no tema escuro', async () => {
      const p = await abre('agendamento'); await p.evaluate(() => document.documentElement.setAttribute('data-tema', 'escuro')); await p.locator('#vista .cfg-abas button').nth(1).click()
      const c = await p.locator('.ag-dia input[type=time]').first().evaluate((x) => getComputedStyle(x).color.match(/\d+/g).map(Number)); assert.ok(Math.min(...c.slice(0, 3)) > 180, c.join())
    })
    await t('Como atende: cada texto é uma linha, abre inteiro no editor e Salvar grava na hora', async () => {
      const p = await abre('assistente', true), ia = () => p.evaluate(() => JSON.parse(localStorage.getItem('abertocore-demo-v1')).ia)
      await p.locator('#vista .ck-aba', { hasText: 'Como atende' }).click()
      assert.strictEqual(await p.locator('#vista .ck-cfg textarea, #vista .ck-cfg input').count(), 0); assert.strictEqual(await p.locator('#vista [data-iatx]').count(), 8)
      assert.ok(await p.evaluate(() => document.querySelector('#iaApr').getBoundingClientRect().top < document.querySelector('#iaN').getBoundingClientRect().top), 'aprendizado fica no topo')
      await p.click('#iaObj'); const c = p.locator('#iaEdT'); assert.ok(await p.locator('#iaEdB').isHidden(), 'Salvar só aparece com mudança'); assert.ok(await c.evaluate((e) => e.scrollHeight <= e.clientHeight + 1), 'texto cortado no editor')
      const era = await c.inputValue(); await c.fill('x'); assert.ok(await p.locator('#iaEdB').isVisible()); await c.fill(era); assert.ok(await p.locator('#iaEdB').isHidden())
      await c.fill('Marcar uma visita\ncom hora'); await p.click('#iaEdS')
      assert.ok(!(await p.locator('#modal').evaluate((e) => e.open))); assert.strictEqual((await ia()).objetivo, 'Marcar uma visita\ncom hora'); assert.match(await p.locator('#iaObj .v').innerText(), /Marcar uma visita com hora/)
      // sair com mudança pergunta antes; recusar mantém o texto, aceitar descarta
      await p.click('#iaNunca'); const antes = (await ia()).nunca; await c.fill('teste'); let resp = false; p.on('dialog', (d) => (resp ? d.accept() : d.dismiss()))
      await p.click('#iaEdX'); assert.strictEqual(await c.inputValue(), 'teste'); resp = true; await p.click('#iaEdX'); assert.ok(!(await p.locator('#modal').evaluate((e) => e.open))); assert.strictEqual((await ia()).nunca, antes)
      // voltar ao padrão só aparece quando o texto é outro
      await p.click('#iaObj'); await p.click('#iaEdP'); assert.ok(await p.locator('#iaEdP').isHidden()); await p.click('#iaEdS'); assert.match((await ia()).objetivo, /^tirar dúvidas/)
      // teclado aberto (simulado): a faixa de salvar fica inteira acima dele
      await p.click('#iaComp'); await c.fill('novo'); await p.evaluate(() => { const v = window.visualViewport; Object.defineProperty(v, 'height', { configurable: true, get: () => 480 }); v.dispatchEvent(new Event('resize')) })
      const f = await p.locator('#iaEdB').boundingBox(), d = await p.locator('#modal').boundingBox(); assert.ok(f.y + f.height <= 480 && d.y >= 0, JSON.stringify([f, d])); await p.click('#iaEdS')
      // espera personalizada: fica guardada na lista mesmo depois de usar outra
      await p.selectOption('#iaE', 'outro'); await p.fill('#iaEsN', '61'); await p.selectOption('#iaEsU', '60'); assert.ok(await p.locator('#iaEdS').isDisabled(), 'passa de 60 minutos')
      await p.fill('#iaEsN', '2'); await p.click('#iaEdS'); assert.strictEqual(await p.locator('#iaE option:checked').textContent(), '2 minutos')
      await p.selectOption('#iaE', '5'); assert.strictEqual(await p.locator('#iaE option[value="120"]').count(), 1)
      await p.selectOption('#iaE', '20'); assert.strictEqual((await ia()).espera, 20); await p.selectOption('#iaT', 'Formal'); assert.strictEqual((await ia()).tom, 'Formal')
    })
    await t('Celular: nenhuma caixa dentro de caixa e nada mais largo que a tela', async () => {
      const ruins = []
      const mede = () => {
        const V = document.querySelector('#vista'), W = innerWidth, borda = (e) => {
          const s = getComputedStyle(e), r = e.getBoundingClientRect()
          return r.width > W * 0.5 && r.height >= 40 && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.tagName) && ['Left', 'Right'].every((k) => parseFloat(s['border' + k + 'Width']) > 0 && s['border' + k + 'Style'] !== 'none')
        }
        const r = [...V.querySelectorAll('*')].filter((e) => e.offsetParent && borda(e)).filter((e) => { for (let x = e.parentElement; x && x !== V; x = x.parentElement) if (borda(x)) return true; return false }).map((e) => e.className)
        if (V.scrollWidth > W || document.documentElement.scrollWidth > W) r.push('mais largo que a tela')
        return r
      }
      const telas = [['agenda'], ['dashboard'], ['dash-ads'], ['ajustes'], ['canais'], ['produtos'], ['fidelidade'], ['estoque'], ['agendamento'], ['leads'], ['config'], ['assistente', true]]
      await Promise.all([0, 1, 2, 3].map(async (w) => {
        for (let i = w; i < telas.length; i += 4) {
          const p = await abre(...telas[i]), abas = p.locator('#vista [role=tab]:visible, #vista [data-passo]:visible')
          for (let k = 0; k < Math.max(1, await abas.count()); k++) {
            if (k) { await abas.nth(k).click(); await p.waitForTimeout(150) }
            for (const r of await p.evaluate(mede)) ruins.push(telas[i][0] + '/' + k + ': ' + r)
          }
          await p.context().close()
        }
      }))
      assert.deepStrictEqual(ruins, [])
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
      assert.ok(await p.getByText('Conecte o e-mail da empresa').isVisible())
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
    const demo = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('abertocore-demo-v1') || '{}'))
    await t('Produtos: lista compacta com busca, liga/desliga, edição e Estoque como aba', async () => {
      const p = await abre('produtos'); const total = await p.locator('.pl-it').count(); assert.ok(total > 7)
      await p.fill('#prodQ', 'triagem'); assert.strictEqual(await p.locator('.pl-it').count(), 1)
      await p.locator('.pl-it .chave').click(); const s = await demo(p); assert.strictEqual(s.produtos.filter((x) => /^Chatbot/.test(x.nome))[0].ativo, false)
      await p.locator('.pl-b').click(); assert.match(await p.locator('#pN').inputValue(), /^Chatbot/); await p.locator('#modal [value=cancelar]').click()
      await p.locator('.abas-prod button', { hasText: 'Estoque' }).click(); assert.strictEqual(await p.locator('#titulo').innerText(), 'Estoque')
      await p.locator('.abas-prod button', { hasText: 'Produtos' }).click(); assert.strictEqual(await p.locator('#titulo').innerText(), 'Produtos')
      const m = await abre('config'); assert.strictEqual(await m.locator('[data-v=estoque]').count(), 0)
    })
    await t('Recompensas: frase pronta, liga na hora sem levar a edição, e Salvar atualiza a frase', async () => {
      const p = await abre('fidelidade'); const v = p.locator('[data-regra=volta]')
      assert.match(await v.locator('.fd-frase').innerText(), /^A cada 3 sessões/); assert.ok(await p.locator('#rN').isHidden()); assert.ok(await p.locator('#rBarra').isHidden())
      await v.locator('[data-edita]').click(); await p.fill('#rN', '5'); assert.ok(await p.locator('#rBarra').isVisible())
      await v.locator('.chave').click(); let s = await demo(p); assert.strictEqual(s.fid.cfg.recompensa.ativo, false); assert.notStrictEqual(s.fid.cfg.recompensa.sessoes, 5)
      await p.click('#rSalva'); s = await demo(p); assert.strictEqual(s.fid.cfg.recompensa.sessoes, 5); assert.strictEqual(s.fid.cfg.recompensa.ativo, false); assert.strictEqual(s.fid.cfg.recompensa.brinde, 'Personalização'); assert.strictEqual(s.fid.cfg.indicacao.ativo, true)
      assert.match(await v.locator('.fd-frase').innerText(), /^A cada 5 sessões/)
    })
    await t('Mensagens prontas: o atalho da IA leva a Leads e as regras salvam', async () => {
      const p = await abre('assistente'); await p.click('#irProntas'); assert.strictEqual(await p.locator('#titulo').innerText(), 'Leads')
      await p.click('[data-rasc=rascFollow]'); await p.fill('[data-rasc=rascEnvios]', '99'); await p.locator('[data-rasc=rascEnvios]').blur()
      const s = await demo(p); assert.strictEqual(s.ia.rascFollow, false); assert.strictEqual(s.ia.rascEnvios, 10)
    })
    await t('Canais: canal com uma ação só é o próprio botão; a explicação não dispara a ação', async () => {
      const p = await abre('canais'); const c = p.locator('.canal-card').first(); const aviso = () => p.getByText('Na demonstração os canais são simulados').first()
      await c.locator('.aj-i').click(); assert.ok(await c.locator('.ds').isVisible()); assert.strictEqual(await aviso().count(), 0)
      await c.locator('.st').click(); assert.ok(await aviso().isVisible())
    })
    await t('Canais com login: conectado abre as opções, desconectado conecta no primeiro toque', async () => {
      const p = await abre('canais', true); const ig = p.locator('.canal-card', { hasText: 'Instagram e Facebook' }), em = p.locator('.canal-card', { has: p.locator('[data-con=email]') })
      assert.ok(await ig.locator('[data-des]').isHidden()); await ig.locator('.tt').click(); assert.ok(await ig.locator('[data-des]').isVisible())
      const pedido = p.waitForRequest(/email\/autorizar/, { timeout: 3000 }); await em.locator('.st').click(); await pedido
    })
    await t('Busca: acha o ajuste por outra palavra, sem acento, abre na parte certa e destaca', async () => {
      for (const [q, nome, alvo, titulo] of [['audio', 'Transcrever áudios', '[data-rec=transcrever]', 'Atendimento IA'], ['noite', 'Tema claro ou escuro', '#segTema', 'Conta'], ['lembrete', 'Lembretes para o cliente', '[data-lc]', 'Agendamento'], ['score', 'Mensagens prontas: meta', '[data-rasc=rascAbert]', 'Leads'], ['cupom', 'Desconto de quem', '[data-regra=amigo]', 'Recompensas']]) {
        const p = await abre('config'); await p.fill('#cfgQ', q); await p.locator('.cfg-ach', { hasText: nome }).click()
        await p.waitForSelector('.achou', { timeout: 3000 }); assert.strictEqual(await p.locator('#titulo').innerText(), titulo)
        assert.ok(await p.locator(alvo).first().isVisible(), q); await p.context().close()
      }
    })
    await t('Busca: todo ajuste da lista leva a um lugar que existe', async () => {
      const lista = await (async () => { const src = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8'); const i = src.indexOf('var AJUSTES = ['), j = src.indexOf('\n  ];', i); return new Function(src.slice(i, j + 5) + 'return AJUSTES')() })()
      const ruins = []
      const p = await abre('config', true)
      for (const [i, a] of lista.entries()) {
        await p.evaluate(() => { location.hash = '#config' }); await p.waitForSelector('#cfgQ', { timeout: 4000 }); await p.fill('#cfgQ', a[0])
        const b = p.locator(`[data-aj-i="${i}"]`); if (!await b.count()) { ruins.push('sem resultado: ' + a[0]); continue }
        await b.click(); await p.waitForSelector('.achou', { timeout: 2500 }).catch(() => ruins.push('sem alvo: ' + a[0]))
      }
      assert.deepStrictEqual(ruins, [])
    })
    await t('Menu: liga e desliga a IA e o Agendamento sem abrir a tela', async () => {
      const p = await abre('config'); const antes = (await demo(p)).ia; await p.click('[data-lig=agendamento]'); await p.click('[data-lig=assistente]')
      const s = await demo(p); assert.strictEqual(s.agenda.ativo, true); assert.strictEqual(s.ia.ativo, !(antes ? antes.ativo : true)); assert.strictEqual(await p.locator('#titulo').innerText(), 'Configurações')
      assert.strictEqual(await p.locator('[data-v=agendamento] .d').innerText(), 'Ligado')
    })
    await t('Agendamento: repete o horário do dia mexido só nos dias ligados, e sair sem salvar pergunta', async () => {
      const p = await abre('agendamento'); await p.click('[data-passo="1"]'); await p.fill('[data-ini="2"]', '10:00')
      assert.match(await p.locator('#agRep').innerText(), /terça \(10:00 às 18:00\)/); await p.click('#agRep')
      assert.strictEqual(await p.inputValue('[data-ini="5"]'), '10:00'); assert.strictEqual(await p.inputValue('[data-ini="0"]'), '09:00')
      let perg = ''; p.once('dialog', (d) => { perg = d.message(); d.dismiss() }); await p.click('.voltar-cfg'); assert.match(perg, /não salvas/); assert.strictEqual(await p.locator('#titulo').innerText(), 'Agendamento')
      await p.click('#agSalva'); assert.strictEqual((await agenda(p)).dias['5'][0].ini, '10:00')
      await p.click('[data-passo="3"]'); await p.click('[data-ir=email]'); await p.waitForSelector('.achou'); assert.strictEqual(await p.locator('#titulo').innerText(), 'Canais')
    })
    await t('Produtos: tocar no estoque registra a entrada', async () => {
      const p = await abre('produtos'); await p.locator('.pl-b').first().click(); await p.fill('#pEst', '3'); await p.locator('#modal [value=ok]').click()
      await p.locator('.pl-e').first().click(); await p.fill('#nV', '4'); await p.locator('#modal [value=ok]').click(); await p.locator('.pl-e', { hasText: 'Estoque 7' }).waitFor({ timeout: 3000 }); assert.strictEqual(await p.locator('#titulo').innerText(), 'Produtos')
    })
    await t('Nenhum erro de script', async () => assert.deepStrictEqual(erros, []))
  } finally { await browser.close(); servidor.close() }
  console.log(n + ' ok, ' + falhas.length + ' falha(s)'); process.exit(falhas.length ? 1 : 0)
})()
