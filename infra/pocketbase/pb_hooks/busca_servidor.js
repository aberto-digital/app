// AbertoCore: busca de leads pelo servidor, sem Chrome aberto. Lê Google Maps, Google e perfis públicos do Instagram pelo Apify.
// Um passo por minuto (cron em busca_leads.pb.js): cria a leitura, espera, guarda o que veio e entrega pelo mesmo caminho da extensão.
// Cada leitura é paga: por isso o que já foi lido fica guardado, o que sobra da meta vira estoque e nada é lido duas vezes à toa.
const B = require(`${__hooks}/busca_leads.js`)
const X = require(`${__hooks}/busca_ext.js`)
const LA = require(`${__hooks}/leads_auditoria.js`)

const TETO_MES = 4.75 // US$: dentro dos 5 gratuitos do mês, com folga
const TETO_DIA = 0.5
const MINIMO_RUN = 0.55 // o Apify só aceita Maps e Google com pelo menos US$ 0,50 de saldo
const PRECO = { maps: 0.004, google: 0.0045, insta: 0.0026 }
const ATOR = { maps: "compass~crawler-google-places", google: "apify~google-search-scraper", insta: "apify~instagram-profile-scraper" }
const NOME = { maps: "Google Maps", google: "Google", insta: "Instagram" }
const DIAS = { maps: 30, google: 7, visto: 90 }
const MAPS_POR_BUSCA = 100, PAGINAS_GOOGLE = 5, IG_POR_VEZ = 30, SITES_POR_PASSO = 6, FILA_MAX = 500
const MAPS_POR_NOME = 60 // leitura com um nome parecido: boa parte já foi vista na primeira
const PRESA_MIN = 20
const RE_EUA = /\b(EUA|USA|Estados Unidos|United States|New Jersey|New York|Nova York|Nova Jersey|Fl[oó]rida|Massachusetts|Connecticut|Texas|Calif[oó]rnia)\b|,\s*(NJ|NY|FL|CT|TX|CA|GA|IL|NC|VA)\s*$/i

// ---------- armazenamento ----------
function pega(app, chave) { try { return app.findFirstRecordByFilter("busca_servidor", "chave = {:c}", { c: chave }) } catch (e) { return null } }
function le(app, chave) { const r = pega(app, chave); if (!r) return {}; try { return JSON.parse(r.getString("dados") || "{}") || {} } catch (e) { return {} } }
function guarda(app, chave, dados) {
  const r = pega(app, chave) || new Record(app.findCollectionByNameOrId("busca_servidor"))
  r.set("chave", chave); r.set("dados", dados); app.save(r)
}
function diasAntes(agora, n) { return B.diaBR(new Date(agora.getTime() - n * 86400000)) }
function memoria(app, perfilId, p, agora) {
  const m = Object.assign({ v: {}, fila: [], est: [], g: {}, m: {}, run: null }, le(app, "mem:" + perfilId))
  const hoje = B.diaBR(agora), criterio = JSON.stringify([p.ramos, p.cidades]), corte = diasAntes(agora, DIAS.visto)
  if (m.criterio !== criterio) { // a busca mudou: o estoque era da antiga, a não ser que só tenham entrado ramos ou cidades
    let v = [[], []]; try { v = JSON.parse(m.criterio || "[[],[]]") } catch (e) {}
    const so = (a, b) => (a || []).every((x) => (b || []).indexOf(x) >= 0)
    if (!so(v[0], p.ramos) || !so(v[1], p.cidades)) { m.fila = []; m.est = [] }
    m.criterio = criterio; delete m.lista
  }
  Object.keys(m.v).forEach((k) => { if (m.v[k] < corte) delete m.v[k] })
  if (!m.dia || m.dia.d !== hoje) m.dia = { d: hoje, ig: 0, usd: 0, nao: {} }
  return m
}

// ---------- Apify ----------
function token(app) { return $os.getenv("ABERTOCORE_APIFY_TOKEN") || le(app, "config").token || "" }
function falha(tipo, msg) { const e = new Error(msg); e.tipo = tipo; return e }
function chama(http, tk, metodo, caminho, corpo) {
  const base = $os.getenv("ABERTOCORE_APIFY_BASE") || "https://api.apify.com"
  const r = http.send({ url: base + "/v2/" + caminho, method: metodo, timeout: 40, headers: { Authorization: "Bearer " + tk, "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : "" })
  if (r.status === 401 || r.status === 403) throw falha("chave", "A chave da busca automática foi recusada. Confira em Leads, na aba Configurações do buscador de leads.")
  if (r.status === 402) throw falha("cota", "O limite deste mês da busca automática acabou.")
  if (r.status < 200 || r.status >= 300) throw falha("rede", "A busca automática não respondeu (" + r.status + ").")
  return r.json
}
// Quanto a conta já gastou no mês, direto do Apify. O teto é o menor entre o nosso e o da conta.
function cota(http, tk, agora) {
  const d = (chama(http, tk, "GET", "users/me/limits") || {}).data || {}
  const max = Number((d.limits || {}).maxMonthlyUsageUsd), usado = Number((d.current || {}).monthlyUsageUsd)
  if (isNaN(usado)) throw falha("rede", "Não consegui conferir o gasto do mês da busca automática.") // sem saber o gasto, não gasta
  const teto = Math.min(TETO_MES, isNaN(max) ? TETO_MES : max), fim = String((d.monthlyUsageCycle || {}).endAt || "")
  const dias = Math.max(1, Math.ceil((Date.parse(fim) - agora.getTime()) / 86400000) || 30)
  return { usado: usado, teto: teto, resta: Math.max(0, teto - usado), fim: fim, dias: dias }
}
function guardaCota(app, c, agora) { const k = le(app, "config"); k.cota = { usado: c.usado, teto: c.teto, fim: c.fim, em: agora.toISOString() }; guarda(app, "config", k) }
function salvaChave(app, tk, http, agora) {
  tk = String(tk || "").trim()
  if (!/^apify_api_[A-Za-z0-9]{20,}$/.test(tk)) throw new Error("Essa não parece a chave certa. Confira o passo a passo e copie de novo.")
  const c = cota(http || B.httpPadrao(), tk, agora || new Date())
  const k = le(app, "config"); k.token = tk; guarda(app, "config", k); guardaCota(app, c, agora || new Date())
  return estado(app)
}
function apagaChave(app) { const k = le(app, "config"); delete k.token; delete k.cota; guarda(app, "config", k); return estado(app) }
function estado(app) { return { chave: !!token(app), cota: le(app, "config").cota || null } } // a chave nunca volta para o app

function inicia(http, tk, etapa, entrada, custo) {
  const teto = etapa === "insta" ? Math.max(0.01, custo * 1.1) : 0.5
  const d = (chama(http, tk, "POST", "acts/" + ATOR[etapa] + "/runs?timeout=900&maxTotalChargeUsd=" + teto.toFixed(4), entrada) || {}).data || {}
  if (!d.id) throw falha("rede", "A busca automática não iniciou a leitura.")
  return { id: d.id, ds: d.defaultDatasetId, etapa: etapa, custo: custo }
}

// ---------- tradução do que o Apify devolve ----------
function texto(v) { return v == null ? "" : String(v) }
function doMaps(i, ctx) {
  if (!i || !i.title || i.permanentlyClosed || i.temporarilyClosed) return null
  return { empresa: i.title, tel: texto(i.phone || i.phoneUnformatted), site: texto(i.website), endereco: texto(i.address), cidade: texto(i.city) || ctx.cidade, nota: i.totalScore == null ? "" : String(i.totalScore).replace(".", ","),
    avaliacoes: texto(i.reviewsCount), cat: texto(i.categoryName).slice(0, 60), ramo: ctx.ramo, fonte: "Google Maps (servidor)", chave: "m:" + texto(i.placeId || i.fid || i.url).slice(0, 150) }
}
function doInsta(i, ctx) {
  if (!i || i.error || !i.username) return null
  const h = String(i.username).toLowerCase(), links = [i.externalUrl].concat((i.externalUrls || []).map((l) => l && l.url)).filter(Boolean)
  return { empresa: texto(i.fullName).trim() || h, ig: h, link: texto(links[0]), whats: texto(links.filter((l) => /wa\.me|whatsapp\.com|wa\.link/i.test(l))[0]), bio: texto(i.biography), seguidores: texto(i.followersCount),
    posts: (i.latestPosts || []).map((p) => p && p.shortCode).filter(Boolean).slice(0, 12).join(" "), ramo: ctx.ramo, cidade: ctx.cidade, fonte: "Instagram (servidor)", chave: "i:" + h }
}
function arrobas(pagina) {
  return ((pagina && pagina.organicResults) || []).map((r) => (texto(r && r.url).match(/^https?:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9._]{2,30})(?:[\/?#]|$)/i) || [])[1]).filter((h) => h && !/^(p|reel|reels|explore|accounts|tv|stories|popular|share|about|legal|web)$/i.test(h)).map((h) => h.toLowerCase())
}
// Vídeos e fotos: o dono vem no título do resultado ("Instagram · nome"). Às vezes é quem só divulgou, por isso o perfil passa pela conferência depois de lido.
function donos(pagina) {
  return ((pagina && pagina.organicResults) || []).filter((r) => /instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:p|reel|reels|tv)\//i.test(texto(r && r.url))).map((r) => (texto(r.websiteTitle).match(/^Instagram\s*·\s*([A-Za-z0-9._]{2,30})$/i) || [])[1]).filter(Boolean).map((h) => h.toLowerCase())
}
function consulta(c) { return 'site:instagram.com "' + (c.termo || c.ramo) + '" "' + c.cidade.replace(/\s*,.*$/, "") + '"' }
function pais(cidade) { return RE_EUA.test(cidade) ? "us" : "br" }
function combos(p) { const o = []; (p.ramos || []).forEach((r) => (p.cidades || []).forEach((c) => o.push({ ramo: r, cidade: c, k: r + "|" + c }))); return o }

// ---------- nomes parecidos e conferência (IA) ----------
// O ramo escrito pela pessoa pode ser genérico ("Oficinas"): a IA diz os outros nomes do mesmo tipo de negócio. Guardado por ramo, uma chamada só.
function pedeIA(app, empresa, sistema, dados, tam) {
  const I = require(`${__hooks}/ia.js`), cfg = I.cfgDaEmpresa(app, empresa)
  if (!cfg || !cfg.getString("api_key") || I.iaPausada(app, empresa)) return null
  return I.chama(app, cfg, "busca", sistema, JSON.stringify(dados), true, tam)
}
const limpos = (l, n, fora) => { const v = {}; (fora || []).forEach((x) => { v[LA.nome(x)] = true }); return (Array.isArray(l) ? l : []).map((x) => texto(x).trim().slice(0, 60)).filter((x) => { const k = LA.nome(x); if (!k || v[k]) return false; v[k] = true; return true }).slice(0, n) }
const SIS_NOMES = "Você ajuda uma busca de negócios locais no Google Maps e no Instagram. Recebe os ramos e as cidades que a pessoa escolheu. O ramo pode ser genérico e vale para todos os tipos dele. " +
  "Para cada ramo, liste até 6 outros nomes que negócios DO MESMO RAMO usam, do mais comum ao menos comum, curtos, como se digita no Google Maps (ex.: \"Oficinas\": oficina mecânica, auto elétrica, funilaria e pintura). Não mude de ramo. " +
  "Sugira também até 4 ramos diferentes de clientes parecidos e até 4 cidades vizinhas reais, no mesmo formato das cidades recebidas. Use a língua da cidade. " +
  "Responda SOMENTE em JSON: {\"nomes\":[{\"ramo\":\"igual ao recebido\",\"outros\":[]}],\"ramos\":[],\"cidades\":[]}"
function temNomes(m, p) { return !!m.nomes && m.nomes.c === m.criterio }
function buscaNomes(app, empresa, p, m) {
  if (temNomes(m, p) || m.dia.semIa) return
  let r = null
  try { r = pedeIA(app, empresa, SIS_NOMES, { ramos: p.ramos, cidades: p.cidades }, 900) } catch (e) { console.log("busca-servidor: nomes: " + e) }
  if (!r || !Array.isArray(r.nomes)) { m.dia.semIa = true; return } // tenta de novo amanhã
  const velho = (m.nomes && m.nomes.por) || {}, por = {}, usados = (p.ramos || []).slice()
  ;(p.ramos || []).forEach((ramo) => { const x = r.nomes.filter((y) => y && LA.nome(y.ramo) === LA.nome(ramo))[0]; por[ramo] = velho[ramo] || limpos(x && x.outros, 6, usados); // nome já escolhido não muda: trocar faria ler (e pagar) de novo
    por[ramo].forEach((t) => usados.push(t)) })
  m.nomes = { c: m.criterio, por: por, ramos: limpos(r.ramos, 4, usados), cidades: limpos(r.cidades, 4, p.cidades) }
}
function combosNomes(m, p) {
  const o = []; if (!temNomes(m, p)) return o
  for (let i = 0; i < 6; i++) (p.ramos || []).forEach((r) => { const t = (m.nomes.por[r] || [])[i]; if (t) (p.cidades || []).forEach((c) => o.push({ ramo: r, termo: t, cidade: c, k: t + "|" + c })) })
  return o
}
const SIS_COMBINA = "Você confere o resultado de uma busca de clientes em potencial. Recebe os ramos procurados e uma lista numerada com a categoria de negócios do Google Maps. " +
  "Os ramos podem ser genéricos e valem para todos os tipos deles. Diga quais números são CLARAMENTE de outro tipo de negócio (ex.: procurando estética de pessoas: lava-rápido, funilaria, banho e tosa). Na dúvida, não inclua. Responda SOMENTE em JSON: {\"fora\":[números]}"
// Tira do estoque o que é claramente de outro ramo. Cada categoria é conferida uma vez; sem IA, nada é descartado.
function confereCategorias(app, empresa, p, m, hoje) {
  const chave = LA.nome((p.ramos || []).join(" "))
  if (!m.cats || m.cats.c !== chave) m.cats = { c: chave, v: {} }
  const novas = []; m.est.forEach((c) => { if (c.cat && m.cats.v[c.cat] == null && novas.indexOf(c.cat) < 0 && novas.length < 80) novas.push(c.cat) })
  if (novas.length) {
    let r = null
    try { r = pedeIA(app, empresa, SIS_COMBINA, { ramos: p.ramos, lista: novas.map((x, i) => (i + 1) + ". " + x) }, 400) } catch (e) { console.log("busca-servidor: categorias: " + e) }
    if (r && Array.isArray(r.fora)) novas.forEach((x, i) => { m.cats.v[x] = r.fora.map(Number).indexOf(i + 1) >= 0 ? 0 : 1 })
  }
  m.est = m.est.filter((c) => { if (!c.cat || m.cats.v[c.cat] !== 0) return true; m.v[c.chave] = hoje; return false })
}
const SIS_PERFIS = "Você confere perfis do Instagram achados em vídeos. Recebe os ramos e as cidades procurados e uma lista numerada de perfis (nome, categoria, bio). " +
  "Diga quais números são negócios ou profissionais de um desses ramos que atendem em uma dessas cidades. Deixe de fora páginas de notícia, divulgação, marcas nacionais, pessoas comuns e quem não mostra a cidade. Na dúvida, deixe de fora. Responda SOMENTE em JSON: {\"dentro\":[números]}"
function conferePerfis(app, empresa, p, l) { // devolve só os que combinam; sem IA, exige o ramo e a cidade escritos no perfil
  if (!l.length) return []
  let r = null
  try { r = pedeIA(app, empresa, SIS_PERFIS, { ramos: p.ramos, cidades: p.cidades, lista: l.map((i, n) => (n + 1) + ". " + [i.username, i.fullName, i.businessCategoryName, texto(i.biography).slice(0, 300)].filter(Boolean).join(" | ")) }, 400) } catch (e) { console.log("busca-servidor: perfis: " + e) }
  if (r && Array.isArray(r.dentro)) return l.filter((i, n) => r.dentro.map(Number).indexOf(n + 1) >= 0)
  return l.filter((i) => { const t = LA.nome([i.username, i.fullName, i.biography].join(" ")), tem = (x) => { const k = LA.nome(texto(x).replace(/\s*,.*$/, "")); return !!k && t.indexOf(k) >= 0 }; return p.ramos.some(tem) && p.cidades.some(tem) })
}
// Como está a lista desta busca: null (há o que ler), "acabando" (o que sobrou não dá uma meta) ou "acabou".
function pendentes(cs, mapa, dias, agora) { const corte = diasAntes(agora, dias); return cs.filter((x) => !mapa[x.k] || mapa[x.k] <= corte) }
function situaLista(m, p, agora) {
  const ig = !!(p.fontes || {}).instagram, cs = combos(p).concat(combosNomes(m, p))
  delete m.lista
  if (!temNomes(m, p) && !m.dia.semIa) return
  if (pendentes(cs, m.m, DIAS.maps, agora).length || (ig && pendentes(cs, m.g, DIAS.google, agora).length)) return
  const sobra = m.est.length + (ig ? m.fila.length : 0)
  if (sobra < (p.meta || 10)) m.lista = sobra ? "acabando" : "acabou"
}
function lista(app, perfilId, p) { // para a tela: situação e sugestões que ainda não estão na busca
  const m = le(app, "mem:" + perfilId)
  if (!m.lista || m.criterio !== JSON.stringify([p.ramos, p.cidades])) return null
  const n = temNomes(m, p) ? m.nomes : {}
  return { estado: m.lista, ramos: n.ramos || [], cidades: n.cidades || [] }
}

// ---------- um passo da busca ----------
function progresso(app, t, txt, m, agora) {
  t.set("progresso", { texto: txt.slice(0, 140), fonte: "", lidos: m.dia.lidos || 0, candidatos: m.est.length, em: agora.toISOString() }); app.save(t)
}
// Lê o resultado de uma leitura que terminou (mesmo pela metade: o que veio já foi pago).
function recolhe(app, empresa, p, http, tk, m, agora) {
  const r = m.run, hoje = B.diaBR(agora)
  const d = (chama(http, tk, "GET", "actor-runs/" + r.id) || {}).data || {}
  const viva = /^(READY|RUNNING|TIMING-OUT|ABORTING)$/.test(d.status)
  if (viva && agora.getTime() - Date.parse(r.ini) < PRESA_MIN * 60000) return false
  if (viva) { try { chama(http, tk, "POST", "actor-runs/" + r.id + "/abort") } catch (e) {} }
  const itens = chama(http, tk, "GET", "datasets/" + (d.defaultDatasetId || r.ds) + "/items?clean=true&format=json&limit=300" + (r.etapa === "google" ? "&fields=searchQuery,organicResults" : ""))
  const l = Array.isArray(itens) ? itens : []
  m.run = null; m.dia.usd += Number(d.usageTotalUsd) || r.custo; m.dia.lidos = (m.dia.lidos || 0) + l.length
  if (d.status !== "SUCCEEDED" && !l.length) { // falhou de vez: tenta amanhã, não agora
    m.dia.nao[r.etapa] = "A leitura do " + NOME[r.etapa] + " falhou hoje."
    if (r.etapa === "insta") m.fila = r.itens.filter((x) => (x.n = (x.n || 0) + 1) < 3).concat(m.fila)
    return true
  }
  if (r.etapa === "maps") {
    m.m[r.itens[0].k] = hoje
    l.forEach((i) => { const c = doMaps(i, r.itens[0]); if (c && !m.v[c.chave] && !m.est.some((e) => e.chave === c.chave)) m.est.push(c) })
    confereCategorias(app, empresa, p, m, hoje)
  } else if (r.etapa === "google") {
    r.itens.forEach((c) => { m.g[c.k] = hoje })
    l.forEach((pg) => {
      const termo = texto(pg.searchQuery && pg.searchQuery.term), c = r.itens.filter((x) => consulta(x) === termo)[0] || r.itens[0]
      const poe = (h, vid) => { if (m.fila.length < FILA_MAX && !m.v["i:" + h] && !m.fila.some((x) => x.h === h)) m.fila.push(Object.assign({ h: h, ramo: c.ramo, cidade: c.cidade }, vid ? { vid: 1 } : {})) }
      arrobas(pg).forEach((h) => poe(h)); donos(pg).forEach((h) => poe(h, true))
    })
  } else {
    r.itens.forEach((x) => { m.v["i:" + x.h] = hoje }) // inclui os que não existem mais: não pagar de novo
    const de = (i) => r.itens.filter((x) => x.h === texto(i && i.username).toLowerCase())[0], duvida = l.filter((i) => i && !i.error && i.username && (de(i) || {}).vid), bons = conferePerfis(app, empresa, p, duvida)
    l.filter((i) => duvida.indexOf(i) < 0 || bons.indexOf(i) >= 0).forEach((i) => { const h = texto(i && i.username).toLowerCase(), c = doInsta(i, r.itens.filter((x) => x.h === h)[0] || r.itens[0]); if (c && !m.est.some((e) => e.chave === c.chave)) m.est.push(c) })
  }
  return true
}
// Escolhe e começa a próxima leitura. Devolve null quando começou, ou { motivo, limite } quando não dá para ler mais hoje (limite: parou pelo gasto).
function proxima(app, http, tk, rec, p, m, falta, agora) {
  const c = cota(http, tk, agora); guardaCota(app, c, agora)
  const volta = c.fim ? " Ela renova em " + B.diaBR(new Date(Date.parse(c.fim) + 1000)).split("-").reverse().slice(0, 2).join("/") + "." : ""
  if (c.resta < 0.03) return { motivo: "O limite deste mês da busca automática acabou." + volta, limite: true }
  let limite = false
  const f = p.fontes || {}, avisos = [], emp = rec.getString("empresa")
  const comeca = (etapa, itens, entrada, custo, txt) => { m.run = Object.assign(inicia(http, tk, etapa, entrada, custo), { itens: itens, ini: agora.toISOString(), txt: txt }); return true }
  const semSaldo = () => { if (m.dia.usd >= TETO_DIA) { limite = true; avisos.push("O limite de gasto de hoje foi atingido."); return true } if (c.resta < MINIMO_RUN) { limite = true; avisos.push("O limite deste mês da busca automática está no fim." + volta); return true } return false }
  const insta = (cs) => {
    if (!f.instagram || m.dia.nao.insta) { if (m.dia.nao.insta) avisos.push(m.dia.nao.insta); return false }
    const ind = B.criaIndice(app, rec.getString("empresa")), tem = {}
    ind.linhas.forEach((x) => { if (x.g) tem[x.g] = true })
    m.fila = m.fila.filter((x) => !m.v["i:" + x.h] && !tem[LA.ig(x.h)]) // quem já é contato não precisa ser lido (nem pago)
    if (m.fila.length) {
      const ritmo = Math.max(10, Math.floor(1.5 * c.resta / c.dias / PRECO.insta)) // divide a cota pelos dias que faltam no mês
      const n = Math.min(m.fila.length, IG_POR_VEZ, Math.max(5, falta * 2), ritmo - m.dia.ig, Math.floor(c.resta / PRECO.insta))
      if (n <= 0) { limite = true; avisos.push("O limite de perfis do Instagram de hoje foi atingido."); return false }
      const vez = m.fila.slice(0, n)
      comeca("insta", vez, { usernames: vez.map((x) => x.h) }, n * PRECO.insta, "Lendo " + n + " perfis do Instagram")
      m.fila = m.fila.slice(n); m.dia.ig += n
      return true
    }
    if (m.dia.nao.google) { avisos.push(m.dia.nao.google); return false }
    const pend = pendentes(cs, m.g, DIAS.google, agora)
    if (!pend.length || semSaldo()) return false
    const pa = pais(pend[0].cidade), vez = pend.filter((x) => pais(x.cidade) === pa).slice(0, 3)
    return comeca("google", vez, { queries: vez.map(consulta).join("\n"), maxPagesPerQuery: PAGINAS_GOOGLE, countryCode: pa, languageCode: "pt-BR", saveHtml: false, saveHtmlToKeyValueStore: false }, vez.length * PAGINAS_GOOGLE * PRECO.google, "Procurando perfis do Instagram no Google")
  }
  const maps = (cs, extra) => {
    if (m.dia.nao.maps) { avisos.push(m.dia.nao.maps); return false }
    const x = pendentes(cs, m.m, DIAS.maps, agora)[0], nome = x && (x.termo || x.ramo)
    if (!x) return false
    if (extra && m.dia.nome) { avisos.push("Na próxima vez, a busca continua com outro nome: " + nome + "."); return false } // um por dia: a cota precisa durar o mês
    if (semSaldo()) return false
    if (extra) m.dia.nome = nome
    const n = Math.min(extra ? MAPS_POR_NOME : MAPS_POR_BUSCA, Math.floor((c.resta - 0.05) / PRECO.maps))
    return comeca("maps", [x], { searchStringsArray: [nome], locationQuery: x.cidade + (pais(x.cidade) === "us" ? ", USA" : ", Brasil"), maxCrawledPlacesPerSearch: n, language: "pt-BR", maxImages: 0, maxReviews: 0, scrapePlaceDetailPage: false, scrapeContacts: false }, n * PRECO.maps, "Lendo o Google Maps: " + nome + " em " + x.cidade)
  }
  const ordem = f.instagram && p.filtros && p.filtros.temInsta ? [insta, maps] : [maps, insta], base = combos(p)
  if (ordem[0](base) || ordem[1](base)) return null
  // o que a pessoa escreveu já foi lido: segue com os outros nomes do mesmo ramo (o Instagram antes, porque custa bem menos)
  if (!limite) { buscaNomes(app, emp, p, m); const outros = combosNomes(m, p); if (outros.length && (insta(outros) || maps(outros, true))) return null }
  const motivo = avisos.filter((a, i) => avisos.indexOf(a) === i).join(" ") || "Todos os negócios encontrados para esta busca já foram lidos. Para achar mais, inclua outros ramos ou cidades."
  return { motivo: motivo, limite: limite }
}
// Entrega candidatos pelo mesmo caminho da extensão. A tarefa segue aberta enquanto faltar lead e houver o que ler.
function entrega(app, t, cands, fim, aviso, agora, lidos) {
  const emp = t.getString("empresa")
  const r = X.recebeResultado(app, { getString: () => emp }, t.id, { candidatos: cands, avisos: aviso ? [aviso] : [], continua: fim ? "" : "ja", lidos: lidos }, agora)
  if (r.continua) { // recebeResultado gravou outra cópia da tarefa: mexer na antiga desfaria o que ele somou
    const n = app.findRecordById("busca_tarefas", t.id), q = JSON.parse(n.getString("passos") || "{}"); delete q.depois
    n.set("passos", q); n.set("estado", "em_andamento"); app.save(n); r.tarefa = n
  } else r.fim = true
  return r
}
// Fecha a parte do servidor. Se parou pelo limite do Apify e ainda falta lead, a extensão do Chrome continua hoje.
function encerra(app, t, motivo, limite, agora, lidos) {
  const r = entrega(app, t, [], true, motivo, agora, lidos)
  r.passou = limite ? X.passaAoChrome(app, t.id, motivo, agora) : null
  return r
}
function passo(app, t, agora, http) {
  const rec = app.findRecordById("busca_perfis", t.getString("perfil_id")), p = JSON.parse(rec.getString("perfil") || "{}"), chaveMem = "mem:" + rec.id
  const tk = token(app)
  if (!tk) throw falha("chave", "Falta a chave da busca automática. Coloque em Leads, na aba Configurações do buscador de leads.")
  const m = memoria(app, rec.id, p, agora)
  if (t.getString("estado") === "pendente") { m.dia.nao = {}; t.set("estado", "em_andamento"); t.set("iniciada", agora.toISOString()) }
  if (m.run) {
    if (!recolhe(app, rec.getString("empresa"), p, http, tk, m, agora)) { progresso(app, t, m.run.txt, m, agora); return null }
    guarda(app, chaveMem, m)
  }
  const q = JSON.parse(t.getString("passos") || "{}"), falta = (q.alvo || p.meta || 10) - B.novosHoje(rec, agora)
  if (t.getString("dia") !== B.diaBR(agora) || falta <= 0) return entrega(app, t, [], true, "", agora, m.dia.lidos) // o dia virou ou a meta já foi batida
  if (m.est.length) {
    const vez = m.est.slice(0, Math.min(40, Math.max(10, falta * 2))), abrir = vez.filter((c) => c.site && !c.ig && !c.lido)
    abrir.slice(0, SITES_POR_PASSO).forEach((c) => { Object.assign(c, B.enriquece(c, http)); c.lido = true }) // o site do negócio costuma ter o @ e o e-mail; isso não custa
    if (abrir.length > SITES_POR_PASSO) { guarda(app, chaveMem, m); progresso(app, t, "Abrindo os sites dos negócios para achar o contato", m, agora); return null }
    const r = entrega(app, t, vez, false, "", agora, m.dia.lidos), hoje = B.diaBR(agora), sobras = r.sobras || []
    m.est = m.est.slice(vez.length)
    vez.slice().reverse().forEach((c) => { if (sobras.indexOf(c.chave) >= 0) m.est.unshift(c); else m.v[c.chave] = hoje })
    if (r.fim) situaLista(m, p, agora)
    guarda(app, chaveMem, m)
    if (!r.fim) progresso(app, r.tarefa, "Conferindo o que chegou", m, agora)
    return r
  }
  const parou = proxima(app, http, tk, rec, p, m, falta, agora)
  if (parou) situaLista(m, p, agora)
  guarda(app, chaveMem, m)
  if (parou) return encerra(app, t, parou.motivo, parou.limite, agora, m.dia.lidos)
  progresso(app, t, m.run.txt, m, agora)
  return null
}
function avisa(app, emp, r, motivo) {
  const n = (r.total && r.total.novos) || 0
  const txt = r.passou ? "A busca automática chegou ao limite antes da meta" + (n ? ", com " + n + (n === 1 ? " lead novo" : " leads novos") : "") + ". " + (r.passou.aberto ? "A busca continua agora pelo seu Chrome." : "Abra o Chrome no computador para a busca continuar por ele ainda hoje.")
    : X.resumoFinal(r.total, r.auto, r.falhou ? motivo || "motivo não informado." : "")
  const nome = r.nome ? "A busca \"" + r.nome + "\"" : "", dito = nome ? txt.replace(/^A busca (de leads|automática)/, nome) : txt // com mais de uma busca salva, o aviso diz qual
  const fim = r.falhou || r.passou || !r.lista ? "" : r.lista === "acabou" ? " A lista desta busca acabou: veja as sugestões em Leads para continuar recebendo." : " A lista desta busca está acabando: veja as sugestões em Leads."
  try { require(`${__hooks}/ia.js`).postaChat(app, emp, "ia", "aviso", dito + fim, "", null, r.rodadas && !r.falhou ? "leads:" + r.rodadas : "tela:buscaleads") } catch (e) { console.log("busca-servidor: o aviso não saiu: " + e) }
}
// Chamado a cada minuto. Uma busca com problema não atrapalha as outras; três erros seguidos encerram a tarefa do dia.
function trabalha(app, opc) {
  opc = opc || {}
  const agora = opc.agora || new Date(), http = opc.http || B.httpPadrao(), feitos = []
  app.findRecordsByFilter("busca_tarefas", "estado = 'pendente' || estado = 'em_andamento'", "created", 100, 0, {}).forEach((t) => {
    const ps = JSON.parse(t.getString("passos") || "{}")
    if (ps.onde !== "servidor") { // passou para o Chrome e o dia virou sem ele terminar: a busca de hoje começa do zero
      if (ps.passou && t.getString("dia") !== B.diaBR(agora) && (t.getString("estado") === "pendente" || Date.parse(t.getString("iniciada").replace(" ", "T")) < agora.getTime() - 30 * 60000)) { t.set("estado", "concluida"); t.set("progresso", null); app.save(t) }
      return
    }
    const emp = t.getString("empresa")
    let r = null, motivo = ""
    try {
      if (!B.planoLeads(app, emp).servidor) throw falha("chave", "A busca pelo servidor não está ligada para esta empresa.")
      r = passo(app, t, agora, http)
      const n = app.findRecordById("busca_tarefas", t.id), q = JSON.parse(n.getString("passos") || "{}"); if (q.erros) { delete q.erros; n.set("passos", q); app.save(n) }
    } catch (e) {
      motivo = String((e && e.message) || e)
      const n = app.findRecordById("busca_tarefas", t.id), q = JSON.parse(n.getString("passos") || "{}"); q.erros = (q.erros || 0) + 1; n.set("passos", q); app.save(n)
      if (e && e.tipo === "cota") r = encerra(app, t, motivo, true, agora)
      else if ((e && e.tipo === "chave") || q.erros >= 3) r = Object.assign(X.recebeResultado(app, { getString: () => emp }, t.id, { erro: { tipo: (e && e.tipo) || "outro", msg: motivo } }, agora), { fim: true })
      else {
        console.log("busca-servidor: " + t.id + ": " + motivo)
        // falhou depois de já ter entregado tudo: a busca não volta a rodar hoje, então o aviso precisa sair agora
        if (n.getString("estado") === "concluida") { const rec = app.findRecordById("busca_perfis", t.getString("perfil_id")); r = { fim: true, total: q.resultado, auto: rec.getString("modo") === "auto" } }
      }
    }
    if (r && r.fim) {
      r.rodadas = r.auto && r.total && r.total.novos + r.total.atualizados ? t.getString("dia") + "-" + t.getString("perfil_id") + "-" : ""
      r.lista = le(app, "mem:" + t.getString("perfil_id")).lista || ""
      try { r.nome = app.findRecordById("busca_perfis", t.getString("perfil_id")).getString("nome") } catch (e) {}
      avisa(app, emp, r, motivo); feitos.push(t.id)
    }
  })
  return feitos
}
module.exports = { trabalha, lista, donos, estado, salvaChave, apagaChave, cota, doMaps, doInsta, arrobas, consulta, pais, TETO_MES }
