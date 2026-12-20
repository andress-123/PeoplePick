// Ranking de PeoplePick: categorías en español, filtros, direcciones y orden.
// Es lógica pura (sin React ni Firebase), así se puede probar sola: tests/ranking.test.mjs

// ── Categorías finas ─────────────────────────────────────────────────────────
// slug (va en la dirección) · nombre visible · icono · categoría amplia de data/people.json
export const CATEGORIES = [
  { slug: "futbol",          label: "Fútbol",                 icon: "⚽", broad: "Sports" },
  { slug: "baloncesto",      label: "Baloncesto",             icon: "🏀", broad: "Sports" },
  { slug: "tenis",           label: "Tenis",                  icon: "🎾", broad: "Sports" },
  { slug: "motor",           label: "Motor",                  icon: "🏎️", broad: "Sports" },
  { slug: "lucha",           label: "Lucha y boxeo",          icon: "🥊", broad: "Sports" },
  { slug: "otros-deportes",  label: "Otros deportes",         icon: "🏅", broad: "Sports" },
  { slug: "pop",             label: "Pop",                    icon: "🎤", broad: "Music" },
  { slug: "urbano",          label: "Urbano",                 icon: "🎧", broad: "Music" },
  { slug: "rock",            label: "Rock",                   icon: "🎸", broad: "Music" },
  { slug: "flamenco",        label: "Flamenco y copla",       icon: "💃", broad: "Music" },
  { slug: "electronica",     label: "Electrónica",            icon: "🎛️", broad: "Music" },
  { slug: "clasica",         label: "Clásica y bandas sonoras", icon: "🎻", broad: "Music" },
  { slug: "cine",            label: "Cine",                   icon: "🎬", broad: "Cinema" },
  { slug: "television",      label: "Televisión",             icon: "📺", broad: "TV" },
  { slug: "internet",        label: "Internet y streamers",   icon: "📱", broad: "Internet" },
  { slug: "politica",        label: "Política",               icon: "🏛️", broad: "Politics" },
  { slug: "tecnologia",      label: "Tecnología",             icon: "💻", broad: "Technology" },
  { slug: "empresa",         label: "Empresa",                icon: "💼", broad: "Business" },
  { slug: "ciencia",         label: "Ciencia",                icon: "🔬", broad: "Science" },
  { slug: "literatura",      label: "Literatura",             icon: "📚", broad: "Literature" },
  { slug: "arte",            label: "Arte y arquitectura",    icon: "🎨", broad: "Art" },
  { slug: "filosofia",       label: "Filosofía",              icon: "🧠", broad: "Philosophy" },
  { slug: "historia",        label: "Historia",               icon: "🏰", broad: "History" },
  { slug: "moda",            label: "Moda",                   icon: "👗", broad: "Fashion" },
  { slug: "gastronomia",     label: "Gastronomía",            icon: "🍳", broad: "Gastronomy" },
  { slug: "realeza",         label: "Realeza",                icon: "👑", broad: "Royalty" },
  { slug: "activismo",       label: "Activismo",              icon: "✊", broad: "Activism" },
  { slug: "religion",        label: "Religión",               icon: "🕊️", broad: "Religion" },
  { slug: "otros",           label: "Otros",                  icon: "•",  broad: "Community" },
];
const BY_SLUG = Object.fromEntries(CATEGORIES.map(c => [c.slug, c]));
const DEFAULT_FOR_BROAD = {
  Sports: "otros-deportes", Music: "pop", Cinema: "cine", TV: "television", Internet: "internet",
  Politics: "politica", Technology: "tecnologia", Business: "empresa", Science: "ciencia",
  Literature: "literatura", Art: "arte", Philosophy: "filosofia", History: "historia",
  Fashion: "moda", Gastronomy: "gastronomia", Royalty: "realeza", Activism: "activismo",
  Religion: "religion",
};

// Artistas de flamenco y copla sin etiqueta propia en los datos
const FLAMENCO_IDS = new Set(["rocio-jurado", "lola-flores", "isabel-pantoja", "rocio-durcal",
  "camaron-de-la-isla", "paco-de-lucia", "nina-pastori", "estrella-morente", "blanca-paloma"]);

const has = (p, ...tags) => tags.some(t => (p.tags || []).includes(t));

/** Categoría fina (slug) de una persona. Las añadidas desde el panel traen la suya en `cat`. */
export function fineCat(p) {
  if (p.cat && BY_SLUG[p.cat]) return p.cat;
  if (BY_SLUG[p.category]) return p.category; // sugerencias guardadas ya con slug
  if (p.category === "Sports") {
    if (has(p, "football")) return "futbol";
    if (has(p, "basketball", "nba")) return "baloncesto";
    if (has(p, "tennis")) return "tenis";
    if (has(p, "f1", "motogp", "rally")) return "motor";
    if (has(p, "combat", "boxing", "mma", "judo")) return "lucha";
    return "otros-deportes";
  }
  if (p.category === "Music") {
    if (has(p, "classical", "composer")) return "clasica";
    if (has(p, "dj")) return "electronica";
    if (has(p, "flamenco") || FLAMENCO_IDS.has(p.id)) return "flamenco";
    if (has(p, "rap", "reggaeton", "urban", "goat-rap", "afrobeats", "bzrp")) return "urbano";
    if (has(p, "rock", "rock-es")) return "rock";
    return "pop";
  }
  return DEFAULT_FOR_BROAD[p.category] || "otros";
}
export const catInfo  = slug => BY_SLUG[slug] || BY_SLUG.otros;
export const catLabel = slug => catInfo(slug).label;
export const catIcon  = slug => catInfo(slug).icon;
export const broadFor = slug => catInfo(slug).broad;

// ── Países en español ────────────────────────────────────────────────────────
export const COUNTRY_ES = {
  "Albania": "Albania", "Argentina": "Argentina", "Australia": "Australia", "Austria": "Austria",
  "Barbados": "Barbados", "Belarus": "Bielorrusia", "Belgium": "Bélgica", "Bolivia": "Bolivia",
  "Brazil": "Brasil", "Bulgaria": "Bulgaria", "Burkina Faso": "Burkina Faso", "Cambodia": "Camboya",
  "Cameroon": "Camerún", "Canada": "Canadá", "Chile": "Chile", "China": "China", "Colombia": "Colombia",
  "Congo": "Congo", "Croatia": "Croacia", "Cuba": "Cuba", "Czech Republic": "Chequia", "Denmark": "Dinamarca",
  "Dominican Republic": "República Dominicana", "Egypt": "Egipto", "El Salvador": "El Salvador",
  "Ethiopia": "Etiopía", "Finland": "Finlandia", "France": "Francia", "Gabon": "Gabón", "Georgia": "Georgia",
  "Germany": "Alemania", "Ghana": "Ghana", "Greece": "Grecia", "Guatemala": "Guatemala", "Hungary": "Hungría",
  "Iceland": "Islandia", "India": "India", "Indonesia": "Indonesia", "Iran": "Irán", "Iraq": "Irak",
  "Ireland": "Irlanda", "Israel": "Israel", "Italy": "Italia", "Ivory Coast": "Costa de Marfil",
  "Jamaica": "Jamaica", "Japan": "Japón", "Kazakhstan": "Kazajistán", "Kenya": "Kenia", "Mexico": "México",
  "Monaco": "Mónaco", "Mongolia": "Mongolia", "Morocco": "Marruecos", "Myanmar": "Myanmar", "Nepal": "Nepal",
  "Netherlands": "Países Bajos", "New Zealand": "Nueva Zelanda", "Nigeria": "Nigeria", "Norway": "Noruega",
  "Pakistan": "Pakistán", "Palestine": "Palestina", "Panama": "Panamá", "Peru": "Perú",
  "Philippines": "Filipinas", "Poland": "Polonia", "Portugal": "Portugal", "Puerto Rico": "Puerto Rico",
  "Qatar": "Catar", "Romania": "Rumanía", "Russia": "Rusia", "Saudi Arabia": "Arabia Saudí",
  "Senegal": "Senegal", "Serbia": "Serbia", "Singapore": "Singapur", "Slovakia": "Eslovaquia",
  "Slovenia": "Eslovenia", "South Africa": "Sudáfrica", "South Korea": "Corea del Sur", "Spain": "España",
  "Sweden": "Suecia", "Switzerland": "Suiza", "Taiwan": "Taiwán", "Tanzania": "Tanzania",
  "Thailand": "Tailandia", "Tibet": "Tíbet", "Trinidad and Tobago": "Trinidad y Tobago",
  "Tunisia": "Túnez", "Turkey": "Turquía", "UK": "Reino Unido", "USA": "Estados Unidos",
  "Ukraine": "Ucrania", "Uruguay": "Uruguay", "Venezuela": "Venezuela", "Vietnam": "Vietnam",
  "Zimbabwe": "Zimbabue", "Algeria": "Argelia",
};
export const countryName = c => COUNTRY_ES[c] || c;
export const slugify = s => String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
export const countrySlug = c => slugify(countryName(c));

// ── Orden en los selectores: lo más buscado primero ──────────────────────────
// Categorías y países que más interesan al público (España y Latinoamérica).
// Lo que no está en la lista va detrás, por número de personas.
export const CATEGORY_PRIORITY = [
  "futbol", "internet", "urbano", "pop", "television", "cine", "politica", "tenis", "motor",
  "baloncesto", "lucha", "flamenco", "rock", "gastronomia", "moda", "empresa", "tecnologia",
  "ciencia", "realeza", "historia", "literatura", "arte",
];
export const COUNTRY_PRIORITY = [
  "Spain", "Argentina", "Mexico", "Colombia", "USA", "France", "UK", "Brazil", "Italy", "Portugal",
  "Germany", "Chile", "Uruguay", "Venezuela", "Peru", "Puerto Rico", "Cuba", "Dominican Republic",
];
export function byPriority(list, priority, keyOf, countOf) {
  const rank = new Map(priority.map((k, i) => [k, i]));
  return [...list].sort((a, b) => {
    const ra = rank.has(keyOf(a)) ? rank.get(keyOf(a)) : Infinity, rb = rank.has(keyOf(b)) ? rank.get(keyOf(b)) : Infinity;
    return ra - rb || countOf(b) - countOf(a);
  });
}

// ── Grupos para el selector de categorías ────────────────────────────────────
export const CATEGORY_GROUPS = [
  { label: "Deporte",            broad: ["Sports"] },
  { label: "Música",             broad: ["Music"] },
  { label: "Pantalla y redes",   broad: ["Internet", "TV", "Cinema"] },
  { label: "Sociedad",           broad: ["Politics", "Royalty", "Activism", "Religion"] },
  { label: "Ciencia y empresa",  broad: ["Science", "Technology", "Business"] },
  { label: "Cultura",            broad: ["Literature", "Art", "Philosophy", "History"] },
  { label: "Estilo de vida",     broad: ["Gastronomy", "Fashion"] },
  { label: "Otros",              broad: ["Community"] },
];

// ── Direcciones ──────────────────────────────────────────────────────────────
// Por defecto se ve España. La segunda parte de la dirección cambia de país:
//   /                → todo, en España          /futbol          → fútbol, en España
//   /todos/mundo     → todo, todos los países   /futbol/mundo    → fútbol, todos los países
//   /todos/argentina → todo, en Argentina       /futbol/argentina
export const ALL = "All";
export const DEFAULT_COUNTRY = "Spain";
const WORLD = "mundo";

/** Lee los filtros de una dirección. Sin país en la dirección, España. */
export function filtersFromPath(path, countries) {
  const parts = String(path || "/").split("?")[0].split("/").filter(Boolean).map(s => decodeURIComponent(s).toLowerCase());
  if (parts[0] === "p") return { cat: ALL, country: DEFAULT_COUNTRY };
  const cat = parts[0] && BY_SLUG[parts[0]] ? parts[0] : ALL;
  const bySlug = Object.fromEntries((countries || Object.keys(COUNTRY_ES)).map(c => [countrySlug(c), c]));
  let country = DEFAULT_COUNTRY;
  if (parts[1] === WORLD) country = ALL;
  else if (parts[1] && bySlug[parts[1]]) country = bySlug[parts[1]];
  return { cat, country };
}

/** Dirección para unos filtros. */
export function pathForFilters({ cat = ALL, country = DEFAULT_COUNTRY } = {}) {
  const c = cat === ALL ? "todos" : cat;
  if (country === DEFAULT_COUNTRY) return cat === ALL ? "/" : `/${c}`;
  return `/${c}/${country === ALL ? WORLD : countrySlug(country)}`;
}

// ── Orden ────────────────────────────────────────────────────────────────────
/**
 * Lista ordenada para unos filtros.
 * people: [{ id, category, tags, country, votes }]   order: "most_voted" | "least_voted"
 * Devuelve cada persona con `rank` (1, 2, 3…) y `tied` (empata con su vecina).
 */
export function rankPeople(people, { cat = ALL, country = ALL, order = "most_voted" } = {}) {
  let list = people;
  if (cat !== ALL) list = list.filter(p => fineCat(p) === cat);
  if (country !== ALL) list = list.filter(p => p.country === country);
  list = [...list].sort((a, b) => order === "most_voted" ? b.votes - a.votes : a.votes - b.votes);
  return list.map((p, i) => {
    const tied = (i > 0 && p.votes === list[i - 1].votes) || (i < list.length - 1 && p.votes === list[i + 1].votes);
    return { ...p, rank: i + 1, tied };
  });
}

/** Votos que se muestran: base de arranque + votos reales. */
/** Base de arranque = data/seed.json + data/seed-drift.json (los movimientos de arranque que va sumando el bot de TikTok). */
export const mergeSeed = (seed, drift = {}) => {
  const out = { ...seed };
  for (const [id, v] of Object.entries(drift)) out[id] = (out[id] || 0) + v;
  return out;
};

export const withVotes = (people, seed, counts) =>
  people.map(p => ({ ...p, votes: (seed[p.id] || 0) + (counts[p.id] || 0) }));
