import test from "node:test";
import assert from "node:assert/strict";
import { mentionsMinor, needsMinorGuard } from "../src/core/safety.js";
import { parseScene } from "../src/core/parse.js";
import { buildSystemPrompt, buildUserPrompt } from "../src/core/prompt.js";
import { withJosa } from "../src/core/josa.js";
import { episodeLines, introText } from "../src/core/stories.js";
import { readTranscript, recentPart } from "../src/core/transcript.js";
import { askAI, looksLikeKey } from "../src/core/ai.js";
import { DEMO } from "../src/core/demo.js";
import { existsSync } from "node:fs";
import { fillSituation, seatsOf, SITUATIONS } from "../src/core/situations.js";

const person = (name, extra = {}) => ({ name, plotTitle: `${name}의 작품`, profile: "나이: 31세. 과묵하다.", intro: "", memory: "", useMemory: false, ...extra });
const cast = [person("가온"), person("나루")];

test("어린 인물이 나오는 작품을 알아챈다", () => {
  assert.equal(mentionsMinor("병실에 어린 아이가 들어왔다"), true);
  assert.equal(mentionsMinor("나이 : 17세"), true);
  assert.equal(mentionsMinor("5살 남자아이"), true);
  assert.equal(mentionsMinor("나이 : 22세, 대학생"), false);
  assert.equal(mentionsMinor("아가, 이리 온"), true);
  assert.equal(mentionsMinor("갓 태어난 아기를 안고 있다"), true);
  assert.equal(mentionsMinor("마피아가 집으로 돌아가 아가씨를 만났다. 아기자기한 방이다"), false);
  assert.equal(mentionsMinor("21세기 서울, 3세대 재벌"), false);
});

test("보호 규칙은 필요한 장면에만 붙는다", () => {
  const withChild = [cast[0], person("나루", { intro: "길 잃은 꼬마를 만난다" })];
  assert.equal(needsMinorGuard(cast), false);
  assert.match(buildSystemPrompt(withChild), /어린 인물이 나오는 작품이나 상황/);
  assert.doesNotMatch(buildSystemPrompt(cast), /어린 인물이 나오는 작품이나 상황/);
});

test("끈 기억은 AI에게 보내지 않는다", () => {
  const scene = (useMemory) => ({ cast: [person("가온", { memory: "우산을 빌려줬다", useMemory }), cast[1]], situation: SITUATIONS[0], lines: [] });
  assert.doesNotMatch(buildUserPrompt(scene(false)), /우산을 빌려줬다/);
  assert.match(buildUserPrompt(scene(true)), /우산을 빌려줬다/);
});

test("작가의 한 줄은 일어난 일로 전달된다", () => {
  const prompt = buildUserPrompt({ cast, situation: SITUATIONS[0], lines: [{ who: "author", text: "나루는 양보했다." }] });
  assert.match(prompt, /실제로 일어난 일\): 나루는 양보했다\./);
  assert.match(prompt, /작가의 한 줄이 일어난 직후부터/);
});

test("상황 카드마다 그림이 있고, ○○은 조건으로 채워진다", () => {
  for (const s of SITUATIONS) assert.ok(existsSync(new URL(`../images/${s.id}.webp`, import.meta.url)), s.id);
  const room = SITUATIONS.find((s) => s.id === "room");
  const titles = room.conditions.map((_, i) => fillSituation(room, i).title);
  assert.equal(new Set(titles).size, room.conditions.length);
  assert.doesNotMatch(titles.join(), /○○/);
  assert.equal(fillSituation(room, room.conditions.length).title, titles[0]);
  const prompt = buildUserPrompt({ cast, situation: fillSituation(room, 1), lines: [] });
  assert.match(prompt, /‘상대 웃기기’ 안 하면 못 나가는 방/);
  assert.match(prompt, /이 상황에서 지킬 것: 문에 적힌 조건/);
});

test("유저가 만든 상황도 전달되고, 어린 인물이 나오면 보호 규칙이 붙는다", () => {
  const mine = { id: "my-1", title: "막차가 끊긴 정류장", detail: "다음 버스는 네 시간 뒤에 온다", image: "island" };
  assert.match(buildUserPrompt({ cast, situation: mine, lines: [] }), /상황: 막차가 끊긴 정류장\. 다음 버스는/);
  assert.doesNotMatch(buildSystemPrompt(cast, mine), /어린 인물이 나오는/);
  const school = { ...mine, title: "고등학교 매점 앞" };
  assert.match(buildSystemPrompt(cast, school), /어린 인물이 나오는/);
  for (const s of SITUATIONS) assert.doesNotMatch(buildSystemPrompt(cast, s), /어린 인물이 나오는/, s.id);
});

test("여러 명이 앉는 장면도 이름과 규칙이 맞게 전달된다", () => {
  const four = [...cast, person("다솜"), person("라온")];
  const mafia = SITUATIONS.find((s) => s.id === "mafia");
  assert.deepEqual(seatsOf(mafia), { min: 3, max: 4 });
  assert.deepEqual(seatsOf(SITUATIONS.find((s) => s.id === "island")), { min: 2, max: 2 });
  assert.match(buildSystemPrompt(four, mafia), /who는 A, B, C, D, 지문/);
  assert.match(buildSystemPrompt(four, mafia), /모두가 적어도 한 번은/);
  assert.doesNotMatch(buildSystemPrompt(cast, mafia), /모두가 적어도 한 번은/);
  const prompt = buildUserPrompt({ cast: four, situation: mafia, lines: [{ who: "D", text: "나 아닌데." }] });
  assert.match(prompt, /<캐릭터 D>\n이름: 라온/);
  assert.match(prompt, /D\(라온\): 나 아닌데\./);
  assert.deepEqual(parseScene('{"lines":[{"who":"다솜","text":"투표하죠."},{"who":"D","text":"잠깐."},{"who":"E","text":"?"}]}', four), [{ who: "C", text: "투표하죠." }, { who: "D", text: "잠깐." }]);
});

test("여러 도구로 저장한 대화 파일을 읽는다", () => {
  assert.equal(readTranscript("a.txt", "@가온: 왔나.\r\n\r\n@나: 응", null), "@가온: 왔나.\n@나: 응");
  const json = JSON.stringify({ room: { title: "x" }, messages: [{ name: "가온", content: "왔나." }, { character: { name: "나루" }, text: "네." }, { content: "비가 온다." }] });
  assert.equal(readTranscript("a.json", json, null), "가온: 왔나.\n나루: 네.\n비가 온다.");
  assert.equal(readTranscript("a.json", "{깨진", null), "");
  assert.equal(readTranscript("a.HTML", "<p>왔나</p>", () => "왔나\n"), "왔나");
});

test("긴 대화는 최근 것만, 줄 처음부터 담는다", () => {
  const long = Array.from({ length: 500 }, (_, i) => `가온: ${i}번째 말`).join("\n");
  const recent = recentPart(long);
  assert.ok(recent.length <= 1500);
  assert.match(recent, /^가온: \d+번째 말\n/);
  assert.ok(recent.endsWith("499번째 말"));
  assert.equal(recentPart("짧다"), "짧다");
});

test("OpenAI의 답변에서 글만 꺼내고, 오류를 알맞게 안내한다", async () => {
  assert.equal(looksLikeKey("sk-abc"), true);
  assert.equal(looksLikeKey("AIzaabc"), false);

  const realFetch = globalThis.fetch;
  const failWith = async (status, body = {}) => {
    globalThis.fetch = async () => new Response(JSON.stringify(body), { status });
    return askAI({ apiKey: "k", system: "", user: "" }).then(() => "", (error) => error.message);
  };
  try {
    assert.equal(await failWith(400), "NO_MODEL");
    assert.equal(await failWith(401), "BAD_KEY");
    assert.equal(await failWith(429), "TOO_MANY");
    assert.equal(await failWith(429, { error: { code: "insufficient_quota" } }), "NO_CREDIT");
    assert.equal(await failWith(402, { error: { code: "credit_balance_exhausted" } }), "NO_CREDIT");
    assert.equal(await failWith(429, { error: { code: null, type: "insufficient_quota" } }), "NO_CREDIT");
    assert.equal(await failWith(429, { error: { code: "api_key_spend_limit_exceeded" } }), "SPEND_LIMIT");
    assert.equal(await failWith(503), "BUSY");
    assert.equal(await failWith(200, { output: [] }), "BLOCKED");

    let sent;
    globalThis.fetch = async (url, options) => {
      sent = { url, body: JSON.parse(options.body), auth: options.headers.Authorization };
      return Response.json({ output: [{ type: "reasoning", summary: [] }, { type: "message", content: [{ type: "output_text", text: "장면" }] }] });
    };
    assert.equal(await askAI({ apiKey: "sk-k", system: "규칙", user: "상황" }), "장면");
    assert.equal(sent.auth, "Bearer sk-k");
    assert.deepEqual([sent.body.model, sent.body.instructions, sent.body.input, sent.body.store], ["gpt-6.1-terra", "규칙", "상황", false]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("시작 에피소드에 이름과 조사가 채워진다", () => {
  assert.equal(withJosa("서백", "이"), "서백이");
  assert.equal(withJosa("이레", "이"), "이레가");
  assert.equal(withJosa("Leon", "은"), "Leon은(는)");
  const zombie = episodeLines(SITUATIONS.find((s) => s.id === "zombie"), cast);
  assert.match(zombie[1].text, /^가온은 셔터 앞에, 나루는 계산대 앞에/);
  assert.equal(zombie.filter((l) => l.sign).length, 1);
  const mafia = SITUATIONS.find((s) => s.id === "mafia");
  const text = episodeLines(mafia, [...cast, person("다솜")]).map((l) => l.text).join("\n");
  assert.match(text, /가온, 나루, 다솜이 차례로/);
  assert.match(text, /정확히 세 개/);
  assert.deepEqual(episodeLines(SITUATIONS.find((s) => s.id === "island"), cast), []);
});

test("소개에는 그림이 두 장 있고, AI에게는 글만 간다", () => {
  const withStory = SITUATIONS.filter((s) => s.story);
  assert.deepEqual(withStory.map((s) => s.id), ["zombie", "mafia"]);
  for (const situation of withStory) {
    const images = situation.story.intro.filter((part) => part.image);
    assert.equal(images.length, 2, situation.id);
    for (const { image, alt } of images) assert.ok(alt && existsSync(new URL(`../images/${image}.webp`, import.meta.url)), image);
    assert.doesNotMatch(introText(situation), /\*\*|[{}]|undefined|\[object/);
  }
});

test("AI는 시작 에피소드 다음부터 쓰고, 숨은 역할은 AI에게만 전달된다", () => {
  const mafia = SITUATIONS.find((s) => s.id === "mafia");
  const three = [...cast, person("다솜")];
  const lines = episodeLines(mafia, three);
  const first = buildUserPrompt({ cast: three, situation: mafia, lines, hiddenSeat: "B" });
  assert.match(first, /되풀이하지 말고 바로 다음 순간부터/);
  assert.match(first, /안내\(모두가 보고 들음\): 이 중 한 명은 마피아입니다/);
  assert.match(first, /비밀: 마피아는 B\(나루\)다/);
  assert.ok(!lines.some((l) => /나루.*마피아/.test(l.text)));
  const later = buildUserPrompt({ cast: three, situation: mafia, lines: [...lines, { who: "A", text: "왔군." }], hiddenSeat: "B" });
  assert.match(later, /바로 이어서 쓰라/);
  assert.match(later, /비밀: 마피아는 B/);
  const island = SITUATIONS.find((s) => s.id === "island");
  assert.match(buildUserPrompt({ cast, situation: island, lines: [] }), /어떻게 마주치게 됐는지/);
  assert.doesNotMatch(buildUserPrompt({ cast, situation: island, lines: [] }), /비밀:/);
});

test("군더더기가 붙은 AI 답변도 읽는다", () => {
  const text = '네!\n```json\n{"lines":[{"who":"지문","text":"문이 멈췄다."},{"who":"나루","text":"…뭡니까."},{"who":"관객","text":"끼어들기"},{"who":"A","text":""}]}\n```';
  assert.deepEqual(parseScene(text, cast), [{ who: "stage", text: "문이 멈췄다." }, { who: "B", text: "…뭡니까." }]);
});

test("읽을 수 없는 답변은 오류로 알린다", () => {
  for (const bad of ["", "죄송합니다", "{깨진", '{"lines":[]}', '{"lines":"없음"}']) {
    assert.throws(() => parseScene(bad, cast), /BAD_FORMAT/);
  }
});

test("샘플 대본은 빠진 곳이 없다", () => {
  assert.ok(DEMO.situation.title);
  assert.ok(DEMO.opening.length > 0 && DEMO.next.length > 0);
  for (const choice of DEMO.authorLines) assert.ok(choice.text && choice.lines.length > 0);
});
