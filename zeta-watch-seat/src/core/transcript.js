// 저장해 둔 대화를 AI에게 전할 수 있는 글로 바꿉니다.
// 제타에는 대화를 내보내는 기능이 없어, 유저마다 다른 도구로 저장한 파일을 모두 받아야 합니다.
export const MEMORY_LIMIT = 1500;

const TEXT_KEYS = ["content", "text", "message", "body"];
const NAME_KEYS = ["name", "speaker", "author", "characterName", "sender", "role"];

const firstString = (item, keys) => keys.map((key) => item[key]).find((value) => typeof value === "string" && value.trim());

function nameIn(item) {
  return firstString(item, NAME_KEYS) ?? firstString(item.character ?? {}, NAME_KEYS);
}

// JSON 안에서 대화처럼 생긴 목록 중 가장 긴 것을 찾습니다.
function findMessages(value) {
  if (!value || typeof value !== "object") return [];
  const here = Array.isArray(value) ? value.filter((item) => item && typeof item === "object" && firstString(item, TEXT_KEYS)) : [];
  return Object.values(value).map(findMessages).reduce((best, found) => (found.length > best.length ? found : best), here);
}

function fromJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return "";
  }
  return joinMessages(findMessages(data).map((item) => ({ name: nameIn(item), text: firstString(item, TEXT_KEYS) })));
}

export function joinMessages(messages) {
  return messages.map(({ name, text }) => (name ? `${name}: ${text}` : text)).join("\n");
}

// htmlToText는 화면에서만 쓸 수 있는 기능(DOMParser)이라 밖에서 받습니다.
export function readTranscript(fileName, text, htmlToText) {
  const kind = fileName.split(".").pop().toLowerCase();
  const plain = kind === "json" ? fromJson(text) : /^html?$/.test(kind) ? htmlToText(text) : text;
  return plain.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{2,}/g, "\n").trim();
}

// 가장 최근 대화가 중요하므로 뒤에서부터 담고, 문장 중간이 아니라 줄 처음에서 시작합니다.
export function recentPart(text, limit = MEMORY_LIMIT) {
  if (text.length <= limit) return text;
  const tail = text.slice(-limit);
  const lineStart = tail.indexOf("\n") + 1;
  return lineStart > 0 && lineStart < limit / 2 ? tail.slice(lineStart) : tail;
}
