// AbertoCore: recompensas e indicações para a IA interna.
// Só lê: monta um texto curto com as regras da empresa, quem indicou quem, os códigos e o que cada cliente tem a receber.
// Os dados vêm do que o app grava em configuracoes.dados.fid e em contatos[].fid (regras em core/fidelidade.js).

const MAX_LINHAS = 60

function lerDados(rec) {
  try { return JSON.parse(rec.getString("dados") || "{}") || {} } catch (e) { return {} }
}
function dataCurta(iso) { return iso ? String(iso).slice(8, 10) + "/" + String(iso).slice(5, 7) : "" }
function vale(v) { return v === "servico" ? "só serviços" : v === "produto" ? "só produtos" : "serviços e produtos" }
const SITUACAO = { enviado: "aguardando a 1ª compra", fechou: "fechou", expirou: "código venceu" }

// fid: S.fid da empresa; contatos: lista de contatos (com c.id e c.fid)
function texto(fid, contatos) {
  fid = fid || {}
  const cfg = fid.cfg || {}, rc = cfg.recompensa || {}, ri = cfg.indicacao || {}, rk = cfg.codigo || {}
  const nome = (id) => { const c = contatos.filter((x) => x.id === id)[0]; return c ? c.nome + " (#" + c.id + ")" : "contato removido" }
  const L = []
  L.push("Regras: a cada " + (rc.sessoes || 3) + " atendimentos o cliente ganha \"" + (rc.brinde || "Personalização") + "\" (vale para " + vale(rc.vale) + (rc.ativo === false ? ", DESLIGADA" : "") + "). " +
    "Quem indica " + (ri.amigos || 3) + " amigos que fecham a 1ª compra em até " + (ri.dias || 30) + " dias ganha " + (ri.tipo === "brinde" ? "o brinde \"" + (ri.brinde || "Brinde da casa") + "\"" : (ri.descontoProxima == null ? 50 : ri.descontoProxima) + "% na próxima sessão") +
    " (vale para " + vale(ri.vale) + (ri.ativo === false ? ", DESLIGADA" : "") + "). O indicado ganha " + (rk.desconto == null ? 10 : rk.desconto) + "% na 1ª compra, com código válido por " + (rk.validadeDias || 30) + " dias.")
  const inds = Array.isArray(fid.indicacoes) ? fid.indicacoes : []
  inds.slice(-25).forEach((i) => {
    L.push("Indicação: " + nome(i.indicador) + " indicou " + nome(i.indicado) + " | código " + i.codigo + " | " + (SITUACAO[i.status] || i.status) +
      (i.status === "enviado" ? " até " + dataCurta(i.validoAte) : "") + (i.premiado ? " | já premiou quem indicou" : ""))
  })
  const comCodigo = contatos.filter((c) => c.fid && c.fid.codigo)
  if (comCodigo.length) L.push("Códigos pessoais dos clientes: " + comCodigo.slice(0, 40).map((c) => c.nome + " " + c.fid.codigo).join("; "))
  contatos.forEach((c) => {
    const f = c.fid || {}
    const brindes = (f.brindes || []).filter((b) => !b.usadoEm).map((b) => b.nome)
    const desc = f.descontoProxima && !f.descontoProxima.usadoEm ? f.descontoProxima.pct + "% na próxima sessão" : ""
    const a = brindes.concat(desc ? [desc] : [])
    if (a.length && L.length < MAX_LINHAS) L.push("A receber: " + c.nome + " (#" + c.id + ") tem " + a.join(" e ") + " | " + (f.sessoes || []).length + " atendimentos")
  })
  return L.slice(0, MAX_LINHAS).join("\n")
}

// Texto para o prompt da IA interna (vazio se a empresa ainda não usa o recurso).
function paraPrompt(app, empresaId, contatos) {
  let fid = null
  try { fid = lerDados(app.findFirstRecordByFilter("configuracoes", "empresa = {:e}", { e: empresaId })).fid } catch (e) {}
  const temContato = contatos.some((c) => c.fid && ((c.fid.sessoes || []).length || c.fid.codigo))
  if (!temContato && !(fid && ((fid.indicacoes || []).length || Object.keys(fid.cfg || {}).length))) return ""
  return texto(fid, contatos)
}

module.exports = { texto, paraPrompt }
