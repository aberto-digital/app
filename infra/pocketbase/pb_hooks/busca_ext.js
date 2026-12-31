// AbertoCore: servidor da extensão do Chrome (busca de leads pelo navegador do cliente). Carregado com require por busca_ext.pb.js.
// Pareamento por código, tarefas, receitas de leitura (JSON, nunca código) e o conserto delas com IA, com aprovação do Julio.
const B = require(`${__hooks}/busca_leads.js`)

const CODIGO_MIN = 10, TAREFA_PRESA_MIN = 30, ESBOCO_DIAS = 7
const ALFA_CODIGO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ", ALFA_TOKEN = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"

function lerJson(rec, k, p) { try { const v = JSON.parse(rec.getString(k) || "null"); return v == null ? p : v } catch (e) { return p } }
function agoraIso(agora) { return (agora || new Date()).toISOString() }

// ---------- pareamento ----------
function criaCodigo(app, empresaId, agora) {
  const codigo = $security.randomStringWithAlphabet(10, ALFA_CODIGO)
  const r = new Record(app.findCollectionByNameOrId("busca_pareamentos"))
  r.set("empresa", empresaId); r.set("codigo_hash", $security.sha256(codigo)); r.set("usado", false)
  r.set("expira", new Date((agora || new Date()).getTime() + CODIGO_MIN * 60000).toISOString())
  app.save(r)
  return { codigo: codigo, expira_em_min: CODIGO_MIN }
}
// Troca o código (uso único, 10 minutos) por um token só desta empresa. O aceite do aviso é obrigatório e fica registrado.
function parear(app, codigo, nome, aceite, agora) {
  if (!aceite || !aceite.versao) throw new Error("É preciso aceitar o aviso para conectar a extensão.")
  const h = $security.sha256(String(codigo || "").trim().toUpperCase())
  let r = null
  try { r = app.findFirstRecordByFilter("busca_pareamentos", "codigo_hash = {:h}", { h: h }) } catch (e) { r = null }
  if (!r || r.getBool("usado") || Date.parse(r.getString("expira")) < (agora || new Date()).getTime()) throw new Error("Código inválido ou vencido. Gere outro no app.")
  r.set("usado", true); app.save(r)
  const token = $security.randomStringWithAlphabet(40, ALFA_TOKEN)
  const x = new Record(app.findCollectionByNameOrId("busca_extensoes"))
  x.set("empresa", r.getString("empresa")); x.set("token_hash", $security.sha256(token)); x.set("nome", String(nome || "Chrome").slice(0, 60)); x.set("ativo", true)
  x.set("aceite", { versao: String(aceite.versao).slice(0, 20), em: agoraIso(agora) }); x.set("ultimo_uso", agoraIso(agora))
  app.save(x)
  return { token: token, empresa: r.getString("empresa") }
}
function autentica(app, token, agora) {
  if (!token || String(token).length < 30) return null
  let x = null
  try { x = app.findFirstRecordByFilter("busca_extensoes", "token_hash = {:h} && ativo = true", { h: $security.sha256(String(token)) }) } catch (e) { x = null }
  if (!x) return null
  x.set("ultimo_uso", agoraIso(agora)); app.save(x)
  return x
}

// ---------- tarefas ----------
// Entrega a próxima tarefa da empresa. Uma que ficou "em andamento" por mais de 30 minutos volta para a fila.
function proximaTarefa(app, ext, agora) {
  agora = agora || new Date()
  const emp = ext.getString("empresa")
  const todas = app.findRecordsByFilter("busca_tarefas", "empresa = {:e} && (estado = 'pendente' || estado = 'em_andamento')", "created", 20, 0, { e: emp }).filter((x) => {
    if (lerJson(x, "passos", {}).onde === "servidor") return false // essa roda sem o Chrome
    if (!lerJson(x, "passos", {}).depois || x.getString("dia") === B.diaBR(agora)) return true
    x.set("estado", "concluida"); app.save(x); return false // o dia virou sem bater a meta: a busca de hoje começa do zero
  })
  const t = todas.filter((x) => x.getString("estado") === "pendente" ? !(Date.parse(lerJson(x, "passos", {}).depois || "") > agora.getTime()) : Date.parse(x.getString("iniciada") || "0") < agora.getTime() - TAREFA_PRESA_MIN * 60000)[0]
  if (!t) return null
  t.set("estado", "em_andamento"); t.set("iniciada", agoraIso(agora)); app.save(t)
  return { id: t.id, passos: Object.assign({ perfil: t.getString("perfil_id") }, lerJson(t, "passos", {})) }
}
// A extensão devolve o resultado (candidatos) ou o motivo da falha. Receber de novo uma tarefa fechada não duplica nada.
function recebeResultado(app, ext, tarefaId, corpo, agora) {
  const t = app.findRecordById("busca_tarefas", String(tarefaId || ""))
  if (t.getString("empresa") !== ext.getString("empresa")) throw new Error("Tarefa não encontrada.")
  if (t.getString("estado") === "concluida" || t.getString("estado") === "falhou") return { duplicado: true }
  if (corpo && corpo.erro) {
    t.set("estado", "falhou"); t.set("motivo", String(corpo.erro.tipo || "outro").slice(0, 20) + ": " + String(corpo.erro.msg || "").slice(0, 200)); t.set("progresso", null); app.save(t)
    return { ok: true, falhou: true }
  }
  agora = agora || new Date()
  const perfil = app.findRecordById("busca_perfis", t.getString("perfil_id"))
  const cands = (Array.isArray(corpo && corpo.candidatos) ? corpo.candidatos : []).slice(0, 200)
  const avisos = (Array.isArray(corpo && corpo.avisos) ? corpo.avisos : []).map((a) => String(a).slice(0, 200)).slice(0, 5)
  const passos = lerJson(t, "passos", {})
  const r = B.recebeCandidatos(app, perfil, cands, avisos, { agora: agora, alvo: passos.alvo })
  const alvo = passos.alvo || (lerJson(perfil, "perfil", {}).meta || 10)
  const total = B.somaStats(passos.resultado, r.stats)
  const depois = proximaHora(corpo && corpo.continua, alvo - r.hoje, t.getString("dia"), agora, app, t.getString("empresa"))
  // Placar do dia de cada um: o servidor manda o total lido hoje; a extensão conta por rodada (o último progresso dela).
  const onde = passos.onde === "servidor" ? "servidor" : "navegador", por = Object.assign({}, passos.por), pl = por[onde] || { novos: 0, lidos: 0 }
  const lidos = onde === "servidor" ? Math.max(pl.lidos, Number(corpo && corpo.lidos) || 0) : pl.lidos + (Number((lerJson(t, "progresso", null) || {}).lidos) || 0)
  por[onde] = { novos: pl.novos + r.stats.novos, lidos: lidos }
  const novo = Object.assign({}, passos, { por: por, resultado: total, meta: Math.max(0, alvo - r.hoje) })
  if (depois) novo.depois = depois; else delete novo.depois
  t.set("estado", depois ? "pendente" : "concluida"); t.set("motivo", avisos.join(" ").slice(0, 300)); t.set("passos", novo); t.set("progresso", null); app.save(t)
  return { ok: true, stats: r.stats, total: total, sobras: r.sobras, rodada: r.rodada, continua: depois || "", auto: perfil.getString("modo") === "auto" }
}
// Quantos leads novos cada tipo de busca trouxe: total até hoje e por dia (os últimos 7, ou desde o primeiro dia de busca).
// servidor = busca automática; navegador = buscas manuais. Tarefa antiga, sem o placar por tipo, vale pelo resultado dela ou pelo lote do dia.
const DIAS_RESUMO = 7
function totaisPorTipo(app, emp, agora) {
  agora = agora || new Date()
  const soma = { servidor: {}, navegador: {} }, total = { servidor: 0, navegador: 0 }
  let primeiro = ""
  app.findRecordsByFilter("busca_tarefas", "empresa = {:e}", "", 0, 0, { e: emp }).forEach((t) => {
    const q = lerJson(t, "passos", {}) || {}, dia = t.getString("dia"), onde = q.onde === "servidor" ? "servidor" : "navegador"
    let por = q.por
    if (!por || !Object.keys(por).length) {
      const novos = q.resultado ? q.resultado.novos || 0
        : app.findRecordsByFilter("busca_lotes", "empresa = {:e} && perfil_id = {:p} && dia = {:d}", "", 0, 0, { e: emp, p: t.getString("perfil_id"), d: dia }).reduce((n, l) => n + ((lerJson(l, "stats", {}) || {}).novos || 0), 0)
      por = { [onde]: { novos: novos } }
    }
    if (dia && (!primeiro || dia < primeiro)) primeiro = dia
    ;["servidor", "navegador"].forEach((k) => { const n = (por[k] && por[k].novos) || 0; total[k] += n; soma[k][dia] = (soma[k][dia] || 0) + n })
  })
  const dias = []
  for (let i = DIAS_RESUMO - 1; i >= 0; i--) { const d = B.diaBR(new Date(agora.getTime() - i * 86400000)); if (primeiro && d >= primeiro) dias.push(d) }
  const de = (k) => ({ total: total[k], dias: dias.map((d) => ({ dia: d, novos: soma[k][d] || 0 })) })
  return { servidor: de("servidor"), navegador: de("navegador") }
}
// O limite do Apify acabou antes da meta: a tarefa de hoje passa para a extensão, se houver uma conectada. Devolve null quando não dá.
const CHROME_ABERTO_MIN = 5
function passaAoChrome(app, tarefaId, motivo, agora) {
  const t = app.findRecordById("busca_tarefas", tarefaId), emp = t.getString("empresa"), q = lerJson(t, "passos", {})
  if (t.getString("dia") !== B.diaBR(agora) || B.planoLeads(app, emp).teto - B.usadoNoMes(app, emp, agora) <= 0) return null
  const falta = (q.alvo || 0) - B.novosHoje(app.findRecordById("busca_perfis", t.getString("perfil_id")), agora)
  const exts = app.findRecordsByFilter("busca_extensoes", "empresa = {:e} && ativo = true", "", 20, 0, { e: emp })
  if (falta <= 0 || !exts.length) return null
  q.onde = "navegador"; q.passou = agoraIso(agora); q.meta = falta; delete q.depois; delete q.erros
  t.set("passos", q); t.set("estado", "pendente"); t.set("motivo", String(motivo).slice(0, 300)); t.set("progresso", null); app.save(t)
  return { aberto: exts.some((x) => Date.parse(x.getString("ultimo_uso").replace(" ", "T") || "0") > agora.getTime() - CHROME_ABERTO_MIN * 60000) }
}
// A extensão conta o que está fazendo (a cada poucos segundos). Só vale para tarefa em andamento da própria empresa.
function registraProgresso(app, ext, tarefaId, corpo, agora) {
  const t = app.findRecordById("busca_tarefas", String(tarefaId || ""))
  if (t.getString("empresa") !== ext.getString("empresa")) throw new Error("Tarefa não encontrada.")
  if (t.getString("estado") !== "em_andamento") return { ignorado: true }
  const n = (v) => Math.max(0, Math.min(100000, parseInt(v, 10) || 0))
  t.set("progresso", { texto: String((corpo && corpo.texto) || "").slice(0, 140), fonte: String((corpo && corpo.fonte) || "").slice(0, 20), lidos: n(corpo && corpo.lidos), candidatos: n(corpo && corpo.candidatos), em: agoraIso(agora) })
  app.save(t)
  return { ok: true }
}
// Texto do aviso quando a busca do dia termina ou falha. total = soma das rodadas de hoje (novos, atualizados, existentes, encontrados).
function resumoFinal(total, auto, falhou) {
  const pl = (k, um, muitos) => k + " " + (k === 1 ? um : muitos)
  if (falhou) return "A busca de leads parou: " + String(falhou).replace(/^\w+:\s*/, "").slice(0, 200) + " Abra Buscar leads e clique em Rodar agora para tentar de novo."
  const nv = (total && total.novos) || 0, at = (total && total.atualizados) || 0, ex = (total && total.existentes) || 0
  if (!nv && !at) return "A busca de leads de hoje terminou sem leads novos" + (ex ? ": os " + pl(ex, "encontrado já estava", "encontrados já estavam") + " na sua base." : ".")
  const partes = [pl(nv, "lead novo", "leads novos")].concat(at ? [pl(at, "contato com dados novos", "contatos com dados novos")] : [])
  return "A busca de leads de hoje terminou: " + partes.join(" e ") + (auto ? ", já em Conversas > Leads." : ", esperando a sua aprovação em Buscar leads.")
}
// Quando a busca volta sozinha. pedido: "ja" (parou antes do teto por hora) ou "hora" (bateu o teto por hora). '' = terminou por hoje.
function proximaHora(pedido, falta, dia, agora, app, emp) {
  if ((pedido !== "ja" && pedido !== "hora") || falta <= 0 || dia !== B.diaBR(agora)) return ""
  if (B.planoLeads(app, emp).teto - B.usadoNoMes(app, emp, agora) <= 0) return ""
  const q = new Date(pedido === "ja" ? agora.getTime() + 2 * 60000 : (Math.floor(agora.getTime() / 3600000) + 1) * 3600000 + 60000)
  return B.diaBR(q) === dia ? q.toISOString() : "" // a virada do dia começa uma busca nova
}

// ---------- receitas ----------
function receitasAtivas(app) {
  return app.findRecordsByFilter("busca_receitas", "estado = 'ativa'", "", 50, 0).map((r) => ({ site: r.getString("site"), passo: r.getString("passo"), versao: r.getInt("versao"), receita: lerJson(r, "json", {}) }))
}
// Só confere o formato (o servidor não tem navegador). A mesma regra de extensao/receita.js; tests/busca-leads/extensao.test.js confere as duas.
function validaReceita(r) {
  if (!r || typeof r !== "object") return { ok: false, erro: "Receita vazia." }
  const temCampos = r.campos && typeof r.campos === "object" && Object.keys(r.campos).length
  const temLista = r.lista && typeof r.lista.sel === "string"
  if (!temCampos && !temLista) return { ok: false, erro: "Sem campos nem lista." }
  let erro = "", obrig = 0
  const confere = (nome, c) => {
    if (!c || typeof c.sel !== "string" || !c.sel.trim() || c.sel.length > 200) { erro = "Seletor inválido em " + nome + "."; return }
    if (/[{};]|javascript:/i.test(c.sel)) { erro = "Seletor com caracteres não permitidos em " + nome + "."; return }
    ;["regex", "limpa"].forEach((k) => { if (c[k] != null) { try { new RegExp(String(c[k])) } catch (e) { erro = "Expressão inválida em " + nome + "." } } })
    if (c.attr != null && !/^[a-z][a-z0-9-]*$/i.test(String(c.attr))) erro = "Atributo inválido em " + nome + "."
    if (c.obrig) obrig++
  }
  Object.keys(r.campos || {}).forEach((k) => { if (!erro) confere(k, r.campos[k]) })
  if (!erro && temLista) confere("lista", r.lista)
  if (erro) return { ok: false, erro: erro }
  if (temCampos && !obrig) return { ok: false, erro: "Marque pelo menos um campo como obrigatório." }
  return { ok: true }
}
function ativaDe(app, site, passo) {
  try { return app.findFirstRecordByFilter("busca_receitas", "site = {:s} && passo = {:p} && estado = 'ativa'", { s: site, p: passo }) } catch (e) { return null }
}
// A extensão relata que uma receita quebrou. Se a receita ativa acabou de ser trocada (menos de 24 h) e tem anterior, volta para ela.
function recebeRelatorio(app, ext, rel, agora) {
  agora = agora || new Date()
  const site = String(rel.site || "").slice(0, 20), passo = String(rel.passo || "").slice(0, 30)
  if (!site || !passo) throw new Error("Relatório incompleto.")
  const ativa = ativaDe(app, site, passo)
  if (!ativa) throw new Error("Não há receita ativa para " + site + "/" + passo + ".")
  if (ativa.getString("anterior") && Date.parse(ativa.getString("ativada_em") || "0") > agora.getTime() - 86400000) {
    const ant = app.findRecordById("busca_receitas", ativa.getString("anterior"))
    ativa.set("estado", "recusada"); ativa.set("motivo", "Falhou no primeiro teste real; voltou para a versão " + ant.getInt("versao") + "."); app.save(ativa)
    ant.set("estado", "ativa"); ant.set("ativada_em", agoraIso(agora)); app.save(ant)
    return { voltou: true, versao: ant.getInt("versao") }
  }
  const dia = agoraIso(agora).slice(0, 10)
  const ja = app.findRecordsByFilter("busca_relatorios", "empresa = {:e} && site = {:s} && passo = {:p} && dia = {:d}", "", 1, 0, { e: ext.getString("empresa"), s: site, p: passo, d: dia })
  if (ja.length) return { duplicado: true }
  const r = new Record(app.findCollectionByNameOrId("busca_relatorios"))
  r.set("empresa", ext.getString("empresa")); r.set("site", site); r.set("passo", passo); r.set("dia", dia)
  r.set("esboco", String(rel.esboco || "").slice(0, 60000)); r.set("faltando", Array.isArray(rel.faltando) ? rel.faltando.map(String).slice(0, 20) : []); r.set("tratado", false)
  app.save(r)
  return { id: r.id }
}
function limpaRelatorios(app, agora) {
  const corte = new Date((agora || new Date()).getTime() - ESBOCO_DIAS * 86400000).toISOString().slice(0, 10)
  app.findRecordsByFilter("busca_relatorios", "dia < {:c}", "", 500, 0, { c: corte }).forEach((r) => app.delete(r))
}
const SISTEMA_CONSERTO = "Você mantém receitas de leitura de páginas web para uma extensão do Chrome. Uma receita é JSON: {\"campos\":{\"nome\":{\"sel\":\"seletor CSS\",\"attr\":\"atributo opcional\",\"regex\":\"opcional, 1º grupo é o valor\",\"limpa\":\"regex a remover, opcional\",\"num\":false,\"obrig\":true}},\"lista\":{\"sel\":\"\",\"attr\":\"\"}}. " +
  "A página mudou e a receita antiga parou de achar alguns campos. Você recebe a receita antiga, os campos que faltaram e um esboço do HTML atual (estrutura sem dados pessoais). " +
  "Proponha uma receita nova com os mesmos campos, usando seletores estáveis (atributos aria-, role, data- e estrutura) e evitando classes que parecem geradas. Responda SOMENTE em JSON: {\"receita\": {...}, \"motivo\": \"o que mudou, em uma frase\"}. Se a mudança for grande demais para trocar seletores, responda {\"receita\": null, \"motivo\": \"explicação\"}."
// Pede à IA uma receita nova a partir de um relatório. Devolve a candidata gravada (ou null com o motivo).
function consertaReceita(app, cfg, relatorio, chama) {
  const site = relatorio.getString("site"), passo = relatorio.getString("passo")
  const ativa = ativaDe(app, site, passo)
  if (!ativa) return { candidata: null, motivo: "Sem receita ativa." }
  let r = null, motivo = ""
  for (let i = 0; i < 3 && !r; i++) {
    const out = chama(app, cfg, "busca_receita", SISTEMA_CONSERTO, JSON.stringify({ receita_antiga: lerJson(ativa, "json", {}), faltaram: lerJson(relatorio, "faltando", []), esboco: relatorio.getString("esboco").slice(0, 40000) }), true, 2500)
    motivo = String((out && out.motivo) || "").slice(0, 300)
    if (!out || !out.receita) return { candidata: null, motivo: motivo || "A IA não propôs receita." }
    const v = validaReceita(out.receita)
    if (v.ok) r = out.receita; else motivo = v.erro
  }
  if (!r) return { candidata: null, motivo: motivo }
  const rec = new Record(app.findCollectionByNameOrId("busca_receitas"))
  const maior = app.findRecordsByFilter("busca_receitas", "site = {:s} && passo = {:p}", "-versao", 1, 0, { s: site, p: passo })[0]
  rec.set("site", site); rec.set("passo", passo); rec.set("versao", (maior ? maior.getInt("versao") : 0) + 1); rec.set("estado", "candidata"); rec.set("json", r); rec.set("motivo", motivo)
  rec.set("anterior", ativa.id)
  app.save(rec)
  relatorio.set("tratado", true); app.save(relatorio)
  return { candidata: rec, motivo: motivo }
}
function aprovaReceita(app, id, agora) {
  const c = app.findRecordById("busca_receitas", id)
  if (c.getString("estado") !== "candidata") throw new Error("Esta receita não está esperando aprovação.")
  const v = validaReceita(lerJson(c, "json", {}))
  if (!v.ok) throw new Error(v.erro)
  const ativa = ativaDe(app, c.getString("site"), c.getString("passo"))
  if (ativa) { ativa.set("estado", "antiga"); app.save(ativa); c.set("anterior", ativa.id) }
  c.set("estado", "ativa"); c.set("ativada_em", agoraIso(agora)); app.save(c)
  return c
}
function recusaReceita(app, id) {
  const c = app.findRecordById("busca_receitas", id)
  if (c.getString("estado") === "candidata") { c.set("estado", "recusada"); app.save(c) }
}

module.exports = { totaisPorTipo, passaAoChrome, registraProgresso, resumoFinal, criaCodigo, parear, autentica, proximaTarefa, recebeResultado, receitasAtivas, validaReceita, recebeRelatorio, limpaRelatorios, consertaReceita, aprovaReceita, recusaReceita }
