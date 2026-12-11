import PathLabLanding from "@/components/pathlab-landing";
import { LegacyConversationLink } from "@/components/pathlab-landing/legacy-conversation-link";

export default function Home() {
  return (
    <>
      <LegacyConversationLink />
      <PathLabLanding workspaceHref="/app" />
    </>
  );
}
