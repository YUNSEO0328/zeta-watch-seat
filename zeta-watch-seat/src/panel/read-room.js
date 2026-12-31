// 열려 있는 제타 채팅방에서 최근 대화를 가져옵니다. 유저가 버튼을 누를 때 한 번만 실행합니다.
const ENOUGH_MESSAGES = 60;

export async function readOpenRoom() {
  const tabs = await chrome.tabs.query({ url: "https://zeta-ai.io/*/rooms/*" });
  // 보고 있는 채팅방, 없으면 가장 최근에 본 채팅방을 고릅니다.
  const [tab] = tabs.sort((a, b) => b.active - a.active || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
  if (!tab) throw new Error("NO_ROOM");
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    func: collectMessages,
    args: [ENOUGH_MESSAGES],
  });
  const messages = results.map((r) => r.result ?? []).reduce((best, found) => (found.length > best.length ? found : best), []);
  if (messages.length === 0) throw new Error("NO_MESSAGES");
  return messages;
}

// 채팅방 안에서 실행됩니다. 바깥의 변수나 함수를 쓸 수 없어 필요한 것을 모두 안에 적습니다.
// 제타는 화면에 보이는 말풍선만 그리므로, 맨 아래에서 위로 올라가며 모은 뒤 원래 자리로 돌아옵니다.
async function collectMessages(enough) {
  const log = document.querySelector('[role="log"]');
  if (!log) return [];
  let scroller = log;
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
  const wait = () => new Promise((resolve) => setTimeout(resolve, 250));

  const read = (item) => {
    const body = item.querySelector(".chat");
    if (!body) return null;
    const copy = body.cloneNode(true);
    for (const em of copy.querySelectorAll("em")) em.textContent = `*${em.textContent}*`;
    const text = [...(copy.querySelectorAll("p").length ? copy.querySelectorAll("p") : [copy])].map((p) => p.textContent.trim()).filter(Boolean).join(" ");
    return text ? { name: item.querySelector("span.caption1")?.textContent.trim() ?? "", text } : null;
  };

  const seen = new Set();
  let messages = [];
  const collect = () => {
    const items = [...log.querySelectorAll('[data-key^="message-"]')].filter((item) => !seen.has(item.dataset.key));
    items.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    for (const item of items) seen.add(item.dataset.key);
    messages = [...items.map(read).filter(Boolean), ...messages];
    return items.length;
  };

  if (!scroller) {
    collect();
    return messages;
  }
  const before = scroller.scrollTop;
  scroller.scrollTop = scroller.scrollHeight;
  await wait();
  collect();
  for (let empty = 0; messages.length < enough && empty < 3; ) {
    scroller.scrollTop -= scroller.clientHeight * 0.7;
    await wait();
    empty = collect() ? 0 : empty + 1;
  }
  scroller.scrollTop = before;
  return messages;
}
