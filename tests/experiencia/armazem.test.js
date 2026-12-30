/* Armazenamento comprimido (core/armazem.js): o texto grande volta idêntico depois de comprimido, e fica bem menor. */
const assert = require('assert');
global.window = { addEventListener() {}, TextEncoder, TextDecoder };
global.document = { addEventListener() {} };
global.Storage = function () {}; Storage.prototype.getItem = () => null; Storage.prototype.setItem = () => {}; Storage.prototype.removeItem = () => {};
global.localStorage = {};
require('../../core/armazem.js');
const A = window.__armazem;
function gera(n) {
  const o = [];
  for (let i = 0; i < n; i++) o.push({ id: i, nome: 'Contato ' + i + ' ção 😀 é', msgs: [{ de: i % 2 ? 'cli' : 'eq', txt: 'Olá, tudo bem? número ' + i + ' ' + (i * 7919).toString(36), ts: 1700000000000 + i * 1234, wa: 'wamid.' + (i * 104729).toString(36) + (i * 1299709).toString(36) }] });
  return JSON.stringify({ contatos: o });
}
['', 'a', 'ab', 'é', gera(1), gera(50), gera(20000), 'a'.repeat(400000) + 'é'.repeat(999)].forEach((s) => {
  const z = A.comprime(s);
  assert.strictEqual(A.descomprime(z), s, 'ida e volta de ' + s.length + ' caracteres');
});
const grande = gera(20000), z = A.comprime(grande);
assert(z.length < grande.length / 4, 'o texto grande fica pelo menos 4 vezes menor (' + grande.length + ' -> ' + z.length + ')');
assert(!/[\ud800-\udfff]/.test(z), 'nenhum caractere substituto solto (o Safari não aceita)');
console.log('ok armazem');
