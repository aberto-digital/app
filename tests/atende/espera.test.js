// Tempo de espera da IA: curto espera na hora, longo vai para a fila ia_esperas e responde uma vez só.
// Rodar: node tests/atende/espera.test.js
const path = require('path'), assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
const dormiu = []; global.sleep = (ms) => dormiu.push(ms)
const A = require(global.__hooks + '/atende.js')
let fila, contato, cfg, seq = 0
const campos = (o) => ({ id: o.id, o, getString: (k) => typeof o[k] === 'object' ? JSON.stringify(o[k]) : String(o[k] || ''), getFloat: (k) => +o[k] || 0, set: (k, v) => { o[k] = v } })
global.Record = function () { return campos({ id: 'e' + (++seq) }) }
const app = {
  logger: () => ({ warn() {} }), findCollectionByNameOrId: (n) => n,
  findFirstRecordByFilter: (c, f, p) => { if (c === 'configuracoes') return campos({ dados: { ia: cfg } }); const r = fila.find((x) => x.o.contato === p.c); if (!r) throw new Error('vazio'); return r },
  findRecordsByFilter: (c, f, s, l, o, p) => fila.filter((x) => x.o.ate <= p.t),
  findRecordById: (c, id) => { const r = c === 'contatos' ? contato : fila.find((x) => x.id === id); if (!r) throw new Error('vazio'); return r },
  save: (r) => { if (!fila.includes(r)) fila.push(r) }, delete: (r) => { fila = fila.filter((x) => x !== r) }, runInTransaction: (f) => f(app),
}
const novo = (espera, msgs) => { fila = []; dormiu.length = 0; cfg = { espera }; contato = campos({ id: 'c1', dados: { msgs: msgs || [{ de: 'cli', txt: 'oi', ts: 1 }] } }) }
const vence = () => fila.forEach((x) => { x.o.ate = Date.now() - 1 })
let ok = 0
function t(n, f) { try { f(); ok++; console.log('ok -', n) } catch (e) { console.log('FALHOU -', n, '\n ', e.message); process.exitCode = 1 } }
t('limites: vazio vale 10, negativo vale 0, teto de 1 hora', () => { assert.deepStrictEqual([undefined, '', -3, 0, 45, 99999].map((espera) => A.segundosDeEspera({ espera })), [10, 10, 0, 0, 45, 3600]) })
t('até 20 s continua esperando na hora, sem fila', () => { novo(20); assert.strictEqual(A.aguardaRajada(app, 'E', contato), contato); assert.deepStrictEqual(dormiu, [20000]); assert.strictEqual(fila.length, 0) })
t('acima de 20 s vai para a fila sem segurar a Meta', () => { novo(90); assert.strictEqual(A.aguardaRajada(app, 'E', contato), null); assert.deepStrictEqual(dormiu, []); assert.ok(Math.abs(fila[0].o.ate - Date.now() - 90000) < 2000) })
t('mensagem nova recomeça a contagem, com um registro só', () => { novo(90); A.aguardaRajada(app, 'E', contato); vence(); A.aguardaRajada(app, 'E', contato); assert.strictEqual(fila.length, 1); assert.ok(fila[0].o.ate > Date.now() + 80000) })
t('não responde antes da hora', () => { let n = 0; assert.strictEqual(A.respondeEsperas(app, () => n++), 0); assert.strictEqual(n, 0) })
t('na hora responde uma vez só', () => { vence(); let n = 0; A.respondeEsperas(app, () => n++); A.respondeEsperas(app, () => n++); assert.strictEqual(n, 1) })
t('equipe respondeu durante a espera: a IA fica quieta', () => { novo(90, [{ de: 'cli', ts: 1 }, { de: 'eq', ts: 2 }]); A.aguardaRajada(app, 'E', contato); vence(); let n = 0; A.respondeEsperas(app, () => n++); assert.strictEqual(n, 0); assert.strictEqual(fila.length, 0) })
t('fila indisponível: responde pela espera curta em vez de calar', () => { novo(90); const s = app.save; app.save = () => { throw new Error('sem tabela') }; try { assert.strictEqual(A.aguardaRajada(app, 'E', contato), contato) } finally { app.save = s } assert.deepStrictEqual(dormiu, [20000]) })
console.log(ok + ' testes passaram')
