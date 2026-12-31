// AbertoCore: aprendizado do atendimento.
// A IA lê as conversas reais (o que o cliente disse e o que a equipe e a IA responderam) e PROPÕE argumentos novos e
// aprendizados para o dono decidir em Conhecimento da IA. Nada entra nas respostas sem o dono aprovar (status "proposto").
// Nunca mexe em afirmações. Liga em Atendimento automático → "Aprender com as conversas" (configuracoes.dados.ia.aprendizado = true).

const MAX_CONVERSAS = 12
const MAX_ARGUMENTOS = 3
const MAX_APRENDIZADOS = 3

function norm(t) { return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim() }

// tira telefone, e-mail e link do texto que vai para a IA e do que ela devolve
function anonimiza(t) {
  return String(t || "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[e-mail]")
    .replace(/https?:\/\/\S+/g, "[link]")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "[número]")
}

// Pontua uma conversa pelo quanto ela ensina. 0 = ignora.
function pontua(d, desdeMs, finais) {
  if (!d || d.ignorado || d.optout) return 0
  const ms = (d.msgs || []).filter((m) => m.de !== "sis" && (m.ts || 0) >= desdeMs)
  const cli = ms.filter((m) => m.de === "cli")
  if (!cli.length) return 0
  const nossas = ms.filter((m) => m.de === "eq" || m.de === "ia" || m.de === "bot")
  let p = 1
  if (nossas.length) p += 1
  const et = d.etapa || ""
  if (finais && finais[0] && et === finais[0]) p += 4 // fechou
  else if (finais && finais[1] && et === finais[1]) p += 3 // perdeu
  if ((d.hist || []).some((h) => (h.ts || 0) >= desdeMs)) p += 3 // avançou de etapa
  if (d.ia && d.ia.atencao) p += 2 // objeção ou reclamação
  return p
}

function candidatas(app, IA, empresaId, desdeMs, finais) {
  const desde = new Date(desdeMs).toISOString().replace("T", " ")
  let recs = []
  try { recs = app.findRecordsByFilter("contatos", "empresa = {:e} && updated >= {:t}", "-updated", 300, 0, { e: empresaId, t: desde }) } catch (e) { return [] }
  return recs
    .map((r) => { const d = IA.lerDados(r); d.id = r.getInt("local_id"); return { d: d, p: pontua(d, desdeMs, finais) } })
    .filter((x) => x.p > 0)
    .sort((a, b) => b.p - a.p)
    .slice(0, MAX_CONVERSAS)
    .map((x) => x.d)
}

const SIS = (ctx, existentes) =>
  "Você melhora a IA de atendimento de " + ctx.nome + ". Leia conversas reais entre clientes e a empresa (equipe, IA ou chatbot) e proponha o que a IA de atendimento deveria saber ou dizer a partir de agora. " +
  "Responda só com JSON: {\"argumentos\":[{\"quando\": string (o TIPO de situação ou objeção, curto, não a frase exata do cliente), \"argumento\": string (um PRINCÍPIO de como conduzir esse tipo de situação, até 300 caracteres, que sirva para casos parecidos e não só para esta conversa; sem inventar nada), \"exemplo\": string (um exemplo curto e genérico de como aplicar, sem nome nem detalhe de uma pessoa)}], " +
  "\"aprendizados\":[{\"o_que_aconteceu\": string (curto), \"licao\": string (o que se aprende), \"ajuste\": string (o que mudar na prática)}]}.\n" +
  "Regras: no máximo " + MAX_ARGUMENTOS + " argumentos e " + MAX_APRENDIZADOS + " aprendizados. Proponha um argumento só quando a situação aparecer na conversa e NÃO estiver coberta pelos argumentos aprovados nem pelos já sugeridos. " +
  "Valorize o que a equipe disse e funcionou (o cliente avançou, fechou ou agradeceu) e o que a equipe fez para contornar uma objeção. Só use fatos que estejam nas conversas ou nas informações e afirmações abaixo; não invente preços, prazos, descontos nem promessas de resultado. " +
  "Nunca escreva nome, telefone, e-mail ou dado de uma pessoa. Se não houver nada novo, devolva listas vazias. Português do Brasil.\n\n" +
  "O que a IA já sabe (aprovado):\n" + (ctx.playbook || "(nada ainda)").slice(0, 9000) +
  (ctx.base ? "\n\nInformações do negócio:\n" + String(ctx.base).slice(0, 2500) : "") +
  (existentes.length ? "\n\nJá sugeridos, pausados ou recusados (não repita):\n" + existentes.join("\n").slice(0, 3000) : "")

// Valida e limpa o que a IA devolveu.
function limpaResposta(r) {
  const s = (v, n) => anonimiza(String(v == null ? "" : v)).replace(/\s+/g, " ").trim().slice(0, n)
  const arr = (v) => (Array.isArray(v) ? v : [])
  const argumentos = arr(r && r.argumentos).map((a) => ({ quando: s(a && a.quando, 400), texto: s(a && a.argumento, 600), exemplo: s(a && a.exemplo, 600) }))
    .filter((a) => a.quando && a.texto).slice(0, MAX_ARGUMENTOS)
  const aprendizados = arr(r && r.aprendizados).map((a) => ({ o_que: s(a && a.o_que_aconteceu, 400), licao: s(a && a.licao, 600), ajuste: s(a && a.ajuste, 600) }))
    .filter((a) => a.licao).slice(0, MAX_APRENDIZADOS)
  return { argumentos: argumentos, aprendizados: aprendizados }
}

// Roda para uma empresa. janelaMs: quanto tempo para trás olhar. Devolve { analisadas, propostos, aprendizados }.
function aprende(app, cfg, janelaMs) {
  const IA = require(`${__hooks}/ia.js`)
  const K = require(`${__hooks}/conhecimento.js`)
  const empresaId = cfg.getString("empresa")
  const ctx = IA.contextoEmpresa(app, empresaId)
  const conv = candidatas(app, IA, empresaId, Date.now() - janelaMs, ctx.finais)
  if (!conv.length) return { analisadas: 0, propostos: 0, aprendizados: 0 }

  const todos = K.lista(app, empresaId)
  const existentes = todos.filter((r) => r.getString("tipo") === "argumento" && r.getString("status") !== "ativo")
    .map((r) => "- " + r.getString("quando") + ": " + r.getString("texto").slice(0, 120))
  const texto = conv.map((d, i) =>
    "### Conversa " + (i + 1) + " (etapa: " + (d.etapa || "-") + (d.ia && d.ia.resumo ? "; resumo: " + d.ia.resumo : "") + ")\n" + anonimiza(IA.conversa(d, 14))
  ).join("\n\n")

  const r = limpaResposta(IA.chama(app, cfg, "aprendizado", SIS(ctx, existentes), texto, true, 1500))

  const col = app.findCollectionByNameOrId("conhecimento")
  const vistos = {}
  todos.forEach((x) => { vistos[x.getString("tipo") + ":" + norm(x.getString("tipo") === "argumento" ? x.getString("texto") : x.getString("texto")).slice(0, 80)] = true })
  const hoje = IA.diaBR(), agora = new Date().toISOString()
  let propostos = 0, aprendizados = 0
  r.argumentos.forEach((a) => {
    const k = "argumento:" + norm(a.texto).slice(0, 80)
    if (vistos[k]) return
    vistos[k] = true
    const rec = new Record(col)
    rec.set("empresa", empresaId); rec.set("tipo", "argumento"); rec.set("status", "proposto"); rec.set("fonte", "ia")
    rec.set("codigo", ("IA" + hoje.slice(5).replace("-", "") + "-" + (propostos + 1)).slice(0, 20))
    rec.set("quando", a.quando); rec.set("texto", a.texto); rec.set("exemplo", a.exemplo); rec.set("pode_usar", true)
    rec.set("origem", "IA " + hoje + " · " + conv.length + " conversas"); rec.set("decidido_em", agora)
    app.save(rec); propostos++
  })
  r.aprendizados.forEach((a) => {
    const k = "aprendizado:" + norm(a.licao).slice(0, 80)
    if (vistos[k]) return
    vistos[k] = true
    const rec = new Record(col)
    rec.set("empresa", empresaId); rec.set("tipo", "aprendizado"); rec.set("status", "ativo"); rec.set("fonte", "ia")
    rec.set("texto", a.licao); rec.set("quando", a.o_que); rec.set("exemplo", a.ajuste); rec.set("pode_usar", true)
    rec.set("origem", "IA " + hoje); rec.set("decidido_em", agora)
    app.save(rec); aprendizados++
  })
  if (propostos) {
    try { IA.postaChat(app, empresaId, "ia", "aviso", "Aprendi com as conversas: " + propostos + (propostos === 1 ? " sugestão nova espera" : " sugestões novas esperam") + " a sua decisão em Conhecimento da IA.", "") } catch (e) {}
  }
  return { analisadas: conv.length, propostos: propostos, aprendizados: aprendizados }
}


// ---- Reciclagem: junta 2 ou 3 itens parecidos em um só, para a lista não crescer sem fim ----
// Argumentos e afirmações: vira uma sugestão (proposto) com origem "Recicla:id,id"; ao aprovar, os antigos são pausados.
// Aprendizados não entram nas respostas: a junção é automática e os antigos ficam pausados (recuperáveis).
const RECICLA_MIN = { argumento: 12, afirmacao: 20, aprendizado: 15 }
const RECICLA_GRUPOS = 4
const REAV_GRUPOS = 8
const PREFIXO = "Recicla:"

function sisRecicla(ctx, tipo, forca, objetivo) {
  if (forca) return "Você reavalia o conhecimento da IA de atendimento de " + ctx.nome + ". Leia a lista inteira e pense de forma AMPLA: a IA deve guiar a conversa por princípios, e não responder cada pergunta com uma resposta pronta. Faça duas coisas: (1) junte 2 a 5 itens que tratam do mesmo assunto em UM texto melhor; (2) reescreva sozinho (grupo de 1 item) o item que está específico demais, preso a uma pergunta ou a um caso, como um princípio mais amplo (a ideia, o porquê e como conduzir). Cada texto novo deve ser um PRINCÍPIO: comece por uma frase curta que nomeia o princípio (ex.: \"Antes de oferecer, mostrar que entendeu o negócio dele\"), diga como ele serve ao objetivo da empresa nas conversas (\" + objetivo + \") e como conduzir a conversa nesse espírito, sem script nem resposta decorada; o campo quando traz o princípio em poucas palavras. Deixe de fora o que já está bom e amplo. Não copie frases de clientes nem nomes. Mantenha todos os fatos, números e condições; não invente nada. " +
    "Responda só com JSON: {\"grupos\":[{\"itens\":[números dos itens], \"quando\": string (situação, curta), \"texto\": string (até 450 caracteres, tom de conversa), \"exemplo\": string (resposta curta de exemplo, ou vazio)}]}. No máximo " + REAV_GRUPOS + " grupos; um item em um grupo só. " +
    (tipo === "afirmacao" ? "Nunca junte uma afirmação PROIBIDA com uma permitida; uma afirmação PROIBIDA continua proibida. " : "") + "Nunca escreva dado de uma pessoa. Português do Brasil."
  return "Você organiza o conhecimento da IA de atendimento de " + ctx.nome + ". A lista abaixo está longa e tem itens que dizem quase a mesma coisa. " +
    "Encontre grupos de 2 ou 3 itens que tratam do MESMO assunto e escreva UM texto melhor que substitui o grupo. O texto deve ser um PRINCÍPIO geral (a ideia, o porquê e como conduzir a conversa), que valha para vários casos parecidos, e não uma pergunta específica com uma resposta pronta. Não copie frases de clientes nem de exemplos; o campo \"quando\" descreve o TIPO de situação, não uma frase exata. " +
    "Responda só com JSON: {\"grupos\":[{\"itens\":[números dos itens do grupo], \"quando\": string (situação, curta), \"texto\": string (até 350 caracteres, tom de conversa), \"exemplo\": string (resposta curta de exemplo, ou vazio)}]}.\n" +
    "Regras: no máximo " + RECICLA_GRUPOS + " grupos; cada grupo com 2 ou 3 itens, e um item em um grupo só. Só junte o que é realmente parecido; se nada se repete, devolva grupos vazio. " +
    "Mantenha todos os fatos, números e condições dos itens do grupo; não invente nada. " +
    (tipo === "afirmacao" ? "Nunca junte uma afirmação PROIBIDA com uma permitida. " : "") +
    "Nunca escreva nome, telefone, e-mail ou dado de uma pessoa. Português do Brasil."
}

function objetivoDe(app, empresaId) {
  try { const A = require(`${__hooks}/atende.js`); return String(A.cfgAtendimento(app, empresaId).objetivo || A.PADRAO.objetivo).slice(0, 400) } catch (e) { return "" }
}

function recicla(app, cfg, opts) {
  const forca = !!(opts && opts.forca), soTipo = opts && opts.tipo
  const IA = require(`${__hooks}/ia.js`)
  const K = require(`${__hooks}/conhecimento.js`)
  const empresaId = cfg.getString("empresa")
  const todos = K.lista(app, empresaId)
  const ctx = IA.contextoEmpresa(app, empresaId)
  const col = app.findCollectionByNameOrId("conhecimento")
  const agora = new Date().toISOString(), hoje = IA.diaBR()
  // conjuntos já sugeridos (em qualquer situação) e itens já dentro de uma sugestão aberta
  const jaVistos = {}, emProposta = {}
  todos.forEach((r) => {
    const o = r.getString("origem")
    if (o.indexOf(PREFIXO) !== 0) return
    const ids = o.slice(PREFIXO.length).split(",").filter(Boolean)
    jaVistos[ids.slice().sort().join(",")] = true
    if (r.getString("status") === "proposto") ids.forEach((id) => { emProposta[id] = true })
  })
  const res = { propostos: 0, juntados: 0 }
  Object.keys(RECICLA_MIN).forEach((tipo) => {
    if (soTipo && tipo !== soTipo) return
    const itens = todos.filter((r) => r.getString("tipo") === tipo && r.getString("status") === "ativo" && !emProposta[r.id])
    if (itens.length < (forca ? 2 : RECICLA_MIN[tipo])) return
    const lote = itens.slice(0, 60)
    const lista = lote.map((r, i) => (i + 1) + ") " + (tipo === "afirmacao" && !r.getBool("pode_usar") ? "PROIBIDA: " : "") + (r.getString("quando") ? r.getString("quando") + " | " : "") + r.getString("texto").slice(0, 400)).join("\n")
    let out
    try { out = IA.chama(app, cfg, "aprendizado", sisRecicla(ctx, tipo, forca, objetivoDe(app, empresaId)), lista, true, forca ? 2500 : 1500) } catch (e) { return }
    const usados = {}
    ;((out && out.grupos) || []).slice(0, forca ? REAV_GRUPOS : RECICLA_GRUPOS).forEach((g) => {
      const nums = (Array.isArray(g && g.itens) ? g.itens : []).map((n) => parseInt(n, 10) - 1)
      const uniq = nums.filter((n, i) => n >= 0 && n < lote.length && nums.indexOf(n) === i && !usados[n])
      if (uniq.length < (forca ? 1 : 2) || uniq.length > (forca ? 5 : 3) || uniq.length !== nums.length) return
      const rs = uniq.map((n) => lote[n])
      if (tipo === "afirmacao" && rs.some((r) => r.getBool("pode_usar") !== rs[0].getBool("pode_usar"))) return
      const texto = anonimiza(String(g.texto || "")).replace(/\s+/g, " ").trim().slice(0, 600)
      if (!texto) return
      if (uniq.length === 1 && norm(texto) === norm(lote[uniq[0]].getString("texto"))) return // reescrita igual: nada a propor
      const quando = anonimiza(String(g.quando || "")).replace(/\s+/g, " ").trim().slice(0, 400)
      const exemplo = anonimiza(String(g.exemplo || "")).replace(/\s+/g, " ").trim().slice(0, 600)
      const ids = rs.map((r) => r.id)
      const chave = ids.slice().sort().join(",")
      if (jaVistos[chave]) return
      jaVistos[chave] = true
      uniq.forEach((n) => { usados[n] = true })
      const rec = new Record(col)
      rec.set("empresa", empresaId); rec.set("tipo", tipo); rec.set("fonte", "ia"); rec.set("pode_usar", tipo === "afirmacao" ? rs[0].getBool("pode_usar") : true)
      rec.set("quando", quando || rs[0].getString("quando")); rec.set("texto", texto); rec.set("exemplo", exemplo)
      rec.set("decidido_em", agora)
      if (tipo === "aprendizado") {
        rec.set("status", "ativo"); rec.set("origem", "IA " + hoje + " · juntou " + rs.length)
        app.save(rec)
        rs.forEach((r) => { r.set("status", "pausado"); r.set("decidido_por", "IA (reciclagem)"); r.set("decidido_em", agora); app.save(r) })
        res.juntados++
      } else {
        rec.set("status", "proposto"); rec.set("origem", PREFIXO + ids.join(","))
        rec.set("codigo", ("R" + hoje.slice(5).replace("-", "") + "-" + (res.propostos + 1)).slice(0, 20))
        app.save(rec); res.propostos++
      }
    })
  })
  if (res.propostos) {
    try { IA.postaChat(app, empresaId, "ia", "aviso", "Juntei itens parecidos de Conhecimento da IA: " + res.propostos + (res.propostos === 1 ? " sugestão espera" : " sugestões esperam") + " a sua decisão. Ao aprovar, os antigos ficam pausados.", "") } catch (e) {}
  }
  return res
}

// Opt-in: só roda se o dono ligou "Aprender com as conversas".
function ligado(app, empresaId) {
  try { return require(`${__hooks}/atende.js`).cfgAtendimento(app, empresaId).aprendizado === true } catch (e) { return false }
}

// Rotina diária (todas as empresas com a chave ligada e a IA conectada).
function rodaAprendizado(app) {
  const IA = require(`${__hooks}/ia.js`)
  let n = 0
  app.findRecordsByFilter("ia_config", "api_key != ''", "", 200, 0).forEach((cfg) => {
    const emp = cfg.getString("empresa")
    if (!ligado(app, emp) || IA.iaPausada(app, emp)) return
    if (require(`${__hooks}/observacao.js`).calada(app, emp)) return // em observação, quem lê as conversas é a observação
    try { aprende(app, cfg, 26 * 3600000); try { recicla(app, cfg) } catch (e2) { app.logger().warn("ia: reciclagem falhou", "empresa", emp, "erro", String(e2.message || e2)) } n++ } catch (e) { app.logger().warn("ia: aprendizado falhou", "empresa", emp, "erro", String(e.message || e)) }
  })
  return n
}

module.exports = { recicla, pontua, candidatas, limpaResposta, anonimiza, aprende, ligado, rodaAprendizado, MAX_CONVERSAS }
