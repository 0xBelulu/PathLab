import type { Metadata } from "next";
import "@/app/styles/group-chat.css";
import { GroupChatDemo } from "@/components/favorites/group-chat-demo";
import { Icon } from "@/components/ui/icons";

export const metadata: Metadata = { title: "分身群聊小样｜PathLab" };

export default function GroupChatDemoPage() {
  return <main className="group-chat-preview paper-desk">
    <header className="group-chat-preview-bar">
      <h1 className="group-chat-preview-brand"><Icon name="compass" size={19} />PathLab<span>工作室实验</span></h1>
      <a href="/app" className="paper-action">打开工作台<Icon name="arrow" size={14} /></a>
    </header>
    <GroupChatDemo />
  </main>;
}
