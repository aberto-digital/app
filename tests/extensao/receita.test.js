// Testes do motor de receitas da extensão (extensao/receita.js), no navegador com HTML sintético (nada real).
// Rodar: node tests/extensao/receita.test.js
const assert = require('assert'), fs = require('fs'), path = require('path')
const { chromium } = require('playwright')
const motor = fs.readFileSync(path.resolve(__dirname, '../../extensao/receita.js'), 'utf8')
const HTML = `<main><h1>Salão Exemplo Ltda</h1>
<button data-item-id="address" aria-label="Endereço: Rua Inventada, 10 - Centro, Cidade Teste - SP"></button>
<button data-item-id="phone:tel:1100000000" aria-label="Telefone: (11) 90000-0000"></button>
<a data-item-id="authority" href="https://exemplo.invalid">site</a>
<div class="nota"><span aria-hidden="true">4,6</span><span aria-label="123 avaliações">(123)</span></div>
<p>Contato: dono@exemplo.invalid  @salaoexemplo 11 90000-0000</p></main>`
const REC = { campos: {
  nome: { sel: 'h1', obrig: true },
  endereco: { sel: 'button[data-item-id="address"]', attr: 'aria-label', limpa: '^Endereço:\\s*', obrig: true },
  telefone: { sel: 'button[data-item-id^="phone"]', attr: 'aria-label', limpa: '^Telefone:\\s*' },
  site: { sel: 'a[data-item-id="authority"]', attr: 'href' },
  nota: { sel: '.nota span[aria-hidden]' },
  avaliacoes: { sel: '.nota span[aria-label]', attr: 'aria-label', regex: '(\\d+)', num: true },
} }
;(async () => {
  const b = await chromium.launch(), p = await b.newPage()
  await p.setContent(HTML); await p.addScriptTag({ content: motor })
  const r = await p.evaluate((rec) => Receita.leia(document, rec), REC)
  assert.deepStrictEqual(r.faltando, []); assert.strictEqual(r.valores.nome, 'Salão Exemplo Ltda')
  assert.strictEqual(r.valores.endereco, 'Rua Inventada, 10 - Centro, Cidade Teste - SP'); assert.strictEqual(r.valores.telefone, '(11) 90000-0000')
  assert.strictEqual(r.valores.nota, '4,6'); assert.strictEqual(r.valores.avaliacoes, '123'); assert.strictEqual(r.valores.site, 'https://exemplo.invalid')
  console.log('ok - leia extrai os campos')
  const q = await p.evaluate((rec) => { rec = JSON.parse(JSON.stringify(rec)); rec.campos.nome.sel = 'h2.novo'; return Receita.leia(document, rec) }, REC)
  assert.deepStrictEqual(q.faltando, ['nome']); console.log('ok - campo obrigatório que sumiu aparece em faltando')
  const l = await p.evaluate(() => { document.body.innerHTML = '<a class="x" href="/a">1</a><a class="x" href="/b">2</a><a class="x" href="/a">3</a>'; return Receita.lista(document, { lista: { sel: 'a.x', attr: 'href' } }) })
  assert.deepStrictEqual(l, ['/a', '/b']); console.log('ok - lista sem repetidos')
  const v = await p.evaluate(() => [Receita.valida({}), Receita.valida({ campos: { a: { sel: 'h1' } } }), Receita.valida({ campos: { a: { sel: 'h1{x}', obrig: true } } }), Receita.valida({ campos: { a: { sel: 'h1', regex: '(', obrig: true } } }), Receita.valida({ campos: { a: { sel: 'h1', obrig: true } } })])
  assert.deepStrictEqual(v.map((x) => x.ok), [false, false, false, false, true]); console.log('ok - valida só aceita receitas bem formadas')
  await p.setContent(HTML)
  const e = await p.evaluate(() => Receita.esboco(document.body))
  assert.ok(!/dono@|90000-0000|salaoexemplo|Rua Inventada/.test(e), e); assert.ok(/data-item-id="address"/.test(e) && /<h1>/.test(e))
  console.log('ok - esboco mantém a estrutura e tira dados pessoais'); await b.close()
})().catch((e) => { console.error(e); process.exit(1) })
