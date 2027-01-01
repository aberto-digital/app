// AbertoCore: busca diária de leads (plus). Lógica das rotas e do cron de busca_leads.pb.js (carregada com require).
// Fontes: Google Places (oficial) e Apify (extra, ligado por empresa). Nada é enviado ao lead: aprovado vira contato na Prospecção.
const LA = require(`${__hooks}/leads_auditoria.js`)
const S = require(`${__hooks}/busca_score.js`)

const META_MAX = 50
const TETO_PADRAO = 600
const PAGINAS_MAX = 3 // a API do Places entrega até 3 páginas (60 resultados) por pesquisa

// ---------- perfil ----------
function lista(v) {
  return (Array.isArray(v) ? v : String(v || "").split(/[,;\n]/)).map((x) => String(x).trim()).filter(Boolean).slice(0, 10)
}
function normalizaPerfil(o) {
  o = o && typeof o === "object" ? o : {}
  const ramos = lista(o.ramos), cidades = lista(o.cidades)
  if (!ramos.length) return { ok: false, erro: "Diga o ramo que você quer buscar." }
  if (!cidades.length) return { ok: false, erro: "Diga em que cidade ou região buscar." }
  const f = o.filtros || {}
  const meta = Math.max(1, Math.min(META_MAX, parseInt(o.meta, 10) || 10))
  const r = o.recorr || {}
  const tipo = ["diaria", "dias", "cada"].indexOf(r.tipo) >= 0 ? r.tipo : "diaria"
  const dias = (Array.isArray(r.dias) ? r.dias : []).map((x) => parseInt(x, 10)).filter((x) => x >= 0 && x <= 6)
  const hora = Math.max(0, Math.min(23, isNaN(parseInt(r.hora, 10)) ? 7 : parseInt(r.hora, 10)))
  const nota = parseFloat(String(f.notaMin == null ? "" : f.notaMin).replace(",", "."))
  const fo = o.fontes || {}
  return {
    ok: true,
    perfil: {
      ramos: ramos, cidades: cidades,
      filtros: { temInsta: !!f.temInsta, semSite: !!f.semSite, notaMin: isNaN(nota) ? 0 : Math.max(0, Math.min(5, nota)) },
      meta: meta,
      recorr: { tipo: tipo, dias: tipo === "dias" && dias.length ? dias : (tipo === "dias" ? [1, 2, 3, 4, 5] : []), cada: Math.max(1, Math.min(30, parseInt(r.cada, 10) || 1)), hora: hora },
      // servidor: roda sozinha pelo Apify (busca_servidor.js); quando ligado, as outras fontes ficam de fora
      fontes: fo.servidor ? { places: false, apify: false, navegador: false, servidor: true, instagram: !!fo.instagram } : { places: fo.places !== false, apify: !!fo.apify, navegador: !!fo.navegador, servidor: false, instagram: !!fo.navegador && !!fo.instagram },
    },
  }
}

// ---------- tempo (Brasil, UTC-3) ----------
function brt(agora) { return new Date(agora.getTime() - 3 * 3600000) }
function diaBR(agora) { return brt(agora || new Date()).toISOString().slice(0, 10) }
function mesBR(agora) { return diaBR(agora).slice(0, 7) }

function lerJson(rec, campo, padrao) {
  try { const v = JSON.parse(rec.getString(campo) || "null"); return v == null ? padrao : v } catch (e) { return padrao }
}

// O perfil salvo roda agora? (ativo, na hora combinada ou depois, ainda não rodou hoje e dentro da recorrência)
function devido(rec, agora) {
  if (!rec.getBool("ativo")) return false
  const p = lerJson(rec, "perfil", {})
  const r = p.recorr || { tipo: "diaria", hora: 7 }
  const b = brt(agora), hoje = b.toISOString().slice(0, 10)
  const ult = rec.getString("ultima_exec")
  if (ult === hoje || b.getUTCHours() < (r.hora == null ? 7 : r.hora)) return false
  if (r.tipo === "dias") return (r.dias || []).indexOf(b.getUTCDay()) >= 0
  if (r.tipo === "cada") return !ult || Math.floor((Date.parse(hoje) - Date.parse(ult)) / 86400000) >= (r.cada || 1)
  return true
}

// ---------- plus e uso ----------
function perfilEmp(emp) { try { return JSON.parse(emp.getString("perfil") || "{}") || {} } catch (e) { return {} } }
// Novos Leads (busca automática pelo servidor), decisão do Julio em 31/12/2026: Completo (interno "Presença") tem como módulo opcional, 300 leads por mês;
// Personalizado (interno "Completo") já inclui, 700 por mês; Start não tem. A agência liga o módulo por empresa em perfil.leadsNovos = true,
// muda a franquia em perfil.leadsFranquia e lança pacotes extras do mês em perfil.leadsExtra = { "AAAA-MM": leads } (BR: R$ 15 por 100; EUA: US$ 5 por 100).
// Igual em core/dados.js (LEADS_NOVOS).
const LEADS_FRANQUIA = { "Presença": 300, Completo: 700 }
function planoLeads(app, empresaId) {
  try {
    const emp = app.findRecordById("empresas", empresaId)
    const p = perfilEmp(emp)
    const agencia = /^abertodigital$/i.test(emp.getString("nome").trim())
    const pacote = emp.getString("plano")
    const servidor = agencia || pacote === "Completo" || (pacote === "Presença" && p.leadsNovos === true)
    const franquia = Math.max(0, parseInt(p.leadsFranquia, 10) || LEADS_FRANQUIA[pacote] || 0)
    const extra = Math.max(0, parseInt((p.leadsExtra || {})[mesBR(new Date())], 10) || 0)
    const cliente = servidor && !agencia && franquia > 0 // o teto do cliente é a franquia do plano mais os extras do mês
    return { plus: agencia || servidor || p.leadsPlus === true, apify: agencia || p.leadsApify === true, servidor: servidor, franquia: cliente ? franquia : 0, extra: extra,
      teto: cliente ? franquia + extra : Math.max(1, parseInt(p.leadsTeto, 10) || TETO_PADRAO) }
  } catch (e) { return { plus: false, apify: false, servidor: false, franquia: 0, extra: 0, teto: TETO_PADRAO } }
}
function usadoNoMes(app, empresaId, agora) {
  const mes = mesBR(agora || new Date())
  let total = 0
  app.findRecordsByFilter("busca_lotes", "empresa = {:e} && dia ~ {:m}", "", 0, 0, { e: empresaId, m: mes }).forEach((l) => {
    const s = lerJson(l, "stats", {})
    total += (s.novos || 0) + (s.atualizados || 0)
  })
  return total
}

// Linha da tela da agência (Novos Leads por empresa). Fica aqui porque a rota do PocketBase roda isolada e não enxerga funções do .pb.js.
function linhaAdmin(app, emp) {
  const pl = planoLeads(app, emp.id)
  return { id: emp.id, plano: emp.getString("plano"), servidor: pl.servidor, franquia: pl.franquia, extra: pl.extra, teto: pl.teto, usado: pl.servidor ? usadoNoMes(app, emp.id) : 0 }
}
// Avisos de 80% e 100% dos Novos Leads do mês (uma vez por mês cada): notificação para a empresa e e-mail para a agência. Só clientes com franquia.
function avisaLeads(app) {
  const PU = require(`${__hooks}/push.js`)
  const AL = require(`${__hooks}/alerta.js`)
  const mes = mesBR(new Date())
  app.findRecordsByFilter("empresas", "id != ''", "", 500, 0).forEach((emp) => {
    try {
      const pl = planoLeads(app, emp.id); if (!pl.servidor || !pl.franquia) return
      const u = usadoNoMes(app, emp.id), pc = u / pl.teto
      const nivel = pc >= 1 ? 100 : pc >= 0.8 ? 80 : 0
      if (!nivel) return
      const perfil = perfilEmp(emp), av = perfil.leadsAvisos || {}
      if ((av[mes] || 0) >= nivel) return
      av[mes] = nivel; perfil.leadsAvisos = av; emp.set("perfil", perfil); app.save(emp)
      const txt = nivel === 100 ? "Os Novos Leads do mês acabaram (" + u + " de " + pl.teto + "). A busca automática volta no dia 1º. Fale com a abertodigital para liberar mais leads agora."
        : "Você já usou " + Math.round(pc * 100) + "% dos Novos Leads do mês (" + u + " de " + pl.teto + ")."
      try { PU.notifica(app, emp.id, "leads", { titulo: "Novos Leads", corpo: txt, url: "/#leads", tag: "leads-franquia", alvo: { v: "leads", s: "plano" } }) } catch (e) {}
      try { AL.envia(app, "Novos Leads " + nivel + "%: " + emp.getString("nome"), "<p><b>" + emp.getString("nome").replace(/[<>&]/g, "") + "</b>: " + txt + "</p><p>Extra: R$ 15 por 100 leads (EUA: US$ 5). Lançar em perfil.leadsExtra.</p>") } catch (e) {}
    } catch (e) { app.logger().warn("busca: aviso de Novos Leads falhou", "empresa", emp.id, "erro", String(e)) }
  })
}
// ---------- contatos: índice, classificação, gravação ----------
function criaIndice(app, empresaId) {
  const todos = app.findRecordsByFilter("contatos", "empresa = {:e}", "", 0, 0, { e: empresaId })
  let maior = 0
  todos.forEach((r) => { maior = Math.max(maior, r.getInt("local_id")) })
  try {
    const cfg = app.findFirstRecordByFilter("configuracoes", "empresa = {:e}", { e: empresaId })
    const c = LA.lerDados(cfg)
    if (c.prox && c.prox.c) maior = Math.max(maior, c.prox.c - 1)
  } catch (e) {}
  const linhas = todos.map((r) => { const d = LA.lerDados(r); return { r: r, d: d, t: LA.tel(d.tel || r.getString("telefone")), g: LA.ig(d.usuario || (d.lead && d.lead.insta)), n: LA.nome(d.negocio || d.nome) } })
  return { linhas: linhas, maior: maior }
}
function chaves(c) { return { t: LA.tel(c.tel), g: LA.ig(c.ig), n: LA.nome(c.empresa) } }
function acha(ind, c) {
  const k = chaves(c)
  return ind.linhas.filter((x) => (k.t && x.t === k.t) || (k.g && x.g === k.g) || (k.n.length > 3 && x.n === k.n))[0] || null
}
const CAMPOS_LEAD = ["email", "site", "endereco", "cidade", "nota", "avaliacoes", "ramo"]
// No contato, nota e avaliações do Google têm o nome usado pelo card e pela IA que escreve as mensagens.
const NO_LEAD = { nota: "notaGoogle", avaliacoes: "avalGoogle" }
const FATOS_LEAD = ["link", "bio", "seguidores", "ultimaPostagem"] // o que a extensão leu a mais; sustenta o score e a oportunidade
function noLead(k) { return NO_LEAD[k] || k }
function vazio(v) { return v == null || String(v).trim() === "" }
function faltando(x, c) { // o que a varredura trouxe e o contato ainda não tem
  const m = []
  if (!vazio(c.tel) && !x.t) m.push("telefone")
  if (!vazio(c.ig) && !x.g) m.push("instagram")
  const l = x.d.lead || {}
  CAMPOS_LEAD.forEach((k) => { if (!vazio(c[k]) && vazio(l[noLead(k)])) m.push(k) })
  if (c.score != null && x.d.status === "prospeccao" && vazio(l.score)) m.push("score") // cliente ou conversa em andamento não ganha score
  return m
}
// Marca cada candidato como novo, atualizacao ou existente. Repetidos na mesma lista viram um só (um completa o outro).
function juntaRepetidos(cands) {
  const out = []
  cands.forEach((c) => {
    const k = chaves(c)
    const m = out.filter((o) => { const q = chaves(o); return (k.t && q.t === k.t) || (k.g && q.g === k.g) || (k.n.length > 3 && q.n === k.n) })[0]
    if (!m) { out.push(Object.assign({}, c)); return }
    Object.keys(c).forEach((key) => { if (vazio(m[key]) && !vazio(c[key])) m[key] = c[key] })
  })
  return out
}
function classifica(ind, cands, agora) {
  const out = []
  juntaRepetidos(cands).forEach((c0) => {
    const c = Object.assign({}, c0, S.pontua(c0, agora))
    const x = acha(ind, c)
    if (!x) { out.push(Object.assign({}, c, { situacao: "novo", mudou: [] })); return }
    if (x.pend) return // já apareceu antes nesta varredura
    const m = faltando(x, c)
    out.push(Object.assign({}, c, { situacao: m.length ? "atualizacao" : "existente", mudou: m }))
  })
  return out
}
function dadosLead(c) {
  const l = { fonte: c.fonte || "Busca de leads", importado: true }
  CAMPOS_LEAD.forEach((k) => { if (!vazio(c[k])) l[noLead(k)] = c[k] })
  if (!vazio(c.ig)) l.insta = LA.ig(c.ig)
  FATOS_LEAD.forEach((k) => { if (!vazio(c[k])) l[k] = c[k] })
  if (c.score != null) { l.score = c.score; l.scoreMotivo = c.motivo || "" }
  return l
}
// Grava no AbertoCore os itens aprovados: novo vira contato, atualizacao preenche só o que estava vazio.
// rodada: marca quais leads vieram juntos, para a notificação abrir só eles.
function aprovaItens(app, empresaId, itens, rodada) {
  const ind = criaIndice(app, empresaId)
  const col = app.findCollectionByNameOrId("contatos")
  const hoje = diaBR()
  const out = { criados: 0, atualizados: 0 }
  ;(itens || []).forEach((c) => {
    if (!c || vazio(c.empresa)) return
    const x = acha(ind, c)
    if (x) {
      const m = faltando(x, c)
      if (!m.length) return
      const d = x.d
      d.lead = d.lead || {}
      const l = dadosLead(c)
      CAMPOS_LEAD.map(noLead).concat(FATOS_LEAD).forEach((k) => { if (!vazio(l[k]) && vazio(d.lead[k])) d.lead[k] = l[k] })
      if (m.indexOf("score") >= 0) { d.lead.score = l.score; d.lead.scoreMotivo = l.scoreMotivo }
      if (d.status === "prospeccao" && vazio(d.lead.oportunidade)) d.lead.preparar = true
      if (rodada) d.lead.rodada = rodada
      if (m.indexOf("telefone") >= 0) { d.tel = String(c.tel).slice(0, 40); x.r.set("telefone", d.tel); x.t = LA.tel(d.tel) }
      if (m.indexOf("instagram") >= 0) { d.usuario = LA.ig(c.ig); d.lead.insta = d.usuario; x.g = d.usuario }
      x.r.set("dados", d)
      app.save(x.r)
      out.atualizados++
      return
    }
    ind.maior++
    const g = LA.ig(c.ig)
    const telTxt = LA.tel(c.tel) ? String(c.tel).slice(0, 40) : ""
    const canal = g ? "Instagram" : "WhatsApp"
    const d = {
      id: ind.maior, nome: String(c.empresa), negocio: String(c.empresa), canal: canal, tipo: "Lead", etapa: "Novo contato", valor: 0, followup: null,
      status: "prospeccao", tel: telTxt, origem: "Busca de leads", nota: "", naoLidas: 0, criado: hoje, criadoTs: Date.now(),
      lead: Object.assign(dadosLead(c), rodada ? { preparar: true, rodada: rodada } : { preparar: true }), // busca_preparo.js escreve a oportunidade e a primeira mensagem
      msgs: [{ de: "sis", txt: "Lead encontrado automaticamente em " + hoje.split("-").reverse().join("/"), ts: Date.now() }],
    }
    if (g) d.usuario = g
    const rec = new Record(col)
    rec.set("empresa", empresaId); rec.set("local_id", ind.maior); rec.set("nome", d.nome); rec.set("telefone", telTxt)
    rec.set("canal", canal); rec.set("etapa", "Novo contato"); rec.set("dados", d)
    app.save(rec)
    ind.linhas.push({ r: rec, d: d, t: LA.tel(telTxt), g: g, n: LA.nome(d.negocio) })
    out.criados++
  })
  return out
}

// ---------- fontes ----------
function httpPadrao() {
  return {
    send: (o) => {
      const r = $http.send({ url: o.url, method: o.method || "GET", headers: o.headers || {}, body: o.body || "", timeout: o.timeout || 25 })
      return { status: r.statusCode, json: r.json, texto: (() => { try { return toString(r.body) } catch (e) { return "" } })() }
    },
  }
}
const PLACES_CAMPOS = "places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,nextPageToken"
function cidadeDoEndereco(end, padrao) {
  const m = String(end || "").match(/,\s*([^,\-]+?)\s*-\s*[A-Z]{2}\b/)
  return m ? m[1].trim() : padrao
}
// Uma página de resultados do Places para "ramo em cidade". Devolve {cands, proxima}.
function paginaPlaces(chave, ramo, cidade, token, http) {
  const corpo = { textQuery: ramo + " em " + cidade, languageCode: "pt-BR", pageSize: 20 }
  if (token) corpo.pageToken = token
  const r = http.send({ url: "https://places.googleapis.com/v1/places:searchText", method: "POST", body: JSON.stringify(corpo),
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": chave, "X-Goog-FieldMask": PLACES_CAMPOS } })
  if (r.status !== 200) throw new Error("Google Places respondeu " + r.status + (r.json && r.json.error ? ": " + r.json.error.message : ""))
  const j = r.json || {}
  const cands = (j.places || []).map((p) => ({
    empresa: (p.displayName && p.displayName.text) || "", tel: p.nationalPhoneNumber || "", site: p.websiteUri || "", endereco: p.formattedAddress || "",
    cidade: cidadeDoEndereco(p.formattedAddress, cidade), nota: p.rating != null ? String(p.rating).replace(".", ",") : "", avaliacoes: p.userRatingCount != null ? String(p.userRatingCount) : "",
    ramo: ramo, fonte: "Google Places", ig: "", email: "",
  })).filter((c) => c.empresa)
  return { cands: cands, proxima: j.nextPageToken || "" }
}
// Lê o site do negócio e acha o @ do Instagram e o e-mail, sem custo de IA.
function enriquece(c, http) {
  if (!c.site || (c.ig && c.email)) return c
  try {
    const r = http.send({ url: c.site, method: "GET", timeout: 8 })
    const t = r.texto || ""
    const m = t.match(/instagram\.com\/([A-Za-z0-9._]{2,30})/i)
    if (m && !c.ig && !/^(p|reel|explore|accounts|tv|share)$/i.test(m[1])) c.ig = m[1]
    const e = t.match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/)
    if (e && !c.email && !/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(e[0])) c.email = e[0]
  } catch (er) {}
  return c
}
// Extra: executa um actor do Apify escolhido pela agência (ABERTOCORE_APIFY_ACTOR) e traduz o resultado.
function buscaApify(ramo, cidade, limite, http) {
  const ator = $os.getenv("ABERTOCORE_APIFY_ACTOR"), token = $os.getenv("ABERTOCORE_APIFY_TOKEN")
  if (!ator || !token) throw new Error("O extra Instagram não está configurado no servidor.")
  const r = http.send({ url: "https://api.apify.com/v2/acts/" + encodeURIComponent(ator) + "/run-sync-get-dataset-items?token=" + encodeURIComponent(token), method: "POST", timeout: 120,
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ searchStringsArray: [ramo], locationQuery: cidade, maxCrawledPlacesPerSearch: limite, search: ramo + " " + cidade, maxItems: limite }) })
  if (r.status < 200 || r.status >= 300) throw new Error("O extra Instagram respondeu " + r.status)
  const itens = Array.isArray(r.json) ? r.json : []
  return itens.map((i) => ({
    empresa: i.title || i.name || i.fullName || "", tel: i.phone || i.phoneUnformatted || "", site: i.website || i.externalUrl || "", endereco: i.address || "",
    cidade: i.city || cidade, nota: i.totalScore != null ? String(i.totalScore).replace(".", ",") : "", avaliacoes: i.reviewsCount != null ? String(i.reviewsCount) : "",
    ramo: ramo, fonte: "Instagram", ig: i.instagram || i.instagramUsername || i.username || "", email: i.email || (Array.isArray(i.emails) ? i.emails[0] : "") || "",
  })).filter((c) => c.empresa)
}

// ---------- execução de um perfil ----------
function filtra(c, p) {
  const f = p.filtros || {}
  if (f.semSite && c.site) return false
  if (f.notaMin && c.nota && parseFloat(String(c.nota).replace(",", ".")) < f.notaMin) return false
  if (f.notaMin && !c.nota) return false
  if (f.temInsta && p.fontes && p.fontes.apify && !c.ig) return false
  return true
}
// Roda o perfil e grava um lote. No modo "auto" os itens já entram na Prospecção.
function rodaPerfil(app, rec, opc) {
  opc = opc || {}
  const http = opc.http || httpPadrao()
  const empresaId = rec.getString("empresa")
  const p = lerJson(rec, "perfil", {})
  const plano = planoLeads(app, empresaId)
  const agora = opc.agora || new Date()
  const hoje = diaBR(agora)
  const erros = []
  if (p.fontes && p.fontes.navegador && !opc.amostra) {
    criaTarefa(app, rec, agora, opc.manual)
    if (p.fontes.places === false && !p.fontes.apify) { rec.set("ultima_exec", hoje); app.save(rec); return { tarefa: true, stats: { encontrados: 0, novos: 0, atualizados: 0, existentes: 0, aprovados: 0 }, erros: ["Tarefa enviada para a extensão do navegador. Os leads aparecem aqui quando ela terminar."] } }
  }
  if (p.fontes && p.fontes.servidor) {
    const zero = { encontrados: 0, novos: 0, atualizados: 0, existentes: 0, aprovados: 0 }
    if (opc.amostra) return { itens: [], stats: zero, erros: ["A busca pelo servidor não tem amostra: cada leitura gasta a cota do mês."] }
    criaTarefa(app, rec, agora, opc.manual); rec.set("ultima_exec", hoje); app.save(rec)
    return { tarefa: true, stats: zero, erros: [] }
  }
  const restante = Math.max(0, plano.teto - usadoNoMes(app, empresaId, agora))
  const limite = Math.min(p.meta || 10, restante)
  if (limite < (p.meta || 10)) erros.push(restante === 0 ? "O teto de leads do mês foi atingido." : "A meta foi reduzida para " + limite + " pelo teto de leads do mês.")
  const ind = criaIndice(app, empresaId)
  let itens = []
  let novos = 0
  const chavePlaces = (opc.chavePlaces != null ? opc.chavePlaces : $os.getenv("ABERTOCORE_PLACES_KEY")) || ""
  const incorpora = (cands) => {
    const bons = cands.map((c) => S.completa(enriquecePerfil(c, p, http), agora)).filter((c) => filtra(c, p))
    const cl = classifica(ind, bons.filter((c) => !itens.some((i) => LA.nome(i.empresa) === LA.nome(c.empresa) && LA.tel(i.tel) === LA.tel(c.tel))), agora)
    cl.forEach((c) => { itens.push(c); if (c.situacao === "novo") { novos++; ind.linhas.push({ pend: true, r: null, d: {}, t: LA.tel(c.tel), g: LA.ig(c.ig), n: LA.nome(c.empresa) }) } })
  }
  if (limite > 0 && p.fontes && p.fontes.places !== false) {
    if (!chavePlaces) erros.push("Google Places não está configurado no servidor.")
    else {
      try {
        outer: for (let i = 0; i < p.ramos.length; i++) {
          for (let j = 0; j < p.cidades.length; j++) {
            let token = ""
            for (let pg = 0; pg < PAGINAS_MAX; pg++) {
              if (novos >= limite) break outer
              const r = paginaPlaces(chavePlaces, p.ramos[i], p.cidades[j], token, http)
              incorpora(r.cands)
              token = r.proxima
              if (!token) break
            }
          }
        }
      } catch (e) { erros.push(String((e && e.message) || e)) }
    }
  }
  if (limite > 0 && novos < limite && p.fontes && p.fontes.apify) {
    if (!plano.apify) erros.push("O extra Instagram não está ligado para esta empresa.")
    else {
      try {
        for (let i = 0; i < p.ramos.length && novos < limite; i++) for (let j = 0; j < p.cidades.length && novos < limite; j++) incorpora(buscaApify(p.ramos[i], p.cidades[j], limite, http))
      } catch (e) { erros.push(String((e && e.message) || e)) }
    }
  }
  if (p.filtros && p.filtros.temInsta && !(p.fontes && p.fontes.apify)) erros.push("O filtro \"tem Instagram\" só vale com o extra Instagram; sem ele, o @ vem só dos sites dos negócios.")
  return fechaLote(app, rec, itens, erros, limite, opc)
}
// Fecha uma varredura: respeita a meta, grava o lote e, no modo automático, já aprova. Usada pelas APIs e pela extensão.
function fechaLote(app, rec, itens, erros, limite, opc) {
  opc = opc || {}
  const empresaId = rec.getString("empresa")
  const p = lerJson(rec, "perfil", {})
  const hoje = diaBR(opc.agora || new Date())
  // só os "novos" contam para a meta; atualizações e já existentes ficam junto para você ver
  let cont = 0
  const sobras = [] // passaram da meta: a extensão guarda para a próxima vez, em vez de dar como vistos
  itens = itens.filter((c) => { if (c.situacao !== "novo" || ++cont <= limite) return true; if (c.chave) sobras.push(c.chave); return false })
  const stats = { encontrados: itens.length, novos: itens.filter((c) => c.situacao === "novo").length, atualizados: itens.filter((c) => c.situacao === "atualizacao").length, existentes: itens.filter((c) => c.situacao === "existente").length, aprovados: 0 }
  const numera = (de) => itens.forEach((c, i) => { c.id = hoje + "-" + (opc.prefixo || "") + (de + i + 1) })
  numera(0)
  if (opc.amostra) return { itens: itens, stats: stats, erros: erros } // amostra: nada é salvo
  const col = app.findCollectionByNameOrId("busca_lotes")
  // a busca continua ao longo do dia: enquanto o lote de hoje espera aprovação, o que chega entra nele
  let lote = null
  if (opc.junta) { try { lote = app.findRecordsByFilter("busca_lotes", "empresa = {:e} && perfil_id = {:p} && dia = {:d} && status = 'pendente'", "", 1, 0, { e: empresaId, p: rec.id, d: hoje })[0] || null } catch (e) { lote = null } }
  const antes = lote ? { itens: lerJson(lote, "itens", []), stats: lerJson(lote, "stats", {}) } : null
  if (antes && !itens.length) lote = null
  else if (antes) numera(antes.itens.length)
  const jaAberto = !!lote
  if (!lote) { lote = new Record(col); lote.set("empresa", empresaId); lote.set("perfil_id", rec.id); lote.set("dia", hoje) }
  lote.set("itens", jaAberto ? antes.itens.concat(itens) : itens); lote.set("erros", erros)
  let status = "pendente", rodada = ""
  if (rec.getString("modo") === "auto" && itens.length) {
    rodada = novaRodada(hoje, rec.id)
    const r = aprovaItens(app, empresaId, itens.filter((c) => c.situacao !== "existente"), rodada)
    stats.aprovados = r.criados + r.atualizados
    status = "aprovado"
  } else if (!itens.length) status = "descartado" // nada a aprovar
  lote.set("status", status)
  lote.set("stats", jaAberto ? somaStats(antes.stats, stats) : stats)
  app.save(lote)
  const acum = lerJson(rec, "stats", {})
  ;["encontrados", "novos", "atualizados", "aprovados"].forEach((k) => { acum[k] = (acum[k] || 0) + (stats[k] || 0) })
  const h = acum.hoje && acum.hoje.dia === hoje ? acum.hoje : { dia: hoje, novos: 0, meta: p.meta }
  h.novos += stats.novos; h.meta = p.meta; acum.hoje = h
  rec.set("stats", acum)
  rec.set("ultima_exec", hoje)
  app.save(rec)
  return { lote: lote, stats: stats, erros: erros, sobras: sobras, hoje: h.novos, rodada: rodada }
}
// "dia-perfil-momento": o começo serve para juntar as rodadas do mesmo dia.
function novaRodada(dia, perfilId) { return dia + "-" + perfilId + "-" + Date.now() }
function somaStats(a, b) {
  const o = {}
  ;["encontrados", "novos", "atualizados", "existentes", "aprovados"].forEach((k) => { o[k] = ((a && a[k]) || 0) + ((b && b[k]) || 0) })
  return o
}
// Leads novos que esta busca já trouxe hoje.
function novosHoje(rec, agora) { const h = lerJson(rec, "stats", {}).hoje; return h && h.dia === diaBR(agora) ? h.novos || 0 : 0 }
const CAMPOS_CAND = { empresa: 120, tel: 40, ig: 40, email: 120, site: 600, link: 600, whats: 600, endereco: 200, cidade: 80, nota: 8, avaliacoes: 8, ramo: 80, bio: 300, seguidores: 12, posts: 200, chave: 200, fonte: 40 }
function limpaCand(c) {
  const o = {}
  Object.keys(CAMPOS_CAND).forEach((k) => { o[k] = String(c[k] == null ? "" : c[k]).slice(0, CAMPOS_CAND[k]) })
  o.fonte = o.fonte || "Navegador"
  return o
}
// Candidatos vindos da extensão: filtra pelo perfil, classifica contra os contatos e fecha o lote.
// opc.alvo: total de leads novos que o dia deve somar (a meta, ou mais quando a pessoa pede "Rodar agora" depois de batê-la).
function recebeCandidatos(app, rec, cands, erros, opc) {
  opc = opc || {}
  const empresaId = rec.getString("empresa")
  const p = lerJson(rec, "perfil", {})
  const agora = opc.agora || new Date()
  const restante = Math.max(0, planoLeads(app, empresaId).teto - usadoNoMes(app, empresaId, agora))
  const falta = Math.max(0, (opc.alvo || p.meta || 10) - novosHoje(rec, agora))
  const limite = Math.min(falta, restante)
  const erros2 = (erros || []).slice()
  if (limite < falta) erros2.push(restante === 0 ? "O teto de leads do mês foi atingido." : "A meta foi reduzida para " + limite + " pelo teto de leads do mês.")
  const comIg = Object.assign({}, p, { fontes: Object.assign({}, p.fontes, { apify: true }) })
  const bons = (cands || []).filter((c) => c && String(c.empresa || "").trim()).map((c) => S.completa(limpaCand(c), agora)).filter((c) => filtra(c, comIg))
  const ind = criaIndice(app, empresaId)
  // quem já espera aprovação desta busca não volta como novo
  app.findRecordsByFilter("busca_lotes", "empresa = {:e} && perfil_id = {:p} && status = 'pendente'", "", 50, 0, { e: empresaId, p: rec.id }).forEach((l) => lerJson(l, "itens", []).forEach((c) => { if (c.situacao === "novo") ind.linhas.push({ pend: true, r: null, d: {}, t: LA.tel(c.tel), g: LA.ig(c.ig), n: LA.nome(c.empresa) }) }))
  return fechaLote(app, rec, classifica(ind, bons, agora), erros2, limite, { agora: agora, prefixo: "x", junta: true })
}
// Tarefa para a extensão do navegador (uma por perfil e por dia). "Rodar agora" (manual) devolve à fila a que já terminou ou falhou hoje.
function criaTarefa(app, rec, agora, manual) {
  agora = agora || new Date()
  const empresaId = rec.getString("empresa"), hoje = diaBR(agora)
  const ja = app.findRecordsByFilter("busca_tarefas", "empresa = {:e} && perfil_id = {:p} && dia = {:d}", "", 1, 0, { e: empresaId, p: rec.id, d: hoje })
  const p = lerJson(rec, "perfil", {})
  if (ja.length && /^(pendente|em_andamento)$/.test(ja[0].getString("estado"))) {
    const q = lerJson(ja[0], "passos", {})
    if (manual && q.depois && ja[0].getString("estado") === "pendente") { delete q.depois; ja[0].set("passos", q); app.save(ja[0]) } // estava esperando a próxima hora: vai agora
    return ja[0]
  }
  if (ja.length && !manual) return ja[0]
  const t = ja[0] || new Record(app.findCollectionByNameOrId("busca_tarefas"))
  const feitos = novosHoje(rec, agora), meta = p.meta || 10, alvo = feitos >= meta ? feitos + meta : meta
  t.set("empresa", empresaId); t.set("perfil_id", rec.id); t.set("dia", hoje); t.set("estado", "pendente"); t.set("motivo", "")
  const velho = ja.length ? lerJson(ja[0], "passos", {}) : {}
  // quanto cada um já trouxe hoje (servidor e navegador): rodar de novo no mesmo dia continua a conta
  const por = velho.por || (feitos ? { [velho.onde || "navegador"]: { novos: feitos, lidos: 0 } } : {})
  t.set("passos", { por: por, ramos: p.ramos, cidades: p.cidades, meta: alvo - feitos, alvo: alvo, instagram: !!(p.fontes && p.fontes.instagram), onde: p.fontes && p.fontes.servidor ? "servidor" : "navegador" })
  app.save(t)
  return t
}
// A busca foi editada: a tarefa de hoje guardou uma cópia da meta e dos critérios, então passa a valer o que acabou de ser salvo.
// Meta maior reabre a busca que já tinha terminado; meta já batida encerra a que esperava a próxima hora.
function ajustaTarefa(app, rec, antes, agora) {
  agora = agora || new Date()
  const p = lerJson(rec, "perfil", {}), meta = p.meta || 10, mudou = meta !== ((antes && antes.meta) || 10)
  const t = app.findRecordsByFilter("busca_tarefas", "empresa = {:e} && perfil_id = {:p} && dia = {:d}", "", 1, 0, { e: rec.getString("empresa"), p: rec.id, d: diaBR(agora) })[0]
  if (!t || t.getString("estado") === "falhou") return null
  const q = lerJson(t, "passos", {}), feitos = novosHoje(rec, agora), falta = Math.max(0, meta - feitos)
  q.ramos = p.ramos; q.cidades = p.cidades; q.instagram = !!(p.fontes && p.fontes.instagram)
  if (t.getString("estado") !== "em_andamento") q.onde = p.fontes && p.fontes.servidor && !q.passou ? "servidor" : "navegador"
  if (mudou) {
    q.alvo = meta; q.meta = falta
    if (t.getString("estado") === "concluida" && falta > 0 && meta > ((antes && antes.meta) || 10) && rec.getBool("ativo") && p.fontes && (p.fontes.navegador || p.fontes.servidor)) { t.set("estado", "pendente"); t.set("motivo", "") }
    else if (t.getString("estado") === "pendente" && !falta) { t.set("estado", "concluida"); delete q.depois }
  }
  t.set("passos", q); app.save(t)
  return t
}
// Amostra para mostrar na conversa: roda como um perfil de verdade, mas não grava lote, números nem a data da última execução.
function amostra(app, rec, http) { return rodaPerfil(app, rec, { amostra: true, http: http }) }
function enriquecePerfil(c, p, http) { return p.fontes && p.fontes.places !== false ? enriquece(c, http) : c }

// Aprova (todos ou alguns) os itens de um lote pendente. Repetir não cria contato duplicado: o item já existe.
function aprovaLote(app, lote, ids) {
  if (lote.getString("status") !== "pendente") return { criados: 0, atualizados: 0 }
  const itens = lerJson(lote, "itens", [])
  const sel = itens.filter((c) => c.situacao !== "existente" && (!ids || ids.indexOf(c.id) >= 0))
  const rodada = novaRodada(lote.getString("dia"), lote.getString("perfil_id"))
  const r = aprovaItens(app, lote.getString("empresa"), sel, rodada)
  r.rodada = rodada
  const s = lerJson(lote, "stats", {})
  s.aprovados = r.criados + r.atualizados
  lote.set("stats", s); lote.set("status", "aprovado")
  app.save(lote)
  return r
}

// ---------- conversa com a IA ----------
const SISTEMA = "Você ajuda o dono de um negócio a montar uma busca diária de leads (clientes em potencial). Converse em português, curto e direto. " +
  "Descubra: ramos (o que o lead faz), cidades ou região, filtros (nota mínima no Google, sem site), quantos leads por dia (meta) e com que frequência e horário buscar. " +
  "Pergunte uma coisa por vez, só o que faltar. O ramo pode ser genérico (ex.: Oficinas): aceite como a pessoa disse, sem pedir para detalhar. Só dá para saber o @ do Instagram pelo site do negócio ou pelo extra Instagram; não prometa mais que isso. " +
  "Responda SEMPRE em JSON: {\"resposta\": \"texto para o usuário\", \"perfil\": null ou {\"ramos\":[],\"cidades\":[],\"filtros\":{\"temInsta\":false,\"semSite\":false,\"notaMin\":0},\"meta\":10,\"recorr\":{\"tipo\":\"diaria|dias|cada\",\"dias\":[0-6 com 0=domingo],\"cada\":1,\"hora\":7},\"fontes\":{\"places\":true,\"apify\":false},\"nome\":\"nome curto da busca\"}}. " +
  "Só preencha \"perfil\" quando já souber ramo e cidade; nesse caso resuma o perfil na resposta e pergunte se está bom ou se quer ajustar."
function conversa(app, cfg, historico, texto, chama) {
  const hist = (Array.isArray(historico) ? historico : []).slice(-12).map((m) => (m.de === "eu" ? "Usuário: " : "IA: ") + String(m.txt || "").slice(0, 600)).join("\n")
  const r = chama(app, cfg, "busca", SISTEMA, (hist ? hist + "\n" : "") + "Usuário: " + String(texto || "").slice(0, 1000), true, 900)
  const n = r && r.perfil ? normalizaPerfil(r.perfil) : null
  const perfil = n && n.ok ? Object.assign({ nome: String(r.perfil.nome || "").slice(0, 60) }, n.perfil) : null
  let resposta = String((r && r.resposta) || "").trim() || "Pode me contar mais sobre quem você quer encontrar?"
  if (r && r.perfil && n && !n.ok) resposta = n.erro
  return { resposta: resposta, perfil: perfil }
}

module.exports = { normalizaPerfil, devido, planoLeads, avisaLeads, linhaAdmin, perfilEmp, LEADS_FRANQUIA, usadoNoMes, criaIndice, classifica, aprovaItens, aprovaLote, rodaPerfil, fechaLote, recebeCandidatos, criaTarefa, ajustaTarefa, novosHoje, somaStats, filtra, amostra, paginaPlaces, enriquece, buscaApify, conversa, diaBR, mesBR, httpPadrao, TETO_PADRAO, META_MAX }
