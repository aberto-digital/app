// AbertoCore: fatos e score (0 a 10) de um lead da busca. Regras fixas, sem IA, para o mesmo lead ter sempre a mesma nota.
// Regra de ouro: o que não foi lido não conta como ausência. Sem ler o link do perfil, não dá para dizer que "não tem site".
const LA = require(`${__hooks}/leads_auditoria.js`)

const PESOS = { semSite: 3, soMensagem: 2, postaSempre: 2, bemAvaliado: 2, contato: 1 }
const NOTA_BOA = 4.5, AVAL_BOM = 20, DIAS_ATIVO = 30
const RE_MSG = /(?:wa\.me|whatsapp\.com|wa\.link|whats\.link|wa\.im|m\.me|ig\.me)(?:[\/?]|$)/i
const RE_AGENDA = /(?:booksy|trinks|avec\.|simplesagenda|calendly|agendor|appbarber|gendo|fresha|agendaonline|agenda\.|agendar)/i
const RE_TERCEIRO = /(?:linktr\.ee|linktree|beacons\.ai|bio\.link|linkbio|bio\.site|taplink|lnk\.bio|campsite\.bio|instagram\.com|facebook\.com|fb\.com|tiktok\.com|youtube\.com|youtu\.be|ifood\.com|goomer|anota\.ai|g\.page|maps\.app|goo\.gl|business\.site|shopee\.|mercadolivre|hotmart)/i

function vazio(v) { return v == null || String(v).trim() === "" }
function num(v) { const n = parseFloat(String(v == null ? "" : v).replace(",", ".")); return isNaN(n) ? null : n }
// O Instagram embrulha os links externos em l.instagram.com/?u=...
function limpaLink(u) {
  u = String(u || "").trim()
  const m = u.match(/^https?:\/\/l\.instagram\.com\/\?(?:.*&)?u=([^&]+)/i)
  if (m) { try { u = decodeURIComponent(m[1]) } catch (e) {} }
  u = u.replace(/([?&])fbclid=[^&#]*/i, "$1").replace(/([?&])utm_[a-z]+=[^&#]*/gi, "$1").replace(/[?&]+(?=$|#)/, "").replace(/\?&+/, "?")
  return u.slice(0, 200)
}
// '' (sem link) | mensagem | agenda | terceiro | site
function tipoLink(u) {
  u = limpaLink(u)
  if (!u) return ""
  if (RE_MSG.test(u)) return "mensagem"
  if (RE_AGENDA.test(u)) return "agenda"
  return RE_TERCEIRO.test(u) ? "terceiro" : "site"
}
function telDoLink(u) {
  const m = limpaLink(u).match(/(?:wa\.me\/|[?&]phone=)\+?(\d{10,13})/i)
  return m ? LA.tel(m[1]) : ""
}
function telDoTexto(t) {
  const m = String(t || "").match(/(?:\+?55[\s.-]?)?\(?\d{2}\)?[\s.-]?9\d{4}[\s.-]?\d{4}(?!\d)/)
  return m ? m[0].trim() : ""
}
// O código de um post (/p/CODIGO) guarda o momento em que ele foi criado: a data sai sem abrir o post.
const ALFA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
function dataDoPost(codigo) {
  codigo = String(codigo || "").slice(0, 11)
  if (codigo.length < 10) return 0
  let n = 0
  for (let i = 0; i < codigo.length; i++) { const k = ALFA.indexOf(codigo[i]); if (k < 0) return 0; n = n * 64 + k }
  return Math.floor(n / 8388608) + 1314220021721
}
// O mais recente entre os posts lidos: os primeiros da grade podem ser fixados e antigos.
function ultimoPost(posts, agora) {
  const teto = (agora || new Date()).getTime() + 86400000
  const ts = String(posts || "").split(/\s+/).map(dataDoPost).filter((t) => t > Date.parse("2011-01-01") && t < teto)
  return ts.length ? new Date(Math.max.apply(null, ts)).toISOString().slice(0, 10) : ""
}
// Arruma o que a varredura trouxe: site de verdade fica em "site"; WhatsApp, Linktree e afins ficam em "link".
function completa(c, agora) {
  c = Object.assign({}, c)
  const zap = c.whats || ""
  delete c.whats
  c.link = limpaLink(c.link)
  if (!vazio(c.site)) {
    const s = limpaLink(c.site)
    if (tipoLink(s) === "site") c.site = s
    else { if (!c.link) c.link = s; c.site = "" }
  } else if (tipoLink(c.link) === "site") c.site = c.link
  if (vazio(c.ig)) { const m = c.link.match(/instagram\.com\/([A-Za-z0-9._]{2,30})/i); if (m && !/^(p|reel|explore|accounts|tv|share|stories)$/i.test(m[1])) c.ig = m[1] }
  if (vazio(c.tel)) c.tel = telDoLink(zap) || telDoLink(c.link) || telDoTexto(c.bio)
  if (c.posts) { c.ultimaPostagem = ultimoPost(c.posts, agora); delete c.posts }
  return c
}
// Devolve {score, motivo}; score null quando nada do que conta pôde ser lido.
function pontua(c, agora) {
  const leuGoogle = /maps|places/i.test(String(c.fonte || ""))
  const leuPerfil = !vazio(c.bio) || !vazio(c.seguidores)
  const link = tipoLink(c.link), site = !vazio(c.site) && tipoLink(c.site) === "site"
  const por = []
  let s = 0
  const soma = (k, txt) => { s += PESOS[k]; por.push(txt + " (+" + PESOS[k] + ")") }
  if (!site && link) soma("semSite", "sem site próprio, só " + (link === "mensagem" ? "link de mensagem" : link === "agenda" ? "link de agenda" : "link de terceiros"))
  else if (!site && (leuGoogle || leuPerfil)) soma("semSite", "sem site")
  const pedeMsg = /\b(direct|dm|whats(app)?|zap|mensagem|chama no|chame no)\b/i.test(String(c.bio || ""))
  if (link !== "agenda" && !site && (link === "mensagem" || pedeMsg)) soma("soMensagem", "atende por mensagem, sem agenda online")
  const dias = c.ultimaPostagem ? Math.floor(((agora || new Date()).getTime() - Date.parse(c.ultimaPostagem)) / 86400000) : null
  if (dias != null && dias <= DIAS_ATIVO) soma("postaSempre", "postou nos últimos 30 dias")
  const nota = num(c.nota), aval = parseInt(String(c.avaliacoes == null ? "" : c.avaliacoes).replace(/\D/g, ""), 10) || 0
  if (nota != null && nota >= NOTA_BOA && aval >= AVAL_BOM) soma("bemAvaliado", "nota " + String(c.nota).replace(".", ",") + " com " + aval + " avaliações")
  if (!vazio(c.tel)) soma("contato", "tem telefone")
  if (!leuGoogle && !leuPerfil && !por.length) return { score: null, motivo: "" }
  return { score: Math.min(10, s), motivo: por.join("; ") || "nenhum dos pontos avaliados" }
}
// Frases curtas com o que se sabe do lead; é só isto que a IA recebe para escrever a oportunidade.
function fatos(l, nome) {
  const f = []
  if (l.ramo) f.push("Ramo: " + l.ramo)
  if (l.cidade) f.push("Cidade: " + l.cidade)
  if (l.notaGoogle) f.push("Nota no Google: " + l.notaGoogle + (l.avalGoogle ? " com " + l.avalGoogle + " avaliações" : ""))
  const t = tipoLink(l.link), leu = /maps|places/i.test(String(l.fonte || "")) || !vazio(l.bio) || !vazio(l.seguidores)
  if (l.site) f.push("Tem site próprio")
  else if (t) f.push("Não tem site próprio; o link divulgado é " + (t === "mensagem" ? "de mensagem (WhatsApp ou similar)" : t === "agenda" ? "de agendamento online" : "de uma página de terceiros"))
  else if (leu) f.push("Não divulga nenhum site")
  if (l.seguidores) f.push("Seguidores no Instagram: " + l.seguidores)
  if (l.ultimaPostagem) f.push("Última postagem no Instagram: " + String(l.ultimaPostagem).split("-").reverse().join("/"))
  if (l.bio) f.push("Bio do Instagram: " + l.bio)
  return f
}
module.exports = { PESOS, limpaLink, tipoLink, telDoLink, telDoTexto, dataDoPost, ultimoPost, completa, pontua, fatos }
