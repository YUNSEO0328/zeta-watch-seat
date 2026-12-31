// 홈, 랭킹, 검색의 작품 카드에 마우스를 올리면 '+ 관전석' 버튼을 띄웁니다.
// 제타가 그린 카드 안에는 아무것도 넣지 않고, 그 위에 버튼 하나만 겹쳐 둡니다.

const cardHost = document.createElement("div");
cardHost.id = "watch-seat-card-button";
cardHost.hidden = true;
const cardRoot = cardHost.attachShadow({ mode: "open" });
cardRoot.innerHTML = `<style>${BUTTON_STYLE}
  .box { position: static; }
  button { white-space: nowrap; padding: 6px 12px; font-size: 13px; }
</style><div class="box"><button class="main"></button><div class="names" hidden></div></div>`;
const cardMain = cardRoot.querySelector(".main");
const cardNames = cardRoot.querySelector(".names");
let hoveredPlotId = null;

function hideCardButton() {
  cardHost.hidden = true;
  hoveredPlotId = null;
}

function showCardButton(link) {
  const plotId = getPlotId(new URL(link.href).pathname);
  if (!plotId || plotId === hoveredPlotId) return;
  hoveredPlotId = plotId;
  const box = link.getBoundingClientRect();
  Object.assign(cardHost.style, { position: "fixed", zIndex: 2147483000, right: `${document.documentElement.clientWidth - box.right + 8}px`, top: `${box.top + 8}px` });
  cardMain.textContent = "+ 관전석";
  delete cardMain.dataset.done;
  cardNames.hidden = true;
  cardHost.hidden = false;
}

async function addFromCard(plot, character) {
  cardNames.hidden = true;
  await saveCharacter(plot, character);
  if (hoveredPlotId !== plot.plotId) return;
  cardMain.textContent = `${character.name} 담음 · 열기`;
  cardMain.dataset.done = "yes";
}

cardMain.addEventListener("click", async () => {
  if (cardMain.dataset.done) {
    chrome.runtime.sendMessage({ type: "OPEN_PANEL" });
    return;
  }
  const plotId = hoveredPlotId;
  cardMain.textContent = "읽는 중…";
  const plot = await fetchPlot(plotId).catch(() => null);
  if (hoveredPlotId !== plotId) return;
  if (!plot) {
    cardMain.textContent = "소개 페이지에서 담아 주세요";
    return;
  }
  if (plot.characters.length === 1) {
    addFromCard(plot, plot.characters[0]);
    return;
  }
  cardMain.textContent = "누구를 담을까요?";
  cardNames.replaceChildren(
    ...plot.characters.map((character) => {
      const button = document.createElement("button");
      button.textContent = character.name;
      button.addEventListener("click", () => addFromCard(plot, character));
      return button;
    }),
  );
  cardNames.hidden = false;
});

document.addEventListener("mouseover", (event) => {
  if (event.target === cardHost) return;
  // 그림이 있는 작품 링크만 카드로 봅니다.
  const link = event.target.closest?.('a[href*="/plots/"]');
  if (link?.querySelector("img")) showCardButton(link);
  else hideCardButton();
});
addEventListener("scroll", hideCardButton, { capture: true, passive: true });
document.body.append(cardHost);
