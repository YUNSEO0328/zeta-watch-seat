// 장면을 쓸 AI(OpenAI)를 부릅니다. 유저가 직접 넣은 API 키만 사용합니다.
const MODEL = "gpt-6.1-terra";
const API_URL = "https://api.openai.com/v1/responses";
const TIMEOUT_MS = 120_000;

// OpenAI 키는 sk-로 시작합니다.
export const looksLikeKey = (key) => key.startsWith("sk-");

// 유저에게 보여줄 말로 바꿉니다.
export const ERROR_TEXT = {
  BAD_KEY: "API 키가 맞지 않아요. 설정에서 다시 확인해 주세요.",
  NO_MODEL: "이 키로는 장면을 쓰는 AI 모델을 쓸 수 없어요. OpenAI에서 키의 권한을 확인해 주세요.",
  TOO_MANY: "요청이 많아 잠시 막혔어요. 조금 뒤에 다시 시도해 주세요.",
  NO_CREDIT: "OpenAI에 충전된 금액이 없어요. OpenAI 결제 화면(Billing)에서 잔액을 확인해 주세요.",
  SPEND_LIMIT: "정해 둔 지출 한도에 걸렸어요. OpenAI에서 키나 프로젝트의 한도를 확인해 주세요.",
  BUSY: "AI 서버가 붐벼요. 조금 뒤에 다시 시도해 주세요.",
  BLOCKED: "안전 기준에 걸려 장면을 쓰지 못했어요. 적은 내용이나 상황을 바꿔 보세요.",
  BAD_FORMAT: "AI가 장면을 제대로 쓰지 못했어요. 다시 시도해 주세요.",
  TIMEOUT: "답이 너무 늦어 멈췄어요. 다시 시도해 주세요.",
  NETWORK: "연결하지 못했어요. 인터넷 상태를 확인해 주세요.",
};

// 같은 429 오류라도 돈이 없는 것과 요청이 많은 것은 해결 방법이 다르므로 나눠서 안내합니다.
function reasonOf(status, error) {
  const labels = [error?.code, error?.type].filter((label) => typeof label === "string");
  if (labels.some((label) => /spend_limit|usage_limit/.test(label))) return "SPEND_LIMIT";
  if (labels.some((label) => /insufficient_quota|credit_balance/.test(label))) return "NO_CREDIT";
  if (status === 401 || status === 403) return "BAD_KEY";
  if (status === 400 || status === 404) return "NO_MODEL";
  if (status === 429) return "TOO_MANY";
  return status >= 500 ? "BUSY" : "NETWORK";
}

// 짧은 장면에는 깊은 추론이 필요 없어, 오래 고민하지 말고 바로 쓰게 합니다(effort: low).
export async function askAI({ apiKey, system, user }) {
  let response;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: MODEL, instructions: system, input: user, reasoning: { effort: "low" }, store: false }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(error.name === "TimeoutError" ? "TIMEOUT" : "NETWORK");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const failure = new Error(reasonOf(response.status, data.error));
    // 원인을 찾을 수 있게 OpenAI가 보낸 오류 이름을 함께 전합니다.
    failure.detail = [response.status, data.error?.code].filter(Boolean).join(" ");
    throw failure;
  }
  const text = readText(data);
  if (!text) throw new Error("BLOCKED");
  return text;
}

function readText({ output = [] }) {
  return output
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content)
    .filter((part) => part.type === "output_text")
    .map((part) => part.text)
    .join("");
}
