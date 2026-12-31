// 제타의 작품 소개 페이지에서 캐릭터 정보를 읽습니다.
// 제타 화면 구조에 기대는 코드는 이 파일에만 둡니다. 화면이 바뀌면 여기만 고치면 됩니다.

const PLOT_PATH = /\/plots\/([0-9a-f-]{36})\/profile/;

function getPlotId(pathname) {
  return pathname.match(PLOT_PATH)?.[1] ?? null;
}

function clean(text) {
  return (text ?? "").replace(/[\u3164\u200b]/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

// 문단(p) 단위로 나뉜 글을 줄바꿈을 살려 합칩니다.
function paragraphs(element) {
  return clean([...(element?.querySelectorAll("p") ?? [])].map((p) => p.textContent).join("\n"));
}

// 그림은 저장하지 않고 제타의 주소만 기억합니다.
function readImage(card) {
  const src = card.querySelector("img")?.getAttribute("src") ?? "";
  return src.startsWith("https://image.zeta-ai.io/") ? src : "";
}

function findHeading(root, label) {
  return [...root.querySelectorAll("h3")].find((h) => h.textContent.trim() === label);
}

// 성공하면 { plotId, title, intro, characters: [{ name, profile, image }] }, 아직 없으면 null
function readPlot(doc, plotId) {
  const characterHeading = findHeading(doc, "캐릭터");
  const introHeading = findHeading(doc, "소개");
  if (!characterHeading) return null;

  // '캐릭터' 제목 옆에 놓인 카드가 캐릭터 한 명씩입니다.
  const cards = [...characterHeading.parentElement.children].filter((el) => el !== characterHeading);
  const characters = cards
    .map((card) => {
      const name = clean(card.querySelector(".heading2")?.textContent);
      const profile = paragraphs(card);
      return { name, profile, image: readImage(card) };
    })
    .filter((c) => c.name && c.profile);
  if (characters.length === 0) return null;

  return {
    plotId,
    // 작품 제목은 화면의 첫 h3입니다.
    title: clean(doc.querySelector("h3")?.textContent),
    intro: paragraphs(introHeading?.nextElementSibling),
    characters,
  };
}

// 소개 페이지를 열지 않고도 읽습니다. 로그인 정보 없이 공개된 내용만 받아옵니다.
async function fetchPlot(plotId) {
  const response = await fetch(`https://zeta-ai.io/ko/plots/${plotId}/profile`, { credentials: "omit" });
  if (!response.ok) return null;
  const doc = new DOMParser().parseFromString(await response.text(), "text/html");
  return readPlot(doc, plotId);
}
