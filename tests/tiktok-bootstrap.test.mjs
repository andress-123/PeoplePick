import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withVotes, mergeSeed, rankPeople } from "../src/ranking.js";
import { bootstrapOvertake } from "../bot/tiktok/events.js";
import { isPolitical } from "../bot/tiktok/plan.js";

const base = JSON.parse(readFileSync("data/people.json"));
const seed0 = JSON.parse(readFileSync("data/seed.json"));

test("dos semanas de arranque: el adelantamiento ocurre de verdad, sin política ni cifras redondas", () => {
  const drift = {}, state = { posts: [] }; let found = 0;
  for (let d = 0; d < 14; d++) {
    const date = new Date(Date.UTC(2026, 11, 21 + d)).toISOString().slice(0, 10);
    const people = withVotes(base, mergeSeed(seed0, drift), {});
    const b = bootstrapOvertake(people, state, date);
    if (!b) { console.log(date, "sin adelantamiento relevante"); continue; }
    found++;
    const [[id, add]] = Object.entries(b.add);
    drift[id] = (drift[id] || 0) + add;
    const after = withVotes(base, mergeSeed(seed0, drift), {});
    const list = rankPeople(after, { cat: b.ev.niche, country: b.ev.country }).map(p => p.id);
    assert.ok(list.indexOf(b.ev.mover) < list.indexOf(b.ev.passed), `${date}: no adelanta de verdad`);
    const p = after.find(x => x.id === id);
    assert.notEqual(p.votes % 10, 0);
    assert.ok(!isPolitical(p));
    state.posts.push({ date, key: b.ev.key, kind: "adelantamiento", people: [b.ev.mover, b.ev.passed] });
    console.log(date, b.ev.key, b.ev.mover, ">", b.ev.passed, "+" + add);
  }
  assert.ok(found >= 10, `solo ${found} días con adelantamiento`);
});
