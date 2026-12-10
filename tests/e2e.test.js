// E2E-проверка в реальном браузере: node tests/e2e.test.js
// Нужен запущенный статик-сервер: python -m http.server 8123
// Таблица рекордов проверяется на локальном стабе с тем же контрактом, что у textdb,
// чтобы тесты не писали в боевой зачёт.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const GAME_URL = process.env.GAME_URL || "http://localhost:8123/index.html";
const STUB_PORT = 8124;
const SHOTS = path.join(__dirname, "..", "shots");
fs.mkdirSync(SHOTS, { recursive: true });

let fails = 0;
const digits = (text) => String(text).replace(/\D/g, "");
const ok = (name, cond, extra = "") => {
  if (cond) console.log("ok   " + name);
  else { fails++; console.log("FAIL " + name + (extra ? " -> " + extra : "")); }
};

function startStub() {
  const data = new Map();
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://localhost");
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    if (u.pathname.startsWith("/update")) {
      const key = u.searchParams.get("key");
      const value = u.searchParams.get("value");
      if (key && value != null) data.set(key, value);
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      res.end('{"status":1}');
      return;
    }
    const key = u.pathname.replace(/^\//, "");
    res.writeHead(200, { ...cors, "Content-Type": "text/plain;charset=UTF-8" });
    res.end(data.get(key) || "");
  });
  return new Promise((resolve) => server.listen(STUB_PORT, () => resolve({ server, data })));
}

const stubConfig = {
  lbBase: `http://localhost:${STUB_PORT}`,
  lbApi: `http://localhost:${STUB_PORT}`,
  lbTimeout: 3000,
};

(async () => {
  const { server, data } = await startStub();
  const browser = await chromium.launch();
  const errors = [];

  const open = async (viewport, extra) => {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2, ...extra });
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.addInitScript((cfg) => { window.PULSE_CONFIG = cfg; }, stubConfig);
    await page.goto(GAME_URL, { waitUntil: "networkidle" });
    return page;
  };

  const page = await open({ width: 1280, height: 900 });

  // ---------- режимы ----------
  ok("4x4 по умолчанию: 16 клеток", (await page.locator("#cells > div").count()) === 16);
  ok("две стартовые плитки", (await page.locator(".tile").count()) === 2);
  ok("подпись режима показывает цель", digits(await page.locator("#footHint").innerText()).includes("2048"));

  await page.locator('#modes button[data-size="5"]').click();
  await page.waitForTimeout(200);
  ok("5x5: 25 клеток", (await page.locator("#cells > div").count()) === 25);
  ok("5x5: цель 4096", digits(await page.locator("#footHint").innerText()).includes("4096"));
  ok("5x5: сброс очков", (await page.locator("#score").innerText()) === "0");

  await page.locator('#modes button[data-size="6"]').click();
  await page.waitForTimeout(200);
  ok("6x6: 36 клеток", (await page.locator("#cells > div").count()) === 36);
  ok("6x6: цель 8192", digits(await page.locator("#footHint").innerText()).includes("8192"));

  for (const key of ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowDown"]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(180);
  }
  ok("6x6: ходы работают", Number(await page.locator("#score").innerText()) > 0);
  await page.screenshot({ path: `${SHOTS}/6-6x6.png` });

  // рекорд каждого режима независим
  const best6 = Number(await page.locator("#best").innerText());
  await page.locator('#modes button[data-size="4"]').click();
  await page.waitForTimeout(200);
  ok("рекорд 4x4 не унаследован от 6x6", Number(await page.locator("#best").innerText()) !== best6 || best6 === 0);

  // режим запоминается после перезагрузки
  await page.locator('#modes button[data-size="6"]').click();
  await page.waitForTimeout(150);
  await page.reload({ waitUntil: "networkidle" });
  ok("режим восстановлен после reload", (await page.locator("#cells > div").count()) === 36);

  // ---------- отправка рекорда ----------
  await page.evaluate(() => {
    state.size = 4;
    state.grid = [[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]];
    state.els = zeros(4);
    state.score = 5120;
    state.moves = 240;
    state.won = false;
    state.over = false;
    state.submitted = false;
    buildCells();
    rebuild();
    measure();
  });
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(350);
  ok("проигрыш открывает оверлей", await page.locator("#overlay").isVisible());
  ok("форма отправки видна", await page.locator("#submitBlock").isVisible());

  await page.locator("#nick").fill("Тестер <b>");
  await page.locator("#submitBtn").click();
  await page.waitForFunction(() => /общем зачёте|отправлен/i.test(document.getElementById("submitStatus").textContent), null, { timeout: 8000 });
  const status = await page.locator("#submitStatus").innerText();
  ok("отправка прошла успешно", /№1|отправлен/i.test(status), status);

  const stored = data.get("pulse2048-v1-m4") || "";
  ok("стаб получил запись", stored.includes("5120"), stored.slice(0, 80));
  ok("ник очищен от HTML", !stored.includes("<b>"), stored.slice(0, 120));
  ok("ник сохранён локально", (await page.evaluate(() => localStorage.getItem("pulse.name"))) === '"Тестер b"');
  await page.screenshot({ path: `${SHOTS}/7-submitted.png` });

  // повторная отправка той же партии блокируется
  ok("кнопка отправки гаснет после успеха", await page.locator("#submitBtn").isDisabled());
  ok("кнопка подтверждает отправку", /Отправлено/.test(await page.locator("#submitBtn").innerText()));

  // ---------- панель рекордов ----------
  await page.locator("#closeRecords").count();
  await page.locator("#records").click();
  await page.waitForTimeout(600);
  ok("панель рекордов открылась", await page.locator("#recordsSheet").isVisible());
  const globalRows = await page.locator("#lbList li").count();
  ok("общий зачёт показывает запись", globalRows >= 1, globalRows);
  ok("в списке есть наш ник", (await page.locator("#lbList").innerText()).includes("Тестер"));
  await page.screenshot({ path: `${SHOTS}/8-records.png` });

  await page.locator('#lbTabs button[data-tab="local"]').click();
  await page.waitForTimeout(300);
  ok("локальная вкладка показывает результат", (await page.locator("#lbList").innerText()).includes("5"));
  ok("подпись локальной вкладки", /устройстве/i.test(await page.locator("#lbNote").innerText()));

  await page.locator('#lbModes button[data-size="6"]').click();
  await page.waitForTimeout(400);
  ok("переключение режима в таблице работает", await page.locator("#lbModes button.on").getAttribute("data-size") === "6");

  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  ok("Escape закрывает панель", await page.locator("#recordsSheet").isHidden());

  // ---------- офлайн-фоллбэк ----------
  const offlineCfg = { lbBase: "http://localhost:59999", lbApi: "http://localhost:59999", lbTimeout: 1200 };

  // (а) сервер мёртв, но есть офлайн-снимок — показываем его
  const withSnap = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await withSnap.addInitScript((cfg) => { window.PULSE_CONFIG = cfg; }, offlineCfg);
  await withSnap.route("**/leaderboard/4.json*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ v: 1, scores: [{ n: "Снимок", s: 4096, t: 1 }] }),
    }));
  await withSnap.goto(GAME_URL, { waitUntil: "networkidle" });
  await withSnap.locator("#records").click();
  await withSnap.waitForFunction(() => document.getElementById("lbList").textContent.includes("Снимок"), null, { timeout: 8000 });
  ok("при мёртвом сервере показывается офлайн-снимок",
     (await withSnap.locator("#lbList").innerText()).includes("Снимок"));
  await withSnap.close();

  // (б) сервер мёртв и снимка нет — честное сообщение об ошибке
  const offline = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await offline.addInitScript((cfg) => { window.PULSE_CONFIG = cfg; }, offlineCfg);
  await offline.route("**/leaderboard/**", (route) => route.abort());
  await offline.goto(GAME_URL, { waitUntil: "networkidle" });
  await offline.locator("#records").click();
  await offline.waitForTimeout(2500);
  ok("при полной недоступности таблица не падает", await offline.locator("#recordsSheet").isVisible());
  ok("показано сообщение о недоступности",
     /недоступен|нет связи/i.test(await offline.locator("#lbList").innerText() + await offline.locator("#lbNote").innerText()),
     await offline.locator("#lbList").innerText() + " | " + await offline.locator("#lbNote").innerText());
  await offline.close();

  // ---------- мобильный 6x6 ----------
  const mobile = await open({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await mobile.locator('#modes button[data-size="6"]').click();
  await mobile.waitForTimeout(300);
  const box = await mobile.locator("#board").boundingBox();
  ok("6x6 влезает по ширине телефона", box.width <= 374, box.width);
  ok("6x6 влезает по высоте телефона", box.y + box.height <= 844, Math.round(box.y + box.height));
  await mobile.screenshot({ path: `${SHOTS}/9-mobile-6x6.png` });

  await mobile.evaluate(() => {
    const b = document.getElementById("board");
    const r = b.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    b.dispatchEvent(new PointerEvent("pointerdown", { clientX: cx + 100, clientY: cy, bubbles: true, pointerId: 1 }));
    window.dispatchEvent(new PointerEvent("pointerup", { clientX: cx - 100, clientY: cy, bubbles: true, pointerId: 1 }));
  });
  await mobile.waitForTimeout(400);
  ok("свайп на 6x6 без ошибок", errors.length === 0, errors.join(" | "));

  // ---------- клавиши ----------
  await page.locator("#recordsSheet").isHidden();
  await page.locator("#restart").click();
  await page.keyboard.press("3");
  await page.waitForTimeout(200);
  ok("клавиша 3 включает 6x6", (await page.locator("#cells > div").count()) === 36);
  await page.keyboard.press("2");
  await page.waitForTimeout(200);
  ok("клавиша 2 включает 5x5", (await page.locator("#cells > div").count()) === 25);
  await page.keyboard.press("ArrowDown");
  ok("стрелки не прокручивают страницу", (await page.evaluate(() => window.scrollY)) === 0);

  ok("нет ошибок в консоли", errors.length === 0, errors.join(" | "));

  await browser.close();
  server.close();
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})();
