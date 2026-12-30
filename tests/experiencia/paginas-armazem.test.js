/* Toda página que lê os dados do app (core/dados.js) precisa carregar core/armazem.js antes de qualquer outro script:
   no celular os dados grandes ficam comprimidos e, sem ele, a página (ex.: Auditoria) não acha o contato e não carrega. */
const fs = require('fs'), path = require('path'), assert = require('assert');
const raiz = path.resolve(__dirname, '../..');
const paginas = require('child_process').execSync('git ls-files "*.html"', { cwd: raiz }).toString().split('\n').filter(Boolean);
let n = 0;
paginas.forEach((p) => {
  const s = fs.readFileSync(path.join(raiz, p), 'utf8');
  if (!/core\/dados\.js/.test(s)) return;
  n++;
  const scripts = [...s.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
  const iArm = scripts.findIndex((x) => /core\/armazem\.js/.test(x));
  assert(iArm >= 0, p + ' lê os dados do app mas não carrega core/armazem.js');
  const iDados = scripts.findIndex((x) => /core\/dados\.js/.test(x));
  assert(iArm < iDados, p + ': armazem.js precisa vir antes de dados.js');
  assert.strictEqual(iArm, 0, p + ': armazem.js deve ser o primeiro script com src');
});
assert(n >= 5, 'esperava achar ao menos 5 páginas, achei ' + n);
console.log('ok ' + n + ' páginas carregam o armazenamento comprimido');
