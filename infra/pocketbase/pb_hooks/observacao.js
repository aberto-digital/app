// AbertoCore: observação do atendimento.
// Por um período (padrão 15 dias) a IA de atendimento fica calada, lê só as conversas respondidas por PESSOAS e sugere
// afirmações, argumentos (status "proposto", o dono decide) e registra aprendizados (não entram nas respostas).
// estado: "ativa" (lendo) | "terminou" (acabou o período, espera o dono ligar a IA ou continuar) | "encerrada"

const DIA = 86400000
const PERIODOS = [7, 15, 30]
const MAX_CONVERSAS = 40 // por leitura
const LOTE = 10          // conversas por chamada à IA
const MAX_SUGESTOES = 5  // por dia
const MIN_CONVERSAS = 30 // abaixo disso, avisa que ainda foi pouco
const CONFIRMAR = "Confirmar:" // origem de afirmação com valores diferentes: só entra depois de editada

const limpa = (t, n) => String(t == null ? "" : t).replace(/\s+/g, " ").trim().slice(0, n)
const lista = (v) => (Array.isArray(v) ? v : [])
const norm = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim()

function registro(app, emp) { try { return app.findFirstRecordByFilter("observacoes", "empresa = {:e}", { e: emp }) } catch (e) { return null } }
function ler(rec) { if (!rec) return null; try { const d = JSON.parse(rec.getString("dados") || "null"); return d && d.estado ? d : null } catch (e) { return null } }
function situacao(app, emp) { return ler(registro(app, emp)) }
// a IA de atendimento fica calada do começo até o dono decidir no fim
function calada(app, emp) { const o = situacao(app, emp); return !!o && (o.estado === "ativa" || o.estado === "terminou") }
// lê de novo, muda e grava: o dono pode ter mexido enquanto a IA lia as conversas
function mexe(app, emp, fn) {
  const rec = registro(app, emp), o = ler(rec)
  if (!o) return null
  fn(o); rec.set("dados", o); app.save(rec)
  return o
}
function principios(b) {
  return { foco: limpa(b.foco, 300), nunca: limpa(b.nunca, 300), trato: limpa(b.trato, 300) }
}
function comeca(app, emp, b) {
  const dias = PERIODOS.indexOf(parseInt(b.dias, 10)) >= 0 ? parseInt(b.dias, 10) : 15, agora = Date.now()
  const rec = registro(app, emp) || new Record(app.findCollectionByNameOrId("observacoes"))
  const o = Object.assign({ estado: "ativa", dias: dias, de: agora, ate: agora + dias * DIA, lidos: {}, fatos: [], sug: { afirmacao: 0, argumento: 0, aprendizado: 0 }, pedido: 0, ult: 0, hoje: { dia: "", n: 0 }, resumo: null }, principios(b))
  rec.set("empresa", emp); rec.set("dados", o); app.save(rec)
  return o
}
// o que a tela recebe (sem a lista do que já foi lido)
function publica(o) {
  if (!o) return null
  const agora = Date.now(), n = Object.keys(o.lidos || {}).length
  return {
    estado: o.estado, dias: o.dias, de: o.de, ate: o.ate, foco: o.foco, nunca: o.nunca, trato: o.trato,
    dia: Math.max(1, Math.min(o.dias, Math.floor((agora - o.de) / DIA) + 1)), faltam: Math.max(0, Math.ceil((o.ate - agora) / DIA)),
    conversas: n, poucas: n < MIN_CONVERSAS, minimo: MIN_CONVERSAS, sug: o.sug, lendo: !!o.pedido, ult: o.ult || 0, resumo: o.resumo || null,
  }
}

// Mensagens escritas por uma pessoa da equipe depois que o cliente falou. Fora: respostas da IA (e a cópia delas), chatbot e a abordagem inicial.
function daPessoa(d) {
  const ms = d.msgs || [], ia = {}
  ms.forEach((m) => { if (m.de === "ia" || m.de === "bot") ia[norm(m.txt)] = true })
  const ini = ms.findIndex((m) => m.de === "cli")
  return ini < 0 ? [] : ms.filter((m, i) => i > ini && m.de === "eq" && !m.erro && limpa(m.transcricao || m.txt, 10) && !ia[norm(m.txt)])
}
// conversas com resposta nova de uma pessoa, da mais antiga para a mais nova
function paraLer(app, IA, emp, o) {
  const desde = o.de - 15 * DIA // aproveita também os 15 dias anteriores ao começo
  const recs = app.findRecordsByFilter("contatos", "empresa = {:e} && updated >= {:t}", "-updated", 0, 0, { e: emp, t: new Date(desde).toISOString().replace("T", " ") })
  return recs.map((r) => { const d = IA.lerDados(r); d.id = r.getInt("local_id"); return d })
    .filter((d) => !d.ignorado && !d.optout)
    .map((d) => { const p = daPessoa(d).filter((m) => (m.ts || 0) >= desde); return { d: d, ts: p.reduce((a, m) => Math.max(a, m.ts || 0), 0) } })
    .filter((x) => x.ts > ((o.lidos || {})[x.d.id] || 0))
    .sort((a, b) => a.ts - b.ts)
}

function sis(ctx, o, existentes, fatos) {
  return "Você observa como a equipe de " + ctx.nome + " atende os clientes, para ensinar a IA de atendimento a trabalhar do mesmo jeito. Nas conversas, só as falas de \"Equipe\" foram escritas por pessoas: aprenda SÓ com elas. Falas de \"IA\" e \"Chatbot\" servem apenas de contexto.\n" +
    "PRINCÍPIOS DESTE NEGÓCIO, ditos pelo dono (tudo o que você sugerir precisa respeitar isto; se a equipe fez algo contrário, não sugira):\n" +
    "- O que mais importa: " + (o.foco || "(não informado)") + "\n- O que nunca prometer ou fazer: " + (o.nunca || "(não informado)") + "\n- Como tratar as pessoas: " + (o.trato || "(não informado)") + "\n\n" +
    "Responda só com JSON: {\"fatos\":[{\"texto\": string (UM fato do negócio que a Equipe afirmou: preço, prazo, regra, serviço, forma de pagamento, endereço, horário; frase completa e curta), \"conversas\":[números das conversas em que a Equipe disse isso], \"visto\": número do fato da lista FATOS JÁ VISTOS se for o mesmo, ou null, \"divergencia\": string (se a Equipe disse valores diferentes para a mesma coisa, escreva quais; senão vazio)}], " +
    "\"argumentos\":[{\"quando\": string (o TIPO de situação ou objeção, curto), \"argumento\": string (um PRINCÍPIO de como a Equipe conduz esse tipo de situação, até 300 caracteres, que sirva para casos parecidos), \"exemplo\": string (curto e genérico)}], " +
    "\"aprendizados\":[{\"o_que_aconteceu\": string, \"licao\": string, \"ajuste\": string}]}.\n" +
    "Regras: até 8 fatos, 3 argumentos e 2 aprendizados. Fato vale para qualquer cliente: NÃO inclua o que foi combinado só com uma pessoa (o horário dela, um desconto especial, um endereço de entrega). Copie os números como a Equipe escreveu; não calcule nem complete. " +
    "Ignore conversas pessoais (família, amigos, assuntos sem relação com o negócio) e nunca tire nada delas. Nunca escreva nome, telefone, e-mail, documento, saúde ou outro dado de uma pessoa. Não repita o que a IA já sabe nem o que já foi sugerido ou recusado. Sem novidade, devolva listas vazias. Português do Brasil.\n\n" +
    "FATOS JÁ VISTOS em outras conversas (se aparecer de novo, devolva com \"visto\"):\n" + (fatos.map((f, i) => (i + 1) + ") " + f.texto).join("\n") || "(nenhum)") +
    "\n\nO que a IA já sabe:\n" + ((ctx.playbook || "") + "\n" + (ctx.base || "")).trim().slice(0, 9000) +
    (existentes.length ? "\n\nJá sugeridos, pausados ou recusados (não repita):\n" + existentes.join("\n").slice(0, 4000) : "")
}

// todo número do texto precisa ter sido escrito por uma pessoa da equipe: evita preço ou prazo inventado
const numeros = (t) => (String(t || "").match(/\d+(?:[.,]\d+)*/g) || []).map((n) => n.replace(/[.,]00$/, "").replace(/[.,]/g, ""))
function numerosConferem(texto, fonte) { const f = {}; numeros(fonte).forEach((n) => { f[n] = true }); return numeros(texto).every((n) => f[n]) }

// Lê um lote e devolve o que mudou. Não grava nada: quem chama grava tudo junto.
function leLote(app, cfg, IA, A, ctx, o, lote, existentes, fatos) {
  const texto = lote.map((x, i) => "### Conversa " + (i + 1) + "\n" + A.anonimiza(IA.conversa(x.d, 40))).join("\n\n")
  const r = IA.chama(app, cfg, "aprendizado", sis(ctx, o, existentes, fatos), texto, true, 2500) || {}
  lista(r.fatos).slice(0, 8).forEach((f) => {
    const t = A.anonimiza(limpa(f && f.texto, 600))
    const idx = lista(f && f.conversas).map((n) => parseInt(n, 10) - 1).filter((n, i, a) => n >= 0 && n < lote.length && a.indexOf(n) === i)
    if (!t || !idx.length) return
    const velho = fatos[parseInt(f.visto, 10) - 1] || fatos.filter((x) => norm(x.texto) === norm(t))[0]
    const fonte = idx.map((n) => daPessoa(lote[n].d).map((m) => m.transcricao || m.txt).join(" ")).join(" ")
    if (!numerosConferem(t, fonte + (velho ? " " + velho.texto : ""))) return
    const div = A.anonimiza(limpa(f.divergencia, 300)), ids = idx.map((n) => lote[n].d.id)
    const alvo = velho || { texto: t, c: [], div: "" }
    alvo.c = alvo.c.concat(ids).filter((id, i, a) => a.indexOf(id) === i).slice(0, 20)
    if (div) alvo.div = div
    if (!velho) fatos.push(alvo)
  })
  return A.limpaResposta(r)
}

// Lê as conversas novas de uma empresa. Devolve { lidas, propostos, aprendizados, sobraram }.
function observa(app, cfg) {
  const IA = require(`${__hooks}/ia.js`), A = require(`${__hooks}/aprendizado.js`), K = require(`${__hooks}/conhecimento.js`)
  const emp = cfg.getString("empresa"), o = situacao(app, emp)
  const res = { lidas: 0, propostos: 0, aprendizados: 0, sobraram: 0 }
  if (!o || o.estado !== "ativa") return res
  const fila = paraLer(app, IA, emp, o), vez = fila.slice(0, MAX_CONVERSAS)
  const ctx = IA.contextoEmpresa(app, emp), todos = K.lista(app, emp), vistos = {}
  todos.forEach((r) => { vistos[r.getString("tipo") + ":" + norm(r.getString("texto")).slice(0, 80)] = true })
  const existentes = todos.filter((r) => r.getString("tipo") !== "aprendizado" && r.getString("status") !== "ativo").map((r) => "- " + (r.getString("quando") ? r.getString("quando") + ": " : "") + r.getString("texto").slice(0, 140))
  const fatos = lista(o.fatos).slice(), args = lista(o.args).slice(), apr = [], lidos = {}
  let erro = null
  for (let i = 0; i < vez.length; i += LOTE) {
    const lote = vez.slice(i, i + LOTE)
    let r
    try { r = leLote(app, cfg, IA, A, ctx, o, lote, existentes, fatos) } catch (e) { erro = e; break } // o que faltou fica para a próxima leitura
    r.argumentos.forEach((a) => { if (!args.some((x) => norm(x.texto) === norm(a.texto))) args.push(a) })
    r.aprendizados.forEach((a) => apr.push(a))
    lote.forEach((x) => { lidos[x.d.id] = x.ts }); res.lidas += lote.length
  }
  if (erro && !res.lidas) throw erro
  // no máximo 5 sugestões por dia; o que passar disso espera a próxima leitura
  const hoje = IA.diaBR(), agora = new Date().toISOString(), col = app.findCollectionByNameOrId("conhecimento")
  let vagas = MAX_SUGESTOES - (o.hoje && o.hoje.dia === hoje ? o.hoje.n : 0), seq = MAX_SUGESTOES - vagas
  const sug = { afirmacao: 0, argumento: 0, aprendizado: 0 }
  const cria = (tipo, status, v) => {
    const k = tipo + ":" + norm(v.texto).slice(0, 80)
    if (vistos[k]) return false
    vistos[k] = true
    const rec = new Record(col)
    rec.set("empresa", emp); rec.set("tipo", tipo); rec.set("status", status); rec.set("fonte", "ia"); rec.set("pode_usar", true)
    rec.set("codigo", status === "proposto" ? "OB" + hoje.slice(5).replace("-", "") + "-" + (++seq) : "")
    rec.set("quando", v.quando || ""); rec.set("texto", v.texto); rec.set("exemplo", v.exemplo || ""); rec.set("condicao", v.condicao || "")
    rec.set("origem", v.origem); rec.set("decidido_em", agora)
    app.save(rec); sug[tipo]++
    return true
  }
  const prontos = fatos.filter((f) => f.c.length >= 2), espera = fatos.filter((f) => f.c.length < 2), sobraF = [], sobraA = []
  prontos.forEach((f) => {
    if (vagas <= 0) { sobraF.push(f); return }
    if (cria("afirmacao", "proposto", { texto: f.texto, condicao: f.div ? "A equipe disse valores diferentes: " + f.div : "", origem: (f.div ? CONFIRMAR + " " : "Observação ") + hoje + " · " + f.c.length + " conversas" })) vagas--
  })
  args.forEach((a) => {
    if (vagas <= 0) { sobraA.push(a); return }
    if (cria("argumento", "proposto", { quando: a.quando, texto: a.texto, exemplo: a.exemplo, origem: "Observação " + hoje })) vagas--
  })
  apr.forEach((a) => cria("aprendizado", "ativo", { quando: a.o_que, texto: a.licao, exemplo: a.ajuste, origem: "Observação " + hoje }))
  res.propostos = sug.afirmacao + sug.argumento; res.aprendizados = sug.aprendizado; res.sobraram = fila.length - res.lidas
  mexe(app, emp, (n) => {
    if (n.de !== o.de) return // o dono recomeçou a observação enquanto a IA lia
    n.lidos = Object.assign({}, n.lidos, lidos); n.fatos = sobraF.concat(espera.slice(-60)); n.args = sobraA.slice(-15)
    Object.keys(sug).forEach((k) => { n.sug[k] = (n.sug[k] || 0) + sug[k] })
    n.hoje = { dia: hoje, n: MAX_SUGESTOES - vagas }; n.ult = Date.now()
  })
  return res
}

// Fim do período: o que aprendeu e o que falta saber. A IA continua calada até o dono decidir.
function termina(app, cfg) {
  const IA = require(`${__hooks}/ia.js`), A = require(`${__hooks}/aprendizado.js`), K = require(`${__hooks}/conhecimento.js`)
  const emp = cfg.getString("empresa"), o = situacao(app, emp)
  if (!o || o.estado !== "ativa") return null
  let resumo = { aprendeu: "", falta: [] }
  try {
    const ctx = IA.contextoEmpresa(app, emp)
    const it = K.lista(app, emp).filter((r) => r.getString("status") === "proposto" || r.getString("status") === "ativo").slice(0, 80).map((r) => "- " + r.getString("tipo") + ": " + r.getString("texto").slice(0, 200)).join("\n")
    const r = IA.chama(app, cfg, "aprendizado", "Terminou o período em que você observou o atendimento de " + ctx.nome + ". O que mais importa para o dono: " + (o.foco || "-") + ". Com base no que já se sabe (abaixo), responda só com JSON: {\"aprendeu\": string (até 3 frases simples, para o dono, sobre como a equipe atende), \"falta\": [string (até 5 informações importantes para atender bem este tipo de negócio que NÃO estão na lista, cada uma como uma pergunta curta ao dono)]}. Não invente fatos. Português do Brasil.",
      "Informações do negócio:\n" + String(ctx.base || "(vazio)").slice(0, 3000) + "\n\nO que já se sabe:\n" + (it || "(nada)"), true, 700) || {}
    resumo = { aprendeu: A.anonimiza(limpa(r.aprendeu, 600)), falta: lista(r.falta).map((x) => A.anonimiza(limpa(x, 200))).filter(Boolean).slice(0, 5) }
  } catch (e) { app.logger().warn("observação: resumo final falhou", "empresa", emp, "erro", String(e.message || e)) }
  const n = mexe(app, emp, (x) => { if (x.estado === "ativa" && x.ate <= Date.now()) { x.estado = "terminou"; x.pedido = 0; x.resumo = resumo } })
  if (n && n.estado === "terminou") {
    const c = Object.keys(n.lidos || {}).length
    avisa(app, emp, "Terminei de observar o atendimento: li " + c + (c === 1 ? " conversa" : " conversas") + (c < MIN_CONVERSAS ? ", ainda poucas para aprender bem" : "") + ". A IA continua sem responder os clientes até você decidir: ligar a IA ou observar mais 7 dias.")
  }
  return n
}
function avisa(app, emp, txt) { try { require(`${__hooks}/ia.js`).postaChat(app, emp, "ia", "aviso", txt, "", null, "tela:assistente") } catch (e) {} }

// noturna = true: todas as empresas em observação. false (a cada minuto): só quem pediu "Ler agora" ou chegou ao fim do período.
function roda(app, noturna) {
  const IA = require(`${__hooks}/ia.js`), st = app.store(), trava = "observacao_rodando"
  let recs = []
  try { recs = app.findRecordsByFilter("observacoes", "dados ~ '\"estado\":\"ativa\"'", "", 0, 0) } catch (e) { return 0 }
  recs = recs.filter((r) => { const o = ler(r); return o && o.estado === "ativa" && (noturna || o.pedido || o.ate <= Date.now()) })
  if (!recs.length || Date.now() - (+st.get(trava) || 0) < 10 * 60000) return 0
  st.set(trava, Date.now())
  let n = 0
  try {
    recs.forEach((rec) => {
      const emp = rec.getString("empresa"), o = ler(rec), pedido = !!o.pedido, fim = o.ate <= Date.now()
      st.set(trava, Date.now())
      const cfg = IA.cfgDaEmpresa(app, emp), semIA = !cfg || !cfg.getString("api_key") || !!IA.iaPausada(app, emp)
      try {
        if (semIA) { if (pedido) avisa(app, emp, "Não consegui ler as conversas: a IA está sem chave ou sem franquia neste mês.") }
        else {
          const r = observa(app, cfg); n++
          if (r.propostos) avisa(app, emp, "Observei o atendimento e tenho " + r.propostos + (r.propostos === 1 ? " sugestão" : " sugestões") + " para você aprovar em Atendimento da IA, O que sabe.")
          else if (pedido) avisa(app, emp, r.lidas ? "Li " + r.lidas + (r.lidas === 1 ? " conversa" : " conversas") + " e ainda não tenho sugestão nova. Uma informação precisa aparecer em pelo menos 2 conversas." : "Não há conversa nova respondida por uma pessoa para ler.")
        }
      } catch (e) {
        app.logger().warn("observação: leitura falhou", "empresa", emp, "erro", String(e.message || e))
        if (pedido) avisa(app, emp, "Não consegui ler as conversas agora: " + limpa(e.message || e, 160) + " Tento de novo à noite.")
      }
      if (pedido) mexe(app, emp, (x) => { x.pedido = 0 })
      if (fim) termina(app, cfg)
    })
  } finally { st.remove(trava) }
  return n
}

module.exports = { PERIODOS, CONFIRMAR, MIN_CONVERSAS, situacao, calada, mexe, comeca, publica, principios, daPessoa, paraLer, numerosConferem, observa, termina, roda }
