// Navegador e servidor falsos para rodar core/nuvem.js (sincronização) dentro de um vm, sem tela.
// - localStorage em memória; setTimeout capturado (rodaTimers dispara os pendentes);
// - document.readyState = 'loading' e nunca fica pronto: a tela (iniciaUI) não é criada;
// - fetch responde a API do PocketBase em memória (lista, cria, altera, apaga) e recusa
//   (empresa, local_id) repetido em contatos, como o índice único do servidor.
const fs = require('fs')
const path = require('path')
const vm = require('vm')

function criaServidor(inicial) {
  const col = Object.assign({ contatos: [], eventos: [], produtos: [], configuracoes: [], empresas: [{ id: 'E', nome: 'Cliente X', perfil: {} }] }, inicial || {})
  let seq = 0, emVoo = 0
  const chamadas = []
  function resposta(status, corpo) { return { ok: status < 400, status, json: () => Promise.resolve(corpo) } }
  function fetch(url, op) {
    op = op || {}
    emVoo++
    return new Promise((res) => setImmediate(() => {
      emVoo--
      const u = new URL(url), p = u.pathname.split('/').filter(Boolean) // api collections <col> records [id]
      const metodo = (op.method || 'GET').toUpperCase()
      chamadas.push(metodo + ' ' + u.pathname)
      if (p[0] !== 'api' || p[1] !== 'collections') return res(resposta(404, { message: 'rota não existe no servidor falso: ' + u.pathname }))
      const nome = p[2], lista = col[nome]
      if (!lista) return res(resposta(404, { message: 'coleção desconhecida ' + nome }))
      const id = p[4]
      const corpo = op.body ? JSON.parse(op.body) : {}
      if (metodo === 'GET' && !id) return res(resposta(200, { items: JSON.parse(JSON.stringify(lista)), totalPages: 1 }))
      if (metodo === 'GET') { const r = lista.find((x) => x.id === id); return res(r ? resposta(200, JSON.parse(JSON.stringify(r))) : resposta(404, { message: 'não achou' })) }
      if (metodo === 'POST') {
        if (nome === 'contatos' && lista.some((x) => x.empresa === corpo.empresa && x.local_id === corpo.local_id)) return res(resposta(400, { message: 'Failed to create record.', data: { local_id: { code: 'validation_not_unique' } } }))
        const r = Object.assign({ id: 'srv' + (++seq) }, corpo); lista.push(r); return res(resposta(200, JSON.parse(JSON.stringify(r))))
      }
      if (metodo === 'PATCH') { const r = lista.find((x) => x.id === id); if (!r) return res(resposta(404, { message: 'não achou' })); Object.assign(r, corpo); return res(resposta(200, JSON.parse(JSON.stringify(r)))) }
      if (metodo === 'DELETE') { const i = lista.findIndex((x) => x.id === id); if (i >= 0) lista.splice(i, 1); return res({ ok: true, status: 204, json: () => Promise.resolve(null) }) }
      return res(resposta(405, { message: 'método não suportado' }))
    }))
  }
  return { col, fetch, chamadas, emVoo: () => emVoo }
}

function criaNavegador(servidor, opcoes) {
  opcoes = opcoes || {}
  const mem = new Map(), memSessao = new Map(), timers = []
  class Storage {
    setItem(k, v) { mem.set(k, String(v)) }
    getItem(k) { return mem.has(k) ? mem.get(k) : null }
    removeItem(k) { mem.delete(k) }
  }
  const localStorage = new Storage()
  const sessionStorage = { getItem: (k) => (memSessao.has(k) ? memSessao.get(k) : null), setItem: (k, v) => memSessao.set(k, String(v)), removeItem: (k) => memSessao.delete(k) }
  const eventos = []
  const janela = { addEventListener() {}, removeEventListener() {}, dispatchEvent: (e) => { eventos.push(e); return true }, parent: null, matchMedia: () => ({ matches: false }) }
  janela.parent = janela
  const ctx = {
    window: janela, localStorage, sessionStorage, Storage, fetch: servidor.fetch,
    document: { readyState: 'loading', addEventListener() {}, createElement: () => ({}), querySelector: () => null, body: { appendChild() {} }, head: { appendChild() {} } },
    location: { search: '', pathname: '/', reload() { ctx.__recarregou = (ctx.__recarregou || 0) + 1 } },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail } },
    setTimeout: (f) => { timers.push(f); return timers.length }, clearTimeout: (id) => { if (id) timers[id - 1] = null },
    console, JSON, Object, Array, Date, Math, Promise, String, Number, Error, parseInt, parseFloat, isFinite, encodeURIComponent, URL,
    confirm: () => false, alert() {},
  }
  ctx.globalThis = ctx
  vm.createContext(ctx)
  const fonte = fs.readFileSync(path.resolve(__dirname, '../../core/nuvem.js'), 'utf8')
  if (opcoes.antes) opcoes.antes(localStorage)
  vm.runInContext(fonte, ctx, { filename: 'core/nuvem.js' })
  async function espera() { for (let i = 0; i < 6; i++) { do { await new Promise((r) => setImmediate(r)) } while (servidor.emVoo() > 0) } }
  async function rodaTimers() { const l = timers.splice(0).filter(Boolean); l.forEach((f) => f()); await espera() }
  const ler = (k) => { try { return JSON.parse(localStorage.getItem(k)) } catch (e) { return null } }
  return { ctx, Nuvem: ctx.window.Nuvem, localStorage, copia: () => Array.from(mem.entries()), ler, espera, rodaTimers, eventos, pendentes: () => timers.filter(Boolean).length }
}

module.exports = { criaServidor, criaNavegador }
