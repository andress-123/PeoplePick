// Agente creador de TikTok: decide QUÉ publicar hoy (formato, nicho y personas) a partir del ranking.
// Lógica pura: sin red ni dibujos, para poder probarla.
import { rankPeople, fineCat, catLabel, countryName, ALL } from "../../src/ranking.js";

// Formatos que rotan cada día. El analista podrá cambiar este orden y sus pesos.
export const FORMATS = ["pique", "top", "donde"];

// Nichos para el contenido automático: la política queda fuera (necesita tu aprobación).
export const NICHES = ["futbol", "internet", "urbano", "pop", "television", "cine", "tenis", "motor", "baloncesto", "gastronomia", "flamenco", "rock"];
const NICHE_TAGS = { futbol: "futbol", internet: "streamers", urbano: "musicaurbana", pop: "pop", television: "television", cine: "cine",
  tenis: "tenis", motor: "f1", baloncesto: "nba", gastronomia: "cocina", flamenco: "flamenco", rock: "rock" };
const BLOCKED = new Set(["politica", "realeza", "activismo", "religion"]);

// Rivalidades con tirón propio; si no hay ninguna disponible, se buscan vecinos muy pegados del mismo nicho.
export const RIVALS = [
  ["lionel-messi", "cristiano-ronaldo"], ["lamine-yamal", "kylian-mbappe"], ["carlos-alcaraz", "jannik-sinner"],
  ["pedri", "jude-bellingham"], ["fernando-alonso", "carlos-sainz"], ["marc-marquez", "valentino-rossi"],
  ["auronplay", "illojuan"], ["ibai-llanos", "rubius"], ["david-broncano", "pablo-motos"], ["rosalia", "aitana"],
  ["bad-bunny", "quevedo"], ["shakira", "karol-g"], ["penelope-cruz", "antonio-banderas"], ["pep-guardiola", "jose-mourinho"],
];

export const isPolitical = p => BLOCKED.has(fineCat(p));
const daysBetween = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const usedRecently = (state, id, today, days = 14) => (state.posts || []).some(p => (p.people || []).includes(id) && daysBetween(p.date, today) < days);
const dayIndex = date => Math.floor(Date.parse(date) / 864e5);

/**
 * people: personas con `votes` (lo que muestra la web) · date: "YYYY-MM-DD" · state: { posts:[{date, format, niche, people}] }
 * Devuelve { format, niche, country, people:[…], ranks:{id:pos}, total, path } o null.
 */
export function planToday(people, date, state = { posts: [] }, opts = {}) {
  const country = opts.country ?? "Spain";
  const idx = dayIndex(date);
  const format = opts.format || FORMATS[idx % FORMATS.length];
  const free = p => !BLOCKED.has(fineCat(p)) && !usedRecently(state, p.id, date);
  const nicheOrder = NICHES.map((_, i) => NICHES[(idx + i) % NICHES.length]);
  const listFor = niche => rankPeople(people, { cat: niche, country, order: "most_voted" });
  const path = niche => `/${niche}`;

  if (format === "pique") {
    // 1) rivalidad conocida libre  2) los dos más pegados entre los 10 primeros de un nicho
    for (const [a, b] of RIVALS) {
      const pa = people.find(p => p.id === a), pb = people.find(p => p.id === b);
      if (!pa || !pb || !free(pa) || !free(pb) || fineCat(pa) !== fineCat(pb)) continue;
      const list = rankPeople(people, { cat: fineCat(pa), country: ALL });
      const rank = id => list.findIndex(p => p.id === id) + 1;
      const pair = [pa, pb].sort((x, y) => rank(x.id) - rank(y.id));
      return { format, niche: fineCat(pa), country: ALL, people: pair, ranks: Object.fromEntries(pair.map(p => [p.id, rank(p.id)])), total: list.length, path: `${path(fineCat(pa))}/mundo` };
    }
    for (const niche of nicheOrder) {
      const list = listFor(niche).slice(0, 10);
      let best = null;
      for (let i = 0; i + 1 < list.length; i++) {
        const [x, y] = [list[i], list[i + 1]];
        if (!free(x) || !free(y)) continue;
        const gap = x.votes - y.votes;
        if (!best || gap < best.gap) best = { gap, pair: [x, y] };
      }
      if (best) return { format, niche, country, people: best.pair, ranks: Object.fromEntries(best.pair.map(p => [p.id, p.rank])), total: listFor(niche).length, path: path(niche) };
    }
  }

  if (format === "top") {
    for (const niche of nicheOrder) {
      const list = listFor(niche);
      if (list.length < 8) continue;
      const top = list.slice(0, 5);
      if (top.filter(p => usedRecently(state, p.id, date, 7)).length > 2) continue;
      return { format, niche, country, people: top, ranks: Object.fromEntries(top.map(p => [p.id, p.rank])), total: list.length, path: path(niche) };
    }
  }

  if (format === "donde") {
    // alguien conocido pero no en lo más alto: entre el puesto 4 y el 15 de su nicho
    for (const niche of nicheOrder) {
      const list = listFor(niche);
      const pick = list.slice(3, 15).find(free);
      if (pick) return { format, niche, country, people: [pick], ranks: { [pick.id]: pick.rank }, total: list.length, path: path(niche) };
    }
  }
  return null;
}

/** Texto del post (descripción de TikTok). Sin cifras de votos: solo puestos. */
export function captionFor(plan, site = "peoplepick.app") {
  const cat = catLabel(plan.niche), where = plan.country === ALL ? "en el mundo" : `en ${countryName(plan.country)}`;
  const name = p => p.name.replace(/\s*\(.*?\)/g, "");
  const tag = "#" + (NICHE_TAGS[plan.niche] || plan.niche.replace(/[^a-z0-9]/g, ""));
  let text;
  if (plan.format === "pique") {
    const [a, b] = plan.people;
    text = `${name(a)} va por delante de ${name(b)} ${where}. Por muy poco.`;
  } else if (plan.format === "top") {
    text = `Así va el top 5 de ${TOP_NOUN[plan.niche] || cat} ${plan.country === ALL ? "del mundo" : `de ${countryName(plan.country)}`} en PeoplePick. ¿Falta alguien?`;
  } else {
    const [p] = plan.people;
    text = `${name(p)} está en el puesto ${plan.ranks[p.id]} de ${cat} ${where}. ¿Muy alto o muy bajo?`;
  }
  return `${text}\n\n¿Quieres cambiarlo? Vota ya en ${site}${plan.path}\n\n${tag} #ranking #peoplepick`;
}

// Cómo se nombra a la gente de cada nicho en los tops (sin "favoritos" ni "que más gustan": es un ranking)
export const TOP_NOUN = { futbol: "futbolistas", internet: "streamers", urbano: "artistas urbanos", pop: "artistas pop",
  television: "caras de la tele", cine: "actores", tenis: "tenistas", motor: "pilotos", baloncesto: "baloncestistas",
  gastronomia: "chefs", flamenco: "artistas de flamenco", rock: "rockeros" };

/** Descripción del vídeo de adelantamiento. */
export function overtakeCaption(ev, people, site = "peoplepick.app") {
  const P = Object.fromEntries(people.map(p => [p.id, p]));
  const name = id => P[id].name.replace(/\s*\(.*?\)/g, "");
  const list = `${ev.niche === ALL ? "el ranking general" : `el ranking de ${catLabel(ev.niche)}`} ${ev.country === ALL ? "mundial" : `de ${countryName(ev.country)}`}`;
  const text = ev.leader
    ? `${name(ev.passed)} ya no es el nº1 en ${list} de PeoplePick. ${name(ev.mover)} le ha quitado el puesto.`
    : `${name(ev.mover)} acaba de adelantar a ${name(ev.passed)} en ${list} de PeoplePick.`;
  const tag = ev.niche === ALL ? "#famosos" : "#" + (NICHE_TAGS[ev.niche] || ev.niche);
  return `${text}\n\n¿Quieres cambiarlo? Vota ya en ${site}${ev.path}\n\n${tag} #ranking #peoplepick`;
}

// ── Formatos de vídeo (rotan por franja horaria) ─────────────────────────────
const recentIds = (state, date, days) => new Set((state.posts || []).filter(p => daysBetween(p.date, date) < days).flatMap(p => p.people || []));
const recentNiches = (state, date, days) => new Set((state.posts || []).filter(p => daysBetween(p.date, date) < days).map(p => p.niche || (p.key || "").split("|")[0]));
const rotate = (date, salt = 0) => NICHES.map((_, i) => NICHES[(dayIndex(date) * 5 + salt + i) % NICHES.length]);
const clean = n => n.replace(/\s*\(.*?\)/g, "");
const tagFor = niche => niche === ALL ? "#famosos" : "#" + (NICHE_TAGS[niche] || niche);
const listName = (niche, country) => `el ranking de ${catLabel(niche)} ${country === ALL ? "mundial" : `de ${countryName(country)}`}`;
const tail = (site, path, niche) => `\n\n¿Quieres cambiarlo? Vota ya en ${site}${path}\n\n${tagFor(niche)} #ranking #peoplepick`;

/** Cara a cara: dos vecinos del top 6 de un nicho con muy poca distancia. */
export function pickDuel(people, date, state) {
  const used = recentIds(state, date, 10), usedN = recentNiches(state, date, 2);
  let best = null;
  for (const niche of rotate(date, 1)) {
    if (usedN.has(niche)) continue;
    for (const country of ["Spain", ALL]) {
      const list = rankPeople(people, { cat: niche, country }).slice(0, 6);
      for (let i = 0; i + 1 < list.length; i++) {
        const [a, b] = [list[i], list[i + 1]];
        if (used.has(a.id) || used.has(b.id) || isPolitical(a) || isPolitical(b) || a.country !== b.country && country === "Spain") continue;
        const gap = (a.votes - b.votes) / Math.max(1, a.votes);
        if (!best || gap < best.gap) best = { gap, niche, country, a: a.id, b: b.id, ranks: { [a.id]: a.rank, [b.id]: b.rank } };
      }
    }
    if (best) break;
  }
  return best;
}

/** ¿En qué puesto está?: alguien conocido entre el puesto 6 y el 14 de su nicho en España. */
export function pickWhere(people, date, state) {
  const used = recentIds(state, date, 14), usedN = recentNiches(state, date, 2);
  for (const niche of rotate(date, 2)) {
    if (usedN.has(niche)) continue;
    const list = rankPeople(people, { cat: niche, country: "Spain" });
    if (list.length < 10) continue;
    const pick = list.slice(5, 14).find(p => !used.has(p.id) && !isPolitical(p));
    if (pick) return { niche, country: "Spain", ids: list.slice(0, Math.min(list.length, 20)).map(p => p.id), target: pick.id, rank: pick.rank };
  }
  return null;
}

/** España contra el mundo: nichos donde el nº1 de España no es el del mundo. */
export function pickSpainWorld(people, date, state) {
  const usedN = recentNiches(state, date, 3);
  for (const niche of rotate(date, 3)) {
    if (usedN.has(niche)) continue;
    const es = rankPeople(people, { cat: niche, country: "Spain" }).slice(0, 3);
    const wo = rankPeople(people, { cat: niche, country: ALL }).slice(0, 3);
    if (es.length < 3 || wo.length < 3 || es[0].id === wo[0].id) continue;
    return { niche, country: ALL, spain: es.map(p => p.id), world: wo.map(p => p.id) };
  }
  return null;
}

export function duelCaption(d, P, site) {
  return `${clean(P[d.a].name)} y ${clean(P[d.b].name)} están casi empatados en ${listName(d.niche, d.country)} de PeoplePick. ¿Quién crees que va por delante?` + tail(site, d.path, d.niche);
}
export function whereCaption(w, P, site) {
  return `¿En qué puesto pondrías a ${clean(P[w.target].name)} en ${listName(w.niche, w.country)}? En PeoplePick va el ${w.rank}º.` + tail(site, w.path, w.niche);
}
export function spainWorldCaption(x, P, site) {
  return `${catLabel(x.niche)}: en España el nº1 de PeoplePick es ${clean(P[x.spain[0]].name)}; en el mundo, ${clean(P[x.world[0]].name)}.` + tail(site, x.path, x.niche);
}
