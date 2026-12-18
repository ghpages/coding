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
  type CommentThread,
  type PendingCommentTarget,
} from '@/lib/comments';

interface MarkdownCommentsSidebarProps {
  threads: CommentThread[];
  activeCommentId: string | null;
  pendingTarget: PendingCommentTarget | null;
  visible: boolean;
  isCompact: boolean;
  readOnly?: boolean;
  onSubmitPendingComment: (text: string) => void;
  onCancelPendingComment: () => void;
  onSelectThread: (commentId: string) => void;
  onReplyThread: (commentId: string, text: string) => void;
  onToggleResolveThread: (commentId: string) => void;
  onDeleteThread: (commentId: string) => void;
  onCollapse: () => void;
}

export function MarkdownCommentsSidebar({
  threads,
  activeCommentId,
  pendingTarget,
  visible,
  isCompact,
  readOnly = false,
  onSubmitPendingComment,
  onCancelPendingComment,
  onSelectThread,
  onReplyThread,
  onToggleResolveThread,
  onDeleteThread,
  onCollapse,
}: MarkdownCommentsSidebarProps) {
  const { locale, t } = useI18n();
  const [filter, setFilter] = useState<'open' | 'resolved'>('open');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [newCommentDraft, setNewCommentDraft] = useState('');
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const openThreads = useMemo(() => threads.filter((item) => !item.resolved), [threads]);
  const resolvedThreads = useMemo(() => threads.filter((item) => item.resolved), [threads]);

  // Reset & focus composer whenever a new pending comment target is opened
  useEffect(() => {
    if (!pendingTarget) {
      setNewCommentDraft('');
      return;
    }
    setFilter('open');
    const raf = window.requestAnimationFrame(() => {
      composerRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [pendingTarget]);

  // Auto-switch back to Open filter if Resolved list becomes empty
  useEffect(() => {
    if (filter === 'resolved' && resolvedThreads.length === 0) {
      setFilter('open');
    }
  }, [filter, resolvedThreads.length]);

  // If user clicks an active comment that is resolved, switch to resolved filter so it's visible
  useEffect(() => {
    if (!activeCommentId) return;
    const target = threads.find((item) => item.id === activeCommentId);
    if (target) {
      setFilter(target.resolved ? 'resolved' : 'open');
    }
  }, [activeCommentId, threads]);

  // Close mobile overlay drawer on Escape
  useEffect(() => {
    if (!visible || !isCompact) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingTarget) {
          onCancelPendingComment();
        } else {
          onCollapse();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCompact, onCancelPendingComment, onCollapse, pendingTarget, visible]);

  if (!visible) return null;

  const displayedThreads = filter === 'open' ? openThreads : resolvedThreads;

  const submitNewComment = () => {
    const clean = newCommentDraft.trim();
    if (!clean) return;
    onSubmitPendingComment(clean);
    setNewCommentDraft('');
  };

  const handleSubmitNewCommentForm = (e: React.FormEvent) => {
    e.preventDefault();
    submitNewComment();
  };

  const handleSubmitReply = (commentId: string, e: React.FormEvent) => {
    e.preventDefault();
    const draft = (replyDrafts[commentId] ?? '').trim();
    if (!draft) return;
    onReplyThread(commentId, draft);
    setReplyDrafts((prev) => ({ ...prev, [commentId]: '' }));
  };

  const panel = (
    <aside
      aria-label={t('comments.title')}
      className={
        isCompact
          ? 'relative z-40 flex h-full w-[284px] max-w-[86vw] flex-col border-l border-[var(--border-default)] bg-[var(--bg-canvas-default)] shadow-[var(--shadow-overlay)]'
          : 'flex h-full w-[272px] shrink-0 flex-col border-l border-[var(--border-muted)] bg-[var(--bg-canvas-default)]'
      }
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
                onClick={onCollapse}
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
        {/* Right-side New Comment Composer Card (triggered by hover button, selection button, or BubbleMenu) */}
        {!readOnly && pendingTarget && (
          <form
            onSubmit={handleSubmitNewCommentForm}
            className="rounded-[8px] border border-[var(--attention-fg)] bg-[var(--bg-canvas-subtle)] p-2.5 space-y-2 shadow-xs"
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
                onClick={onCancelPendingComment}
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
              ref={composerRef}
              value={newCommentDraft}
              onChange={(e) => setNewCommentDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  onCancelPendingComment();
                } else if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submitNewComment();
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
                onClick={onCancelPendingComment}
                className="h-[24px] px-2 text-[11px]"
              >
                {t('comments.cancel')}
              </Button>
              <Button
                type="submit"
                variant="accent"
                size="sm"
                disabled={!newCommentDraft.trim()}
                className="h-[24px] px-2.5 text-[11px]"
              >
                {t('comments.post')}
              </Button>
            </div>
          </form>
        )}

        {displayedThreads.length === 0 ? (
          !pendingTarget && (
            <p className="px-1.5 py-2 text-[12px] leading-relaxed text-[var(--fg-subtle)]">
              {filter === 'open' ? t('comments.emptyOpen') : t('comments.emptyResolved')}
            </p>
          )
        ) : (
          displayedThreads.map((thread) => {
            const isActive = thread.id === activeCommentId;
            return (
              <div
                key={thread.id}
                onClick={() => onSelectThread(thread.id)}
                className={`rounded-[8px] border p-2.5 transition-colors cursor-pointer ${
                  isActive
                    ? 'border-[var(--attention-fg)] bg-[var(--bg-canvas-subtle)]'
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
                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => onToggleResolveThread(thread.id)}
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
                            onClick={() => onDeleteThread(thread.id)}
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
                    onSubmit={(e) => handleSubmitReply(thread.id, e)}
                    onClick={(e) => e.stopPropagation()}
                    className="mt-2 flex items-center gap-1"
                  >
                    <Input
                      value={replyDrafts[thread.id] ?? ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [thread.id]: e.target.value }))
                      }
                      placeholder={t('comments.replyPlaceholder')}
                      aria-label={t('comments.replyPlaceholder')}
                      className="h-[26px] flex-1 text-[11.5px]"
                    />
                    <Button
                      type="submit"
                      variant="ghost"
                      size="icon"
                      disabled={!(replyDrafts[thread.id] ?? '').trim()}
                      aria-label={t('comments.sendReply')}
                      className="h-[26px] w-[26px] shrink-0 text-[var(--accent-fg)]"
                    >
                      <Send className="h-3 w-3" aria-hidden="true" />
                    </Button>
                  </form>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );

  if (isCompact) {
    return (
      <div className="absolute inset-0 z-30 flex">
        <button
          type="button"
          aria-label={t('comments.hide')}
          onClick={onCollapse}
          className="flex-1 bg-black/20 backdrop-blur-[1px] cursor-default"
        />
        {panel}
      </div>
    );
  }

  return panel;
}
