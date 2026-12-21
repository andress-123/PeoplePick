// Tuits de mención directa: «@famoso, vas Nº en PeoplePick; pide el voto y sube».
// Solo texto. Llegan a Telegram con un botón «Publicar en X» que abre el tuit ya escrito; publicas tú.
//   node bot/menciones.js              → simulación: los imprime
//   BOT_MODE=activo node bot/menciones.js → los manda a Telegram
// Elige a quien puede subir de verdad: de los 150 más conocidos, puesto 2–8 de su categoría, muy cerca del de arriba,
// con cuenta de X conocida, sin política y sin repetir persona en 21 días. 5 al día.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { withVotes, mergeSeed, rankPeople, fineCat, catLabel, ALL } from "../src/ranking.js";
import { isPolitical } from "./tiktok/plan.js";
import { fetchCounts } from "./lib.js";

const ROOT = new URL("../", import.meta.url);
const read = (f, d) => { const u = new URL(f, ROOT); return existsSync(u) ? JSON.parse(readFileSync(u, "utf8")) : d; };
const STATE = new URL("bot/state.json", ROOT);
const state = read("bot/state.json", { posts: [] });
state.mentions ||= [];
const HANDLES = read("data/x-handles.json", {});
const SITE = (process.env.SITE_URL || "https://peoplepick.app").replace(/\/$/, "");
const N = Number(process.env.MENTIONS_PER_DAY || 5);
const ACTIVE = (process.env.BOT_MODE || "simulacion") === "activo";
const clean = n => n.replace(/\s*\(.*?\)/g, "");

let counts = {};
try { counts = await fetchCounts(); } catch {}
const people = withVotes(read("data/people.json", []), mergeSeed(read("data/seed.json", {}), read("data/seed-drift.json", {})), counts);

// Solo gente muy conocida: los 150 primeros del ranking general (así las cuentas de X son las buenas
// y la mención tiene sentido para el público de aquí)
const FAMOUS = new Set(rankPeople(people, { cat: ALL, country: ALL }).slice(0, 150).map(p => p.id));
const recent = new Set(state.mentions.filter(m => Date.now() - Date.parse(m.at) < 21 * 864e5).map(m => m.id));
const cands = [];
const cats = [...new Set(people.map(fineCat))];
for (const cat of cats) {
  for (const country of ["Spain", ALL]) {
    const list = rankPeople(people, { cat, country });
    for (let i = 1; i < Math.min(8, list.length); i++) {
      const p = list[i], above = list[i - 1];
      if (!HANDLES[p.id] || !FAMOUS.has(p.id) || recent.has(p.id) || isPolitical(p) || (country === ALL && p.country === "Spain")) continue;
      if (country === "Spain" && p.country !== "Spain") continue;
      const gap = (above.votes - p.votes) / Math.max(1, above.votes);
      cands.push({ p, above, rank: p.rank, cat, country, gap, score: gap + i * 0.004 });
    }
  }
}
// los más ajustados primero, una persona una sola vez y como mucho 2 por categoría
const picks = [], perCat = {}, seen = new Set();
for (const c of cands.sort((a, b) => a.score - b.score)) {
  if (picks.length >= N || seen.has(c.p.id) || (perCat[c.cat] || 0) >= 2) continue;
  seen.add(c.p.id); perCat[c.cat] = (perCat[c.cat] || 0) + 1; picks.push(c);
}

const day = Math.floor(Date.now() / 864e5);
const TEMPLATES = [
  (h, c, where, a, url) => `@${h} vas ${c.rank}º en ${catLabel(c.cat)}${where} en PeoplePick, a muy poco de ${a}. Si le pides a tu gente que te vote, te pones por delante hoy mismo 👀 ${url}`,
  (h, c, where, a, url) => `@${h} estás a un puñado de votos de pasar a ${a} y subir al ${c.rank - 1}º de ${catLabel(c.cat)}${where} en PeoplePick. ¿Pides el voto a tus fans? ${url}`,
  (h, c, where, a, url) => `@${h} ${c.rank}º de ${catLabel(c.cat)}${where} en el ranking que vota la gente. ${a} va justo por delante… Con un empujón de tus seguidores, cambia hoy ⬆️ ${url}`,
  (h, c, where, a, url) => `Ojo @${h}: ${a} te saca muy poco en PeoplePick (${c.rank}º de ${catLabel(c.cat)}${where}). Un mensaje a tu gente y te pones por delante ${url}`,
];
const tweets = picks.map((c, i) => {
  const where = c.country === "Spain" ? " en España" : "";
  const url = `${SITE}/p/${c.p.id}`;
  return { id: c.p.id, text: TEMPLATES[(day + i) % TEMPLATES.length](HANDLES[c.p.id], c, where, clean(c.above.name), url) };
});

for (const t of tweets) console.log(`· ${t.text}\n`);
if (!ACTIVE || !tweets.length) process.exit(0);

const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID || state.chatId;
if (!token || !chat) { console.log("· Falta TELEGRAM_BOT_TOKEN o el chat"); process.exit(0); }
const send = body => fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ chat_id: chat, disable_web_page_preview: true, ...body }) }).then(r => { if (!r.ok) throw new Error(`Telegram ${r.status}`); });
await send({ text: `📣 ${tweets.length} menciones para hoy. Pulsa «Publicar en X» en cada una, revisa y publica. Déjales un rato entre una y otra.` });
for (const t of tweets) {
  await send({ text: t.text, reply_markup: { inline_keyboard: [[{ text: "Publicar en X", url: `https://x.com/intent/post?text=${encodeURIComponent(t.text)}` }]] } });
  state.mentions.push({ id: t.id, at: new Date().toISOString() });
}
state.mentions = state.mentions.filter(m => Date.now() - Date.parse(m.at) < 60 * 864e5);
writeFileSync(STATE, JSON.stringify(state, null, 2) + "\n");
console.log(`✓ ${tweets.length} menciones enviadas a Telegram`);
