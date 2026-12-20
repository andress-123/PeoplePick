// Diagnóstico de TikTok en Zernio: cuenta conectada, opciones de privacidad y estado de los últimos envíos.
//   node bot/tiktok/estado.js     (necesita ZERNIO_API_KEY)
import { call, tiktokAccountId } from "./zernio.js";

const show = (label, obj) => console.log(`\n── ${label}\n${JSON.stringify(obj, null, 2).slice(0, 4000)}`);

const accountId = await tiktokAccountId();
console.log("Cuenta de TikTok en Zernio:", accountId);
try { show("Opciones de la cuenta (creator-info)", await call(`/accounts/${accountId}/tiktok/creator-info?mediaType=video`)); }
catch (e) { console.log("creator-info:", e.message); }
if (process.env.POST_ID) { show(`Post ${process.env.POST_ID} (crudo)`, await call(`/posts/${process.env.POST_ID}`)); process.exit(0); }
try { show("Canciones en tendencia en España (crudo)", await call(`/accounts/${accountId}/tiktok/commercial-music?countryCode=ES`)); }
catch (e) { console.log("commercial-music:", e.message); }
const list = await call("/posts?limit=8");
const posts = list.posts || list.data || [];
for (const p of posts) {
  const pl = (p.platforms || []).map(x => ({ platform: x.platform, status: x.status, error: x.errorMessage || x.error || x.errorCode || null, url: x.platformPostUrl || null }));
  show(`Post ${p._id || p.id} · ${p.status} · ${p.createdAt || ""}`, { platforms: pl, tiktokSettings: p.tiktokSettings || p.platformSpecificData || null });
}
if (!posts.length) show("Respuesta de /posts", list);
