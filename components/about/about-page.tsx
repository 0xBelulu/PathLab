"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Icon } from "@/components/ui/icons";

export type ChangelogEntry = {
  date: string;
  title: string;
  items: readonly { category: string; text: string }[];
};

type RevealSection = "trail-1" | "principles" | "trail-2" | "updates" | "trail-3" | "album";

const allRevealSections: readonly RevealSection[] = [
  "trail-1",
  "principles",
  "trail-2",
  "updates",
  "trail-3",
  "album",
];

type AlbumPhoto = {
  code: string;
  file: string;
  title: string;
  note: string;
  alt: string;
};

const principles = [
  {
    code: "01",
    tone: "sage",
    title: "不给标准答案",
    body: "把一个放不下的问题拆成几处可试的岔路口，对照不同人的真实走法，比直接收下一句结论更有用。",
  },
  {
    code: "02",
    tone: "apricot",
    title: "每段经历带出处与边界",
    body: "卡片里的故事都来自知乎亲历，保留原作者与原链接；原文里没交代的后来，就老实留白。",
  },
  {
    code: "03",
    tone: "mist",
    title: "把线索留在手记和地图里",
    body: "读到触动的句子可以顺手摘进手记，每次研究也会在探索地图上落下一站，随时回来接着走。",
  },
] as const;

const album: readonly AlbumPhoto[] = [
  {
    code: "NO.01",
    file: "sky-selfie.webp",
    title: "晴空自拍",
    note: "刚把第一版画布搭好的那天，三只小山挤在晴空下举起手机合了一张影。",
    alt: "蓝色背景下，三只刘看山对着红色手机比手势。",
  },
  {
    code: "NO.02",
    file: "party-popper.webp",
    title: "彩炮庆祝",
    note: "第一批内测朋友带着真实问题来试画布时，小山们在桌角拉响了一支彩炮。",
    alt: "一只刘看山放彩炮，一只戴派对帽，另一只跳了起来。",
  },
  {
    code: "NO.03",
    file: "cake.webp",
    title: "分一块蛋糕",
    note: "趁着修完一轮顺手的小毛病，先围在矮凳旁分一块草莓蛋糕歇一歇。",
    alt: "三只刘看山拿着纸盘围在点着蜡烛的草莓蛋糕旁。",
  },
  {
    code: "NO.04",
    file: "bunting.webp",
    title: "彩旗合照",
    note: "挂起彩旗，捧着刚拾到的小星星，准备迎接下一个放不下的念头。",
    alt: "两只刘看山拉起彩旗，中间那只抱着一颗星星。",
  },
];

function categoryTone(category: string): "new" | "improve" | "fix" {
  if (category.includes("修")) return "fix";
  if (category.includes("改") || category.includes("优")) return "improve";
  return "new";
}

function SectionHeading({
  id,
  index,
  code,
  title,
  subtitle,
}: {
  id: string;
  index: string;
  code: string;
  title: string;
  subtitle: string;
}) {
  return (
    <header className="about-section-head">
      <p className="about-section-kicker">
        <span className="about-kicker-rule" aria-hidden="true" />
        <span>{index} · {code}</span>
      </p>
      <div className="about-section-title-row">
        <h2 id={id}>{title}</h2>
        <p className="about-section-sub">{subtitle}</p>
      </div>
    </header>
  );
}

function TrailDivider({
  containerRef,
  revealed,
}: {
  containerRef?: RefObject<HTMLDivElement | null>;
  revealed: boolean;
}) {
  return (
    <div
      ref={containerRef}
      className="about-trail"
      data-section-reveal={revealed ? "visible" : "idle"}
      aria-hidden="true"
    >
      <svg viewBox="0 0 640 36" preserveAspectRatio="none" fill="none">
        <path
          className="about-trail-path"
          d="M12 20C140 8 232 30 330 17S510 8 628 21"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeDasharray="2 7"
          strokeLinecap="round"
        />
        <circle className="about-trail-dot is-start" cx="12" cy="20" r="2.5" fill="currentColor" opacity=".5" />
        <circle className="about-trail-dot is-mid" cx="330" cy="17" r="3" fill="#b3222a" opacity=".68" />
        <circle className="about-trail-dot is-end" cx="628" cy="21" r="2.5" fill="currentColor" opacity=".5" />
      </svg>
    </div>
  );
}

function AlbumLightbox({
  photos,
  activeIndex,
  onChange,
  onClose,
}: {
  photos: readonly AlbumPhoto[];
  activeIndex: number;
  onChange: (nextIndex: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const photo = photos[activeIndex];
  const prevIndex = (activeIndex - 1 + photos.length) % photos.length;
  const nextIndex = (activeIndex + 1) % photos.length;

  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => {
      if (node?.open) node.close();
    };
  }, []);

  if (!photo) return null;

  return (
    <dialog
      ref={dialog}
      className="about-lightbox paper-surface"
      aria-labelledby="about-lightbox-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      onClose={(event) => {
        if (!event.currentTarget.open) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.close();
          return;
        }
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          onChange(prevIndex);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          onChange(nextIndex);
        }
      }}
    >
      <header className="about-lightbox-head">
        <div className="about-lightbox-meta">
          <span className="about-lightbox-code">{photo.code} / 0{photos.length}</span>
          <h3 id="about-lightbox-title">{photo.title}</h3>
        </div>
        <button
          type="button"
          className="icon-button about-lightbox-close"
          aria-label="关闭相片"
          onClick={() => dialog.current?.close()}
        >
          <Icon name="close" size={17} />
        </button>
      </header>

      <div className="about-lightbox-stage">
        <figure className="about-lightbox-frame">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/pathlab/about/${photo.file}`}
            width={900}
            height={600}
            alt={photo.alt}
          />
          <figcaption className="about-lightbox-note">
            <span className="about-lightbox-seal" aria-hidden="true">小山附言</span>
            <p>{photo.note}</p>
          </figcaption>
        </figure>
      </div>

      <footer className="about-lightbox-foot">
        <button
          type="button"
          className="paper-action about-lightbox-nav"
          onClick={() => onChange(prevIndex)}
        >
          <Icon name="chevron" size={14} className="about-chevron-prev" />
          <span>上一张</span>
        </button>
        <div className="about-lightbox-dots" role="tablist" aria-label="切换相册照片">
          {photos.map((item, index) => (
            <button
              key={item.file}
              type="button"
              role="tab"
              aria-selected={index === activeIndex}
              aria-label={`查看 ${item.title}`}
              className="about-lightbox-dot"
              onClick={() => onChange(index)}
            />
          ))}
        </div>
        <button
          type="button"
          className="paper-action about-lightbox-nav"
          onClick={() => onChange(nextIndex)}
        >
          <span>下一张</span>
          <Icon name="chevron" size={14} />
        </button>
      </footer>
    </dialog>
  );
}

export function AboutPage({ changelog }: { changelog: readonly ChangelogEntry[] }) {
  const containerRef = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const trail1Ref = useRef<HTMLDivElement>(null);
  const principlesRef = useRef<HTMLElement>(null);
  const trail2Ref = useRef<HTMLDivElement>(null);
  const updatesRef = useRef<HTMLElement>(null);
  const trail3Ref = useRef<HTMLDivElement>(null);
  const albumRef = useRef<HTMLElement>(null);
  const logDetailRef = useRef<HTMLDivElement>(null);
  const firstReleaseRef = useRef<HTMLElement>(null);
  const photoTriggers = useRef(new Map<number, HTMLButtonElement>());
  const logTabs = useRef(new Map<number, HTMLButtonElement>());
  const logHeightMotion = useRef<{ fromHeight: number; targetIndex: number } | undefined>(undefined);
  const logHeightAnim = useRef<Animation | undefined>(undefined);
  const [reveal, setReveal] = useState<"pending" | "playing">("pending");
  const [seenSections, setSeenSections] = useState<ReadonlySet<RevealSection>>(() => new Set());
  const [selectedLog, setSelectedLog] = useState(0);
  const [lightboxIndex, setLightboxIndex] = useState<number>();

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  // 等首帧布局与绘制完成后再播放开场动效，避免挂载耗时吃掉前几帧。
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setReveal("playing");
      return;
    }
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => setReveal("playing"));
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, []);

  // 滚动容器为 .workbench-about 本身，每个分段首次入屏时显现一次后即断开观测。
  useEffect(() => {
    if (reveal !== "playing") return;
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      typeof IntersectionObserver === "undefined"
    ) {
      setSeenSections(new Set(allRevealSections));
      return;
    }
    const targets: readonly [RevealSection, HTMLElement | null][] = [
      ["trail-1", trail1Ref.current],
      ["principles", principlesRef.current],
      ["trail-2", trail2Ref.current],
      ["updates", updatesRef.current],
      ["trail-3", trail3Ref.current],
      ["album", albumRef.current],
    ];
    const nodeToKey = new Map<Element, RevealSection>();
    const observer = new IntersectionObserver(
      (entries) => {
        const revealed: RevealSection[] = [];
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const key = nodeToKey.get(entry.target);
          if (key) {
            revealed.push(key);
            observer.unobserve(entry.target);
          }
        }
        if (revealed.length === 0) return;
        setSeenSections((current) => {
          const next = new Set(current);
          let changed = false;
          for (const key of revealed) {
            if (!next.has(key)) {
              next.add(key);
              changed = true;
            }
          }
          return changed ? next : current;
        });
      },
      { root: containerRef.current, threshold: 0.04, rootMargin: "0px 0px -48px 0px" },
    );
    for (const [key, node] of targets) {
      if (!node) continue;
      nodeToKey.set(node, key);
      observer.observe(node);
    }
    return () => observer.disconnect();
  }, [reveal]);

  function jumpTo(target: RefObject<HTMLElement | null>, focusTarget?: RefObject<HTMLElement | null>) {
    target.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    if (focusTarget?.current) {
      focusTarget.current.focus({ preventScroll: true });
    }
  }

  function backToTop() {
    containerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    heading.current?.focus({ preventScroll: true });
  }

  function closeLightbox() {
    const current = lightboxIndex;
    setLightboxIndex(undefined);
    if (current !== undefined) {
      window.requestAnimationFrame(() => {
        photoTriggers.current.get(current)?.focus({ preventScroll: true });
      });
    }
  }

  const activeLogIndex = changelog.length === 0 ? -1 : Math.min(selectedLog, changelog.length - 1);
  const activeEntry = activeLogIndex >= 0 ? changelog[activeLogIndex] : undefined;
  const activeLogCode = activeLogIndex >= 0
    ? `LOG · ${String(changelog.length - activeLogIndex).padStart(2, "0")}`
    : undefined;

  // 切换日志期次时记录当前卡片高度，在新内容排版后从旧高度平滑过渡到新高度。
  useLayoutEffect(() => {
    const motion = logHeightMotion.current;
    const panel = logDetailRef.current;
    if (!motion || motion.targetIndex !== activeLogIndex || !panel) return;
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      typeof panel.animate !== "function"
    ) {
      logHeightMotion.current = undefined;
      return;
    }

    logHeightAnim.current?.cancel();
    const nextHeight = panel.getBoundingClientRect().height;
    if (Math.abs(nextHeight - motion.fromHeight) < 1) {
      logHeightMotion.current = undefined;
      return;
    }

    panel.style.overflow = "hidden";
    const animation = panel.animate(
      [
        { height: `${motion.fromHeight}px` },
        { height: `${nextHeight}px` },
      ],
      {
        duration: 340,
        easing: "cubic-bezier(.22, .86, .34, 1)",
      },
    );
    logHeightAnim.current = animation;
    let disposed = false;
    const finish = () => {
      if (logHeightAnim.current === animation) {
        logHeightAnim.current = undefined;
        panel.style.overflow = "";
      }
      if (!disposed && logHeightMotion.current === motion) {
        logHeightMotion.current = undefined;
      }
    };
    void animation.finished.then(finish, finish);

    return () => {
      disposed = true;
      if (logHeightAnim.current === animation) {
        logHeightAnim.current = undefined;
        animation.cancel();
        panel.style.overflow = "";
      }
    };
  }, [activeLogIndex]);

  function chooseLog(index: number, focusTab = false) {
    if (index !== activeLogIndex && logDetailRef.current) {
      logHeightMotion.current = {
        fromHeight: logDetailRef.current.getBoundingClientRect().height,
        targetIndex: index,
      };
    }
    setSelectedLog(index);
    if (focusTab) logTabs.current.get(index)?.focus({ preventScroll: true });
  }

  return (
    <main
      id="workbench-about"
      ref={containerRef}
      className="workbench-about"
      data-reveal={reveal}
      aria-labelledby="about-title"
    >
      <div className="about-sheet">
        <section className="about-hero">
          <div className="about-intro">
            <p className="about-eyebrow">
              <span aria-hidden="true" />
              路径实验室 · 实验室手记
            </p>
            <h1 id="about-title" ref={heading} tabIndex={-1}>
              关于 <span lang="en">PathLab</span>
            </h1>
            <p className="about-opening">带着生活里的问题，读读别人的经历。</p>
            <p className="about-lead">
              小山从知乎寻找带出处的真实亲历，把不同的选择整理到画布上。你可以沿着感兴趣的线索继续问，也可以把收获留在自己的手记里。
            </p>
            <nav className="about-jumps" aria-label="本页导览">
              <button
                type="button"
                className="paper-action about-jump-link"
                onClick={() => jumpTo(principlesRef)}
              >
                <span className="about-jump-num">01</span>
                <span>实验守则</span>
              </button>
              <button
                type="button"
                className="paper-action about-jump-link"
                onClick={() => jumpTo(updatesRef, firstReleaseRef)}
              >
                <span className="about-jump-num">02</span>
                <span>更新日志</span>
              </button>
              <button
                type="button"
                className="paper-action about-jump-link"
                onClick={() => jumpTo(albumRef)}
              >
                <span className="about-jump-num">03</span>
                <span>小山相册</span>
              </button>
            </nav>
          </div>

          <div className="about-cover-stage">
            <svg
              className="about-cover-contours"
              viewBox="0 0 540 380"
              fill="none"
              aria-hidden="true"
            >
              <path
                className="about-contour-lines"
                d="M16 92C112 54 186 88 278 48S428 18 524 58M6 138C104 102 192 134 286 94S438 64 532 104M18 312C118 282 198 326 296 292S436 254 522 284M34 348C136 322 206 356 304 324S444 292 528 318"
                stroke="#6e7f67"
                strokeOpacity=".22"
                strokeWidth="1.05"
              />
              <path
                className="about-contour-route"
                d="M28 316C116 278 148 286 218 242M438 82C468 70 494 64 514 70"
                stroke="#b3222a"
                strokeOpacity=".48"
                strokeWidth="1.5"
                strokeDasharray="2 6"
                strokeLinecap="round"
              />
              <circle className="about-contour-start" cx="28" cy="316" r="3.5" fill="#455947" fillOpacity=".75" />
              <circle className="about-contour-end" cx="514" cy="70" r="3.5" fill="#b3222a" fillOpacity=".82" />
              <circle className="about-contour-ring" cx="514" cy="70" r="8.5" stroke="#b3222a" strokeOpacity=".26" strokeWidth="1" />
            </svg>

            <div className="about-cover-deck">
              <div className="about-cover-back is-sage" aria-hidden="true" />
              <div className="about-cover-back is-apricot" aria-hidden="true" />

              <figure className="about-cover-card">
                <span className="about-tape is-hero" aria-hidden="true" />
                <div className="about-cover-masthead" aria-hidden="true">
                  <span className="about-postmark">PATHLAB · LAB NOTES</span>
                  <span className="about-cover-seal">探索<br />手记</span>
                </div>
                <div className="about-cover-frame">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/pathlab/about/celebration-selfie.webp"
                    width={1280}
                    height={854}
                    alt="三只刘看山在飞扬的彩纸中举起蓝色手机自拍，中间那只戴着派对帽。"
                  />
                </div>
                <figcaption className="about-cover-caption">
                  <span>ARCHIVE · COVER</span>
                  <span>三只小山在测试台前合了张影</span>
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        <TrailDivider containerRef={trail1Ref} revealed={seenSections.has("trail-1")} />

        <section
          ref={principlesRef}
          className="about-principles"
          data-section-reveal={seenSections.has("principles") ? "visible" : "idle"}
          aria-labelledby="about-principles-title"
        >
          <SectionHeading
            id="about-principles-title"
            index="01"
            code="PRINCIPLES"
            title="实验守则"
            subtitle="在成为一个答案工具之前，它先是一张能慢慢摊开的纸"
          />
          <ol className="about-principle-grid">
            {principles.map((item) => (
              <li
                key={item.code}
                className="about-principle-card"
                data-paper={item.tone}
              >
                <div className="about-principle-meta">
                  <span className="about-principle-num">RULE · {item.code}</span>
                  <span className="about-principle-dot" aria-hidden="true" />
                </div>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <TrailDivider containerRef={trail2Ref} revealed={seenSections.has("trail-2")} />

        <section
          ref={updatesRef}
          className="about-updates"
          data-section-reveal={seenSections.has("updates") ? "visible" : "idle"}
          aria-labelledby="about-updates-title"
        >
          <SectionHeading
            id="about-updates-title"
            index="02"
            code="CHANGELOG"
            title="更新日志"
            subtitle="实验室最近改动了什么，一页一页记在这里"
          />
          {activeEntry && activeLogCode ? (
            <div className="about-journal-layout">
              <aside className="about-journal-rail" aria-label="更新日志期次目录">
                <div
                  className="about-journal-index"
                  role="tablist"
                  aria-label="选择更新日志期次"
                  aria-orientation="vertical"
                  onKeyDown={(event) => {
                    if (changelog.length <= 1) return;
                    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
                    event.preventDefault();
                    const nextIndex = event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? changelog.length - 1
                        : event.key === "ArrowDown"
                          ? (activeLogIndex + 1) % changelog.length
                          : (activeLogIndex - 1 + changelog.length) % changelog.length;
                    chooseLog(nextIndex, true);
                  }}
                >
                  {changelog.map((entry, index) => {
                    const logCode = `LOG · ${String(changelog.length - index).padStart(2, "0")}`;
                    const selected = index === activeLogIndex;
                    return (
                      <button
                        key={`${entry.date}/${entry.title}`}
                        ref={(node) => {
                          if (node) logTabs.current.set(index, node);
                          else logTabs.current.delete(index);
                        }}
                        id={`about-log-tab-${index}`}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        aria-controls="about-log-panel"
                        tabIndex={selected ? 0 : -1}
                        className="about-journal-tab"
                        onClick={() => chooseLog(index)}
                      >
                        <span className="about-journal-tab-meta">
                          <span className="about-release-code">{logCode}</span>
                          <time dateTime={entry.date}>{entry.date}</time>
                        </span>
                        <span className="about-journal-tab-title">{entry.title}</span>
                        <span className="about-journal-tab-count">共 {entry.items.length} 条记录</span>
                      </button>
                    );
                  })}
                </div>
              </aside>

              <div
                id="about-log-panel"
                ref={logDetailRef}
                role="tabpanel"
                aria-labelledby={`about-log-tab-${activeLogIndex}`}
                className="about-journal-detail"
              >
                <article
                  key={`${activeEntry.date}/${activeEntry.title}`}
                  ref={firstReleaseRef}
                  tabIndex={-1}
                  className="about-release-card"
                >
                  <header className="about-release-head">
                    <div className="about-release-meta">
                      <span className="about-release-code">{activeLogCode}</span>
                      <time dateTime={activeEntry.date}>{activeEntry.date}</time>
                    </div>
                    <h3 className="about-release-title">{activeEntry.title}</h3>
                  </header>
                  <ul className="about-release-items">
                    {activeEntry.items.map(({ category, text }) => (
                      <li key={`${category}/${text}`}>
                        <span
                          className="about-release-category"
                          data-tone={categoryTone(category)}
                        >
                          {category}
                        </span>
                        <span>{text}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              </div>
            </div>
          ) : (
            <article ref={firstReleaseRef} tabIndex={-1} className="about-release-blank">
              <span className="about-release-blank-code">LOG · EMPTY</span>
              <p className="about-release-blank-title">暂时还没有公开日志</p>
              <p className="about-release-blank-note">等第一轮测试记录整理完成，就会摊开在这页纸上。</p>
            </article>
          )}
        </section>

        <TrailDivider containerRef={trail3Ref} revealed={seenSections.has("trail-3")} />

        <section
          ref={albumRef}
          className="about-album"
          data-section-reveal={seenSections.has("album") ? "visible" : "idle"}
          aria-labelledby="about-album-title"
        >
          <SectionHeading
            id="about-album-title"
            index="03"
            code="ALBUM"
            title="小山相册"
            subtitle="贴在桌角边上的四张纪念片，点开可以放大细看"
          />
          <div className="about-photo-grid">
            {album.map((photo, index) => (
              <button
                key={photo.file}
                ref={(node) => {
                  if (node) photoTriggers.current.set(index, node);
                  else photoTriggers.current.delete(index);
                }}
                type="button"
                className="about-polaroid"
                aria-haspopup="dialog"
                aria-label={`打开「${photo.title}」大图`}
                onClick={() => setLightboxIndex(index)}
              >
                <span className="about-tape is-polaroid" aria-hidden="true" />
                <span className="about-polaroid-head">
                  <span className="about-polaroid-code">{photo.code}</span>
                  <span className="about-polaroid-hint">细看</span>
                </span>
                <span className="about-polaroid-image">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/pathlab/about/${photo.file}`}
                    width={900}
                    height={600}
                    loading="lazy"
                    decoding="async"
                    alt={photo.alt}
                  />
                </span>
                <span className="about-polaroid-title">{photo.title}</span>
              </button>
            ))}
          </div>
        </section>

        <footer className="about-colophon">
          <div className="about-colophon-brand">
            <span className="wordmark" lang="en">PathLab<span>.</span></span>
            <span className="about-colophon-sep" aria-hidden="true" />
            <span className="about-colophon-name">路径实验室</span>
            <span className="about-colophon-tag">从一个念头出发</span>
          </div>

          <button
            type="button"
            className="paper-action is-quiet about-back-top"
            onClick={backToTop}
          >
            <span>回到页首</span>
            <Icon name="arrow" size={13} className="about-arrow-up" />
          </button>
        </footer>
      </div>

      {lightboxIndex !== undefined && (
        <AlbumLightbox
          photos={album}
          activeIndex={lightboxIndex}
          onChange={setLightboxIndex}
          onClose={closeLightbox}
        />
      )}
    </main>
  );
}
