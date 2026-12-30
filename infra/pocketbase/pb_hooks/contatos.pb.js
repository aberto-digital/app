/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: juntar dois contatos da mesma pessoa (ex.: Instagram + WhatsApp + e-mail) numa conversa só.
//   POST /api/abertocore/contatos/juntar { manter: local_id, juntar: local_id }
// As mensagens viram uma linha do tempo única, as identidades (Instagram, WhatsApp, e-mail) passam para
// o contato mantido — as próximas mensagens de qualquer canal caem nele — e o outro contato é apagado.
routerAdd("POST", "/api/abertocore/contatos/juntar", (e) => {
  const W = require(`${__hooks}/wa.js`)
  // (no PocketBase, a rota não enxerga funções declaradas fora dela)
  function foneBR(n) {
    const m = String(n || "").replace(/\D/g, "").match(/^55(\d{2})(\d{4,5})(\d{4})$/)
    return m ? "(" + m[1] + ") " + m[2] + "-" + m[3] : "+" + String(n || "").replace(/\D/g, "")
  }

  // canais pelos quais dá para responder este contato (para o app oferecer a escolha)
  function identidades(rec) {
    const todos = [rec.getString("social_id")].concat((rec.getString("aliases") || "").split(" ")).filter(Boolean)
    const ids = []
    if (rec.getString("wa_id") || todos.some((x) => x.indexOf("wa:") === 0)) ids.push("wa")
    ;["ig", "fb", "em"].forEach((p) => { if (todos.some((x) => x.indexOf(p + ":") === 0)) ids.push(p) })
    return ids
  }
  const empresaId = e.auth.getString("empresa")
  const b = e.requestInfo().body || {}
  const idA = parseInt(b.manter, 10) || 0, idB = parseInt(b.juntar, 10) || 0
  if (!idA || !idB || idA === idB) throw new BadRequestError("Escolha dois contatos diferentes.")
  let A, B
  try {
    A = e.app.findFirstRecordByFilter("contatos", "empresa = {:e} && local_id = {:l}", { e: empresaId, l: idA })
    B = e.app.findFirstRecordByFilter("contatos", "empresa = {:e} && local_id = {:l}", { e: empresaId, l: idB })
  } catch (x) { throw new NotFoundError("Contato não encontrado.") }

  const da = W.lerDados(A), db = W.lerDados(B)
  // foto dos dois contatos antes de juntar: é com ela que a mescla pode ser desfeita (rota /separar)
  const CAMPOS = ["nome", "telefone", "canal", "etapa", "wa_id", "social_id", "aliases", "site_sessao"]
  const fotoReg = (rec) => { const o = {}; CAMPOS.forEach((k) => { o[k] = rec.getString(k) }); return o }
  const chaveM = (m) => m.k || m.wa || (m.de + "|" + m.ts + "|" + m.txt)
  const daAntes = JSON.parse(JSON.stringify(da)); delete daAntes.msgs; delete daAntes.juntados
  const foto = { ts: Date.now(), a: { reg: fotoReg(A), dados: daAntes, chaves: (da.msgs || []).map(chaveM) }, b: { local_id: idB, reg: fotoReg(B), dados: JSON.parse(JSON.stringify(db)) }, eventos: [] }
  const generico = (n) => !n || /^(Instagram|Facebook) \d{4}$/.test(n) || /@/.test(n)
  // dados: o mantido vale; o que estiver vazio vem do outro
  if (generico(da.nome) && !generico(db.nome)) da.nome = db.nome
  ;["negocio", "tel", "wa", "email", "usuario", "followup", "endereco", "site", "empresa", "lead", "lig"].forEach((k) => { if (!da[k] && db[k]) da[k] = db[k] })
  require(`${__hooks}/ia.js`).herdaPessoa(da, db)
  if (!da.usuario && db.lead && db.lead.insta) da.usuario = String(db.lead.insta).replace(/^@/, "")
  if (db.nota && db.nota !== da.nota) da.nota = [da.nota, db.nota].filter(Boolean).join("\n")
  if ((db.valor || 0) > (da.valor || 0)) da.valor = db.valor
  if (db.tipo === "Cliente") da.tipo = "Cliente"
  // quem pediu para não receber mensagens continua assim depois de juntar (a IA não volta a falar com a pessoa)
  if (db.optout || da.optout) { da.optout = true; da.ignorado = true; da.status = "finalizado"; if (db.optout) { da.etapa = db.etapa || da.etapa; da.motivoPerda = db.motivoPerda || da.motivoPerda } }
  da.naoLidas = (da.naoLidas || 0) + (db.naoLidas || 0)
  da.msgs = W.unirMsgs(da.msgs || [], db.msgs || []).sort((x, y) => (x.ts || 0) - (y.ts || 0))
  // ninguém respondeu ainda: o contato juntado continua na Prospecção
  if (!da.msgs.some((m) => m.de === "cli") && (da.prospeccao || db.prospeccao || da.status === "prospeccao" || db.status === "prospeccao")) { da.status = "prospeccao"; da.prospeccao = true }
  // lead que só veio da planilha para parear (Sem resposta, Interessado, Respondeu) volta a ser conversa ativa: com resposta na Entrada, sem resposta na Prospecção
  if ((da.historico || db.historico) && !da.optout) {
    delete da.historico
    if (da.msgs.some((m) => m.de === "cli")) { if (da.status === "finalizado" || da.status === "prospeccao") da.status = "esperando" } else { da.status = "prospeccao"; da.prospeccao = true }
  }
  da.msgs.push({ de: "sis", txt: "Conversa de " + (db.canal || "outro canal") + " juntada a este contato.", ts: foto.ts })
  const canais = [].concat(da.canais || [da.canal], db.canais || [db.canal]).filter((v, i, a) => v && a.indexOf(v) === i)
  da.canais = canais
  if ((db.criadoTs || 0) && (db.criadoTs < (da.criadoTs || Infinity))) { da.criadoTs = db.criadoTs; da.criado = db.criado }

  // identidades: o que o mantido não tem vai para a coluna; o resto vira apelido (aliases)
  const ali = new Set((A.getString("aliases") || "").split(" ").filter(Boolean).concat((B.getString("aliases") || "").split(" ").filter(Boolean)))
  const sa = A.getString("social_id"), sb = B.getString("social_id")
  if (sb) { if (!sa) { A.set("social_id", sb); da.social = sb } else if (sb !== sa) ali.add(sb) }
  const wa = A.getString("wa_id"), wb = B.getString("wa_id")
  if (wb) { if (!wa) A.set("wa_id", wb); else if (wb !== wa) ali.add("wa:" + wb) }
  if (!A.getString("telefone") && B.getString("telefone")) A.set("telefone", B.getString("telefone"))
  if (!A.getString("site_sessao") && B.getString("site_sessao")) A.set("site_sessao", B.getString("site_sessao"))
  A.set("aliases", ali.size ? " " + Array.from(ali).join(" ") + " " : "")
  // telefone visível no card: se só havia o número do WhatsApp, mostra ele
  const W2 = A.getString("wa_id")
  if (!da.tel && W2) da.tel = foneBR(W2)
  if (!A.getString("telefone") && da.tel) A.set("telefone", da.tel)
  da.ids = identidades(A)
  A.set("nome", da.nome)
  A.set("dados", da)

  e.app.runInTransaction((tx) => {
    // a foto vai dentro do contato mantido (guarda só as últimas 5 mesclagens)
    da.juntados = (da.juntados || []).concat([foto]).slice(-5); A.set("dados", da)
    tx.save(A)
    // compromissos do contato juntado passam para o mantido
    tx.findRecordsByFilter("eventos", "empresa = {:e}", "", 0, 0, { e: empresaId }).forEach((ev) => {
      const dv = W.lerDados(ev)
      if (dv.contato === idB) { dv.contato = idA; ev.set("dados", dv); tx.save(ev); foto.eventos.push(ev.id) }
    })
    tx.delete(B)
  })
  return e.json(200, { ok: true, contato: da })
}, $apis.requireAuth("users"))

// Desfaz uma mescla: POST /api/abertocore/contatos/separar { contato: local_id, juntado: local_id }
// Recria o contato que foi juntado a partir da foto guardada na hora de juntar: as conversas e as identidades
// (Instagram, WhatsApp, e-mail) voltam para ele; o contato mantido volta aos dados de antes.
routerAdd("POST", "/api/abertocore/contatos/separar", (e) => {
  const W = require(`${__hooks}/wa.js`)
  const empresaId = e.auth.getString("empresa")
  const b = e.requestInfo().body || {}
  const idA = parseInt(b.contato, 10) || 0, idB = parseInt(b.juntado, 10) || 0
  if (!idA || !idB) throw new BadRequestError("Escolha o contato e a conversa a separar.")
  let A
  try { A = e.app.findFirstRecordByFilter("contatos", "empresa = {:e} && local_id = {:l}", { e: empresaId, l: idA }) } catch (x) { throw new NotFoundError("Contato não encontrado.") }
  const da = W.lerDados(A)
  const lista = da.juntados || []
  const foto = lista.filter((f) => f.b && f.b.local_id === idB)[0]
  if (!foto) throw new NotFoundError("Não tenho o registro dessa mescla (ela foi feita antes do botão Separar existir).")
  let jaExiste = false
  try { e.app.findFirstRecordByFilter("contatos", "empresa = {:e} && local_id = {:l}", { e: empresaId, l: idB }); jaExiste = true } catch (x) {}
  if (jaExiste) throw new BadRequestError("Já existe outro contato com esse número interno. Atualize o app e tente de novo.")
  const chaveM = (m) => m.k || m.wa || (m.de + "|" + m.ts + "|" + m.txt)
  const chavesB = {}; ;(foto.b.dados.msgs || []).forEach((m) => { chavesB[chaveM(m)] = true })
  const chavesA = {}; ;(foto.a.chaves || []).forEach((k) => { chavesA[k] = true })
  // mensagens: as que vieram do contato juntado voltam para ele; o aviso "juntada" some
  const msgsA = (da.msgs || []).filter((m) => !(m.de === "sis" && m.ts === foto.ts) && !(chavesB[chaveM(m)] && !chavesA[chaveM(m)]))
  const dadosA = Object.assign({}, foto.a.dados, { msgs: msgsA, juntados: lista.filter((f) => f !== foto) })
  const dadosB = Object.assign({}, foto.b.dados)
  const col = e.app.findCollectionByNameOrId("contatos")
  const B = new Record(col)
  B.set("empresa", empresaId); B.set("local_id", idB)
  Object.keys(foto.b.reg).forEach((k) => { B.set(k, foto.b.reg[k]) })
  B.set("dados", dadosB)
  Object.keys(foto.a.reg).forEach((k) => { A.set(k, foto.a.reg[k]) })
  A.set("dados", dadosA)
  e.app.runInTransaction((tx) => {
    tx.save(A); tx.save(B)
  })
  return e.json(200, { ok: true, a: dadosA, b: dadosB })
}, $apis.requireAuth("users"))
