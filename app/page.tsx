import { AccessForm } from "./auth";
import { Workbench } from "./workbench";
import { llmOptions } from "@/lib/server/llm";
import { currentSession, loginEnabled } from "@/lib/server/session";
import { zhihuConfigured } from "@/lib/server/zhihu";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await currentSession();

  if (session) return <Workbench modelCatalog={llmOptions()} zhihuReady={zhihuConfigured()} />;

  return (
    <div className="entry-shell">
      <header className="entry-topbar">
        <div className="entry-brand">
          <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
          <span className="topbar-note">Decision simulation</span>
        </div>
        <span className="topbar-note">Try a few paths before choosing one</span>
      </header>
      <main className="entry-main">
        <section className="entry-copy">
          <p className="kicker entry-kicker">PATHLAB · 路径实验室</p>
          <h1 className="entry-title">
            在做决定之前，<br />
            先体验<span className="entry-mark">几种可能的走法</span>。
          </h1>
          <p className="entry-intro">
            输入一个正在犹豫的决定。PathLab 会先问清关键条件，再同时展开几条可能的路，
            把知乎上的相似经历带进来——让你在真正选择之前，<strong>先看见每种走法的样子</strong>。
          </p>
          {loginEnabled()
            ? <AccessForm />
            : <p className="entry-notice">请先在服务端填写 DEMO_ACCESS_CODE 和 SESSION_SECRET，然后重启应用。</p>}
          <ul className="entry-points">
            <li>
              <span>01</span>
              <div>
                <strong>先问清条件</strong>
                <p>主 Agent 会先确认真正影响方向的条件，而不是急着给建议。</p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <strong>同时预演几条路</strong>
                <p>每条路都有具体的下一幕，可以并行比较，也可以随时回到岔口。</p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <strong>带上真实经历</strong>
                <p>从知乎找到相似处境的人，看看哪些能参考，哪些不能照搬。</p>
              </div>
            </li>
          </ul>
        </section>
        <aside className="entry-map" aria-hidden="true">
          <div className="entry-map-frame">
            <svg className="entry-map-svg" viewBox="0 0 420 560" fill="none">
              <path className="route route-faint" d="M210 546V440" pathLength={1} />
              <path className="route" d="M210 440C210 388 118 394 118 332V212" pathLength={1} />
              <path className="route route-accent" d="M210 440C210 392 210 392 210 334V182" pathLength={1} />
              <path className="route" d="M210 440C210 388 302 394 302 332V240" pathLength={1} />
              <path className="route route-link" d="M126 224C170 154 262 154 294 236" pathLength={1} />
              <circle className="route-pulse" cx="210" cy="546" r="4.5" />
              <circle className="route-node" cx="210" cy="440" r="4" />
              <circle className="route-node" cx="118" cy="198" r="7" />
              <circle className="route-node route-node-accent" cx="210" cy="168" r="7" />
              <circle className="route-node" cx="302" cy="226" r="7" />
              <text className="route-num" x="70" y="196">01</text>
              <text className="route-label" x="70" y="212">条件</text>
              <text className="route-num" x="226" y="156">02</text>
              <text className="route-label" x="226" y="172">分叉</text>
              <text className="route-num" x="318" y="224">03</text>
              <text className="route-label" x="318" y="240">经历</text>
            </svg>
            <p className="entry-map-caption">一张可以反复走的地图</p>
          </div>
        </aside>
      </main>
      <footer className="entry-footer">
        <span>PathLab · 路径实验室</span>
        <span>Every choice deserves a rehearsal</span>
      </footer>
    </div>
  );
}
