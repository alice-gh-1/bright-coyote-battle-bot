// Bright Coyote v3: combined-arms controller for battle.training Season 3.
// Draft: APC + MBT + MBT. APCs hold weighted points at 2x capture; MBTs stop and take aimed shots.

const FP = 65536;
const FULL = 4096;

let rules, map, side, spawn;
let objectives = [];
let objFields = [];
let role = {}; // unit id -> { kind, obj, hold }

function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
function angleTo(ax, ay, bx, by) { return Math.round((Math.atan2(by - ay, bx - ax) / (2 * Math.PI)) * FULL) & (FULL - 1); }
function angDiff(a, b) { let d = (b - a) & (FULL - 1); return d > FULL / 2 ? d - FULL : d; }
function tileOpen(tx, ty) {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
  return (rules.terrainSpeed[map.terrain[ty * map.width + tx]] ?? 0) > 0;
}
function passableAt(x, y) { return tileOpen(Math.floor(x / FP), Math.floor(y / FP)); }
function hasLOS(ax, ay, bx, by) {
  const d = dist(ax, ay, bx, by), n = Math.max(1, Math.ceil(d / (FP * 0.5)));
  for (let i = 1; i < n; i++) {
    const t = i / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
    if (!passableAt(x, y)) return false;
  }
  return true;
}
function friendlyInLine(u, tx, ty, units) {
  const vx = tx - u.x, vy = ty - u.y, L2 = vx * vx + vy * vy;
  if (L2 < 1) return false;
  for (const f of units) {
    if (!f.alive || f.id === u.id) continue;
    const t = ((f.x - u.x) * vx + (f.y - u.y) * vy) / L2;
    if (t <= 0.05 || t >= 0.98) continue;
    const px = u.x + vx * t, py = u.y + vy * t;
    if (dist(f.x, f.y, px, py) < FP * 1.1) return true;
  }
  return false;
}

function leadPoint(u, c, shellSpeed) {
  if (!shellSpeed || !c) return [c.x, c.y];
  const d = dist(u.x, u.y, c.x, c.y);
  const ft = d / Math.max(1, shellSpeed);
  const rad = ((c.heading || 0) / FULL) * 2 * Math.PI;
  const sp = c.speed || 0;
  return [Math.round(c.x + Math.cos(rad) * sp * ft), Math.round(c.y + Math.sin(rad) * sp * ft)];
}
function pickHeading(u, gx, gy) {
  const base = angleTo(u.x, u.y, gx, gy);
  const offsets = [0, 341, -341, 683, -683, 1024, -1024];
  for (const off of offsets) {
    const a = (base + off) & (FULL - 1), rad = (a / FULL) * 2 * Math.PI;
    const px = u.x + Math.cos(rad) * FP * 2.0, py = u.y + Math.sin(rad) * FP * 2.0;
    if (passableAt(px, py)) return a;
  }
  return base;
}
function pickObjectiveIndex(u, kind, allUnits) {
  // APC prefers the heaviest nearby point; MBT takes the next highest value point.
  let best = -1, bestScore = -1;
  for (let i = 0; i < objectives.length; i++) {
    const o = objectives[i];
    const d = dist(u.x, u.y, o.x, o.y) / FP;
    const ally = allUnits ? allUnits.filter(f => f.alive && f.id !== u.id && role[f.id] && role[f.id].obj === i).length : 0;
    let score = o.weight * 3 / (5 + d);
    if (kind === "apc") score *= o.weight >= 2 ? 2.2 : 1.1;
    if (ally) score *= 0.42;
    if (score > bestScore) { bestScore = score; best = i; }
  }
  return best;
}

const navCache = new Map();
function tilePassable(tx, ty) {
  return tx >= 0 && ty >= 0 && tx < map.width && ty < map.height && (rules.terrainSpeed[map.terrain[ty * map.width + tx]] ?? 0) > 0;
}
function bfsField(gx, gy, id) {
  const key = id + ":" + gx + "," + gy;
  const hit = navCache.get(id);
  if (hit && hit.key === key) return hit.field;
  const W = map.width, H = map.height, N = W * H;
  const field = new Int16Array(N).fill(-1);
  const q = new Int32Array(N);
  let head = 0, tail = 0;
  let sx = Math.max(0, Math.min(W - 1, gx)), sy = Math.max(0, Math.min(H - 1, gy));
  // snap goal to nearest passable tile
  if (!tilePassable(sx, sy)) {
    let found = false;
    for (let r = 1; r < 8 && !found; r++) {
      for (let dy = -r; dy <= r && !found; dy++) for (let dx = -r; dx <= r; dx++) {
        if (tilePassable(sx + dx, sy + dy)) { sx += dx; sy += dy; found = true; break; }
      }
    }
    if (!found) return null;
  }
  const si = sy * W + sx; field[si] = 0; q[tail++] = si;
  while (head < tail) {
    const i = q[head++], x = i % W, y = (i / W) | 0, nd = field[i] + 1;
    for (let k = 0; k < 4; k++) {
      const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (field[j] !== -1 || !tilePassable(nx, ny)) continue;
      field[j] = nd; q[tail++] = j;
    }
  }
  navCache.set(id, { key, field });
  return field;
}
function waypointField(u, field) {
  const W = map.width, H = map.height;
  let ux = Math.max(0, Math.min(W - 1, Math.floor(u.x / FP)));
  let uy = Math.max(0, Math.min(H - 1, Math.floor(u.y / FP)));
  if (!field || field[uy * W + ux] < 0) return null;
  for (let step = 0; step < 2; step++) {
    const cur = field[uy * W + ux];
    if (cur <= 0) break;
    let bx = ux, by = uy, bv = cur;
    for (let k = 0; k < 4; k++) {
      const nx = ux + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = uy + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const v = field[ny * W + nx];
      if (v >= 0 && v < bv) { bv = v; bx = nx; by = ny; }
    }
    if (bx === ux && by === uy) break;
    ux = bx; uy = by;
  }
  return [ux * FP + FP / 2, uy * FP + FP / 2];
}
function isInside(u, o) { return dist(u.x, u.y, o.x, o.y) <= (o.radius || 0) * 0.80; }

globalThis.controller = {
  draft(h) {
    const d = h.draft;
    if (!d) return undefined;
    const picks = ["mbt", "mbt", "scout", "scout"];
    const cost = picks.reduce((c, k) => c + (d.costs[k] ?? 99), 0);
    return cost <= d.budget && picks.every(k => d.roster.includes(k)) ? picks : undefined;
  },
  hello(h) {
    rules = h.rules; map = h.map; side = h.side;
    objectives = h.objectives || [];
    spawn = h.spawn || null;
    role = {};
    objFields = [];
    for (let i = 0; i < objectives.length; i++) {
      const o = objectives[i];
      objFields[i] = bfsField(Math.floor(o.x / FP), Math.floor(o.y / FP), "obj" + i);
    }
  },
  tick(o) {
    const units = o.units.filter(u => u.alive);
    // Initial role assignment + dynamic reassignment if a point falls.
    for (const u of units) {
      if (!role[u.id]) role[u.id] = { kind: u.kind, obj: pickObjectiveIndex(u, u.kind, units) };
    }
    // If an APC's point is already held by a friendly MBT and another point is unheld, rebalance.
    const orders = [];
    for (const u of units) {
      const spec = rules.units[u.kind];
      const gun = spec.gun || {};
      const r = role[u.id];
      let obj = objectives[r.obj];
      // Re-pick if objective missing or we already own it and it's an MBT with an unheld alternative.
      if (!obj) { r.obj = pickObjectiveIndex(u, u.kind, units); obj = objectives[r.obj]; }
      const order = { id: u.id };
      // choose target: nearest visible contact, preferring soft/high-value targets in range
      let target = null, best = Infinity;
      for (const c of (o.contacts || [])) {
        const d = dist(u.x, u.y, c.x, c.y);
        let w = d;
        if (u.kind === "mbt") w = d * (c.hpFrac > 32000 ? 0.9 : 1.1);
        if (w < best) { best = w; target = c; }
      }
      let shooting = false;
      if (target) {
        const dTiles = best / FP;
        if (u.kind === "mbt") {
          if (dTiles <= gun.maxRange / FP * 0.94 && dTiles >= 1.2) {
            shooting = true;
            const lp = leadPoint(u, target, gun.shellSpeed);
            order.aimAt = lp;
            const ang = angleTo(u.x, u.y, lp[0], lp[1]);
            order.turret = ang;
            const aimed = Math.abs(angDiff(u.turret, ang)) <= Math.max(13, gun.aimTolerance);
            const blockedByFriend = friendlyInLine(u, lp[0], lp[1], units);
            if (!blockedByFriend && u.ammo !== 0 && u.reload === 0 && aimed) order.fire = true;
            if (dTiles < 5.5) {
              const away = (angleTo(target.x, target.y, u.x, u.y)) & (FULL - 1);
              if (o.canMove) {
                const d = angDiff(u.heading, away);
                order.steer = Math.max(-FP, Math.min(FP, Math.round((d / spec.turnRate) * FP)));
                order.throttle = Math.round(FP * 0.7);
              }
            }
          }
        } else if (u.kind === "apc") {
          if (dTiles <= gun.maxRange / FP * 0.9 && dTiles >= 1.2) {
            shooting = true;
            const lp = leadPoint(u, target, gun.shellSpeed);
            order.aimAt = lp;
            const ang = angleTo(u.x, u.y, lp[0], lp[1]);
            const aimed = Math.abs(angDiff(u.turret, ang)) <= gun.aimTolerance;
            const blockedByFriend = friendlyInLine(u, lp[0], lp[1], units);
            if (!blockedByFriend && u.reload === 0 && aimed) order.fire = true;
          }
        } else if (u.kind === "scout") {
          if (dTiles <= gun.maxRange / FP * 0.85 && dTiles >= 1.0) {
            shooting = true;
            const lp = leadPoint(u, target, gun.shellSpeed);
            const ang = angleTo(u.x, u.y, lp[0], lp[1]);
            if (o.canMove && dTiles < 7) {
              const d = angDiff(u.heading, ang);
              order.steer = Math.max(-FP, Math.min(FP, Math.round((d / spec.turnRate) * FP)));
              order.throttle = Math.abs(d) < 80 ? 0 : Math.round(FP * 0.15);
            }
            const aimed = Math.abs(angDiff(u.heading, ang)) <= gun.aimTolerance;
            if (u.reload === 0 && aimed && !friendlyInLine(u, lp[0], lp[1], units)) order.fire = true;
          }
        } else if (u.kind === "artillery") {
          if (dTiles >= gun.minRange / FP * 1.05 && dTiles <= gun.maxRange / FP * 0.92 && u.ammo !== 0) {
            // lead the target by shell travel ticks
            const flight = 40 + 0.05 * gun.maxRange / FP * 0; // base handled below with distance
            const ft = 40 + 0.05 * dTiles;
            const rad = (target.heading / FULL) * 2 * Math.PI;
            const px = target.x + Math.cos(rad) * (target.speed || 0) * ft;
            const py = target.y + Math.sin(rad) * (target.speed || 0) * ft;
            const nearFriend = units.some(f => f.alive && f.id !== u.id && dist(f.x, f.y, px, py) < FP * 3.4);
            if (!nearFriend) {
              shooting = true;
              if (u.reload === 0) order.fire = [Math.round(px), Math.round(py)];
            }
          }
        } else if (u.kind === "missile") {
          if (dTiles >= gun.minRange / FP && dTiles <= gun.maxRange / FP * 0.95 && u.ammo !== 0) {
            shooting = true;
            order.target = target.id;
            if (u.reload === 0 && (u.lockTicks || 0) >= (gun.lockTicks || 40)) order.fire = true;
          }
        } else if (u.kind === "engineer") {
          if (dTiles <= (spec.secondary ? spec.secondary.maxRange / FP : 8) && dTiles >= 0.8) {
            shooting = true;
          }
        }
      }

      // Movement toward assigned objective (APC parks inside; MBT overwatches nearby).
      const holdMbt = u.kind === "mbt" && shooting && target && best / FP <= gun.maxRange / FP * 0.5 && best / FP >= 5.5;
      if (o.canMove && !holdMbt) {
        let gx = obj ? obj.x : Math.floor(map.width / 2) * FP;
        let gy = obj ? obj.y : Math.floor(map.height / 2) * FP;
        if (obj && (u.kind === "artillery" || u.kind === "missile")) {
          const dgo = dist(u.x, u.y, gx, gy) / FP;
          if (dgo < 11) { gx = u.x; gy = u.y; }
        }
        const inside = obj && isInside(u, obj);
        if (inside && (u.kind === "apc" || (u.kind === "mbt" && !(target && shooting)))) { gx = u.x; gy = u.y; }
        // MBT pushes toward a visible target if it has no point to take or is close.
        if (u.kind === "mbt" && target && best < FP * 9 && !inside) { gx = target.x; gy = target.y; }
        const dGoal = dist(u.x, u.y, gx, gy);
        if (dGoal > FP * 0.5) {
          // If target is close and visible, steer directly (combat); else BFS waypoint.
          let wp = [gx, gy];
          const viaEnemy = u.kind === "mbt" && target && best < FP * 8;
          if (!viaEnemy && obj && gx === obj.x && gy === obj.y) {
            const wf = objFields[r.obj] ? waypointField(u, objFields[r.obj]) : null;
            if (wf) wp = wf;
          }
          let want = pickHeading(u, wp[0], wp[1]);
          if (u.blocked) {
            order.throttle = -Math.round(FP * 0.8);
            order.steer = FP * 0.8;
          } else {
            const d = angDiff(u.heading, want);
            const near = obj && dist(u.x, u.y, obj.x, obj.y) < (obj.radius || 0) * 1.25;
            order.steer = Math.max(-FP, Math.min(FP, Math.round((d / Math.max(1, spec.turnRate)) * FP)));
            order.throttle = Math.abs(d) > 700 ? Math.round(FP * 0.3) : Math.round(FP * (near ? 0.6 : 1));
          }
        } else {
          order.throttle = 0;
        }
      }
      if (holdMbt && o.canMove) { order.throttle = 0; order.steer = 0; }
      if (shooting && u.kind === "artillery" && o.canMove) { order.throttle = 0; order.steer = 0; }
      orders.push(order);
    }
    return { units: orders };
  },
};
