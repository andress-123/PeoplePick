// Publicación en TikTok a través de Zernio (https://docs.zernio.com).
// Solo se usa con TIKTOK_MODE=borrador (llega a tu bandeja de TikTok para revisarlo y publicarlo tú)
// o TIKTOK_MODE=activo (se publica directamente). La clave va en el secreto ZERNIO_API_KEY.
const API = "https://zernio.com/api/v1";

async function call(path, { method = "GET", body } = {}) {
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
export async function postVideo({ mp4, caption, draft }) {
  const accountId = await tiktokAccountId();
  const url = await upload(mp4, `peoplepick-${Date.now()}.mp4`, "video/mp4");
  const res = await call("/posts", {
    method: "POST",
    body: {
      content: caption,
      mediaItems: [{ type: "video", url }],
      platforms: [{ platform: "tiktok", accountId }],
      tiktokSettings: {
        privacy_level: "PUBLIC_TO_EVERYONE",
        allow_comment: true,
        allow_duet: true,
        allow_stitch: true,
        video_cover_timestamp_ms: 4600,
        content_preview_confirmed: true,
        express_consent_given: true,
        ...(draft ? { draft: true } : {}),
      },
      publishNow: true,
    },
  });
  return res.post || res;
}
