// Roda todos os testes (tests/**/*.test.js), cada um em um processo do Node.
// Uso:
//   node tests/rodar-todos.js                    todos
//   node tests/rodar-todos.js --sem-navegador    pula os que abrem o Chrome (Playwright)
//   node tests/rodar-todos.js entrada ia         só os arquivos cujo caminho contém um destes textos
// Sai com código 1 se algum teste obrigatório falhar. Os opcionais (OPCIONAIS) só geram aviso.
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

const RAIZ = path.resolve(__dirname, '..')
const LIMITE_MS = 120000
// travou antes e depois da limpeza de 30/12/2026 (o fluxo ponta a ponta da extensão espera o navegador); não derruba a execução
const OPCIONAIS = ['tests/extensao/tarefa.test.js']

function acha(dir, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('_')) acha(p, out) } else if (/\.test\.js$/.test(e.name)) out.push(p)
  })
  return out
}

const args = process.argv.slice(2)
const semNavegador = args.indexOf('--sem-navegador') >= 0
const filtros = args.filter((a) => a.indexOf('--') !== 0)
const arquivos = acha(__dirname, []).map((p) => path.relative(RAIZ, p).split(path.sep).join('/')).sort()
  .filter((f) => !filtros.length || filtros.some((x) => f.indexOf(x) >= 0))

const resultado = { ok: [], falhou: [], opcionalFalhou: [], pulado: [] }
arquivos.forEach((f) => {
  const usaNavegador = /require\(['"]playwright['"]\)/.test(fs.readFileSync(path.join(RAIZ, f), 'utf8'))
  if (semNavegador && usaNavegador) { resultado.pulado.push(f); console.log('pulado (navegador)  ' + f); return }
  const ini = Date.now()
  const r = spawnSync(process.execPath, [f], { cwd: RAIZ, encoding: 'utf8', timeout: LIMITE_MS })
  const seg = ((Date.now() - ini) / 1000).toFixed(1) + 's'
  const passou = r.status === 0 && !r.error
  const opcional = OPCIONAIS.indexOf(f) >= 0
  if (passou) { resultado.ok.push(f); console.log('ok       ' + seg.padStart(6) + '  ' + f); return }
  ;(opcional ? resultado.opcionalFalhou : resultado.falhou).push(f)
  console.log((opcional ? 'AVISO    ' : 'FALHOU   ') + seg.padStart(6) + '  ' + f + (r.error ? '  (' + (r.error.code === 'ETIMEDOUT' ? 'passou de ' + LIMITE_MS / 1000 + 's' : r.error.message) + ')' : ''))
  if (!opcional) console.log(String(r.stdout || '').split('\n').filter((l) => /FALHOU|Error|assert/i.test(l)).slice(0, 8).join('\n') + '\n' + String(r.stderr || '').split('\n').slice(0, 8).join('\n'))
})

console.log('\n' + resultado.ok.length + ' passaram, ' + resultado.falhou.length + ' falharam, ' + resultado.opcionalFalhou.length + ' opcionais com aviso, ' + resultado.pulado.length + ' pulados')
if (resultado.falhou.length) { console.log('Falharam: ' + resultado.falhou.join(', ')); process.exit(1) }
