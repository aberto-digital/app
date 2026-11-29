// AbertoCore: funções de apoio das rotas de leads_auditoria.pb.js (carregadas com require).

function digitos(s) { return String(s || "").replace(/\D/g, "") }

// telefone sem o 55 do Brasil, para casar "(11) 99123-3627" com "+55 11 99123-3627"
function tel(s) {
  let d = digitos(s)
  if (d.length > 11 && d.indexOf("55") === 0) d = d.slice(2)
  return d.length >= 10 ? d : ""
}

function ig(s) {
  return String(s || "").trim().toLowerCase().replace(/^https?:\/\/(www\.)?instagram\.com\//, "").replace(/^@/, "").replace(/[\/?#].*$/, "")
}

function nome(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
}

// Grava as linhas que a planilha mandou. Devolve quantas foram criadas e atualizadas.
function grava(app, linhas) {
  const col = app.findCollectionByNameOrId("leads_auditoria")
  let novos = 0, atualizados = 0
  linhas.forEach((l) => {
    const id = String(l.id || "").trim()
    if (!id) return
    let rec
    try { rec = app.findFirstRecordByData("leads_auditoria", "lead_id", id) } catch (e) { rec = null }
    if (!rec) { rec = new Record(col); rec.set("lead_id", id); novos++ } else atualizados++
    rec.set("empresa", String(l.empresa || "").slice(0, 200))
    rec.set("tel", tel(l.tel))
    rec.set("ig", ig(l.ig))
    rec.set("dados", l.dados && typeof l.dados === "object" ? l.dados : {})
    app.save(rec)
  })
  return { novos: novos, atualizados: atualizados }
}

// Acha o lead de um contato do AbertoCore: telefone, depois @ do Instagram, depois nome do negócio.
function acha(app, q) {
  const t = tel(q.tel), g = ig(q.ig), n = nome(q.nome)
  const tenta = (campo, v) => {
    if (!v) return null
    try { return app.findRecordsByFilter("leads_auditoria", campo + " = {:v}", "", 2, 0, { v: v }) } catch (e) { return null }
  }
  let r = tenta("tel", t)
  if (r && r.length === 1) return { rec: r[0], por: "telefone" }
  r = tenta("ig", g)
  if (r && r.length === 1) return { rec: r[0], por: "instagram" }
  if (n) {
    const todos = app.findRecordsByFilter("leads_auditoria", "empresa != ''", "", 2000, 0)
    const iguais = todos.filter((x) => nome(x.getString("empresa")) === n)
    if (iguais.length === 1) return { rec: iguais[0], por: "nome" }
  }
  return null
}


// Resposta automática (não conta como resposta do lead)
const AUTO = /(mensagem autom|resposta autom|obrigad[oa] pel[oa] (seu )?contato|recebemos sua mensagem|seja bem[- ]vind|cart[aã]o de contato|esta [eé] uma confirma|no momento n[aã]o (estamos|posso|podemos)|retornaremos|hor[aá]rio de atendimento|estamos ausentes|fora do hor[aá]rio)/i

// Situação de cada conversa da agência, para a planilha de leads (script diário das 8h).
// Só leitura. "envios" = mensagens NOSSAS antes da 1ª resposta do lead (1ª DM e follow-ups).
function statusContatos(app) {
  let emp
  try { emp = app.findFirstRecordByData("empresas", "nome", "abertodigital") } catch (e) { return [] }
  const recs = app.findRecordsByFilter("contatos", "empresa = {:e}", "", 3000, 0, { e: emp.id })
  const out = []
  recs.forEach((rec) => {
    let d = {}
    try { d = JSON.parse(rec.getString("dados") || "{}") || {} } catch (e) { return }
    const msgs = (d.msgs || []).slice().sort((a, b) => (a.ts || 0) - (b.ts || 0))
    if (!msgs.length) return
    const envios = []
    let resp = null, ultima = null
    msgs.forEach((m) => {
      const txt = String(m.txt || "")
      if (m.de === "cli") {
        if (AUTO.test(txt) || /^📇/.test(txt)) return
        const x = { ts: m.ts || 0, txt: txt.replace(/\s+/g, " ").trim().slice(0, 200) }
        if (!resp) resp = x
        ultima = x
      } else if (m.de === "eq" && !resp) envios.push(m.ts || 0)
    })
    out.push({
      id: rec.getInt("local_id"),
      nome: d.nome || "", negocio: d.negocio || "",
      usuario: d.usuario || (d.lead && d.lead.insta) || "",
      tel: d.tel || rec.getString("telefone") || "",
      canal: d.canal || "",
      etapa: d.etapa || "", status: d.status || "", tipo: d.tipo || "",
      ignorado: !!d.ignorado, optout: !!d.optout, motivoPerda: d.motivoPerda || "",
      resumo: (d.ia && d.ia.resumo) || "", interesse: (d.ia && d.ia.interesse) || "",
      envios: envios.slice(0, 8), resp: resp, ultima: ultima,
    })
  })
  return out
}

module.exports = { grava, acha, statusContatos, tel, ig, nome }
