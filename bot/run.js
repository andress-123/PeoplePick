// Bot de tendencias de PeoplePick.
//
//   node bot/run.js                          → modo simulación (por defecto): genera bot/out/preview.html
//   BOT_MODE=activo node bot/run.js          → además envía las propuestas a tu Telegram y registra el historial
//   node bot/run.js --fixture f.xml --counts c.json   → prueba sin red con datos guardados
//
// El bot NO publica en X: te prepara tuit, imagen y respuesta para que publiques tú.
// Las normas de X prohíben publicar de forma automática sobre temas que son tendencia.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { CONFIG } from "./config.js";
import { fetchTrends, parseTrends, buildIndex, matchTrend, sensitiveHit, cooldownBlock, postsToday,
  fetchCounts, rankingFor, composeTweet, composeReply, catEs, aboutRelative, mention } from "./lib.js";
import { renderCard, fetchPhoto } from "./card.js";
import { withVotes, mergeSeed, rankPeople, catLabel, countryName, pathForFilters, ALL } from "../src/ranking.js";
import { isPolitical, pickDuel, pickWhere, NICHES } from "./tiktok/plan.js";

const arg = k => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : null; };
const MODE = (process.env.BOT_MODE || "simulacion").toLowerCase();
const ACTIVE = MODE === "activo";
const ROOT = new URL("../", import.meta.url);
const OUT = new URL("bot/out/", ROOT);
const STATE_FILE = new URL("bot/state.json", ROOT);

const people = JSON.parse(readFileSync(new URL("data/people.json", ROOT), "utf8"));
const readJson = (f, d) => { const u = new URL(f, ROOT); return existsSync(u) ? JSON.parse(readFileSync(u, "utf8")) : d; };
const HANDLES = readJson("data/x-handles.json", {});
const SEED = mergeSeed(readJson("data/seed.json", {}), readJson("data/seed-drift.json", {}));
const EVERGREEN = process.argv.includes("--ideas");   // propuestas del día que no dependen de tendencias
const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : { posts: [] };

const log = (...a) => console.log(...a);

async function main() {
  log(`▶ PeoplePick bot · modo ${ACTIVE ? "ACTIVO (Telegram)" : "SIMULACIÓN"}`);
  const trends = EVERGREEN ? [] : arg("--fixture") ? parseTrends(readFileSync(arg("--fixture"), "utf8")) : await fetchTrends();
  let counts = {};
  try { counts = arg("--counts") ? JSON.parse(readFileSync(arg("--counts"), "utf8")) : await fetchCounts(); }
  catch (e) { log(`· Sin marcador de Firestore (${e.message}); los puestos no se mostrarán`); }
  log(`· ${trends.length} tendencias en España`);
  const ranked = withVotes(people, SEED, counts);       // lo mismo que enseña la web
  const byId = Object.fromEntries(ranked.map(p => [p.id, p]));

  const index = buildIndex(people);
  const proposals = [], discarded = [];
  const seen = new Set();
  let budget = Math.max(0, Math.min(CONFIG.maxPerRun, CONFIG.maxPerDay - postsToday(state)));

  for (const trend of trends) {
    const m = matchTrend(trend, index);
    log(`  · «${trend.title}»${m ? ` → ${m.person.name}` : ""}`);
    if (!m) continue;
    const person = m.person;
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    if (isPolitical(person)) { discarded.push({ trend: trend.title, person: person.name, reason: "política: fuera del contenido" }); continue; }
    if (aboutRelative(trend)) { discarded.push({ trend: trend.title, person: person.name, reason: "la tendencia habla de un familiar, no de la persona" }); continue; }
    const sens = sensitiveHit(trend);
    if (sens) { discarded.push({ trend: trend.title, person: person.name, reason: `tema sensible («${sens}»)`, news: trend.news.slice(0, 2) }); continue; }
    const cd = cooldownBlock(state, person.id);
    if (cd) { discarded.push({ trend: trend.title, person: person.name, reason: cd }); continue; }
    if (budget <= 0) { discarded.push({ trend: trend.title, person: person.name, reason: "límite de publicaciones alcanzado" }); continue; }
    budget--;

    const ranking = rankingFor(person, ranked);
    const tweet = composeTweet(person, trend, ranking, state.posts.length + proposals.length, HANDLES[person.id]);
    const reply = composeReply(person);
    const photo = await fetchPhoto(person);
    const png = await renderCard(person, ranking, photo);
    proposals.push({ person, trend, ranking, tweet, reply, png, how: m.how });
    log(`✓ ${person.name} ← «${trend.title}»`);
  }

  // ── Demo: tarjetas de personas elegidas aunque no sean tendencia (nunca se envían) ──
  for (const id of (process.env.BOT_DEMO || "").split(",").map(s => s.trim()).filter(Boolean)) {
    const person = people.find(p => p.id === id);
    if (!person) { log(`· Demo: no existe ${id}`); continue; }
    const trend = { title: person.name, traffic: "", news: [{ title: `${person.sub}`, source: "demo", url: "" }] };
    const ranking = rankingFor(person, ranked);
    const photo = await fetchPhoto(person);
    log(`· Demo ${person.name}: foto ${photo ? `sí (${photo.credit})` : "no"}`);
    proposals.push({ person, trend, ranking, tweet: composeTweet(person, trend, ranking, proposals.length, HANDLES[person.id]),
      reply: composeReply(person), png: await renderCard(person, ranking, photo), how: "demo", demo: true });
  }

  // ── Ideas del día (sin tendencia): cara a cara y "¿en qué puesto está?", con menciones ──
  if (EVERGREEN) {
    const today = new Date().toISOString().slice(0, 10);
    const hist = { posts: state.posts.map(x => ({ date: x.at.slice(0, 10), people: [x.personId, x.other].filter(Boolean) })) };
    const nm = id => mention(byId[id], HANDLES[id]);
    const d = pickDuel(ranked, today, hist);
    if (d) {
      const [a, b] = [byId[d.a], byId[d.b]];
      const where = d.country === ALL ? "del mundo" : `de ${countryName(d.country)}`;
      const text = `${nm(d.a)} y ${nm(d.b)}, casi empatados en el ranking de ${catLabel(d.niche)} ${where} de PeoplePick. ¿Quién debería ir primero?`;
      const ranking = rankingFor(a, ranked);
      proposals.push({ person: a, other: b, trend: { title: "Cara a cara", traffic: "", news: [] }, ranking, how: "idea",
        tweet: { text }, reply: composeReply(a), png: await renderCard(a, ranking, await fetchPhoto(a)) });
    }
    const w = pickWhere(ranked, today, { posts: [...hist.posts, ...(d ? [{ date: today, people: [d.a, d.b] }] : [])] });
    if (w) {
      const p = byId[w.target], ranking = rankingFor(p, ranked);
      const text = `${nm(w.target)} está en el puesto ${w.rank} de ${catLabel(w.niche)} en España según la gente. ¿Muy alto o muy bajo?`;
      proposals.push({ person: p, trend: { title: "¿En qué puesto está?", traffic: "", news: [] }, ranking, how: "idea",
        tweet: { text }, reply: composeReply(p), png: await renderCard(p, ranking, await fetchPhoto(p)) });
    }
  }

  // ── Previsualización ───────────────────────────────────────────────────────
  mkdirSync(OUT, { recursive: true });
  proposals.forEach(p => writeFileSync(new URL(`${p.person.id}.png`, OUT), p.png));
  writeFileSync(new URL("report.json", OUT), JSON.stringify({
    at: new Date().toISOString(), mode: MODE, trends: trends.length,
    proposals: proposals.map(p => ({ person: p.person.name, trend: p.trend.title, tweet: p.tweet.text, reply: p.reply.text, ranking: p.ranking })),
    discarded,
  }, null, 2));
  writeFileSync(new URL("preview.html", OUT), previewHtml(trends, proposals, discarded));
  log(`· Previsualización: bot/out/preview.html (${proposals.length} propuestas, ${discarded.length} descartadas)`);

  // ── Envío a Telegram (solo en modo activo) ────────────────────────────────
  writeSummary(trends, proposals, discarded);

  const real = proposals.filter(p => !p.demo);
  if (ACTIVE && real.length) {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) { log("· Falta TELEGRAM_BOT_TOKEN: no se envía nada"); return; }
    const chat = process.env.TELEGRAM_CHAT_ID || state.chatId || await discoverChat(token);
    if (!chat) { log("· Escribe /start a tu bot de Telegram y vuelve a lanzar: aún no sé a qué chat mandar"); return; }
    state.chatId = String(chat);
    for (const p of real) {
      const intent = `https://x.com/intent/post?text=${encodeURIComponent(p.tweet.text)}`;
      const head = p.how === "idea" ? `💡 Idea del día · ${p.trend.title}` : `🔥 Tendencia: «${p.trend.title}»`;
      await telegramPhoto(token, chat, p.png,
        `${head}\n\n${p.tweet.text}\n\n1) Guarda la imagen  2) Pulsa «Publicar en X» y adjúntala  3) Responde a tu tuit con el enlace de abajo`,
        { inline_keyboard: [[{ text: "Publicar en X", url: intent }]] });
      await telegramText(token, chat, p.reply.text);
      state.posts.push({ personId: p.person.id, other: p.other?.id, trend: p.trend.title, at: new Date().toISOString() });
    }
    state.posts = state.posts.filter(x => Date.now() - Date.parse(x.at) < 60 * 864e5);
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n");
    log(`· Enviado a Telegram y guardado en bot/state.json`);
  }
}

// Resumen legible en la página de la ejecución de GitHub Actions
function writeSummary(trends, proposals, discarded) {
  const f = process.env.GITHUB_STEP_SUMMARY;
  if (!f) return;
  const img = id => `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY}/bot-preview/${id}.png`;
  let md = `## PeoplePick · ${ACTIVE ? "modo activo" : "simulación"}\n\n${trends.length} tendencias revisadas · ${proposals.length} propuestas · ${discarded.length} descartadas\n\n`;
  for (const p of proposals) {
    md += `### ${p.demo ? "[DEMO] " : ""}${p.person.name}\n\n![tarjeta](${img(p.person.id)})\n\n**Tuit:** ${p.tweet.text}\n\n**Respuesta:** ${p.reply.text}\n\n`;
  }
  if (discarded.length) md += `### Descartadas\n\n${discarded.map(d => `- **${d.person}** · «${d.trend}» → ${d.reason}`).join("\n")}\n\n`;
  md += `### Tendencias revisadas\n\n${trends.map(t => `- ${t.title}${t.traffic ? ` (${t.traffic})` : ""}`).join("\n")}\n`;
  writeFileSync(f, md, { flag: "a" });
}

// El chat al que escribir: el de la primera persona que mandó /start al bot (se guarda en state.json)
async function discoverChat(token) {
  const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
  const j = await r.json().catch(() => ({}));
  const m = (j.result || []).map(u => u.message).find(m => m?.chat?.type === "private");
  return m?.chat?.id || null;
}

async function telegramPhoto(token, chat, png, caption, markup) {
  const fd = new FormData();
  fd.append("chat_id", chat);
  fd.append("caption", caption.slice(0, 1024));
  if (markup) fd.append("reply_markup", JSON.stringify(markup));
  fd.append("photo", new Blob([png], { type: "image/png" }), "peoplepick.png");
  const r = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: "POST", body: fd });
  if (!r.ok) throw new Error(`Telegram sendPhoto ${r.status}: ${await r.text()}`);
}
async function telegramText(token, chat, text) {
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }) });
  if (!r.ok) throw new Error(`Telegram sendMessage ${r.status}: ${await r.text()}`);
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function previewHtml(trends, proposals, discarded) {
  const when = new Date().toLocaleString("es-ES", { timeZone: "Europe/Madrid" });
  const card = p => `
  <article class="p">
    <img src="data:image/png;base64,${p.png.toString("base64")}" alt="Tarjeta de ${esc(p.person.name)}">
    <div class="t"><span class="lbl">Tuit principal · ${[...p.tweet.text].length}/280</span><p>${esc(p.tweet.text)}</p></div>
    <div class="t r"><span class="lbl">Respuesta (unos minutos después)</span><p>${esc(p.reply.text)}</p></div>
    <p class="meta">Tendencia «${esc(p.trend.title)}» ${p.trend.traffic ? `· ${esc(p.trend.traffic)} búsquedas` : ""} · cruce por ${p.how} · ${catEs(p.person.category)}${p.trend.news[0] ? ` · fuente: ${esc(p.trend.news[0].source)}` : ""}</p>
  </article>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PeoplePick bot · previsualización</title>
<style>
body{margin:0;background:#f6f7fb;color:#09090b;font:15px/1.5 Inter,system-ui,sans-serif;padding:24px 16px 64px}
main{max-width:760px;margin:0 auto}
h1{font-size:26px;margin:0 0 4px;letter-spacing:-.5px} .sub{color:#64748b;margin:0 0 24px}
.p{background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:16px;margin-bottom:20px}
.p img{width:100%;border-radius:12px;border:1px solid #e2e8f0;display:block}
.t{margin-top:14px;padding:12px 14px;border-radius:12px;background:#f8fafc} .t p{margin:4px 0 0;white-space:pre-wrap}
.t.r{background:#eff6ff} .lbl{font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.06em}
.meta{font-size:12px;color:#94a3b8;margin:10px 2px 0}
h2{font-size:17px;margin:32px 0 10px} ul{padding-left:18px;color:#475569} li{margin:4px 0}
.empty{background:#fff;border:1px dashed #cbd5e1;border-radius:14px;padding:20px;color:#64748b}
</style></head><body><main>
<h1>Previsualización del bot</h1>
<p class="sub">${esc(when)} · modo ${ACTIVE ? "activo" : "simulación"} · ${trends.length} tendencias revisadas</p>
${proposals.length ? proposals.map(card).join("") : `<p class="empty">Ninguna tendencia de ahora mismo coincide con alguien de la base y pasa los filtros.</p>`}
<h2>Descartadas (${discarded.length})</h2>
${discarded.length ? `<ul>${discarded.map(d => `<li><b>${esc(d.person)}</b> · «${esc(d.trend)}» → ${esc(d.reason)}</li>`).join("")}</ul>` : `<p class="sub">Ninguna.</p>`}
<h2>Tendencias sin nadie de la base</h2>
<ul>${trends.filter(t => !matchTrend(t, buildIndex(people))).map(t => `<li>${esc(t.title)}</li>`).join("")}</ul>
</main></body></html>`;
}

main().catch(e => { console.error("✗", e.message); process.exit(1); });
