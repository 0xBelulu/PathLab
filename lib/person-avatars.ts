const personVariants = ["glasses", "beanie", "headphones", "scarf", "beret", "plain"] as const;
const avatarRoot = "/pathlab/group-chat/avatars";

export const kanshanAvatarCharacters = [
  { name: "小满", directory: "xiaoman", poses: [
    { id: "plain", label: "小满在这" },
    { id: "plain-sit", label: "坐一会儿" },
    { id: "plain-look-up", label: "抬头看看" },
    { id: "plain-sprawl", label: "摊成一团" },
    { id: "plain-turn", label: "回头找你" },
  ] },
  { name: "墨点", directory: "modian", poses: [
    { id: "glasses", label: "让我瞧瞧" },
    { id: "glasses-sit", label: "坐定了" },
    { id: "glasses-adjust", label: "扶扶眼镜" },
    { id: "glasses-chin", label: "托腮想想" },
    { id: "glasses-turn", label: "回头一瞥" },
  ] },
  { name: "四拍", directory: "sipai", poses: [
    { id: "headphones", label: "等前奏" },
    { id: "headphones-sit", label: "坐着听" },
    { id: "headphones-listen", label: "听你说" },
    { id: "headphones-immersed", label: "听入迷了" },
    { id: "headphones-tap", label: "打个拍子" },
  ] },
  { name: "苔苔", directory: "taitai", poses: [
    { id: "scarf", label: "暖乎乎" },
    { id: "scarf-sit", label: "坐一会儿" },
    { id: "scarf-peek", label: "偷偷看" },
    { id: "scarf-hold-scarf", label: "抱紧围巾" },
    { id: "scarf-wave", label: "打个招呼" },
  ] },
  { name: "栗团子", directory: "lituanzi", poses: [
    { id: "beanie", label: "帽子刚好" },
    { id: "beanie-sit", label: "坐好啦" },
    { id: "beanie-cover-eyes", label: "躲进帽子" },
    { id: "beanie-turn", label: "歪帽回头" },
    { id: "beanie-hold-hat", label: "捂住帽子" },
  ] },
  { name: "洛可", directory: "luoke", poses: [
    { id: "beret", label: "戴好帽子" },
    { id: "beret-sit", label: "坐得端正" },
    { id: "beret-tip", label: "抬帽问好" },
    { id: "beret-turn", label: "回头一瞥" },
    { id: "beret-bow", label: "摘帽谢幕" },
  ] },
] as const;

export type KanshanAvatarVariant = typeof kanshanAvatarCharacters[number]["poses"][number]["id"];

const avatarSources = new Map<string, string>();
for (const { directory, poses } of kanshanAvatarCharacters) {
  for (const { id } of poses) {
    const folder = id === poses[0].id ? avatarRoot : `${avatarRoot}/${directory}`;
    avatarSources.set(id, `${folder}/${id}.webp`);
  }
}

export function isKanshanAvatarVariant(value: unknown): value is KanshanAvatarVariant {
  return typeof value === "string" && avatarSources.has(value);
}

export function kanshanAvatarSrc(variant: KanshanAvatarVariant) {
  return avatarSources.get(variant) ?? `${avatarRoot}/plain.webp`;
}

const avatarPaths = new Set<string>(personVariants.map(kanshanAvatarSrc));

export function isKanshanAvatar(path: string) {
  return avatarPaths.has(path);
}

export function kanshanAvatarForKey(key: string) {
  let hash = 2166136261;
  for (const character of key) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  return kanshanAvatarSrc(personVariants[hash % personVariants.length]);
}

export function personSnapshotAvatar(portrait: string | undefined, conversationId: string, cardId: string) {
  if (portrait && isKanshanAvatar(portrait)) return portrait;
  return kanshanAvatarForKey(JSON.stringify([conversationId, cardId]));
}
