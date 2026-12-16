import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { planRoute } from "../src/recon/planner.js";

const box = { x: 1, y: 1, w: 2, d: 2, label: "box" };
const options = { padding: 0 };
assert.deepEqual(planRoute([2, 2], [5, 2], [box], options).route, []);
assert.deepEqual(planRoute([0, 1], [5, 1], [box], options).route, [[0, 1], [5, 1]]);
assert.ok(planRoute([1, 1], [3, 3], [box], options).route.length > 2);

const scenes = Array.from({ length: 100 }, (_, i) => ({
  start: [0, 0], goal: [45, (i % 13 - 6) / 4],
  props: Array.from({ length: 20 }, (_, j) => ({
    x: 2 + (j % 10) * 4, y: j < 10 ? -(1 + (i + j) % 3) / 3 : 2 + (i + j) % 7,
    w: 1.6, d: 1.4, label: "obstacle",
  })),
}));
function length(route) {
  return route.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - route[i][0], p[1] - route[i][1]), 0);
}
for (const scene of scenes) {
  const a = planRoute(scene.start, scene.goal, scene.props);
  const d = planRoute(scene.start, scene.goal, scene.props, { algorithm: "dijkstra" });
  assert.ok(a.route.length > 0 && d.route.length > 0);
  assert.ok(Math.abs(length(a.route) - length(d.route)) < 1e-8);
}
const samples = { dijkstra: [], astar: [] };
const expanded = {};
for (let pass = 0; pass < 10; pass++) {
  for (const algorithm of pass % 2 ? ["astar", "dijkstra"] : ["dijkstra", "astar"]) {
    let nodes = 0;
    for (const {start, goal, props} of scenes) {
      const t = performance.now();
      nodes += planRoute(start, goal, props, { algorithm }).expanded;
      samples[algorithm].push(performance.now() - t);
    }
    expanded[algorithm] = nodes;
  }
}
for (const algorithm of ["dijkstra", "astar"]) {
  const times = samples[algorithm].sort((a, b) => a - b);
  console.log(algorithm, { expandedPer100: expanded[algorithm], p95Ms: times[Math.ceil(.95 * times.length) - 1] });
}
