import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { LineAuthorAttribution } from '@/lib/authorAttribution';
import {
  allocateUniqueHeadingSlug,
  cleanHeadingText,
  computeHeadingSections,
  computeHiddenBlockIndices,
} from '@/lib/markdownOutline';

export interface FallbackCommentHighlight {
  id: string;
  from: number;
  to: number;
  active: boolean;
}

export interface HeadingDecorationsState {
  collapsedSlugs: ReadonlySet<string>;
  blockAttributions: ReadonlyMap<number, LineAuthorAttribution>;
  showAttribution: boolean;
  highlightSlug: string | null;
  fallbackCommentHighlights: ReadonlyArray<FallbackCommentHighlight>;
}

export const HEADING_SECTION_PLUGIN_KEY = new PluginKey<HeadingDecorationsState>(
  'markdownHeadingSections',
);

const DEFAULT_PLUGIN_STATE: HeadingDecorationsState = {
  collapsedSlugs: new Set(),
  blockAttributions: new Map(),
  showAttribution: false,
  highlightSlug: null,
  fallbackCommentHighlights: [],
};

/**
 * ProseMirror Decoration plugin that handles:
 * 1. Collapsible heading sections (hiding child top-level blocks with `.md-section-hidden`
 *    and marking collapsed headings with `.md-heading-collapsed` + `data-collapsed-count`).
 * 2. Subtle jump-to-heading highlight pulse (`.md-heading-jump-highlight`).
 * 3. Tagging attributed top-level blocks with `data-md-block-idx` so the outer left-gutter
 *    overlay can render non-overlapping author color bars without altering prose layout.
 */
export const HeadingSectionExtension = Extension.create({
  name: 'headingSectionDecorations',

  addProseMirrorPlugins() {
    return [
      new Plugin<HeadingDecorationsState>({
        key: HEADING_SECTION_PLUGIN_KEY,
        state: {
          init: () => DEFAULT_PLUGIN_STATE,
          apply(tr, prev) {
            const meta = tr.getMeta(HEADING_SECTION_PLUGIN_KEY) as
              | Partial<HeadingDecorationsState>
              | undefined;
            if (meta) {
              return { ...prev, ...meta };
            }
            if (tr.docChanged && prev.fallbackCommentHighlights.length > 0) {
              const docSize = tr.doc.content.size;
              const mapped = prev.fallbackCommentHighlights
                .map((h) => {
                  const from = Math.max(1, Math.min(tr.mapping.map(h.from, 1), docSize));
                  const to = Math.max(from, Math.min(tr.mapping.map(h.to, -1), docSize));
                  return { ...h, from, to };
                })
                .filter((h) => h.to > h.from);
              return { ...prev, fallbackCommentHighlights: mapped };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            const pluginState = HEADING_SECTION_PLUGIN_KEY.getState(state) ?? DEFAULT_PLUGIN_STATE;
            const {
              collapsedSlugs,
              blockAttributions,
              showAttribution,
              highlightSlug,
              fallbackCommentHighlights,
            } = pluginState;

            const topBlocks: Array<{
              index: number;
              pos: number;
              nodeSize: number;
              isHeading: boolean;
              level: number;
              text: string;
            }> = [];

            let offset = 0;
            state.doc.forEach((child, _offset, index) => {
              const isHeading = child.type.name === 'heading';
              const level = isHeading ? Number(child.attrs.level || 1) : 0;
              topBlocks.push({
                index,
                pos: offset,
                nodeSize: child.nodeSize,
                isHeading,
                level,
                text: isHeading ? cleanHeadingText(child.textContent) : '',
              });
              offset += child.nodeSize;
            });

            const headings: Array<{
              id: string;
              slug: string;
              level: number;
              headingIndex: number;
              blockIndex: number;
            }> = [];
            const slugCounts = new Map<string, number>();
            for (const blk of topBlocks) {
              if (!blk.isHeading) continue;
              const headingIndex = headings.length;
              const slug = allocateUniqueHeadingSlug(blk.text, slugCounts, headingIndex);
              headings.push({
                id: `md-h-${headingIndex}`,
                slug,
                level: blk.level,
                headingIndex,
                blockIndex: blk.index,
              });
            }

            const sections = computeHeadingSections(headings, topBlocks.length);
            const { hiddenBlocks, collapsedCountsByBlock } = computeHiddenBlockIndices(
              sections,
              collapsedSlugs,
            );
            const headingByBlock = new Map(headings.map((h) => [h.blockIndex, h]));

            const decorations: Decoration[] = [];

            for (const blk of topBlocks) {
              const classes: string[] = [];
              const attrs: Record<string, string> = {};

              if (hiddenBlocks.has(blk.index)) {
                classes.push('md-section-hidden');
              }

              const headingMeta = headingByBlock.get(blk.index);
              if (headingMeta) {
                attrs['data-heading-slug'] = headingMeta.slug;
                const foldedCount = collapsedCountsByBlock.get(blk.index);
                if (foldedCount && foldedCount > 0) {
                  classes.push('md-heading-collapsed');
                  attrs['data-collapsed-count'] = `+${foldedCount}`;
                }
                if (highlightSlug && highlightSlug === headingMeta.slug) {
                  classes.push('md-heading-jump-highlight');
                }
              }

              if (showAttribution && !hiddenBlocks.has(blk.index)) {
                if (blockAttributions.has(blk.index)) {
                  attrs['data-md-block-idx'] = String(blk.index);
                }
              }

              if (classes.length > 0 || Object.keys(attrs).length > 0) {
                if (classes.length > 0) {
                  attrs.class = classes.join(' ');
                }
                decorations.push(Decoration.node(blk.pos, blk.pos + blk.nodeSize, attrs));
              }
            }

            const docSize = state.doc.content.size;
            for (const highlight of fallbackCommentHighlights) {
              const from = Math.max(1, Math.min(Math.floor(highlight.from), docSize));
              const to = Math.max(from, Math.min(Math.floor(highlight.to), docSize));
              if (to <= from) continue;
              const attrs: Record<string, string> = {
                class: 'md-inline-comment',
                'data-comment-id': highlight.id,
              };
              if (highlight.active) {
                attrs['data-comment-active'] = 'true';
              }
              decorations.push(Decoration.inline(from, to, attrs));
            }

            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});
