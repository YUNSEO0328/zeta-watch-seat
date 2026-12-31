// 크롬에 익스텐션을 올려 처음부터 끝까지 눌러 봅니다.
// 제타와 AI에는 접속하지 않고, 준비한 화면과 답변을 돌려줍니다.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
const shots = join(root, "test-results");
mkdirSync(shots, { recursive: true });

const card = (name, profile) => `<div><img src="https://image.zeta-ai.io/profile-image/${encodeURIComponent(name)}.png?w=384"><div class="heading2">${name}</div><div><p>${profile}</p></div></div>`;
const PLOTS = {
  "11111111-1111-4111-8111-111111111111": { title: "막차를 놓친 검객", intro: "검 하나로 서울에 떨어졌다.", cards: card("서백", "나이: 28세\n말수가 적다.") },
  "22222222-2222-4222-8222-222222222222": { title: "3층 편집부", intro: "마감은 어제였다.", cards: card("한이수", "나이: 33세\n까칠한 편집장.") + card("오담", "나이: 27세\n신입 기자.") },
};
const portrait = (seed) => {
  const hue = [...seed].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 9973, 7) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${hue} 55% 62%)"/><stop offset="1" stop-color="hsl(${hue + 40} 50% 28%)"/></linearGradient></defs><rect width="300" height="400" fill="url(#g)"/><circle cx="215" cy="90" r="52" fill="#fff" opacity=".22"/><path d="M40 400C40 300 85 262 128 252V222H172V252C215 262 260 300 260 400Z" fill="hsl(${hue} 35% 18%)"/><ellipse cx="150" cy="172" rx="50" ry="60" fill="hsl(24 55% 80%)"/><path d="M92 190C78 92 118 74 156 76C204 78 222 110 208 190C200 160 190 140 176 134C150 148 118 146 108 142C100 156 98 170 92 190Z" fill="hsl(${hue + 200} 35% 20%)"/></svg>`;
};
const plotUrl = (id) => `https://zeta-ai.io/ko/plots/${id}/profile`;

const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "seat-")), {
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chromium" }),
  headless: true,
  viewport: { width: 400, height: 860 },
  deviceScaleFactor: 2,
  args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`],
});
const errors = [];
try {
  // 캐릭터 이미지 자리에는 이름마다 색이 다른 연습용 그림을 돌려줍니다.
  await context.route("https://image.zeta-ai.io/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: portrait(decodeURIComponent(route.request().url())) }));
  await context.route("https://frame.pingpong.ai/**", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: readFileSync(join(root, "tests/room-page.html"), "utf8") }));
  await context.route("https://zeta-ai.io/**", (route) => {
    if (/\/rooms\//.test(route.request().url())) return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<!doctype html><title>제타</title><body><iframe src="https://frame.pingpong.ai/room" style="width:600px;height:420px"></iframe></body>' });
    if (new URL(route.request().url()).pathname === "/ko") {
      const cards = Object.entries(PLOTS).map(([id, plot]) => `<a href="/ko/plots/${id}/profile" style="display:inline-block;width:220px;height:290px"><img alt="${plot.title}" src="https://image.zeta-ai.io/cover.png" style="width:220px;height:290px"></a>`);
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><title>제타</title><body style="background:#151516">${cards.join(" ")}</body>` });
    }
    const plot = PLOTS[route.request().url().match(/plots\/([^/]+)/)?.[1]];
    if (!plot) return route.fulfill({ status: 404, body: "" });
    const html = readFileSync(join(root, "tests/zeta-page.html"), "utf8");
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: html.replaceAll("__TITLE__", plot.title).replace("__INTRO__", plot.intro).replace("__CARDS__", plot.cards) });
  });
  const requests = [];
  let nextStatus = 200;
  await context.route("https://api.openai.com/**", (route) => {
    requests.push(route.request().postDataJSON());
    if (nextStatus !== 200) return route.fulfill({ status: nextStatus, body: "{}" });
    const lines = [{ who: "지문", text: "불이 깜빡인다." }, { who: "A", text: "검을 두고 왔군. <b>큰일</b>" }, { who: "B", text: "마감보다 큰일이 있나요." }];
    if (/<캐릭터 C>/.test(route.request().postDataJSON().input)) lines.push({ who: "C", text: "저는 막내라 모릅니다." });
    const text = JSON.stringify({ lines });
    return route.fulfill({ json: { output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text }] }] } });
  });

  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const panel = await context.newPage();
  panel.on("pageerror", (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${new URL(worker.url()).host}/src/panel/panel.html`);
  await panel.getByText("어떤 상황을 볼까요?").waitFor();
  await panel.screenshot({ path: join(shots, "1-home.png") });
  await panel.screenshot({ path: join(shots, "1-home-full.png"), fullPage: true });

  // 1. 샘플: 키 없이 볼 수 있어야 한다
  await panel.getByRole("button", { name: /처음이라면 샘플부터/ }).click();
  await panel.waitForFunction(() => !document.getElementById("send").disabled, null, { timeout: 20_000 });
  const input = panel.getByLabel("작가의 한 줄");
  assert.equal(await input.inputValue(), "이레는 자기 겉옷을 윤호의 어깨에 걸쳐 주었다.", "준비된 줄이 입력창에 적혀 있다");
  await panel.screenshot({ path: join(shots, "2-demo-ready.png") });
  await input.fill("둘은 춤을 췄다.");
  await panel.getByRole("button", { name: "보내기" }).click();
  await panel.getByText("샘플은 준비된 줄로만 이어져요").waitFor();
  await panel.getByRole("button", { name: "보내기" }).click();
  await panel.getByText("옷을 돌려주지도 않았다").waitFor({ timeout: 20_000 });
  await panel.waitForFunction(() => !document.getElementById("send").disabled);
  await panel.screenshot({ path: join(shots, "2-demo.png") });
  assert.equal(requests.length, 0, "샘플은 AI를 부르지 않는다");
  await panel.getByRole("button", { name: "마치기" }).click();

  // 2. 제타 페이지에서 담기 (한 명 / 여러 명)
  const [one, many] = Object.keys(PLOTS);
  const zeta = await context.newPage();
  await zeta.setViewportSize({ width: 1100, height: 700 });
  await zeta.goto(plotUrl(one));
  await zeta.getByRole("button", { name: "관전석에 담기" }).click();
  await zeta.getByRole("button", { name: /서백 담음/ }).waitFor();
  await zeta.goto(plotUrl(many));
  await zeta.getByRole("button", { name: "관전석에 담기" }).click();
  await zeta.getByRole("button", { name: "한이수", exact: true }).click();
  await zeta.getByRole("button", { name: /한이수 담음/ }).waitFor();

  // 3. 상황 카드를 고르고 두 사람을 앉힌다
  await panel.bringToFront();
  await panel.getByRole("button", { name: /안 하면 못 나가는 방/ }).click();
  const conditionBefore = await panel.locator("#scene-name").textContent();
  await panel.getByRole("button", { name: "다른 조건" }).click();
  const condition = await panel.locator("#scene-name").textContent();
  assert.notEqual(condition, conditionBefore);
  await panel.locator(".slot b").nth(1).waitFor();
  await panel.screenshot({ path: join(shots, "3-cast.png") });
  await panel.evaluate(() => (document.querySelector("#cast .actions").style.position = "static"));
  await panel.screenshot({ path: join(shots, "3-cast-full.png"), fullPage: true });
  await panel.evaluate(() => (document.querySelector("#cast .actions").style.position = ""));

  // 관전 전에 우리 이야기를 불러온다
  await panel.getByText("우리 이야기도 알려주기").click();
  const seo = panel.locator(".memory-of").nth(0);
  await seo.getByRole("button", { name: "채팅방에서 가져오기" }).click();
  await panel.getByText("이 캐릭터의 채팅방을 먼저 열어 주세요").waitFor();
  const room = await context.newPage();
  await room.goto("https://zeta-ai.io/ko/rooms/33333333-3333-4333-8333-333333333333");
  // 다른 주소의 화면을 끼워 넣을 때 가로채기가 가끔 늦어, 안 뜨면 다시 엽니다.
  const roomReady = () => room.frameLocator("iframe").getByText("50번째 말").waitFor({ timeout: 3000 });
  for (let tries = 0; tries < 5 && !(await roomReady().then(() => true, () => false)); tries++) await room.reload();
  await roomReady();
  await panel.bringToFront();
  await seo.getByRole("button", { name: "채팅방에서 가져오기" }).click();
  await panel.getByText("최근 대화를 불러왔어요").waitFor();
  const memory = await panel.getByLabel("서백에게 전달될 대화").inputValue();
  assert.ok(memory.length <= 1500);
  assert.ok(memory.endsWith("나그네: *고개를 들며* 98번째 말\n*99번째 지문*"), memory.slice(-80));
  assert.match(memory, /97번째 말\n나그네: \*고개를 들며\* 98번째 말/);
  const scrollTop = await room.frameLocator("iframe").locator("#scroller").evaluate((el) => el.scrollTop);
  assert.equal(scrollTop, -2600, "읽고 나면 보던 자리로 돌아온다");
  await panel.screenshot({ path: join(shots, "3-memory.png"), fullPage: true });
  await room.close();
  await panel.getByRole("button", { name: "지우기", exact: true }).click();
  // 저장해 둔 파일로도 불러온다
  const upload = async (name, body) => {
    const choosing = panel.waitForEvent("filechooser");
    await seo.getByRole("button", { name: "파일 올리기" }).click();
    await (await choosing).setFiles({ name, mimeType: "text/plain", buffer: Buffer.from(body) });
  };
  await upload("wrong.txt", "@누군가: 안녕");
  await panel.getByText("대화에 서백의 이름이 없어요").waitFor();
  await panel.getByRole("button", { name: "지우기", exact: true }).click();
  await upload("chat.html", "<html><head><title>x</title></head><body><script>1</script><div>서백: 우산을 빌려줬다</div><p>나: 고마워</p></body></html>");
  await panel.waitForFunction(() => document.querySelector(".memory-of textarea")?.value === "서백: 우산을 빌려줬다\n나: 고마워");
  await panel.getByRole("button", { name: "관전 시작" }).click();
  // 키가 없으면 한 번만 묻고, 저장하면 바로 장면이 시작된다
  await panel.getByRole("button", { name: "저장하고 관전 시작" }).click();
  await panel.getByText("API 키를 넣어 주세요").waitFor();
  assert.equal(requests.length, 0);
  await panel.screenshot({ path: join(shots, "4-key.png") });
  await panel.getByLabel("API 키").fill(" sk-test ");
  await panel.getByRole("button", { name: "저장하고 관전 시작" }).click();
  await panel.getByText("검을 두고 왔군. <b>큰일</b>").waitFor();
  await panel.waitForFunction(() => !document.getElementById("send").disabled);
  assert.ok(requests[0].input.includes(condition));
  assert.match(requests[0].input, /우산을 빌려줬다/);

  // 4. 작가의 한 줄
  await panel.getByLabel("작가의 한 줄").fill("한이수는 처음으로 웃었다.");
  // 한글 조합 중의 Enter로는 보내지 않는다
  await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  assert.equal(requests.length, 1);
  await input.press("Enter");
  await panel.waitForFunction(() => document.querySelectorAll("#lines .said:not(.right)").length === 2);
  assert.match(requests[1].input, /실제로 일어난 일\): 한이수는 처음으로 웃었다\./);
  await panel.waitForFunction(() => !document.getElementById("send").disabled);

  await panel.screenshot({ path: join(shots, "5-real.png") });

  // 5. 실패하면 이유를 보여주고 다시 시도할 수 있다
  nextStatus = 429;
  await panel.getByRole("button", { name: "계속 보기" }).click();
  await panel.getByText("요청이 많아 잠시 막혔어요").waitFor();
  nextStatus = 200;
  await panel.getByRole("button", { name: "다시 시도" }).click();
  await panel.waitForFunction(() => document.querySelectorAll("#lines .said:not(.right)").length === 3);

  // 6. 답을 기다리는 중에 마치면, 늦게 온 답이 다음 장면에 섞이지 않는다
  await panel.waitForFunction(() => !document.getElementById("send").disabled);
  await panel.getByRole("button", { name: "계속 보기" }).click();
  await panel.getByRole("button", { name: "마치기" }).click();
  await panel.getByRole("button", { name: /처음이라면 샘플부터/ }).click();
  await panel.waitForTimeout(1500);
  assert.equal(await panel.getByText("마감보다 큰일이 있나요.").count(), 0);

  // 7. 제타 목록의 카드에서 바로 담는다: 카드 위 버튼
  await panel.getByRole("button", { name: "마치기" }).click();
  await panel.evaluate(() => chrome.storage.local.set({ roster: [] }));
  await zeta.bringToFront();
  await zeta.goto("https://zeta-ai.io/ko");
  await zeta.getByAltText("막차를 놓친 검객").hover();
  await zeta.getByRole("button", { name: "+ 관전석" }).click();
  await zeta.getByRole("button", { name: /서백 담음/ }).waitFor();
  await zeta.getByAltText("3층 편집부").hover();
  await zeta.getByRole("button", { name: "+ 관전석" }).click();
  await zeta.getByRole("button", { name: "오담", exact: true }).waitFor();
  await zeta.screenshot({ path: join(shots, "8-zeta-list.png") });

  // 8. 카드를 패널로 끌어다 놓는다: 여러 명이면 고른다
  await panel.bringToFront();
  const drop = (link) => panel.evaluate((url) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData("text/uri-list", url);
    for (const type of ["dragover", "drop"]) document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
  }, link);
  await drop("https://example.com/ko/plots/11111111-1111-4111-8111-111111111111/profile");
  await panel.getByText("제타의 작품 카드를 끌어다 놓아 주세요.").waitFor();
  await drop(plotUrl(many));
  await panel.getByRole("button", { name: "한이수", exact: true }).click();
  await panel.getByRole("button", { name: "오담", exact: true }).click();
  await panel.screenshot({ path: join(shots, "9-chooser.png") });
  await panel.getByRole("button", { name: "다 골랐어요" }).click();
  await panel.getByText("3명이 기다리고 있어요").waitFor();

  // 9. 세 명이 앉는 상황
  await panel.getByRole("button", { name: /이 중에 마피아가 있다/ }).click();
  assert.equal(await panel.locator(".slot").count(), 4);
  assert.equal(await panel.locator(".slot b").count(), 3);
  assert.equal(await panel.locator(".slot .face img").count(), 3);
  await panel.getByText("우리 이야기도 알려주기").click();
  await panel.locator("#slots").evaluate((slots) => slots.scrollIntoView({ block: "center" }));
  await panel.screenshot({ path: join(shots, "10-many.png") });
  await panel.evaluate(() => (document.querySelector("#cast .actions").style.position = "static"));
  await panel.screenshot({ path: join(shots, "10-many-full.png"), fullPage: true });
  await panel.evaluate(() => (document.querySelector("#cast .actions").style.position = ""));
  const manySent = requests.length;
  await panel.getByRole("button", { name: "관전 시작" }).click();
  await panel.waitForFunction(() => document.querySelectorAll("#lines .said").length === 3);
  assert.match(requests[manySent].instructions, /who는 A, B, C, 지문/);
  assert.equal(await panel.locator("#lines .said.right").count(), 1);
  await panel.waitForFunction(() => !document.getElementById("send").disabled);
  await panel.screenshot({ path: join(shots, "11-many-scene.png") });
  await panel.getByRole("button", { name: "마치기" }).click();
  await panel.getByRole("button", { name: /무인도에 단둘이 조난/ }).click();
  assert.equal(await panel.locator(".slot b").count(), 2, "두 명 상황에서는 두 명만 앉는다");
  await panel.getByRole("button", { name: "← 다른 상황" }).click();

  // 10. 상황 카드를 직접 만들고, 고치고, 지운다
  await panel.getByRole("button", { name: "+ 만들기" }).click();
  await panel.getByRole("button", { name: "카드 만들기" }).click();
  await panel.getByText("상황과 한 줄 설명을 모두 적어 주세요.").waitFor();
  await panel.getByLabel("어떤 상황인가요?").fill("막차가 끊긴 정류장");
  await panel.getByLabel("한 줄 설명").fill("다음 버스는 네 시간 뒤에 온다");
  await panel.getByRole("button", { name: "무인도에 단둘이 조난 그림" }).click();
  await panel.screenshot({ path: join(shots, "6-maker.png"), fullPage: true });
  await panel.locator("#maker-file").setInputFiles(join(root, "icons/128.png"));
  await panel.getByAltText("내 그림 바꾸기").waitFor();
  await panel.getByRole("button", { name: "카드 만들기" }).click();
  await panel.getByRole("heading", { name: "막차가 끊긴 정류장" }).waitFor();
  const sent = requests.length;
  await panel.getByRole("button", { name: "관전 시작" }).click();
  await panel.waitForFunction(() => document.querySelectorAll("#lines .said:not(.right)").length === 1);
  assert.match(requests[sent].input, /막차가 끊긴 정류장\. 다음 버스는 네 시간 뒤에 온다/);
  await panel.getByRole("button", { name: "마치기" }).click();
  await panel.reload();
  await panel.getByRole("button", { name: /막차가 끊긴 정류장/ }).waitFor();
  assert.match(await panel.locator(".cards .card img").first().getAttribute("src"), /^data:image\/webp/, "올린 그림이 저장된다");
  await panel.screenshot({ path: join(shots, "7-home-mine.png") });
  await panel.getByRole("button", { name: /막차가 끊긴 정류장/ }).click();
  await panel.getByRole("button", { name: "고치기" }).click();
  await panel.getByRole("button", { name: "지우기" }).click();
  await panel.getByText("어떤 상황을 볼까요?").waitFor();
  assert.equal(await panel.getByRole("button", { name: /막차가 끊긴 정류장/ }).count(), 0);

  // 11. 키가 틀린 모양이면 알려준다. 예전 방식으로 저장한 OpenAI 키는 이어서 쓴다
  await panel.getByRole("button", { name: "설정" }).click();
  await panel.getByLabel("API 키").fill("AIza-wrong");
  await panel.getByRole("button", { name: "저장", exact: true }).click();
  await panel.getByText("OpenAI 키가 아닌 것 같아요").waitFor();
  await panel.evaluate(async () => {
    await chrome.storage.local.remove("apiKey");
    await chrome.storage.local.set({ provider: "openai", connections: { gemini: { apiKey: "AIza-old" }, openai: { apiKey: "sk-old" } } });
  });
  await panel.reload();
  await panel.getByRole("button", { name: "설정" }).click();
  assert.equal(await panel.getByLabel("API 키").inputValue(), "sk-old");
  assert.deepEqual(await panel.evaluate(() => chrome.storage.local.get(["apiKey", "connections", "provider"])), { apiKey: "sk-old" });
  await panel.getByRole("button", { name: "돌아가기" }).click();
  const zombieSent = requests.length;
  await panel.getByRole("button", { name: /좀비 사태 첫날/ }).click();
  if ((await panel.locator(".slot b").count()) < 2) for (const name of ["서백", "한이수"]) await panel.locator("#roster").getByRole("button", { name, exact: true }).click();
  await panel.evaluate(() => (document.querySelector("#cast .actions").style.position = "static"));
  await panel.screenshot({ path: join(shots, "13-zombie-full.png"), fullPage: true });
  await panel.evaluate(() => (document.querySelector("#cast .actions").style.position = ""));
  await panel.getByRole("button", { name: "관전 시작" }).click();
  // 첫 대사 전에 시작 에피소드가 나오고, 누르면 빨리 넘어간다
  await panel.getByText("쿵. 편의점 셔터가").waitFor();
  assert.equal(await panel.locator("#lines .said").count(), 0);
  await panel.locator("#lines").click();
  await panel.locator("#lines .sign").waitFor();
  await panel.getByText("검을 두고 왔군. <b>큰일</b>").waitFor();
  await panel.screenshot({ path: join(shots, "14-zombie-scene.png"), fullPage: true });
  assert.match(requests[zombieSent].input, /좀비 사태 첫날/);
  assert.equal(requests[zombieSent].model, "gpt-6.1-terra");

  assert.deepEqual(errors, []);
  console.log("통과: 샘플, 담기, 상황 카드, 키 연결, 관전, 작가의 한 줄, 오류 처리, 장면 전환, 카드 만들기, 제타 카드 옮기기, 여러 명 장면, 우리 이야기 불러오기");
} finally {
  await context.close();
}
