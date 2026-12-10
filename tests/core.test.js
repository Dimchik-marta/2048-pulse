// Логические тесты ядра: node tests/core.test.js
// Ядро извлекается прямо из index.html между маркерами CORE START / CORE END,
// поэтому тесты всегда проверяют тот код, который реально shipped.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const core = html.split("// CORE START")[1].split("// CORE END")[0].replace(/^[^\n]*\n/, "");
const sandbox = {};
new Function("exports", core + "\n; Object.assign(exports,{SIZE,zeros,moveGrid,canMove,emptyCells,maxTile});")(sandbox);
const { moveGrid, canMove, maxTile, emptyCells } = sandbox;

let fails = 0;
function eq(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { fails++; console.log(`FAIL ${name}\n  got      ${a}\n  expected ${e}`); }
  else console.log(`ok   ${name}`);
}
const G = (rows) => rows.map((r) => r.slice());
const rowOf = (g, i) => g[i].slice();
const colOf = (g, c) => g.map((r) => r[c]);

let r = moveGrid(G([[2,2,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("2 2 -> 4", rowOf(r.grid,0), [4,0,0,0]);
eq("gained 2+2", r.gained, 4);
eq("merges", r.merges, 1);
eq("changed", r.changed, true);

r = moveGrid(G([[2,2,2,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("2 2 2 2 left", rowOf(r.grid,0), [4,4,0,0]);
eq("combo pays 4 + 6", r.gained, 10);

r = moveGrid(G([[2,2,2,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "right");
eq("2 2 2 2 right", rowOf(r.grid,0), [0,0,4,4]);

r = moveGrid(G([[2,2,4,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("no double merge in one move", rowOf(r.grid,0), [4,4,0,0]);

r = moveGrid(G([[4,4,8,8],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("4 4 8 8 left", rowOf(r.grid,0), [8,16,0,0]);
eq("4 4 8 8 gained (8 + 16*1.5)", r.gained, 32);

r = moveGrid(G([[0,0,2,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("gap fill", rowOf(r.grid,0), [4,0,0,0]);

r = moveGrid(G([[2,0,0,2],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "left");
eq("distant merge", rowOf(r.grid,0), [4,0,0,0]);

r = moveGrid(G([[2,0,0,0],[2,0,0,0],[4,0,0,0],[4,0,0,0]]), "down");
eq("down merges to bottom", colOf(r.grid,0), [0,0,4,8]);

r = moveGrid(G([[2,0,0,0],[2,0,0,0],[4,0,0,0],[4,0,0,0]]), "up");
eq("up merges to top", colOf(r.grid,0), [4,8,0,0]);

r = moveGrid(G([[0,0,0,0],[2,0,0,0],[2,0,0,0],[2,0,0,0]]), "up");
eq("up triple", colOf(r.grid,0), [4,2,0,0]);

r = moveGrid(G([[2,4,8,16],[0,0,0,0],[0,0,0,0],[0,0,0,0]]), "up");
eq("no-op up", r.changed, false);
eq("no-op gained", r.gained, 0);

r = moveGrid(G([[2,4,8,16],[4,8,16,32],[8,16,32,64],[16,32,64,128]]), "left");
eq("full board lock", r.changed, false);

// Согласованность карты перемещений: её использует рендер анимаций.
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
eq("move map is consistent", bad, 0);
eq("every tile accounted for", r.moves.length, 10);
eq("targets cover result board", allTargets.size, r.grid.flat().filter(Boolean).length);
eq("survivors are originals", r.moves.filter((m) => m.merged).length, 5);

eq("canMove empty", canMove(G([[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]])), true);
eq("canMove checker", canMove(G([[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]])), false);
eq("canMove pair", canMove(G([[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,4]])), true);

eq("maxTile", maxTile(G([[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,1024]])), 1024);
eq("emptyCells", emptyCells(G([[2,0,0,0],[0,0,0,0],[0,0,0,3],[0,0,0,0]])).length, 14);

// Инвариант: ни одно слияние не создаёт и не теряет очки на плитках.
const sum = (g) => g.flat().reduce((a, b) => a + b, 0);
let broken = 0;
for (let i = 0; i < 500; i++) {
  let g = G([[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]]);
  let total = 0;
  for (let step = 0; step < 60; step++) {
    const cells = emptyCells(g);
    if (cells.length) {
      const [rr, cc] = cells[(Math.random() * cells.length) | 0];
      g[rr][cc] = Math.random() < 0.9 ? 2 : 4;
      total += g[rr][cc];
    }
    g = moveGrid(g, ["left","right","up","down"][(Math.random() * 4) | 0]).grid;
    if (sum(g) !== total) { broken++; break; }
  }
}
eq("invariant: tile sum preserved over random games", broken, 0);

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
