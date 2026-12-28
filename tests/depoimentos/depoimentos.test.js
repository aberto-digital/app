// Testes dos depoimentos do site (infra/pocketbase/pb_hooks/depoimentos.js).
// Rodar: node tests/depoimentos/depoimentos.test.js
const path = require('path')
const assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
const D = require(path.join(global.__hooks, 'depoimentos.js'))

// @ do Instagram: aceita @, sem @ e link do perfil; recusa o que não for nome de usuário
assert.strictEqual(D.arroba('@ana.exemplo'), 'ana.exemplo')
assert.strictEqual(D.arroba('  ana_1 '), 'ana_1')
assert.strictEqual(D.arroba('https://www.instagram.com/ana.exemplo/'), 'ana.exemplo')
assert.strictEqual(D.arroba(''), '')
assert.strictEqual(D.arroba('@'), '')
assert.strictEqual(D.arroba('ana exemplo'), '')
assert.strictEqual(D.arroba('a'.repeat(31)), '')
assert.strictEqual(D.arroba('<script>'), '')

// link do post: só instagram.com
assert.strictEqual(D.linkInstagram('https://www.instagram.com/reel/ABC123/'), 'https://www.instagram.com/reel/ABC123/')
assert.strictEqual(D.linkInstagram('instagram.com/p/XYZ'), 'https://instagram.com/p/XYZ')
assert.strictEqual(D.linkInstagram('https://evil.com/instagram.com/x'), '')
assert.strictEqual(D.linkInstagram('https://instagram.com.evil.com/x'), '')
assert.strictEqual(D.linkInstagram('javascript:alert(1)'), '')
assert.strictEqual(D.linkInstagram(''), '')

// tipo da mídia pela extensão
assert.strictEqual(D.tipoMidia('foto.JPG'), 'foto')
assert.strictEqual(D.tipoMidia('x.png'), 'foto')
assert.strictEqual(D.tipoMidia('v.mov'), 'video')
assert.strictEqual(D.tipoMidia('v.mp4'), 'video')
assert.strictEqual(D.tipoMidia('x.exe'), '')
assert.strictEqual(D.tipoMidia(''), '')

// lista pública: só campos públicos, com média e distribuição
function rec(o) {
  return {
    id: o.id,
    getString: (k) => (k === 'created' ? '2026-12-20 10:00:00.000Z' : o[k] == null ? '' : String(o[k])),
    getInt: (k) => o[k] || 0,
    getBool: (k) => !!o[k],
  }
}
const lista = D.publica([
  rec({ id: 'a', nome: 'Ana C.', instagram: 'ana.exemplo', nota: 5, texto: 'ótimo', status: 'aprovado', origem: 'qr', midia: 'foto_abc.jpg', midia_tipo: 'foto' }),
  rec({ id: 'b', nome: 'Bia M.', instagram: 'bia.exemplo', nota: 4, texto: 'bom', status: 'aprovado', marcou: true }),
])
assert.strictEqual(lista.total, 2)
assert.strictEqual(lista.media, 4.5)
assert.deepStrictEqual(lista.dist, { 1: 0, 2: 0, 3: 0, 4: 1, 5: 1 })
assert.strictEqual(lista.itens[0].midia, '/api/files/depoimentos/a/foto_abc.jpg')
assert.strictEqual(lista.itens[1].midia, '')
assert.ok(!('origem' in lista.itens[0]) && !('status' in lista.itens[0]) && !('marcou' in lista.itens[0]), 'a lista pública não expõe dados internos')
assert.strictEqual(D.publica([]).media, 0)
console.log('depoimentos: ok')
