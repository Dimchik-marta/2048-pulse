// Проверка боевого лидерборда (textdb) через реальный UI. После прогона ключи очищаются.
const { chromium } = require("playwright");

const GAME = process.env.GAME_URL || "http://localhost:8123/index.html";
const BASE = "https://textdb.online";
const API = "https://api.textdb.online";
const KEYS = { 4: "pulse2048-v1-m4", 5: "pulse2048-v1-m5", 6: "pulse2048-v1-m6" };

const read = async (k) => (await fetch(`${BASE}/${k}?t=${Date.now()}`, { cache: "no-store" })).text();
const write = async (k, v) =>
  (await fetch(`${API}/update/?key=${k}&value=${encodeURIComponent(v)}`, { cache: "no-store" })).text();

(async () => {
  let fails = 0;
  const ok = (n, c, x = "") => { if (c) console.log("ok   " + n); else { fails++; console.log("FAIL " + n + " -> " + x); } };

  await write(KEYS[4], JSON.stringify({ v: 1, scores: [] }));

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto(GAME, { waitUntil: "networkidle" });

  // ставим «проигрышное» состояние и отправляем результат в боевой зачёт
  await page.evaluate(() => {
    state.size = 4;
    state.grid = [[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]];
    state.els = zeros(4);
    state.score = 3328;
    state.moves = 180;
    state.won = false;
    state.over = false;
    state.submitted = false;
    buildCells();
    rebuild();
    measure();
  });
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(350);
  await page.locator("#nick").fill("Проба");
  await page.locator("#submitBtn").click();
  await page.waitForFunction(
    () => /общем зачёте|отправлен|недоступен|часто/i.test(document.getElementById("submitStatus").textContent),
    null, { timeout: 12000 }
  );
  const status = await page.locator("#submitStatus").innerText();
  ok("UI-отправка в боевой зачёт", /общем зачёте|отправлен/i.test(status), status);

  const raw = await read(KEYS[4]);
  ok("запись видна на сервере", raw.includes("3328"), raw.slice(0, 100));
  ok("кириллица не побилась", raw.includes("Проба"), raw.slice(0, 100));

  const parsed = JSON.parse(raw);
  ok("формат записи верный", parsed.v === 1 && Array.isArray(parsed.scores) && parsed.scores[0].n === "Проба",
     JSON.stringify(parsed).slice(0, 120));

  // панель рекордов подтягивает ту же запись
  await page.locator("#records").click();
  await page.waitForTimeout(1500);
  const listText = await page.locator("#lbList").innerText();
  ok("общий зачёт в UI показывает запись", listText.includes("Проба"), listText.slice(0, 120));
  ok("очки отформатированы", /\d/.test(listText));

  ok("нет ошибок JS", errs.length === 0, errs.join(" | "));
  await page.screenshot({ path: "shots/10-live-leaderboard.png" });
  await browser.close();

  // чистим тестовые ключи, чтобы в зачёте не осталось мусора
  for (const k of Object.values(KEYS)) await write(k, JSON.stringify({ v: 1, scores: [] }));
  const after = await read(KEYS[4]);
  ok("тестовая запись удалена", JSON.parse(after).scores.length === 0, after);

  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})();
