// O ZIP oferecido em Buscar leads tem que ser a extensão do repositório, na versão que a tela mostra.
// Rodar: node tests/extensao/pacote.test.js   (falhou? rode extensao/empacota.sh e atualize VERSAO_EXT)
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), assert = require('assert')
const raiz = path.resolve(__dirname, '../..'), zip = path.join(raiz, 'downloads/extensao-abertocore.zip')
const noZip = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter((n) => n && !n.endsWith('/')).sort()
const naPasta = fs.readdirSync(path.join(raiz, 'extensao')).filter((n) => !/\.(md|sh)$/.test(n)).map((n) => 'abertocore-extensao/' + n).sort()
assert.deepStrictEqual(noZip, naPasta)
noZip.forEach((n) => assert.ok(execFileSync('unzip', ['-p', zip, n]).equals(fs.readFileSync(path.join(raiz, 'extensao', path.basename(n)))), n + ' está diferente no ZIP'))
const versao = JSON.parse(fs.readFileSync(path.join(raiz, 'extensao/manifest.json'), 'utf8')).version
assert.ok(fs.readFileSync(path.join(raiz, 'core/busca-leads-ui.js'), 'utf8').includes("VERSAO_EXT = '" + versao + "'"), 'VERSAO_EXT não é ' + versao)
console.log('ok - ZIP igual à pasta da extensão, versão ' + versao)
