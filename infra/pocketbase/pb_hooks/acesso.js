// AbertoCore: quem pode o quê nas rotas do servidor (carregado com require dentro de cada rota,
// porque o PocketBase roda cada rota isolada e função do topo de um .pb.js não existe lá dentro).
//   ehAgencia(app, auth)   dono ou administrador da empresa "abertodigital" (a agência), nunca a equipe
//   podeConfigurar(auth)   dono ou administrador da conta (a equipe só atende)
//   exigeChaveSync(e)      rotas da planilha de leads: cabeçalho X-Sync-Key igual à chave da coleção leads_sync
// A agência é reconhecida pelo nome exato da empresa. empresas.updateRule é nulo (ninguém altera o nome
// pela API); se essa regra um dia for aberta, trocar este critério por um campo próprio.

function ehAgencia(app, auth) {
  if (!auth || auth.getString("papel") === "equipe") return false
  try { return app.findRecordById("empresas", auth.getString("empresa")).getString("nome") === "abertodigital" } catch (e) { return false }
}

function podeConfigurar(auth) { return auth.getString("papel") !== "equipe" }

function exigeChaveSync(e) {
  let chave = ""
  try { chave = e.app.findRecordsByFilter("leads_sync", "chave != ''", "", 1, 0)[0].getString("chave") } catch (er) { chave = "" }
  const enviada = e.request.header.get("X-Sync-Key") || ""
  if (!chave || chave.length < 24 || !$security.equal(chave, enviada)) throw new ForbiddenError("Chave inválida.")
}

module.exports = { ehAgencia, podeConfigurar, exigeChaveSync }
