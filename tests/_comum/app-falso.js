// PocketBase falso em memória para testar os módulos de infra/pocketbase/pb_hooks.
// Entende só o que os hooks usam nos filtros: = != ~ >= <= > <, && e ||, parênteses,
// parâmetros {:x}, textos 'assim' e números. Cada coleção é uma lista de Rec.
const path = require('path')

class Rec {
  constructor(v, col) { this.v = Object.assign({}, v); this.id = this.v.id || ('r' + Math.random().toString(36).slice(2, 10)); this.v.id = this.id; this.col = col || (v && v.__col) || '' }
  set(k, x) { this.v[k] = k === 'dados' && x && typeof x === 'object' ? JSON.stringify(x) : x }
  get(k) { return this.v[k] }
  getString(k) { return this.v[k] == null ? '' : String(this.v[k]) }
  getInt(k) { return Math.trunc(+this.v[k]) || 0 }
  getBool(k) { return !!this.v[k] }
}

function valor(tok, rec, params) {
  tok = tok.trim()
  const p = tok.match(/^\{:(\w+)\}$/); if (p) return params[p[1]]
  const s = tok.match(/^'(.*)'$/); if (s) return s[1]
  if (/^-?\d+(\.\d+)?$/.test(tok)) return Number(tok)
  if (tok === 'true') return true
  if (tok === 'false') return false
  const v = rec.v[tok]
  return v == null ? '' : v
}

// divide por um operador lógico fora de parênteses e de aspas
function parte(f, op) {
  const out = []; let nivel = 0, q = false, ini = 0
  for (let i = 0; i < f.length; i++) {
    const c = f[i]
    if (c === "'") q = !q
    if (q) continue
    if (c === '(') nivel++
    else if (c === ')') nivel--
    else if (nivel === 0 && f.startsWith(op, i)) { out.push(f.slice(ini, i)); ini = i + op.length; i += op.length - 1 }
  }
  out.push(f.slice(ini))
  return out
}

function casa(rec, filtro, params) {
  filtro = String(filtro || '').trim()
  if (!filtro) return true
  const ou = parte(filtro, '||'); if (ou.length > 1) return ou.some((x) => casa(rec, x, params))
  const e = parte(filtro, '&&'); if (e.length > 1) return e.every((x) => casa(rec, x, params))
  if (filtro[0] === '(' && filtro[filtro.length - 1] === ')') return casa(rec, filtro.slice(1, -1), params)
  const m = filtro.match(/^(.+?)\s*(!=|>=|<=|=|~|>|<)\s*(.+)$/)
  if (!m) throw new Error('filtro não suportado pelo app falso: ' + filtro)
  const a = valor(m[1], rec, params || {}), b = valor(m[3], rec, params || {})
  switch (m[2]) {
    case '=': return String(a) === String(b)
    case '!=': return String(a) !== String(b)
    case '~': return String(a).toLowerCase().indexOf(String(b).toLowerCase()) >= 0
    case '>=': return a >= b
    case '<=': return a <= b
    case '>': return a > b
    default: return a < b
  }
}

function criaApp(inicial) {
  const cols = {}
  Object.keys(inicial || {}).forEach((n) => { cols[n] = inicial[n].map((r) => (r instanceof Rec ? r : new Rec(r, n))); cols[n].forEach((r) => { r.col = n }) })
  const memoria = new Map()
  const logs = []
  const app = {
    cols, logs,
    logger: () => ({ warn: (...a) => logs.push(['warn', ...a]), info: (...a) => logs.push(['info', ...a]), error: (...a) => logs.push(['error', ...a]) }),
    store: () => ({ get: (k) => memoria.get(k), set: (k, v) => memoria.set(k, v), remove: (k) => memoria.delete(k), has: (k) => memoria.has(k) }),
    findCollectionByNameOrId: (n) => ({ __col: n }),
    findFirstRecordByFilter: (c, f, p) => { const r = (cols[c] || []).find((x) => casa(x, f, p)); if (!r) throw new Error('sql: no rows in result set'); return r },
    findRecordsByFilter: (c, f, ordem, limite, desloca, p) => {
      let l = (cols[c] || []).filter((x) => casa(x, f, p))
      if (ordem) { const campo = String(ordem).replace(/^[-+]/, ''), desc = String(ordem)[0] === '-'; l = l.slice().sort((x, y) => (x.v[campo] > y.v[campo] ? 1 : x.v[campo] < y.v[campo] ? -1 : 0) * (desc ? -1 : 1)) }
      l = l.slice(desloca || 0)
      return limite ? l.slice(0, limite) : l
    },
    findRecordById: (c, id) => { const r = (cols[c] || []).find((x) => x.id === id); if (!r) throw new Error('sql: no rows in result set'); return r },
    save: (r) => { const c = r.col || (r.v && r.v.__col); if (!c) throw new Error('registro sem coleção'); cols[c] = cols[c] || []; if (cols[c].indexOf(r) < 0) cols[c].push(r); r.col = c },
  }
  return app
}

// Prepara o ambiente global que os hooks esperam (Record, $os, $http, $security, __hooks).
function ambiente(opcoes) {
  opcoes = opcoes || {}
  global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
  global.Record = class extends Rec { constructor(col) { super({}, col && col.__col) } }
  global.$os = { getenv: () => '' }
  global.sleep = () => {}
  global.$http = { send: opcoes.http || (() => { throw new Error('$http.send não esperado neste teste') }) }
  global.$security = { hs256: opcoes.hs256 || (() => ''), sha256: (s) => 'h:' + s, equal: (a, b) => a === b }
  global.BadRequestError = class extends Error {}
  global.NotFoundError = class extends Error {}
  global.ForbiddenError = class extends Error {}
}

// dia útil (seg a sex) a n dias úteis de hoje em Brasília, calculado de forma independente dos hooks
function diaUtil(n, base) {
  const t = new Date((base || Date.now()) - 3 * 3600000)
  while (n > 0) { t.setUTCDate(t.getUTCDate() + 1); const w = t.getUTCDay(); if (w !== 0 && w !== 6) n-- }
  return t.toISOString().slice(0, 10)
}

module.exports = { Rec, criaApp, ambiente, casa, diaUtil }
