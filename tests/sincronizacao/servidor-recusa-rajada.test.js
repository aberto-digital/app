// O servidor recusa apagar mais de 5 contatos/eventos/produtos da mesma pessoa em 10 minutos (protege_apagar.pb.js).
// Rodar: node tests/sincronizacao/servidor-recusa-rajada.test.js
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm')
let handler = null
const mem = new Map()
class ForbiddenError extends Error {}
const ctx = { onRecordDeleteRequest: (h) => { handler = h }, $app: { store: () => ({ get: (k) => mem.get(k), set: (k, v) => mem.set(k, v) }) }, ForbiddenError, console, Date }
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../infra/pocketbase/pb_hooks/protege_apagar.pb.js'), 'utf8'), ctx)
const chama = (id) => { let passou = false; try { handler({ auth: { id }, collection: { name: 'contatos' }, next() { passou = true } }) } catch (e) { return e instanceof ForbiddenError ? 'recusado' : 'erro ' + e } return passou ? 'ok' : 'nada' }
const r = []; for (let i = 0; i < 8; i++) r.push(chama('u1'))
assert.deepStrictEqual(r, ['ok', 'ok', 'ok', 'ok', 'ok', 'recusado', 'recusado', 'recusado'])
assert.strictEqual(chama('u2'), 'ok') // outra pessoa não é afetada
console.log('2 ok')
