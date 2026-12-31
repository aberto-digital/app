// AbertoCore: IA atendendo o cliente nos canais de mensagem (WhatsApp, Instagram, Messenger e e-mail).
// Liga em Atendimento automático → "Atender clientes sozinha" (configuracoes.dados.ia.ativo).
// Regras: nunca responde se a equipe falou na conversa nos últimos 30 minutos, nem se o
// cliente já foi passado para uma pessoa (d.bot.modo = "humano"); passa para a equipe
// quando o cliente quer fechar, negociar, reclamar ou falar com alguém.

function lerDados(rec) {
  try { return JSON.parse(rec.getString("dados") || "{}") || {} } catch (e) { return {} }
}
function limpa(t, max) { return String(t == null ? "" : t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max) }

// Textos padrão dos campos do painel (Atendimento automático → IA de atendimento). Campo vazio ou
// ausente usa estes. ATENÇÃO: o index.html tem uma cópia (IA_PADRAO); mude os dois juntos.
const PADRAO = {
  objetivo: "tirar dúvidas, entender o que a pessoa precisa e levar ao próximo passo do negócio (por exemplo, marcar uma conversa ou uma avaliação)",
  comportamento: [
    "1. Responda primeiro exatamente o que foi perguntado, com os dados das informações do negócio (preço, prazo, como funciona). Depois faça no máximo UMA pergunta que avance a venda (ex.: qual o negócio, o que já tem hoje, quando quer começar).",
    "2. Não repita saudação nem apresentação se a conversa já começou. Não use frases vazias como \"Como podemos ajudar?\" depois que o cliente já disse o que quer.",
    "3. Só diga que é o assistente virtual se for a primeira resposta da conversa ou se perguntarem; a equipe acompanha a conversa.",
    "4. Se não souber algo, diga que a equipe confirma em seguida.",
    "5. Conversa pessoal: se a pessoa fala de assunto pessoal ou claramente alheio ao negócio (amigo ou familiar conversando, brincadeira, futebol, saudade, notícia, assunto de outra pessoa) e não demonstrou interesse nos serviços, não ofereça nada, não avance etapa e não faça perguntas de venda: deixe a resposta vazia e marque pessoal = true, para a equipe responder pessoalmente. Só trate como negócio se a pessoa falar do negócio dela, perguntar sobre nossos serviços ou responder a uma oferta nossa de forma clara.",
  ].join("\n"),
  chamar: "o cliente quiser fechar, negociar, pedir algo fora das informações, reclamar ou falar com uma pessoa",
  nunca: "inventar preços, prazos, descontos ou promessas; prometer resultados; dizer que não consegue ouvir áudio",
}
function campo(at, k, max) { return limpa(at[k], max) || PADRAO[k] }

// Dados que o card já tem sobre o contato: a IA não pergunta de novo o que já sabe (nome, @, negócio, site, telefone...).
function fatosDoContato(d, canalNome) {
  const L = d.lead && typeof d.lead === "object" ? d.lead : {}
  const insta = String(d.usuario || L.insta || "").replace(/^@/, "")
  const linhas = [
    d.nome ? "Nome: " + limpa(d.nome, 80) : "",
    d.negocio ? "Negócio: " + limpa(d.negocio, 120) : "",
    insta ? "Instagram: @" + limpa(insta, 60) : "",
    (d.site || L.site) ? "Site: " + limpa(d.site || L.site, 120) : "",
    d.tel ? "Telefone/WhatsApp: " + limpa(d.tel, 30) : "",
    d.email ? "E-mail: " + limpa(d.email, 80) : "",
    d.ia && d.ia.resumo ? "Resumo da conversa até aqui: " + limpa(d.ia.resumo, 300) : "",
    d.ia && d.ia.interesse ? "Interesse: " + limpa(d.ia.interesse, 120) : "",
    d.ia && d.ia.jaFeito ? "JÁ FEITO nesta conversa (NÃO repita oferta, pedido nem pergunta; se já ofereceu a auditoria ou já perguntou algo, não ofereça nem pergunte de novo, continue a partir da resposta do cliente): " + limpa(d.ia.jaFeito, 500) : "",
    d.ia && d.ia.proximo ? "Próximo passo sugerido rumo ao objetivo: " + limpa(d.ia.proximo, 200) : "",
  ].filter(Boolean)
  const regra = "Esta conversa está acontecendo pelo " + canalNome + (canalNome === "Instagram" ? ", direto no perfil da própria pessoa: nunca pergunte o @ nem o perfil de quem está falando" : "") +
    ". Nunca pergunte de novo nem peça para confirmar nome, @ do Instagram, site, telefone, e-mail ou negócio que já estejam nos dados do contato ou na conversa. Use esses dados naturalmente (por exemplo, cite o negócio ou o @ quando ajudar). Se faltar algo de que você precisa, pergunte só o que falta."
  return regra + (linhas.length ? "\nDados do contato:\n" + linhas.join("\n") : "")
}

// Interruptores por recurso (configuracoes.dados.ia.<chave>): ligados por padrão; só "false" desliga.
// Chaves: esperaEquipe (a IA espera 30 min quando a equipe responde), prospeccao, site, transcrever, assistente, ferramentas (a IA interna consulta o CRM por ferramentas), ajuda, alertas, automacoes (geral das automações do Instagram), interna (geral da IA interna).
function liga(at, chave) { return !at || at[chave] !== false }
function recursoLigado(app, empresaId, chave) { return liga(cfgAtendimento(app, empresaId), chave) }

function cfgAtendimento(app, empresaId) {
  try {
    const c = lerDados(app.findFirstRecordByFilter("configuracoes", "empresa = {:e}", { e: empresaId }))
    return c.ia || {}
  } catch (e) { return {} }
}

// Espera curta antes de responder, para agrupar mensagens seguidas do cliente numa resposta só.
// Tempo em segundos em configuracoes.dados.ia.espera (0 = responde na hora; padrão 10; máximo 1 hora).
// Até 20 s espera aqui mesmo. Acima disso a Meta reenviaria o webhook: anota a hora em ia_esperas e
// o cron ia-espera (meta.pb.js) responde. Devolve o contato atualizado, ou null
// se chegou mensagem nova durante a espera (a chamada dela responde) ou se a IA já respondeu.
const ESPERA_PADRAO = 10, ESPERA_NA_HORA = 20, ESPERA_MAX = 3600
function segundosDeEspera(at) {
  if (at.espera == null || at.espera === "") return ESPERA_PADRAO
  const n = parseInt(at.espera, 10)
  return isNaN(n) ? ESPERA_PADRAO : Math.max(0, Math.min(ESPERA_MAX, n))
}
function aguardaRajada(app, empresaId, rec) {
  const seg = segundosDeEspera(cfgAtendimento(app, empresaId))
  if (!seg) return rec
  const c0 = ultimaDoCliente(lerDados(rec))
  if (!c0) return rec
  if (seg > ESPERA_NA_HORA) {
    try { anotaEspera(app, empresaId, rec.id, Date.now() + seg * 1000); return null }
    catch (e) { app.logger().warn("atende: espera não anotada, responde em 20 s", "erro", String(e)) }
  }
  try { sleep(Math.min(seg, ESPERA_NA_HORA) * 1000) } catch (e) {}
  const novo = app.findRecordById("contatos", rec.id), d = lerDados(novo), c = ultimaDoCliente(d)
  if (c && (c.ts || 0) > (c0.ts || 0)) return null
  if ((d.msgs || []).some((m) => m.de === "ia" && (m.ts || 0) >= (c0.ts || 0))) return null
  return novo
}
// Mensagem nova do cliente recomeça a contagem (um registro por contato).
function anotaEspera(app, empresaId, contatoId, ate) {
  let r = null
  try { r = app.findFirstRecordByFilter("ia_esperas", "contato = {:c}", { c: contatoId }) } catch (e) {}
  if (!r) { r = new Record(app.findCollectionByNameOrId("ia_esperas")); r.set("empresa", empresaId); r.set("contato", contatoId) }
  r.set("ate", ate)
  app.save(r)
}
// Responde as conversas cuja espera acabou. Cada uma é retirada da fila antes de responder, para nunca responder duas vezes.
function respondeEsperas(app, responde) {
  let fila = [], n = 0
  try { fila = app.findRecordsByFilter("ia_esperas", "ate <= {:t}", "ate", 20, 0, { t: Date.now() }) } catch (e) { return 0 }
  fila.forEach((x) => {
    const id = x.id, contato = x.getString("contato")
    let minha = false
    try {
      app.runInTransaction((tx) => {
        const y = tx.findRecordById("ia_esperas", id)
        if (y.getFloat("ate") > Date.now()) return // chegou mensagem nova: a contagem recomeçou
        tx.delete(y); minha = true
      })
    } catch (e) { return } // outra rodada já pegou
    if (!minha) return
    try {
      const rec = app.findRecordById("contatos", contato), d = lerDados(rec)
      const ult = (d.msgs || []).filter((m) => m.de !== "sis").pop()
      if (!ult || ult.de !== "cli" || d.ignorado) return // a equipe ou a IA já respondeu
      responde(rec); n++
    } catch (e) { app.logger().warn("atende: espera não respondida", "erro", String(e)) }
  })
  return n
}
function ultimaDoCliente(d) {
  const ms = (d.msgs || []).filter((m) => m.de === "cli")
  return ms.length ? ms[ms.length - 1] : null
}


// ---------- retorno automático e pedido de parada ----------
// Dia útil (seg a sex) a N dias úteis de hoje, no fuso de Brasília (AAAA-MM-DD).
function diaUtilBR(n) {
  const t = new Date(Date.now() - 3 * 3600000)
  let falta = n
  while (falta > 0) { t.setUTCDate(t.getUTCDate() + 1); const w = t.getUTCDay(); if (w !== 0 && w !== 6) falta-- }
  return t.toISOString().slice(0, 10)
}
function hojeBR() { return new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10) }

// Lead que já respondeu e ficou sem resposta depois da nossa: volta à Prospecção em 3, 4 e 7 dias úteis
// (mesma cadência de quando a equipe envia à mão); na 4ª tentativa fica em Esgotados e volta em 30 dias úteis.
// Não mexe em retorno combinado (adiado) nem em retorno que ainda vale e foi marcado pela equipe.
function agendaRetornoSemResposta(d) {
  if (d.tipo === "Cliente" || d.optout || d.ignorado || d.status === "finalizado" || d.retomar) return
  const ms = (d.msgs || []).filter((m) => m.de !== "sis")
  let k = 0
  for (let i = ms.length - 1; i >= 0; i--) { if (ms[i].de === "cli") break; if (!ms[i].erro) k++ }
  if (!k || !ms.some((m) => m.de === "cli")) return
  const hoje = hojeBR()
  if (d.followup && d.followup > hoje && !d.fuAuto) return
  if (k >= 4) { d.esgotado = true; d.followup = diaUtilBR(30) }
  else { d.esgotado = false; d.followup = diaUtilBR(k <= 1 ? 3 : k === 2 ? 4 : 7) }
  d.fuAuto = true
}

// Pedido claro de parar (conservador: "não quero" sozinho é objeção, não é parada).
const PARADA = [
  /\bn[aã]o\s+(me\s+)?(mand[ea]|envi[ea]|chame|chama|procure|escreva|ligue|incomode)\s+mais\b/i,
  /\bn[aã]o\s+quero\s+(mais\s+)?(receber|mensagens?|contato|ser\s+contatad)/i,
  /\b(pare|parar|para)\s+de\s+(me\s+)?(mandar|enviar|chamar|escrever|ligar|incomodar)\b/i,
  /\b(tire|tira|remova|remove|exclua|retire)\b.{0,25}\b(lista|contatos?|mensagens?|disparos?)\b/i,
  /\bdescadastr/i,
  /\bunsubscribe\b/i,
  /\bremove\s+me\b/i,
  /\b(stop|don'?t|do\s+not)\b.{0,20}\b(text|texting|messag|contact|email|call)/i,
  /\bno\s+me\s+(escribas|env[ií]es|contactes|llames)\s+m[aá]s\b/i,
  /^\s*(stop|pare|parar|sair|cancelar|cancel|unsubscribe)\s*[.!]*\s*$/i,
]
function pedidoDeParada(txt) {
  const t = String(txt || "").replace(/\s+/g, " ").trim()
  return !!t && PARADA.some((re) => re.test(t))
}

// Arquiva o contato que pediu para parar: perdido, ignorado, sem avisos e sem IA. A equipe pode desarquivar.
function marcaParada(app, rec) {
  const atual = app.findRecordById("contatos", rec.id), d = lerDados(atual)
  if (d.optout || d.ignorado || d.tipo === "Cliente") return false
  const c = ultimaDoCliente(d)
  if (!c || !pedidoDeParada(textoCli(c))) return false
  const IA = require(`${__hooks}/ia.js`)
  let perdido = "Perdido"
  try { perdido = IA.contextoEmpresa(app, atual.getString("empresa")).finais[1] || perdido } catch (e) {}
  const agora = Date.now()
  d.optout = true; d.ignorado = true; d.status = "finalizado"; d.etapa = perdido; d.motivoPerda = "Pediu para não receber mensagens"
  d.followup = null; d.retomar = false; d.esgotado = false; d.naoLidas = 0; d.paradaTs = c.ts || agora
  d.etapaTs = agora
  d.hist = (Array.isArray(d.hist) ? d.hist : []).concat([{ e: perdido, ts: agora, ia: true }]).slice(-40)
  d.msgs = (d.msgs || []).concat([{ de: "sis", txt: "Pediu para não receber mais mensagens: contato arquivado automaticamente. Para voltar, abra o contato e desfaça o ignorar.", ts: agora }])
  atual.set("etapa", perdido)
  atual.set("dados", d); app.save(atual)
  return true
}
function textoCli(m) { return m && m.transcricao ? m.transcricao : String((m && m.txt) || "") }

// A cada 10 minutos: contatos com mensagem recente do cliente pedindo para parar, mesmo com a IA desligada ou pausada.
function rodaParadas(app) {
  const desde = new Date(Date.now() - 2 * 86400000).toISOString().replace("T", " ")
  let n = 0
  app.findRecordsByFilter("contatos", "updated >= {:t}", "-updated", 500, 0, { t: desde }).forEach((rec) => {
    try {
      const d = lerDados(rec)
      if (d.optout || d.ignorado || d.tipo === "Cliente") return
      const c = ultimaDoCliente(d)
      if (!c || (c.ts || 0) <= (d.paradaTs || 0) || !pedidoDeParada(textoCli(c))) return
      if (marcaParada(app, rec)) n++
    } catch (e) { app.logger().warn("atende: parada não aplicada", "erro", String(e)) }
  })
  return n
}

// Devolve { texto, chamar, motivo } ou null (a IA fica quieta).
// Guarda no contato por que a IA ficou quieta (aparece na conversa para a equipe).
function quieta(app, rec, motivo, erro) {
  try {
    const atual = app.findRecordById("contatos", rec.id), d = lerDados(atual)
    const antes = d.iaQuieta || {}
    d.iaQuieta = { motivo: motivo, ts: Date.now() }
    // erro do Gemini (sobrecarga, demora): tenta de novo sozinha em alguns minutos, até 3 vezes
    if (erro) d.iaQuieta.tentar = (antes.tentar || 0) + 1
    atual.set("dados", d); app.save(atual)
  } catch (e) {}
  return null
}

function decide(app, empresaId, rec, canalNome) {
  const at = cfgAtendimento(app, empresaId)
  if (!at.ativo) return quieta(app, rec, "O Assistente de IA está desligado em Configurações → Atendimento automático.")
  const IA = require(`${__hooks}/ia.js`)
  const cfg = IA.cfgDaEmpresa(app, empresaId)
  if (!cfg || !cfg.getString("api_key")) return quieta(app, rec, "A IA não está conectada (falta a chave do Gemini em Atendimento automático).")
  const pausa = IA.iaPausada(app, empresaId)
  if (pausa) return quieta(app, rec, "A franquia de IA do mês passou de 120% (" + pausa.uso + " de " + pausa.franquia + " ações). O atendimento automático volta no dia 1º ou com um pacote extra; fale com a abertodigital.")
  const d = lerDados(rec)
  const agora = Date.now()
  // o cliente pediu para parar: arquiva e não responde (nem com argumento de objeção)
  if (!d.optout && !d.ignorado && pedidoDeParada(textoCli(ultimaDoCliente(d)))) { try { if (marcaParada(app, rec)) return null } catch (e) { app.logger().warn("atende: parada não aplicada", "erro", String(e)) } }
  // período de observação: quem responde são as pessoas, a IA só aprende (vale mesmo com a chave da conversa ligada)
  if (require(`${__hooks}/observacao.js`).calada(app, empresaId)) return quieta(app, rec, "A IA está em observação: aprende com as respostas da equipe e não responde os clientes.")
  // chave da conversa (caixa de mensagem): "off" a IA não responde; "on" ela responde mesmo com a equipe tendo escrito
  const modo = d.iaModo === "on" || d.iaModo === "off" ? d.iaModo : ""
  if (modo === "off") return quieta(app, rec, "A IA está desligada nesta conversa (chave na caixa de mensagem).")
  // equipe escreveu há pouco? (ignora cópias de respostas da própria IA)
  const daIa = new Set((d.msgs || []).filter((m) => m.de === "ia").map((m) => m.txt))
  // só conta a equipe que respondeu depois que o cliente já falou (a abordagem de prospecção não tira a IA)
  const msgs = d.msgs || [], primeiraCli = msgs.findIndex((m) => m.de === "cli")
  if (modo !== "on" && liga(at, "esperaEquipe") && msgs.some((m, i) => i > primeiraCli && primeiraCli >= 0 && m.de === "eq" && !daIa.has(m.txt) && agora - (m.ts || 0) < 30 * 60000)) return quieta(app, rec, "A equipe respondeu há menos de 30 minutos; a IA espera para não atropelar.")
  if (modo !== "on" && d.bot && d.bot.modo === "humano" && agora < (d.bot.ate || 0)) return quieta(app, rec, "A conversa está com a equipe (modo humano) até " + new Date(d.bot.ate - 3 * 3600000).toISOString().slice(11, 16) + ".")
  if (modo !== "on" && d.iaPausa && agora < d.iaPausa) return quieta(app, rec, "A IA está pausada nesta conversa.")
  if (d.ignorado) return null // contato ignorado: a IA não responde
  if (modo !== "on" && d.prospeccao && !liga(at, "prospeccao")) return quieta(app, rec, "A IA não continua conversas de prospecção (desligado em Atendimento automático → Responder leads de prospecção).")
  // Áudio do cliente ainda sem resposta: transcreve antes de responder, para a IA saber o que foi dito.
  // Grava a transcrição no próprio rec (quem chama salva a resposta nele depois).
  const pendentes = []
  for (let i = msgs.length - 1; i >= 0 && msgs[i].de === "cli"; i--) if (msgs[i].audio && !msgs[i].transcricao) pendentes.unshift(msgs[i])
  if (pendentes.length && !liga(at, "transcrever")) return quieta(app, rec, "O cliente mandou áudio e a transcrição de áudios está desligada. A equipe responde.")
  if (pendentes.length) {
    const T = require(`${__hooks}/transcreve.js`)
    let falhou = ""
    pendentes.slice(-3).forEach((m) => {
      try { m.transcricao = T.transcrever(app, empresaId, m) }
      catch (e) { falhou = String(e.message || e); app.logger().warn("atende: áudio não transcrito", "erro", falhou) }
    })
    rec.set("dados", d); app.save(rec)
    if (falhou && pendentes.some((m) => !m.transcricao)) return quieta(app, rec, "O cliente mandou áudio e a transcrição falhou (" + falhou.slice(0, 120) + "). A IA espera para não responder sem saber o que foi dito.", true)
  }
  const ctx = IA.contextoEmpresa(app, empresaId)
  // conversa que nós começamos: marcada como prospecção, ou lead cuja primeira mensagem foi nossa (a marca pode se perder ao juntar contatos)
  const primeira = msgs.find((m) => m.de !== "sis")
  const prospecta = !!(d.prospeccao || (d.lead && primeira && primeira.de === "eq"))
  const tom = { "Formal": "formal e educado", "Animado": "animado e caloroso" }[at.tom] || "próximo e direto"
  const curto = canalNome === "E-mail" ? "até 6 frases, em parágrafos curtos, com saudação e despedida" : "curto (até 3 frases)"
  // Se uma pessoa da equipe escreveu à mão depois da abordagem inicial, a conversa continua dali, não do roteiro de prospecção.
  let eqTxt = "", eqData = ""
  for (let i = (d.msgs || []).length - 1; i > 0; i--) {
    const m = d.msgs[i]
    if (m.de === "eq" && !daIa.has(m.txt) && String(m.txt || "").trim()) {
      eqTxt = limpa(m.txt, 400)
      const iso = new Date((m.ts || 0) - 3 * 3600000).toISOString()
      eqData = iso.slice(8, 10) + "/" + iso.slice(5, 7)
      break
    }
  }
  const hojeIso = IA.diaBR(), SEM = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"]
  const hojeExtenso = SEM[new Date(hojeIso + "T12:00:00Z").getUTCDay()] + ", " + hojeIso.slice(8, 10) + "/" + hojeIso.slice(5, 7) + "/" + hojeIso.slice(0, 4)
  const sistema = [
    "Você é " + (at.nome || "o atendente virtual") + ", " + (limpa(at.papel, 160) || "atendente de " + ctx.nome) + " no " + canalNome + ". Responda no idioma em que o cliente escreveu a ÚLTIMA mensagem (português do Brasil por padrão), " + curto + ", tom " + tom + ", como alguém da equipe.",
    "Use só as informações abaixo. Nunca invente preços, prazos, descontos ou promessas.",
    "HOJE É " + hojeExtenso + " (horário de Brasília). Essa é a data real: nunca suponha outra, não diga que mês ou ano já chegou se não chegou. As datas entre colchetes na conversa (dd/mm hh:mm) já passaram. Se o cliente pedir para falarmos mais tarde (\"em janeiro\", \"na segunda semana de janeiro\", \"depois do feriado\"), confirme em UMA frase curta que retomamos nessa época, sem puxar o assunto antes e sem fazer pergunta nova; a equipe retoma na data combinada.",
    eqTxt ? "ATENÇÃO, a equipe (uma pessoa) escreveu à mão nesta conversa em " + eqData + ", depois da abordagem inicial: \"" + eqTxt + "\". Isso vale mais que qualquer roteiro: continue a partir dessa mensagem e NUNCA volte à oferta inicial nem repita a abordagem. Se a equipe combinou algo (horário, videochamada, apresentação, material) e o cliente respondeu de forma vaga (\"beleza\", \"fala\", \"ok\"), responda curto retomando exatamente o que a equipe combinou, sem oferecer nada novo. Se não souber qual é o próximo passo, devolva resposta vazia e marque chamar_equipe = true." : "",
    "Objeções: quando o cliente trouxer uma objeção, dúvida de venda ou recusa educada de momento (já tenho, caro, vou pensar, não sei se preciso, não vejo valor, agora não), NUNCA responda só \"sem problema\" nem desista. Procure nos ARGUMENTOS APROVADOS abaixo o que bate com a situação dele e use UM, adaptado ao caso (cite o negócio ou o que a conversa mostrou), sem despejar vários. Reconheça o que ele tem, não contrarie nem critique ferramenta ou agência dele, e termine com UMA pergunta ou um passo leve (por exemplo, mandar uma análise sem compromisso). Se não houver argumento aprovado que bata, responda com o que as informações permitem ou devolva resposta vazia e marque chamar_equipe = true. Você pode contrapor até 2 vezes na conversa, cada vez com um argumento DIFERENTE e de forma leve e natural (nunca repita o mesmo argumento nem o mesmo tom). Conte quantas respostas suas anteriores já contrapuseram uma objeção; na terceira recusa ou insistência, agradeça e pare (parar = true). Isso nunca vale depois de uma recusa firme ou de pedido para parar, e no máximo 2 contraposições por conversa.",
    "Idioma: responda sempre no idioma da última mensagem do cliente (inglês, espanhol, italiano etc.), mesmo que as mensagens anteriores, nossas ou as informações abaixo, estejam em português. Traduza naturalmente o que for usar. Se a pessoa mudar de idioma, mude junto.",
    d.tipo === "Cliente" ? "" : IA.REGRA_VENDA,
    prospecta
      ? "Esta conversa começou com uma mensagem NOSSA de prospecção (a pessoa não nos procurou). Objetivo da empresa nas conversas (vem do Conhecimento da IA, sempre persiga este): " + campo(at, "objetivo", 300) + ". Para chegar lá, aqueça o contato com calma. Responda ao que ela disse, mostre interesse genuíno pelo negócio dela, faça no máximo uma pergunta por vez e use a auditoria gratuita ou uma conversa rápida de 15 minutos como porta de entrada para o objetivo, com a equipe de " + ctx.nome + ". Não despeje preços nem pacotes; fale de preço só se perguntarem, com os valores das informações. Não prometa resultados. Recusa firme (\"não tenho interesse\", \"não quero\", \"pare\", \"não me chame\", ou pedido para não receber mensagens): agradeça com educação, peça desculpas pelo incômodo, diga que não vai mais mandar mensagens, NÃO argumente e marque parar = true. Recusa educada de momento (\"agora não\", \"talvez mais pra frente\", \"agradeço mas agora não\"): conta como objeção: responda com gentileza e sem pressão, usando um argumento aprovado que bata com o negócio dela (regra de objeções abaixo) e deixando a porta aberta; não marque parar. Você pode contrapor até 2 vezes na conversa; se ela recusar ou insistir no não depois da segunda, agradeça e marque parar = true. Objeção NÃO é recusa: \"já tenho agência/sistema\", \"está caro\", \"não sei se preciso\", \"vou pensar\", \"como funciona?\" pedem resposta (veja a regra de objeções abaixo). Marque chamar_equipe = true quando ela aceitar a auditoria ou a conversa, pedir proposta, preço fechado ou reunião. Quando ela aceitar a auditoria (\"claro\", \"pode\", \"quero\"), responda curto que a equipe de " + ctx.nome + " vai preparar a auditoria e enviar por aqui em até 2 dias úteis (esse é o ÚNICO prazo que você pode dar), marque chamar_equipe = true e NÃO faça pergunta de descoberta. NUNCA diga que você mesmo está preparando, analisando ou vai mandar, NUNCA ofereça \"mandar agora\" nem \"avisar quando estiver pronta\", e NUNCA dê outro prazo (\"em instantes\", \"em 15 minutos\", \"hoje\"), porque a auditoria é feita à mão pela equipe. Se ela só perguntar sobre a auditoria (\"é gratuita?\", \"como funciona?\"), responda a dúvida com as informações e pergunte se ela quer que a equipe prepare; só diga o prazo de 2 dias úteis depois que ela topar. Se já combinou isso antes, não repita a oferta de envio. Respostas curtas como \"no momento não tenho\", \"não\" ou \"nenhum\" a uma PERGUNTA SUA são resposta à pergunta, não recusa: reconheça o que ela disse e siga com um passo leve ou um argumento aprovado, sem se despedir nem dizer \"sem problemas, quando precisar é só chamar\". Só trate como recusa o que for dito sobre receber nossas mensagens ou a oferta. Só faça pergunta que combine com o que ela acabou de dizer. Se a última mensagem for uma resposta automática da empresa (saudação padrão, cardápio, horário, cartão com telefone, \"fale pelo WhatsApp\" ou \"agende pelo link da bio\", em qualquer idioma), não responda: devolva resposta vazia, porque quem decide o próximo passo é a equipe."
      : "Objetivo: " + campo(at, "objetivo", 300) + ".",
    "Como atender (instruções do negócio, siga na ordem):\n" + campo(at, "comportamento", 3000),
    "NUNCA faça isto, em nenhuma circunstância: " + campo(at, "nunca", 1000) + ". Se a conversa pedir algo dessa lista, não faça, avise que a equipe responde e marque chamar_equipe = true.",
    at.agendar ? "Pode sugerir marcar um horário; a equipe confirma o horário exato." : "",
    at.horario ? "Horário de atendimento da equipe: " + limpa(at.horario, 300) : "",
    "Mensagens marcadas como [áudio transcrito] são áudios do cliente já transcritos: responda ao que ele falou, como se tivesse ouvido.",
    at.humano === false ? "" : "Marque chamar_equipe = true quando: " + campo(at, "chamar", 1000) + ". Mesmo assim, responda na mesma mensagem tudo o que as informações abaixo permitem.",
    (d.iaChamou && agora - d.iaChamou < 12 * 3600000) ? "A equipe JÁ foi avisada nesta conversa. Continue respondendo as dúvidas objetivas (preço, opções, prazos, como funciona) com as informações abaixo; não ofereça de novo falar com a equipe e não repita que vai chamar alguém. Se não souber, diga que a equipe responde em breve." : "",
    'Marque auditoria_aceita = true só na resposta em que o cliente aceita receber a auditoria gratuita (\"pode\", \"quero\", \"claro\"); nas outras, false. ' + 'Devolva só JSON: {"resposta":"...","chamar_equipe":false,"auditoria_aceita":false,"parar":false,"pessoal":false,"motivo":"","crm":{"resumo":"até 4 frases: quem é, o que quer, o que já foi combinado e em que pé está, atualizando o resumo anterior","ja_feito":"até 4 itens curtos: o que já oferecemos ou perguntamos e o que o cliente já respondeu","proximo_passo":"uma frase rumo ao objetivo, sem repetir o que já foi feito","interesse":"produto/serviço ou vazio","valor":null,"proximo_retorno":null,"etapa":"uma de ' + JSON.stringify(ctx.etapas || []) + '"}}. Etapa atual: ' + (d.etapa || (ctx.etapas || [])[0] || "") + ". Definições: " + ctx.desc + ". " + IA.REGRA_ETAPA + ' Em crm não invente valores; proximo_retorno (AAAA-MM-DD) só quando o cliente combinou uma época para voltarmos a falar (ex.: "segunda semana de janeiro" = a segunda segunda-feira desse mês, contando a partir de HOJE), senão null.',
    "", fatosDoContato(d, canalNome), IA.fatosLead(d),
    "", "Informações do negócio:", limpa(at.base || ctx.base, 3000),
    ctx.playbook ? "\nPlaybook comercial (use quando o assunto for iFood, apps de entrega, Cardápio Web ou concorrentes; argumente com estes fatos, sem despejar tudo de uma vez):\n" + ctx.playbook : "",
  ].filter(Boolean).join("\n")
  let r
  try { r = IA.chama(app, cfg, "atendimento", sistema, "Conversa até agora:\n" + IA.conversa(d, 10) + "\n\nResponda à última mensagem do cliente.", true, 900, rec.id) }
  catch (e) { app.logger().warn("atende: IA não respondeu", "canal", canalNome, "erro", String(e)); return quieta(app, rec, "A IA deu erro ao responder: " + String(e.message || e).slice(0, 160), true) }
  if (r && r.pessoal) return quieta(app, rec, "A IA entendeu que é uma conversa pessoal, sem relação com o negócio, e deixou para a equipe responder.")
  const texto = limpa(r && r.resposta, canalNome === "E-mail" ? 4000 : 1000)
  if (!texto) return quieta(app, rec, "A IA leu a mensagem e preferiu não responder (parece resposta automática ou não havia o que responder).")
  return { texto: texto, chamar: !!r.chamar_equipe, auditoria: !!r.auditoria_aceita, parar: !!r.parar, motivo: limpa(r.motivo, 160), crm: (r.crm && typeof r.crm === "object") ? r.crm : null, ctx: ctx }
}

// Grava a resposta da IA na conversa (e o aviso para a equipe, se for o caso).
function registra(app, rec, r, extra) {
  const d = lerDados(rec)
  const ultimo = (d.msgs || []).reduce((x, y) => Math.max(x, y.ts || 0), 0)
  const ts = Math.max(Date.now(), ultimo + 1)
  const msg = Object.assign({ de: "ia", txt: r.texto, ts: ts, k: "i" + ts.toString(36) }, extra || {})
  d.msgs = (d.msgs || []).concat([msg])
  delete d.iaQuieta
  // a mesma chamada já trouxe a leitura do card: o CRM não precisa chamar a IA de novo
  if (r.crm && r.ctx) {
    try {
      const IA = require(`${__hooks}/ia.js`)
      const c = IA.ultimaDoCliente(d)
      IA.aplicaAnalise(r.ctx, rec, d, Object.assign({ atencao: !!r.chamar, motivo: r.motivo || "" }, r.crm), c ? c.ts : 0)
    } catch (e) { app.logger().warn("atende: card não atualizado", "erro", String(e)) }
  }
  // a IA continua atendendo depois de chamar a equipe; quem pausa a IA é a equipe ao escrever na conversa
  const jaAvisou = d.iaChamou && Date.now() - d.iaChamou < 6 * 3600000
  if (r.chamar && !jaAvisou) d.iaChamou = Date.now()
  if (r.auditoria && !d.auditoriaPedida) d.auditoriaPedida = Date.now() // a equipe prometeu a auditoria: a planilha e a Tarefa 2 passam a tratar como prioridade
  if (r.chamar) d.status = "entrada"
  // a IA respondeu e a pessoa tem o que ler: sai da Entrada e fica aguardando; se calar, volta à Prospecção no prazo
  else if (d.status === "entrada" && !r.parar && !(d.ia && d.ia.atencao) && d.tipo !== "Cliente") d.status = "esperando"
  if (!r.parar) agendaRetornoSemResposta(d)
  if (r.parar) { // pediu para não receber mensagens: perdido e ignorado (sem avisos, sem IA)
    d.optout = true; d.ignorado = true; d.etapa = "Perdido"; d.motivoPerda = "Pediu para não receber mensagens"; d.status = "finalizado"
  }
  if (r.chamar && !jaAvisou) {
    try {
      const col = app.findCollectionByNameOrId("ia_chat")
      const a = new Record(col)
      a.set("empresa", rec.getString("empresa")); a.set("de", "ia"); a.set("autor", ""); a.set("tipo", "aviso")
      a.set("txt", (d.canal || "Mensagem") + ": " + (d.nome || "cliente") + " quer falar com a equipe" + (r.motivo ? " (" + r.motivo + ")" : "") + ".")
      a.set("contato", rec.getInt("local_id")); a.set("ts", Date.now())
      app.save(a)
    } catch (e) { app.logger().warn("atende: aviso não gravado", "erro", String(e)) }
  }
  rec.set("dados", d)
  app.save(rec)
}

module.exports = { diaUtilBR, hojeBR, agendaRetornoSemResposta, pedidoDeParada, marcaParada, rodaParadas, fatosDoContato, PADRAO, liga, recursoLigado, decide, registra, cfgAtendimento, aguardaRajada, segundosDeEspera, respondeEsperas }
