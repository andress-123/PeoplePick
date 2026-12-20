import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withVotes } from "../src/ranking.js";
import { snapshot, findOvertakes } from "../bot/tiktok/events.js";

const base = JSON.parse(readFileSync("data/people.json"));
const seed = JSON.parse(readFileSync("data/seed.json"));

test("sin votos nuevos no hay noticia", () => {
  const p = withVotes(base, seed, {});
  assert.equal(findOvertakes(snapshot(p), snapshot(p), p).length, 0);
});

test("si Cristiano pasa a Messi, sale como cambio de nº1", () => {
  const before = withVotes(base, seed, {});
  const gap = before.find(x => x.id === "lionel-messi").votes - before.find(x => x.id === "cristiano-ronaldo").votes;
  const after = withVotes(base, seed, { "cristiano-ronaldo": gap + 5 });
  const [ev] = findOvertakes(snapshot(before), snapshot(after), after);
  assert.equal(ev.mover, "cristiano-ronaldo");
  assert.equal(ev.passed, "lionel-messi");
  assert.equal(ev.leader, true);
  assert.deepEqual([...ev.before].sort(), [...ev.after].sort());
});
