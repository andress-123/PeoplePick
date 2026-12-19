// Pruebas del ranking (no necesitan emulador):  npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fineCat, filtersFromPath, pathForFilters, rankPeople, withVotes, myTop, CATEGORIES, countryName, ALL } from "../src/ranking.js";

const people = JSON.parse(readFileSync(new URL("../data/people.json", import.meta.url), "utf8"));
const byId = id => people.find(p => p.id === id);

test("categorías finas de personas conocidas", () => {
  assert.equal(fineCat(byId("lionel-messi")), "futbol");
  assert.equal(fineCat(byId("pau-gasol")), "baloncesto");
  assert.equal(fineCat(byId("carlos-alcaraz")), "tenis");
  assert.equal(fineCat(byId("fernando-alonso")), "motor");
  assert.equal(fineCat(byId("ilia-topuria")), "lucha");
  assert.equal(fineCat(byId("bad-bunny")), "urbano");
  assert.equal(fineCat(byId("camaron-de-la-isla")), "flamenco");
  assert.equal(fineCat(byId("pedro-sanchez")), "politica");
  assert.equal(fineCat(byId("ibai-llanos")), "internet");
});

test("toda la base cae en alguna categoría conocida", () => {
  const slugs = new Set(CATEGORIES.map(c => c.slug));
  for (const p of people) assert.ok(slugs.has(fineCat(p)), `${p.id} → ${fineCat(p)}`);
});

test("las añadidas desde el panel usan su categoría propia", () => {
  assert.equal(fineCat({ id: "x", category: "Sports", cat: "tenis", tags: [] }), "tenis");
  assert.equal(fineCat({ id: "y", category: "rock", tags: [] }), "rock");
});

test("direcciones ↔ filtros", () => {
  const countries = ["Spain", "USA", "Argentina"];
  assert.deepEqual(filtersFromPath("/", countries), { cat: ALL, country: ALL });
  assert.deepEqual(filtersFromPath("/futbol", countries), { cat: "futbol", country: ALL });
  assert.deepEqual(filtersFromPath("/futbol/espana", countries), { cat: "futbol", country: "Spain" });
  assert.deepEqual(filtersFromPath("/todos/estados-unidos", countries), { cat: ALL, country: "USA" });
  assert.deepEqual(filtersFromPath("/nada/raro", countries), { cat: ALL, country: ALL });
  assert.deepEqual(filtersFromPath("/p/rosalia", countries), { cat: ALL, country: ALL });
  for (const f of [{ cat: "futbol", country: ALL }, { cat: "rock", country: "Argentina" }, { cat: ALL, country: "Spain" }, { cat: ALL, country: ALL }])
    assert.deepEqual(filtersFromPath(pathForFilters(f), countries), f);
});

test("ordenar, invertir y empates", () => {
  const ps = [
    { id: "a", category: "Sports", tags: ["football"], country: "Spain", votes: 5 },
    { id: "b", category: "Sports", tags: ["tennis"], country: "Spain", votes: 9 },
    { id: "c", category: "Sports", tags: ["football"], country: "USA", votes: 5 },
    { id: "d", category: "Music", tags: ["rock"], country: "Spain", votes: -3 },
  ];
  assert.deepEqual(rankPeople(ps).map(p => p.id), ["b", "a", "c", "d"]);
  assert.deepEqual(rankPeople(ps, { order: "least_voted" }).map(p => p.id)[0], "d");
  assert.deepEqual(rankPeople(ps, { cat: "futbol" }).map(p => [p.id, p.rank, p.tied]), [["a", 1, true], ["c", 2, true]]);
  assert.deepEqual(rankPeople(ps, { cat: "futbol", country: "Spain" }).map(p => p.id), ["a"]);
});

test("votos mostrados = base de arranque + reales", () => {
  const ps = withVotes([{ id: "a" }, { id: "b" }], { a: 100 }, { a: 2, b: -1 });
  assert.deepEqual(ps.map(p => p.votes), [102, -1]);
});

test("mi top 5: solo votos a favor, por puesto general", () => {
  const ps = [{ id: "a", votes: 1 }, { id: "b", votes: 50 }, { id: "c", votes: 9 }, { id: "d", votes: 99 }];
  assert.deepEqual(myTop(ps, { a: "up", b: "up", c: "down", d: "up" }).map(p => p.id), ["d", "b", "a"]);
});

test("todos los países de la base tienen nombre en español", () => {
  for (const c of new Set(people.map(p => p.country))) assert.notEqual(countryName(c), undefined);
});
