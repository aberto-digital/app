// AbertoCore: ferramentas de consulta da IA interna (só leitura).
// Em vez de mandar 300 contatos em toda pergunta, a IA recebe só o essencial e pede o que precisa
// (function calling do Gemini): funil, busca de contatos, um contato, agenda e recompensas.
// Regras de segurança:
//  - toda consulta filtra pela empresa de quem está logado; a IA nunca escolhe a empresa
//    (qualquer "empresa" que ela mande nos argumentos é ignorado);
//  - nenhuma ferramenta grava nada;
//  - resultados curtos (até MAX_LINHAS linhas) e no máximo MAX_PASSOS rodadas por pergunta.
// Se algo falha, quem chama (ia.js perguntar) volta ao modo antigo, com o prompt completo.

const MAX_PASSOS = 5, MAX_LINHAS = 20, MAX_MSGS = 15, MAX_DIAS_AGENDA = 62, PRAZO_MS = 45000

function norm(s) { return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim() }
function dataIso(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) ? String(s) : "" }
function inteiro(v, min, max, padrao) {
  const n = parseInt(v, 10)
  return isNaN(n) ? padrao : Math.max(min, Math.min(max, n))
}

// ---------- declaração das ferramentas (formato do Gemini) ----------
function declaracoes() {
  const S = (d) => ({ type: "STRING", description: d })
  return [{
    functionDeclarations: [
      {
        name: "resumo_funil",
        description: "Totais do funil: quantos contatos e quanto valor em cada etapa, quantos aguardam a equipe, quantos aguardam o cliente, retornos vencidos e de hoje, e contatos sem atividade há mais de 7 dias. Use para perguntas de números gerais.",
      },
      {
        name: "buscar_contatos",
        description: "Procura contatos da empresa e devolve até " + MAX_LINHAS + " linhas resumidas (id, nome, etapa, valor, retorno, última mensagem). Todos os filtros são opcionais e se combinam.",
        parameters: {
          type: "OBJECT",
          properties: {
            texto: S("parte do nome, negócio, telefone, e-mail, @ ou do resumo do contato"),
            etapa: S("nome exato de uma etapa do funil"),
            tipo: S("tipo do contato, por exemplo Lead ou Cliente"),
            status: S("um de: entrada (aguardando a equipe), esperando (aguardando o cliente), finalizado, prospeccao"),
            dias_sem_atividade: { type: "INTEGER", description: "só contatos cuja última mensagem tem pelo menos esta quantidade de dias" },
            retorno_ate: S("AAAA-MM-DD: só contatos com retorno marcado até esta data (inclusive), inclusive atrasados"),
            ordenar: S("recentes (padrão), antigos ou valor (maior primeiro)"),
            limite: { type: "INTEGER", description: "máximo de contatos a devolver, até " + MAX_LINHAS },
          },
        },
      },
      {
        name: "ver_contato",
        description: "Detalhes de um contato: resumo, notas e ligações da equipe e as últimas mensagens da conversa. Use o id (#número) que buscar_contatos devolveu.",
        parameters: { type: "OBJECT", properties: { id: { type: "INTEGER", description: "id do contato" } }, required: ["id"] },
      },
      {
        name: "agenda",
        description: "Eventos da agenda entre duas datas (até " + MAX_DIAS_AGENDA + " dias). Sem datas, devolve de hoje até 14 dias.",
        parameters: { type: "OBJECT", properties: { de: S("AAAA-MM-DD"), ate: S("AAAA-MM-DD") } },
      },
      {
        name: "recompensas",
        description: "Programa de indicações e recompensas: quem indicou quem, códigos e o que cada cliente tem a receber. O filtro texto limita às linhas que citam um nome.",
        parameters: { type: "OBJECT", properties: { texto: S("nome ou código para filtrar") } },
      },
    ],
  }]
}

// ---------- execução (sempre presa à empresa de quem perguntou) ----------
function criaExecutor(app, empresaId, ctx) {
  const IA = require(`${__hooks}/ia.js`)
  let cache = null
  const contatos = () => cache || (cache = IA.contatosDaEmpresa(app, empresaId, 2000))
  const finais = (ctx && ctx.finais) || []
  const diasDesde = (d) => { const u = IA.ultimaMsg(d); return u && u.ts ? Math.floor((Date.now() - u.ts) / 86400000) : null }
  const aberto = (d) => finais.indexOf(d.etapa) < 0 && d.status !== "finalizado"

  const ferramentas = {
    resumo_funil() {
      const hoje = IA.diaBR()
      const etapas = {}
      ;((ctx && ctx.etapas) || IA.ETAPAS).forEach((e) => { etapas[e] = { contatos: 0, valor: 0 } })
      let aguardaEquipe = 0, aguardaCliente = 0, vencidos = 0, hojeN = 0, parados = 0
      const lista = contatos()
      lista.forEach((d) => {
        const e = d.etapa || IA.ETAPAS[0]
        etapas[e] = etapas[e] || { contatos: 0, valor: 0 }
        etapas[e].contatos++; etapas[e].valor += Number(d.valor) || 0
        if (!aberto(d)) return
        if (d.status === "entrada") aguardaEquipe++
        if (d.status === "esperando") aguardaCliente++
        if (d.followup && d.followup < hoje) vencidos++
        if (d.followup === hoje) hojeN++
        const dias = diasDesde(d)
        if (dias !== null && dias >= 7) parados++
      })
      return { hoje: hoje, total_contatos: lista.length, por_etapa: etapas, aguardando_equipe: aguardaEquipe, aguardando_cliente: aguardaCliente, retornos_vencidos: vencidos, retornos_hoje: hojeN, sem_atividade_7_dias: parados }
    },

    buscar_contatos(a) {
      const t = norm(a.texto), et = norm(a.etapa), tp = norm(a.tipo), st = norm(a.status)
      const min = a.dias_sem_atividade == null ? null : inteiro(a.dias_sem_atividade, 0, 3650, null)
      const ate = dataIso(a.retorno_ate)
      let r = contatos().filter((d) => {
        if (t && norm([d.nome, d.negocio, d.tel, d.email, d.usuario, d.ia && d.ia.resumo].join(" ")).indexOf(t) < 0) return false
        if (et && norm(d.etapa || IA.ETAPAS[0]) !== et) return false
        if (tp && norm(d.tipo || "Lead") !== tp) return false
        if (st && norm(d.status) !== st) return false
        if (min !== null) { const x = diasDesde(d); if (x === null || x < min) return false }
        if (ate && !(d.followup && d.followup <= ate)) return false
        return true
      })
      const ord = norm(a.ordenar)
      if (ord === "valor") r = r.slice().sort((x, y) => (Number(y.valor) || 0) - (Number(x.valor) || 0))
      else if (ord === "antigos") r = r.slice().sort((x, y) => ((IA.ultimaMsg(x) || {}).ts || 0) - ((IA.ultimaMsg(y) || {}).ts || 0))
      const lim = inteiro(a.limite, 1, MAX_LINHAS, MAX_LINHAS)
      return { total_encontrados: r.length, mostrando: Math.min(lim, r.length), contatos: r.slice(0, lim).map(IA.linhaContato) }
    },

    ver_contato(a) {
      const id = parseInt(a.id, 10)
      const d = contatos().find((x) => x.id === id)
      if (!d) return { erro: "Contato não encontrado." }
      return {
        resumo: IA.linhaContato(d),
        notas_da_equipe: IA.notasEquipe(d, 10),
        ultimas_mensagens: IA.conversa(d, MAX_MSGS),
        proxima_manutencao: d.ficha && d.ficha.proxima ? d.ficha.proxima : null,
      }
    },

    agenda(a) {
      let de = dataIso(a.de) || IA.diaBR()
      let ate = dataIso(a.ate) || IA.diaBR(Date.now() + 14 * 86400000)
      if (ate < de) ate = de
      const limite = IA.diaBR(Date.parse(de + "T12:00:00Z") + MAX_DIAS_AGENDA * 86400000)
      if (ate > limite) ate = limite
      const ev = IA.agendaDaEmpresa(app, empresaId, de, ate)
      return { de: de, ate: ate, total: ev.length, eventos: ev.slice(0, 50).map((e) => IA.dataCurta(e.data) + " " + (e.hora || "") + " " + (e.titulo || "") + (e.tipo ? " (" + e.tipo + ")" : "")) }
    },

    recompensas(a) {
      let txt = ""
      try { txt = require(`${__hooks}/fidelidade.js`).paraPrompt(app, empresaId, contatos()) } catch (e) {}
      if (!txt) return { texto: "A empresa ainda não usa indicações e recompensas." }
      const t = norm(a.texto)
      if (t) txt = txt.split("\n").filter((l) => norm(l).indexOf(t) >= 0).join("\n") || "Nenhuma linha cita \"" + String(a.texto).slice(0, 40) + "\"."
      return { texto: txt.slice(0, 3000) }
    },
  }

  return function executa(nome, args) {
    const f = Object.prototype.hasOwnProperty.call(ferramentas, nome) ? ferramentas[nome] : null
    if (!f) return { erro: "Ferramenta desconhecida." }
    try { return f(args && typeof args === "object" ? args : {}) }
    catch (e) { return { erro: "Falha ao consultar: " + String((e && e.message) || e).slice(0, 120) } }
  }
}

// ---------- chamada ao Gemini com ferramentas ----------
// Devolve { texto, tin, tout, passos, usadas }. Lança Error se algo falhar (o chamador usa o modo antigo).
function chamaGeminiComFerramentas(apiKey, modelo, sistema, texto, maxTokens, executa) {
  const IA = require(`${__hooks}/ia.js`)
  const base = $os.getenv("ABERTOCORE_GEMINI_BASE") || "https://generativelanguage.googleapis.com"
  const decl = declaracoes()
  const contents = [{ role: "user", parts: [{ text: texto }] }]
  const inicio = Date.now()
  let tin = 0, tout = 0, semPensar = true
  const usadas = []

  for (let passo = 0; passo <= MAX_PASSOS; passo++) {
    if (Date.now() - inicio > PRAZO_MS) throw new Error("A consulta demorou demais.")
    const ultimo = passo === MAX_PASSOS // na última rodada a IA é obrigada a responder
    let res
    for (let tent = 0; tent < 2; tent++) {
      res = $http.send({
        url: base + "/v1beta/models/" + encodeURIComponent(modelo || IA.MODELO_PADRAO) + ":generateContent",
        method: "POST",
        headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sistema }] },
          contents: contents,
          tools: decl,
          toolConfig: { functionCallingConfig: { mode: ultimo ? "NONE" : "AUTO" } },
          generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens || 1500, thinkingConfig: semPensar ? { thinkingBudget: 0 } : undefined },
        }),
        timeout: 25,
      })
      const m = (res.json && res.json.error && res.json.error.message) || ""
      // modelo que não aceita desligar o "raciocínio": repete do jeito padrão
      if (res.statusCode === 400 && semPensar && /thinking|invalid argument/i.test(m)) { semPensar = false; continue }
      break
    }
    const j = res.json || {}
    if (res.statusCode >= 300) throw new Error("Erro do Gemini: " + ((j.error && j.error.message) || "HTTP " + res.statusCode))
    const u = j.usageMetadata || {}
    tin += u.promptTokenCount || 0
    tout += (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0)
    const cand = (j.candidates || [])[0] || {}
    const partes = (cand.content && cand.content.parts) || []
    const chamadas = partes.filter((p) => p.functionCall && p.functionCall.name)
    if (!chamadas.length) {
      const saida = partes.filter((p) => !p.thought && p.text).map((p) => p.text).join("").trim()
      if (!saida) throw new Error("O Gemini não devolveu resposta" + (cand.finishReason ? " (" + cand.finishReason + ")" : "") + ".")
      return { texto: saida, tin: tin, tout: tout, passos: passo + 1, usadas: usadas }
    }
    if (ultimo) throw new Error("A IA continuou pedindo ferramentas depois do limite.")
    // devolve o turno do modelo como veio (o Gemini 3 exige as assinaturas de raciocínio de volta)
    contents.push({ role: "model", parts: partes })
    contents.push({
      role: "user",
      parts: chamadas.slice(0, 4).map((p) => {
        usadas.push(p.functionCall.name)
        return { functionResponse: { name: p.functionCall.name, response: { resultado: executa(p.functionCall.name, p.functionCall.args) } } }
      }),
    })
  }
  throw new Error("A IA não terminou a consulta.")
}

function interpreta(texto) {
  const limpo = String(texto || "").replace(/^```(json)?\s*|\s*```$/g, "").trim()
  try {
    const j = JSON.parse(limpo)
    if (j && typeof j === "object") return j
  } catch (e) {}
  return { resposta: limpo, propostas: [] }
}

// Responde a pergunta do dono com ferramentas. Devolve { resposta, propostas }. Lança Error se falhar.
function perguntar(app, cfg, sistema, texto, ctx) {
  const IA = require(`${__hooks}/ia.js`)
  const empresaId = cfg.getString("empresa")
  const chave = cfg.getString("api_key")
  if (!chave) throw new Error("A chave da API de IA ainda não foi cadastrada.")
  const modelo = cfg.getString("modelo") || IA.MODELO_PADRAO
  const executa = criaExecutor(app, empresaId, ctx)
  let r
  try { r = chamaGeminiComFerramentas(chave, modelo, sistema, texto, 1800, executa) }
  catch (e) { IA.registraUso(app, empresaId, "pergunta", modelo, 0, 0, false); throw e }
  // um registro por pergunta, com os tokens de todas as rodadas (a franquia conta uma ação)
  IA.registraUso(app, empresaId, "pergunta", modelo, r.tin, r.tout, true)
  app.logger().info("ia: pergunta com ferramentas", "passos", r.passos, "ferramentas", r.usadas.join(","))
  return interpreta(r.texto)
}

module.exports = { perguntar, declaracoes, criaExecutor, chamaGeminiComFerramentas, interpreta, MAX_PASSOS, MAX_LINHAS }
