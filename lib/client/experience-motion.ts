type Movement =
  | { kind: "group" }
  | { kind: "overview" | "open" | "close"; cardId: string }
  | { kind: "pair"; direction: 1 | -1 };

type Postcard = { face: HTMLElement; box: DOMRect; tilt: string; pitch: string };
type Letter = { face: HTMLElement; box: DOMRect };
type Animate = (element: Element, frames: Keyframe[], timing: KeyframeAnimationOptions) => void;

const letterSelector = ":scope > .experience-letter";
const reducedMotion = "(prefers-reduced-motion: reduce)";

type ExperienceMotionOptions = {
  /** 阅读页信笺在当前容器里的选择器。画布直接挂在工作区下，工作室嵌在预览窗里。 */
  letter?: string;
  /** 关闭信笺时要落回的表面，用来查找目标卡片并做没有卡片时的整体淡出。 */
  closeSurface?: string;
  /** 翻开信笺时要一起藏到纸面落定的阅读页容器；不填时只藏信笺本身。 */
  openSurface?: string;
  /** 切换同一人物的经历时要滑入的内容；默认沿用信笺。 */
  pairSurface?: string;
};

function intersection(a: DOMRect, b: DOMRect) {
  const x = Math.max(a.left, b.left);
  const y = Math.max(a.top, b.top);
  return new DOMRect(x, y, Math.max(0, Math.min(a.right, b.right) - x), Math.max(0, Math.min(a.bottom, b.bottom) - y));
}

function viewportOf(workspace: HTMLElement) {
  const root = document.documentElement;
  let viewport = new DOMRect(0, 0, root.clientWidth, root.clientHeight);
  // 窄屏的分享预览由外层滚动，仍须裁剪在画布和弹窗的交集内。
  for (let node: HTMLElement | null = workspace; node && node !== root; node = node.parentElement) {
    const style = getComputedStyle(node);
    const clipX = node === workspace || style.overflowX !== "visible";
    const clipY = node === workspace || style.overflowY !== "visible";
    if (!clipX && !clipY) continue;
    const rect = node.getBoundingClientRect();
    viewport = intersection(viewport, new DOMRect(
      clipX ? rect.left + node.clientLeft : viewport.left,
      clipY ? rect.top + node.clientTop : viewport.top,
      clipX ? node.clientWidth : viewport.width,
      clipY ? node.clientHeight : viewport.height,
    ));
  }
  return viewport;
}

function visible(box: DOMRect) {
  return box.width > 0 && box.height > 0;
}

function boxStyles(box: DOMRect, origin: DOMRect) {
  return { left: `${box.left - origin.left}px`, top: `${box.top - origin.top}px`,
    width: `${box.width}px`, height: `${box.height}px` };
}

function cardIn(workspace: HTMLElement, id: string) {
  return workspace.querySelector<HTMLElement>("#" + CSS.escape(id));
}

function copyForMotion(element: HTMLElement) {
  const copy = element.cloneNode(true) as HTMLElement;
  const attributes = ["id", "data-tutorial-highlight", "data-favorite-quote", "tabindex"];
  const selector = attributes.map((name) => `[${name}]`).join(",");
  for (const node of [copy, ...copy.querySelectorAll(selector)]) {
    for (const name of attributes) node.removeAttribute(name);
  }
  for (const image of copy.querySelectorAll("img")) image.loading = "eager";
  return copy;
}

function capturePostcard(card: HTMLElement | null, viewport: DOMRect): Postcard | undefined {
  if (!card) return;
  const bounds = card.getBoundingClientRect();
  if (!visible(intersection(bounds, viewport))) return;
  const style = getComputedStyle(card);
  const width = Number.parseFloat(style.width);
  const height = Number.parseFloat(style.height);
  // 保留纸边原尺寸，以卡片当前的视觉中心接上抬起时的姿态。
  const box = new DOMRect(bounds.x + (bounds.width - width) / 2, bounds.y + (bounds.height - height) / 2, width, height);
  const face = copyForMotion(card);
  face.classList.add("experience-motion-postcard");
  for (const name of ["--card-paper", "--card-edge", "--card-ink"]) {
    face.style.setProperty(name, style.getPropertyValue(name));
  }
  // 抬起时的影子和卷起的折角都跟着纸面走，不在点击的瞬间消失。
  face.style.boxShadow = style.boxShadow;
  face.style.setProperty("--postcard-corner", getComputedStyle(card, "::before").opacity || "0");
  const content = face.querySelector<HTMLElement>(".person-postcard-content");
  if (content) Object.assign(content.style, { width: `${card.clientWidth}px`, maxWidth: "100%", alignSelf: "center" });
  const layers = ".person-postcard-front, .person-postcard-preview";
  const originals = card.querySelectorAll(layers);
  face.querySelectorAll<HTMLElement>(layers).forEach((layer, index) => {
    const current = getComputedStyle(originals[index]);
    layer.style.opacity = current.opacity;
    layer.style.visibility = current.visibility;
  });
  return { face, box, tilt: style.getPropertyValue("--card-tilt").trim(), pitch: style.getPropertyValue("--postcard-pitch").trim() };
}

function captureLetter(article: HTMLElement, viewport: DOMRect): Letter | undefined {
  const bounds = article.getBoundingClientRect();
  const box = intersection(bounds, viewport);
  if (!visible(box)) return;
  const face = document.createElement("div");
  face.className = "experience-motion-letter";
  face.style.boxShadow = getComputedStyle(article).boxShadow;
  // 整封信笺都画在纸背上：正文不会在点击时消失，落定后与真实信笺原位交接。
  const sheet = copyForMotion(article);
  sheet.classList.add("experience-motion-sheet");
  Object.assign(sheet.style, {
    left: `${bounds.left - box.left}px`, top: `${bounds.top - box.top}px`, width: `${bounds.width}px`,
  });
  face.append(sheet);
  return { face, box };
}

function addMotionFrame(origin: HTMLElement, viewport: DOMRect, box: DOMRect) {
  const clip = document.createElement("div");
  clip.className = "experience-motion-clip";
  Object.assign(clip.style, boxStyles(viewport, origin.getBoundingClientRect()));
  const frame = document.createElement("div");
  frame.className = "experience-motion-frame";
  Object.assign(frame.style, boxStyles(box, viewport));
  clip.append(frame);
  origin.append(clip);
  return frame;
}

function shadeFor(face: HTMLElement, side: "left" | "right") {
  const shade = document.createElement("span");
  shade.className = "experience-motion-shade";
  shade.style.setProperty("--shade-side", side);
  face.append(shade);
  return shade;
}

function foldPaper(frame: HTMLElement, viewport: DOMRect, postcard: Postcard, letter: Letter, opening: boolean,
  animate: Animate, timing: KeyframeAnimationOptions) {
  const postcardPose = `perspective(1800px) rotateZ(${postcard.tilt}) rotateX(${postcard.pitch})`;
  const letterPose = "perspective(1800px) rotateZ(0deg) rotateX(0deg)";
  const front = { ...postcard, pose: postcardPose, turned: `${letterPose} rotateY(180deg)` };
  const back = { ...letter, pose: letterPose, turned: `${postcardPose} rotateY(-180deg)` };
  const [from, to] = opening ? [front, back] : [back, front];
  // 背离视线的一侧先暗下去：正面右缘先转远，背面左缘先转远。
  const receding = opening ? (["right", "left"] as const) : (["left", "right"] as const);

  const shadow = document.createElement("div");
  shadow.className = "experience-motion-shadow";
  const edge = document.createElement("div");
  edge.className = "experience-motion-edge";
  frame.append(shadow, from.face, to.face, edge);

  // 两面与尺寸共用一条曲线，始终相差 180°，纸不会在侧立时停一下或凭空消失。
  animate(frame, [boxStyles(from.box, viewport), boxStyles(to.box, viewport)], timing);
  animate(shadow, [
    { opacity: 0, transform: "translateY(8px) scaleX(1)" },
    { opacity: 1, transform: "translateY(20px) scaleX(.7)", offset: .25 },
    { opacity: 1, transform: "translateY(22px) scaleX(.05)", offset: .5 },
    { opacity: 1, transform: "translateY(20px) scaleX(.7)", offset: .75 },
    { opacity: 0, transform: "translateY(8px) scaleX(1)" },
  ], timing);
  animate(from.face, [{ transform: `${from.pose} rotateY(0deg)` }, { transform: from.turned }], timing);
  animate(to.face, [{ transform: to.turned }, { transform: `${to.pose} rotateY(0deg)` }], timing);
  animate(shadeFor(from.face, receding[0]), [{ opacity: 0 }, { opacity: 1 }], timing);
  animate(shadeFor(to.face, receding[1]), [{ opacity: 1 }, { opacity: 0 }], timing);
  // 侧立时留一条纸边，离桌的影子跟着纸面收窄。
  animate(edge, [{ opacity: 0 }, { opacity: 1, offset: .42 }, { opacity: 1, offset: .58 }, { opacity: 0 }], timing);
}

// 导航仍同步提交。只在同一次导航的目标视图就绪后接上动效。
export function createExperienceMotion(options: ExperienceMotionOptions = {}) {
  const letter = options.letter ?? letterSelector;
  const closeSurface = options.closeSurface ?? ":scope > .group-page";
  let pending: { page: string; movement: Movement; postcard?: Postcard; letter?: Letter } | undefined;
  let cancelActive: (() => void) | undefined;

  return {
    prepare(workspace: HTMLElement | null, page: string, movement: Movement) {
      cancelActive?.();
      pending = undefined;
      if (!workspace?.animate || window.matchMedia(reducedMotion).matches) return;
      pending = { page, movement };
      if (movement.kind === "open") {
        pending.postcard = capturePostcard(cardIn(workspace, movement.cardId), viewportOf(workspace));
      } else if (movement.kind === "close") {
        const article = workspace.querySelector<HTMLElement>(letter);
        if (article) pending.letter = captureLetter(article, viewportOf(workspace));
      }
    },
    play(workspace: HTMLElement | null, origin: HTMLElement | null, page: string) {
      const transition = pending;
      pending = undefined;
      if (!workspace || !origin || transition?.page !== page) return;
      const preference = window.matchMedia(reducedMotion);
      const viewport = viewportOf(workspace);
      if (preference.matches || !visible(viewport)) return;
      const initialOrigin = origin.getBoundingClientRect();
      const { movement } = transition;
      const style = getComputedStyle(workspace);
      const timing = (duration: string, easing: string) => {
        // 生产 CSS 可把毫秒压缩成秒，Web Animations 始终使用毫秒。
        const time = style.getPropertyValue(duration).trim();
        return {
          duration: Number.parseFloat(time) * (time.endsWith("ms") ? 1 : 1000),
          easing: style.getPropertyValue(easing).trim(),
        };
      };
      const reveal = timing("--dur-paper-reveal", "--ease-paper-rise");
      const pageTurn = timing("--dur-page", "--ease-page");
      const deal = timing("--dur-3", "--ease-paper-settle");
      const fold = timing("--dur-paper-fold", "--ease-paper-fold");
      // 真实内容整段藏在纸面下面，纸面落定后原位换上，不再有淡出又淡入的空档。
      const hold = { duration: fold.duration, easing: "linear" };
      const animations: Animation[] = [];
      let frame: HTMLElement | undefined;
      const animate: Animate = (element, frames, timing) => {
        animations.push(element.animate(frames, { fill: "both", ...timing }));
      };
      const article = workspace.querySelector<HTMLElement>(letter);
      const group = workspace.querySelector<HTMLElement>(closeSurface);

      if (movement.kind === "group" && group) {
        group.querySelectorAll(":scope > :is(.group-page-nav, .people-heading, .people-shelf-label)").forEach((element, index) => {
          animate(element, [{ opacity: 0, translate: "0 -6px" }, {}], { ...pageTurn, delay: index * 24 });
        });
        group.querySelectorAll(".person-postcard").forEach((card, index) => {
          animate(card, [
            { opacity: 0, transform: "translateY(-12px) rotate(calc(var(--card-tilt) + .6deg)) perspective(900px) rotateX(7deg)" },
            {},
          ], { ...deal, delay: 48 + index * 48 });
        });
      } else if (movement.kind === "overview") {
        const desk = workspace.querySelector<HTMLElement>(":scope > .people-desk:not([hidden])");
        if (desk) {
          // 总览重新显示时跳过已有卡片的初次入场，之后新写入的卡片照常出现。
          for (const entry of desk.querySelectorAll(".canvas-card-grid > *")) {
            for (const animation of entry.getAnimations()) {
              if (animation instanceof CSSAnimation && /^(canvas-group-enter|canvas-block-enter)$/.test(animation.animationName)) animation.finish();
            }
          }
          animate(desk, [{ opacity: .2, translate: "0 -5px" }, {}], pageTurn);
          // 返回类别总览时也接上类别页的入场节奏：页眉先轻落，画布上的卡片依次落回桌面。
          desk.querySelectorAll(":scope > .people-heading").forEach((element, index) => {
            animate(element, [{ opacity: 0, translate: "0 -6px" }, {}], { ...pageTurn, delay: index * 24 });
          });
          desk.querySelectorAll<HTMLElement>(".canvas-card-grid > *").forEach((entry, index) => {
            // 刘看山的座位随桌面淡入，不参与卡片的错峰落位。
            if (entry.classList.contains("canvas-finished-kanshan")) return;
            const delay = 48 + index * 48;
            if (entry.classList.contains("group-postcard")) {
              animate(entry, [
                { opacity: 0, transform: "translateY(-12px) rotate(calc(var(--card-tilt) + .6deg)) perspective(900px) rotateX(7deg)" },
                {},
              ], { ...deal, delay });
              // 刚打开过的类别卡再多沉一点，落定后标出返回的位置。
              if (entry.id === movement.cardId) animate(entry, [{ translate: "0 -6px" }, {}], { ...deal, delay });
            } else if (entry.classList.contains("canvas-section-break")) {
              animate(entry, [{ opacity: 0, translate: "0 -6px" }, {}], { ...pageTurn, delay });
            } else {
              animate(entry, [{ opacity: 0, translate: "0 -12px" }, {}], { ...deal, delay });
            }
          });
        }
      } else if (movement.kind === "pair") {
        const surface = options.pairSurface ? workspace.querySelector(options.pairSurface) : article;
        if (surface) {
          const direction = movement.direction;
          animate(surface, [{ opacity: .12, translate: `${direction * 11}px 0` }, {}], pageTurn);
          const heading = surface.querySelector(".letter-heading");
          if (heading) animate(heading, [
            { transform: `perspective(1000px) rotateY(${direction * -4}deg)`, transformOrigin: direction > 0 ? "right center" : "left center" },
            { transform: "none" },
          ], pageTurn);
        }
      } else if (movement.kind === "open" && article) {
        const { postcard } = transition;
        const letter = postcard && captureLetter(article, viewport);
        // 工作室的信笺和页眉、底栏是分开的两层：整页一起等纸面落定，避免只剩下正文在翻。
        const shown = (options.openSurface && workspace.querySelector<HTMLElement>(options.openSurface)) || article;
        if (postcard && letter) {
          frame = addMotionFrame(origin, viewport, postcard.box);
          foldPaper(frame, viewport, postcard, letter, true, animate, fold);
        }
        animate(shown, frame ? [{ opacity: 0 }, { opacity: 0 }] : [{ opacity: 0 }, {}], frame ? hold : reveal);
      } else if (movement.kind === "close" && group) {
        const { letter } = transition;
        const card = cardIn(workspace, movement.cardId);
        const postcard = letter && capturePostcard(card, viewport);
        if (letter && postcard && card) {
          frame = addMotionFrame(origin, viewport, letter.box);
          foldPaper(frame, viewport, postcard, letter, false, animate, fold);
          animate(card, [{ opacity: 0 }, { opacity: 0 }], hold);
        } else {
          if (letter) {
            frame = addMotionFrame(origin, viewport, letter.box);
            frame.append(letter.face);
            animate(frame, [{ opacity: .95 }, { opacity: 0, translate: "0 -4px" }], reveal);
          }
          animate(group, [{ opacity: .4 }, {}], reveal);
        }
      }
      if (!animations.length) return;

      const layoutChanged = () => {
        const current = origin.getBoundingClientRect();
        const view = viewportOf(workspace);
        if (current.x !== initialOrigin.x || current.y !== initialOrigin.y ||
          view.x !== viewport.x || view.y !== viewport.y || view.width !== viewport.width || view.height !== viewport.height) cancel();
      };
      const resize = new ResizeObserver(layoutChanged);
      const cancel = () => {
        if (cancelActive !== cancel) return;
        cancelActive = undefined;
        if (frame) {
          frame.parentElement?.remove();
          delete workspace.dataset.experiencePaperMotion;
          window.removeEventListener("scroll", layoutChanged, true);
        }
        for (const animation of animations) animation.cancel();
        resize.disconnect();
        preference.removeEventListener("change", cancel);
        window.removeEventListener("resize", cancel);
      };
      cancelActive = cancel;
      resize.observe(workspace);
      preference.addEventListener("change", cancel);
      window.addEventListener("resize", cancel);
      if (frame) {
        workspace.dataset.experiencePaperMotion = "true";
        window.addEventListener("scroll", layoutChanged, { capture: true, passive: true });
      }
      void Promise.allSettled(animations.map(({ finished }) => finished)).then(cancel);
      return cancel;
    },
  };
}
