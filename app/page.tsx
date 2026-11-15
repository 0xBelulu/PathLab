import { AccessForm, Workbench } from "./workbench";
import { llmOptions } from "@/lib/server/llm";
import { currentSession, loginEnabled } from "@/lib/server/session";
import { zhihuConfigured } from "@/lib/server/zhihu";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await currentSession();

  if (session) return <Workbench modelCatalog={llmOptions()} zhihuReady={zhihuConfigured()} />;

  return (
    <div className="shell">
      <header className="topbar">
        <a className="wordmark" href="/">IdeaProbe<span>.</span></a>
      </header>
      <main>
        <section className="entry">
          <h1 lang="en">Put your ideas to the test.</h1>
          <p className="intro">
            不急着否定一个想法。<br />
            先看看它经不经得起推敲。
          </p>
          {loginEnabled()
            ? <AccessForm />
            : <p className="notice">请先在服务端填写 DEMO_ACCESS_CODE 和 SESSION_SECRET，然后重启应用。</p>}
        </section>
      </main>
    </div>
  );
}
