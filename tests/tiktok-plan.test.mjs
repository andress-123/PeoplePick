import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withVotes, fineCat } from "../src/ranking.js";
import { planToday, captionFor } from "../bot/tiktok/plan.js";

const people = withVotes(JSON.parse(readFileSync("data/people.json")), JSON.parse(readFileSync("data/seed.json")), {});
const POLITICAL = new Set(["politica", "realeza", "activismo", "religion"]);

test("una semana: siempre hay plan, nunca política y nadie se repite", () => {
  const state = { posts: [] };
  const seen = new Set();
  for (let i = 0; i < 7; i++) {
    const date = new Date(Date.UTC(2026, 11, 21 + i)).toISOString().slice(0, 10);
    const plan = planToday(people, date, state);
    assert.ok(plan, date);
    for (const p of plan.people) {
      assert.ok(!POLITICAL.has(fineCat(p)), `${p.id} es político`);
      if (plan.format !== "top") { assert.ok(!seen.has(p.id), `${p.id} repetido`); seen.add(p.id); }
    }
    state.posts.push({ date, people: plan.people.map(p => p.id) });
  }
});

test("la descripción no lleva cifras de votos y enlaza al nicho", () => {
  const plan = planToday(people, "2026-12-22", { posts: [] });
  const text = captionFor(plan);
  assert.match(text, /peoplepick\.app\/\w+/);
  for (const p of plan.people) assert.ok(!text.includes(String(p.votes)), "no debe enseñar votos");
});
