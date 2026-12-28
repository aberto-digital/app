// AbertoCore: funções de apoio das rotas da busca de leads (busca_leads.pb.js e busca_ext.pb.js).
// O PocketBase roda cada rota isolada: função declarada no topo de um .pb.js NÃO existe dentro da rota.
// Por isso ficam aqui, e cada rota carrega com require.

function exigePlus(e, B, alteraPerfil) {
  const emp = e.auth.getString("empresa")
  const plano = B.planoLeads($app, emp)
  if (!plano.plus) throw new ForbiddenError("A busca de leads é um recurso plus. Fale com a abertodigital para ligar.")
  if (alteraPerfil && e.auth.getString("papel") === "equipe") throw new ForbiddenError("Só o dono da conta altera as buscas.")
  return { emp: emp, plano: plano }
}
function doEmpresa(rec, emp) { if (rec.getString("empresa") !== emp) throw new NotFoundError(); return rec }
function lerJson(rec, k, p) { try { const v = JSON.parse(rec.getString(k) || "null"); return v == null ? p : v } catch (e) { return p } }

function donoComPlus(e) {
  const B = require(`${__hooks}/busca_leads.js`)
  const emp = e.auth.getString("empresa")
  if (!B.planoLeads($app, emp).plus) throw new ForbiddenError("A busca de leads é um recurso plus.")
  if (e.auth.getString("papel") === "equipe") throw new ForbiddenError("Só o dono da conta conecta a extensão.")
  return emp
}
function agencia(e) {
  try { return $app.findRecordById("empresas", e.auth.getString("empresa")).getString("nome") === "abertodigital" && e.auth.getString("papel") !== "equipe" } catch (er) { return false }
}
function daExtensao(e) {
  const X = require(`${__hooks}/busca_ext.js`)
  const ext = X.autentica($app, e.request.header.get("X-Ext-Token") || "")
  if (!ext) throw new UnauthorizedError("Extensão não conectada. Conecte de novo pelo app.")
  const B = require(`${__hooks}/busca_leads.js`)
  if (!B.planoLeads($app, ext.getString("empresa")).plus) throw new ForbiddenError("A busca de leads não está ligada para esta empresa.")
  return ext
}

module.exports = { exigePlus, doEmpresa, lerJson, donoComPlus, agencia, daExtensao }
