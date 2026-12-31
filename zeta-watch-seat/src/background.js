// 툴바 아이콘을 누르면 관전석(사이드 패널)을 엽니다.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

// 제타 페이지의 '관전석 열기' 버튼이 보낸 부탁을 받습니다.
// sidePanel.open은 사용자가 누른 직후에만 허용되므로 다른 작업보다 먼저 부릅니다.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "OPEN_PANEL" && sender.tab) {
    chrome.sidePanel.open({ tabId: sender.tab.id }).catch(console.error);
  }
});
