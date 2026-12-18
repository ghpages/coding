export type AppLocale = 'en' | 'zh-TW' | 'ja';

export interface LocaleOption {
  code: AppLocale;
  label: string;
  shortLabel: string;
}

export const APP_LOCALES: readonly LocaleOption[] = [
  { code: 'en', label: 'English', shortLabel: 'EN' },
  { code: 'zh-TW', label: '繁體中文', shortLabel: '繁中' },
  { code: 'ja', label: '日本語', shortLabel: '日本語' },
] as const;

export const LOCALE_STORAGE_KEY = 'coding-pages:locale';
const DOCS_LOCALE_STORAGE_KEY = 'coding-pages:docs-locale';

export function isSupportedLocale(value: unknown): value is AppLocale {
  return value === 'en' || value === 'zh-TW' || value === 'ja';
}

export function resolveLocaleFromNavigator(languages: readonly string[] | string | undefined): AppLocale {
  const list = Array.isArray(languages)
    ? languages
    : typeof languages === 'string'
      ? [languages]
      : [];
  for (const raw of list) {
    const lower = raw.toLowerCase();
    if (lower.startsWith('zh')) return 'zh-TW';
    if (lower.startsWith('ja')) return 'ja';
    if (lower.startsWith('en')) return 'en';
  }
  return 'en';
}

export function detectInitialLocale(): AppLocale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isSupportedLocale(saved)) return saved;
    const docsSaved = localStorage.getItem(DOCS_LOCALE_STORAGE_KEY);
    if (isSupportedLocale(docsSaved)) return docsSaved;
  } catch {
    // ignore storage errors
  }
  if (typeof navigator !== 'undefined') {
    return resolveLocaleFromNavigator(navigator.languages?.length ? navigator.languages : navigator.language);
  }
  return 'en';
}

export function persistLocale(locale: AppLocale): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    if (locale === 'en' || locale === 'zh-TW') {
      localStorage.setItem(DOCS_LOCALE_STORAGE_KEY, locale);
    }
  } catch {
    // ignore storage errors
  }
}

const EN_MESSAGES = {
  // Header & Workspace
  'header.role.host': 'Host',
  'header.role.editor': 'Editor',
  'header.role.viewer': 'View',
  'header.role.hostTooltip':
    'You are the Host — you can manage access, roles & deleting this session resets all clients',
  'header.role.editorTooltip': 'You joined this room as an Editor',
  'header.role.viewerTooltip': 'You joined in View-only mode',
  'header.run': 'Run',
  'header.stop': 'Stop',
  'header.runTooltip': 'Run code (Ctrl/⌘+Enter or :w)',
  'header.gist': 'Gist',
  'header.gistTooltip': 'Load (?gist-url=...) or publish to GitHub Gist',
  'header.snapshot': 'Snapshot',
  'header.copied': 'Copied',
  'header.snapshotTooltip': 'Copy offline compressed URL (#s=...)',
  'header.vim': 'Vim',
  'header.vimTooltip': 'Toggle Vim keybindings (:set vim / :set novim)',
  'header.docsTooltip': 'Docs & Guide',
  'header.languageLabel': 'Interface language',
  'header.languageTooltip': 'Switch language',
  'header.themeToLight': 'Switch to Primer Light',
  'header.themeToDark': 'Switch to Primer Dark',
  'header.access.approval': 'Approval',
  'header.access.viewLink': 'View link',
  'header.access.editLink': 'Edit link',
  'header.accessTooltip': 'Room access, saved sessions & shortcuts (:help)',
  'header.sidePanel.show': 'Show side panel (Output, AI, History & Access)',
  'header.sidePanel.hide': 'Hide side panel',
  'header.timed.hostTooltip': 'Timed Mode active — audience copies auto-delete 4h after you go offline',
  'header.timed.onlineTooltip': 'Timed Mode (4h) — Host is online, local copy stays alive',
  'header.timed.offlineTooltip': 'Timed Mode — Host offline, auto-deletes in {remaining}',

  // Room Switcher
  'room.copyLink': 'Copy room link',
  'room.linkCopied': 'Copied link',
  'room.newRoom': 'New room',
  'room.searchPlaceholder': 'Search saved rooms…',
  'room.savedSessions': 'Saved rooms',
  'room.noMatches': 'No matching rooms.',
  'room.current': 'Current',
  'room.switchTooltip': 'Switch between rooms ({count})',
  'room.copyApprovalTooltip': 'Copy signed invite link (requires host approval)',
  'room.copyViewTooltip': 'Copy view-only room link (anyone with link can view)',
  'room.copyEditTooltip': 'Copy editable room link (anyone with link can edit)',
  'room.emptyBuffer': 'Empty buffer',
  'room.deleteHostTooltip': 'Delete session & reset all connected clients',
  'room.removeLocalTooltip': 'Remove from local saved rooms',
  'header.renameSelfTooltip': '{name} (you — click to edit name & color)',
  'profile.displayName': 'Display name',
  'profile.color': 'Color',
  'profile.customColor': 'Custom color',
  'profile.save': 'Save',
  'editor.hideAnnotations': 'Hide drawing annotations',
  'editor.showAnnotations': 'Show drawing annotations',
  'editor.placeholderHeading': 'Heading…',
  'editor.placeholderBody': 'Write something, or click + on the left to insert blocks or a GitHub Gist…',
  'approval.approveEdit': 'Approve · Edit',
  'approval.editShort': 'Edit',
  'approval.viewOnly': 'View-only',
  'approval.viewShort': 'View',
  'approval.deny': 'Deny',
  'approval.requestingAccess': '{name} is requesting access',
  'approval.moreRequests': '(+{count} more)',
  'output.readyToRun': 'Ready to run {language}',
  'output.runHint': 'Ctrl+Enter (or :w in Vim) to execute',
  'output.clearHint': 'Ctrl+K to clear console',
  'banner.sendAndRun': 'Send & Run',
  'comments.resolvedList': 'Resolved ({count})',

  // Mobile Tabs & Side Panel
  'tabs.doc': 'Doc',
  'tabs.code': 'Code',
  'tabs.output': 'Output',
  'tabs.ai': 'AI',
  'tabs.history': 'History',
  'tabs.access': 'Access',
  'tabs.roomAccess': 'Room & Access',
  'tabs.copyOutput': 'Copy output',
  'tabs.clearOutput': 'Clear output (Ctrl/⌘+K or :clear)',
  'tabs.hideSidePanel': 'Hide side panel',

  // Status Bar
  'status.standard': 'STANDARD',
  'status.ready': 'ready',
  'status.online': '{count} online',
  'status.connecting': 'connecting',
  'status.offlineLocal': 'Offline · local',
  'status.tabsSynced': 'Tabs · {count} synced',
  'status.localOnly': 'Local only',
  'status.toggleRnu': 'Toggle relative line numbers (:set rnu!)',
  'status.toggleWrap': 'Toggle soft wrap (Alt+Z · :set wrap!)',
  'status.softWrapOn': 'Soft wrap: ON',
  'status.softWrapOff': 'Soft wrap: OFF',
  'status.lnCol': 'Ln {line}, Col {col}',

  // Markdown & Code Editor Common
  'editor.doc': 'Doc',
  'editor.source': 'Source',
  'editor.readOnly': 'Read-only',
  'editor.words': '{count} words',
  'editor.lines': '{count} lines',
  'editor.outline': 'Outline',
  'editor.outlineShow': 'Show document outline',
  'editor.outlineHide': 'Hide document outline',
  'editor.outlinePin': 'Pin outline sidebar',
  'editor.outlineEmpty': 'Add headings (#, ##, ###) to build a live outline.',
  'editor.lineNumbersShow': 'Show block line numbers',
  'editor.lineNumbersHide': 'Hide block line numbers',
  'editor.draw': 'Draw',
  'editor.drawing': 'Drawing',
  'editor.drawTooltip': 'Draw over document or toggle Whiteboard',
  'editor.drawCodeTooltip': 'Draw over code / Whiteboard (synced via E2EE Yjs)',
  'editor.softWrapOnTooltip': 'Soft wrap: On (Alt+Z · :set wrap!)',
  'editor.softWrapOffTooltip': 'Soft wrap: Off (Alt+Z · :set wrap!)',
  'editor.undo': 'Undo (Ctrl/⌘+Z)',
  'editor.redo': 'Redo (Ctrl/⌘+Shift+Z)',
  'editor.upload': 'Upload local file to edit (or drag & drop)',
  'editor.download': 'Download {filename}',
  'editor.copyMarkdown': 'Copy Markdown',
  'editor.copiedMarkdown': 'Copied Markdown',
  'editor.copyCode': 'Copy raw code',
  'editor.dropTitle': 'Drop file to edit',
  'editor.dropSubtitle': 'Auto-detects JS, TS, Python, Kotlin, Dart, Swift, Markdown & text files up to 512 KB',
  'editor.switchToSource': 'Switch to raw Markdown source',
  'editor.switchToDoc': 'Switch to Markdown Doc view',

  // Comments (Hover right-side trigger, Selection range trigger & Sidebar)
  'comments.title': 'Comments',
  'comments.open': 'Open',
  'comments.done': 'Done ({count})',
  'comments.show': 'Show inline comments',
  'comments.showWithCount': 'Show inline comments ({count} open)',
  'comments.hide': 'Hide inline comments',
  'comments.emptyOpen':
    'Hover a paragraph and click the comment button on the right, or select text to comment on a range.',
  'comments.emptyResolved': 'No resolved comments yet.',
  'comments.addOnBlock': 'Add comment',
  'comments.addOnBlockTooltip': 'Click to add a comment on this block',
  'comments.addOnSelection': 'Comment',
  'comments.addOnSelectionTooltip': 'Comment on selected range',
  'comments.newTitle': 'New comment',
  'comments.scopeSelection': 'Selection',
  'comments.scopeBlock': 'Paragraph',
  'comments.placeholder': 'Add a comment…',
  'comments.post': 'Post',
  'comments.cancel': 'Cancel',
  'comments.replyPlaceholder': 'Reply…',
  'comments.sendReply': 'Send reply',
  'comments.resolve': 'Resolve thread',
  'comments.reopen': 'Reopen thread',
  'comments.delete': 'Delete thread',
  'comments.time.justNow': 'just now',
  'comments.time.minutesAgo': '{count}m ago',
  'comments.time.hoursAgo': '{count}h ago',
  'comments.time.daysAgo': '{count}d ago',

  // Bubble & Gutter Menu
  'format.bold': 'Bold',
  'format.italic': 'Italic',
  'format.strike': 'Strikethrough',
  'format.code': 'Inline code',
  'format.heading1': 'Heading 1',
  'format.heading2': 'Heading 2',
  'format.heading3': 'Heading 3',
  'format.quote': 'Quote',
  'format.link': 'Link',
  'format.set': 'Set',
  'format.embed': 'Embed',
  'format.bulletList': 'Bullet list',
  'format.numberedList': 'Numbered list',
  'format.checklist': 'Checklist',
  'format.codeBlock': 'Code block',
  'format.divider': 'Divider',
  'format.imageUrl': 'Image URL',
  'format.embedGist': 'Embed GitHub Gist',
  'format.insertBlock': 'Insert block or GitHub Gist',
  'format.closeInsertMenu': 'Close insert menu',

  // Drawing Toolbar
  'draw.pan': 'Scroll / Pan document (1-finger scroll)',
  'draw.pen': 'Pen',
  'draw.highlighter': 'Highlighter',
  'draw.arrow': 'Arrow',
  'draw.rect': 'Box',
  'draw.eraser': "Eraser (click or drag over anyone's strokes)",
  'draw.board': 'Board',
  'draw.boardToOverlay': 'Switch to transparent overlay',
  'draw.boardToWhiteboard': 'Switch to solid Whiteboard',
  'draw.undo': 'Undo last drawing stroke',
  'draw.clear': 'Clear all room drawings',
  'draw.hideToolbar': 'Hide toolbar (keep drawing)',
  'draw.expandToolbar': 'Expand drawing toolbar',
  'draw.done': 'Done',
  'draw.exitTooltip': 'Exit draw mode and resume editing',
  'draw.scrollPill': 'Scroll',
  'draw.drawPill': 'Draw',
  'draw.tapToDraw': 'Tap to resume drawing',
  'draw.tapToScroll': 'Tap to scroll document without exiting Draw mode',

  // Waiting Room & Banners
  'waiting.closed': 'Session deleted by host',
  'waiting.expired': 'Timed session expired',
  'waiting.denied': 'Access denied',
  'waiting.revoked': 'Access revoked',
  'waiting.missingKey': 'Encrypted room',
  'waiting.pending': 'Waiting for host approval',
  'waiting.pendingDesc':
    'Your access request has been sent. Once the host approves, the room encryption key is transferred via signed ECDH P-256 + HKDF and the editor unlocks automatically.',
  'waiting.sasLabel': 'Verification code (match with host)',
  'waiting.deniedDesc':
    'The room host declined your request. You can request access again or start your own private room.',
  'waiting.revokedDesc':
    'Your access to this room was revoked, the encryption key was rotated, and local room data was cleared from this browser.',
  'waiting.missingKeyDesc':
    'This URL does not include an encryption key (#k=...) or host approval signature (#h=...). Ask the host for the full invite link, or request host approval below.',
  'waiting.closedDesc':
    'The room host deleted this session. Your editor buffer, local edit history, AI chat history, and room keys for this session have been reset.',
  'waiting.expiredDesc':
    'This room was in Timed Mode (4h) and the host has been offline for over 4 hours. Your local editor cache, edit history, AI chat history, and room keys have been automatically deleted.',
  'waiting.displayNameLabel': 'Display name shown to the host',
  'waiting.displayNamePlaceholder': 'Your name',
  'waiting.resend': 'Update Name & Re-send',
  'waiting.requestApproval': 'Request Host Approval',
  'waiting.createNewRoom': 'Create New Room',
  'waiting.startNewRoom': 'Start a New Room',
  'banner.snapshotLoaded': 'Loaded shared offline snapshot.',
  'banner.forkNewRoom': 'Fork to New Room',
  'banner.dismiss': 'Dismiss',

  // Collaborative Multi-Author Line/Block Attribution
  'author.singleTooltip': 'Author: {name}',
  'author.multiTooltip': 'Most: {primary} ({percent}%) · Last edit: {last}',
  'author.toggleShow': 'Show author color markers',
  'author.toggleHide': 'Hide author color markers',
  'author.popoverTitleSingle': 'Author',
  'author.popoverTitleMulti': 'Authors ({count})',
  'author.badgeMost': 'Most',
  'author.badgeLast': 'Last',

  // Collapsible Heading Sections & Anchor Links
  'heading.collapse': 'Collapse section',
  'heading.expand': 'Expand section',
  'heading.copyLink': 'Copy & jump to heading link',
  'heading.linkCopied': 'Copied link to "{title}"',
  'heading.collapsedBadge': '+{count}',

  // Outline Minimap Viewport & Scrubbing
  'minimap.dragHint': 'Press & drag to scroll · Click to open outline',
} as const;

export type TranslationKey = keyof typeof EN_MESSAGES;

const ZH_TW_MESSAGES: Record<TranslationKey, string> = {
  // Header & Workspace
  'header.role.host': '主辦者',
  'header.role.editor': '編輯者',
  'header.role.viewer': '檢視',
  'header.role.hostTooltip': '你是房間主辦者 — 可管理權限、角色，刪除工作階段會清除所有客戶端',
  'header.role.editorTooltip': '你已以編輯者身分加入此房間',
  'header.role.viewerTooltip': '你目前為唯讀檢視模式',
  'header.run': '執行',
  'header.stop': '停止',
  'header.runTooltip': '執行程式碼（Ctrl/⌘+Enter 或 :w）',
  'header.gist': 'Gist',
  'header.gistTooltip': '載入（?gist-url=...）或發布至 GitHub Gist',
  'header.snapshot': '快照',
  'header.copied': '已複製',
  'header.snapshotTooltip': '複製離線壓縮快照網址（#s=...）',
  'header.vim': 'Vim',
  'header.vimTooltip': '切換 Vim 快捷鍵（:set vim / :set novim）',
  'header.docsTooltip': '使用說明與文件',
  'header.languageLabel': '介面語言',
  'header.languageTooltip': '切換介面語言',
  'header.themeToLight': '切換為淺色主題',
  'header.themeToDark': '切換為深色主題',
  'header.access.approval': '核准制',
  'header.access.viewLink': '檢視連結',
  'header.access.editLink': '編輯連結',
  'header.accessTooltip': '房間權限、已存工作階段與快捷鍵（:help）',
  'header.sidePanel.show': '顯示側邊欄（輸出、AI、歷史與權限）',
  'header.sidePanel.hide': '隱藏側邊欄',
  'header.timed.hostTooltip': '限時模式已啟用 — 主辦者離線 4 小時後觀眾本機副本自動刪除',
  'header.timed.onlineTooltip': '限時模式（4h）— 主辦者在線，本機內容持續保留',
  'header.timed.offlineTooltip': '限時模式 — 主辦者已離線，將於 {remaining} 後自動刪除',

  // Room Switcher
  'room.copyLink': '複製房間連結',
  'room.linkCopied': '已複製連結',
  'room.newRoom': '建立新房間',
  'room.searchPlaceholder': '搜尋已存房間…',
  'room.savedSessions': '已存房間',
  'room.noMatches': '找不到符合的房間。',
  'room.current': '目前',
  'room.switchTooltip': '切換房間（共 {count} 個）',
  'room.copyApprovalTooltip': '複製簽章邀請連結（需主辦者核准）',
  'room.copyViewTooltip': '複製唯讀房間連結（有連結即可檢視）',
  'room.copyEditTooltip': '複製可編輯房間連結（有連結即可編輯）',
  'room.emptyBuffer': '空白內容',
  'room.deleteHostTooltip': '刪除工作階段並清除所有連線客戶端',
  'room.removeLocalTooltip': '從本機已存房間移除',
  'header.renameSelfTooltip': '{name}（你 — 點擊修改名稱與代表色）',
  'profile.displayName': '顯示名稱',
  'profile.color': '代表色',
  'profile.customColor': '自訂顏色',
  'profile.save': '儲存',
  'editor.hideAnnotations': '隱藏繪圖標註',
  'editor.showAnnotations': '顯示繪圖標註',
  'editor.placeholderHeading': '標題…',
  'editor.placeholderBody': '開始輸入，或點選左側 + 插入區塊與 GitHub Gist…',
  'approval.approveEdit': '核准 · 可編輯',
  'approval.editShort': '編輯',
  'approval.viewOnly': '僅檢視',
  'approval.viewShort': '檢視',
  'approval.deny': '拒絕',
  'approval.requestingAccess': '{name} 請求加入房間',
  'approval.moreRequests': '（另有 {count} 筆請求）',
  'output.readyToRun': '準備執行 {language}',
  'output.runHint': '按 Ctrl+Enter（或在 Vim 輸入 :w）執行',
  'output.clearHint': '按 Ctrl+K 清除主控台輸出',
  'banner.sendAndRun': '傳送並執行',
  'comments.resolvedList': '已解決 ({count})',

  // Mobile Tabs & Side Panel
  'tabs.doc': '文件',
  'tabs.code': '程式碼',
  'tabs.output': '輸出',
  'tabs.ai': 'AI',
  'tabs.history': '歷史',
  'tabs.access': '權限',
  'tabs.roomAccess': '房間與權限',
  'tabs.copyOutput': '複製輸出內容',
  'tabs.clearOutput': '清除輸出（Ctrl/⌘+K 或 :clear）',
  'tabs.hideSidePanel': '隱藏側邊欄',

  // Status Bar
  'status.standard': '標準',
  'status.ready': '就緒',
  'status.online': '{count} 人在線',
  'status.connecting': '連線中',
  'status.offlineLocal': '離線 · 本機',
  'status.tabsSynced': '分頁 · {count} 個已同步',
  'status.localOnly': '僅本機',
  'status.toggleRnu': '切換相對行號（:set rnu!）',
  'status.toggleWrap': '切換自動換行（Alt+Z · :set wrap!）',
  'status.softWrapOn': '自動換行：開啟',
  'status.softWrapOff': '自動換行：關閉',
  'status.lnCol': '第 {line} 行，第 {col} 欄',

  // Markdown & Code Editor Common
  'editor.doc': '文件',
  'editor.source': '原始碼',
  'editor.readOnly': '唯讀',
  'editor.words': '{count} 字',
  'editor.lines': '{count} 行',
  'editor.outline': '大綱',
  'editor.outlineShow': '顯示文件大綱',
  'editor.outlineHide': '隱藏文件大綱',
  'editor.outlinePin': '固定顯示大綱側邊欄',
  'editor.outlineEmpty': '加入標題（#、##、###）即可自動產生即時大綱。',
  'editor.lineNumbersShow': '顯示段落行號',
  'editor.lineNumbersHide': '隱藏段落行號',
  'editor.draw': '繪圖',
  'editor.drawing': '繪圖中',
  'editor.drawTooltip': '在文件上繪圖或切換白板',
  'editor.drawCodeTooltip': '在程式碼上繪圖 / 白板（透過 E2EE Yjs 同步）',
  'editor.softWrapOnTooltip': '自動換行：開啟（Alt+Z · :set wrap!）',
  'editor.softWrapOffTooltip': '自動換行：關閉（Alt+Z · :set wrap!）',
  'editor.undo': '復原（Ctrl/⌘+Z）',
  'editor.redo': '重做（Ctrl/⌘+Shift+Z）',
  'editor.upload': '上傳本機檔案編輯（或直接拖曳）',
  'editor.download': '下載 {filename}',
  'editor.copyMarkdown': '複製 Markdown',
  'editor.copiedMarkdown': '已複製 Markdown',
  'editor.copyCode': '複製原始程式碼',
  'editor.dropTitle': '放開以載入檔案編輯',
  'editor.dropSubtitle': '自動偵測 JS、TS、Python、Kotlin、Dart、Swift、Markdown 與文字檔（上限 512 KB）',
  'editor.switchToSource': '切換至 Markdown 原始碼',
  'editor.switchToDoc': '切換至 Markdown 文件檢視',

  // Comments
  'comments.title': '評論',
  'comments.open': '進行中',
  'comments.done': '已解決 ({count})',
  'comments.show': '顯示行內評論',
  'comments.showWithCount': '顯示行內評論（{count} 則未解決）',
  'comments.hide': '隱藏行內評論',
  'comments.emptyOpen': '將游標移到段落上點選右側評論鈕，或選取文字範圍即可新增行內評論。',
  'comments.emptyResolved': '目前沒有已解決的評論。',
  'comments.addOnBlock': '新增評論',
  'comments.addOnBlockTooltip': '點選在右側針對此段落新增評論',
  'comments.addOnSelection': '評論選取',
  'comments.addOnSelectionTooltip': '針對選取範圍新增評論',
  'comments.newTitle': '新增評論',
  'comments.scopeSelection': '選取範圍',
  'comments.scopeBlock': '此段落',
  'comments.placeholder': '輸入評論內容…',
  'comments.post': '送出',
  'comments.cancel': '取消',
  'comments.replyPlaceholder': '回覆…',
  'comments.sendReply': '送出回覆',
  'comments.resolve': '標記為已解決',
  'comments.reopen': '重新開啟評論',
  'comments.delete': '刪除評論串',
  'comments.time.justNow': '剛剛',
  'comments.time.minutesAgo': '{count} 分鐘前',
  'comments.time.hoursAgo': '{count} 小時前',
  'comments.time.daysAgo': '{count} 天前',

  // Bubble & Gutter Menu
  'format.bold': '粗體',
  'format.italic': '斜體',
  'format.strike': '刪除線',
  'format.code': '行內程式碼',
  'format.heading1': '標題 1',
  'format.heading2': '標題 2',
  'format.heading3': '標題 3',
  'format.quote': '引言',
  'format.link': '連結',
  'format.set': '套用',
  'format.embed': '嵌入',
  'format.bulletList': '項目清單',
  'format.numberedList': '編號清單',
  'format.checklist': '待辦清單',
  'format.codeBlock': '程式碼區塊',
  'format.divider': '分隔線',
  'format.imageUrl': '圖片網址',
  'format.embedGist': '嵌入 GitHub Gist',
  'format.insertBlock': '插入區塊或 GitHub Gist',
  'format.closeInsertMenu': '關閉插入選單',

  // Drawing Toolbar
  'draw.pan': '捲動 / 拖曳文件（單指捲動）',
  'draw.pen': '畫筆',
  'draw.highlighter': '螢光筆',
  'draw.arrow': '箭頭',
  'draw.rect': '方框',
  'draw.eraser': '橡皮擦（點擊或拖曳清除任意筆畫）',
  'draw.board': '白板',
  'draw.boardToOverlay': '切換為透明覆蓋層',
  'draw.boardToWhiteboard': '切換為純白板模式',
  'draw.undo': '復原上一筆',
  'draw.clear': '清除所有筆畫',
  'draw.hideToolbar': '收起工具列（繼續繪圖）',
  'draw.expandToolbar': '展開繪圖工具列',
  'draw.done': '完成',
  'draw.exitTooltip': '結束繪圖模式並返回編輯',
  'draw.scrollPill': '捲動',
  'draw.drawPill': '繪圖',
  'draw.tapToDraw': '點選繼續繪圖',
  'draw.tapToScroll': '點選在不離開繪圖模式下捲動文件',

  // Waiting Room & Banners
  'waiting.closed': '主辦者已刪除此工作階段',
  'waiting.expired': '限時工作階段已到期',
  'waiting.denied': '存取遭到拒絕',
  'waiting.revoked': '存取權限已撤銷',
  'waiting.missingKey': '加密房間',
  'waiting.pending': '等待主辦者核准',
  'waiting.pendingDesc':
    '已送出加入請求。主辦者核准後，房間加密金鑰會透過簽章 ECDH P-256 + HKDF 安全傳送並自動解鎖編輯器。',
  'waiting.sasLabel': '安全驗證碼（請與主辦者核對）',
  'waiting.deniedDesc': '房間主辦者拒絕了你的加入請求。你可以重新申請，或自行建立新的私人房間。',
  'waiting.revokedDesc': '你的存取權限已被撤銷，房間金鑰已輪換，本機暫存資料也已清除。',
  'waiting.missingKeyDesc':
    '此網址未包含加密金鑰（#k=...）或主辦者簽章（#h=...）。請向主辦者索取完整邀請連結，或在下方提出核准申請。',
  'waiting.closedDesc':
    '主辦者已刪除此工作階段。你的編輯器內容、本機修改紀錄、AI 對話紀錄與房間金鑰皆已重設。',
  'waiting.expiredDesc':
    '此房間為限時模式（4 小時），主辦者已離線超過 4 小時，你的本機快取、歷史紀錄、AI 對話與金鑰已自動刪除。',
  'waiting.displayNameLabel': '顯示給主辦者的名稱',
  'waiting.displayNamePlaceholder': '你的名稱',
  'waiting.resend': '更新名稱並重送',
  'waiting.requestApproval': '向主辦者請求加入',
  'waiting.createNewRoom': '建立新房間',
  'waiting.startNewRoom': '開啟新房間',
  'banner.snapshotLoaded': '已載入分享的離線快照。',
  'banner.forkNewRoom': '複製到新房間',
  'banner.dismiss': '關閉',

  // Collaborative Multi-Author Line/Block Attribution
  'author.singleTooltip': '撰寫者：{name}',
  'author.multiTooltip': '最多：{primary}（{percent}%）· 最後編輯：{last}',
  'author.toggleShow': '顯示作者顏色標記',
  'author.toggleHide': '隱藏作者顏色標記',
  'author.popoverTitleSingle': '撰寫者',
  'author.popoverTitleMulti': '撰寫者（{count} 位）',
  'author.badgeMost': '最多',
  'author.badgeLast': '最後編輯',

  // Collapsible Heading Sections & Anchor Links
  'heading.collapse': '摺疊章節',
  'heading.expand': '展開章節',
  'heading.copyLink': '複製並跳轉到此標題連結',
  'heading.linkCopied': '已複製「{title}」標題連結',
  'heading.collapsedBadge': '+{count}',

  // Outline Minimap Viewport & Scrubbing
  'minimap.dragHint': '長按拖曳快速捲動 · 點擊展開大綱',
};

const JA_MESSAGES: Record<TranslationKey, string> = {
  // Header & Workspace
  'header.role.host': 'ホスト',
  'header.role.editor': '編集者',
  'header.role.viewer': '閲覧',
  'header.role.hostTooltip': 'あなたはホストです — 権限管理やセッション削除（全クライアント初期化）ができます',
  'header.role.editorTooltip': '編集者としてこのルームに参加しています',
  'header.role.viewerTooltip': '閲覧専用モードで参加しています',
  'header.run': '実行',
  'header.stop': '停止',
  'header.runTooltip': 'コードを実行（Ctrl/⌘+Enter または :w）',
  'header.gist': 'Gist',
  'header.gistTooltip': 'GitHub Gist の読み込み（?gist-url=...）または公開',
  'header.snapshot': 'スナップショット',
  'header.copied': 'コピー済み',
  'header.snapshotTooltip': 'オフライン圧縮 URL（#s=...）をコピー',
  'header.vim': 'Vim',
  'header.vimTooltip': 'Vim キーバインド切替（:set vim / :set novim）',
  'header.docsTooltip': 'ドキュメント・ガイド',
  'header.languageLabel': '表示言語',
  'header.languageTooltip': '表示言語を切り替え',
  'header.themeToLight': 'ライトテーマに切替',
  'header.themeToDark': 'ダークテーマに切替',
  'header.access.approval': '承認制',
  'header.access.viewLink': '閲覧リンク',
  'header.access.editLink': '編集リンク',
  'header.accessTooltip': 'ルーム権限・保存済みセッション・ショートカット（:help）',
  'header.sidePanel.show': 'サイドパネルを表示（出力・AI・履歴・権限）',
  'header.sidePanel.hide': 'サイドパネルを隠す',
  'header.timed.hostTooltip': '時限モード有効 — ホストがオフラインになって4時間後に閲覧者のローカルコピーを自動削除',
  'header.timed.onlineTooltip': '時限モード（4時間）— ホストがオンラインのためローカルコピーを保持中',
  'header.timed.offlineTooltip': '時限モード — ホストがオフラインです（{remaining}後に自動削除）',

  // Room Switcher
  'room.copyLink': 'ルームリンクをコピー',
  'room.linkCopied': 'リンクをコピーしました',
  'room.newRoom': '新しいルーム',
  'room.searchPlaceholder': '保存済みルームを検索…',
  'room.savedSessions': '保存済みルーム',
  'room.noMatches': '一致するルームがありません。',
  'room.current': '現在',
  'room.switchTooltip': 'ルームを切り替え（{count} 件）',
  'room.copyApprovalTooltip': '署名付き招待リンクをコピー（ホスト承認が必要）',
  'room.copyViewTooltip': '閲覧専用リンクをコピー（リンクを知っている人が閲覧可）',
  'room.copyEditTooltip': '編集可能リンクをコピー（リンクを知っている人が編集可）',
  'room.emptyBuffer': '空のバッファ',
  'room.deleteHostTooltip': 'セッションを削除して全クライアントをリセット',
  'room.removeLocalTooltip': 'ローカル保存一覧から削除',
  'header.renameSelfTooltip': '{name}（あなた — クリックして名前・カラー変更）',
  'profile.displayName': '表示名',
  'profile.color': '代表カラー',
  'profile.customColor': 'カスタムカラー',
  'profile.save': '保存',
  'editor.hideAnnotations': '描画アノテーションを隠す',
  'editor.showAnnotations': '描画アノテーションを表示',
  'editor.placeholderHeading': '見出し…',
  'editor.placeholderBody': '入力を始めるか、左側の + からブロックや GitHub Gist を挿入…',
  'approval.approveEdit': '承認 · 編集可',
  'approval.editShort': '編集',
  'approval.viewOnly': '閲覧のみ',
  'approval.viewShort': '閲覧',
  'approval.deny': '拒否',
  'approval.requestingAccess': '{name} が参加をリクエストしています',
  'approval.moreRequests': '（他 {count} 件）',
  'output.readyToRun': '{language} を実行できます',
  'output.runHint': 'Ctrl+Enter（Vim では :w）で実行',
  'output.clearHint': 'Ctrl+K でコンソールをクリア',
  'banner.sendAndRun': '送信して実行',
  'comments.resolvedList': '解決済み ({count})',

  // Mobile Tabs & Side Panel
  'tabs.doc': 'ドキュメント',
  'tabs.code': 'コード',
  'tabs.output': '出力',
  'tabs.ai': 'AI',
  'tabs.history': '履歴',
  'tabs.access': '権限',
  'tabs.roomAccess': 'ルームと権限',
  'tabs.copyOutput': '出力をコピー',
  'tabs.clearOutput': '出力をクリア（Ctrl/⌘+K または :clear）',
  'tabs.hideSidePanel': 'サイドパネルを隠す',

  // Status Bar
  'status.standard': '標準',
  'status.ready': '準備完了',
  'status.online': '{count} 人オンライン',
  'status.connecting': '接続中',
  'status.offlineLocal': 'オフライン · ローカル',
  'status.tabsSynced': 'タブ · {count} 同期済み',
  'status.localOnly': 'ローカルのみ',
  'status.toggleRnu': '相対行番号を切替（:set rnu!）',
  'status.toggleWrap': '自動折り返しを切替（Alt+Z · :set wrap!）',
  'status.softWrapOn': '自動折り返し：オン',
  'status.softWrapOff': '自動折り返し：オフ',
  'status.lnCol': '{line} 行, {col} 列',

  // Markdown & Code Editor Common
  'editor.doc': 'ドキュメント',
  'editor.source': 'ソース',
  'editor.readOnly': '閲覧専用',
  'editor.words': '{count} 語',
  'editor.lines': '{count} 行',
  'editor.outline': 'アウトライン',
  'editor.outlineShow': 'アウトラインを表示',
  'editor.outlineHide': 'アウトラインを隠す',
  'editor.outlinePin': 'アウトラインを固定表示',
  'editor.outlineEmpty': '見出し（#、##、###）を追加するとアウトラインが表示されます。',
  'editor.lineNumbersShow': 'ブロック行番号を表示',
  'editor.lineNumbersHide': 'ブロック行番号を隠す',
  'editor.draw': '描画',
  'editor.drawing': '描画中',
  'editor.drawTooltip': 'ドキュメント上に描画・ホワイトボード切替',
  'editor.drawCodeTooltip': 'コード上に描画 / ホワイトボード（E2EE Yjs 同期）',
  'editor.softWrapOnTooltip': '自動折り返し：オン（Alt+Z · :set wrap!）',
  'editor.softWrapOffTooltip': '自動折り返し：オフ（Alt+Z · :set wrap!）',
  'editor.undo': '元に戻す（Ctrl/⌘+Z）',
  'editor.redo': 'やり直す（Ctrl/⌘+Shift+Z）',
  'editor.upload': 'ローカルファイルをアップロード（ドラッグ＆ドロップ対応）',
  'editor.download': '{filename} をダウンロード',
  'editor.copyMarkdown': 'Markdown をコピー',
  'editor.copiedMarkdown': 'Markdown をコピーしました',
  'editor.copyCode': 'コードをコピー',
  'editor.dropTitle': 'ファイルをドロップして編集',
  'editor.dropSubtitle': 'JS・TS・Python・Kotlin・Dart・Swift・Markdown・テキスト自動判定（最大 512 KB）',
  'editor.switchToSource': 'Markdown ソースに切替',
  'editor.switchToDoc': 'Markdown ドキュメント表示に切替',

  // Comments
  'comments.title': 'コメント',
  'comments.open': '未解決',
  'comments.done': '解決済み ({count})',
  'comments.show': 'インラインコメントを表示',
  'comments.showWithCount': 'インラインコメントを表示（未解決 {count} 件）',
  'comments.hide': 'インラインコメントを隠す',
  'comments.emptyOpen':
    '段落にホバーして右側のコメントボタンをクリックするか、テキストを選択してコメントを追加してください。',
  'comments.emptyResolved': '解決済みのコメントはまだありません。',
  'comments.addOnBlock': 'コメント追加',
  'comments.addOnBlockTooltip': 'クリックしてこの段落にコメントを追加',
  'comments.addOnSelection': '選択範囲にコメント',
  'comments.addOnSelectionTooltip': '選択した範囲にコメントを追加',
  'comments.newTitle': '新規コメント',
  'comments.scopeSelection': '選択範囲',
  'comments.scopeBlock': '段落',
  'comments.placeholder': 'コメントを入力…',
  'comments.post': '投稿',
  'comments.cancel': 'キャンセル',
  'comments.replyPlaceholder': '返信…',
  'comments.sendReply': '返信を送信',
  'comments.resolve': '解決済みにする',
  'comments.reopen': 'スレッドを再開',
  'comments.delete': 'スレッドを削除',
  'comments.time.justNow': 'たった今',
  'comments.time.minutesAgo': '{count}分前',
  'comments.time.hoursAgo': '{count}時間前',
  'comments.time.daysAgo': '{count}日前',

  // Bubble & Gutter Menu
  'format.bold': '太字',
  'format.italic': '斜体',
  'format.strike': '取り消し線',
  'format.code': 'インラインコード',
  'format.heading1': '見出し 1',
  'format.heading2': '見出し 2',
  'format.heading3': '見出し 3',
  'format.quote': '引用',
  'format.link': 'リンク',
  'format.set': '設定',
  'format.embed': '埋め込む',
  'format.bulletList': '箇条書き',
  'format.numberedList': '番号付きリスト',
  'format.checklist': 'チェックリスト',
  'format.codeBlock': 'コードブロック',
  'format.divider': '区切り線',
  'format.imageUrl': '画像 URL',
  'format.embedGist': 'GitHub Gist を埋め込む',
  'format.insertBlock': 'ブロックまたは GitHub Gist を挿入',
  'format.closeInsertMenu': '挿入メニューを閉じる',

  // Drawing Toolbar
  'draw.pan': 'スクロール / 移動（1本指スクロール）',
  'draw.pen': 'ペン',
  'draw.highlighter': '蛍光ペン',
  'draw.arrow': '矢印',
  'draw.rect': '四角形',
  'draw.eraser': '消しゴム（クリックまたはドラッグで消去）',
  'draw.board': 'ボード',
  'draw.boardToOverlay': '透明オーバーレイに切替',
  'draw.boardToWhiteboard': 'ホワイトボードに切替',
  'draw.undo': '直前の線を元に戻す',
  'draw.clear': 'すべての描画を消去',
  'draw.hideToolbar': 'ツールバーを隠す（描画を継続）',
  'draw.expandToolbar': '描画ツールバーを展開',
  'draw.done': '完了',
  'draw.exitTooltip': '描画モードを終了して編集に戻る',
  'draw.scrollPill': 'スクロール',
  'draw.drawPill': '描画',
  'draw.tapToDraw': 'タップして描画を再開',
  'draw.tapToScroll': '描画モードのままスクロール',

  // Waiting Room & Banners
  'waiting.closed': 'ホストがセッションを削除しました',
  'waiting.expired': '時限セッションの期限切れ',
  'waiting.denied': 'アクセスが拒否されました',
  'waiting.revoked': 'アクセス権が取り消されました',
  'waiting.missingKey': '暗号化ルーム',
  'waiting.pending': 'ホストの承認待ち',
  'waiting.pendingDesc':
    '参加リクエストを送信しました。ホストが承認すると、署名付き ECDH P-256 + HKDF で暗号化キーが安全に共有され、エディタが自動的に開きます。',
  'waiting.sasLabel': '確認コード（ホストと照合してください）',
  'waiting.deniedDesc': 'ホストが参加リクエストを拒否しました。再申請するか、新しいプライベートルームを作成できます。',
  'waiting.revokedDesc': 'このルームへのアクセス権が取り消され、暗号化キーが更新されました。ローカルデータも消去されました。',
  'waiting.missingKeyDesc':
    'この URL には暗号化キー（#k=...）またはホスト署名（#h=...）が含まれていません。ホストから完全な招待リンクを受け取るか、下から承認を申請してください。',
  'waiting.closedDesc':
    'ホストがこのセッションを削除しました。エディタ内容・履歴・AI チャット履歴・ルームキーはリセットされました。',
  'waiting.expiredDesc':
    'このルームは時限モード（4時間）で、ホストが4時間以上オフラインのためローカルキャッシュと履歴が自動削除されました。',
  'waiting.displayNameLabel': 'ホストに表示される名前',
  'waiting.displayNamePlaceholder': 'あなたの名前',
  'waiting.resend': '名前を更新して再送信',
  'waiting.requestApproval': 'ホストに承認を申請',
  'waiting.createNewRoom': '新しいルームを作成',
  'waiting.startNewRoom': '新しいルームを開始',
  'banner.snapshotLoaded': '共有されたオフラインスナップショットを読み込みました。',
  'banner.forkNewRoom': '新ルームに複製',
  'banner.dismiss': '閉じる',

  // Collaborative Multi-Author Line/Block Attribution
  'author.singleTooltip': '編集者：{name}',
  'author.multiTooltip': '最多：{primary}（{percent}%）· 最終編集：{last}',
  'author.toggleShow': '編集者カラーバーを表示',
  'author.toggleHide': '編集者カラーバーを隠す',
  'author.popoverTitleSingle': '編集者',
  'author.popoverTitleMulti': '編集者（{count} 人）',
  'author.badgeMost': '最多',
  'author.badgeLast': '最終',

  // Collapsible Heading Sections & Anchor Links
  'heading.collapse': 'セクションを折りたたむ',
  'heading.expand': 'セクションを展開',
  'heading.copyLink': '見出しリンクをコピーして移動',
  'heading.linkCopied': '「{title}」の見出しリンクをコピーしました',
  'heading.collapsedBadge': '+{count}',

  // Outline Minimap Viewport & Scrubbing
  'minimap.dragHint': '長押しドラッグでスクロール · クリックでアウトライン表示',
};

export const MESSAGES: Record<AppLocale, Record<TranslationKey, string>> = {
  en: EN_MESSAGES,
  'zh-TW': ZH_TW_MESSAGES,
  ja: JA_MESSAGES,
};

export function translate(
  locale: AppLocale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const template = MESSAGES[locale]?.[key] ?? EN_MESSAGES[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}
