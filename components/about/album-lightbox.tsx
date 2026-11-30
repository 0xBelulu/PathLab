import { useLayoutEffect, useRef } from "react";
import { Icon } from "@/components/ui/icons";

export type AlbumPhoto = {
  code: string;
  file: string;
  title: string;
  note: string;
  alt: string;
};

export function AlbumLightbox({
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
