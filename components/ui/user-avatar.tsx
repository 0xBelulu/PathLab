"use client";

import Image from "next/image";
import { createContext, useContext, type ReactNode } from "react";
import { kanshanAvatarSrc, type KanshanAvatarVariant } from "@/lib/person-avatars";

export const defaultUserAvatar = "plain" satisfies KanshanAvatarVariant;

const UserAvatarContext = createContext<KanshanAvatarVariant | undefined>(undefined);

export function UserAvatarProvider({ avatar, children }: { avatar: KanshanAvatarVariant; children: ReactNode }) {
  return <UserAvatarContext.Provider value={avatar}>{children}</UserAvatarContext.Provider>;
}

export function useUserAvatar() {
  return useContext(UserAvatarContext);
}

export function UserAvatar({ variant, className = "" }: { variant: KanshanAvatarVariant; className?: string }) {
  return <Image className={`user-avatar${className ? ` ${className}` : ""}`} src={kanshanAvatarSrc(variant)}
    alt="" width={64} height={64} unoptimized />;
}
