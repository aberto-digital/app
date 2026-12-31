// O PocketBase roda cada rota isolada: o que é declarado no topo de um .pb.js não existe dentro dela
// (vira o erro genérico "Something went wrong"). As funções de apoio ficam em busca_rotas.js.
const fs = require('fs'), path = require('path'), assert = require('assert')
const dir = path.join(__dirname, '../../infra/pocketbase/pb_hooks')
for (const f of ['busca_leads.pb.js', 'busca_ext.pb.js', 'equipe.pb.js']) {
  const s = fs.readFileSync(path.join(dir, f), 'utf8')
  const topo = s.split('\n').filter((l) => /^(async\s+)?(function|const|let|var|class)\b/.test(l))
  assert.deepStrictEqual(topo, [], f + ': declaração no topo não existe dentro das rotas: ' + topo.join(' | '))
  for (const bloco of s.split(/^(?=routerAdd\(|cronAdd\()/m).slice(1)) {
    if (/\bR\.\w+\(/.test(bloco)) assert.ok(/const R = require\(/.test(bloco), f + ': rota usa R sem carregar: ' + bloco.split('\n')[0])
  }
  console.log('ok ' + f)
}
