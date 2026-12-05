const variants = ["glasses", "beanie", "headphones", "scarf", "beret", "plain"] as const;

export function kanshanAvatarSrc(variant: typeof variants[number]) {
  return `/pathlab/group-chat/avatars/${variant}.webp`;
}

const avatarPaths = new Set<string>(variants.map(kanshanAvatarSrc));

export function isKanshanAvatar(path: string) {
  return avatarPaths.has(path);
}

export function kanshanAvatarForKey(key: string) {
  let hash = 2166136261;
  for (const character of key) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  return kanshanAvatarSrc(variants[hash % variants.length]);
}

export function personSnapshotAvatar(portrait: string | undefined, conversationId: string, cardId: string) {
  if (portrait && isKanshanAvatar(portrait)) return portrait;
  return kanshanAvatarForKey(JSON.stringify([conversationId, cardId]));
}
