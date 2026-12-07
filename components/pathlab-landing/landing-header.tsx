'use client';

import { useEffect, useState } from 'react';
import { ArrowIcon } from './cartography';
import styles from './landing.module.css';

const navLinks = [
  { id: 'zhihu', href: '#zhihu', label: '亲历' },
  { id: 'questions', href: '#questions', label: '探索' },
  { id: 'letter', href: '#letter', label: '写信' },
  { id: 'next-stop', href: '#next-stop', label: '下一站' },
  { id: 'group-chat', href: '#group-chat', label: '群聊' },
] as const;

const sectionToNav: Record<string, string> = {
  intro: '',
  'live-stats': '',
  zhihu: 'zhihu',
  problem: 'zhihu',
  solving: '',
  questions: 'questions',
  demo: 'questions',
  takeaway: 'questions',
  continue: 'questions',
  letter: 'letter',
  'next-stop': 'next-stop',
  'group-chat': 'group-chat',
  closing: '',
};

export default function LandingHeader({
  workspaceHref,
  brandHref = '#top',
}: {
  workspaceHref?: string;
  brandHref?: string;
}) {
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState<string>('');
  const [entryPrimary, setEntryPrimary] = useState(false);

  useEffect(() => {
    const entries = Array.from(document.querySelectorAll<HTMLElement>('[data-hero-entry]'));
    if (!entries.length || typeof IntersectionObserver === 'undefined') {
      setEntryPrimary(true);
      return;
    }
    const visible = new Set<Element>();
    const observer = new IntersectionObserver((records) => {
      for (const record of records) {
        if (record.isIntersecting) visible.add(record.target);
        else visible.delete(record.target);
      }
      setEntryPrimary(visible.size === 0);
    });
    for (const entry of entries) observer.observe(entry);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let current = window.scrollY > 36;
    setScrolled(current);
    const updateScroll = () => {
      const next = window.scrollY > 36;
      if (next === current) return;
      current = next;
      setScrolled(next);
    };
    window.addEventListener('scroll', updateScroll, { passive: true });

    const targets = Object.keys(sectionToNav)
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined' && targets.length) {
      observer = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((entry) => entry.isIntersecting)
            .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
          if (visible[0]) setActive(sectionToNav[visible[0].target.id] ?? '');
        },
        { rootMargin: '-28% 0px -52% 0px', threshold: [0, 0.25, 0.5] },
      );
      for (const el of targets) observer.observe(el);
    }

    return () => {
      window.removeEventListener('scroll', updateScroll);
      observer?.disconnect();
    };
  }, []);

  return (
    <header className={styles.header} data-scrolled={scrolled || undefined}>
      <div className={styles.headerInner}>
        <a href={brandHref} className={styles.headerBrand}>
          <span className={styles.headerWordmark} lang="en">PathLab<span>.</span></span>
          <span className={styles.headerDivider} aria-hidden="true" />
          <span className={styles.headerName}>路径实验室</span>
        </a>

        <nav className={styles.headerNav} aria-label="页面章节">
          {navLinks.map(({ id, href, label }) => (
            <a
              key={id}
              href={href}
              className={styles.headerNavLink}
              aria-current={active === id ? 'location' : undefined}
            >
              {label}
            </a>
          ))}
        </nav>

        <a
          href={workspaceHref ?? '#demo'}
          className={styles.headerCta}
          data-primary={entryPrimary || undefined}
          data-hidden={entryPrimary ? undefined : true}
        >
          <span>{workspaceHref ? '进入 PathLab' : '看看探索画布'}</span>
          <ArrowIcon size={14} className="arrow-nudge" />
        </a>
      </div>
    </header>
  );
}
