// Vídeos verticales (1080×1920, 30 fps) hechos con los elementos de la web:
// la tarjeta de lista, sus filas, el puesto y las flechas verde/roja.
// Cada fotograma se dibuja con satori + resvg y ffmpeg lo convierte en MP4.
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { spawn } from "node:child_process";
import { FONTS, flagDataUri, initials } from "../card.js";
import { catLabel, countryName, fineCat, ALL } from "../../src/ranking.js";

export const W = 1080, H = 1920, FPS = 60;   // 60 fps: movimiento más limpio
const BLUE = "#2563eb", INK = "#09090b", MUTED = "#64748b", LINE = "#eef2f7", UP = "#16a34a", DOWN = "#dc2626";
const MEDAL = { 1: "#f59e0b", 2: "#94a3b8", 3: "#c2763b" };

// ── utilidades de animación ──────────────────────────────────────────────────
const clamp = x => Math.max(0, Math.min(1, x));
const prog = (t, a, b) => clamp((t - a) / (b - a));                       // 0→1 entre a y b (segundos)
const easeOut = x => 1 - Math.pow(1 - x, 3);
const smooth = x => x * x * x * (x * (x * 6 - 15) + 10);          // arranque y frenada suaves, sin rebote
const easeInOut = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const back = x => { const c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const lerp = (a, b, x) => a + (b - a) * x;

const h = (type, style, children) => ({ type, props: { style: { display: "flex", ...style }, children } });
const clean = n => n.replace(/\s*\(.*?\)/g, "");

// ── piezas ───────────────────────────────────────────────────────────────────
function avatar(person, photo, size) {
  return photo
    ? { type: "img", props: { src: photo.dataUri, width: size, height: size, style: { width: size, height: size, borderRadius: size / 2, objectFit: "cover" } } }
    : h("div", { width: size, height: size, borderRadius: size / 2, background: "#dbeafe", color: "#1d4ed8", alignItems: "center", justifyContent: "center", fontSize: size * 0.34, fontWeight: 800 }, initials(clean(person.name)));
}

function rankBadge(rank) {
  const c = MEDAL[rank];
  return c
    ? h("div", { width: 64, height: 64, borderRadius: 32, background: c, color: "#fff", alignItems: "center", justifyContent: "center", fontSize: 32, fontWeight: 800 }, String(rank))
    : h("div", { width: 64, justifyContent: "center", fontSize: 32, fontWeight: 700, color: "#94a3b8" }, String(rank).padStart(2, "0"));
}

function arrow(dir, size, color) {
  // chevron, como en la web
  const d = dir === "up" ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6";
  return { type: "svg", props: { width: size, height: size, viewBox: "0 0 24 24", children: [{ type: "path", props: { d, fill: "none", stroke: color, "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round" } }] } };
}

const ROW_H = 164;
function row(person, photo, rank, { mark = null, markAmt = 0, glow = 0, compact = false } = {}) {
  const rh = compact ? 132 : ROW_H, av = compact ? 92 : 116;
  const flag = flagDataUri(person.country);
  // fondo opaco (las filas se cruzan al adelantar): del blanco al verde o rojo suave
  const mix = (c, a) => `rgb(${c.map(v => Math.round(255 + (v - 255) * a)).join(",")})`;
  const tint = mark === "up" ? mix([236, 253, 243], glow) : mark === "down" ? mix([254, 242, 242], glow) : "#ffffff";
  const markColor = mark === "up" ? UP : DOWN;
  return h("div", { width: "100%", height: rh, alignItems: "center", padding: "0 28px", background: tint, borderBottom: `2px solid ${LINE}` }, [
    rankBadge(rank),
    h("div", { marginLeft: 24, marginRight: 24 }, [avatar(person, photo, av)]),
    h("div", { flexDirection: "column", flex: 1, minWidth: 0 }, [
      h("div", { fontSize: clean(person.name).length > 17 ? 38 : 46, fontWeight: 800, color: INK, letterSpacing: -1, lineHeight: 1.1 }, clean(person.name)),
      h("div", { marginTop: 10, alignItems: "center", gap: 10, fontSize: 27, fontWeight: 500, color: "#6b7280" }, [
        h("div", {}, catLabel(fineCat(person))),
        h("div", { opacity: .35 }, "·"),
        ...(flag ? [{ type: "img", props: { src: flag, width: 33, height: 22, style: { borderRadius: 3 } } }] : []),
        h("div", {}, countryName(person.country)),
      ]),
    ]),
    h("div", { width: 76, height: 76, borderRadius: 22, alignItems: "center", justifyContent: "center",
      border: `3px solid ${mark ? markColor : "#e2e8f0"}`, background: mark ? (mark === "up" ? "#f0fdf4" : "#fef2f2") : "#fff",
      opacity: mark ? 0.35 + 0.65 * markAmt : 1 }, [arrow(mark || "up", 44, mark ? markColor : "#cbd5e1")]),
  ]);
}

const brand = () => h("div", { alignItems: "center", gap: 16 }, [
  h("div", { width: 24, height: 24, borderRadius: 12, background: BLUE }),
  h("div", { fontSize: 46, fontWeight: 800, letterSpacing: -1, color: INK }, "PeoplePick"),
]);

const filterPill = text => h("div", { alignItems: "center", gap: 10, padding: "14px 26px", borderRadius: 999, background: "#eff6ff", color: "#1d4ed8", fontSize: 28, fontWeight: 700 }, text);

const fit = text => Math.min(96, Math.floor(880 / (0.56 * Math.max(8, text.length))));
function headline(lines, t, start = 0) {
  const big = Math.min(...lines.filter(l => !l.size).map(l => fit(l.text)));   // mismo cuerpo en todas las líneas grandes
  return h("div", { flexDirection: "column" }, lines.map((l, i) => {
    const x = easeOut(prog(t, start + i * 0.12, start + i * 0.12 + 0.55));
    return h("div", { opacity: x, transform: `translateY(${Math.round((1 - x) * 40)}px)`, fontSize: l.size || big, fontWeight: l.weight || 900,
      color: l.color || INK, letterSpacing: l.size && l.size < 60 ? -0.5 : -3, lineHeight: 1.06, marginTop: l.gap || 0 }, l.text);
  }));
}

// La cabecera y la llamada a votar comparten hueco: así nada cae bajo los textos de TikTok.
function topSlot(lines, path, t, ctaAt, height = 330) {
  const out = easeInOut(prog(t, ctaAt - 0.35, ctaAt));
  return h("div", { position: "relative", width: "100%", height, marginTop: 44 }, [
    h("div", { position: "absolute", left: 0, top: 0, opacity: 1 - out, transform: `translateY(${-out * 30}px)` }, [headline(lines, t, 0.05)]),
    h("div", { position: "absolute", left: 0, top: 40 }, [cta(path, t, ctaAt)]),
  ]);
}

function cta(path, t, start) {
  const x = easeOut(prog(t, start, start + 0.7));
  return h("div", { flexDirection: "column", alignItems: "flex-start", opacity: x, transform: `translateY(${Math.round((1 - x) * 40)}px)` }, [
    h("div", { fontSize: 88, fontWeight: 900, color: INK, letterSpacing: -3 }, "¿Quieres cambiarlo?"),
    h("div", { marginTop: 22, alignItems: "center", gap: 18, padding: "24px 38px", borderRadius: 999, background: BLUE, color: "#fff", fontSize: 40, fontWeight: 800 }, [
      h("div", {}, "Vota ya"), h("div", { opacity: .55 }, "·"), h("div", { fontWeight: 600 }, `peoplepick.app${path}`)]),
  ]);
}

function card(niche, country, rowsEls, height, label) {
  const where = label || (country === ALL ? "Todo el mundo" : countryName(country));
  // La cabecera se pinta encima de las filas (sin recortes extra, que con resvg son lentos):
  // lo que asoma por arriba al desplazar la lista queda tapado y el borde redondeado recorta el resto.
  const HEAD = 124;
  return h("div", { position: "relative", flexDirection: "column", width: "100%", background: "#fff", borderRadius: 40, border: "2px solid #e5e9f0", overflow: "hidden", height: HEAD + height }, [
    h("div", { position: "absolute", left: 0, top: HEAD, width: "100%", height }, rowsEls),
    h("div", { position: "absolute", left: 0, top: 0, width: "100%", height: HEAD, alignItems: "center", padding: "0 34px", gap: 14, background: "#fff", borderBottom: `2px solid ${LINE}` }, [filterPill(catLabel(niche)), filterPill(where)]),
  ]);
}

function frame(children) {
  // Zona segura de TikTok: arriba ~200 px, abajo ~380 px y la columna derecha de botones.
  return h("div", { width: W, height: H, background: "#f6f7fb", flexDirection: "column", fontFamily: "Inter", padding: "170px 130px 0 56px" }, children);
}

// ── escenas ──────────────────────────────────────────────────────────────────
/**
 * Adelantamiento. ev = { niche, country, path, before:[ids], after:[ids], mover, passed, people:{id:person} }
 * Las filas se mueven de su puesto anterior al nuevo.
 */
export function overtakeScene(ev, photos) {
  const P = ev.people, mover = P[ev.mover], passed = P[ev.passed];
  const firstRank = ev.firstRank || 1;
  const leader = ev.after.indexOf(ev.mover) + firstRank === 1;
  const lines = leader
    ? [{ text: "Última hora en PeoplePick", size: 34, weight: 700, color: BLUE },
       { text: `${clean(passed.name)}`, gap: 18 }, { text: "ya no es el nº1" }]
    : [{ text: "Última hora en PeoplePick", size: 34, weight: 700, color: BLUE },
       { text: `${clean(mover.name)}`, gap: 18 }, { text: `adelanta a ${clean(passed.name)}` }];
  const ids = ev.before;
  const duration = 9.5;
  const draw = t => {
    const swap = smooth(prog(t, 2.2, 3.6));
    const rowsEls = ids.map((id, i) => {
      const from = i, to = ev.after.indexOf(id);
      const y = Math.round(lerp(from, to, swap) * ROW_H);
      const appear = easeOut(prog(t, 0.5 + i * 0.08, 1.0 + i * 0.08));
      const isMover = id === ev.mover, isPassed = id === ev.passed;
      const rank = (swap < 0.5 ? from : to) + firstRank;
      const mark = isMover ? "up" : isPassed && swap > 0.5 ? "down" : null;
      const markAmt = isMover ? prog(t, 1.5, 1.9) : prog(t, 3.0, 3.4);
      return h("div", { position: "absolute", left: 0, top: y, width: "100%", opacity: appear,
        transform: `translateX(${Math.round((1 - appear) * 60)}px)` },
        [row(P[id], photos[id], rank, { mark, markAmt, glow: isMover ? prog(t, 1.5, 1.9) : isPassed ? prog(t, 3.0, 3.4) : 0 })]);
    });
    // la fila que sube, encima de las demás
    const moverIdx = ids.indexOf(ev.mover);
    const ordered = [...rowsEls.filter((_, i) => ids[i] !== ev.mover), rowsEls[moverIdx]];
    return frame([
      brand(),
      topSlot(lines, ev.path, t, 5.4),
      h("div", { marginTop: 20 }, [card(ev.niche, ev.country, ordered.filter(Boolean), ids.length * ROW_H)]),
    ]);
  };
  return { duration, draw };
}

/** Top 5 que aparece del 5 al 1. ev = { niche, country, path, ids:[top5], people, title } */
export function topScene(ev, photos) {
  const P = ev.people;
  const lines = [{ text: ev.kicker, size: 34, weight: 700, color: BLUE }, ...ev.title.map((text, i) => ({ text, gap: i ? 0 : 18 }))];
  const duration = 10.5;
  const draw = t => {
    const rowsEls = ev.ids.map((id, i) => {
      const order = ev.ids.length - 1 - i;                    // el 5 aparece primero
      const s = 1.3 + order * 0.85;
      const x = prog(t, s, s + 0.5);
      const pop = easeOut(x);
      const isFirst = i === 0;
      return h("div", { position: "absolute", left: 0, top: i * ROW_H, width: "100%", opacity: easeOut(x),
        transform: `translateY(${Math.round((1 - pop) * 40)}px)` },
        [row(P[id], photos[id], i + 1, { mark: isFirst ? "up" : null, markAmt: prog(t, s + 0.4, s + 0.8), glow: isFirst ? prog(t, s + 0.4, s + 0.8) : 0 })]);
    });
    return frame([
      brand(),
      topSlot(lines, ev.path, t, 6.9),
      h("div", { marginTop: 20 }, [card(ev.niche, ev.country, rowsEls, ev.ids.length * ROW_H)]),
    ]);
  };
  return { duration, draw };
}

/** Cara a cara: dos rivales pegados. Primero la pregunta, luego los puestos. ev = { niche, country, path, a, b, ranks, people } (a va delante) */
export function duelScene(ev, photos) {
  const P = ev.people, A = P[ev.a], B = P[ev.b];
  const lines = [{ text: "Cara a cara en PeoplePick", size: 34, weight: 700, color: BLUE }, { text: "¿Quién va", gap: 18 }, { text: "por delante?" }];
  const duration = 9.5, revealAt = 3.4;
  const where = ev.country === ALL ? "en el mundo" : `en ${countryName(ev.country)}`;
  const side = (p, i, t) => {
    const x = easeOut(prog(t, 0.5 + i * 0.15, 1.1 + i * 0.15));
    const r = smooth(prog(t, revealAt + i * 0.25, revealAt + 0.6 + i * 0.25));
    const win = i === 0;
    const ring = win ? `rgba(22,163,74,${r})` : "rgba(0,0,0,0)";
    const flag = flagDataUri(p.country);
    return h("div", { flexDirection: "column", alignItems: "center", width: 400, opacity: x, transform: `translateY(${Math.round((1 - x) * 40)}px)` }, [
      h("div", { width: 312, height: 312, borderRadius: 156, alignItems: "center", justifyContent: "center", border: `8px solid ${ring}` }, [avatar(p, photos[p.id], 280)]),
      h("div", { marginTop: 26, fontSize: clean(p.name).length > 14 ? 40 : 48, fontWeight: 800, letterSpacing: -1.5, textAlign: "center", justifyContent: "center", lineHeight: 1.08 }, clean(p.name)),
      h("div", { marginTop: 12, alignItems: "center", gap: 10, fontSize: 27, color: "#6b7280", fontWeight: 500 }, [
        ...(flag ? [{ type: "img", props: { src: flag, width: 33, height: 22, style: { borderRadius: 3 } } }] : []), h("div", {}, countryName(p.country))]),
      h("div", { marginTop: 26, alignItems: "center", gap: 18, opacity: r, transform: `translateY(${Math.round((1 - r) * 24)}px)` }, [
        h("div", { fontSize: 110, fontWeight: 900, letterSpacing: -4, lineHeight: 1, color: MEDAL[ev.ranks[p.id]] || INK }, `${ev.ranks[p.id]}º`),
        ...(win ? [h("div", { width: 72, height: 72, borderRadius: 22, border: `3px solid ${UP}`, background: "#f0fdf4", alignItems: "center", justifyContent: "center" }, [arrow("up", 42, UP)])] : []),
      ]),
    ]);
  };
  const draw = t => {
    const foot = smooth(prog(t, revealAt + 0.8, revealAt + 1.4));
    return frame([
      brand(),
      topSlot(lines, ev.path, t, 6.2),
      h("div", { marginTop: 20, flexDirection: "column", width: "100%", background: "#fff", borderRadius: 40, border: "2px solid #e5e9f0", overflow: "hidden" }, [
        h("div", { padding: "28px 34px", gap: 14, borderBottom: `2px solid ${LINE}` }, [filterPill(catLabel(ev.niche)), filterPill(ev.country === ALL ? "Todo el mundo" : countryName(ev.country))]),
        h("div", { padding: "44px 20px 40px", justifyContent: "space-around", alignItems: "flex-start" }, [side(A, 0, t), side(B, 1, t)]),
        h("div", { height: 92, alignItems: "center", justifyContent: "center", borderTop: `2px solid ${LINE}`, fontSize: 32, fontWeight: 700, color: MUTED, opacity: foot }, `Les separan muy pocos votos ${where}`),
      ]),
    ]);
  };
  return { duration, draw };
}

/** ¿En qué puesto está? La lista baja hasta su fila. ev = { niche, country, path, ids:[lista entera], target, people } */
export function whereScene(ev, photos) {
  const P = ev.people, idx = ev.ids.indexOf(ev.target), T = P[ev.target];
  const lines = [{ text: "Ranking de PeoplePick", size: 34, weight: 700, color: BLUE }, { text: "¿En qué puesto", gap: 18 }, { text: `está ${clean(T.name)}?` }];
  const VIEW = 5, duration = 10;
  const endOffset = Math.max(0, Math.min(idx - 2, ev.ids.length - VIEW)) * ROW_H;
  const draw = t => {
    const sc = smooth(prog(t, 2.0, 4.4));
    const off = Math.round(endOffset * sc);
    const hl = prog(t, 4.6, 5.1);
    const rowsEls = [];
    ev.ids.forEach((id, i) => {
      const y = i * ROW_H - off;
      if (y < -ROW_H || y > VIEW * ROW_H) return;
      const appear = easeOut(prog(t, 0.5 + Math.min(i, 5) * 0.08, 1.0 + Math.min(i, 5) * 0.08));
      const me = id === ev.target;
      rowsEls.push(h("div", { position: "absolute", left: 0, top: y, width: "100%", opacity: appear, transform: `translateX(${Math.round((1 - appear) * 60)}px)` },
        [row(P[id], photos[id], i + 1, me ? { mark: "up", markAmt: hl, glow: hl } : {})]));
    });
    return frame([
      brand(),
      topSlot(lines, ev.path, t, 6.8),
      h("div", { marginTop: 20 }, [card(ev.niche, ev.country, rowsEls, VIEW * ROW_H)]),
    ]);
  };
  return { duration, draw };
}

/** España contra el mundo: top 3 del mismo nicho en España y en el mundo. ev = { niche, path, spain:[ids], world:[ids], people } */
export function spainWorldScene(ev, photos) {
  const P = ev.people;
  const lines = [{ text: `${catLabel(ev.niche)} · Ranking de PeoplePick`, size: 34, weight: 700, color: BLUE }, { text: "España", gap: 14 }, { text: "contra el mundo" }];
  const duration = 10;
  const block = (ids, label, country, start, t) => {
    const rowsEls = ids.map((id, i) => {
      const x = easeOut(prog(t, start + i * 0.3, start + 0.5 + i * 0.3));
      return h("div", { position: "absolute", left: 0, top: i * 132, width: "100%", opacity: x, transform: `translateX(${Math.round((1 - x) * 60)}px)` },
        [row(P[id], photos[id], i + 1, { compact: true, ...(i === 0 ? { mark: "up", markAmt: prog(t, start + 0.4, start + 0.8), glow: prog(t, start + 0.4, start + 0.8) } : {}) })]);
    });
    return card(ev.niche, country, rowsEls, ids.length * 132, label);
  };
  const draw = t => frame([
    brand(),
    topSlot(lines, ev.path, t, 6.8, 300),
    h("div", { marginTop: 10 }, [block(ev.spain, "España", "Spain", 1.0, t)]),
    h("div", { marginTop: 22 }, [block(ev.world, "Todo el mundo", ALL, 2.6, t)]),
  ]);
  return { duration, draw };
}

// ── render ───────────────────────────────────────────────────────────────────
export async function renderFrame(scene, t) {
  const svg = await satori(scene.draw(t), { width: W, height: H, fonts: FONTS });
  return new Resvg(svg, { fitTo: { mode: "width", value: W }, background: "#f6f7fb" }).render();
}

/** Graba la escena en MP4 (H.264 + pista de audio muda, que TikTok espera). */
export async function renderVideo(scene, outPath, { fps = FPS } = {}) {
  const n = Math.round(scene.duration * fps);
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error",
    "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "-",
    "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
    "-shortest", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", outPath], { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((res, rej) => ff.on("close", c => c === 0 ? res() : rej(new Error(`ffmpeg salió con ${c}`))));
  for (let i = 0; i < n; i++) {
    const img = await renderFrame(scene, i / fps);
    if (!ff.stdin.write(Buffer.from(img.pixels))) await new Promise(r => ff.stdin.once("drain", r));
  }
  ff.stdin.end();
  await done;
  return n;
}
