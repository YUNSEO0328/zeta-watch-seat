// 이름 끝의 받침에 맞춰 조사를 붙입니다. 예: 서백이, 이레가
const PAIRS = { 이: "가", 은: "는", 을: "를", 과: "와" };

export function withJosa(name, josa) {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  const isHangul = code >= 0 && code < 11172;
  if (!isHangul) return `${name}${josa}(${PAIRS[josa]})`;
  return name + (code % 28 ? josa : PAIRS[josa]);
}
