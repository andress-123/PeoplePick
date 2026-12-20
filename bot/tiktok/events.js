// Detecta noticias reales en el ranking: quién ha adelantado a quién desde la última pasada.
// Solo se usan los votos de verdad; nunca se inventa un adelantamiento.
import { rankPeople, ALL } from "../../src/ranking.js";
import { NICHES } from "./plan.js";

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
  return out.sort((a, b) => b.score - a.score);
}
