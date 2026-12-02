export type DocsLocale = 'en' | 'zh-TW';

export interface DocsSectionMeta {
  id: string;
  label: string;
}

export interface FeatureCardItem {
  title: string;
  desc: string;
  badge: string;
}

export interface RuntimeRow {
  lang: string;
  file: string;
  mode: string;
  locality: 'local' | 'external';
  engine: string;
  leavesBrowser: string;
}

export interface NetworkingComparisonRow {
  aspect: string;
  ghPages: string;
  conclaveWebRtc: string;
  codingPagesMqtt: string;
}

export interface DocsCopy {
  nav: {
    brandSub: string;
    launchPad: string;
    github: string;
    onThisPage: string;
  };
  sections: DocsSectionMeta[];
  hero: {
    eyebrow: string;
    title: string;
    subtitle: string;
    primaryCta: string;
    secondaryCta: string;
    pills: string[];
  };
  features: {
    heading: string;
    items: FeatureCardItem[];
  };
  p2p: {
    heading: string;
    intro: string;
    whyBrokerTitle: string;
    whyBrokerPoints: string[];
    conclaveTitle: string;
    conclaveBody: string;
    tableHeaders: [string, string, string, string];
    rows: NetworkingComparisonRow[];
    diagramTitle: string;
    diagram: string;
    callout: string;
  };
  drawing: {
    heading: string;
    intro: string;
    points: Array<{ title: string; body: string }>;
  };
  security: {
    heading: string;
    intro: string;
    layers: Array<{ title: string; body: string }>;
    boundariesTitle: string;
    boundaries: string[];
  };
  runtimes: {
    heading: string;
    intro: string;
    headers: [string, string, string, string, string];
    rows: RuntimeRow[];
    note: string;
  };
  history: {
    heading: string;
    intro: string;
    items: Array<{ title: string; body: string }>;
  };
  shortcuts: {
    heading: string;
    intro: string;
    globalTitle: string;
    globalRows: Array<{ keys: string; desc: string }>;
    vimTitle: string;
    vimRows: Array<{ cmd: string; desc: string }>;
  };
  footer: {
    text: string;
    repoLink: string;
  };
}

export const DOCS_CONTENT: Record<DocsLocale, DocsCopy> = {
  en: {
    nav: {
      brandSub: 'Guide & Docs',
      launchPad: 'Open Coding Pad',
      github: 'GitHub',
      onThisPage: 'Contents',
    },
    sections: [
      { id: 'overview', label: 'Overview' },
      { id: 'p2p-architecture', label: 'Serverless P2P & Brokers' },
      { id: 'drawing', label: 'Draw Over Code & Board' },
      { id: 'privacy-security', label: 'Privacy & Sandboxes' },
      { id: 'runtimes', label: 'Local vs External Runtimes' },
      { id: 'history-sessions', label: 'History & Sessions' },
      { id: 'shortcuts', label: 'Shortcuts & Vim Ex' },
    ],
    hero: {
      eyebrow: 'Static GitHub Pages · Zero Custom Backend',
      title: 'Collaborative coding pad with E2EE, Draw Over Code & browser sandboxes',
      subtitle:
        'Open a URL and pair-program immediately. Built on Yjs CRDT, ECDSA-signed Host Approval, opaque-origin code sandboxes, Git-like edit history, IndexedDB sessions, and scroll-anchored whiteboard annotations.',
      primaryCta: 'Launch Live Coding Pad',
      secondaryCta: 'Read P2P Architecture',
      pills: [
        'AES-256-GCM + ECDSA',
        'Draw Over Code (Yjs)',
        '5 Language Runtimes',
        'Git-like Diff & Restore',
        'IndexedDB Sessions',
      ],
    },
    features: {
      heading: 'What is included',
      items: [
        {
          title: 'Signed Host Approval (Default)',
          badge: 'E2EE + SAS',
          desc: 'New rooms keep the 256-bit AES-GCM key off the URL, pin the host ECDSA fingerprint in #h=, display a 6-char SAS code, and wrap keys via ECDH P-256 + HKDF.',
        },
        {
          title: 'Draw Over Code & Whiteboard',
          badge: 'Yjs CRDT',
          desc: 'Inspired by PyTogether: sketch arrows, highlights, boxes, or freehand notes anchored directly to scrolling code lines, or flip to a solid dot-grid whiteboard.',
        },
        {
          title: 'Opaque-Origin Code Sandboxes',
          badge: 'Local First',
          desc: 'JavaScript, TypeScript, Python (Pyodide Wasm), and Dart run inside sandboxed iframes without allow-same-origin, blocking access to IndexedDB and keys.',
        },
        {
          title: 'Shared Live Console Output',
          badge: 'Synced',
          desc: 'Every participant sees console logs, execution status, duration, and who triggered Run in real time. View-only guests execute locally without overwriting room logs.',
        },
        {
          title: 'Undo/Redo & Git-Like Edit History',
          badge: 'Diff & Restore',
          desc: 'Toolbar & keyboard Undo/Redo plus automatic IndexedDB revisions after 3s idle, pre-run snapshots, manual checkpoints, unified line diffs, and one-click restore.',
        },
        {
          title: 'IndexedDB Saved Sessions & Snapshots',
          badge: 'Offline Ready',
          desc: 'Browse, switch, rename, or wipe past coding sessions stored locally in IndexedDB, or export any buffer as a self-contained #s= offline URL snapshot.',
        },
      ],
    },
    p2p: {
      heading: 'How Serverless Sync Works on GitHub Pages (vs Conclave / WebRTC)',
      intro:
        'GitHub Pages is a pure static file host (HTTP GET only). It cannot accept WebSocket connections, hold room state, or introduce two browsers behind home/office NAT routers. Every serverless web collaboration tool therefore needs a publicly reachable rendezvous layer.',
      whyBrokerTitle: 'Why a public broker or signaling endpoint is unavoidable on static hosting',
      whyBrokerPoints: [
        'Two browsers behind residential or corporate NATs cannot directly dial each other without first exchanging network addresses (or relaying packets) through a host with a public IP & port.',
        'GitHub Pages only serves immutable static assets from CDN edge nodes—it exposes zero server-side sockets or message queues.',
        'Therefore, all static-hosted collaborative editors rely on an external rendezvous service: either a WebRTC Signaling Server (+ STUN / TURN) or a public WebSocket pub/sub broker.',
      ],
      conclaveTitle: 'How Conclave (WebRTC + PeerJS) compares to coding-pages (E2EE MQTT-over-WSS)',
      conclaveBody:
        'Projects like Conclave use PeerJS + WebRTC DataChannels: PeerJS still connects to a public Signaling Server (and STUN servers) to exchange SDP offers and ICE candidates. Once connected, edits travel directly peer-to-peer—which works well on open home networks, but frequently stalls at ice=checking behind symmetric NATs, VPNs, or corporate firewalls unless you also operate a public TURN relay server. coding-pages takes a pragmatic zero-ops path: Yjs CRDT updates are encrypted end-to-end with AES-256-GCM + AAD in the browser and published over standard TLS WebSockets (wss://broker.emqx.io:8084/mqtt with failover to wss://test.mosquitto.org:8081/mqtt) on SHA-256 opaque hashed topics—achieving near-100% firewall traversal while keeping public brokers cryptographically blind.',
      tableHeaders: ['Capability', 'GitHub Pages Alone', 'WebRTC + PeerJS (Conclave)', 'E2EE MQTT-over-WSS (coding-pages)'],
      rows: [
        {
          aspect: 'Needs public IP / server?',
          ghPages: 'Cannot exchange messages at all',
          conclaveWebRtc: 'Yes — Signaling Server + STUN (and TURN for strict NAT)',
          codingPagesMqtt: 'Yes — Public WSS MQTT brokers (auto-failover)',
        },
        {
          aspect: 'Corporate firewall / VPN / 4G NAT',
          ghPages: 'N/A',
          conclaveWebRtc: 'Can stall at ICE checking without TURN relay',
          codingPagesMqtt: 'Connects reliably over standard TLS WebSocket',
        },
        {
          aspect: 'What the third-party relay sees',
          ghPages: 'N/A',
          conclaveWebRtc: 'Signaling metadata (IPs, Peer IDs); DTLS between peers',
          codingPagesMqtt: 'Only opaque SHA-256 topic + AES-256-GCM ciphertext',
        },
        {
          aspect: 'Same-browser & offline support',
          ghPages: 'Static page only',
          conclaveWebRtc: 'Requires peer online for handshake',
          codingPagesMqtt: 'BroadcastChannel + IndexedDB + #s= offline snapshots',
        },
      ],
      diagramTitle: 'Zero-Backend Encrypted Sync Topology',
      diagram: `Browser A (Host)                                    Browser B (Approved Guest)
┌──────────────────────────────────┐               ┌──────────────────────────────────┐
│ Y.Doc (code, output, drawings)   │               │ Y.Doc (code, output, drawings)   │
│  ├─ AES-256-GCM + AAD (roomId)   │               │  ├─ AES-256-GCM + AAD (roomId)   │
│  ├─ BroadcastChannel (same-tab)  │               │  ├─ BroadcastChannel (same-tab)  │
│  └─ IndexedDB (offline & history)│               │  └─ IndexedDB (offline & history)│
└────────────────┬─────────────────┘               └─────────────────┬────────────────┘
                 │  WSS Binary (Ciphertext Only)                     │
                 │  Topic: coding-pages/v1/t/<sha256(room+secret)>   │
                 ▼                                                   ▼
       ┌───────────────────────────────────────────────────────────────────────┐
       │ Public MQTT-over-WSS Relay (emqx.io ⇄ mosquitto.org failover)        │
       │ Cannot decrypt content · Cannot enumerate room IDs · Cannot forge key │
       └───────────────────────────────────────────────────────────────────────┘`,
      callout:
        'Same-browser tabs sync directly via BroadcastChannel with zero network traffic, and offline #s= snapshots require no broker at all.',
    },
    drawing: {
      heading: 'Collaborative Draw Over Code & Whiteboard',
      intro:
        'Inspired by PyTogether, coding-pages lets you annotate code directly inside the editor or toggle a clean dot-grid whiteboard—100% serverless and encrypted with the room key.',
      points: [
        {
          title: 'Scroll-Anchored Over Code',
          body: 'Click Draw in the editor header to sketch with Pen, Highlighter, Arrow, Box, or Eraser directly over your code. Strokes are stored in scroll-relative coordinates so they stay aligned with the exact lines when scrolling.',
        },
        {
          title: 'One-Click Whiteboard Mode',
          body: 'Toggle Board inside the drawing bar to switch between transparent Draw Over Code and a solid dot-grid Primer whiteboard for system diagrams or algorithm traces.',
        },
        {
          title: 'Serverless CRDT Sync & Privacy',
          body: 'All strokes live inside Y.Doc (yDrawings), sync across peers via AES-256-GCM encrypted Yjs updates, persist in IndexedDB, and respect View-only permissions (viewers can show/hide annotations without drawing).',
        },
      ],
    },
    security: {
      heading: 'Privacy, Signed Host Approval & Sandbox Isolation',
      intro:
        'Every cryptographic primitive uses the browser Web Crypto API with zero custom backend servers.',
      layers: [
        {
          title: 'ECDSA P-256 Host Signatures + #h= Pinning',
          body: 'Approval invites pin the host public key fingerprint in #h= (never sent over HTTP). Guests verify ECDSA signatures, fingerprint match, and monotonic sequence numbers before accepting any approve, role-update, rekey, or revoke message.',
        },
        {
          title: '6-Character SAS Verification Code',
          body: 'Both the Waiting Room and the Host approval banner display SHA-256(hostFp || guestPub || roomId) formatted as XXX-XXX so you can verify out-of-band that no active MITM replaced public keys.',
        },
        {
          title: 'ECDH P-256 + HKDF-SHA-256 Key Wrapping & Revoke Purge',
          body: 'Approved guests receive the room key wrapped exclusively for their ephemeral ECDH key. Revoking a guest rotates both the AES-256-GCM key and opaque MQTT topic, and immediately wipes cached plaintext from the revoked guest’s IndexedDB.',
        },
        {
          title: 'Opaque-Origin Execution Sandboxes & CSP',
          body: 'JS, TS, Python (Pyodide), and Dart run inside <iframe sandbox="allow-scripts"> without allow-same-origin, paired with strict inner CSPs (connect-src none for JS/TS/Dart), execution timeouts, and sanitized remote awareness styles.',
        },
      ],
      boundariesTitle: 'Honest security boundaries',
      boundaries: [
        'View-only mode is enforced at the client editor layer for cooperative sessions; revoking a member cryptographically rotates the room key so they cannot read future edits.',
        'Clicking Run on Kotlin or Dart sends code over HTTPS to JetBrains (api.kotlinlang.org) or Google DartPad (stable.api.dartpad.dev). If a peer switches the room to Kotlin/Dart remotely, coding-pages prompts once before sending.',
        'GitHub Pages repositories under <user>.github.io share one browser origin (IndexedDB/localStorage). Use a dedicated custom domain if you host unrelated untrusted apps on the same account.',
      ],
    },
    runtimes: {
      heading: 'Local Browser Sandboxes vs External Compiler APIs',
      intro:
        'The language picker and Output header explicitly label whether execution stays 100% inside your browser or calls a public compiler endpoint.',
      headers: ['Language', 'Mode', 'Compiler / Sandbox', 'Leaves Browser on Run?', 'Offline?'],
      rows: [
        {
          lang: 'JavaScript',
          file: 'main.js',
          mode: 'Local Sandbox',
          locality: 'local',
          engine: 'Native JS engine in fresh opaque <iframe sandbox="allow-scripts"> (CSP connect-src none, 15s timeout)',
          leavesBrowser: 'No — 100% local',
        },
        {
          lang: 'TypeScript',
          file: 'main.ts',
          mode: 'Local Sandbox',
          locality: 'local',
          engine: 'Bundled Sucrase transpiler + opaque <iframe sandbox="allow-scripts"> (15s timeout)',
          leavesBrowser: 'No — 100% local',
        },
        {
          lang: 'Python',
          file: 'main.py',
          mode: 'Local Wasm',
          locality: 'local',
          engine: 'Pyodide v0.29.5 (CPython Wasm) in opaque <iframe sandbox="allow-scripts"> (60s timeout)',
          leavesBrowser: 'No — 100% local',
        },
        {
          lang: 'Kotlin',
          file: 'Main.kt',
          mode: 'External API',
          locality: 'external',
          engine: 'JetBrains public compiler server (api.kotlinlang.org)',
          leavesBrowser: 'Yes — HTTPS on Run',
        },
        {
          lang: 'Dart',
          file: 'main.dart',
          mode: 'External API + Sandbox',
          locality: 'external',
          engine: 'Google DartPad DDC (stable.api.dartpad.dev) → opaque <iframe sandbox="allow-scripts"> hotRestart()',
          leavesBrowser: 'Yes — HTTPS compile on Run',
        },
      ],
      note: 'Editing, drawing, and room collaboration remain AES-256-GCM end-to-end encrypted for all 5 languages.',
    },
    history: {
      heading: 'Undo/Redo, Git-Like Edit History & IndexedDB Sessions',
      intro:
        'Never lose a working experiment—coding-pages combines instant CRDT Undo/Redo with local Git-style version history and a multi-room session library.',
      items: [
        {
          title: 'Visible Undo / Redo (Y.UndoManager)',
          body: 'Use Ctrl/⌘+Z and Ctrl/⌘+Shift+Z (or the Undo/Redo icons in the editor header) to undo and redo your own edits cleanly even during live collaboration.',
        },
        {
          title: 'Idle Auto-Records, Diff Compare & Restore',
          body: 'Pause typing for 3 seconds (or click Run / Checkpoint) to save an immutable revision with a 7-char hash and +N -M diffstat in the History tab. Compare any revision against its parent or the current buffer, and restore in one click.',
        },
        {
          title: 'Saved Sessions in IndexedDB',
          body: 'Open Room & Access → Saved Sessions to see every room you created or joined, preview its code, switch back in one click, rename titles, delete individual rooms, or wipe all local data & keys.',
        },
      ],
    },
    shortcuts: {
      heading: 'Global Shortcuts & Optional Vim Ex Commands',
      intro:
        'Standard keybindings are active by default (STANDARD). Toggle the Vim button anytime to enable modal editing and Ex commands.',
      globalTitle: 'Global Shortcuts',
      globalRows: [
        { keys: 'Ctrl / ⌘ + Enter', desc: 'Run current buffer (works anywhere, including View-only)' },
        { keys: 'Ctrl / ⌘ + K', desc: 'Clear console output' },
        { keys: 'Ctrl / ⌘ + Z', desc: 'Undo edit' },
        { keys: 'Ctrl / ⌘ + Shift + Z', desc: 'Redo edit (also Ctrl+Y)' },
      ],
      vimTitle: 'Vim Ex Commands (when Vim mode is ON)',
      vimRows: [
        { cmd: 'u  /  Ctrl+r', desc: 'Undo / redo via Y.UndoManager (also :u, :undo, :red, :redo)' },
        { cmd: ':w  /  :run', desc: 'Execute current buffer' },
        { cmd: ':clear  /  :cl', desc: 'Clear console output' },
        { cmd: ':lang js|ts|py|kt|dart', desc: 'Switch runtime language (synced across room)' },
        { cmd: ':set nu|nonu|rnu|nornu', desc: 'Configure absolute or relative line numbers' },
        { cmd: ':set wrap|nowrap|ts=4|bg=light|dark', desc: 'Toggle wrap, tab width, or Primer theme' },
        { cmd: ':share  /  :help', desc: 'Copy offline #s= snapshot or open Room & Access tab' },
      ],
    },
    footer: {
      text: 'MIT Licensed · Deployed statically on GitHub Pages.',
      repoLink: 'View source on GitHub',
    },
  },

  'zh-TW': {
    nav: {
      brandSub: '介紹與文件',
      launchPad: '開啟線上編輯器',
      github: 'GitHub',
      onThisPage: '目錄導覽',
    },
    sections: [
      { id: 'overview', label: '產品總覽' },
      { id: 'p2p-architecture', label: '無後端通訊與 Broker 原理' },
      { id: 'drawing', label: '即時程式碼繪圖與白板' },
      { id: 'privacy-security', label: '隱私加密與沙盒隔離' },
      { id: 'runtimes', label: '本地沙盒 vs 外部編譯器' },
      { id: 'history-sessions', label: '編輯歷史與 Sessions' },
      { id: 'shortcuts', label: '快捷鍵與 Vim 指令' },
    ],
    hero: {
      eyebrow: '純靜態 GitHub Pages · 零自建後端伺服器',
      title: '端對端加密的即時協作程式編輯器、程式碼繪圖白板與瀏覽器沙盒',
      subtitle:
        '開啟連結就能立即結對編程與線上面試。整合 Yjs CRDT 即時同步、ECDSA 簽章房主核准、不透明來源沙盒執行、類 Git 編輯歷史比對還原、IndexedDB 歷史工作階段，以及隨捲動對齊的程式碼繪圖標註功能。',
      primaryCta: '立即開啟協作編輯器',
      secondaryCta: '了解無後端 P2P 通訊原理',
      pills: [
        'AES-256-GCM + ECDSA 簽章',
        '程式碼覆蓋繪圖 / 白板',
        '5 種程式語言執行環境',
        '類 Git Diff 比對與還原',
        'IndexedDB 記憶工作階段',
      ],
    },
    features: {
      heading: '核心功能一覽',
      items: [
        {
          title: '預設房主簽章核准（Waiting Room）',
          badge: 'E2EE + SAS',
          desc: '新房間預設不將 256-bit AES 金鑰放進網址，改以 #h= 釘選房主 ECDSA 公鑰指紋並顯示 6 碼 SAS 驗證碼，核准後再以 ECDH P-256 + HKDF 交付金鑰。',
        },
        {
          title: '程式碼覆蓋繪圖與白板（Draw Over Code）',
          badge: 'Yjs CRDT',
          desc: '類似 PyTogether：直接在程式碼上方畫筆、螢光筆、箭頭、方框標註並隨程式碼捲動對齊，也可一鍵切換成純淨格點白板畫架構圖。',
        },
        {
          title: '不透明來源瀏覽器沙盒',
          badge: '本地優先',
          desc: 'JS、TS、Python (Pyodide Wasm) 與 Dart 皆在無 allow-same-origin 的 <iframe sandbox="allow-scripts"> 中執行，徹底隔離宿主 IndexedDB 與金鑰。',
        },
        {
          title: '多人共用即時執行輸出',
          badge: '即時同步',
          desc: '房間內所有人即時共享 Console 輸出、執行狀態、耗時與執行者標記；唯讀訪客則僅於本地執行，不覆寫房間輸出。',
        },
        {
          title: 'Undo/Redo 與類 Git 編輯歷史',
          badge: 'Diff 比對還原',
          desc: '內建 Undo/Redo 與 3 秒閒置自動版本紀錄、執行前快照與手動 Checkpoint，支援 GitHub 風格統一 Diff 比對與一鍵還原。',
        },
        {
          title: 'IndexedDB 歷史 Sessions 與離線快照',
          badge: '離線可用',
          desc: '自動記憶曾開啟或建立的房間於 IndexedDB，可快速切換、重新命名、個別刪除或一鍵清空全部本地資料，亦支援 #s= 離線壓縮快照連結。',
        },
      ],
    },
    p2p: {
      heading: '為什麼 GitHub Pages 需要第三方 Broker？與 Conclave (WebRTC) 的比較',
      intro:
        '你的直覺完全正確：GitHub Pages 本身只是純靜態檔案伺服器（僅提供 HTTP GET 下載 HTML/JS/CSS），完全無法開啟 WebSocket、保存連線或作為兩端瀏覽器交換資訊的窗口。任何部署在靜態網頁上的多人協作工具，都必須仰賴至少一個具備公網 IP/Port 的中介窗口。',
      whyBrokerTitle: '為何純靜態網站無法憑空讓兩台瀏覽器連線？',
      whyBrokerPoints: [
        '一般使用者的瀏覽器都位於家用路由器、公司防火牆或 4G/5G NAT 後方，沒有固定公網 IP/Port，彼此無法直接主動撥號建立連線。',
        'GitHub Pages 只提供靜態檔案 CDN 分發，沒有後端程式與雙向訊息轉發能力。',
        '因此無論走 WebRTC 或 WebSocket 路線，都至少需要一個位於公網的「會合點（Rendezvous）」來交換連線資訊或轉發加密封包。',
      ],
      conclaveTitle: 'Conclave（WebRTC + PeerJS）與 coding-pages（E2EE MQTT-over-WSS）的取捨',
      conclaveBody:
        '像 Conclave 使用 PeerJS + WebRTC DataChannel：在建立點對點直連前，依然需要透過具備公網 IP 的 Signaling Server（PeerJS Server）與 STUN Server 來交換 SDP 與 ICE 資訊。連線建立後資料確實直接 P2P 傳輸，但在公司防火牆、VPN、Symmetric NAT 或行動網路下，只靠 STUN 常會卡在 ice=checking，若要穩定穿透仍必須架設或租用公網 TURN 中繼伺服器。因此 coding-pages 採取零維運且高穿透的務實架構：所有 Yjs CRDT 更新在離開瀏覽器前先以 AES-256-GCM + AAD 端對端加密，並使用 SHA-256 雜湊的不透明 Topic 透過標準 TLS WebSocket 走公開 MQTT Broker（emqx.io 搭配 mosquitto.org 自動備援），幾乎在任何網路環境都能秒連，同時確保第三方 Broker 只能看到無法解密的亂碼封包。',
      tableHeaders: ['比較項目', '單靠 GitHub Pages', 'WebRTC + PeerJS（如 Conclave）', 'E2EE MQTT-over-WSS（coding-pages）'],
      rows: [
        {
          aspect: '是否需要公網伺服器窗口？',
          ghPages: '無法交換任何即時資訊',
          conclaveWebRtc: '需要 — Signaling Server + STUN（嚴格 NAT 還需 TURN）',
          codingPagesMqtt: '需要 — 公開 WSS MQTT Broker（雙節點自動切換）',
        },
        {
          aspect: '公司防火牆 / VPN / 行動網路穿透率',
          ghPages: '不適用',
          conclaveWebRtc: '無 TURN 時容易卡在 ICE checking',
          codingPagesMqtt: '標準 TLS WebSocket，幾乎 100% 秒連',
        },
        {
          aspect: '第三方節點看得到什麼？',
          ghPages: '不適用',
          conclaveWebRtc: 'Signaling 階段的 IP / Peer ID；通道本身採 DTLS',
          codingPagesMqtt: '僅見雜湊後的不透明 Topic 與 AES-256-GCM 密文',
        },
        {
          aspect: '同瀏覽器多分頁與離線支援',
          ghPages: '僅能載入靜態頁',
          conclaveWebRtc: '需對方在線完成握手',
          codingPagesMqtt: 'BroadcastChannel 零延遲同步 + IndexedDB + #s= 離線快照',
        },
      ],
      diagramTitle: '零自建後端端對端加密同步架構',
      diagram: `瀏覽器 A（房主）                                    瀏覽器 B（已核准訪客）
┌──────────────────────────────────┐               ┌──────────────────────────────────┐
│ Y.Doc（程式碼、輸出、繪圖塗鴉）  │               │ Y.Doc（程式碼、輸出、繪圖塗鴉）  │
│  ├─ AES-256-GCM + AAD (roomId)   │               │  ├─ AES-256-GCM + AAD (roomId)   │
│  ├─ BroadcastChannel（同瀏覽器） │               │  ├─ BroadcastChannel（同瀏覽器） │
│  └─ IndexedDB（離線與編輯歷史）  │               │  └─ IndexedDB（離線與編輯歷史）  │
└────────────────┬─────────────────┘               └─────────────────┬────────────────┘
                 │  WSS 二進位加密封包（僅傳密文）                    │
                 │  Topic: coding-pages/v1/t/<sha256(room+secret)>   │
                 ▼                                                   ▼
       ┌───────────────────────────────────────────────────────────────────────┐
       │ 公開 MQTT-over-WSS 中繼（emqx.io ⇄ mosquitto.org 自動備援）          │
       │ 無法解密內容 · 無法枚舉房間名稱 · 無法偽造房主簽章                    │
       └───────────────────────────────────────────────────────────────────────┘`,
      callout:
        '補充：同一台電腦的不同分頁透過 BroadcastChannel 直接互通完全不經網路；而 #s= 離線快照則是將程式碼壓縮編碼於網址列，完全不依賴任何外部 Broker。',
    },
    drawing: {
      heading: '即時程式碼繪圖與白板（Draw Over Code & Whiteboard）',
      intro:
        '參考 PyTogether 的教學與結對編程體驗，內建純前端、無後端的即時繪圖層，並直接復用房間的端對端加密 Yjs CRDT 同步。',
      points: [
        {
          title: '隨程式碼捲動對齊的覆蓋標註',
          body: '點擊編輯器右上角的 Draw 按鈕，即可使用畫筆（Pen）、螢光筆（Highlighter）、箭頭（Arrow）、方框（Box）與橡皮擦（Eraser）直接在程式碼上標註。筆畫座標與編輯器捲動位置連動，捲動程式碼時標註仍會準確跟隨對應行數。',
        },
        {
          title: '一鍵切換純淨白板模式',
          body: '在繪圖工具列點選 Board，即可在「透明程式碼覆蓋標註」與「純淨格點白板」之間即時切換，方便講解資料結構、流程圖或系統架構。',
        },
        {
          title: '純無後端 CRDT 同步與權限控管',
          body: '所有筆畫存入同一個 Y.Doc（yDrawings），透過 AES-256-GCM 加密同步給房間所有成員並保存在 IndexedDB；唯讀訪客可自由顯示或隱藏標註，不會誤改畫布。',
        },
      ],
    },
    security: {
      heading: '隱私保護、簽章核准機制與沙盒隔離',
      intro: '所有密碼學運算皆由瀏覽器原生 Web Crypto API 執行，不依賴任何後端驗證伺服器。',
      layers: [
        {
          title: 'ECDSA P-256 房主簽章 + #h= 公鑰釘選',
          body: '核准模式邀請連結會將房主公鑰指紋釘選在 #h= 片段中（不會傳送給伺服器）。訪客收到任何 approve、role-update、rekey 或 revoke 指令前，必先驗證公鑰指紋、ECDSA 簽章與單調序號。',
        },
        {
          title: '6 碼 SAS 安全驗證碼',
          body: '等候室與房主核准橫幅會同時顯示由雙方公鑰與房間 ID 雜湊出的 6 碼 SAS（例如 5A4-3LR），透過語音或訊息核對即可杜絕中間人竄改。',
        },
        {
          title: 'ECDH + HKDF 金鑰封裝與撤銷自動清倉',
          body: '核准後房間金鑰會以 ECDH P-256 + HKDF-SHA-256 僅加密給該訪客；撤銷權限時房主會立即輪換房間金鑰與不透明 MQTT 主題，而被撤銷的訪客端也會自動清空該房間在本地 IndexedDB 的快取明文。',
        },
        {
          title: '不透明來源沙盒與嚴格 CSP',
          body: 'JS、TS、Python 與 Dart 皆在無 allow-same-origin 的 <iframe sandbox="allow-scripts"> 與獨立 MessageChannel 執行（JS/TS/Dart 內層 CSP 並封鎖 connect-src none），搭配逾時強制中止與 Awareness CSS 過濾。',
        },
      ],
      boundariesTitle: '誠實揭露的安全邊界',
      boundaries: [
        'View-only（唯讀）角色是在前端編輯器層進行協作限制；若需徹底收回權限，請點擊 Revoke 輪換房間加密金鑰，使對方無法解密後續任何更新。',
        '點擊執行 Kotlin 或 Dart 時，程式碼會透過 HTTPS 送至 JetBrains（api.kotlinlang.org）或 Google DartPad（stable.api.dartpad.dev）公開編譯 API。若同房他人切換至外部編譯語言，系統在送出前會先跳出一次確認提示。',
        '部署於同一個 <user>.github.io 帳號下的所有專案共用瀏覽器 Origin（localStorage/IndexedDB）；若該帳號下有其他不可信靜態網站，建議改用獨立自訂網域。',
      ],
    },
    runtimes: {
      heading: '本地瀏覽器沙盒 vs 外部編譯器 API',
      intro: '介面上的語言選單與 Output 標頭皆清楚標示各語言是在本地瀏覽器執行，還是透過外部公開編譯器 API。',
      headers: ['程式語言', '執行模式', '編譯器 / 沙盒引擎', '按下 Run 會離開瀏覽器嗎？', '離線可用？'],
      rows: [
        {
          lang: 'JavaScript',
          file: 'main.js',
          mode: '本地沙盒',
          locality: 'local',
          engine: '瀏覽器原生 JS 引擎 + 獨立不透明 <iframe sandbox="allow-scripts">（封鎖網路、15 秒逾時）',
          leavesBrowser: '不會 — 100% 本地執行',
        },
        {
          lang: 'TypeScript',
          file: 'main.ts',
          mode: '本地沙盒',
          locality: 'local',
          engine: '內建 Sucrase 轉譯 + 獨立不透明 <iframe sandbox="allow-scripts">（15 秒逾時）',
          leavesBrowser: '不會 — 100% 本地執行',
        },
        {
          lang: 'Python',
          file: 'main.py',
          mode: '本地 Wasm',
          locality: 'local',
          engine: 'Pyodide v0.29.5 (CPython Wasm) + 不透明 <iframe sandbox="allow-scripts">（60 秒逾時）',
          leavesBrowser: '不會 — 100% 本地執行',
        },
        {
          lang: 'Kotlin',
          file: 'Main.kt',
          mode: '外部 API',
          locality: 'external',
          engine: 'JetBrains 公開編譯伺服器（api.kotlinlang.org）',
          leavesBrowser: '會 — 執行時經 HTTPS 送出',
        },
        {
          lang: 'Dart',
          file: 'main.dart',
          mode: '外部編譯 + 本地沙盒',
          locality: 'external',
          engine: 'Google DartPad DDC（stable.api.dartpad.dev）編譯 → 本地沙盒 iframe hotRestart()',
          leavesBrowser: '會 — 編譯時經 HTTPS 送出',
        },
      ],
      note: '無論使用哪一種語言，程式碼編輯、游標、繪圖與共用輸出的房間同步全程均以 AES-256-GCM 端對端加密。',
    },
    history: {
      heading: 'Undo/Redo、類 Git 編輯歷史與 IndexedDB 歷史工作階段',
      intro: '結合即時協作復原、閒置自動版本紀錄與本地房間清單，不怕改壞程式或忘記上次的房間。',
      items: [
        {
          title: '可視化 Undo / Redo（Y.UndoManager）',
          body: '編輯器標頭提供 Undo / Redo 按鈕並綁定 Ctrl/⌘+Z 與 Ctrl/⌘+Shift+Z，多人同時編輯時只會復原你自己的變更。',
        },
        {
          title: '3 秒閒置自動紀錄、Diff 比對與一鍵還原',
          body: '輸入停頓 3 秒、按下執行前或手動建立 Checkpoint 時，系統會自動產生一筆帶 7 碼 hash 與 +N -M 行數統計的 Revision 存入 IndexedDB，可在 History 分頁檢視統一 Diff 並一鍵取回任意版本。',
        },
        {
          title: 'IndexedDB 歷史 Coding Sessions',
          body: '於 Room & Access → Saved Sessions 檢視曾開啟或建立的房間預覽與語言標籤，支援一鍵切換、重新命名、個別刪除（連同房間 Yjs 資料清除）或一鍵清空全部本地資料與金鑰。',
        },
      ],
    },
    shortcuts: {
      heading: '全域快捷鍵與選用 Vim Ex 指令',
      intro: '預設為標準編輯鍵位（STANDARD），隨時可點選上方工具列的 Vim 按鈕啟用 Vim 模式與 Ex 指令。',
      globalTitle: '全域快捷鍵',
      globalRows: [
        { keys: 'Ctrl / ⌘ + Enter', desc: '執行目前程式碼（任意焦點與唯讀模式皆可使用）' },
        { keys: 'Ctrl / ⌘ + K', desc: '清除 Console 輸出' },
        { keys: 'Ctrl / ⌘ + Z', desc: '復原上一步編輯（Undo）' },
        { keys: 'Ctrl / ⌘ + Shift + Z', desc: '重做編輯（Redo，亦支援 Ctrl+Y）' },
      ],
      vimTitle: 'Vim Ex 指令（開啟 Vim 模式時）',
      vimRows: [
        { cmd: 'u  /  Ctrl+r', desc: '透過 Y.UndoManager 復原 / 重做（亦支援 3u、:u、:undo、:redo）' },
        { cmd: ':w  /  :run', desc: '執行目前程式碼' },
        { cmd: ':clear  /  :cl', desc: '清除 Console 輸出' },
        { cmd: ':lang js|ts|py|kt|dart', desc: '切換程式語言（同步給房間所有人）' },
        { cmd: ':set nu|nonu|rnu|nornu', desc: '顯示/隱藏行號或切換相對行號' },
        { cmd: ':set wrap|nowrap|ts=4|bg=light|dark', desc: '切換自動換行、縮排寬度或明暗主題' },
        { cmd: ':share  /  :help', desc: '複製離線 #s= 快照連結或開啟 Room & Access 分頁' },
      ],
    },
    footer: {
      text: 'MIT 授權 · 以純靜態方式部署於 GitHub Pages。',
      repoLink: '前往 GitHub 檢視原始碼',
    },
  },
};
