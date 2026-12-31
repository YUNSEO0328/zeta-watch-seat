// AI 답변을 화면에 쓸 수 있는 모양으로 바꿉니다. AI가 형식을 어길 수 있어 하나씩 확인합니다.
import { LABELS } from "./cast.js";

const MAX_LINES = 12;
const MAX_TEXT = 300;

function toWho(raw, cast) {
  const who = String(raw ?? "").trim();
  const index = cast.findIndex((character, i) => who === LABELS[i] || who === character.name);
  if (index >= 0) return LABELS[index];
  if (who === "지문") return "stage";
  return null;
}

export function parseScene(text, cast) {
  // ```json 같은 군더더기가 붙어도 첫 { 부터 마지막 } 까지만 읽습니다.
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("BAD_FORMAT");

  let data;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error("BAD_FORMAT");
  }
  const lines = (Array.isArray(data.lines) ? data.lines : [])
    .map((line) => ({ who: toWho(line?.who, cast), text: String(line?.text ?? "").trim().slice(0, MAX_TEXT) }))
    .filter((line) => line.who && line.text)
    .slice(0, MAX_LINES);
  if (lines.length === 0) throw new Error("BAD_FORMAT");

  return lines;
}
