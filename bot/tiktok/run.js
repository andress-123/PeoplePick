// Agente creador de TikTok: vídeos verticales hechos con los elementos de la web.
//
//   node bot/tiktok/run.js            → busca noticias reales (adelantamientos); si a la hora de cierre
//                                       no ha salido nada hoy, hace un top 5 de un nicho
//   node bot/tiktok/run.js --demo     → vídeos de muestra para revisar el diseño (nunca se publican)
//   TIKTOK_MODE=simulacion | borrador | activo
//     simulacion: solo genera los vídeos (por defecto)
//     borrador:   además los manda a tu bandeja de TikTok, y los publicas tú desde la app
//     activo:     además los publica directamente
//
// Reglas: nada de política, sin cifras de votos, sin repetir personas ni nichos seguidos, 5 formatos al día por franjas.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { withVotes, mergeSeed, rankPeople, pathForFilters, countryName, ALL } from "../../src/ranking.js";
import { fetchCounts } from "../lib.js";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { fetchPhoto, FONTS } from "../card.js";
import { planToday, overtakeCaption, captionFor, TOP_NOUN, pickDuel, pickWhere, pickSpainWorld, duelCaption, whereCaption, spainWorldCaption } from "./plan.js";
import { snapshot, findOvertakes, bootstrapOvertake } from "./events.js";
import { overtakeScene, topScene, duelScene, whereScene, spainWorldScene, renderVideo, renderFrame } from "./video.js";
import { postVideo } from "./zernio.js";

const ROOT = new URL("../../", import.meta.url);
const OUT = new URL("bot/out/tiktok/", ROOT);
const STATE = new URL("bot/tiktok-state.json", ROOT);
const MODE = (process.env.TIKTOK_MODE || "simulacion").toLowerCase();
const DEMO = process.argv.includes("--demo");
const SITE = (process.env.SITE_URL || "https://peoplepick.app").replace(/^https?:\/\//, "");
const MAX_PER_DAY = Number(process.env.TIKTOK_MAX_PER_DAY || 6);
// Franjas (hora de Madrid desde la que vale cada formato). Cada pasada hace la primera franja pendiente.
const SLOTS = [
  { from: 9, kind: "duelo" },
  { from: 12, kind: "adelantamiento" },
  { from: 15, kind: "puesto" },
  { from: 18, kind: "top" },
  { from: 21, kind: "espana-mundo" },
];

const people = JSON.parse(readFileSync(new URL("data/people.json", ROOT), "utf8"));
const DRIFT = new URL("data/seed-drift.json", ROOT);
const drift = existsSync(DRIFT) ? JSON.parse(readFileSync(DRIFT, "utf8")) : {};
const seed = mergeSeed(JSON.parse(readFileSync(new URL("data/seed.json", ROOT), "utf8")), drift);
// Arranque: mientras no haya tráfico, el bot provoca un adelantamiento al día en la base de arranque
// (TIKTOK_BOOTSTRAP=false lo apaga cuando haya votos reales suficientes).
const BOOTSTRAP = (process.env.TIKTOK_BOOTSTRAP || "true") !== "false";
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { posts: [] };
state.posts ||= [];

const madrid = () => {
  const d = new Date();
  return { date: d.toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" }), hour: Number(d.toLocaleString("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", hour12: false })) };
};
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Comprueba que satori sabe dibujar la foto (algunas miniaturas vienen en formatos que no lee);
// si no, se usan las iniciales.
async function usable(photo) {
  if (!photo) return null;
  try {
    const svg = await satori({ type: "img", props: { src: photo.dataUri, width: 64, height: 64 } }, { width: 64, height: 64, fonts: FONTS });
    new Resvg(svg).render();
    return photo;
  } catch { return null; }
}

async function photosFor(ids, byId) {
  const photos = {};
  for (const id of ids) {
    photos[id] = await usable(await fetchPhoto(byId[id]).catch(() => null));
    if (!photos[id]) console.log(`· Sin foto utilizable para ${id}: van sus iniciales`);
  }
  return photos;
}

// ── piezas ───────────────────────────────────────────────────────────────────
async function overtakePiece(ev, ranked, byId) {
  ev.path = pathForFilters({ cat: ev.niche, country: ev.country });
  ev.people = byId;
  const photos = await photosFor(ev.before, byId);
  return { kind: "adelantamiento", niche: ev.niche, scene: overtakeScene(ev, photos), caption: overtakeCaption(ev, ranked, SITE),
    people: [ev.mover, ev.passed], key: `${ev.key}|${ev.mover}>${ev.passed}`, label: `${byId[ev.mover].name} → ${byId[ev.passed].name} (${ev.key})` };
}

async function topPiece(niche, country, ranked, byId) {
  const ids = rankPeople(ranked, { cat: niche, country }).slice(0, 5).map(p => p.id);
  const path = pathForFilters({ cat: niche, country });
  const photos = await photosFor(ids, byId);
  const plan = { format: "top", niche, country, people: ids.map(id => byId[id]), path };
  const ev = { niche, country, path, ids, people: byId, kicker: "Ranking de PeoplePick",
    title: [`Top 5 ${TOP_NOUN[niche] || "del ranking"}`, country === ALL ? "del mundo" : `de ${countryName(country)}`] };
  return { kind: "top", niche, scene: topScene(ev, photos), caption: captionFor(plan, SITE), people: ids, key: `top|${niche}|${country}`, label: `Top 5 ${niche}` };
}

async function duelPiece(d, ranked, byId) {
  d.path = pathForFilters({ cat: d.niche, country: d.country });
  const photos = await photosFor([d.a, d.b], byId);
  return { kind: "duelo", niche: d.niche, scene: duelScene({ ...d, people: byId }, photos), caption: duelCaption(d, byId, SITE),
    people: [d.a, d.b], key: `duelo|${d.niche}|${d.a}|${d.b}`, label: `Cara a cara ${byId[d.a].name} · ${byId[d.b].name}` };
}
async function wherePiece(w, ranked, byId) {
  w.path = pathForFilters({ cat: w.niche, country: w.country });
  const i = w.ids.indexOf(w.target);
  const photos = await photosFor(w.ids.slice(0, Math.min(w.ids.length, i + 4)), byId);
  return { kind: "puesto", niche: w.niche, scene: whereScene({ ...w, people: byId }, photos), caption: whereCaption(w, byId, SITE),
    people: [w.target], key: `puesto|${w.niche}|${w.target}`, label: `¿En qué puesto está ${byId[w.target].name}?` };
}
async function spainWorldPiece(x, ranked, byId) {
  x.path = pathForFilters({ cat: x.niche, country: ALL });
  const photos = await photosFor([...x.spain, ...x.world], byId);
  return { kind: "espana-mundo", niche: x.niche, scene: spainWorldScene({ ...x, people: byId }, photos), caption: spainWorldCaption(x, byId, SITE),
    people: [...x.spain, ...x.world], key: `espana-mundo|${x.niche}`, label: `España contra el mundo · ${x.niche}` };
}

async function writePiece(piece, name) {
  const dir = new URL(`${name}/`, OUT);
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  await renderVideo(piece.scene, new URL("video.mp4", dir).pathname);
  // fotogramas fijos, solo para revisar el diseño
  for (const [i, t] of [1.2, 4.6, piece.scene.duration - 0.5].entries())
    writeFileSync(new URL(`fotograma-${i + 1}.png`, dir), (await renderFrame(piece.scene, t)).asPng());
  writeFileSync(new URL("descripcion.txt", dir), piece.caption + "\n");
  console.log(`✓ ${name} · ${piece.label} · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return { name, ...piece, dir };
}

function previewHtml(items) {
  const card = it => `<section><h2>${esc(it.name)} · ${esc(it.label)}</h2>
  <div class="row"><video src="${it.name}/video.mp4" controls playsinline loop muted></video>
  ${[1, 2, 3].map(n => `<img src="${it.name}/fotograma-${n}.png" alt="">`).join("")}</div>
  <pre>${esc(it.caption)}</pre></section>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PeoplePick · TikTok</title><style>
body{margin:0;background:#f6f7fb;font:15px/1.5 Inter,system-ui,sans-serif;color:#09090b;padding:24px 16px}
section{background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:16px;margin:0 auto 20px;max-width:1100px}
h2{font-size:17px;margin:0 0 12px}.row{display:flex;gap:10px;overflow-x:auto}.row video,.row img{height:460px;border-radius:12px;border:1px solid #e2e8f0}
pre{white-space:pre-wrap;background:#f8fafc;border-radius:12px;padding:12px;margin:12px 0 0}</style></head><body>
<h1 style="max-width:1100px;margin:0 auto 16px">Vídeos de TikTok</h1>${items.map(card).join("")}</body></html>`;
}

// ── principal ────────────────────────────────────────────────────────────────
async function main() {
  let counts = {}, real = false;
  try { counts = await fetchCounts(); real = Object.keys(counts).length > 0; }
  catch (e) { console.log(`· Sin votos reales (${e.message})`); }
  const ranked = withVotes(people, seed, counts);
  const byId = Object.fromEntries(ranked.map(p => [p.id, p]));
  const items = [];

  if (DEMO) {
    // Muestras de diseño: adelantamientos simulados y un top 5. Nunca se publican.
    const fut = rankPeople(ranked, { cat: "futbol", country: ALL }).slice(0, 5).map(p => p.id);
    const after = [...fut]; [after[0], after[1]] = [after[1], after[0]];
    items.push(await writePiece(await overtakePiece({ key: "futbol|All", niche: "futbol", country: ALL, before: fut, after, mover: after[0], passed: after[1], leader: true, firstRank: 1 }, ranked, byId), "muestra-1-adelantamiento"));
    const yt = rankPeople(ranked, { cat: "internet", country: "Spain" }).slice(0, 5).map(p => p.id);
    const after2 = [...yt]; [after2[2], after2[3]] = [after2[3], after2[2]];
    items.push(await writePiece(await overtakePiece({ key: "internet|Spain", niche: "internet", country: "Spain", before: yt, after: after2, mover: after2[2], passed: after2[3], leader: false, firstRank: 1 }, ranked, byId), "muestra-2-adelantamiento"));
    items.push(await writePiece(await topPiece("internet", "Spain", ranked, byId), "muestra-3-top"));
    const st = { posts: [] }, d0 = "2026-12-21";
    items.push(await writePiece(await duelPiece(pickDuel(ranked, d0, st), ranked, byId), "muestra-4-cara-a-cara"));
    items.push(await writePiece(await wherePiece(pickWhere(ranked, d0, st), ranked, byId), "muestra-5-puesto"));
    items.push(await writePiece(await spainWorldPiece(pickSpainWorld(ranked, d0, st), ranked, byId), "muestra-6-espana-mundo"));
    mkdirSync(OUT, { recursive: true });
    writeFileSync(new URL("index.html", OUT), previewHtml(items));
    return;
  }

  const { date, hour } = madrid();
  const today = state.posts.filter(p => p.date === date);
  let piece = null;

  // 1) Noticias reales: salen en cuanto pasan
  if (real && today.length < MAX_PER_DAY) {
    const done = new Set(state.posts.map(p => p.key));
    const ev = findOvertakes(state.snapshot, snapshot(ranked), ranked).find(e => !done.has(`${e.key}|${e.mover}>${e.passed}`));
    if (ev) piece = await overtakePiece(ev, ranked, byId);
  }
  // 2) La franja que toque y aún no se haya hecho hoy
  if (!piece && today.length < MAX_PER_DAY) {
    const doneKinds = new Set(today.map(p => p.kind));
    for (const slot of SLOTS.filter(x => hour >= x.from && !doneKinds.has(x.kind))) {
      if (slot.kind === "adelantamiento" && BOOTSTRAP) {
        const b = bootstrapOvertake(ranked, state, date);
        if (b) {
          for (const [id, v] of Object.entries(b.add)) { drift[id] = (drift[id] || 0) + v; byId[id].votes += v; }
          writeFileSync(DRIFT, JSON.stringify(drift, null, 2) + "\n");   // la web lo muestra en el próximo despliegue
          piece = await overtakePiece(b.ev, ranked, byId);
        }
      } else if (slot.kind === "top") {
        const plan = planToday(ranked, date, state, { format: "top" });
        if (plan) piece = await topPiece(plan.niche, plan.country, ranked, byId);
      } else if (slot.kind === "duelo") {
        const d = pickDuel(ranked, date, state); if (d) piece = await duelPiece(d, ranked, byId);
      } else if (slot.kind === "puesto") {
        const w = pickWhere(ranked, date, state); if (w) piece = await wherePiece(w, ranked, byId);
      } else if (slot.kind === "espana-mundo") {
        const x = pickSpainWorld(ranked, date, state); if (x) piece = await spainWorldPiece(x, ranked, byId);
      }
      if (piece) break;
    }
  }
  state.snapshot = snapshot(ranked);      // la próxima pasada compara contra esto (ya con el arranque sumado)

  if (piece) {
    const it = await writePiece(piece, `${date}-${piece.kind}`);
    items.push(it);
    if (MODE === "borrador" || MODE === "activo") {
      const avoidTracks = state.posts.slice(-8).map(p => p.track).filter(Boolean);
      const post = await postVideo({ mp4: readFileSync(new URL("video.mp4", it.dir)), caption: it.caption, draft: MODE === "borrador", avoidTracks });
      it.track = post._track?.id || null;
      it.zernioId = post._id || post.id || null;
      console.log(`✓ Enviado a TikTok (${MODE === "borrador" ? "borrador en tu bandeja" : "publicación directa"}) · ${it.zernioId || ""}`);
    }
    state.posts.push({ date, key: it.key, kind: it.kind, niche: it.niche, people: it.people, mode: MODE, zernioId: it.zernioId || null, track: it.track || null });
    state.posts = state.posts.slice(-300);
  } else {
    console.log("· Nada que publicar en esta pasada");
  }
  writeFileSync(STATE, JSON.stringify(state) + "\n");
  if (items.length) { mkdirSync(OUT, { recursive: true }); writeFileSync(new URL("index.html", OUT), previewHtml(items)); }
}

main().catch(e => { console.error("✗", e.message); process.exit(1); });
