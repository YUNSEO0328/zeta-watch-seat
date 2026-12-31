// 장면에 앉은 순서대로 A, B, C, D라고 부릅니다. 한 장면에는 최대 4명까지 앉습니다.
export const LABELS = ["A", "B", "C", "D"];
export const MAX_CAST = LABELS.length;

export function nameOf(who, cast) {
  return cast[LABELS.indexOf(who)].name;
}
