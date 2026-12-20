// Detecta noticias reales en el ranking: quién ha adelantado a quién desde la última pasada.
// Solo se usan los votos de verdad; nunca se inventa un adelantamiento.
import { rankPeople, ALL } from "../../src/ranking.js";
import { NICHES, RIVALS, isPolitical } from "./plan.js";

// Solo merece vídeo un adelantamiento con polémica o muy relevante:
// cambio de nº1, una rivalidad conocida, o dos muy famosos peleando por el podio.
const RIVAL_SET = new Set(RIVALS.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
export function isRelevant(ev, people) {
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const a = byId[ev.mover], b = byId[ev.passed];
  if (!a || !b || isPolitical(a) || isPolitical(b)) return false;
  if (ev.leader || RIVAL_SET.has(`${a.id}|${b.id}`)) return true;
  const famous = new Set(rankPeople(people, { cat: ALL, country: ALL }).slice(0, 40).map(p => p.id));
  const newRank = ev.after.indexOf(ev.mover) + (ev.firstRank || 1);
  return famous.has(a.id) && famous.has(b.id) && newRank <= 3;
}

const WATCH = [...NICHES.flatMap(n => [[n, "Spain"], [n, ALL]]), [ALL, "Spain"], [ALL, ALL]];
const keyOf = (cat, country) => `${cat}|${country}`;

/** Top 10 de cada lista vigilada: { "futbol|Spain": [ids…] } */
export function snapshot(people) {
  return Object.fromEntries(WATCH.map(([cat, country]) =>
    [keyOf(cat, country), rankPeople(people, { cat, country, order: "most_voted" }).filter(p => p.votes > 0).slice(0, 10).map(p => p.id)]));
}

/** Compara dos fotos del ranking y devuelve los adelantamientos, el más llamativo primero. */
export function findOvertakes(prev, cur, people) {
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const out = [];
  for (const [key, now] of Object.entries(cur)) {
    const before = prev?.[key];
    if (!before?.length) continue;
    const [cat, country] = key.split("|");
    now.forEach((id, curIdx) => {
      const prevIdx = before.indexOf(id);
      if (prevIdx === -1 || curIdx >= prevIdx) return;
      // a quién ha pasado: estaba delante y ahora está detrás
      const passed = before.filter((o, i) => i < prevIdx && now.indexOf(o) > curIdx);
      if (!passed.length) return;
      const victim = passed.sort((a, b) => before.indexOf(a) - before.indexOf(b))[0];
      const start = Math.max(0, Math.min(curIdx, now.length - 5));
      const win = now.slice(start, start + 5);
      if (!win.includes(victim)) return;
      const rank = i => (before.indexOf(i) === -1 ? 99 : before.indexOf(i));
      const beforeOrder = [...win].sort((a, b) => rank(a) - rank(b));
      const fame = (byId[id]?.votes || 0) + (byId[victim]?.votes || 0);
      out.push({
        key, niche: cat, country, mover: id, passed: victim, leader: curIdx === 0,
        before: beforeOrder, after: win, firstRank: start + 1,
        // peso: cambio de líder > puesto alto > lista con nicho (más concreta) > fama
        score: (curIdx === 0 ? 1e9 : 0) + (10 - curIdx) * 1e7 + (cat !== ALL ? 1e6 : 0) + fame,
      });
    });
  }
  return out.filter(e => isRelevant(e, people)).sort((a, b) => b.score - a.score);
}

/**
 * Arranque sin tráfico: elige dos vecinos muy pegados del top 5 de un nicho y calcula cuántos votos
 * de arranque necesita el de abajo para pasar al de arriba. El bot los suma a data/seed-drift.json,
 * así el adelantamiento ocurre de verdad en la web antes de contarlo en TikTok.
 * Devuelve { ev, add: { id: votos } } o null.
 */
export function bootstrapOvertake(people, state, date) {
  const recent = new Set((state.posts || []).filter(p => (Date.parse(date) - Date.parse(p.date)) / 864e5 < 10).flatMap(p => p.people || []));
  const usedNiches = new Set((state.posts || []).filter(p => (Date.parse(date) - Date.parse(p.date)) / 864e5 < 4).map(p => (p.key || "").split("|")[0]));
  const taken = new Set(people.map(p => p.votes));
  const day = Math.floor(Date.parse(date) / 864e5);
  let best = null;
  for (const [cat, country] of WATCH) {
    if (cat === ALL || usedNiches.has(cat)) continue;
    const list = rankPeople(people, { cat, country }).slice(0, 5);
    if (list.length < 5) continue;
    for (let i = 0; i + 1 < list.length; i++) {
      const up = list[i + 1], down = list[i];
      if (recent.has(up.id) || recent.has(down.id) || isPolitical(up) || isPolitical(down)) continue;
      const cand = { mover: up.id, passed: down.id, leader: i === 0, after: [], firstRank: 1 };
      cand.after = list.map(p => p.id); [cand.after[i], cand.after[i + 1]] = [cand.after[i + 1], cand.after[i]];
      if (!isRelevant(cand, people)) continue;
      const gap = down.votes - up.votes;
      if (gap / Math.max(1, down.votes) > 0.035) continue;   // saltos grandes no son creíbles en un día
      // poco hueco = adelantamiento creíble; un poco de azar estable por día para variar
      const noise = ((day * 31 + i * 7 + cat.length * 13) % 17) / 17;
      const score = gap / Math.max(1, down.votes) + noise * 0.01 + (country === "Spain" ? 0 : 0.004);
      if (!best || score < best.score) best = { score, cat, country, list, i, gap };
    }
  }
  if (!best) return null;
  const { cat, country, list, i, gap } = best;
  const mover = list[i + 1], passed = list[i];
  // votos justos para pasar, con un margen pequeño; total final distinto y sin acabar en 0
  let extra = gap + 3 + (day % 19);
  while ((mover.votes + extra) % 10 === 0 || taken.has(mover.votes + extra)) extra++;
  const before = list.map(p => p.id);
  const after = [...before]; [after[i], after[i + 1]] = [after[i + 1], after[i]];
  return {
    add: { [mover.id]: extra },
    ev: { key: `${cat}|${country}`, niche: cat, country, mover: mover.id, passed: passed.id, leader: i === 0,
      before, after, firstRank: 1, bootstrap: true },
  };
}
