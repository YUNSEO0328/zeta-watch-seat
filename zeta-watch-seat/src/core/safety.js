// 어린 인물이 나오는 작품인지 확인합니다. 하나라도 걸리면 보호 규칙을 켭니다.
// '아가'는 "마피아가", "돌아가다", "아가씨"에, '아기'는 "아기자기"에 걸리지 않게 앞뒤 글자를 함께 봅니다.
const YOUNG_WORDS = /어린\s?아이|(?<![가-힣])아기(?!자기)|(?<![가-힣])아가(?!씨|미)|꼬마|유치원|어린이집|초등|중학|고등학|고딩|중딩|미성년|육아|[남여]동생|늦둥이/;
// "21세기", "3세대" 같은 말은 나이로 보지 않습니다.
const AGE = /(\d{1,3})\s*(?:살|세)(?!기|대)/g;

export function mentionsMinor(text) {
  if (YOUNG_WORDS.test(text)) return true;
  return [...text.matchAll(AGE)].some((match) => Number(match[1]) < 19);
}

// 유저가 만든 상황에 어린 인물이 나올 수도 있으므로 상황도 함께 봅니다.
export function needsMinorGuard(cast, situation) {
  if (situation && mentionsMinor(`${situation.title}\n${situation.detail}`)) return true;
  return cast.some((c) => mentionsMinor(`${c.profile}\n${c.intro}\n${c.useMemory ? c.memory : ""}`));
}
