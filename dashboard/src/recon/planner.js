/* A real (if small-scale) path planner for the hero's "Train" stage: given a start, a
   goal, and the room's furniture, it decides whether the direct line is clear and, if
   not, routes around whatever's in the way.

   This is a visibility-graph shortest path over axis-aligned obstacles — the same idea
   as the backend's navmesh-inflate-then-search approach in policy/evaluate.py, just
   continuous instead of grid-based, since the hero only ever has a handful of props to
   reason about. Obstacles are inflated by a clearance radius; the graph's nodes are the
   start, the goal, and every obstacle corner not swallowed by a neighbouring obstacle's
   own inflation; an edge exists between two nodes only if the straight line between them
   doesn't cut through any inflated obstacle. A* uses straight-line distance as its
   heuristic. Heap-based Dijkstra is available for comparison. */

function inflate(prop, pad) {
  return {
    prop,
    x0: prop.x - pad,
    y0: prop.y - pad,
    x1: prop.x + prop.w + pad,
    y1: prop.y + prop.d + pad,
    cx: prop.x + prop.w / 2,
    cy: prop.y + prop.d / 2,
  };
}

function corners(box) {
  return [
    [box.x0, box.y0],
    [box.x1, box.y0],
    [box.x1, box.y1],
    [box.x0, box.y1],
  ];
}

function pointInBox(p, box, eps = 1e-6) {
  return p[0] > box.x0 + eps && p[0] < box.x1 - eps && p[1] > box.y0 + eps && p[1] < box.y1 - eps;
}

/** Intersect the segment's parameter range with the open interior on both axes.
    Boundary-only contact is allowed because padding already models clearance. */
function segmentHitsBox(a, b, box) {
  let enter = 0;
  let leave = 1;
  for (const [axis, min, max] of [[0, box.x0, box.x1], [1, box.y0, box.y1]]) {
    const delta = b[axis] - a[axis];
    if (delta === 0) {
      if (a[axis] <= min || a[axis] >= max) return false;
      continue;
    }
    const t1 = (min - a[axis]) / delta;
    const t2 = (max - a[axis]) / delta;
    enter = Math.max(enter, Math.min(t1, t2));
    leave = Math.min(leave, Math.max(t1, t2));
    if (enter >= leave) return false;
  }
  return true;
}

function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

class MinHeap {
  entries = [];

  push(entry) {
    const items = this.entries;
    let i = items.length;
    items.push(entry);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].priority <= entry.priority) break;
      items[i] = items[parent];
      i = parent;
    }
    items[i] = entry;
  }

  pop() {
    const items = this.entries;
    const first = items[0];
    const last = items.pop();
    if (!items.length) return first;
    let i = 0;
    while (2 * i + 1 < items.length) {
      let child = 2 * i + 1;
      if (child + 1 < items.length && items[child + 1].priority < items[child].priority) child++;
      if (last.priority <= items[child].priority) break;
      items[i] = items[child];
      i = child;
    }
    items[i] = last;
    return first;
  }
}

function shortestPath(nodes, neighbors, startIdx, goalIdx, heuristic) {
  const costs = new Array(nodes.length).fill(Infinity);
  const prev = new Array(nodes.length).fill(-1);
  const frontier = new MinHeap();
  let expanded = 0;
  const enqueue = (node, cost) => frontier.push({
    node, cost, priority: cost + heuristic(nodes[node], nodes[goalIdx]),
  });
  costs[startIdx] = 0;
  enqueue(startIdx, 0);
  while (frontier.entries.length) {
    const { node, cost } = frontier.pop();
    if (cost !== costs[node]) continue;
    expanded++;
    if (node === goalIdx) {
      const route = [];
      for (let i = node; i !== -1; i = prev[i]) route.push(nodes[i]);
      return { route: route.reverse(), expanded };
    }
    for (const [next, weight] of neighbors(node)) {
      const candidate = cost + weight;
      if (candidate >= costs[next]) continue;
      costs[next] = candidate;
      prev[next] = node;
      enqueue(next, candidate);
    }
  }
  return { route: [], expanded };
}

/** planRoute(start, goal, props) -> { route, direct, blocked }
    - direct: the straight [start, goal] line the robot would take with no obstacles.
    - blocked: the props whose inflated footprint the direct line actually crosses,
      nearest-first, each with the straight-line distance from start.
    - route: the shortest collision-free polyline in the graph. Empty when unreachable.
    - expanded: how many graph nodes the search settled. */
export function planRoute(start, goal, props, { padding = 0.35, exclude = ["robot"], algorithm = "astar" } = {}) {
  if (algorithm !== "astar" && algorithm !== "dijkstra") throw new RangeError("Unknown search algorithm");
  const obstacles = props.filter((p) => !exclude.includes(p.label)).map((p) => inflate(p, padding));

  const blocked = obstacles
    .filter((box) => segmentHitsBox(start, goal, box))
    .map((box) => ({ prop: box.prop, dist: dist(start, [box.cx, box.cy]) }))
    .sort((a, b) => a.dist - b.dist);

  if (blocked.length === 0) {
    return { route: [start, goal], direct: [start, goal], blocked: [], expanded: 0 };
  }

  const nodes = [start];
  for (const box of obstacles) {
    for (const c of corners(box)) {
      // A corner buried inside a neighbouring obstacle's own clearance isn't a usable
      // waypoint — any edge leaving it would immediately be blocked by that neighbour.
      if (obstacles.some((other) => other !== box && pointInBox(c, other))) continue;
      nodes.push(c);
    }
  }
  nodes.push(goal);
  const goalIdx = nodes.length - 1;

  function* neighbors(i) {
    for (let j = 0; j < nodes.length; j++) {
      if (i === j) continue;
      const clear = !obstacles.some((box) => segmentHitsBox(nodes[i], nodes[j], box));
      if (clear) {
        yield [j, dist(nodes[i], nodes[j])];
      }
    }
  }

  const result = shortestPath(nodes, neighbors, 0, goalIdx, algorithm === "astar" ? dist : () => 0);
  return { ...result, direct: [start, goal], blocked };
}
