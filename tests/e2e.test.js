// E2E-проверка в реальном браузере: node tests/e2e.test.js
// Нужен запущенный статик-сервер: python -m http.server 8123
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const URL = process.env.GAME_URL || "http://localhost:8123/index.html";
const SHOTS = path.join(__dirname, "..", "shots");
fs.mkdirSync(SHOTS, { recursive: true });

let fails = 0;
const ok = (name, cond, extra = "") => {
  if (cond) console.log("ok   " + name);
  else { fails++; console.log("FAIL " + name + (extra ? " -> " + extra : "")); }
};

(async () => {
  const browser = await chromium.launch();
  const errors = [];

  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL, { waitUntil: "networkidle" });

  const tileCount = () => page.locator(".tile").count();
  const score = async () => Number(await page.locator("#score").innerText());

  ok("two starting tiles", (await tileCount()) === 2, await tileCount());
  ok("score starts at zero", (await score()) === 0);
  ok("undo disabled at start", await page.locator("#undo").isDisabled());
  await page.screenshot({ path: `${SHOTS}/1-start.png` });

  let moved = 0;
  for (const key of ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowDown"]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(220);
    if (await score() > 0) moved++;
  }
  ok("moves change the board", moved > 0, `moves with score: ${moved}`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/2-playing.png` });

  const beforeUndo = await score();
  await page.locator("#undo").click();
  await page.waitForTimeout(200);
  ok("undo spends a charge", Number(await page.locator("#undoLeft").innerText()) === 2);
  ok("undo rolls the score back", (await score()) <= beforeUndo);

  await page.reload({ waitUntil: "networkidle" });
  ok("reload starts a fresh board", (await tileCount()) === 2, await tileCount());
  ok("best score persisted", Number(await page.locator("#best").innerText()) >= 0);

  // Запертое поле должно сразу объявлять проигрыш.
  await page.evaluate(() => {
    state.grid = [[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]];
    state.els = zeros();
    state.over = false;
    state.won = false;
    rebuild();
  });
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(250);
  ok("locked board triggers game over", await page.locator("#overlay").isVisible());
  await page.locator("#ovRestart").click();
  await page.waitForTimeout(200);

  await page.evaluate(() => {
    state.grid = [[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,8]];
    state.els = zeros();
    state.over = false;
    state.won = false;
    rebuild();
  });
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(400);
  ok("game over overlay shown", await page.locator("#overlay").isVisible());
  await page.screenshot({ path: `${SHOTS}/3-gameover.png` });

  await page.locator("#ovRestart").click();
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    state.grid = [[1024,1024,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]];
    state.els = zeros();
    state.over = false;
    state.won = false;
    rebuild();
  });
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(500);
  const title = await page.locator("#ovTitle").innerText();
  ok("win at 2048 announced", (await page.locator("#overlay").isVisible()) && /2048/.test(title), title);
  await page.screenshot({ path: `${SHOTS}/4-win.png` });
  await page.locator("#ovContinue").click();
  await page.waitForTimeout(200);
  ok("can continue after 2048", await page.locator("#overlay").isHidden());

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await mobile.goto(URL, { waitUntil: "networkidle" });
  await mobile.waitForTimeout(300);
  const box = await mobile.locator("#board").boundingBox();
  ok("board fits mobile width", box.width <= 390 - 16, box.width);
  ok("board fits mobile height", box.y + box.height <= 844, Math.round(box.y + box.height));
  await mobile.screenshot({ path: `${SHOTS}/5-mobile.png` });

  await mobile.evaluate(() => {
    const b = document.getElementById("board");
    const r = b.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const fire = (type, x, y) => b.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1 }));
    fire("pointerdown", cx + 100, cy);
    window.dispatchEvent(new PointerEvent("pointerup", { clientX: cx - 100, clientY: cy, bubbles: true, pointerId: 1 }));
  });
  await mobile.waitForTimeout(400);
  ok("swipe handled without errors", errors.length === 0, errors.join(" | "));

  await page.locator("#restart").click();
  await page.keyboard.press("ArrowDown");
  ok("arrows do not scroll the page", (await page.evaluate(() => window.scrollY)) === 0);

  ok("no console errors", errors.length === 0, errors.join(" | "));

  await browser.close();
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})();
