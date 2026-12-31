// 작품 소개 페이지에 '관전석에 담기' 버튼을 띄웁니다.

const HOST_ID = "watch-seat-button";

// 목록의 카드 버튼(card-button.js)도 같은 모양을 씁니다.
const BUTTON_STYLE = `
  .box { position: fixed; right: 24px; bottom: 96px; z-index: 2147483000; display: flex; flex-direction: column;
         align-items: flex-end; gap: 8px; font: 600 14px/1.4 "Pretendard Variable", system-ui, sans-serif; }
  button { border: 1px solid rgba(255,255,255,.18); border-radius: 999px; padding: 11px 18px; background: #212122; color: #fff;
           font: inherit; cursor: pointer; box-shadow: 0 6px 20px rgba(0,0,0,.4); }
  button:hover { background: #333336; }
  .main[data-done] { background: #6728ff; border-color: #6728ff; }
  .main[data-done]:hover { background: #7a42ff; }
  button:focus-visible { outline: 3px solid #a58bff; outline-offset: 2px; }
  .names { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
  .names[hidden] { display: none; }
`;

function mountButton(plotId) {
  const host = document.createElement("div");
  host.id = HOST_ID;
  host.dataset.plotId = plotId;
  // 제타의 스타일과 서로 영향을 주지 않도록 Shadow DOM 안에 그립니다.
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${BUTTON_STYLE}</style><div class="box"><div class="names" hidden></div><button class="main">관전석에 담기</button></div>`;
  const main = root.querySelector(".main");
  const names = root.querySelector(".names");

  const add = async (plot, character) => {
    names.hidden = true;
    await saveCharacter(plot, character);
    main.textContent = `${character.name} 담음 · 관전석 열기`;
    main.dataset.done = "yes";
  };

  main.addEventListener("click", () => {
    if (main.dataset.done) {
      chrome.runtime.sendMessage({ type: "OPEN_PANEL" });
      return;
    }
    const plot = readPlot(document, plotId);
    if (!plot) {
      main.textContent = "아직 읽는 중이에요. 다시 눌러 주세요";
      return;
    }
    if (plot.characters.length === 1) {
      add(plot, plot.characters[0]);
      return;
    }
    // 등장인물이 여럿이면 누구를 담을지 고르게 합니다.
    names.replaceChildren(
      ...plot.characters.map((character) => {
        const button = document.createElement("button");
        button.textContent = character.name;
        button.addEventListener("click", () => add(plot, character));
        return button;
      }),
    );
    names.hidden = !names.hidden;
  });
  document.body.append(host);
}

// 제타는 새로고침 없이 화면을 바꾸므로, 주소를 주기적으로 확인합니다.
function syncButton() {
  const plotId = getPlotId(location.pathname);
  const current = document.getElementById(HOST_ID);
  if (current?.dataset.plotId === plotId) return;
  current?.remove();
  if (plotId) mountButton(plotId);
}
syncButton();
setInterval(syncButton, 800);
