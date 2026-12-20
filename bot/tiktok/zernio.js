// Publicación en TikTok a través de Zernio (https://docs.zernio.com).
// Solo se usa con TIKTOK_MODE=borrador (llega a tu bandeja de TikTok para revisarlo y publicarlo tú)
// o TIKTOK_MODE=activo (se publica directamente). La clave va en el secreto ZERNIO_API_KEY.
const API = "https://zernio.com/api/v1";

export async function call(path, { method = "GET", body } = {}) {
  const key = process.env.ZERNIO_API_KEY;
  if (!key) throw new Error("Falta el secreto ZERNIO_API_KEY");
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!r.ok) throw new Error(`Zernio ${method} ${path} → ${r.status}: ${text.slice(0, 300)}`);
  return json;
}

/** La cuenta de TikTok conectada (o la que diga ZERNIO_TIKTOK_ACCOUNT_ID). */
export async function tiktokAccountId() {
  if (process.env.ZERNIO_TIKTOK_ACCOUNT_ID) return process.env.ZERNIO_TIKTOK_ACCOUNT_ID;
  const j = await call("/accounts");
  const list = j.accounts || j.data || j;
  const acc = (Array.isArray(list) ? list : []).find(a => (a.platform || "").toLowerCase() === "tiktok");
  if (!acc) throw new Error("No encuentro ninguna cuenta de TikTok conectada en Zernio");
  return acc._id || acc.id;
}

/** Sube un archivo y devuelve su dirección pública. */
export async function upload(buffer, filename, contentType) {
  const { uploadUrl, publicUrl } = await call("/media/presign", {
    method: "POST", body: { filename, contentType, size: buffer.length },
  });
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": contentType }, body: buffer });
  if (!put.ok) throw new Error(`Subida de ${filename} → ${put.status}`);
  return publicUrl;
}

/** Publica un vídeo. draft=true lo manda a tu bandeja de TikTok en vez de publicarlo. */
async function privacyFor(accountId) {
  try {
    const info = await call(`/accounts/${accountId}/tiktok/creator-info?mediaType=video`);
    const raw = info.privacyLevels || info.privacy_level_options || info.privacyLevelOptions || [];
    const opts = raw.map(o => (typeof o === "string" ? o : o.value)).filter(Boolean);
    if (opts.length && !opts.includes("PUBLIC_TO_EVERYONE")) {
      console.log(`· TikTok no permite publicar en público con esta cuenta (opciones: ${opts.join(", ")})`);
      return opts[0];
    }
  } catch (e) { console.log(`· No pude leer las opciones de la cuenta: ${e.message}`); }
  return "PUBLIC_TO_EVERYONE";
}

/**
 * Una canción en tendencia en España de la Commercial Music Library de TikTok (la única que TikTok
 * deja poner por API; está libre de derechos para cuentas de empresa). Evita repetir las últimas usadas.
 * Devuelve { id, name } o lanza error: sin música no se publica.
 */
export async function trendingTrack(accountId, avoid = []) {
  const j = await call(`/accounts/${accountId}/tiktok/commercial-music?countryCode=${process.env.TIKTOK_MUSIC_COUNTRY || "ES"}`);
  const list = j.tracks || j.data || j.music || (Array.isArray(j) ? j : []);
  const tracks = list.map(t => ({
    id: t.musicSoundId || t.trendingClip?.soundId || t.trending_song_clip?.song_clip_id || t.trendingSongClip?.songClipId || t.id,
    name: [t.title || t.commercial_music_name || t.name, t.artist || t.artistName].filter(Boolean).join(" · "),
    rank: t.rank_position || t.rankPosition || t.rank || 999,
  })).filter(t => t.id).sort((a, b) => a.rank - b.rank);
  if (!tracks.length) throw new Error(`Zernio no devolvió canciones en tendencia: ${JSON.stringify(j).slice(0, 300)}`);
  const pool = tracks.slice(0, 15).filter(t => !avoid.includes(t.id));
  const pick = (pool.length ? pool : tracks)[Math.floor(Math.random() * Math.min(5, (pool.length ? pool : tracks).length))];
  return pick;
}

export async function postVideo({ mp4, caption, draft, avoidTracks = [] }) {
  const accountId = await tiktokAccountId();
  const privacy = draft ? "PUBLIC_TO_EVERYONE" : await privacyFor(accountId);
  // Siempre con un audio en tendencia (en borrador TikTok no conserva la música, así que solo en directo)
  const track = draft ? null : await trendingTrack(accountId, avoidTracks);
  if (track) console.log(`· Audio en tendencia: ${track.name || track.id}`);
  const url = await upload(mp4, `peoplepick-${Date.now()}.mp4`, "video/mp4");
  const res = await call("/posts", {
    method: "POST",
    body: {
      content: caption,
      mediaItems: [{ type: "video", url }],
      platforms: [{ platform: "tiktok", accountId }],
      tiktokSettings: {
        privacy_level: privacy,
        allow_comment: true,
        allow_duet: true,
        allow_stitch: true,
        video_cover_timestamp_ms: 4600,
        ...(track ? { musicSoundInfo: { musicSoundId: track.id, musicSoundVolume: 100, videoOriginalSoundVolume: 0 } } : {}),
        content_preview_confirmed: true,
        express_consent_given: true,
        ...(draft ? { draft: true } : {}),
      },
      publishNow: true,
    },
  });
  const post = res.post || res;
  post._track = track;
  // Espera un poco y cuenta cómo ha ido en TikTok (el envío es asíncrono)
  const id = post._id || post.id;
  for (let i = 0; id && i < 12; i++) {
    await new Promise(r => setTimeout(r, 15000));
    const g = await call(`/posts/${id}`).catch(() => null);
    const p = g?.post || g;
    const t = (p?.platforms || []).find(x => x.platform === "tiktok");
    const st = t?.status || p?.status;
    if (["published", "failed", "partial", "sent", "draft_sent", "inbox"].some(k => String(st).includes(k)) || t?.errorMessage) {
      console.log(`· Estado en TikTok: ${st}${t?.errorMessage ? ` · ${t.errorMessage}` : ""}${t?.platformPostUrl ? ` · ${t.platformPostUrl}` : ""}`);
      if (String(st).includes("fail")) throw new Error(`TikTok rechazó el vídeo: ${t?.errorMessage || st}`);
      break;
    }
    if (i === 11) console.log(`· Estado en TikTok tras 3 minutos: ${st}`);
  }
  return post;
}
