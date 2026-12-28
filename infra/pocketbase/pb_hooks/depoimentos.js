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

// ---------- vídeo para story: o vídeo da cliente + a camada de texto (PNG transparente 1080x1920) ----------
function dirStory() {
  const d = $os.tempDir() + "/dep-story"
  try { $os.mkdir(d, 0o755) } catch (err) {}
  return d
}

// PNG vem do painel em base64; aqui vira bytes para gravar no disco
function b64bytes(str) {
  const t = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
  const m = {}
  for (let i = 0; i < t.length; i++) m[t[i]] = i
  const limpo = String(str).replace(/^data:[^,]*,/, "").replace(/[^A-Za-z0-9+/]/g, "")
  const out = []
  for (let i = 0; i < limpo.length; i += 4) {
    const a = m[limpo[i]], b = m[limpo[i + 1]], c = i + 2 < limpo.length ? m[limpo[i + 2]] : undefined, d = i + 3 < limpo.length ? m[limpo[i + 3]] : undefined
    out.push(((a << 2) | (b >> 4)) & 255)
    if (c !== undefined) out.push((((b & 15) << 4) | (c >> 2)) & 255)
    if (d !== undefined) out.push((((c & 3) << 6) | d) & 255)
  }
  return out
}

function recDaEmpresa(auth, id) {
  let rec
  try { rec = $app.findRecordById("depoimentos", String(id || "")) } catch (err) { throw new NotFoundError("Depoimento não encontrado.") }
  if (rec.getString("empresa") !== auth.getString("empresa")) throw new ForbiddenError("Depoimento de outra empresa.")
  return rec
}

function estadoStory(id) {
  const b = dirStory() + "/" + id
  const existe = (f) => { try { $os.stat(f); return true } catch (err) { return false } }
  if (existe(b + ".job")) return "fila"
  if (existe(b + ".erro")) return "erro"
  if (existe(b + ".mp4")) return "pronto"
  return "nenhum"
}

function pedeStory(id, png64) {
  const b = dirStory() + "/" + id
  for (const ext of [".mp4", ".erro", ".png", ".job"]) { try { $os.remove(b + ext) } catch (err) {} }
  $os.writeFile(b + ".png", b64bytes(png64), 0o644)
  $os.writeFile(b + ".job", [49], 0o644)
}

function geraStory(id) {
  const b = dirStory() + "/" + id
  let rec
  try { rec = $app.findRecordById("depoimentos", id) } catch (err) { try { $os.remove(b + ".job") } catch (e2) {}; return }
  try {
    const entrada = $app.dataDir() + "/storage/" + rec.collection().id + "/" + rec.id + "/" + rec.getString("midia")
    const dim = toString($os.exec("ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", entrada).output()).trim().split(",")
    const asp = parseInt(dim[0], 10) / parseInt(dim[1], 10)
    const cobre = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1"
    const base = asp <= 0.66
      ? "[0:v]fps=30," + cobre + "[bv]"
      : "[0:v]fps=30,split=2[a][c];[a]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=8:2,scale=1080:1920,eq=brightness=-0.12[bg];" +
        "[c]scale=960:1180:force_original_aspect_ratio=decrease,setsar=1[fg];[bg][fg]overlay=(W-w)/2:330+(1250-h)/2[bv]"
    const filtro = base + ";[1:v]format=rgba,fade=t=in:st=0.3:d=0.7:alpha=1[ov];[bv][ov]overlay=0:0:shortest=1,format=yuv420p[v]"
    $os.exec("nice", "-n", "19", "ffmpeg", "-y", "-loglevel", "error", "-i", entrada, "-loop", "1", "-framerate", "30", "-i", b + ".png",
      "-filter_complex", filtro, "-map", "[v]", "-map", "0:a?", "-t", "59", "-c:v", "libx264", "-crf", "22", "-preset", "veryfast",
      "-maxrate", "8M", "-bufsize", "16M", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-threads", "2", b + ".tmp.mp4").output()
    $os.rename(b + ".tmp.mp4", b + ".mp4")
  } catch (err) {
    $app.logger().error("depoimentos: falha no vídeo de story " + id + ": " + err)
    try { $os.writeFile(b + ".erro", [49], 0o644) } catch (e2) {}
  }
  try { $os.remove(b + ".job") } catch (err) {}
  try { $os.remove(b + ".png") } catch (err) {}
}

function processaStory() {
  let nomes = []
  try { nomes = $os.readDir(dirStory()).map((x) => x.name()) } catch (err) { return }
  for (const n of nomes) {
    if (!/^[A-Za-z0-9]+\.job$/.test(n)) continue
    const id = n.slice(0, -4)
    const trava = $os.tempDir() + "/dep-story-trava-" + id
    try { $os.mkdir(trava, 0o755) } catch (err) { continue }
    try { geraStory(id) } finally { try { $os.removeAll(trava) } catch (err) {} }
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

module.exports = { arroba, linkInstagram, tipoMidia, urlMidia, interna, publica, comprimeVideo, processaFila, recDaEmpresa, estadoStory, pedeStory, processaStory, b64bytes, dirStory }
