// 상황 카드입니다. 항목을 추가하면 첫 화면에 카드가 바로 늘어납니다.
// 어떤 작품끼리도 어울리도록, 연애나 신체 접촉을 전제로 한 상황은 넣지 않습니다.
//
// title, detail : 카드에 보이는 글. AI에게도 그대로 전달됩니다.
// rule          : (선택) 이 상황에서 AI가 더 지킬 것
// min, max      : (선택) 앉을 수 있는 사람 수. 없으면 두 명
// conditions    : (선택) title의 ○○에 들어갈 말. 시작할 때 하나가 정해지고 유저가 바꿀 수 있습니다.
// story         : (선택) 소개와 시작 에피소드. stories.js에 있습니다.
// hiddenRole    : (선택) 한 명에게 몰래 맡길 역할. 시작할 때 무작위로 정해지고 AI만 압니다.
// 그림은 images/{id}.webp (가로 3 : 세로 4)를 씁니다.
import { MAFIA_STORY, ZOMBIE_STORY } from "./stories.js";

export const SITUATIONS = [
  {
    id: "zombie",
    title: "좀비 사태 첫날",
    detail: "살아남은 사람은 둘뿐이다",
    rule: "좀비는 멀리서 다가오는 위협으로만 쓴다. 다치거나 잔인한 장면은 그리지 않고 두 사람의 호흡에 집중한다. 밤새 버티면 구조 헬기가 오지만 자리는 하나뿐이다. 이 사실이 두 사람 사이에 계속 남는다. 시간은 조금씩만 흐른다.",
    story: ZOMBIE_STORY,
  },
  {
    id: "mafia",
    title: "이 중에 마피아가 있다",
    detail: "투표까지 5분, 서로를 의심한다",
    min: 3,
    max: 4,
    rule: "여럿이 둘러앉아 하는 마피아 게임이다. 실제 폭력은 없다. 마피아는 한 명이고, 작가의 한 줄이 밝히거나 투표가 끝나기 전에는 누구인지 드러내지 않는다. 각자 자기 성격대로 의심하고 변명한다.",
    hiddenRole: "마피아",
    story: MAFIA_STORY,
  },
  {
    id: "novel",
    title: "로판 소설에 둘 다 빙의",
    detail: "하필 1화에서 퇴장하는 엑스트라다",
    rule: "두 사람은 기억, 성격, 말투는 그대로인 채 같은 소설 속 엑스트라의 몸으로 눈을 떴다. 소설은 지어낸 것이며 실제 작품 이름을 쓰지 않는다.",
  },
  {
    id: "group",
    title: "모르는 단톡방에 초대됐다",
    detail: "나가기 버튼이 눌리지 않는다",
    min: 3,
    max: 4,
    rule: "모두 단체 채팅방에서만 만난다. 대사는 각자 보낸 메시지이고, 말투와 띄어쓰기에도 성격이 드러난다. 지문은 입장, 읽음, 사진 전송 같은 알림으로만 쓴다. 첫 지문은 초대 알림이다.",
  },
  {
    id: "island",
    title: "무인도에 단둘이 조난",
    detail: "남은 건 생수 한 병",
  },
  {
    id: "house",
    title: "셰어하우스 입주 첫날",
    detail: "욕실은 하나, 규칙은 아직 없다",
    min: 3,
    max: 4,
    rule: "각자 방은 따로 있고 거실과 욕실만 함께 쓴다. 생활 습관의 차이에서 사건이 생긴다.",
  },
  {
    id: "room",
    title: "○○ 안 하면 못 나가는 방",
    detail: "눈을 떠 보니 둘이 갇혀 있다",
    rule: "문에 적힌 조건을 두 사람이 함께 채워야만 문이 열린다. 조건을 순순히 채우지 않고 실랑이하며, 한 번에 조금씩만 나아간다. 어설프게 채우면 문은 열리지 않는다.",
    conditions: ["서로 칭찬 열 번", "상대 웃기기", "비밀 하나씩 말하기", "상대 말투 따라 하기", "동시에 같은 말 하기", "진심으로 사과하기"],
  },
  {
    id: "swap",
    title: "둘의 몸이 바뀌었다",
    detail: "거울 속에 처음 보는 얼굴이 있다",
    rule: "A의 몸에는 B가, B의 몸에는 A가 들어가 있다. 대사의 이름은 몸이 아니라 속에 든 사람을 기준으로 쓰고, 말투도 속에 든 사람의 것이다.",
  },
];

// 앉을 수 있는 사람 수를 돌려줍니다.
export function seatsOf({ min = 2, max = min }) {
  return { min, max };
}

// ○○이 있는 카드는 조건을 채워 돌려줍니다. index를 바꾸면 다른 조건이 됩니다.
export function fillSituation(situation, index = 0) {
  if (!situation.conditions) return situation;
  const condition = situation.conditions[index % situation.conditions.length];
  return { ...situation, title: situation.title.replace("○○", `‘${condition}’`) };
}
