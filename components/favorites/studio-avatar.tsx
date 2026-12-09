"use client";

import Image from "next/image";
import { useState } from "react";
import { Avatar } from "@/components/favorites/group-chat-view";
import { StudioSectionHeader } from "@/components/favorites/studio-section-header";
import { Icon } from "@/components/ui/icons";
import { defaultUserAvatar, UserAvatar } from "@/components/ui/user-avatar";
import { ApiRequestError } from "@/lib/client/client-api";
import { kanshanAvatarSrc, type KanshanAvatarVariant } from "@/lib/person-avatars";

const accessories = [
  { variant: "glasses", label: "眼镜" },
  { variant: "headphones", label: "耳机" },
  { variant: "scarf", label: "围巾" },
  { variant: "beanie", label: "毛线帽" },
  { variant: "beret", label: "贝雷帽" },
] as const;
const portraits = ["plain", ...accessories.map(({ variant }) => variant)] as const;

export function StudioAvatar({ avatar, connected, saving, ephemeral, onSave }: {
  avatar?: KanshanAvatarVariant;
  connected: boolean;
  saving?: boolean;
  ephemeral?: boolean;
  onSave: (avatar: KanshanAvatarVariant) => Promise<void> | void;
}) {
  const [trial, setTrial] = useState<KanshanAvatarVariant>();
  const [error, setError] = useState("");
  const variant = trial ?? avatar ?? defaultUserAvatar;
  const accessory = accessories.find((item) => item.variant === variant);
  const saved = variant === avatar;
  const canSave = connected && !saved && !saving;

  function tryOn(next: KanshanAvatarVariant) {
    setTrial(next);
    setError("");
  }

  async function save() {
    if (!canSave) return;
    setError("");
    try {
      await onSave(variant);
      setTrial((current) => current === variant ? undefined : current);
    } catch (problem) {
      setError(problem instanceof ApiRequestError ? problem.message : "小像暂时没能保存，请重试。");
    }
  }

  return <>
    <StudioSectionHeader title="我的小像" subtitle="给看山戴点什么，试试做你的头像。" />
    <div className="favorites-body">
      <div className="studio-avatar-desk">
        <div className="studio-avatar-fitting">
          <div className="studio-avatar-frame paper-card">
            <div className="studio-avatar-portrait" role="img" aria-label={accessory ? `戴着${accessory.label}的看山` : "未佩戴道具的看山"}>
              {portraits.map((portrait) => <Image key={portrait} src={kanshanAvatarSrc(portrait)}
                data-active={portrait === variant || undefined}
                loading="eager" unoptimized width={256} height={256} alt="" />)}
            </div>
          </div>
          <div className="studio-avatar-tray" role="group" aria-label="试戴道具">
            {accessories.map((item) => <button key={item.variant} type="button" className="studio-avatar-prop"
              data-prop={item.variant} aria-pressed={variant === item.variant}
              onClick={() => tryOn(variant === item.variant ? "plain" : item.variant)}>
              <Image src={kanshanAvatarSrc(item.variant)} alt="" width={80} height={40} unoptimized />
              <span>{item.label}</span>
            </button>)}
          </div>
          <button type="button" className="studio-avatar-remove paper-action is-quiet" aria-disabled={variant === "plain"}
            onClick={() => { if (variant !== "plain") tryOn("plain"); }}>
            <Icon name="undo" size={14} />取下道具
          </button>
        </div>
        <div className="studio-avatar-preview">
          <section className="studio-avatar-chat paper-card" aria-label="群聊预览">
            <h3>群聊预览</h3>
            <div className="group-chat-messages">
              <div className="group-chat-message" data-speaker="member">
                <Avatar src={kanshanAvatarSrc("scarf")} />
                <div className="group-chat-message-content">
                  <div className="group-chat-message-heading"><p className="group-chat-message-name">分身</p></div>
                  <div className="group-chat-bubble"><p>从哪儿聊起？</p></div>
                </div>
              </div>
              <div className="group-chat-message" data-speaker="user">
                <div className="group-chat-message-content">
                  <div className="group-chat-message-heading"><p className="group-chat-message-name">你</p></div>
                  <div className="group-chat-bubble"><p>我先说说我的想法。</p></div>
                </div>
                <UserAvatar key={variant} variant={variant} className="group-chat-user-avatar" />
              </div>
            </div>
          </section>
          <div className="studio-avatar-save">
            <button type="button" className="paper-action is-primary" aria-disabled={!canSave} onClick={() => void save()}>
              {saved && !saving && <Icon name="check" size={15} />}
              {saving ? "正在保存…" : saved ? "已设为头像" : "设为头像"}
            </button>
            <p className={error ? "error" : "studio-avatar-note"} role="status">
              {error || (ephemeral ? "仅用于本次演示。" : !connected && !saved ? "联网后可设为头像。"
                : saved ? <span className="visually-hidden">头像已保存。</span> : "")}
            </p>
          </div>
        </div>
      </div>
    </div>
  </>;
}
