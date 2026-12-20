import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  History,
  Keyboard,
  Layers,
  Lock,
  Maximize2,
  Moon,
  Network,
  Pause,
  PenTool,
  Play,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { loadSavedSettings, saveSettings } from '@/lib/defaults';
import type { ThemeMode } from '@/types';
import { DOCS_CONTENT, type DocsLocale, type ShowcaseDemoItem } from './content';
import { MermaidDiagram } from './MermaidDiagram';

const LOCALE_STORAGE_KEY = 'coding-pages:docs-locale';
type DocsView = 'intro' | 'tech';

const TECH_SECTION_IDS = new Set([
  'tech',
  'p2p-architecture',
  'drawing',
  'privacy-security',
  'runtimes',
  'history-sessions',
  'shortcuts',
  'mcp-pages',
]);

function detectInitialLocale(): DocsLocale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'en' || saved === 'zh-TW') return saved;
  } catch {
    // ignore
  }
  if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh')) {
    return 'zh-TW';
  }
  return 'en';
}

function detectInitialView(): DocsView {
  if (typeof window === 'undefined') return 'intro';
  const hash = window.location.hash.replace(/^#/, '');
  return TECH_SECTION_IDS.has(hash) ? 'tech' : 'intro';
}

export function DocsApp() {
  const [locale, setLocale] = useState<DocsLocale>(detectInitialLocale);
  const [theme, setTheme] = useState<ThemeMode>(() => loadSavedSettings().theme);
  const [view, setView] = useState<DocsView>(detectInitialView);
  const [videoPlaying, setVideoPlaying] = useState(true);
  const [copiedServeCmd, setCopiedServeCmd] = useState(false);
  const [lightboxDemo, setLightboxDemo] = useState<ShowcaseDemoItem | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const saved = loadSavedSettings();
    saveSettings({ ...saved, theme });
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // ignore
    }
  }, [locale]);

  // Sync SPA view with browser hash navigation
  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash.replace(/^#/, '');
      if (TECH_SECTION_IDS.has(hash)) {
        setView('tech');
      } else if (hash === 'intro' || hash === 'overview' || hash === '') {
        setView('intro');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Close lightbox on Escape
  useEffect(() => {
    if (!lightboxDemo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxDemo(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxDemo]);

  const copy = DOCS_CONTENT[locale];
  const techSections = copy.sections.filter((s) => s.id !== 'overview');

  const switchToView = (nextView: DocsView, sectionId?: string) => {
    setView(nextView);
    if (typeof window !== 'undefined') {
      const nextHash = sectionId ? `#${sectionId}` : nextView === 'tech' ? '#tech' : '#intro';
      window.history.replaceState(null, '', nextHash);
      if (sectionId) {
        window.requestAnimationFrame(() => {
          document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const toggleVideoPlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play().catch(() => {});
      setVideoPlaying(true);
    } else {
      vid.pause();
      setVideoPlaying(false);
    }
  };

  const replayVideo = () => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = 0;
    void vid.play().catch(() => {});
    setVideoPlaying(true);
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas-default)] text-[var(--fg-default)]">
      {/* Top Sticky Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-header)]/95 backdrop-blur">
        <div className="mx-auto flex min-h-[54px] max-w-[1160px] flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-1.5 sm:py-0">
          <div className="flex items-center gap-2 sm:gap-3 text-[14px]">
            <a
              href="./index.html"
              className="inline-flex items-center gap-2 font-semibold tracking-[-0.015em] text-[var(--fg-default)] hover:underline"
            >
              <span
                className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)]"
                aria-hidden="true"
              >
                <Code2 className="h-4 w-4" strokeWidth={2} />
              </span>
              <span>coding-pages</span>
            </a>

            {/* SPA View Switcher: Intro vs Architecture & Tech Docs */}
            <nav
              aria-label="Documentation view"
              className="inline-flex items-center rounded-[7px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-0.5"
            >
              <button
                type="button"
                onClick={() => switchToView('intro')}
                aria-current={view === 'intro' ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[12px] font-medium cursor-pointer transition-colors ${
                  view === 'intro'
                    ? 'bg-[var(--bg-canvas-default)] text-[var(--fg-default)] shadow-xs'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent-fg)]" aria-hidden="true" />
                <span>{copy.nav.introTab}</span>
              </button>
              <button
                type="button"
                onClick={() => switchToView('tech')}
                aria-current={view === 'tech' ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[12px] font-medium cursor-pointer transition-colors ${
                  view === 'tech'
                    ? 'bg-[var(--bg-canvas-default)] text-[var(--fg-default)] shadow-xs'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden xs:inline sm:inline">{copy.nav.techTab}</span>
                <span className="xs:hidden sm:hidden">{locale === 'zh-TW' ? '架構' : 'Tech'}</span>
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Language Switcher */}
            <div
              className="inline-flex items-center rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-0.5"
              role="group"
              aria-label="Documentation language"
            >
              <button
                type="button"
                onClick={() => setLocale('en')}
                aria-pressed={locale === 'en'}
                className={`rounded-[4px] px-2 py-1 text-[11.5px] font-medium cursor-pointer transition-colors ${
                  locale === 'en'
                    ? 'bg-[var(--accent-emphasis)] text-[var(--fg-on-emphasis)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLocale('zh-TW')}
                aria-pressed={locale === 'zh-TW'}
                className={`rounded-[4px] px-2 py-1 text-[11.5px] font-medium cursor-pointer transition-colors ${
                  locale === 'zh-TW'
                    ? 'bg-[var(--accent-emphasis)] text-[var(--fg-on-emphasis)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                }`}
              >
                繁中
              </button>
            </div>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to Primer Light' : 'Switch to Primer Dark'}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>

            <Button variant="default" size="sm" asChild className="hidden md:inline-flex">
              <a
                href="https://github.com/ghpages/coding"
                target="_blank"
                rel="noopener noreferrer"
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{copy.nav.github}</span>
                <ExternalLink className="h-3 w-3 text-[var(--fg-muted)]" aria-hidden="true" />
              </a>
            </Button>

            <Button variant="primary" size="sm" asChild className="h-[30px] px-2.5 sm:px-3 text-[12px]">
              <a href="./index.html">
                <span>{copy.nav.launchPad}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </Button>
          </div>
        </div>
      </header>

      {/* ===================================================================
          SPA VIEW 1: INTRO (HackMD-friendly Fancy Visual Showcase)
      =================================================================== */}
      {view === 'intro' ? (
        <main className="relative overflow-x-hidden">
          {/* Subtle ambient hero gradient */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[420px] opacity-60"
            style={{
              background:
                'radial-gradient(ellipse 75% 55% at 50% 0%, color-mix(in srgb, var(--accent-emphasis) 16%, transparent), transparent 72%)',
            }}
          />

          <div className="relative mx-auto max-w-[1080px] space-y-14 sm:space-y-18 px-4 pt-10 sm:pt-14 pb-16">
            {/* Hero */}
            <section id="overview" className="mx-auto max-w-[820px] text-center space-y-5">
              <div className="flex justify-center">
                <Badge variant="accent" className="px-3 py-1 font-mono text-[11.5px]">
                  {copy.intro.eyebrow}
                </Badge>
              </div>
              <h1 className="m-0 text-[28px] sm:text-[42px] font-bold leading-[1.18] tracking-[-0.025em] text-[var(--fg-default)]">
                {copy.intro.title}
              </h1>
              <p className="mx-auto m-0 max-w-[64ch] text-[15px] sm:text-[16.5px] leading-[1.68] text-[var(--fg-muted)]">
                {copy.intro.subtitle}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <Button variant="primary" asChild className="h-[38px] px-5 text-[14px] font-semibold">
                  <a href="./index.html">
                    <span>{copy.intro.primaryCta}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </a>
                </Button>
                <Button variant="default" asChild className="h-[38px] px-4 text-[13.5px]">
                  <a href="#demos">{copy.intro.watchDemoCta}</a>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => switchToView('tech')}
                  className="h-[38px] px-3.5 text-[13px] text-[var(--fg-muted)] hover:text-[var(--fg-default)]"
                >
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{copy.intro.techDocsCta}</span>
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                {copy.intro.pills.map((pill) => (
                  <Badge key={pill} variant="default" className="px-2.5 py-0.5 text-[11.5px] font-normal">
                    {pill}
                  </Badge>
                ))}
              </div>
            </section>

            {/* Hero Live Screencast Player */}
            <section aria-label={copy.intro.video.badge} className="space-y-3">
              <div className="overflow-hidden rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] shadow-[0_18px_50px_-20px_rgba(0,0,0,0.45)]">
                {/* Browser Window Chrome */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-inset)] px-3.5 py-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5" aria-hidden="true">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f56]/85" />
                      <span className="h-2.5 w-2.5 rounded-full bg-[#ffbd2e]/85" />
                      <span className="h-2.5 w-2.5 rounded-full bg-[#27c93f]/85" />
                    </span>
                    <Badge variant="done" className="ml-1 font-mono text-[10.5px]">
                      {copy.intro.video.badge}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={toggleVideoPlay}
                      className="h-[24px] px-2 text-[11.5px] gap-1"
                    >
                      {videoPlaying ? (
                        <>
                          <Pause className="h-3 w-3" aria-hidden="true" />
                          <span>{copy.intro.video.pause}</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                          <span>{copy.intro.video.play}</span>
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={replayVideo}
                      className="h-[24px] px-2 text-[11.5px] gap-1"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>{copy.intro.video.replay}</span>
                    </Button>
                  </div>
                </div>

                <video
                  ref={videoRef}
                  src="./docs-demos/demo-walkthrough.mp4"
                  poster="./docs-demos/demo-markdown.webp"
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  onPlay={() => setVideoPlaying(true)}
                  onPause={() => setVideoPlaying(false)}
                  className="block w-full bg-[#0d1117]"
                />
              </div>
              <p className="m-0 text-center text-[13px] text-[var(--fg-muted)]">
                {copy.intro.video.caption}
              </p>
            </section>

            {/* Flattened Editorial Demo Showcase (no tabs, alternating rows) */}
            <section id="demos" className="scroll-mt-[76px] space-y-8">
              <div className="text-center space-y-2">
                <h2 className="m-0 text-[22px] sm:text-[28px] font-bold tracking-[-0.02em] text-[var(--fg-default)]">
                  {copy.intro.demosHeading}
                </h2>
                <p className="m-0 text-[14px] text-[var(--fg-muted)]">
                  {copy.intro.demosSubheading}
                </p>
              </div>

              <div className="space-y-6 sm:space-y-8">
                {copy.intro.demos.map((demo, idx) => {
                  const mediaFirst = idx % 2 === 1;
                  return (
                    <article
                      key={demo.id}
                      className="grid grid-cols-1 lg:grid-cols-12 items-center gap-6 rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-4 sm:p-6"
                    >
                      <div
                        className={`lg:col-span-5 space-y-4 ${
                          mediaFirst ? 'lg:order-2' : 'lg:order-1'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={demo.video ? 'done' : 'accent'}
                            className="font-mono text-[11px]"
                          >
                            {demo.tag}
                          </Badge>
                          {demo.device === 'phone' && (
                            <Smartphone
                              className="h-3.5 w-3.5 text-[var(--fg-muted)]"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <h3 className="m-0 text-[19px] sm:text-[22px] font-semibold leading-[1.3] text-[var(--fg-default)]">
                          {demo.title}
                        </h3>
                        <p className="m-0 text-[14px] leading-relaxed text-[var(--fg-muted)]">
                          {demo.desc}
                        </p>
                        <ul className="m-0 list-none space-y-2 p-0 text-[13.5px] text-[var(--fg-default)]">
                          {demo.bullets.map((b) => (
                            <li key={b} className="flex items-start gap-2">
                              <Check
                                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success-fg)]"
                                aria-hidden="true"
                              />
                              <span>{b}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div
                        className={`lg:col-span-7 flex flex-col items-center ${
                          mediaFirst ? 'lg:order-1' : 'lg:order-2'
                        }`}
                      >
                        {demo.video ? (
                          <div className="w-full overflow-hidden rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] shadow-[0_14px_34px_-16px_rgba(0,0,0,0.45)]">
                            <div className="flex items-center justify-between border-b border-[var(--border-muted)] bg-[var(--bg-canvas-inset)] px-3 py-1.5">
                              <span className="inline-flex items-center gap-1.5" aria-hidden="true">
                                <span className="h-2 w-2 rounded-full bg-[#ff5f56]/80" />
                                <span className="h-2 w-2 rounded-full bg-[#ffbd2e]/80" />
                                <span className="h-2 w-2 rounded-full bg-[#27c93f]/80" />
                              </span>
                              <span className="font-mono text-[10.5px] text-[var(--fg-muted)]">
                                {copy.intro.video.badge}
                              </span>
                            </div>
                            <video
                              src={demo.video}
                              poster={demo.image}
                              autoPlay
                              muted
                              loop
                              playsInline
                              controls
                              preload="metadata"
                              className="block w-full bg-[#0d1117]"
                            />
                          </div>
                        ) : demo.device === 'phone' ? (
                          <button
                            type="button"
                            onClick={() => setLightboxDemo(demo)}
                            className="group relative mx-auto w-[240px] sm:w-[270px] overflow-hidden rounded-[28px] border-[6px] border-[var(--border-default)] bg-[#0d1117] shadow-[0_18px_40px_-16px_rgba(0,0,0,0.5)] cursor-zoom-in transition-transform hover:scale-[1.01]"
                            aria-label={copy.intro.clickToZoom}
                          >
                            <img
                              src={demo.image}
                              alt={demo.alt}
                              loading="lazy"
                              className="block w-full h-auto"
                            />
                            <span className="pointer-events-none absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                              <Maximize2 className="h-3 w-3" aria-hidden="true" />
                              <span>{copy.intro.clickToZoom}</span>
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setLightboxDemo(demo)}
                            className="group relative w-full overflow-hidden rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] shadow-[0_14px_34px_-16px_rgba(0,0,0,0.45)] cursor-zoom-in text-left transition-transform hover:scale-[1.005]"
                            aria-label={copy.intro.clickToZoom}
                          >
                            <div className="flex items-center justify-between border-b border-[var(--border-muted)] bg-[var(--bg-canvas-inset)] px-3 py-1.5">
                              <span className="inline-flex items-center gap-1.5" aria-hidden="true">
                                <span className="h-2 w-2 rounded-full bg-[#ff5f56]/80" />
                                <span className="h-2 w-2 rounded-full bg-[#ffbd2e]/80" />
                                <span className="h-2 w-2 rounded-full bg-[#27c93f]/80" />
                              </span>
                              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--fg-muted)] group-hover:text-[var(--accent-fg)] transition-colors">
                                <Maximize2 className="h-3 w-3" aria-hidden="true" />
                                <span>{copy.intro.clickToZoom}</span>
                              </span>
                            </div>
                            <img
                              src={demo.image}
                              alt={demo.alt}
                              loading="lazy"
                              className="block w-full h-auto"
                            />
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>

            {/* 3-Step Quick Start */}
            <section className="space-y-5">
              <h2 className="m-0 text-center text-[22px] sm:text-[26px] font-bold tracking-[-0.02em] text-[var(--fg-default)]">
                {copy.intro.stepsHeading}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {copy.intro.steps.map((item) => (
                  <div
                    key={item.step}
                    className="rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-5 space-y-2.5"
                  >
                    <span className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-[6px] bg-[var(--accent-subtle)] font-mono text-[12px] font-bold text-[var(--accent-fg)]">
                      {item.step}
                    </span>
                    <h3 className="m-0 text-[15px] font-semibold text-[var(--fg-default)]">
                      {item.title}
                    </h3>
                    <p className="m-0 text-[13.5px] leading-relaxed text-[var(--fg-muted)]">
                      {item.desc}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Local / LAN Self-Host Serve Card */}
            <section className="rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-5 sm:p-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <Badge variant="default" className="font-mono text-[11px]">
                    {copy.intro.localServe.badge}
                  </Badge>
                  <h2 className="m-0 text-[19px] sm:text-[22px] font-bold text-[var(--fg-default)]">
                    {copy.intro.localServe.title}
                  </h2>
                </div>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard?.writeText(copy.intro.localServe.command).then(() => {
                      setCopiedServeCmd(true);
                      window.setTimeout(() => setCopiedServeCmd(false), 1800);
                    });
                  }}
                  className="h-[28px] px-2.5 text-[12px] gap-1.5"
                >
                  {copiedServeCmd ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--success-fg)]" aria-hidden="true" />
                      <span>{copy.intro.localServe.copiedLabel}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{copy.intro.localServe.copyLabel}</span>
                    </>
                  )}
                </Button>
              </div>

              <p className="m-0 text-[13.5px] leading-relaxed text-[var(--fg-muted)]">
                {copy.intro.localServe.desc}
              </p>

              <pre className="m-0 overflow-x-auto rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-4 py-3 font-mono text-[12.5px] leading-[1.65] text-[var(--fg-default)]">
                <code>{copy.intro.localServe.command}</code>
              </pre>

              <ul className="m-0 list-none grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-0 text-[12.5px] text-[var(--fg-muted)]">
                {copy.intro.localServe.highlights.map((item) => (
                  <li key={item} className="flex items-start gap-1.5">
                    <Check
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--success-fg)]"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* Gentle Bridge Card to Architecture & Technical Docs */}
            <section className="rounded-[12px] border border-[var(--accent-muted)] bg-[var(--accent-subtle)]/40 p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-2 max-w-[62ch]">
                <p className="m-0 font-mono text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--accent-fg)]">
                  {copy.intro.techBridge.eyebrow}
                </p>
                <h2 className="m-0 text-[20px] sm:text-[22px] font-bold text-[var(--fg-default)]">
                  {copy.intro.techBridge.title}
                </h2>
                <p className="m-0 text-[13.5px] leading-relaxed text-[var(--fg-muted)]">
                  {copy.intro.techBridge.desc}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-2">
                  {techSections.map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => switchToView('tech', sec.id)}
                      className="rounded-full border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-2.5 py-1 text-[11.5px] text-[var(--fg-muted)] hover:border-[var(--accent-fg)] hover:text-[var(--accent-fg)] cursor-pointer transition-colors"
                    >
                      {sec.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="shrink-0">
                <Button
                  type="button"
                  variant="default"
                  onClick={() => switchToView('tech')}
                  className="h-[38px] px-4 text-[13.5px] font-semibold"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>{copy.intro.techBridge.cta}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </section>

            {/* Footer */}
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-6 text-[12.5px] text-[var(--fg-muted)]">
              <span>{copy.footer.text}</span>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => switchToView('tech')}
                  className="text-[var(--accent-fg)] hover:underline cursor-pointer"
                >
                  {copy.nav.techTab}
                </button>
                <a href="./mcp.html" className="text-[var(--accent-fg)] hover:underline">
                  MCP Page
                </a>
                <a
                  href="https://github.com/ghpages/coding"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--accent-fg)] hover:underline"
                >
                  {copy.footer.repoLink}
                </a>
              </div>
            </footer>
          </div>
        </main>
      ) : (
        /* ===================================================================
            SPA VIEW 2: ARCHITECTURE & TECHNICAL DOCS
        =================================================================== */
        <div className="mx-auto flex max-w-[1160px] gap-8 px-4 py-8">
          <aside className="hidden lg:block w-[230px] shrink-0">
            <nav
              aria-label="Architecture & technical sections"
              className="sticky top-[78px] space-y-1 text-[13px]"
            >
              <button
                type="button"
                onClick={() => switchToView('intro')}
                className="mb-3 inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-subtle)] cursor-pointer transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{copy.nav.backToIntro}</span>
              </button>
              <p className="mb-2 px-2 text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--fg-muted)]">
                {copy.nav.onThisPage}
              </p>
              {techSections.map((sec) => (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  className="block rounded-[6px] px-2.5 py-1.5 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-canvas-subtle)] hover:text-[var(--fg-default)]"
                >
                  {sec.label}
                </a>
              ))}
            </nav>
          </aside>

          <main className="min-w-0 flex-1 space-y-12 pb-16">
            {/* Mobile back & jump bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 lg:hidden">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => switchToView('intro')}
                className="px-2 text-[12.5px] text-[var(--accent-fg)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{copy.nav.backToIntro}</span>
              </Button>
            </div>

            {/* Technical Header Summary */}
            <section id="tech" className="scroll-mt-[76px] space-y-4">
              <Badge variant="accent" className="font-mono text-[11.5px]">
                {copy.hero.eyebrow}
              </Badge>
              <h1 className="m-0 text-[24px] sm:text-[30px] font-semibold leading-[1.25] tracking-[-0.02em] text-[var(--fg-default)]">
                {copy.nav.techTab}
              </h1>
              <p className="m-0 max-w-[72ch] text-[14.5px] leading-relaxed text-[var(--fg-muted)]">
                {copy.hero.subtitle}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                {copy.features.items.map((item) => (
                  <div
                    key={item.title}
                    className="rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="m-0 text-[14px] font-semibold text-[var(--fg-default)]">
                        {item.title}
                      </h3>
                      <Badge variant="default" className="font-mono text-[11px] shrink-0">
                        {item.badge}
                      </Badge>
                    </div>
                    <p className="m-0 text-[13px] leading-relaxed text-[var(--fg-muted)]">
                      {item.desc}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* 1. Serverless P2P & Why Brokers */}
            <section
              id="p2p-architecture"
              className="scroll-mt-[76px] space-y-4 border-t border-[var(--border-muted)] pt-8"
            >
              <div className="flex items-center gap-2">
                <Network className="h-5 w-5 text-[var(--accent-fg)]" aria-hidden="true" />
                <h2 className="m-0 text-[20px] font-semibold text-[var(--fg-default)]">
                  {copy.p2p.heading}
                </h2>
              </div>
              <p className="m-0 text-[14px] leading-relaxed text-[var(--fg-muted)]">
                {copy.p2p.intro}
              </p>

              <div className="rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-4 space-y-2">
                <h3 className="m-0 text-[14px] font-semibold text-[var(--fg-default)]">
                  {copy.p2p.whyBrokerTitle}
                </h3>
                <ul className="m-0 list-disc pl-5 space-y-1.5 text-[13px] leading-relaxed text-[var(--fg-muted)]">
                  {copy.p2p.whyBrokerPoints.map((pt) => (
                    <li key={pt}>{pt}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <h3 className="m-0 text-[15px] font-semibold text-[var(--fg-default)]">
                  {copy.p2p.conclaveTitle}
                </h3>
                <p className="m-0 text-[13.5px] leading-relaxed text-[var(--fg-muted)]">
                  {copy.p2p.conclaveBody}
                </p>
              </div>

              <div className="overflow-x-auto rounded-[6px] border border-[var(--border-default)]">
                <table className="w-full border-collapse text-left text-[12.5px]">
                  <thead className="bg-[var(--bg-canvas-subtle)] border-b border-[var(--border-default)]">
                    <tr>
                      {copy.p2p.tableHeaders.map((h) => (
                        <th key={h} className="px-3 py-2 font-semibold text-[var(--fg-default)]">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-muted)]">
                    {copy.p2p.rows.map((r) => (
                      <tr key={r.aspect}>
                        <td className="px-3 py-2.5 font-medium text-[var(--fg-default)]">
                          {r.aspect}
                        </td>
                        <td className="px-3 py-2.5 text-[var(--fg-muted)]">{r.ghPages}</td>
                        <td className="px-3 py-2.5 text-[var(--fg-muted)]">{r.conclaveWebRtc}</td>
                        <td className="px-3 py-2.5 text-[var(--fg-default)] font-medium">
                          {r.codingPagesMqtt}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2 text-[12px] font-semibold text-[var(--fg-muted)]">
                  <span>{copy.p2p.diagramTitle}</span>
                  <Badge variant="default" className="font-mono text-[10.5px]">
                    Mermaid
                  </Badge>
                </div>
                <MermaidDiagram
                  chart={copy.p2p.diagram}
                  theme={theme}
                  ariaLabel={copy.p2p.diagramTitle}
                />
              </div>

              <div className="rounded-[6px] border border-[var(--accent-muted)] bg-[var(--accent-subtle)] px-3.5 py-2.5 text-[13px] text-[var(--fg-default)]">
                {copy.p2p.callout}
              </div>
            </section>

            {/* 2. Draw Over Code & Whiteboard */}
            <section
              id="drawing"
              className="scroll-mt-[76px] space-y-4 border-t border-[var(--border-muted)] pt-8"
            >
              <div className="flex items-center gap-2">
                <PenTool className="h-5 w-5 text-[var(--accent-fg)]" aria-hidden="true" />
                <h2 className="m-0 text-[20px] font-semibold text-[var(--fg-default)]">
                  {copy.drawing.heading}
                </h2>
              </div>
              <p className="m-0 text-[14px] leading-relaxed text-[var(--fg-muted)]">
                {copy.drawing.intro}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {copy.drawing.points.map((pt) => (
                  <div
                    key={pt.title}
                    className="rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-4 space-y-1.5"
                  >
                    <h3 className="m-0 text-[13.5px] font-semibold text-[var(--fg-default)]">
                      {pt.title}
                    </h3>
                    <p className="m-0 text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
                      {pt.body}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* 3. Privacy & Security */}
            <section
              id="privacy-security"
              className="scroll-mt-[76px] space-y-4 border-t border-[var(--border-muted)] pt-8"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[var(--success-fg)]" aria-hidden="true" />
                <h2 className="m-0 text-[20px] font-semibold text-[var(--fg-default)]">
                  {copy.security.heading}
                </h2>
              </div>
              <p className="m-0 text-[14px] leading-relaxed text-[var(--fg-muted)]">
                {copy.security.intro}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {copy.security.layers.map((layer) => (
                  <div
                    key={layer.title}
                    className="rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-4 space-y-1.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-[var(--accent-fg)]" aria-hidden="true" />
                      <h3 className="m-0 text-[13.5px] font-semibold text-[var(--fg-default)]">
                        {layer.title}
                      </h3>
                    </div>
                    <p className="m-0 text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
                      {layer.body}
                    </p>
                  </div>
                ))}
              </div>

              <div className="rounded-[6px] border border-[var(--attention-muted)] bg-[var(--attention-subtle)] p-4 space-y-2">
                <h3 className="m-0 text-[13.5px] font-semibold text-[var(--attention-fg)]">
                  {copy.security.boundariesTitle}
                </h3>
                <ul className="m-0 list-disc pl-5 space-y-1 text-[12.5px] leading-relaxed text-[var(--fg-default)]">
                  {copy.security.boundaries.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            </section>

            {/* 4. Local vs External Runtimes */}
            <section
              id="runtimes"
              className="scroll-mt-[76px] space-y-4 border-t border-[var(--border-muted)] pt-8"
            >
              <div className="flex items-center gap-2">
                <Terminal className="h-5 w-5 text-[var(--accent-fg)]" aria-hidden="true" />
                <h2 className="m-0 text-[20px] font-semibold text-[var(--fg-default)]">
                  {copy.runtimes.heading}
                </h2>
              </div>
              <p className="m-0 text-[14px] leading-relaxed text-[var(--fg-muted)]">
                {copy.runtimes.intro}
              </p>
              <div className="overflow-x-auto rounded-[6px] border border-[var(--border-default)]">
                <table className="w-full border-collapse text-left text-[12.5px]">
                  <thead className="bg-[var(--bg-canvas-subtle)] border-b border-[var(--border-default)]">
                    <tr>
                      {copy.runtimes.headers.map((h) => (
                        <th key={h} className="px-3 py-2 font-semibold text-[var(--fg-default)]">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-muted)]">
                    {copy.runtimes.rows.map((r) => (
                      <tr key={r.lang}>
                        <td className="px-3 py-2.5 font-semibold text-[var(--fg-default)] whitespace-nowrap">
                          {r.lang}{' '}
                          <code className="font-mono text-[11px] font-normal text-[var(--fg-muted)]">
                            {r.file}
                          </code>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <Badge variant={r.locality === 'external' ? 'attention' : 'success'}>
                            {r.mode}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-[var(--fg-muted)]">{r.engine}</td>
                        <td className="px-3 py-2.5 text-[var(--fg-default)] whitespace-nowrap">
                          {r.leavesBrowser}
                        </td>
                        <td className="px-3 py-2.5 text-[var(--fg-muted)] whitespace-nowrap">
                          {r.locality === 'local'
                            ? locale === 'zh-TW'
                              ? '是'
                              : 'Yes'
                            : locale === 'zh-TW'
                              ? '需網路'
                              : 'Network'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="m-0 text-[12.5px] text-[var(--fg-muted)]">{copy.runtimes.note}</p>
            </section>

            {/* 5. History & Sessions */}
            <section
              id="history-sessions"
              className="scroll-mt-[76px] space-y-4 border-t border-[var(--border-muted)] pt-8"
            >
              <div className="flex items-center gap-2">
                <History className="h-5 w-5 text-[var(--accent-fg)]" aria-hidden="true" />
                <h2 className="m-0 text-[20px] font-semibold text-[var(--fg-default)]">
                  {copy.history.heading}
                </h2>
              </div>
              <p className="m-0 text-[14px] leading-relaxed text-[var(--fg-muted)]">
                {copy.history.intro}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {copy.history.items.map((item) => (
                  <div
                    key={item.title}
                    className="rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-4 space-y-1.5"
                  >
                    <h3 className="m-0 text-[13.5px] font-semibold text-[var(--fg-default)]">
                      {item.title}
                    </h3>
                    <p className="m-0 text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
                      {item.body}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* 6. Shortcuts & Vim Ex */}
            <section
              id="shortcuts"
              className="scroll-mt-[76px] space-y-4 border-t border-[var(--border-muted)] pt-8"
            >
              <div className="flex items-center gap-2">
                <Keyboard className="h-5 w-5 text-[var(--accent-fg)]" aria-hidden="true" />
                <h2 className="m-0 text-[20px] font-semibold text-[var(--fg-default)]">
                  {copy.shortcuts.heading}
                </h2>
              </div>
              <p className="m-0 text-[14px] leading-relaxed text-[var(--fg-muted)]">
                {copy.shortcuts.intro}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
                  <div className="border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2 text-[12.5px] font-semibold">
                    {copy.shortcuts.globalTitle}
                  </div>
                  <div className="divide-y divide-[var(--border-muted)]">
                    {copy.shortcuts.globalRows.map((row) => (
                      <div
                        key={row.keys}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-[12.5px]"
                      >
                        <kbd className="primer-kbd shrink-0">{row.keys}</kbd>
                        <span className="text-right text-[var(--fg-muted)]">{row.desc}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
                  <div className="border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2 text-[12.5px] font-semibold">
                    {copy.shortcuts.vimTitle}
                  </div>
                  <div className="divide-y divide-[var(--border-muted)]">
                    {copy.shortcuts.vimRows.map((row) => (
                      <div
                        key={row.cmd}
                        className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 px-3 py-2 text-[12.5px]"
                      >
                        <code className="font-mono text-[12px] font-medium text-[var(--accent-fg)]">
                          {row.cmd}
                        </code>
                        <span className="text-[var(--fg-muted)] sm:text-right">{row.desc}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* 7. MCP Pages Integration */}
            <section
              id="mcp-pages"
              className="scroll-mt-[76px] space-y-3 border-t border-[var(--border-muted)] pt-8"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="m-0 text-[20px] font-semibold text-[var(--fg-default)]">
                  {locale === 'zh-TW' ? 'MCP Pages（WebMCP 整合）' : 'MCP Pages (WebMCP Integration)'}
                </h2>
                <Badge variant="success" className="font-mono text-[11px]">
                  ai-proxy ready
                </Badge>
              </div>
              <p className="m-0 text-[14px] leading-relaxed text-[var(--fg-muted)]">
                {locale === 'zh-TW'
                  ? 'coding-pages 內建純靜態 MCP Pages 端點（mcp.html），可透過本地 ai-proxy 讓 AI 助理安全查詢支援語言、架構安全模型、本地 IndexedDB Sessions、編輯歷史與產生加密房間連結（絕不外洩任何房間金鑰）。'
                  : 'coding-pages ships a zero-backend MCP Pages endpoint (mcp.html) so your local AI assistant can connect via ai-proxy to inspect runtimes, security architecture, local IndexedDB sessions, edit history revisions, and generate fresh E2EE room links without ever exposing private keys.'}
              </p>
              <div className="rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-4 space-y-2.5">
                <code className="block overflow-x-auto rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-3 py-2 font-mono text-[12px] text-[var(--fg-default)]">
                  npx ai-proxy add https://ghpages.github.io/coding/mcp.html
                </code>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="default" size="sm" asChild>
                    <a href="./mcp.html">
                      <span>{locale === 'zh-TW' ? '開啟 MCP Page' : 'Open MCP Page'}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </Button>
                </div>
              </div>
            </section>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-6 text-[12.5px] text-[var(--fg-muted)]">
              <span>{copy.footer.text}</span>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => switchToView('intro')}
                  className="text-[var(--accent-fg)] hover:underline cursor-pointer"
                >
                  {copy.nav.backToIntro}
                </button>
                <a href="./mcp.html" className="text-[var(--accent-fg)] hover:underline">
                  MCP Page
                </a>
                <a
                  href="https://github.com/ghpages/coding"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--accent-fg)] hover:underline"
                >
                  {copy.footer.repoLink}
                </a>
              </div>
            </footer>
          </main>
        </div>
      )}

      {/* Lightbox Modal for Full-Resolution Screenshot Zoom */}
      {lightboxDemo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxDemo.title}
          onClick={() => setLightboxDemo(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[92vh] max-w-[1160px] overflow-hidden rounded-[12px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)] px-4 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Badge variant="accent" className="font-mono text-[10.5px] shrink-0">
                  {lightboxDemo.tag}
                </Badge>
                <span className="truncate text-[13px] font-medium text-[var(--fg-default)]">
                  {lightboxDemo.title}
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setLightboxDemo(null)}
                aria-label="Close zoom view"
                className="h-[26px] w-[26px] shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            <div className="max-h-[calc(92vh-48px)] overflow-auto bg-[#0d1117] p-2 flex justify-center">
              <img
                src={lightboxDemo.image}
                alt={lightboxDemo.alt}
                className={
                  lightboxDemo.device === 'phone'
                    ? 'max-h-[82vh] w-auto rounded-[16px]'
                    : 'max-h-[82vh] w-auto rounded-[6px]'
                }
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
