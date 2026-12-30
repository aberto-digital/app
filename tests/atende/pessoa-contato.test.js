// A IA guarda o nome da pessoa que escreveu sem trocar o título do card, e a junção de conversas o leva.
// Rodar: node tests/atende/pessoa-contato.test.js
const path = require('path')
const assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
global.$http = { send: () => { throw new Error('rede não deve ser usada no teste') } }
const IA = require(global.__hooks + '/ia.js')
let ok = 0
function t(nome, fn) { try { fn(); ok++; console.log('ok -', nome) } catch (e) { console.log('FALHOU -', nome, '\n ', e.message); process.exitCode = 1 } }
const cx = { etapas: ['Novo contato', 'Fechado', 'Perdido'], finais: ['Fechado', 'Perdido'] }
const dd = (o) => Object.assign({ tipo: 'Lead', status: 'entrada', msgs: [] }, o)
const roda = (d, nome) => IA.aplicaAnalise(cx, { set() {} }, d, { resumo: 'x', contato: { nome } }, 0)

t('nome genérico: vira o da pessoa e também fica em "pessoa"', () => {
  const d = dd({ nome: 'Instagram 6578' }); roda(d, 'Sophia')
  assert.strictEqual(d.nome, 'Sophia'); assert.strictEqual(d.pessoa, 'Sophia')
})
t('card com nome da empresa: o título não muda, a pessoa fica à parte e o aviso diz isso', () => {
  const d = dd({ nome: 'Clínica Royal Face - Arujá SP' }); roda(d, 'Sophia')
  assert.strictEqual(d.nome, 'Clínica Royal Face - Arujá SP'); assert.strictEqual(d.pessoa, 'Sophia')
  assert(/pessoa de contato/.test(d.msgs[d.msgs.length - 1].txt))
})
t('pessoa já preenchida pela equipe não é trocada', () => {
  const d = dd({ nome: 'Clínica X', pessoa: 'Marta' }); roda(d, 'Sophia')
  assert.strictEqual(d.pessoa, 'Marta')
})
t('nome com @ ou número e nome igual ao da empresa não viram pessoa', () => {
  const a = dd({ nome: 'Clínica X' }); roda(a, '@sophia'); assert(!a.pessoa)
  const b = dd({ nome: 'Clínica X', negocio: 'Salão Bela' }); roda(b, 'Salão Bela'); assert(!b.pessoa)
})
t('junção: a pessoa do contato que sai vem para o que fica, sem trocar a que já existe', () => {
  assert.strictEqual(IA.herdaPessoa({ nome: 'Clínica' }, { pessoa: 'Sophia' }).pessoa, 'Sophia')
  assert.strictEqual(IA.herdaPessoa({ pessoa: 'Marta' }, { pessoa: 'Sophia' }).pessoa, 'Marta')
})
console.log('\n' + ok + ' testes passaram')
