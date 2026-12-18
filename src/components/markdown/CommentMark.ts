import { Mark, mergeAttributes, type Editor } from '@tiptap/core';

export const CommentMark = Mark.create({
  name: 'comment',
  inclusive: false,
  excludes: '',

  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-comment-id'),
        renderHTML: (attrs) => {
          if (!attrs.commentId) return {};
          return { 'data-comment-id': String(attrs.commentId) };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'mark[data-comment-id]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'mark',
      mergeAttributes(HTMLAttributes, {
        class: 'md-inline-comment',
      }),
      0,
    ];
  },
});

/**
 * Removes all `comment` marks matching `commentId` across the ProseMirror document
 * without modifying the underlying text.
 */
export function removeCommentMarkById(editor: Editor, commentId: string): void {
  if (editor.isDestroyed) return;
  const markType = editor.schema.marks.comment;
  if (!markType) return;
  const { tr, doc } = editor.state;
  let modified = false;
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    for (const mark of node.marks) {
      if (mark.type === markType && mark.attrs.commentId === commentId) {
        tr.removeMark(pos, pos + node.nodeSize, mark);
        modified = true;
      }
    }
  });
  if (modified) {
    editor.view.dispatch(tr);
  }
}
