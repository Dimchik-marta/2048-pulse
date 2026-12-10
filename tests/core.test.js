// Логические тесты ядра: node tests/core.test.js
// Ядро извлекается прямо из index.html между маркерами CORE START / CORE END,
// поэтому тесты всегда проверяют тот код, который реально shipped.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const core = html.split("// CORE START")[1].split("// CORE END")[0].replace(/^[^\n]*\n/, "");
const sandbox = {};
new Function("exports", core + "\n; Object.assign(exports,{zeros,moveGrid,canMove,emptyCells,maxTile,comboMultiplier,isPlausibleScore,SCORE_CAP});")(sandbox);
const { zeros, moveGrid, canMove, emptyCells, maxTile, comboMultiplier, isPlausibleScore } = sandbox;

let fails = 0;
function eq(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { fails++; console.log(`FAIL ${name}\n  got      ${a}\n  expected ${e}`); }
  else console.log(`ok   ${name}`);
}
const G = (rows) => rows.map((r) => r.slice());
const rowOf = (g, i) => g[i].slice();
const colOf = (g, c) => g.map((r) => r[c]);

// ---------- комбо ----------
eq("combo 1 merge = base", comboMultiplier(1), 1);
eq("combo 2 merges = x1.5", comboMultiplier(2), 1.5);
eq("combo 3 merges = x2", comboMultiplier(3), 2);
eq("combo caps at x2", comboMultiplier(7), 2);

// ---------- 4x4: канонические сценарии ----------
let r = moveGrid(G([[2,2,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("4x4 2 2 -> 4", rowOf(r.grid,0), [4,0,0,0]);
eq("4x4 gained 2+2", r.gained, 4);
eq("4x4 merges", r.merges, 1);
eq("4x4 changed", r.changed, true);

r = moveGrid(G([[2,2,2,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("4x4 2 2 2 2 left", rowOf(r.grid,0), [4,4,0,0]);
eq("4x4 combo pays 4 + 6", r.gained, 10);

r = moveGrid(G([[2,2,2,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "right");
eq("4x4 2 2 2 2 right", rowOf(r.grid,0), [0,0,4,4]);

r = moveGrid(G([[2,2,4,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("4x4 no double merge in one move", rowOf(r.grid,0), [4,4,0,0]);

r = moveGrid(G([[4,4,8,8],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("4x4 4 4 8 8 left", rowOf(r.grid,0), [8,16,0,0]);
eq("4x4 4 4 8 8 gained (8 + 16*1.5)", r.gained, 32);

r = moveGrid(G([[0,0,2,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("4x4 gap fill", rowOf(r.grid,0), [4,0,0,0]);

r = moveGrid(G([[2,0,0,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("4x4 distant merge", rowOf(r.grid,0), [4,0,0,0]);

r = moveGrid(G([[2,0,0,0],[2,0,0,0],[4,0,0,0],[4,0,0,0]]), "down");
eq("4x4 down merges to bottom", colOf(r.grid,0), [0,0,4,8]);

r = moveGrid(G([[2,0,0,0],[2,0,0,0],[4,0,0,0],[4,0,0,0]]), "up");
eq("4x4 up merges to top", colOf(r.grid,0), [4,8,0,0]);

r = moveGrid(G([[0,0,0,0],[2,0,0,0],[2,0,0,0],[2,0,0,0]]), "up");
eq("4x4 up triple", colOf(r.grid,0), [4,2,0,0]);

r = moveGrid(G([[2,4,8,16],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "up");
eq("4x4 no-op up", r.changed, false);
eq("4x4 no-op gained", r.gained, 0);

r = moveGrid(G([[2,4,8,16],[4,8,16,32],[8,16,32,64],[16,32,64,128]]), "left");
eq("4x4 full board lock", r.changed, false);

// карта перемещений (её использует рендер анимаций)
const before = G([[2,2,4,4],[8,8,0,0],[2,0,2,0],[0,16,0,16]]);
r = moveGrid(before, "left");
const placedFrom = (list, r0, c0) => list.some((m) => !m.merged && m.from[0] === r0 && m.from[1] === c0);
let bad = 0;
const plainTargets = new Set();
const allTargets = new Set();
for (const m of r.moves) {
  allTargets.add(m.to.join(","));
  if (!m.merged) {
    if (plainTargets.has(m.to.join(","))) bad++;
    plainTargets.add(m.to.join(","));
    if (!(r.grid[m.to[0]][m.to[1]] >= m.value)) bad++;
  } else {
    const [sr, sc] = m.survivor;
    if (before[sr][sc] !== m.value) bad++;
    if (r.grid[m.to[0]][m.to[1]] !== m.value * 2) bad++;
    if (!placedFrom(r.moves, sr, sc)) bad++;
  }
}
eq("4x4 move map is consistent", bad, 0);
eq("4x4 every tile accounted for", r.moves.length, 10);
eq("4x4 targets cover result board", allTargets.size, r.grid.flat().filter(Boolean).length);

// ---------- 5x5 и 6x6 ----------
for (const n of [5, 6]) {
  const g = zeros(n);
  g[n - 1][0] = 2;
  g[n - 1][1] = 2;
  const res = moveGrid(g, "left");
  eq(`${n}x${n} merges a pair`, res.grid[n - 1][0], 4);
  eq(`${n}x${n} board size kept`, res.grid.length, n);
  eq(`${n}x${n} grid stays square`, res.grid.every((rw) => rw.length === n), true);
  eq(`${n}x${n} gained`, res.gained, 4);

  const corner = zeros(n);
  corner[n - 1][n - 1] = 8;
  corner[n - 2][n - 1] = 8;
  const cres = moveGrid(corner, "down");
  eq(`${n}x${n} merges at far corner`, cres.grid[n - 1][n - 1], 16);
  eq(`${n}x${n} corner merge is scored`, cres.gained, 16);

  // без пар на заполненном поле ходов нет (шахматная раскладка 2/4)
  const locked = Array.from({ length: n }, (_, r0) =>
    Array.from({ length: n }, (_, c0) => ((r0 + c0) % 2 === 0 ? 2 : 4))
  );
  eq(`${n}x${n} locked board detected`, canMove(locked), false);

  const sum = (grid) => grid.flat().reduce((a, b) => a + b, 0);
  let g2 = zeros(n);
  let total = 0;
  let broke = false;
  for (let step = 0; step < 120; step++) {
    const cells = emptyCells(g2);
    if (cells.length) {
      const [rr, cc] = cells[(Math.random() * cells.length) | 0];
      g2[rr][cc] = Math.random() < 0.9 ? 2 : 4;
      total += g2[rr][cc];
    }
    g2 = moveGrid(g2, ["left","right","up","down"][(Math.random() * 4) | 0]).grid;
    if (sum(g2) !== total) { broke = true; break; }
  }
  eq(`${n}x${n} invariant: tile sum preserved`, broke, false);
}

// ---------- утилиты ----------
eq("canMove empty", canMove(zeros(4)), true);
eq("canMove checker 4x4", canMove(G([[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]])), false);
eq("canMove pair 4x4", canMove(G([[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,4]])), true);
eq("maxTile", maxTile(G([[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,1024]])), 1024);
eq("emptyCells", emptyCells(G([[2,0,0,0],[0,0,0,0],[0,0,0,3],[0,0,0,0]])).length, 14);
eq("maxTile of empty 6x6", maxTile(zeros(6)), 0);

// ---------- валидация отсылаемых рекордов ----------
eq("score: valid", isPlausibleScore(4, 1234, 256, 120), true);
eq("score: rejects below minimum", isPlausibleScore(4, 2, 2, 1), false);
eq("score: rejects fractional", isPlausibleScore(4, 12.5, 16, 10), false);
eq("score: rejects absurd value", isPlausibleScore(4, 9999999, 2048, 999), false);
eq("score: rejects non power-of-two tile", isPlausibleScore(4, 100, 96, 10), false);
eq("score: rejects negative moves", isPlausibleScore(4, 100, 64, -1), false);
eq("score: 6x6 allows bigger numbers", isPlausibleScore(6, 5000000, 8192, 2000), true);

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
