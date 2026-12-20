// Cuentas de X de cada persona, sacadas de Wikidata (propiedad P2002, "nombre de usuario en X").
//   node scripts/x-handles.mjs   → escribe data/x-handles.json  { personId: "usuario" }
// Se lanza desde GitHub Actions (workflow "Datos"); se puede corregir a mano en el JSON.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const ROOT = new URL("../", import.meta.url);
const people = JSON.parse(readFileSync(new URL("data/people.json", ROOT), "utf8"));
const OUT = new URL("data/x-handles.json", ROOT);
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
const UA = { "User-Agent": "PeoplePickBot/1.0 (https://peoplepick.app)" };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const handles = { ...prev };
const todo = people.filter(p => p.wiki && !(p.id in prev));
console.log(`· ${todo.length} personas por consultar`);
for (let i = 0; i < todo.length; i += 40) {
  const batch = todo.slice(i, i + 40);
  // 1) título de Wikipedia → id de Wikidata (agrupado por idioma)
  const byLang = {};
  for (const p of batch) (byLang[p.wikiLang || "en"] ||= []).push(p);
  const qids = {};
  for (const [lang, ps] of Object.entries(byLang)) {
    const url = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=pageprops&ppprop=wikibase_item&redirects=1&format=json&formatversion=2&titles=${encodeURIComponent(ps.map(p => p.wiki).join("|"))}`;
    const j = await (await fetch(url, { headers: UA })).json();
    const norm = Object.fromEntries([...(j.query?.normalized || []), ...(j.query?.redirects || [])].map(n => [n.from, n.to]));
    const byTitle = Object.fromEntries((j.query?.pages || []).map(pg => [pg.title, pg.pageprops?.wikibase_item]));
    for (const p of ps) { let t = p.wiki; for (let k = 0; k < 3 && norm[t]; k++) t = norm[t]; if (byTitle[t]) qids[p.id] = byTitle[t]; }
  }
  // 2) Wikidata → P2002 (el valor preferido o el primero)
  const ids = [...new Set(Object.values(qids))];
  if (ids.length) {
    const j = await (await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&props=claims&format=json&ids=${ids.join("|")}`, { headers: UA })).json();
    for (const [pid, q] of Object.entries(qids)) {
      const claims = j.entities?.[q]?.claims?.P2002 || [];
      const best = claims.find(c => c.rank === "preferred") || claims.find(c => c.rank === "normal");
      const v = best?.mainsnak?.datavalue?.value || null;
      // cuentas que no son de la persona (fundaciones, herederos…) no valen para mencionar
      handles[pid] = v && !/fundaci|foundation|estate|legacy|museum|museo/i.test(v) ? v : null;
    }
  }
  for (const p of batch) if (!(p.id in handles)) handles[p.id] = null;
  await sleep(300);
}
const sorted = Object.fromEntries(Object.entries(handles).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(OUT, JSON.stringify(sorted, null, 1) + "\n");
console.log(`✓ ${Object.values(sorted).filter(Boolean).length} cuentas de X de ${Object.keys(sorted).length} personas`);
