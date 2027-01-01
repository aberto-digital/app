// AbertoCore: notificações push. Quem cifra e envia é o serviço ad-push (Web Push/VAPID).
const SVC = () => $os.getenv("ABERTOCORE_PUSH_URL") || "http://ad-push:3000"

function chavePublica() {
  const res = $http.send({ url: SVC() + "/chave", method: "GET", timeout: 5 })
  if (res.statusCode !== 200 || !res.json || !res.json.publicKey) throw new Error("Serviço de notificações indisponível.")
  return res.json.publicKey
}

// tipo: "mensagem" (cliente escreveu) ou "ia" (avisos do Assistente). Cada aparelho pode desligar um dos dois.
// Devolve o detalhe: quantas inscrições havia, quantas receberam, quais expiraram e por que as outras falharam.
function envia(app, empresaId, tipo, mensagem) {
  const r0 = { inscritas: 0, enviadas: 0, expiradas: 0, falhas: [] }
  let inscs = []
  try { inscs = app.findRecordsByFilter("push_inscricoes", "empresa = {:e}", "", 200, 0, { e: empresaId }) } catch (e) { return r0 }
  inscs = inscs.filter((r) => { let p = {}; try { p = JSON.parse(r.getString("prefs") || "{}") || {} } catch (e) {} return p[tipo] !== false })
  r0.inscritas = inscs.length
  if (!inscs.length) return r0
  let res
  try {
    res = $http.send({
      url: SVC() + "/envia", method: "POST", timeout: 8,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        inscricoes: inscs.map((r) => ({ endpoint: r.getString("endpoint"), p256dh: r.getString("p256dh"), auth: r.getString("auth") })),
        mensagem: mensagem,
      }),
    })
  } catch (e) { app.logger().warn("push: serviço fora do ar", "erro", String(e)); r0.falhas.push({ status: 0, msg: "serviço de notificações fora do ar" }); return r0 }
  const j = res.json || {}
  if (res.statusCode !== 200) r0.falhas.push({ status: res.statusCode, msg: "serviço de notificações respondeu com erro" })
  ;(j.expiradas || []).forEach((ep) => {
    try { app.delete(app.findFirstRecordByFilter("push_inscricoes", "endpoint = {:p}", { p: ep })) } catch (e) {}
  })
  r0.enviadas = j.enviadas || 0
  r0.expiradas = (j.expiradas || []).length
  r0.falhas = r0.falhas.concat(j.falhas || [])
  return r0
}
function notifica(app, empresaId, tipo, mensagem) { return envia(app, empresaId, tipo, mensagem).enviadas }

function lerDados(rec) { try { return JSON.parse(rec.getString("dados") || "{}") || {} } catch (e) { return {} } }

function ultimaDoCliente(d) {
  const ms = ((d && d.msgs) || []).filter((m) => m.de === "cli")
  return ms.length ? ms[ms.length - 1] : null
}

// chamada pelos hooks de contatos: avisa se chegou mensagem nova do cliente
function avisaMensagemNova(app, rec, antes) {
  const d = lerDados(rec)
  if (d.ignorado) return // contato ignorado: sem aviso
  const nova = ultimaDoCliente(d)
  if (!nova || !nova.ts || Date.now() - nova.ts > 10 * 60000) return
  const velha = antes ? ultimaDoCliente(lerDados(antes)) : null
  if (velha && (velha.ts || 0) >= nova.ts) return
  const txt = String(nova.txt || "").replace(/^Assunto: /, "").replace(/\s+/g, " ").trim()
  notifica(app, rec.getString("empresa"), "mensagem", {
    titulo: (d.nome || "Novo contato") + (d.canal ? " · " + d.canal : ""),
    corpo: txt.length > 160 ? txt.slice(0, 157) + "…" : (txt || "Nova mensagem"),
    url: "/#mensagens",
    tag: "c" + rec.getInt("local_id"),
    contato: rec.getInt("local_id"),
    alvo: { c: rec.getInt("local_id"), m: nova.ts }, // o que o clique abre (abreAlvo no index.html)
  })
}

module.exports = { chavePublica, envia, notifica, avisaMensagemNova }
