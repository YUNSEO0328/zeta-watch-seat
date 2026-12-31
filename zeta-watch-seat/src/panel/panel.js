// 관전석 화면입니다. 상태(state)를 바꾸고 render()로 다시 그리는 흐름만 기억하면 됩니다.
import { LABELS, MAX_CAST, nameOf } from "../core/cast.js";
import { withJosa } from "../core/josa.js";
import { episodeLines } from "../core/stories.js";
import { fillSituation, seatsOf, SITUATIONS } from "../core/situations.js";
import { DEMO } from "../core/demo.js";
import { buildSystemPrompt, buildUserPrompt } from "../core/prompt.js";
import { joinMessages, MEMORY_LIMIT, readTranscript, recentPart } from "../core/transcript.js";
import { readOpenRoom } from "./read-room.js";
import { parseScene } from "../core/parse.js";
import { askAI, ERROR_TEXT, looksLikeKey } from "../core/ai.js";

const $ = (id) => document.getElementById(id);
const LINE_DELAY = 900;
const READ_DELAY = 45; // 시작 에피소드에서 글자 하나를 읽는 시간(ms)
// 내 카드의 그림 크기입니다. 원본 대신 줄인 그림만 저장합니다.
const CARD_IMAGE = { width: 450, height: 600 };
const KEY_PAGE = "https://platform.openai.com/api-keys";
const ZETA_RANKING = "https://zeta-ai.io/ko?tab=ranking";

const state = {
  view: "home", // home | maker | cast | stage | settings
  roster: [], // 담아둔 캐릭터
  myCards: [], // 유저가 만든 상황 카드 { id, title, detail, image, min, max }
  draft: null, // 지금 만들거나 고치는 카드
  picked: [], // 고른 캐릭터 id (상황에 따라 최대 4개)
  situationId: SITUATIONS[0].id,
  conditionIndex: 0, // ○○이 있는 상황에서 몇 번째 조건인지
  startAfterKey: false, // 키를 저장하면 바로 관전을 시작할지
  apiKey: "",
  scene: null, // { demo, cast, situation, lines, used, nextShown }
  busy: false,
  failed: false,
};
// 장면을 새로 시작하거나 마치면 번호가 바뀝니다. 늦게 온 답변이 다른 장면에 끼어드는 것을 막습니다.
let sceneNumber = 0;

// ---------- 저장 ----------

async function load() {
  const saved = await chrome.storage.local.get(["roster", "myCards", "apiKey", "connections"]);
  state.roster = saved.roster ?? [];
  state.myCards = saved.myCards ?? [];
  // 예전에는 AI마다 키를 따로 저장했습니다. OpenAI 키만 옮기고 나머지는 지웁니다.
  state.apiKey = [saved.apiKey, saved.connections?.openai?.apiKey].find((key) => key && looksLikeKey(key)) ?? "";
  if (saved.connections) {
    await chrome.storage.local.set({ apiKey: state.apiKey });
    await chrome.storage.local.remove(["provider", "connections", "model"]);
  }
}

// 제타 페이지에서 캐릭터를 담으면 바로 반영합니다.
chrome.storage.onChanged.addListener((changes) => {
  if (!changes.roster) return;
  const before = new Set(state.roster.map((c) => c.id));
  state.roster = changes.roster.newValue ?? [];
  const added = state.roster.find((c) => !before.has(c.id));
  // 상황을 고르기 전이면 최대 인원까지, 고른 뒤에는 빈자리가 있을 때만 앉힙니다.
  const room = state.view === "cast" ? seatsOf(currentSituation()).max : MAX_CAST;
  if (added && state.picked.length < room) state.picked.push(added.id);
  state.picked = state.picked.filter((id) => state.roster.some((c) => c.id === id));
  if (["home", "cast"].includes(state.view)) render();
});

// ---------- 장면 진행 ----------

function startScene(scene) {
  sceneNumber += 1;
  state.scene = { lines: [], used: [], nextShown: false, ...scene };
  state.view = "stage";
  state.failed = false;
  $("lines").replaceChildren();
  setInput("");
  render();
}

const allSituations = () => [...state.myCards, ...SITUATIONS];
const isMine = (id) => state.myCards.some((card) => card.id === id);

function currentSituation() {
  const situation = allSituations().find((s) => s.id === state.situationId);
  return fillSituation(situation, state.conditionIndex);
}

// 적어둔 기억이 있는 캐릭터만 기억을 씁니다.
function currentCast() {
  return state.picked
    .map((id) => state.roster.find((c) => c.id === id))
    .map((c) => ({ ...c, useMemory: Boolean(c.memory?.trim()) }));
}

function startReal() {
  const cast = currentCast();
  const situation = currentSituation();
  // 숨은 역할은 AI만 알고 있다가 끝까지 같은 사람으로 이어갑니다.
  const hiddenSeat = situation.hiddenRole ? LABELS[Math.floor(Math.random() * cast.length)] : null;
  startScene({ demo: false, cast, situation, hiddenSeat });
  requestNext(episodeLines(situation, cast));
}

function startDemo() {
  startScene({ demo: true, cast: DEMO.cast, situation: DEMO.situation });
  play(DEMO.opening);
}

// 한 줄씩 보여줍니다. 시작 에피소드는 읽을 시간을 더 주고, 화면을 누르면 바로 넘어갑니다.
async function showLines(lines, { slow = false } = {}) {
  const mine = sceneNumber;
  for (const line of lines) {
    if (mine !== sceneNumber) return;
    addLine(line);
    await pause(slow ? Math.max(LINE_DELAY, line.text.length * READ_DELAY) : LINE_DELAY, slow);
  }
}

function pause(time, canSkip) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      $("lines").removeEventListener("click", done);
      resolve();
    };
    const timer = setTimeout(done, time);
    if (canSkip) $("lines").addEventListener("click", done);
  });
}

async function play(lines) {
  const mine = sceneNumber;
  state.busy = true;
  render();
  await showLines(lines);
  if (mine !== sceneNumber) return;
  state.busy = false;
  if (state.scene.demo) setInput(nextDemoLine() ?? "");
  render();
  // 안내 문구가 나타나 입력창이 높아져도 마지막 줄이 가려지지 않게 합니다.
  scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
}

// 다음 장면을 AI에게 부탁합니다. 시작 에피소드가 있으면 보여주는 동안 미리 부탁해 기다리는 시간을 줄입니다.
async function requestNext(episode = []) {
  const mine = sceneNumber;
  const scene = { ...state.scene, lines: [...state.scene.lines, ...episode] };
  state.busy = true;
  state.failed = false;
  render(episode.length ? "" : "지켜보는 중…");
  const answer = askAI({
    apiKey: state.apiKey,
    system: buildSystemPrompt(scene.cast, scene.situation),
    user: buildUserPrompt(scene),
  })
    .then((text) => ({ lines: parseScene(text, scene.cast) }))
    .catch((error) => ({ error }));

  await showLines(episode, { slow: true });
  if (mine !== sceneNumber) return;
  render("지켜보는 중…");
  const waiting = setTimeout(() => {
    if (mine === sceneNumber) $("stage-status").textContent = "장면을 쓰고 있어요. 조금만 더 기다려 주세요…";
  }, 8000);
  const { lines, error } = await answer;
  clearTimeout(waiting);
  if (mine !== sceneNumber) return;
  if (lines) {
    await play(lines);
    return;
  }
  state.busy = false;
  state.failed = true;
  render(`${ERROR_TEXT[error.message] ?? ERROR_TEXT.NETWORK}${error.detail ? ` (오류 ${error.detail})` : ""}`);
}

// 입력창의 버튼 하나로 두 가지를 합니다. 쓴 글이 있으면 보내고, 비어 있으면 이어 봅니다.
function send() {
  if ($("send").disabled) return;
  const text = $("author-input").value.trim();
  if (state.scene.demo) {
    sendInDemo(text);
    return;
  }
  setInput("");
  if (text) addLine({ who: "author", text });
  requestNext();
}

// 샘플은 AI 없이 정해진 대본으로 움직입니다. 준비된 줄을 입력창에 미리 적어 둡니다.
function nextDemoLine() {
  return DEMO.authorLines.find((choice) => !state.scene.used.includes(choice.text))?.text;
}

function sendInDemo(text) {
  if (!text) {
    state.scene.nextShown = true;
    play(DEMO.next);
    return;
  }
  const choice = DEMO.authorLines.find((c) => c.text === text && !state.scene.used.includes(text));
  if (!choice) {
    setInput(nextDemoLine() ?? "");
    renderStage("샘플은 준비된 줄로만 이어져요. 내 캐릭터로 시작하면 자유롭게 쓸 수 있어요.");
    return;
  }
  setInput("");
  state.scene.used.push(text);
  addLine({ who: "author", text });
  play(choice.lines);
}

function setInput(text) {
  $("author-input").value = text;
}

function finishScene() {
  sceneNumber += 1;
  state.scene = null;
  state.busy = false;
  state.view = "home";
  render();
}

// ---------- 내 상황 카드 ----------

function openMaker(card) {
  state.draft = card ? { ...card } : { id: `my-${Date.now()}`, title: "", detail: "", image: "island", min: 2, max: 2 };
  state.view = "maker";
  render();
}

async function saveMyCards(cards) {
  try {
    await chrome.storage.local.set({ myCards: cards });
    state.myCards = cards;
    return true;
  } catch {
    $("maker-note").textContent = "저장 공간이 부족해요. 안 쓰는 카드를 지우고 다시 시도해 주세요.";
    return false;
  }
}

async function saveDraft() {
  const card = { ...state.draft, title: state.draft.title.trim(), detail: state.draft.detail.trim() };
  if (!card.title || !card.detail) {
    $("maker-note").textContent = "상황과 한 줄 설명을 모두 적어 주세요.";
    return;
  }
  const saved = await saveMyCards([card, ...state.myCards.filter((c) => c.id !== card.id)]);
  if (!saved) return;
  // 만든 카드로 바로 캐릭터를 앉힐 수 있게 넘어갑니다.
  openSituation(card);
}

async function deleteDraft() {
  if (!(await saveMyCards(state.myCards.filter((c) => c.id !== state.draft.id)))) return;
  state.situationId = SITUATIONS[0].id;
  state.view = "home";
  render();
}

// 올린 그림의 가운데를 카드 비율로 잘라 작게 줄입니다. 그림은 이 브라우저 밖으로 나가지 않습니다.
async function shrinkImage(file) {
  const bitmap = await createImageBitmap(file);
  const { width, height } = CARD_IMAGE;
  const scale = Math.max(width / bitmap.width, height / bitmap.height);
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const [w, h] = [bitmap.width * scale, bitmap.height * scale];
  canvas.getContext("2d").drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
  return canvas.toDataURL("image/webp", 0.82);
}

// ---------- 우리 이야기 불러오기 ----------

async function saveMemory({ id }, memory) {
  state.roster = state.roster.map((c) => (c.id === id ? { ...c, memory: memory.trim() } : c));
  render();
  await chrome.storage.local.set({ roster: state.roster });
}

// 최근 대화만 남겨 보여주고, 다른 캐릭터의 대화를 잘못 가져온 것 같으면 알려줍니다.
async function useTranscript(character, text) {
  if (!text) {
    toast("대화를 찾지 못했어요. 다른 파일이나 채팅방으로 시도해 주세요.");
    return;
  }
  await saveMemory(character, recentPart(text));
  const [first] = character.name.split(" ");
  toast(text.includes(first) ? "최근 대화를 불러왔어요. 전달될 내용을 확인해 보세요." : `대화에 ${character.name}의 이름이 없어요. 맞는 대화인지 확인해 주세요.`);
}

const ROOM_ERROR = {
  NO_ROOM: "제타에서 이 캐릭터의 채팅방을 먼저 열어 주세요.",
  NO_MESSAGES: "채팅방에서 대화를 읽지 못했어요. 채팅방을 새로고침하고 다시 시도해 주세요.",
};

async function importFromRoom(character) {
  toast("채팅방에서 최근 대화를 읽는 중…");
  try {
    await useTranscript(character, joinMessages(await readOpenRoom()));
  } catch (error) {
    toast(ROOM_ERROR[error.message] ?? ROOM_ERROR.NO_MESSAGES);
  }
}

let memoryFileFor = null;
function pickMemoryFile(character) {
  memoryFileFor = character;
  $("memory-file").click();
}

// 저장된 웹페이지에서 글자만 꺼냅니다. 안에 든 스크립트는 실행되지 않습니다.
function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const element of doc.querySelectorAll("script, style, head")) element.remove();
  for (const element of doc.querySelectorAll("p, div, li, br, h1, h2, h3")) element.append("\n");
  for (const br of doc.querySelectorAll("br")) br.replaceWith("\n");
  return doc.body.textContent;
}

// ---------- 그리기 ----------

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  // 캐릭터 소개와 AI 답변은 외부에서 온 글이므로 innerHTML을 쓰지 않습니다.
  if (text !== undefined) element.textContent = text;
  return element;
}

// 이름 첫 글자 위에 제타의 캐릭터 이미지를 겹칩니다.
function makeFace(character) {
  const face = make("span", "face", character.name[0]);
  face.setAttribute("aria-hidden", "true");
  if (character.image) {
    const image = make("img");
    image.src = character.image;
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", () => image.remove());
    face.append(image);
  }
  return face;
}

function addLine(line) {
  state.scene.lines.push(line);
  let item;
  if (line.who === "stage") {
    item = make("li", line.sign ? "scene sign" : "scene", line.text);
  } else if (line.who === "author") {
    item = make("li", "author", line.text);
  } else {
    // 앉은 순서대로 왼쪽, 오른쪽에 번갈아 둡니다.
    const seat = LABELS.indexOf(line.who);
    const name = nameOf(line.who, state.scene.cast);
    item = make("li", seat % 2 ? "said right" : "said");
    const bubble = make("button", "", line.text);
    bubble.type = "button";
    bubble.title = "눌러서 복사";
    bubble.addEventListener("click", () => copyLine(line));
    item.append(makeFace(state.scene.cast[seat]), make("span", "name", name), bubble);
  }
  $("lines").append(item);
  item.scrollIntoView({ block: "center", behavior: "smooth" });
}

// 마음에 든 대사를 본편 채팅에 붙여 넣을 수 있게 복사합니다.
async function copyLine(line) {
  try {
    await navigator.clipboard.writeText(`"${line.text}"`);
    $("stage-status").textContent = "대사를 복사했어요. 원하면 본편 채팅에 붙여 넣으세요.";
  } catch {
    $("stage-status").textContent = "복사하지 못했어요.";
  }
}

function togglePick(id) {
  if (state.picked.includes(id)) state.picked = state.picked.filter((p) => p !== id);
  else state.picked = [...state.picked, id].slice(-seatsOf(currentSituation()).max);
  render();
}

function removeCharacter(id) {
  state.picked = state.picked.filter((p) => p !== id);
  chrome.storage.local.set({ roster: state.roster.filter((c) => c.id !== id) });
}

// 내 카드의 image는 기본 그림의 이름이거나, 직접 올린 그림(data:)입니다.
function imageOf(situation) {
  if (situation.image?.startsWith("data:")) return situation.image;
  const id = situation.image ?? situation.id;
  return `../../images/${SITUATIONS.some((s) => s.id === id) ? id : "island"}.webp`;
}

const seatsText = ({ min, max }) => (min === max ? `${min}명` : `${min}~${max}명`);

// 상황을 고르고 캐릭터를 앉히는 화면으로 넘어갑니다.
function openSituation(situation) {
  state.situationId = situation.id;
  state.conditionIndex = Math.floor(Math.random() * (situation.conditions?.length ?? 1));
  state.picked = state.picked.slice(-seatsOf(situation).max);
  state.view = "cast";
  render();
}

function renderHome() {
  $("waiting-faces").replaceChildren(...state.roster.slice(0, 5).map(makeFace));
  $("waiting-text").textContent = state.roster.length
    ? `${state.roster.length}명이 기다리고 있어요. 제타 카드를 끌어다 놓으면 더 담겨요.`
    : "제타의 작품 카드를 여기로 끌어다 놓으면 캐릭터가 담겨요.";
  $("cards").replaceChildren(
    ...allSituations().map((situation) => {
      const card = make("button", "card");
      card.type = "button";
      const image = make("img");
      image.src = imageOf(situation);
      image.alt = "";
      const caption = make("span", "caption");
      caption.append(make("b", "", situation.title), make("small", "", situation.detail));
      card.append(image, caption);
      const seats = seatsOf(situation);
      if (seats.max > 2) card.append(make("span", "badge", seatsText(seats)));
      card.addEventListener("click", () => openSituation(situation));
      return card;
    }),
  );
}

function renderMaker() {
  const { draft } = state;
  const editing = isMine(draft.id);
  $("maker-heading").textContent = editing ? "내 상황 카드 고치기" : "나만의 상황 카드 만들기";
  $("maker-save").textContent = editing ? "저장" : "카드 만들기";
  $("maker-delete").hidden = !editing;
  $("maker-title").value = draft.title;
  $("maker-detail").value = draft.detail;
  $("maker-note").textContent = "";
  for (const button of $("maker-seats").children) button.setAttribute("aria-pressed", Number(button.dataset.max) === seatsOf(draft).max);
  renderPreview();

  const choices = SITUATIONS.map((situation) => {
    const button = make("button");
    const image = make("img");
    image.src = imageOf(situation);
    image.alt = `${situation.title} 그림`;
    button.append(image);
    button.setAttribute("aria-pressed", draft.image === situation.id);
    button.addEventListener("click", () => {
      draft.image = situation.id;
      renderMaker();
    });
    return button;
  });
  const upload = make("button", "", "내 그림");
  if (draft.image.startsWith("data:")) {
    const image = make("img");
    image.src = draft.image;
    image.alt = "내 그림 바꾸기";
    upload.replaceChildren(image);
  }
  upload.setAttribute("aria-pressed", draft.image.startsWith("data:"));
  upload.addEventListener("click", () => $("maker-file").click());
  for (const button of [...choices, upload]) button.type = "button";
  $("maker-images").replaceChildren(...choices, upload);
}

function renderPreview() {
  const { draft } = state;
  const preview = $("maker-preview");
  preview.querySelector("img").src = imageOf(draft);
  preview.querySelector("b").textContent = draft.title || "상황 제목";
  preview.querySelector("small").textContent = draft.detail || "한 줄 설명";
}

function drawIntroPart(part) {
  if (part.line) return make("hr");
  if (part.heading) return make("h4", "", part.heading);
  if (part.image) {
    const image = make("img");
    image.src = `../../images/${part.image}.webp`;
    image.alt = part.alt;
    return image;
  }
  // **굵게** 표시를 기준으로 나누면 홀수 번째가 굵은 글입니다.
  const paragraph = make("p");
  paragraph.append(...part.split("**").map((text, i) => (i % 2 ? make("strong", "", text) : text)));
  return paragraph;
}

function renderCast() {
  const picked = state.picked.map((id) => state.roster.find((c) => c.id === id));
  const situation = currentSituation();
  $("scene-image").src = imageOf(situation);
  $("scene-name").textContent = situation.title;
  $("scene-detail").textContent = situation.detail;
  $("reroll").hidden = !situation.conditions;
  $("story").hidden = !situation.story;
  $("slots-title").hidden = !situation.story;
  $("story-intro").replaceChildren(...(situation.story?.intro ?? []).map(drawIntroPart));
  $("edit-card").hidden = !isMine(situation.id);

  const { min, max } = seatsOf(situation);
  $("slots").classList.toggle("many", max > 2);
  $("slots").replaceChildren(
    ...Array.from({ length: max }, (_, index) => {
      const character = picked[index];
      const slot = make("button", character ? "slot" : "slot empty");
      slot.type = "button";
      if (character) {
        const caption = make("span", "caption");
        caption.append(make("b", "", character.name), make("small", "", character.plotTitle));
        slot.append(makeFace(character), caption);
        slot.title = "눌러서 빼기";
        slot.addEventListener("click", () => togglePick(character.id));
      } else {
        slot.textContent = index < min ? `${index + 1}번 자리` : `${index + 1}번 자리 (비워도 돼요)`;
        slot.disabled = true;
      }
      return slot;
    }),
  );

  $("roster").replaceChildren(
    ...state.roster.map((character) => {
      const chip = make("span", state.picked.includes(character.id) ? "chip on" : "chip");
      const pick = make("button", "", character.name);
      pick.type = "button";
      pick.setAttribute("aria-pressed", state.picked.includes(character.id));
      pick.addEventListener("click", () => togglePick(character.id));
      const remove = make("button", "", "×");
      remove.type = "button";
      remove.setAttribute("aria-label", `${character.name} 지우기`);
      remove.addEventListener("click", () => removeCharacter(character.id));
      chip.append(pick, remove);
      return chip;
    }),
  );
  $("roster-empty").hidden = state.roster.length >= min;

  const ready = picked.length >= min;
  $("find").hidden = ready;
  // 소개가 길어 자리가 화면 밖에 있을 때는, 버튼이 자리로 데려다줍니다.
  $("start").textContent = ready ? "관전 시작" : `캐릭터 앉히기 (${picked.length}/${min})`;
  $("start").disabled = !ready && !situation.story;
  $("memory-section").hidden = !ready;
  $("memories").replaceChildren(...(ready ? picked.map(memoryField) : []));
}

// 대화를 불러오기 전에는 버튼 두 개, 불러온 뒤에는 전달될 내용을 보여줍니다.
function memoryField(character) {
  const box = make("div", "memory-of");
  box.append(make("b", "", `${withJosa(character.name, "과")} 나눈 대화`));
  if (!character.memory) {
    const row = make("div", "row");
    row.append(
      smallButton("채팅방에서 가져오기", () => importFromRoom(character)),
      smallButton("파일 올리기", () => pickMemoryFile(character)),
    );
    box.append(row);
    return box;
  }
  const area = make("textarea");
  area.setAttribute("aria-label", `${character.name}에게 전달될 대화`);
  area.maxLength = MEMORY_LIMIT;
  area.value = character.memory;
  area.addEventListener("change", () => saveMemory(character, area.value));
  const clear = smallButton("지우기", () => saveMemory(character, ""));
  clear.className = "quiet";
  box.append(area, clear);
  return box;
}

function smallButton(text, onClick) {
  const button = make("button", "", text);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

function renderStage(message) {
  const { scene, busy, failed } = state;
  $("stage-title").textContent = `${scene.situation.title}${scene.demo ? " · 샘플" : ""}`;
  $("stage-status").textContent = message ?? (busy ? "" : guideText());
  $("stage-status").classList.toggle("bad", failed);
  $("author-input").placeholder = scene.demo && !nextDemoLine() ? "샘플의 준비된 줄을 다 썼어요" : "작가의 한 줄 입력하기";
  renderSend();
}

// 처음 한 줄을 쓰기 전까지만 쓰는 법을 알려줍니다.
function guideText() {
  if (state.scene.lines.some((line) => line.who === "author")) return "";
  if (state.scene.demo) return "준비된 한 줄을 적어 뒀어요. 보내면 그대로 일어나요.";
  return "“~했다”로 쓰면 그대로 일어나요. 비워 두고 누르면 이어서 봐요.";
}

function renderSend() {
  const { scene, busy, failed } = state;
  const typed = Boolean($("author-input").value.trim());
  const label = typed ? "보내기" : failed ? "다시 시도" : "계속 보기";
  $("send").classList.toggle("typed", typed);
  $("send").setAttribute("aria-label", label);
  $("send").title = label;
  $("send").disabled = busy || (scene.demo && scene.nextShown && !typed);
}

let shownView = null;
function render(message) {
  for (const view of ["home", "maker", "cast", "stage", "settings"]) $(view).hidden = state.view !== view;
  $("top").hidden = state.view === "stage";
  $("open-settings").hidden = ["settings", "maker"].includes(state.view);
  if (state.view === "home") renderHome();
  if (state.view === "maker") renderMaker();
  if (state.view === "cast") renderCast();
  if (state.view === "stage") renderStage(message);
  if (state.view === "settings") {
    $("api-key").value = state.apiKey;
    $("key-note").textContent = "";
    $("save-settings").textContent = state.startAfterKey ? "저장하고 관전 시작" : "저장";
  }
  // 다른 화면으로 넘어가면 맨 위부터 보여줍니다.
  if (shownView !== state.view) scrollTo(0, 0);
  shownView = state.view;
}

// ---------- 제타 카드 끌어다 놓기 ----------

let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 3500);
}

// 끌어온 링크가 제타의 작품 카드면 작품 번호를, 아니면 null을 돌려줍니다.
function droppedPlotId(link) {
  if (!URL.canParse(link)) return null;
  const { hostname, pathname } = new URL(link);
  return hostname === "zeta-ai.io" ? getPlotId(pathname) : null;
}

async function addDropped(link) {
  const plotId = droppedPlotId(link);
  if (!plotId) {
    toast("제타의 작품 카드를 끌어다 놓아 주세요.");
    return;
  }
  toast("캐릭터를 읽는 중…");
  const plot = await fetchPlot(plotId).catch(() => null);
  if (!plot) {
    toast("이 작품은 읽지 못했어요. 소개 페이지를 열어 담아 주세요.");
    return;
  }
  if (plot.characters.length === 1) {
    await saveCharacter(plot, plot.characters[0]);
    toast(`${plot.characters[0].name} 담았어요.`);
    return;
  }
  $("toast").hidden = true;
  openChooser(plot);
}

// 한 작품에 여러 명이 있으면 필요한 만큼 고르게 합니다.
function openChooser(plot) {
  $("chooser-title").textContent = `${plot.title}에서 누구를 담을까요?`;
  $("chooser-names").replaceChildren(
    ...plot.characters.map((character) => {
      const button = make("button", "", character.name);
      button.type = "button";
      button.addEventListener("click", async () => {
        button.disabled = true;
        await saveCharacter(plot, character);
      });
      return button;
    }),
  );
  $("chooser").hidden = false;
}

const canDrop = () => ["home", "cast"].includes(state.view);
document.addEventListener("dragover", (event) => {
  // 링크를 놓아도 패널이 그 주소로 이동하지 않게 막습니다.
  event.preventDefault();
  $("drop-guide").hidden = !canDrop();
});
document.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) $("drop-guide").hidden = true;
});
document.addEventListener("drop", (event) => {
  event.preventDefault();
  $("drop-guide").hidden = true;
  if (canDrop()) addDropped(event.dataTransfer.getData("text/uri-list").split("\n")[0].trim());
});
$("chooser-close").addEventListener("click", () => ($("chooser").hidden = true));

// ---------- 버튼 연결 ----------

let viewBeforeSettings = "home";
function openSettings(startAfterKey) {
  state.startAfterKey = startAfterKey;
  viewBeforeSettings = state.view;
  state.view = "settings";
  render();
}
function closeSettings() {
  state.view = viewBeforeSettings;
  render();
}

$("open-settings").addEventListener("click", () => openSettings(false));
$("get-key").addEventListener("click", () => window.open(KEY_PAGE, "_blank"));
$("close-settings").addEventListener("click", closeSettings);
$("save-settings").addEventListener("click", async () => {
  // PDF에서 두 줄로 나뉜 키를 복사하면 중간에 빈칸이 섞일 수 있어 모두 지웁니다.
  const key = $("api-key").value.replace(/\s+/g, "");
  if (state.startAfterKey && !key) {
    $("key-note").textContent = "API 키를 넣어 주세요. 키 없이 보려면 첫 화면의 샘플을 눌러 보세요.";
    return;
  }
  if (key && !looksLikeKey(key)) {
    $("key-note").textContent = "OpenAI 키가 아닌 것 같아요. sk-로 시작하는 키를 넣어 주세요.";
    return;
  }
  state.apiKey = key;
  await chrome.storage.local.set({ apiKey: key });
  if (state.startAfterKey) startReal();
  else closeSettings();
});
$("back-home").addEventListener("click", () => {
  state.view = "home";
  render();
});
$("open-maker").addEventListener("click", () => openMaker());
$("edit-card").addEventListener("click", () => openMaker(currentSituation()));
$("maker-title").addEventListener("input", (event) => {
  state.draft.title = event.target.value;
  renderPreview();
});
$("maker-detail").addEventListener("input", (event) => {
  state.draft.detail = event.target.value;
  renderPreview();
});
$("memory-file").addEventListener("change", async (event) => {
  const [file] = event.target.files;
  const character = memoryFileFor;
  if (!file || !character) return;
  const text = readTranscript(file.name, await file.text(), htmlToText);
  event.target.value = "";
  await useTranscript(character, text);
});
for (const button of $("maker-seats").children) {
  button.addEventListener("click", () => {
    Object.assign(state.draft, { min: Number(button.dataset.min), max: Number(button.dataset.max) });
    renderMaker();
  });
}
$("maker-file").addEventListener("change", async (event) => {
  const { draft } = state;
  const file = event.target.files[0];
  event.target.value = ""; // 같은 파일을 다시 골라도 반응하게 합니다.
  if (!file) return;
  try {
    draft.image = await shrinkImage(file);
    if (state.view === "maker" && state.draft === draft) renderMaker();
  } catch {
    $("maker-note").textContent = "이 그림은 열 수 없어요. 다른 파일을 골라 주세요.";
  }
});
$("maker-form").addEventListener("submit", (event) => {
  event.preventDefault();
  saveDraft();
});
$("maker-delete").addEventListener("click", deleteDraft);
$("maker-cancel").addEventListener("click", () => {
  state.view = isMine(state.draft.id) ? "cast" : "home";
  render();
});
$("reroll").addEventListener("click", () => {
  state.conditionIndex += 1;
  render();
});
$("find").addEventListener("click", () => window.open(ZETA_RANKING, "_blank"));
$("start").addEventListener("click", () => {
  if (state.picked.length < seatsOf(currentSituation()).min) {
    $("slots").scrollIntoView({ block: "center", behavior: "smooth" });
    return;
  }
  if (state.apiKey) startReal();
  else openSettings(true);
});
$("start-demo").addEventListener("click", startDemo);
$("finish").addEventListener("click", finishScene);
$("author-form").addEventListener("submit", (event) => {
  event.preventDefault();
  send();
});
$("author-input").addEventListener("input", renderSend);
$("author-input").addEventListener("keydown", (event) => {
  // 한글은 글자를 조합하는 중에도 Enter가 들어오므로, 조합이 끝난 뒤에만 보냅니다.
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  if ($("author-input").value.trim()) send();
});

await load();
render();
