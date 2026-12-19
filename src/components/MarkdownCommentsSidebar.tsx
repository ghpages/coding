import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  CornerDownRight,
  MessageSquare,
  MessageSquarePlus,
  PanelRightClose,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/hooks/useI18n';
import {
  formatRelativeCommentTime,
  layoutMarginCommentCards,
  type CommentThread,
  type PendingCommentTarget,
} from '@/lib/comments';

interface CommentCardProps {
  thread: CommentThread;
  isActive: boolean;
  readOnly: boolean;
  replyDraft: string;
  onChangeReplyDraft: (value: string) => void;
  onSelect: () => void;
  onSubmitReply: (e: React.FormEvent) => void;
  onToggleResolve: () => void;
  onDelete: () => void;
}

function CommentThreadCard({
  thread,
  isActive,
  readOnly,
  replyDraft,
  onChangeReplyDraft,
  onSelect,
  onSubmitReply,
  onToggleResolve,
  onDelete,
}: CommentCardProps) {
  const { locale, t } = useI18n();

  return (
    <div
      onClick={onSelect}
      className={`rounded-[8px] border p-2.5 transition-all cursor-pointer ${
        isActive
          ? 'border-[var(--attention-fg)] bg-[var(--bg-canvas-subtle)] shadow-[var(--shadow-control)]'
          : 'border-[var(--border-muted)] bg-[var(--bg-canvas-default)] hover:border-[var(--border-default)]'
      }`}
    >
      {/* Header: Author + Time + Actions */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: thread.color }}
            aria-hidden="true"
          />
          <span className="text-[12px] font-semibold text-[var(--fg-default)] truncate">
            {thread.author}
          </span>
          <span className="text-[10.5px] text-[var(--fg-subtle)] whitespace-nowrap">
            {formatRelativeCommentTime(thread.createdAt, Date.now(), locale)}
          </span>
        </div>

        {!readOnly && (
          <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onToggleResolve}
                  aria-label={thread.resolved ? t('comments.reopen') : t('comments.resolve')}
                  className="h-[22px] w-[22px] text-[var(--fg-muted)] hover:text-[var(--success-fg)]"
                >
                  {thread.resolved ? (
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {thread.resolved ? t('comments.reopen') : t('comments.resolve')}
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onDelete}
                  aria-label={t('comments.delete')}
                  className="h-[22px] w-[22px] text-[var(--fg-muted)] hover:text-[var(--danger-fg)]"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('comments.delete')}</TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>

      {/* Quoted document anchor text */}
      {thread.quote && (
        <blockquote className="mt-1.5 border-l-2 border-[var(--attention-fg)] pl-2 text-[11.5px] italic text-[var(--fg-muted)] line-clamp-2">
          {thread.quote}
        </blockquote>
      )}

      {/* Main comment text */}
      <p className="mt-1.5 text-[12.5px] leading-[1.45] text-[var(--fg-default)] whitespace-pre-wrap break-words">
        {thread.text}
      </p>

      {/* Replies */}
      {thread.replies.length > 0 && (
        <div className="mt-2 space-y-1.5 border-t border-[var(--border-muted)] pt-2">
          {thread.replies.map((reply) => (
            <div key={reply.id} className="flex items-start gap-1.5">
              <CornerDownRight
                className="mt-0.5 h-3 w-3 shrink-0 text-[var(--fg-subtle)]"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: reply.color }}
                    aria-hidden="true"
                  />
                  <span className="text-[11.5px] font-semibold text-[var(--fg-default)] truncate">
                    {reply.author}
                  </span>
                  <span className="text-[10px] text-[var(--fg-subtle)] whitespace-nowrap">
                    {formatRelativeCommentTime(reply.createdAt, Date.now(), locale)}
                  </span>
                </div>
                <p className="mt-0.5 text-[12px] leading-[1.4] text-[var(--fg-default)] whitespace-pre-wrap break-words">
                  {reply.text}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Inline reply composer */}
      {!readOnly && !thread.resolved && (
        <form
          onSubmit={onSubmitReply}
          onClick={(e) => e.stopPropagation()}
          className="mt-2 flex items-center gap-1"
        >
          <Input
            value={replyDraft}
            onChange={(e) => onChangeReplyDraft(e.target.value)}
            placeholder={t('comments.replyPlaceholder')}
            aria-label={t('comments.replyPlaceholder')}
            className="h-[26px] flex-1 text-[11.5px]"
          />
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            disabled={!replyDraft.trim()}
            aria-label={t('comments.sendReply')}
            className="h-[26px] w-[26px] shrink-0 text-[var(--accent-fg)]"
          >
            <Send className="h-3 w-3" aria-hidden="true" />
          </Button>
        </form>
      )}
    </div>
  );
}

function findVerticalScrollContainer(el: HTMLElement | null): HTMLElement | null {
  let cur = el?.parentElement ?? null;
  while (cur) {
    const style = window.getComputedStyle(cur);
    if (
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      cur.scrollHeight > cur.clientHeight + 1
    ) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

function NewCommentComposerCard({
  pendingTarget,
  onSubmit,
  onCancel,
}: {
  pendingTarget: PendingCommentTarget;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const formRef = useRef<HTMLFormElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setDraft('');
    const raf = window.requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (textarea) {
        try {
          textarea.focus({ preventScroll: true });
        } catch {
          textarea.focus();
        }
      }
      // Keep scroll position untouched unless the composer card is right at the viewport edge
      // and slightly clipped (never jump far off-screen to a stacked card below).
      const card = formRef.current;
      const scroller = findVerticalScrollContainer(card);
      if (card && scroller) {
        const cardRect = card.getBoundingClientRect();
        const scrollerRect = scroller.getBoundingClientRect();
        const margin = 12;
        const maxGentleNudge = 260;
        if (
          cardRect.bottom > scrollerRect.bottom - margin &&
          cardRect.top < scrollerRect.bottom
        ) {
          const delta = Math.ceil(cardRect.bottom - (scrollerRect.bottom - margin));
          if (delta > 0 && delta <= maxGentleNudge) {
            scroller.scrollBy({ top: delta, behavior: 'smooth' });
          }
        } else if (
          cardRect.top < scrollerRect.top + margin &&
          cardRect.bottom > scrollerRect.top
        ) {
          const delta = Math.floor(cardRect.top - (scrollerRect.top + margin));
          if (delta < 0 && Math.abs(delta) <= maxGentleNudge) {
            scroller.scrollBy({ top: delta, behavior: 'smooth' });
          }
        }
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [pendingTarget]);

  const submitNow = () => {
    const clean = draft.trim();
    if (!clean) return;
    onSubmit(clean);
    setDraft('');
  };

  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        submitNow();
      }}
      className="rounded-[8px] border border-[var(--attention-fg)] bg-[var(--bg-canvas-subtle)] p-2.5 space-y-2 shadow-[var(--shadow-overlay)]"
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <MessageSquarePlus
            className="h-3.5 w-3.5 shrink-0 text-[var(--attention-fg)]"
            aria-hidden="true"
          />
          <span className="text-[12px] font-semibold text-[var(--fg-default)] truncate">
            {t('comments.newTitle')}
          </span>
          <Badge variant="attention" className="px-1.5 py-0 text-[10px]">
            {pendingTarget.scope === 'selection'
              ? t('comments.scopeSelection')
              : t('comments.scopeBlock')}
          </Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onCancel}
          aria-label={t('comments.cancel')}
          className="h-[20px] w-[20px] shrink-0 text-[var(--fg-subtle)] hover:text-[var(--fg-default)]"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </Button>
      </div>

      {pendingTarget.quote && (
        <blockquote className="border-l-2 border-[var(--attention-fg)] pl-2 text-[11.5px] italic text-[var(--fg-muted)] line-clamp-2">
          {pendingTarget.quote}
        </blockquote>
      )}

      <textarea
        ref={textareaRef}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          } else if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submitNow();
          }
        }}
        rows={2}
        placeholder={t('comments.placeholder')}
        aria-label={t('comments.newTitle')}
        className="w-full resize-none rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-2 py-1.5 text-[12px] leading-[1.45] text-[var(--fg-default)] placeholder:text-[var(--fg-subtle)] focus:border-[var(--accent-fg)] focus:outline-none"
      />

      <div className="flex items-center justify-end gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onCancel}
          className="h-[24px] px-2 text-[11px]"
        >
          {t('comments.cancel')}
        </Button>
        <Button
          type="submit"
          variant="accent"
          size="sm"
          disabled={!draft.trim()}
          className="h-[24px] px-2.5 text-[11px]"
        >
          {t('comments.post')}
        </Button>
      </div>
    </form>
  );
}

interface MarkdownMarginCommentsProps {
  threads: CommentThread[];
  anchorTops: ReadonlyMap<string, number>;
  activeCommentId: string | null;
  pendingTarget: PendingCommentTarget | null;
  readOnly?: boolean;
  onSubmitPendingComment: (text: string) => void;
  onCancelPendingComment: () => void;
  onSelectThread: (commentId: string) => void;
  onReplyThread: (commentId: string, text: string) => void;
  onToggleResolveThread: (commentId: string) => void;
  onDeleteThread: (commentId: string) => void;
  onOpenResolvedList?: () => void;
}

/**
 * Google Docs-style right-margin comment cards floating directly beside their
 * highlighted text inside the document scroll canvas (no separate bordered sidebar!).
 */
export function MarkdownMarginComments({
  threads,
  anchorTops,
  activeCommentId,
  pendingTarget,
  readOnly = false,
  onSubmitPendingComment,
  onCancelPendingComment,
  onSelectThread,
  onReplyThread,
  onToggleResolveThread,
  onDeleteThread,
  onOpenResolvedList,
}: MarkdownMarginCommentsProps) {
  const { t } = useI18n();
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const openThreads = useMemo(() => threads.filter((item) => !item.resolved), [threads]);
  const resolvedCount = threads.length - openThreads.length;

  const layoutPositions = useMemo(() => {
    const items: Array<{ id: string; desiredTop: number; estimatedHeight: number }> = [];
    if (!readOnly && pendingTarget) {
      items.push({
        id: '__pending__',
        desiredTop: pendingTarget.top ?? 0,
        estimatedHeight: 168,
      });
    }
    for (const thread of openThreads) {
      const measuredTop = anchorTops.get(thread.id);
      if (measuredTop === undefined) continue;
      const baseHeight = 112 + (thread.quote ? 26 : 0) + thread.replies.length * 46;
      items.push({
        id: thread.id,
        desiredTop: measuredTop,
        estimatedHeight: baseHeight,
      });
    }
    return layoutMarginCommentCards(items, 12);
  }, [anchorTops, openThreads, pendingTarget, readOnly]);

  const minRailHeight = useMemo(() => {
    let bottom = 0;
    for (const [id, top] of layoutPositions) {
      const extra = id === '__pending__' ? 190 : 160;
      if (top + extra > bottom) bottom = top + extra;
    }
    return bottom;
  }, [layoutPositions]);

  if (openThreads.length === 0 && !pendingTarget && resolvedCount === 0) {
    return null;
  }

  return (
    <div
      aria-label={t('comments.title')}
      style={{ minHeight: `${minRailHeight}px` }}
      className="relative w-[256px] shrink-0"
    >
      {!readOnly && pendingTarget && (
        <div
          style={{ top: `${layoutPositions.get('__pending__') ?? 0}px` }}
          className="absolute inset-x-0 z-20 -translate-x-1"
        >
          <NewCommentComposerCard
            pendingTarget={pendingTarget}
            onSubmit={onSubmitPendingComment}
            onCancel={onCancelPendingComment}
          />
        </div>
      )}

      {openThreads.map((thread) => {
        const top = layoutPositions.get(thread.id);
        if (top === undefined) return null;
        const isActive = thread.id === activeCommentId;
        return (
          <div
            key={thread.id}
            style={{ top: `${top}px` }}
            className={`absolute inset-x-0 transition-transform duration-150 ${
              isActive ? 'z-20 -translate-x-1.5' : 'z-10'
            }`}
          >
            <CommentThreadCard
              thread={thread}
              isActive={isActive}
              readOnly={readOnly}
              replyDraft={replyDrafts[thread.id] ?? ''}
              onChangeReplyDraft={(val) =>
                setReplyDrafts((prev) => ({ ...prev, [thread.id]: val }))
              }
              onSelect={() => onSelectThread(thread.id)}
              onSubmitReply={(e) => {
                e.preventDefault();
                const clean = (replyDrafts[thread.id] ?? '').trim();
                if (!clean) return;
                onReplyThread(thread.id, clean);
                setReplyDrafts((prev) => ({ ...prev, [thread.id]: '' }));
              }}
              onToggleResolve={() => onToggleResolveThread(thread.id)}
              onDelete={() => onDeleteThread(thread.id)}
            />
          </div>
        );
      })}

      {resolvedCount > 0 && onOpenResolvedList && (
        <div
          style={{ top: `${Math.max(0, minRailHeight)}px` }}
          className="absolute inset-x-0 pt-2 flex justify-end"
        >
          <button
            type="button"
            onClick={onOpenResolvedList}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg-muted)] hover:border-[var(--border-default)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
          >
            <MessageSquare className="h-3 w-3" aria-hidden="true" />
            <span>{t('comments.resolvedList', { count: resolvedCount })}</span>
          </button>
        </div>
      )}
    </div>
  );
}

interface MarkdownCommentsDrawerProps {
  threads: CommentThread[];
  activeCommentId: string | null;
  pendingTarget: PendingCommentTarget | null;
  visible: boolean;
  readOnly?: boolean;
  initialFilter?: 'open' | 'resolved';
  onSubmitPendingComment: (text: string) => void;
  onCancelPendingComment: () => void;
  onSelectThread: (commentId: string) => void;
  onReplyThread: (commentId: string, text: string) => void;
  onToggleResolveThread: (commentId: string) => void;
  onDeleteThread: (commentId: string) => void;
  onClose: () => void;
}

/**
 * Lightweight slide-over Comments list drawer (used on narrow/mobile screens where margin
 * space isn't available, or on desktop when explicitly opening the full/resolved comment list).
 */
export function MarkdownCommentsSidebar({
  threads,
  activeCommentId,
  pendingTarget,
  visible,
  readOnly = false,
  initialFilter = 'open',
  onSubmitPendingComment,
  onCancelPendingComment,
  onSelectThread,
  onReplyThread,
  onToggleResolveThread,
  onDeleteThread,
  onClose,
}: MarkdownCommentsDrawerProps) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<'open' | 'resolved'>(initialFilter);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const openThreads = useMemo(() => threads.filter((item) => !item.resolved), [threads]);
  const resolvedThreads = useMemo(() => threads.filter((item) => item.resolved), [threads]);

  useEffect(() => {
    if (visible) {
      setFilter(initialFilter);
    }
  }, [initialFilter, visible]);

  useEffect(() => {
    if (pendingTarget) setFilter('open');
  }, [pendingTarget]);

  useEffect(() => {
    if (filter === 'resolved' && resolvedThreads.length === 0) {
      setFilter('open');
    }
  }, [filter, resolvedThreads.length]);

  useEffect(() => {
    if (!activeCommentId) return;
    const target = threads.find((item) => item.id === activeCommentId);
    if (target) {
      setFilter(target.resolved ? 'resolved' : 'open');
    }
  }, [activeCommentId, threads]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingTarget) {
          onCancelPendingComment();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancelPendingComment, onClose, pendingTarget, visible]);

  if (!visible) return null;

  const displayedThreads = filter === 'open' ? openThreads : resolvedThreads;

  return (
    <div className="absolute inset-0 z-30 flex">
      <button
        type="button"
        aria-label={t('comments.hide')}
        onClick={onClose}
        className="flex-1 bg-black/15 backdrop-blur-[1px] cursor-default"
      />
      <aside
        aria-label={t('comments.title')}
        className="relative z-40 flex h-full w-[292px] max-w-[86vw] flex-col border-l border-[var(--border-default)] bg-[var(--bg-canvas-default)] shadow-[var(--shadow-overlay)]"
      >
        <div className="flex h-[36px] shrink-0 items-center justify-between gap-2 px-3 pt-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--fg-subtle)] select-none">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('comments.title')}</span>
            {openThreads.length > 0 && (
              <span className="font-mono text-[10.5px] tabular-nums text-[var(--fg-muted)]">
                ({openThreads.length})
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {resolvedThreads.length > 0 && (
              <div
                className="inline-flex h-[22px] items-center rounded-[5px] border border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)] p-0.5 text-[10.5px]"
                role="group"
                aria-label={t('comments.title')}
              >
                <button
                  type="button"
                  aria-pressed={filter === 'open'}
                  onClick={() => setFilter('open')}
                  className={`rounded-[3px] px-1.5 py-0.5 cursor-pointer transition-colors ${
                    filter === 'open'
                      ? 'bg-[var(--bg-canvas-default)] font-semibold text-[var(--fg-default)] shadow-xs'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                  }`}
                >
                  {t('comments.open')}
                </button>
                <button
                  type="button"
                  aria-pressed={filter === 'resolved'}
                  onClick={() => setFilter('resolved')}
                  className={`rounded-[3px] px-1.5 py-0.5 cursor-pointer transition-colors ${
                    filter === 'resolved'
                      ? 'bg-[var(--bg-canvas-default)] font-semibold text-[var(--fg-default)] shadow-xs'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                  }`}
                >
                  {t('comments.done', { count: resolvedThreads.length })}
                </button>
              </div>
            )}

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onClose}
                  aria-label={t('comments.hide')}
                  className="h-[22px] w-[22px] text-[var(--fg-subtle)] hover:text-[var(--fg-default)]"
                >
                  <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('comments.hide')}</TooltipContent>
            </Tooltip>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-4 pt-1.5 space-y-2.5">
          {!readOnly && pendingTarget && (
            <NewCommentComposerCard
              pendingTarget={pendingTarget}
              onSubmit={onSubmitPendingComment}
              onCancel={onCancelPendingComment}
            />
          )}

          {displayedThreads.length === 0 ? (
            !pendingTarget && (
              <p className="px-1.5 py-2 text-[12px] leading-relaxed text-[var(--fg-subtle)]">
                {filter === 'open' ? t('comments.emptyOpen') : t('comments.emptyResolved')}
              </p>
            )
          ) : (
            displayedThreads.map((thread) => (
              <CommentThreadCard
                key={thread.id}
                thread={thread}
                isActive={thread.id === activeCommentId}
                readOnly={readOnly}
                replyDraft={replyDrafts[thread.id] ?? ''}
                onChangeReplyDraft={(val) =>
                  setReplyDrafts((prev) => ({ ...prev, [thread.id]: val }))
                }
                onSelect={() => onSelectThread(thread.id)}
                onSubmitReply={(e) => {
                  e.preventDefault();
                  const clean = (replyDrafts[thread.id] ?? '').trim();
                  if (!clean) return;
                  onReplyThread(thread.id, clean);
                  setReplyDrafts((prev) => ({ ...prev, [thread.id]: '' }));
                }}
                onToggleResolve={() => onToggleResolveThread(thread.id)}
                onDelete={() => onDeleteThread(thread.id)}
              />
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
