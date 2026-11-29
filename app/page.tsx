import PathLabLanding from "@/components/pathlab-landing";
import { LegacyConversationLink } from "@/components/pathlab-landing/legacy-conversation-link";
import { ViewportNotice } from "@/components/ui/viewport-notice";

export default function Home() {
  return (
    <>
      <LegacyConversationLink />
      <PathLabLanding workspaceHref="/app" />
      <ViewportNotice />
    </>
  );
}
