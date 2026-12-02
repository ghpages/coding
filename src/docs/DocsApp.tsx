import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Code2,
  ExternalLink,
  Globe,
  History,
  Keyboard,
  Lock,
  Moon,
  Network,
  PenTool,
  ShieldCheck,
  Sun,
  Terminal,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { loadSavedSettings, saveSettings } from '@/lib/defaults';
import type { ThemeMode } from '@/types';
import { DOCS_CONTENT, type DocsLocale } from './content';
import { MermaidDiagram } from './MermaidDiagram';

const LOCALE_STORAGE_KEY = 'coding-pages:docs-locale';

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

export function DocsApp() {
  const [locale, setLocale] = useState<DocsLocale>(detectInitialLocale);
  const [theme, setTheme] = useState<ThemeMode>(() => loadSavedSettings().theme);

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

  const copy = DOCS_CONTENT[locale];

  return (
    <div className="min-h-screen bg-[var(--bg-canvas-default)] text-[var(--fg-default)]">
      {/* Primer Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-header)]">
        <div className="mx-auto flex h-[54px] max-w-[1160px] items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-2 text-[14px]">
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
            <span className="text-[var(--fg-subtle)]" aria-hidden="true">
              /
            </span>
            <span className="text-[13px] font-medium text-[var(--fg-muted)]">
              {copy.nav.brandSub}
            </span>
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
                className={`rounded-[4px] px-2 py-1 text-[12px] font-medium cursor-pointer transition-colors ${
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
                className={`rounded-[4px] px-2 py-1 text-[12px] font-medium cursor-pointer transition-colors ${
                  locale === 'zh-TW'
                    ? 'bg-[var(--accent-emphasis)] text-[var(--fg-on-emphasis)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                }`}
              >
                繁體中文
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

            <Button variant="default" size="sm" asChild className="hidden sm:inline-flex">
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

            <Button variant="primary" size="sm" asChild>
              <a href="./index.html">
                <span>{copy.nav.launchPad}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content + Sticky Sidebar TOC */}
      <div className="mx-auto flex max-w-[1160px] gap-8 px-4 py-8">
        <aside className="hidden lg:block w-[220px] shrink-0">
          <nav
            aria-label="Documentation sections"
            className="sticky top-[78px] space-y-1 text-[13px]"
          >
            <p className="mb-2 px-2 text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--fg-muted)]">
              {copy.nav.onThisPage}
            </p>
            {copy.sections.map((sec) => (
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
          {/* 1. Hero / Overview */}
          <section id="overview" className="scroll-mt-[76px] space-y-6">
            <div className="space-y-3">
              <Badge variant="accent" className="font-mono text-[11.5px]">
                {copy.hero.eyebrow}
              </Badge>
              <h1 className="m-0 text-[28px] sm:text-[34px] font-semibold leading-[1.2] tracking-[-0.02em] text-[var(--fg-default)]">
                {copy.hero.title}
              </h1>
              <p className="m-0 max-w-[70ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
                {copy.hero.subtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="primary" asChild className="h-[34px] px-4 text-[13.5px]">
                <a href="./index.html">
                  <span>{copy.hero.primaryCta}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              </Button>
              <Button variant="default" asChild className="h-[34px] px-4 text-[13.5px]">
                <a href="#p2p-architecture">{copy.hero.secondaryCta}</a>
              </Button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {copy.hero.pills.map((pill) => (
                <Badge key={pill} variant="default" className="font-mono text-[11.5px]">
                  {pill}
                </Badge>
              ))}
            </div>

            {/* Feature Grid */}
            <div className="pt-2 space-y-3">
              <h2 className="m-0 text-[18px] font-semibold text-[var(--fg-default)]">
                {copy.features.heading}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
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
            </div>
          </section>

          {/* 2. Serverless P2P & Why Brokers */}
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

          {/* 3. Draw Over Code & Whiteboard */}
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

          {/* 4. Privacy & Security */}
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

          {/* 5. Local vs External Runtimes */}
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
                        {r.locality === 'local' ? (locale === 'zh-TW' ? '是' : 'Yes') : (locale === 'zh-TW' ? '需網路' : 'Network')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="m-0 text-[12.5px] text-[var(--fg-muted)]">{copy.runtimes.note}</p>
          </section>

          {/* 6. History & Sessions */}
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

          {/* 7. Shortcuts & Vim Ex */}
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

          {/* MCP Pages Integration */}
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
              <a
                href="./mcp.html"
                className="text-[var(--accent-fg)] hover:underline"
              >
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
    </div>
  );
}
