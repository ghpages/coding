import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CornerDownRight,
  MessageSquare,
  PanelRightClose,
  RotateCcw,
  Send,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatRelativeCommentTime, type CommentThread } from '@/lib/comments';

interface MarkdownCommentsSidebarProps {
  threads: CommentThread[];
  activeCommentId: string | null;
  visible: boolean;
  isCompact: boolean;
  readOnly?: boolean;
  onSelectThread: (commentId: string) => void;
  onReplyThread: (commentId: string, text: string) => void;
  onToggleResolveThread: (commentId: string) => void;
  onDeleteThread: (commentId: string) => void;
  onCollapse: () => void;
}

export function MarkdownCommentsSidebar({
  threads,
  activeCommentId,
  visible,
  isCompact,
  readOnly = false,
  onSelectThread,
  onReplyThread,
  onToggleResolveThread,
  onDeleteThread,
  onCollapse,
}: MarkdownCommentsSidebarProps) {
  const [filter, setFilter] = useState<'open' | 'resolved'>('open');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const openThreads = useMemo(() => threads.filter((t) => !t.resolved), [threads]);
  const resolvedThreads = useMemo(() => threads.filter((t) => t.resolved), [threads]);

  // Auto-switch back to Open filter if Resolved list becomes empty
  useEffect(() => {
    if (filter === 'resolved' && resolvedThreads.length === 0) {
      setFilter('open');
    }
  }, [filter, resolvedThreads.length]);

  // If user clicks an active comment that is resolved, switch to resolved filter so it's visible
  useEffect(() => {
    if (!activeCommentId) return;
    const target = threads.find((t) => t.id === activeCommentId);
    if (target) {
      setFilter(target.resolved ? 'resolved' : 'open');
    }
  }, [activeCommentId, threads]);

  // Close mobile overlay drawer on Escape
  useEffect(() => {
    if (!visible || !isCompact) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCollapse();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCompact, onCollapse, visible]);

  if (!visible) return null;

  const displayedThreads = filter === 'open' ? openThreads : resolvedThreads;

  const handleSubmitReply = (commentId: string, e: React.FormEvent) => {
    e.preventDefault();
    const draft = (replyDrafts[commentId] ?? '').trim();
    if (!draft) return;
    onReplyThread(commentId, draft);
    setReplyDrafts((prev) => ({ ...prev, [commentId]: '' }));
  };

  const panel = (
    <aside
      aria-label="Inline comments"
      className={
        isCompact
          ? 'relative z-40 flex h-full w-[280px] max-w-[86vw] flex-col border-l border-[var(--border-default)] bg-[var(--bg-canvas-default)] shadow-[var(--shadow-overlay)]'
          : 'flex h-full w-[268px] shrink-0 flex-col border-l border-[var(--border-muted)] bg-[var(--bg-canvas-default)]'
      }
    >
      <div className="flex h-[36px] shrink-0 items-center justify-between gap-2 px-3 pt-1">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--fg-subtle)] select-none">
          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Comments</span>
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
              aria-label="Filter comments"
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
                Open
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
                Done ({resolvedThreads.length})
              </button>
            </div>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={onCollapse}
                aria-label="Hide comments"
                className="h-[22px] w-[22px] text-[var(--fg-subtle)] hover:text-[var(--fg-default)]"
              >
                <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Hide comments</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-4 pt-1.5 space-y-2.5">
        {displayedThreads.length === 0 ? (
          <p className="px-1.5 py-2 text-[12px] leading-relaxed text-[var(--fg-subtle)]">
            {filter === 'open'
              ? 'Select any text in the document and click Comment to start an inline thread.'
              : 'No resolved comments yet.'}
          </p>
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
                      {formatRelativeCommentTime(thread.createdAt)}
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
                            aria-label={thread.resolved ? 'Reopen comment' : 'Resolve comment'}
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
                          {thread.resolved ? 'Reopen thread' : 'Resolve thread'}
                        </TooltipContent>
                      </Tooltip>

                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => onDeleteThread(thread.id)}
                            aria-label="Delete comment"
                            className="h-[22px] w-[22px] text-[var(--fg-muted)] hover:text-[var(--danger-fg)]"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Delete thread</TooltipContent>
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
                              {formatRelativeCommentTime(reply.createdAt)}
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
                      placeholder="Reply…"
                      aria-label={`Reply to ${thread.author}'s comment`}
                      className="h-[26px] flex-1 text-[11.5px]"
                    />
                    <Button
                      type="submit"
                      variant="ghost"
                      size="icon"
                      disabled={!(replyDrafts[thread.id] ?? '').trim()}
                      aria-label="Send reply"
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
          aria-label="Close comments"
          onClick={onCollapse}
          className="flex-1 bg-black/20 backdrop-blur-[1px] cursor-default"
        />
        {panel}
      </div>
    );
  }

  return panel;
}
