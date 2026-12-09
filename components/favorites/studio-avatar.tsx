"use client";

import Image from "next/image";
import { useState } from "react";
import { Avatar } from "@/components/favorites/group-chat-view";
import { StudioSectionHeader } from "@/components/favorites/studio-section-header";
import { Icon } from "@/components/ui/icons";
import { defaultUserAvatar, UserAvatar } from "@/components/ui/user-avatar";
import { ApiRequestError } from "@/lib/client/client-api";
import { kanshanAvatarCharacters, kanshanAvatarSrc, normalizeKanshanAvatarVariant, type KanshanAvatarVariant } from "@/lib/person-avatars";

export function StudioAvatar({ avatar: storedAvatar, connected, saving, ephemeral, onSave }: {
  avatar?: KanshanAvatarVariant;
  connected: boolean;
  saving?: boolean;
  ephemeral?: boolean;
  onSave: (avatar: KanshanAvatarVariant) => Promise<void> | void;
}) {
  const [trial, setTrial] = useState<KanshanAvatarVariant>();
  const [error, setError] = useState("");
  const avatar = normalizeKanshanAvatarVariant(storedAvatar);
  const selection = trial ?? avatar ?? defaultUserAvatar;
  const character = kanshanAvatarCharacters.find(({ poses }) => poses.some(({ id }) => id === selection))
    ?? kanshanAvatarCharacters[0];
  const pose = character.poses.find(({ id }) => id === selection) ?? character.poses[0];
  const variant = pose.id;
  const saved = variant === avatar;
  const canSave = connected && !saved && !saving;

  function choosePortrait(next: KanshanAvatarVariant) {
    setTrial(next);
    setError("");
  }

  function chooseCharacter(next: typeof character) {
    if (next === character) return;
    const previousAvatar = next.poses.find(({ id }) => id === avatar);
    choosePortrait(previousAvatar?.id ?? next.poses[0].id);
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
    <StudioSectionHeader title="我的小像" subtitle="选个角色，再挑一张喜欢的相片。" />
    <div className="favorites-body">
      <div className="studio-avatar-desk">
        <div className="studio-avatar-fitting">
          <div className="studio-avatar-choices studio-avatar-characters" role="group" aria-label="角色">
            {kanshanAvatarCharacters.map((item) => <button key={item.directory} type="button" className="studio-avatar-choice"
              aria-pressed={character === item} onClick={() => chooseCharacter(item)}>
              <Image src={kanshanAvatarSrc(item.poses[0].id)} alt="" width={48} height={48} unoptimized />
              <span>{item.name}</span>
            </button>)}
          </div>
          <div className="studio-avatar-frame paper-card">
            <div className="studio-avatar-portrait" role="img" aria-label={`${character.name} · ${pose.label}`}>
              {character.poses.map(({ id }) => <Image key={id} src={kanshanAvatarSrc(id)}
                data-active={id === variant || undefined}
                loading="eager" unoptimized width={256} height={256} alt="" />)}
            </div>
          </div>
          <div className="studio-avatar-choices studio-avatar-poses" role="group" aria-label={`${character.name}的姿势`}>
            {character.poses.map(({ id, label }) => <button key={id} type="button" className="studio-avatar-choice"
              aria-pressed={variant === id} onClick={() => choosePortrait(id)}>
              <Image src={kanshanAvatarSrc(id)} alt="" width={72} height={72} unoptimized />
              <span>{label}</span>
            </button>)}
          </div>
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
