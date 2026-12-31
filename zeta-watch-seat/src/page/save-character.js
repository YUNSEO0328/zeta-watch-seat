// 고른 캐릭터를 브라우저 저장소에 담습니다. 제타 페이지와 관전석 패널이 함께 씁니다.
const MAX_PROFILE = 1500;
const MAX_INTRO = 800;

async function saveCharacter(plot, character) {
  const { roster = [] } = await chrome.storage.local.get("roster");
  const id = `${plot.plotId}:${character.name}`;
  const saved = {
    id,
    name: character.name,
    plotTitle: plot.title,
    profile: character.profile.slice(0, MAX_PROFILE),
    intro: plot.intro.slice(0, MAX_INTRO),
    image: character.image,
    memory: roster.find((c) => c.id === id)?.memory ?? "",
  };
  await chrome.storage.local.set({ roster: [saved, ...roster.filter((c) => c.id !== id)] });
}
