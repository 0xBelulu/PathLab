"use client";

import { useLayoutEffect, useRef } from "react";
import { Icon } from "@/components/ui/icons";

export type ChangelogEntry = {
  date: string;
  title: string;
  status: string;
  items: readonly { category: string; text: string }[];
};

const album = [
  { file: "sky-selfie.webp", title: "晴空自拍", alt: "蓝色背景下，三只刘看山对着红色手机比手势。" },
  { file: "party-popper.webp", title: "彩炮庆祝", alt: "一只刘看山放彩炮，一只戴派对帽，另一只跳了起来。" },
  { file: "cake.webp", title: "分一块蛋糕", alt: "三只刘看山拿着纸盘围在点着蜡烛的草莓蛋糕旁。" },
  { file: "bunting.webp", title: "彩旗合照", alt: "两只刘看山拉起彩旗，中间那只抱着一颗星星。" },
];

export function AboutPage({ changelog }: { changelog: readonly ChangelogEntry[] }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const updates = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  function showUpdates() {
    updates.current?.scrollIntoView({ block: "start" });
    log.current?.focus({ preventScroll: true });
  }

  return <main id="workbench-about" className="workbench-about" aria-labelledby="about-title">
    <div className="about-sheet">
      <section className="about-hero">
        <div className="about-intro">
          <h1 id="about-title" ref={heading} tabIndex={-1}>关于 <span lang="en">PathLab</span></h1>
          <p className="about-opening">带着生活里的问题，读读别人的经历。</p>
          <p>小山从知乎寻找带出处的真实亲历，把不同的选择整理到画布上。你可以沿着感兴趣的线索继续问，也可以把收获留在自己的手记里。</p>
          <button type="button" className="paper-action about-updates-link" onClick={showUpdates}>
            查看更新日志<Icon name="arrow" size={14} />
          </button>
        </div>
        <figure className="about-photo about-cover">
          <img src="/pathlab/about/celebration-selfie.webp" width={1280} height={854}
            alt="三只刘看山在飞扬的彩纸中举起蓝色手机自拍，中间那只戴着派对帽。" />
        </figure>
      </section>
      <section ref={updates} className="about-updates" aria-labelledby="about-updates-title">
        <h2 id="about-updates-title">更新日志</h2>
        <div className="about-log" ref={log} role="region" aria-labelledby="about-updates-title" tabIndex={0}>
          {changelog.map((entry) => <article className="about-release" key={`${entry.date}/${entry.title}`}>
            <div className="about-release-meta">
              <time dateTime={entry.date}>{entry.date}</time>
              {entry.status === "draft" && <span className="about-release-status">草稿</span>}
            </div>
            <div className="about-release-body">
              <h3>{entry.title}</h3>
              <ul>
                {entry.items.map(({ category, text }) => <li key={`${category}/${text}`}>
                  <span className="about-release-category">{category}</span>
                  <span>{text}</span>
                </li>)}
              </ul>
            </div>
          </article>)}
        </div>
      </section>
      <section className="about-album" aria-labelledby="about-album-title">
        <h2 id="about-album-title">小山相册</h2>
        <div className="about-photo-grid">
          {album.map(({ file, title, alt }) => <figure className="about-photo" key={file}>
            <img src={`/pathlab/about/${file}`} width={900} height={600} loading="lazy" decoding="async" alt={alt} />
            <figcaption>{title}</figcaption>
          </figure>)}
        </div>
      </section>
    </div>
  </main>;
}
