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

export interface ShowcaseDemoItem {
  id: string;
  tabLabel: string;
  tag: string;
  title: string;
  desc: string;
  bullets: string[];
  image: string;
  video?: string;
  alt: string;
  device?: 'browser' | 'phone';
}

export interface QuickStepItem {
  step: string;
  title: string;
  desc: string;
}

export interface DocsCopy {
  nav: {
    brandSub: string;
    introTab: string;
    techTab: string;
    launchPad: string;
    github: string;
    onThisPage: string;
    backToIntro: string;
  };
  sections: DocsSectionMeta[];
  intro: {
    eyebrow: string;
    title: string;
    subtitle: string;
    primaryCta: string;
    watchDemoCta: string;
    techDocsCta: string;
    pills: string[];
    video: {
      badge: string;
      caption: string;
      play: string;
      pause: string;
      replay: string;
    };
    demosHeading: string;
    demosSubheading: string;
    clickToZoom: string;
    demos: ShowcaseDemoItem[];
    stepsHeading: string;
    steps: QuickStepItem[];
    localServe: {
      badge: string;
      title: string;
      desc: string;
      command: string;
      copyLabel: string;
      copiedLabel: string;
      highlights: string[];
    };
    techBridge: {
      eyebrow: string;
      title: string;
      desc: string;
      cta: string;
    };
  };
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
      brandSub: 'Intro & Docs',
      introTab: 'Intro',
      techTab: 'Architecture & Docs',
      launchPad: 'Start Writing',
      github: 'GitHub',
      onThisPage: 'Architecture & Tech',
      backToIntro: 'Back to Intro',
    },
    sections: [
      { id: 'overview', label: 'Intro' },
      { id: 'p2p-architecture', label: 'Serverless P2P & Brokers' },
      { id: 'drawing', label: 'Draw Over Code & Board' },
      { id: 'privacy-security', label: 'Privacy & Sandboxes' },
      { id: 'runtimes', label: 'Local vs External Runtimes' },
      { id: 'history-sessions', label: 'History & Sessions' },
      { id: 'shortcuts', label: 'Shortcuts & Vim Ex' },
      { id: 'mcp-pages', label: 'MCP Pages' },
    ],
    intro: {
      eyebrow: 'No sign-up · End-to-End Encrypted · Free on GitHub Pages',
      title: 'Open a link, write Markdown together — and run live code right inside your notes.',
      subtitle:
        'Built for people who love HackMD and Notion-style collaborative writing, without needing an account or a central server. Share a link to co-edit notes, draw diagrams, leave inline comments, and run JavaScript, Python, or Flutter apps directly inside the page.',
      primaryCta: 'Start Writing Now',
      watchDemoCta: 'Explore Live Demos',
      techDocsCta: 'Architecture & Tech Docs',
      pills: [
        'HackMD-style Markdown',
        'No Account Required',
        'End-to-End Encrypted',
        'Live Mermaid & Code Run',
        'Mobile Friendly',
      ],
      video: {
        badge: 'Live Screencast',
        caption: 'Writing a collaborative Markdown note → rendering Mermaid → running JS & Flutter right inside the document.',
        play: 'Play',
        pause: 'Pause',
        replay: 'Replay',
      },
      demosHeading: 'See what you can do inside a single note',
      demosSubheading: 'Real live screencasts and screenshots from the editor — click any image to zoom.',
      clickToZoom: 'Click image to zoom',
      demos: [
        {
          id: 'markdown',
          tabLabel: 'Collaborative Notes',
          tag: 'HackMD Style',
          title: 'Write together cleanly, with auto outline, Mermaid & runnable blocks',
          desc: 'Switch effortlessly between visual document editing and raw Markdown. Headings auto-generate a collapsible outline, diagrams render live, and code blocks can be executed right where they sit.',
          bullets: [
            'WYSIWYG visual editor & raw Markdown source switcher',
            'Auto-generated outline sidebar, line numbers & inline comments',
            'Live Mermaid flowcharts with zoom & pan',
            'One-click export or import with GitHub Gist',
          ],
          image: './docs-demos/demo-markdown.webp',
          alt: 'Collaborative Markdown note with outline sidebar, Mermaid flowchart, and runnable JavaScript block',
          device: 'browser',
        },
        {
          id: 'collab',
          tabLabel: 'Live Co-Editing & Draw',
          tag: 'Live Screencast · E2EE',
          title: 'Type side-by-side with live colored cursors, author bars & on-page drawing',
          desc: 'Share the room link and watch teammates type alongside you in real time. Every participant gets a custom name and color, author bars show who wrote each paragraph, and one click on Draw lets you circle or point at anything right on the note.',
          bullets: [
            'Simultaneous multi-user typing with live colored remote cursors & presence',
            'Per-block author color bars so everyone sees who added each section',
            'Instant Draw Over Note annotations (rectangles, arrows, pens) synced live via Yjs',
          ],
          image: './docs-demos/demo-collab.webp',
          video: './docs-demos/demo-collab-draw.mp4',
          alt: 'Live screencast of two collaborators typing simultaneously with colored cursors, author bars, and real-time drawing annotations',
          device: 'browser',
        },
        {
          id: 'drawing',
          tabLabel: 'Draw & Whiteboard',
          tag: 'Draw Over Note',
          title: 'Sketch boxes, arrows, highlights & diagrams right on top of your note',
          desc: 'Turn on Draw mode to annotate paragraphs or code with pens, highlighters, arrows, and rectangles that scroll with the document — or switch to a clean dot-grid Whiteboard with one click.',
          bullets: [
            'Draw directly over Markdown notes or code with scroll-anchored strokes',
            'Pen, highlighter, arrow, rectangle, eraser & multi-color palette',
            'One-click switch to a clean collaborative Whiteboard synced via Yjs',
          ],
          image: './docs-demos/demo-drawing.webp',
          alt: 'Markdown note with Draw mode enabled, showing green rectangle and arrow annotations with author tags and drawing toolbar',
          device: 'browser',
        },
        {
          id: 'flutter-md',
          tabLabel: 'Live Flutter in Docs',
          tag: 'Browser Wasm SDK',
          title: 'Run interactive Flutter apps right beside your Markdown code block',
          desc: 'Write a ```flutter block in your note and hit Run. Your code stays on the left while a real Flutter Web app compiles in the browser and renders side-by-side on the right — zero backend required.',
          bullets: [
            'Zero duplicate editor — your Markdown code on the left, pure Flutter UI on the right',
            'Runs 100% in the browser via DartPad Wasm SDK with Hot Restart',
            'Great for design specs, tutorials, and interactive UI notes',
          ],
          image: './docs-demos/demo-flutter-split.webp',
          alt: 'Markdown flutter code block running a live Flutter Material card side-by-side',
          device: 'browser',
        },
        {
          id: 'playground',
          tabLabel: 'Full Code Playground',
          tag: 'Multi-Language',
          title: 'Switch any room into a full live coding playground',
          desc: 'Need more than Markdown? Switch the room language to Flutter Web, JavaScript, TypeScript, Python, Go, Rust, C++, Kotlin, Dart, or Swift and collaborate with shared live output.',
          bullets: [
            'Real-time multi-cursor editing with custom display names & colors',
            'Draw Over Code whiteboard & Git-like visual edit history playback',
            'Host Approval & 4-hour Timed Mode for interviews or private sessions',
          ],
          image: './docs-demos/demo-code-runner.webp',
          alt: 'Full Flutter Web editor running an interactive Material 3 counter app side-by-side',
          device: 'browser',
        },
        {
          id: 'mobile',
          tabLabel: 'Mobile Friendly',
          tag: 'Responsive',
          title: 'Clean, readable, and runnable even on a 390px phone screen',
          desc: 'Read notes, toggle line numbers or soft-wrap, and even run live Flutter examples on your phone without horizontal scrolling or cramped toolbars.',
          bullets: [
            'Zero horizontal overflow on narrow mobile screens',
            'Automatic vertical stack for code + live preview on mobile',
            'Unified Wrap & Line Number toggles apply to every code block',
          ],
          image: './docs-demos/demo-mobile.webp',
          alt: 'Mobile 390px view showing Markdown flutter code block with line numbers and live Flutter preview',
          device: 'phone',
        },
      ],
      stepsHeading: 'Up and running in 3 simple steps',
      steps: [
        {
          step: '01',
          title: 'Open the page & start typing',
          desc: 'No account, no workspace setup. You immediately get a clean Markdown note saved locally in your browser.',
        },
        {
          step: '02',
          title: 'Share the link with your team',
          desc: 'Send the URL to co-edit in real time. Choose open editing, view-only, Host Approval, or 4-hour Timed Mode.',
        },
        {
          step: '03',
          title: 'Keep full ownership of your notes',
          desc: 'Your notes are end-to-end encrypted and never stored on our servers. Export to Markdown, Snapshot URL, or GitHub Gist anytime.',
        },
      ],
      localServe: {
        badge: 'Self-Host / LAN',
        title: 'Also runs locally or on your private LAN in one command',
        desc: 'Prefer running everything on your own machine or sharing notes over office Wi-Fi without touching GitHub Pages? Build once and launch the built-in zero-dependency static server:',
        command:
          'git clone https://github.com/ghpages/coding.git\ncd coding && npm ci && npm run build\nnpm run serve',
        copyLabel: 'Copy',
        copiedLabel: 'Copied',
        highlights: [
          'Built-in SPA room URL fallback (/abc-defg-hij) + LAN IP auto-detection',
          'Supports custom port & host: npm run serve -- --port 8080',
          'Works completely offline for local Markdown, JS, TS & Python editing',
        ],
      },
      techBridge: {
        eyebrow: 'Curious how it works under the hood?',
        title: 'Explore the Architecture & Technical Docs',
        desc: 'Dive into our serverless WebRTC → MQTT networking cascade, AES-256-GCM + ECDSA encryption model, browser sandboxes, keyboard shortcuts, and MCP Pages integration.',
        cta: 'Open Architecture & Tech Docs',
      },
    },
    hero: {
      eyebrow: 'Static GitHub Pages · Zero Custom Backend',
      title: 'Collaborative coding pad with E2EE, Draw Over Code & browser sandboxes',
      subtitle:
        'Open a URL and pair-program immediately. Built on Yjs CRDT, ECDSA-signed Host Approval, opaque-origin code sandboxes, Git-like edit history, IndexedDB sessions, and scroll-anchored whiteboard annotations.',
      primaryCta: 'Launch Live Coding Pad',
      secondaryCta: 'Read P2P Architecture',
      pills: [
        'P2P WebRTC → MQTT Cascade',
        'AES-256-GCM + ECDSA',
        'Draw Over Code (Yjs)',
        '5 Language Runtimes',
        'Local AI + MCP Pages',
      ],
    },
    features: {
      heading: 'What is included',
      items: [
        {
          title: 'Signed Host Approval & Session Reset',
          badge: 'E2EE + SAS',
          desc: 'New rooms keep the 256-bit AES-GCM key off the URL, show an always-visible Host/role badge, pin the host ECDSA fingerprint in #h=, display a 6-char SAS code, and reset all connected clients when the Host deletes a room.',
        },
        {
          title: 'Draw Over Code & Whiteboard',
          badge: 'Yjs CRDT',
          desc: 'Inspired by PyTogether: sketch arrows, highlights, boxes, or freehand notes anchored directly to scrolling code lines, or flip to a solid dot-grid whiteboard.',
        },
        {
          title: 'Opaque-Origin Code Sandboxes',
          badge: 'Local First',
          desc: 'JavaScript, TypeScript, and Python (Pyodide Wasm) run inside sandboxed iframes without allow-same-origin, blocking access to IndexedDB and keys; Kotlin & Dart compile via explicit external APIs.',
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
          title: 'Multi-Room Switcher & Offline Snapshots',
          badge: 'Offline Ready',
          desc: 'Switch between rooms right from the top-bar dropdown (with search & browser Back/Forward), manage IndexedDB sessions, or share #s= snapshots & #p2p= zero-relay 1-on-1 WebRTC links.',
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
      conclaveTitle: 'How Conclave (WebRTC + PeerJS) compares to coding-pages (3-Tier P2P → MQTT Cascade)',
      conclaveBody:
        'Projects like Conclave rely on a single PeerJS signaling server (+ STUN) to broker WebRTC DataChannels—meaning they depend on one signaling host and stall behind symmetric NATs or corporate VPNs unless you also run a paid TURN server. coding-pages combines the best of both worlds in a 3-tier automatic cascade: (1) ephemeral WebRTC signaling via a dedicated Cloudflare Worker Durable Object (WebSocket Hibernation, zero document storage) by default; (2) if the signaling Worker is unreachable or you choose MQTT → P2P, public MQTT-over-WSS brokers (emqx.io / mosquitto.org failover) exchange only lightweight WebRTC Offer/Answer/ICE signaling and upgrade straight to direct peer-to-peer DataChannels; (3) if corporate NAT blocks WebRTC UDP entirely, traffic seamlessly falls back to AES-256-GCM encrypted MQTT relay. Document snapshots stay strictly in the browser (IndexedDB & #s= URLs), while MQTT RETAIN carries signed control directives (such as room deletion) only. For air-gapped or offline LANs, a 1-on-1 #p2p= compressed URL hash Offer/Answer fallback works with zero relays at all.',
      tableHeaders: ['Capability', 'GitHub Pages Alone', 'WebRTC + PeerJS (Conclave)', '3-Tier P2P → MQTT (coding-pages)'],
      rows: [
        {
          aspect: 'Signaling & rendezvous layer',
          ghPages: 'Cannot exchange messages at all',
          conclaveWebRtc: 'Single PeerJS Signaling Server + STUN',
          codingPagesMqtt: 'Cloudflare Worker Durable Object (ephemeral) → MQTT signaling failover',
        },
        {
          aspect: 'Direct P2P DataChannels',
          ghPages: 'N/A',
          conclaveWebRtc: 'Yes (breaks behind symmetric NAT without TURN)',
          codingPagesMqtt: 'Yes — P2P first via Worker or MQTT signaling; auto-falls back to MQTT data if UDP is blocked',
        },
        {
          aspect: 'What third-party relays see',
          ghPages: 'N/A',
          conclaveWebRtc: 'Signaling metadata (IPs, Peer IDs); DTLS between peers',
          codingPagesMqtt: 'Opaque SHA-256 room topic + AES-256-GCM + AAD ciphertext (plus ECDSA host signatures)',
        },
        {
          aspect: 'Offline / zero-relay fallback',
          ghPages: 'Static page only',
          conclaveWebRtc: 'Requires PeerJS server online',
          codingPagesMqtt: 'BroadcastChannel + IndexedDB + #p2p= 1-on-1 URL hash WebRTC + #s= snapshots',
        },
      ],
      diagramTitle: '3-Tier Zero-Backend Encrypted Sync Topology',
      diagram: `flowchart TB
  subgraph Host["Browser A (Host)"]
    direction TB
    DocA["Y.Doc (code, output, drawings)"]
    CryptoA["AES-256-GCM + AAD (roomId)"]
    BcA["BroadcastChannel (same browser)"]
    IdbA["IndexedDB (offline & history)"]
    DocA --> CryptoA
    DocA --> BcA
    DocA --> IdbA
  end

  subgraph Guest["Browser B (Approved Guest)"]
    direction TB
    DocB["Y.Doc (code, output, drawings)"]
    CryptoB["AES-256-GCM + AAD (roomId)"]
    BcB["BroadcastChannel (same browser)"]
    IdbB["IndexedDB (offline & history)"]
    DocB --> CryptoB
    DocB --> BcB
    DocB --> IdbB
  end

  CfSig["Tier 1: Cloudflare Worker Signaling (Durable Object)\nEphemeral WebRTC SDP/ICE Only (Zero Storage)"]
  Mqtt["Tier 2 & 3: Public MQTT-over-WSS (emqx.io <-> mosquitto.org)\nOffer/Answer Signaling + Signed Control Directives -> Encrypted Fallback"]

  BcA -. "Zero-network local tab sync" .- BcB
  CryptoA <==>|"Direct WebRTC DataChannel (E2EE Ciphertext)\nAlso reachable offline via #p2p= URL Hash"| CryptoB
  CryptoA -. "Tier 1 Signaling" .- CfSig
  CryptoB -. "Tier 1 Signaling" .- CfSig
  CryptoA <-->|"Tier 2 Signaling / Tier 3 Ciphertext Fallback"| Mqtt
  CryptoB <-->|"Tier 2 Signaling / Tier 3 Ciphertext Fallback"| Mqtt`,
      callout:
        'Same-browser tabs sync via BroadcastChannel with zero network traffic; offline LANs can establish direct 1-on-1 WebRTC via compressed #p2p= Offer/Answer hashes or share #s= snapshots with zero external relays.',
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
          body: 'JS, TS, and Python (Pyodide) run inside <iframe sandbox="allow-scripts"> without allow-same-origin, paired with strict inner CSPs (connect-src none for JS/TS), execution timeouts, and sanitized remote awareness styles. Kotlin and Dart execute via external compiler APIs with explicit confirmation.',
        },
      ],
      boundariesTitle: 'Honest security boundaries',
      boundaries: [
        'View-only mode is enforced at the client editor layer for cooperative sessions; revoking a member cryptographically rotates the room key so they cannot read future edits.',
        'Clicking Run on Kotlin or Dart sends code over HTTPS to JetBrains (api.kotlinlang.org) or Compiler Explorer (godbolt.org, with Judge0 CE failover). If a peer switches the room to Kotlin/Dart remotely, coding-pages prompts once before sending.',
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
          mode: 'External API',
          locality: 'external',
          engine: 'Compiler Explorer (godbolt.org, Dart 3.9.4 AOT) with Judge0 CE automatic failover',
          leavesBrowser: 'Yes — HTTPS on Run',
        },
        {
          lang: 'Markdown',
          file: 'README.md',
          mode: 'WYSIWYG Doc',
          locality: 'local',
          engine: 'Tiptap v3 + Yjs CRDT collaborative editor (Medium-style hover + block menu, selection toolbar, live GitHub Gist embeds, Doc/Source toggle)',
          leavesBrowser: 'No (only public GitHub Gist URLs fetch api.github.com)',
        },
      ],
      note: 'Editing, drawing, and room collaboration remain AES-256-GCM end-to-end encrypted for all 6 languages.',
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
      brandSub: '簡介與文件',
      introTab: '簡介',
      techTab: '架構與技術文件',
      launchPad: '立即開始寫筆記',
      github: 'GitHub',
      onThisPage: '架構與技術目錄',
      backToIntro: '回到簡介',
    },
    sections: [
      { id: 'overview', label: '簡介' },
      { id: 'p2p-architecture', label: '無後端通訊與 Broker 原理' },
      { id: 'drawing', label: '即時程式碼繪圖與白板' },
      { id: 'privacy-security', label: '隱私加密與沙盒隔離' },
      { id: 'runtimes', label: '本地沙盒 vs 外部編譯器' },
      { id: 'history-sessions', label: '編輯歷史與 Sessions' },
      { id: 'shortcuts', label: '快捷鍵與 Vim 指令' },
      { id: 'mcp-pages', label: 'MCP Pages' },
    ],
    intro: {
      eyebrow: '免註冊登入 · 端對端加密 · 打開連結就能一起寫',
      title: '像 HackMD 一樣好寫的即時協作筆記，還能在文章裡直接跑程式。',
      subtitle:
        '不需要申請帳號、也不用擔心筆記被存在第三方伺服器。打開網址就能和朋友或團隊一起寫 Markdown、自動產生大綱、畫流程圖與行內留言，甚至直接在文章裡點擊執行 JavaScript、Python 與互動式 Flutter App。',
      primaryCta: '立即開一頁新筆記',
      watchDemoCta: '看實際畫面與示範',
      techDocsCta: '深入了解架構與技術文件',
      pills: [
        'HackMD 風格協作筆記',
        '免登入直接開寫',
        '端對端加密保護',
        '文章內即時跑程式 / Flutter',
        '手機窄屏友善',
      ],
      video: {
        badge: '真實操作錄屏',
        caption: '從撰寫 Markdown 週會筆記、即時渲染 Mermaid 流程圖，到文章內直接執行 JavaScript 與左右並排跑出互動 Flutter App。',
        play: '播放',
        pause: '暫停',
        replay: '重播',
      },
      demosHeading: '一頁筆記就能做到這些事',
      demosSubheading: '往下捲動直接看真實操作錄屏與實拍截圖（點擊圖片可放大檢視）：',
      clickToZoom: '點擊圖片可放大',
      demos: [
        {
          id: 'markdown',
          tabLabel: '像 HackMD 一樣寫作',
          tag: '協作筆記',
          title: '直覺的文件編輯、自動大綱、Mermaid 圖表與行內執行',
          desc: '支援所見即所得「文件」模式與「原始碼」無縫切換。寫下標題就自動出現大綱導覽，Mermaid 流程圖即時渲染縮放，文章裡的程式碼按一下執行就能看到結果。',
          bullets: [
            '所見即所得與 Markdown 原始碼即時雙向切換',
            '自動產生可折疊大綱、段落與程式碼行號、行內留言討論',
            '內建 Mermaid 流程圖即時預覽與縮放檢視',
            '支援一鍵匯入 / 匯出 GitHub Gist 與離線快照連結',
          ],
          image: './docs-demos/demo-markdown.webp',
          alt: '團隊週會 Markdown 筆記截圖，包含左側大綱、Mermaid 流程圖與可執行的 JavaScript 程式碼區塊',
          device: 'browser',
        },
        {
          id: 'collab',
          tabLabel: '多人即時共筆 & 繪圖',
          tag: '真實共筆錄屏 · E2EE',
          title: '自己與夥伴同時輸入、即時彩色游標、作者色條與邊看邊畫',
          desc: '把連結分享給夥伴就能立即一起編輯：同時在不同段落輸入時，可以即時看到對方的彩色游標與作者顏色標記；討論重點不夠清楚時，點一下「繪圖」就能直接在文章上畫方框、箭頭即時同步。',
          bullets: [
            '多人同時輸入即時同步，清楚看到對方的彩色游標與在線名單',
            '段落左側即時顯示不同作者的代表色條，誰寫了哪一段一目了然',
            '內建即時繪圖標註（方框、箭頭、畫筆）與一鍵白板，邊討論邊畫重點',
          ],
          image: './docs-demos/demo-collab.webp',
          video: './docs-demos/demo-collab-draw.mp4',
          alt: '真實雙人即時共筆錄屏，展示雙方同時輸入、遠端彩色游標、不同作者代表色條與即時繪圖方框箭頭標註',
          device: 'browser',
        },
        {
          id: 'drawing',
          tabLabel: '即時繪圖與白板',
          tag: '邊看邊畫標註',
          title: '直接在筆記或程式碼上圈選重點、畫箭頭，還能一鍵切白板',
          desc: '討論規格或 Review 程式碼光打字不夠清楚？點一下「繪圖」就能直接在文章上畫方框、箭頭、螢光筆與手繪線條，捲動時自動對齊原位置，也能一鍵切到純淨格點白板。',
          bullets: [
            '直接在文件或程式碼上方即時標註，筆跡隨捲動自動對齊並多人同步',
            '內建畫筆、螢光筆、箭頭、矩形、橡皮擦與多色粗細切換',
            '一鍵切換「白板」模式，討論系統架構或草圖超方便',
          ],
          image: './docs-demos/demo-drawing.webp',
          alt: '開啟繪圖模式的 Markdown 筆記截圖，展示繪圖工具列與綠色方框、箭頭標註及作者標籤',
          device: 'browser',
        },
        {
          id: 'flutter-md',
          tabLabel: '文章內直接跑 Flutter',
          tag: '純瀏覽器編譯',
          title: 'Markdown 裡的 Flutter 範例，點執行就在右側即時互動',
          desc: '在筆記中寫下 ```flutter 區塊並按下「執行」，左邊保留你的程式碼、右邊直接以瀏覽器 Wasm SDK 編譯並呈現真正的 Flutter Web App，支援即時 Hot Restart。',
          bullets: [
            '不重複顯示多餘編輯器：左邊看程式、右邊直接點按鈕互動',
            '純瀏覽器內編譯執行，不需要任何後端伺服器',
            '非常適合寫教學文件、UI 規格書與互動元件範例',
          ],
          image: './docs-demos/demo-flutter-split.webp',
          alt: 'Markdown 內嵌 flutter 程式碼區塊，左側程式碼搭配右側即時互動 Flutter Material 卡片',
          device: 'browser',
        },
        {
          id: 'playground',
          tabLabel: '多人程式與 App 預覽',
          tag: '多語言環境',
          title: '一鍵切換成完整的多人協作程式 Playground',
          desc: '需要寫完整範例或遠端討論程式時，隨時切換語言為 Flutter Web、JavaScript、TypeScript、Python、Go、Rust、C++、Kotlin、Dart 或 Swift，與夥伴同步看執行結果。',
          bullets: [
            '多人即時游標同步，每人皆可自訂顯示名稱與代表色',
            '內建程式碼塗鴉白板與類 Git 時間軸歷史回放',
            '支援主辦核准制、唯讀分享與 4 小時限時自動清除模式',
          ],
          image: './docs-demos/demo-code-runner.webp',
          alt: '完整 Flutter Web 編輯器與右側即時 Material 3 計數器預覽畫面',
          device: 'browser',
        },
        {
          id: 'mobile',
          tabLabel: '手機窄屏也好讀好寫',
          tag: '行動裝置友善',
          title: '在 390px 手機螢幕上同樣清爽、不破版、可直接執行',
          desc: '針對手機窄屏最佳化留白、工具列與預覽高度：行號與自動換行開關直接套用到所有程式碼區塊，點執行自動上下排好，單一畫面就能同時看程式與跑出來的 App。',
          bullets: [
            '零橫向溢出，字級與工具列自動收斂不擁擠',
            '手機端程式碼與 Flutter 預覽自動改為上下精簡堆疊',
            '原本的換行（Wrap）與行號（#）開關同步套用於所有程式碼區塊',
          ],
          image: './docs-demos/demo-mobile.webp',
          alt: '390px 手機畫面截圖，顯示含行號的 flutter 程式碼區塊與下方即時 Flutter 預覽',
          device: 'phone',
        },
      ],
      stepsHeading: '三步驟就能開始一起寫',
      steps: [
        {
          step: '01',
          title: '打開網頁就能直接寫',
          desc: '完全免註冊、免建團隊空間，開啟連結立刻獲得一份存在你瀏覽器裡的乾淨 Markdown 筆記。',
        },
        {
          step: '02',
          title: '把連結丟給夥伴一起編輯',
          desc: '對方打開連結就能即時同步協作；你也能隨時切換成僅檢視、主辦核准制，或開啟 4 小時限時模式。',
        },
        {
          step: '03',
          title: '筆記完全屬於你自己',
          desc: '所有同步資料皆經端對端加密、沒有任何後端資料庫留存；寫完可隨時存成 Markdown、快照連結或 GitHub Gist。',
        },
      ],
      localServe: {
        badge: '本地 / 內網自架',
        title: '也支援在自己電腦或公司內網一鍵本地 Serve',
        desc: '不想依賴外部網站，或想在同一個 Wi-Fi / 區網內跟團隊離線共筆？只要三行指令就能啟動內建零依賴靜態伺服器：',
        command:
          'git clone https://github.com/ghpages/coding.git\ncd coding && npm ci && npm run build\nnpm run serve',
        copyLabel: '複製指令',
        copiedLabel: '已複製',
        highlights: [
          '內建房間短網址 SPA Fallback（/abc-defg-hij）並自動顯示區網分享 IP',
          '支援自訂埠號與監聽位址：npm run serve -- --port 8080',
          '支援離線撰寫 Markdown 與本地執行 JS / TS / Python',
        ],
      },
      techBridge: {
        eyebrow: '想了解背後的技術原理嗎？',
        title: '歡迎進階閱讀「架構與技術文件」',
        desc: '如果你對無後端 P2P（WebRTC → MQTT）通訊架構、AES-256-GCM + ECDSA 加密設計、瀏覽器沙盒隔離、Vim 快捷鍵或 MCP Pages 整合有興趣，可以切換到技術文件分頁深入了解。',
        cta: '查看架構與技術文件',
      },
    },
    hero: {
      eyebrow: '純靜態 GitHub Pages · 零自建後端伺服器',
      title: '端對端加密的即時協作程式編輯器、程式碼繪圖白板與瀏覽器沙盒',
      subtitle:
        '開啟連結就能立即結對編程與線上面試。整合 Yjs CRDT 即時同步、ECDSA 簽章房主核准、不透明來源沙盒執行、類 Git 編輯歷史比對還原、IndexedDB 歷史工作階段，以及隨捲動對齊的程式碼繪圖標註功能。',
      primaryCta: '立即開啟協作編輯器',
      secondaryCta: '了解無後端 P2P 通訊原理',
      pills: [
        '三階 P2P WebRTC → MQTT',
        'AES-256-GCM + ECDSA 簽章',
        '程式碼覆蓋繪圖 / 白板',
        '5 種程式語言執行環境',
        '本機 AI + MCP Pages',
      ],
    },
    features: {
      heading: '核心功能一覽',
      items: [
        {
          title: '房主簽章核准、身分徽章與刪房重置',
          badge: 'E2EE + SAS',
          desc: '新房間預設將金鑰移出網址並常駐顯示 Host／角色徽章，以 #h= 釘選 ECDSA 公鑰指紋與 6 碼 SAS 驗證；房主刪除 Session 時會廣播簽章重置所有連線中客戶端。',
        },
        {
          title: '程式碼覆蓋繪圖與白板（Draw Over Code）',
          badge: 'Yjs CRDT',
          desc: '類似 PyTogether：直接在程式碼上方畫筆、螢光筆、箭頭、方框標註並隨程式碼捲動對齊，也可一鍵切換成純淨格點白板畫架構圖。',
        },
        {
          title: '不透明來源瀏覽器沙盒',
          badge: '本地優先',
          desc: 'JS、TS 與 Python (Pyodide Wasm) 皆在無 allow-same-origin 的 <iframe sandbox="allow-scripts"> 中執行，徹底隔離宿主 IndexedDB 與金鑰；Kotlin 與 Dart 則透過外部編譯 API 執行。',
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
          title: '多房間快速切換與無中繼備援',
          badge: '離線可用',
          desc: '頂部下拉選單即可快速切換、搜尋與刪除多個 IndexedDB 房間（支援瀏覽器上一頁／下一頁），並提供 #s= 離線快照與 #p2p= 1 對 1 免中繼 WebRTC 直連。',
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
      conclaveTitle: 'Conclave（WebRTC + PeerJS）與 coding-pages（三階 P2P → MQTT 自動降級）的比較',
      conclaveBody:
        '像 Conclave 使用單一 PeerJS Signaling Server 搭配 STUN 交換 SDP 與 ICE：雖然建立後可 P2P 直連，但除了單一信令伺服器風險外，在公司防火牆、VPN 或對稱 NAT 下沒有付費 TURN 中繼就容易卡在 ice=checking。coding-pages 採用「三階自動降級」架構：(1) 預設優先透過獨立的 Cloudflare Worker Durable Object（WebSocket Hibernation，純信令不存內容）交換 WebRTC SDP/ICE 並建立直連 DataChannel；(2) 若 Signaling Worker 不通（或手動切換 MQTT → P2P），改以公開 MQTT-over-WSS（emqx.io / mosquitto.org 備援）只交換輕量 WebRTC Offer/Answer/ICE 信令並直接升級為瀏覽器點對點直連；(3) 若防火牆連 WebRTC UDP 打洞也封鎖，自動退回 AES-256-GCM 端對端加密的 MQTT 中繼兜底。內容快照只保留在瀏覽器端（IndexedDB 與 #s= 快照連結），MQTT RETAIN 僅保留簽章控制指令（例如房主刪房通知）。若是完全離線的區網環境，還提供 #p2p= 壓縮網址 Hash 手動交換 Offer/Answer 的 1 對 1 零中繼備援模式。',
      tableHeaders: ['比較項目', '單靠 GitHub Pages', 'WebRTC + PeerJS（如 Conclave）', '三階 P2P → MQTT（coding-pages）'],
      rows: [
        {
          aspect: '信令與會合層（Signaling）',
          ghPages: '無法交換任何即時資訊',
          conclaveWebRtc: '單一 PeerJS Signaling Server + STUN',
          codingPagesMqtt: 'Cloudflare Worker Durable Object（純信令）優先 → MQTT 信令自動備援',
        },
        {
          aspect: '瀏覽器點對點直連與防火牆穿透',
          ghPages: '不適用',
          conclaveWebRtc: '支援 P2P，但嚴格 NAT 無 TURN 時容易失敗',
          codingPagesMqtt: 'Worker / MQTT 信令皆優先升級 WebRTC P2P；UDP 被擋時自動走加密 MQTT 兜底',
        },
        {
          aspect: '第三方節點看得到什麼？',
          ghPages: '不適用',
          conclaveWebRtc: 'Signaling 階段的 IP / Peer ID；通道採 DTLS',
          codingPagesMqtt: '僅見雜湊後的不透明 Topic 與 AES-256-GCM + AAD 密文（外加 ECDSA 房主簽章）',
        },
        {
          aspect: '離線／零中繼與多分頁支援',
          ghPages: '僅能載入靜態頁',
          conclaveWebRtc: '依賴 PeerJS 伺服器在線',
          codingPagesMqtt: 'BroadcastChannel + IndexedDB + #p2p= 1 對 1 壓縮 Hash 直連 + #s= 離線快照',
        },
      ],
      diagramTitle: '零自建後端三階加密同步架構（P2P WebRTC → MQTT 信令 P2P → MQTT 兜底）',
      diagram: `flowchart TB
  subgraph Host["瀏覽器 A（房主）"]
    direction TB
    DocA["Y.Doc（程式碼、輸出、繪圖塗鴉）"]
    CryptoA["AES-256-GCM + AAD (roomId)"]
    BcA["BroadcastChannel（同瀏覽器）"]
    IdbA["IndexedDB（離線與編輯歷史）"]
    DocA --> CryptoA
    DocA --> BcA
    DocA --> IdbA
  end

  subgraph Guest["瀏覽器 B（已核准訪客）"]
    direction TB
    DocB["Y.Doc（程式碼、輸出、繪圖塗鴉）"]
    CryptoB["AES-256-GCM + AAD (roomId)"]
    BcB["BroadcastChannel（同瀏覽器）"]
    IdbB["IndexedDB（離線與編輯歷史）"]
    DocB --> CryptoB
    DocB --> BcB
    DocB --> IdbB
  end

  CfSig["第一階：Cloudflare Worker Signaling（Durable Object）\n僅交換 WebRTC SDP/ICE 信令（零內容儲存）"]
  Mqtt["第二／三階：公開 MQTT-over-WSS（emqx.io ⇄ mosquitto.org）\n先交換 Offer/Answer 升級 P2P + 簽章控制指令 RETAIN → UDP 被擋則加密中繼兜底"]

  BcA -. "同瀏覽器零延遲直連" .- BcB
  CryptoA <==>|"直連 WebRTC DataChannel（端對端密文）\n離線區網亦可用 #p2p= 壓縮網址手動建立"| CryptoB
  CryptoA -. "第一階信令" .- CfSig
  CryptoB -. "第一階信令" .- CfSig
  CryptoA <-->|"第二階信令 / 第三階加密中繼兜底"| Mqtt
  CryptoB <-->|"第二階信令 / 第三階加密中繼兜底"| Mqtt`,
      callout:
        '補充：同一台電腦的不同分頁透過 BroadcastChannel 零網路同步；完全無公網的區網環境可透過 Room & Access 內的 #p2p= 1 對 1 URL Hash 壓縮交換建立直連 WebRTC，或使用 #s= 單向離線快照。',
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
          body: 'JS、TS 與 Python 皆在無 allow-same-origin 的 <iframe sandbox="allow-scripts"> 與獨立 MessageChannel 執行（JS/TS 內層 CSP 並封鎖 connect-src none），搭配逾時強制中止與 Awareness CSS 過濾；Kotlin 與 Dart 則經確認後送至外部編譯 API 執行。',
        },
      ],
      boundariesTitle: '誠實揭露的安全邊界',
      boundaries: [
        'View-only（唯讀）角色是在前端編輯器層進行協作限制；若需徹底收回權限，請點擊 Revoke 輪換房間加密金鑰，使對方無法解密後續任何更新。',
        '點擊執行 Kotlin 或 Dart 時，程式碼會透過 HTTPS 送至 JetBrains（api.kotlinlang.org）或 Compiler Explorer（godbolt.org，搭配 Judge0 CE 自動備援）。若同房他人切換至外部編譯語言，系統在送出前會先跳出一次確認提示。',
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
          mode: '外部 API',
          locality: 'external',
          engine: 'Compiler Explorer（godbolt.org，Dart 3.9.4 AOT）搭配 Judge0 CE 自動備援',
          leavesBrowser: '會 — 執行時經 HTTPS 送出',
        },
        {
          lang: 'Markdown',
          file: 'README.md',
          mode: '共筆文件',
          locality: 'local',
          engine: 'Tiptap v3 + Yjs CRDT 類 Medium 所見即所得共筆（側邊 hover + 浮動工具列、反白浮動格式列、即時 GitHub Gist 嵌入、Doc/Source 切換）',
          leavesBrowser: '不會（僅嵌入公開 Gist URL 時向 api.github.com 讀取）',
        },
      ],
      note: '無論使用哪一種語言，程式碼或 Markdown 文件編輯、游標、繪圖與房間同步全程均以 AES-256-GCM 端對端加密。',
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
