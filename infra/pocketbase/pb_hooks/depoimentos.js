// AbertoCore: funções dos depoimentos do site (usadas por depoimentos.pb.js)

// "@ana.exemplo", "ana.exemplo" ou link do perfil -> "ana.exemplo" (vazio se inválido)
function arroba(t) {
  let s = String(t == null ? "" : t).trim()
  const m = s.match(/instagram\.com\/([A-Za-z0-9._]+)/i)
  if (m) s = m[1]
  s = s.replace(/^@+/, "")
  return /^[A-Za-z0-9._]{1,30}$/.test(s) ? s : ""
}

// só aceita link do Instagram (post, reel, perfil)
function linkInstagram(t) {
  const s = String(t == null ? "" : t).trim().slice(0, 300)
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/[A-Za-z0-9._\/?=&%-]+$/i)
  if (!m) return ""
  return /^https?:\/\//i.test(s) ? s : "https://" + s
}

function tipoMidia(nome) {
  const ext = String(nome || "").split(".").pop().toLowerCase()
  if (/^(jpe?g|png|webp)$/.test(ext)) return "foto"
  if (/^(mp4|mov|webm)$/.test(ext)) return "video"
  return ""
}

function urlMidia(r) {
  const f = r.getString("midia")
  // caminho relativo à API: o site junta com o endereço da API (local ou produção)
  return f ? "/api/files/depoimentos/" + r.id + "/" + encodeURIComponent(f) : ""
}

// Converte o vídeo enviado para MP4 (H.264 + AAC, até 1080 de largura, CRF 24): toca em qualquer navegador
// (o MOV em HEVC do iPhone não toca no Chrome do Windows) e fica 5 a 10 vezes menor, sem diferença
// visível na tela do celular. Roda em segundo plano, com prioridade baixa. Se falhar, mantém o original.
function comprimeVideo(id) {
  let rec
  try { rec = $app.findRecordById("depoimentos", id) } catch (err) { return }
  const nome = rec.getString("midia")
  try {
    if (!nome) return
    const dir = $app.dataDir() + "/storage/" + rec.collection().id + "/" + rec.id
    const entrada = dir + "/" + nome
    const saida = $os.tempDir() + "/dep-" + rec.id + ".mp4"
    const cmd = $os.exec("nice", "-n", "19", "ffmpeg", "-y", "-loglevel", "error", "-i", entrada,
      "-vf", "scale='min(1080,iw)':-2", "-c:v", "libx264", "-crf", "24", "-preset", "veryfast", "-maxrate", "6M", "-bufsize", "12M",
      "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-threads", "2", saida)
    cmd.output()
    rec = $app.findRecordById("depoimentos", id)
    rec.set("midia", $filesystem.fileFromPath(saida))
    rec.set("midia_tipo", "video")
    rec.set("processando", false)
    $app.save(rec)
    try { $os.remove(saida) } catch (err) {}
  } catch (err) {
    $app.logger().error("depoimentos: falha ao converter vídeo " + id + ": " + err)
    try { rec = $app.findRecordById("depoimentos", id); rec.set("processando", false); $app.save(rec) } catch (e2) {}
  }
}

function processaFila() {
  let recs = []
  try { recs = $app.findRecordsByFilter("depoimentos", "processando = true", "created", 5, 0) } catch (err) { return }
  for (const r of recs) {
    const trava = $os.tempDir() + "/dep-trava-" + r.id
    try { $os.mkdir(trava, 0o755) } catch (err) { continue }
    try { comprimeVideo(r.id) } finally { try { $os.removeAll(trava) } catch (err) {} }
    return
  }
}

function interna(r) {
  return {
    id: r.id, nome: r.getString("nome"), instagram: r.getString("instagram"), nota: r.getInt("nota"), texto: r.getString("texto"),
    metodo: r.getString("metodo"), link_post: r.getString("link_post"), marcou: r.getBool("marcou"), status: r.getString("status"),
    midia: urlMidia(r), midia_tipo: r.getString("midia_tipo"), origem: r.getString("origem"), processando: r.getBool("processando"),
    ts: new Date(r.getString("created").replace(" ", "T")).getTime() || 0,
  }
}

// o que o site público recebe: só aprovados, sem dados internos
function publica(recs) {
  const itens = recs.map((r) => {
    const i = interna(r)
    return { id: i.id, nome: i.nome, instagram: i.instagram, nota: i.nota, texto: i.texto, metodo: i.metodo, link_post: i.link_post, midia: i.midia, midia_tipo: i.midia_tipo, ts: i.ts }
  })
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let soma = 0
  itens.forEach((i) => { dist[i.nota]++; soma += i.nota })
  return { total: itens.length, media: itens.length ? Math.round((soma / itens.length) * 10) / 10 : 0, dist: dist, itens: itens }
}

module.exports = { arroba, linkInstagram, tipoMidia, urlMidia, interna, publica, comprimeVideo, processaFila }
