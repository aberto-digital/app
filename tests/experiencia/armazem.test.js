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

// A saída precisa ser a mesma do algoritmo de referência (dicionário em Map): o que já está gravado nos aparelhos continua valendo e vice-versa.
function referencia(str) {
  const MAX = 32768, bytes = new TextEncoder().encode(str), n = bytes.length, out = new Uint16Array(n + 1);
  let no = 0, dict = new Map(), prox = 256, w = -1;
  for (let i = 0; i < n; i++) {
    const b = bytes[i];
    if (w < 0) { w = b; continue; }
    const k = w * 256 + b, c = dict.get(k);
    if (c !== undefined) { w = c; continue; }
    out[no++] = w; dict.set(k, prox++);
    if (prox === MAX) { dict.clear(); prox = 256; }
    w = b;
  }
  if (w >= 0) out[no++] = w;
  let r = '\u0001lzw1\u0001';
  for (let j = 0; j < no; j += 8192) r += String.fromCharCode.apply(null, Array.from(out.subarray(j, Math.min(no, j + 8192)), (v) => v + 32));
  return r;
}
let texto = '';
for (let i = 0; i < 200000; i++) texto += String.fromCharCode(33 + ((i * 7919 + (i >> 3)) % 90));
[gera(50), gera(3000), texto, 'abcabcabc'.repeat(5000)].forEach((s) => assert.strictEqual(A.comprime(s), referencia(s), 'saída igual à de referência (' + s.length + ' caracteres)'));
console.log('ok armazem: mesma saída da referência');
