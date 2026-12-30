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

// Colunas da aba Leads que o editor da auditoria pode alterar (mesma lista do script da planilha).
const CAMPOS = ["Empresa", "Contato (pessoa)", "Ramo", "Serviço/produto", "Endereço", "Bairro", "Cidade", "UF", "País", "Nota Google", "Avaliações Google", "Seguidores Instagram", "Site",
  "Perfil no Google (achado)", "Google verificado", "Fotos no Google", "Responde avaliações", "Última avaliação (data)", "Novidades no Google (30 dias)",
  "Posição no Maps", "Horário e telefone no Google", "Serviço elogiado (tema)", "Instagram profissional", "Última postagem (data)",
  "Bio completa", "WhatsApp comercial", "Catálogo no WhatsApp", "Identidade visual igual", "Categoria e serviços no Google",
  "Agenda ou pedido online", "Plataforma de terceiros (qual)", "Concorrente principal", "Nota do concorrente", "Avaliações do concorrente"]

function lerDados(rec) {
  try { return JSON.parse(rec.getString("dados") || "{}") || {} } catch (e) { return {} }
}

// "5,0" e "5" contam como iguais; texto compara sem caixa nem espaços nas pontas
function igual(a, b) {
  const x = String(a == null ? "" : a).trim().toLowerCase(), y = String(b == null ? "" : b).trim().toLowerCase()
  if (x === y) return true
  const nx = parseFloat(x.replace(",", ".")), ny = parseFloat(y.replace(",", "."))
  return !isNaN(nx) && !isNaN(ny) && /^[\d.,]+$/.test(x) && /^[\d.,]+$/.test(y) && nx === ny
}

// Dados do lead para a equipe: o que veio da planilha, com as edições feitas no AbertoCore por cima (ainda não aplicadas na planilha).
function comEdicoes(d) {
  const out = Object.assign({}, d), ed = d._ed || {}
  Object.keys(ed).forEach((c) => { out[c] = ed[c].v })
  return out
}

// Edição feita na auditoria. Fica guardada em dados._ed até a planilha receber o valor (script das 8h e das 10h).
function edita(app, leadId, edicoes) {
  let rec
  try { rec = app.findFirstRecordByData("leads_auditoria", "lead_id", String(leadId)) } catch (e) { return null }
  const d = lerDados(rec), ed = d._ed || {}
  Object.keys(edicoes || {}).forEach((c) => {
    if (CAMPOS.indexOf(c) < 0) return
    ed[c] = { v: String(edicoes[c] == null ? "" : edicoes[c]).slice(0, 300), ts: Date.now() }
  })
  d._ed = ed
  rec.set("dados", d)
  app.save(rec)
  return comEdicoes(d)
}

// Edições que a planilha ainda precisa receber (script das 8h e das 10h).
function edicoesPendentes(app) {
  const out = []
  app.findRecordsByFilter("leads_auditoria", "id != ''", "", 3000, 0).forEach((rec) => {
    const ed = lerDados(rec)._ed || {}
    Object.keys(ed).forEach((c) => { if (CAMPOS.indexOf(c) >= 0) out.push({ lead_id: rec.getString("lead_id"), campo: c, valor: ed[c].v }) })
  })
  return out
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
    const novo = l.dados && typeof l.dados === "object" ? l.dados : {}
    // edições feitas no AbertoCore: somem quando a planilha já tem o mesmo valor; as demais continuam esperando
    const ed = lerDados(rec)._ed || {}
    Object.keys(ed).forEach((c) => { if (igual(novo[c], ed[c].v)) delete ed[c] })
    if (Object.keys(ed).length) novo._ed = ed
    rec.set("dados", novo)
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
    // auditoria que a equipe prometeu e ainda não foi enviada: marca da IA (auditoriaPedida) ou, nas conversas antigas, a promessa da IA no texto
    let pedida = d.auditoriaPedida || 0
    if (!pedida) msgs.forEach((m) => { if (m.de === "ia" && /prepar\w*\s+a\s+auditoria/i.test(String(m.txt || ""))) pedida = m.ts || 0 })
    if (pedida && msgs.some((m) => m.de === "eq" && (m.ts || 0) > pedida && /auditoria|audit/i.test(String(m.txt || "")) && !/^Auditoria de presença digital: nota/i.test(String(m.txt || "")))) pedida = 0
    out.push({
      auditoriaPedida: pedida,
      id: rec.getInt("local_id"),
      nome: d.nome || "", negocio: d.negocio || "",
      usuario: d.usuario || (d.lead && d.lead.insta) || "",
      tel: d.tel || rec.getString("telefone") || "",
      // dados básicos do lead (para a planilha criar a linha de um lead que nasceu no app, ex.: Buscar leads)
      lead: ((l) => ({ ramo: l.ramo || "", cidade: l.cidade || "", uf: l.uf || "", pais: l.pais || "", site: l.site || "", endereco: l.endereco || "", bairro: l.bairro || "", insta: l.insta || "", fonte: l.fonte || "" }))(d.lead || {}),
      canal: d.canal || "",
      etapa: d.etapa || "", status: d.status || "", tipo: d.tipo || "",
      ignorado: !!d.ignorado, optout: !!d.optout, motivoPerda: d.motivoPerda || "",
      resumo: (d.ia && d.ia.resumo) || "", interesse: (d.ia && d.ia.interesse) || "",
      envios: envios.slice(0, 8), resp: resp, ultima: ultima,
      // as últimas 6 mensagens dos dois lados (lead, equipe, IA/chatbot), para a planilha saber quem falou por último
      ultimas: msgs.filter((m) => m.de === "cli" || m.de === "eq" || m.de === "ia" || m.de === "bot")
        .filter((m) => !(m.de === "cli" && (AUTO.test(String(m.txt || "")) || /^📇/.test(String(m.txt || "")))))
        .slice(-6).map((m) => ({ ts: m.ts || 0, de: m.de, txt: String(m.txt || "").replace(/\s+/g, " ").trim().slice(0, 220) })),
    })
  })
  return out
}

// Leads novos da planilha viram contatos da Prospecção do AbertoCore da agência, já com score, oportunidade e demais dados
// do lead (o mesmo formato da importação de arquivo no app). Não repete quem já existe (telefone, @ ou nome do negócio):
// se o contato existe sem dados de lead, recebe os dados; se já tem, só atualiza score, oportunidade e serviços indicados.
function importaLeads(app, leads) {
  let emp
  try { emp = app.findFirstRecordByData("empresas", "nome", "abertodigital") } catch (e) { return { criados: 0, atualizados: 0, ignorados: 0, ids: [] } }
  const col = app.findCollectionByNameOrId("contatos")
  const todos = app.findRecordsByFilter("contatos", "empresa = {:e}", "", 0, 0, { e: emp.id })
  let maior = 0
  todos.forEach((r) => { maior = Math.max(maior, r.getInt("local_id")) })
  try {
    const cfg = app.findFirstRecordByFilter("configuracoes", "empresa = {:e}", { e: emp.id })
    const c = lerDados(cfg)
    if (c.prox && c.prox.c) maior = Math.max(maior, c.prox.c - 1)
  } catch (e) {}
  const ind = todos.map((r) => { const d = lerDados(r); return { r: r, d: d, t: tel(d.tel || r.getString("telefone")), g: ig(d.usuario || (d.lead && d.lead.insta)), n: nome(d.negocio || d.nome) } })
  const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10)
  const out = { criados: 0, atualizados: 0, ignorados: 0, ids: [] }
  ;(leads || []).forEach((o) => {
    const l = o && o.lead && typeof o.lead === "object" ? o.lead : null
    const empresa = String((o && o.empresa) || "").trim()
    if (!l || !empresa) { out.ignorados++; return }
    if (l.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(l.email).trim())) delete l.email // telefone na coluna E-mail da planilha
    const t = tel(o.tel), g = ig(o.ig), n = nome(empresa)
    const ach = ind.filter((x) => (t && x.t === t) || (g && x.g === g) || (n.length > 3 && x.n === n))[0]
    if (ach) {
      const d = ach.d
      if (!d.lead) { d.lead = l; ach.r.set("dados", d); app.save(ach.r); out.atualizados++ }
      else {
        let mudou = false
        ;["score", "oportunidade", "servicos"].forEach((k) => { if (l[k] && String(d.lead[k] || "") !== String(l[k])) { d.lead[k] = l[k]; mudou = true } })
        // o que a captura da auditoria descobriu entra no lead e no contato só onde estiver vazio
        Object.keys(l).forEach((k) => { if (["status", "importado", "arquivo", "prioridade", "score", "oportunidade", "servicos"].indexOf(k) < 0 && l[k] && !d.lead[k]) { d.lead[k] = l[k]; mudou = true } })
        const novoTel = String(o.tel || "").trim()
        if (novoTel && !String(d.tel || "").trim()) { d.tel = novoTel.slice(0, 40); ach.r.set("telefone", d.tel); mudou = true }
        if (l.contato && d.nome && d.nome === d.negocio && l.contato !== d.negocio) { d.nome = String(l.contato); ach.r.set("nome", d.nome); mudou = true }
        if (l.insta && !d.usuario) { d.usuario = ig(l.insta); mudou = true }
        if (mudou) { ach.r.set("dados", d); app.save(ach.r); out.atualizados++ } else out.ignorados++
      }
      return
    }
    maior++
    const eua = /\b(eua|usa|united states|estados unidos)\b/i.test(String(l.pais || ""))
    const canal = o.canal === "Instagram" || o.canal === "WhatsApp" || o.canal === "E-mail" ? o.canal : (g || eua ? "Instagram" : "WhatsApp") // EUA: quase sem WhatsApp, o caminho é o Instagram
    const telTxt = /\d{8}/.test(String(o.tel || "").replace(/\D/g, "")) ? String(o.tel).slice(0, 40) : "" // "#ERROR!" da planilha não é telefone
    const d = {
      id: maior, nome: String(o.contato || empresa), negocio: empresa, canal: canal, tipo: "Lead", etapa: "Novo contato", valor: 0, followup: null,
      status: o.historico ? "finalizado" : "prospeccao", tel: telTxt, origem: String(o.origem || "Outro"), nota: String(o.nota || ""), naoLidas: 0, criado: hoje, criadoTs: Date.now(),
      lead: l, msgs: [{ de: "sis", txt: "Lead trazido da planilha em " + hoje.split("-").reverse().join("/") + (l.fonte ? " (fonte: " + l.fonte + ")" : "") + ".", ts: Date.now() }].concat(o.historico ? [{ de: "sis", txt: "Lead do histórico da planilha (status: " + String(l.status || "") + "), trazido só para reconhecer conversas soltas. Fica em Arquivados até a conversa dele ser juntada a este contato.", ts: Date.now() + 1 }] : []).concat(!o.historico && l.status === "Contatado" ? [{ de: "sis", txt: "Já abordado" + (l.primeiroContato ? " em " + l.primeiroContato : "") + ", segundo a planilha (a mensagem foi enviada fora do app), sem resposta. Confira a conversa antes de mandar de novo.", ts: Date.now() + 1 }] : []),
    }
    if (g) d.usuario = g
    if (o.historico) d.historico = true
    else if (l.status === "Contatado") d.abordado = true
    const rec = new Record(col)
    rec.set("empresa", emp.id)
    rec.set("local_id", maior)
    rec.set("nome", d.nome)
    rec.set("telefone", telTxt)
    rec.set("canal", canal)
    rec.set("etapa", "Novo contato")
    rec.set("dados", d)
    app.save(rec)
    ind.push({ r: rec, d: d, t: t, g: g, n: n })
    out.criados++
    out.ids.push(String(o.id || ""))
  })
  return out
}

// Fila do dia da planilha: cada item traz o texto de copiar e colar de um contato que já existe no app. O texto vira a "mensagem pronta"
// e o contato entra na Prospecção só por hoje (filaDia), com retorno para hoje. Quem não existe no app é ignorado (leads novos entram por importaLeads).
function aplicaFila(app, itens) {
  let emp
  try { emp = app.findFirstRecordByData("empresas", "nome", "abertodigital") } catch (e) { return { aplicados: 0, naoAchou: [], pulados: 0 } }
  const todos = app.findRecordsByFilter("contatos", "empresa = {:e}", "", 0, 0, { e: emp.id })
  const ind = todos.map((r) => { const d = lerDados(r); return { r: r, d: d, t: tel(d.tel || r.getString("telefone")), g: ig(d.usuario || (d.lead && d.lead.insta)), n: nome(d.negocio || d.nome) } })
  const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10)
  const out = { aplicados: 0, naoAchou: [], pulados: 0 }
  ;(itens || []).forEach((o) => {
    const txt = String((o && o.txt) || "").trim().slice(0, 1200)
    const empresa = String((o && o.empresa) || "").trim()
    if (!txt || !empresa) { out.pulados++; return }
    const t = tel(o.tel), g = ig(o.ig), n = nome(empresa)
    const ach = ind.filter((x) => (g && x.g === g) || (t && x.t === t) || (n.length > 3 && x.n === n))
    if (ach.length !== 1) { out.naoAchou.push(empresa + (ach.length > 1 ? " (mais de um contato)" : "")); return }
    const d = ach[0].d
    if (d.status === "finalizado" || d.ignorado || d.optout || d.tipo === "Cliente") { out.pulados++; return }
    if (d.followup && d.followup > hoje) { out.pulados++; return } // já tem retorno combinado no futuro (ex.: ligação "retornar depois"): a Fila não passa por cima
    const envios = (d.msgs || []).filter((m) => m.de === "eq" && !m.erro).length
    d.rascunho = { txt: txt, ts: Date.now(), n: envios }
    d.filaDia = hoje
    d.filaTipo = String(o.tipo || "").slice(0, 30)
    if (!d.followup || d.followup > hoje) d.followup = hoje
    ach[0].r.set("dados", d)
    app.save(ach[0].r)
    out.aplicados++
  })
  return out
}

module.exports = { aplicaFila, importaLeads, grava, acha, statusContatos, edita, edicoesPendentes, comEdicoes, lerDados, CAMPOS, tel, ig, nome }
