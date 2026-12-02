# coding-pages

[English](README.md) | **繁體中文** · [立即開啟線上編輯器](https://ghpages.github.io/coding/) · [互動介紹頁與文件](https://ghpages.github.io/coding/docs.html) · [MCP Page](https://ghpages.github.io/coding/mcp.html)

[![Devcontainer](https://img.shields.io/badge/devcontainer-ready-blue.svg)](.devcontainer/README.md)

專為 **GitHub Pages** 打造的零後端即時協作程式編輯器，採用 **GitHub Primer + shadcn/ui** 設計語言，內建 **端對端加密（AES-256-GCM）**、**ECDSA 簽章房主核准與 SAS 驗證碼**、**類 PyTogether 程式碼覆蓋繪圖與白板**、**IndexedDB 歷史工作階段記憶**、**Undo/Redo 與類 Git 編輯歷史（Diff 比對與還原）**、**選用 Vim 鍵位**、**離線壓縮快照連結**，以及 **JavaScript / TypeScript / Python (Pyodide Wasm) / Kotlin / Dart** 五種語言執行環境。

## 核心特色

- **即時程式碼覆蓋繪圖與白板（純無後端 Yjs CRDT）**
  - 點擊編輯器標頭的 **Draw** 按鈕，即可使用 **畫筆（Pen）**、**螢光筆（Highlighter）**、**箭頭（Arrow）**、**方框（Box）** 與 **橡皮擦（Eraser）** 直接在程式碼上方進行邏輯流程標註，並隨程式碼捲動自動對齊行數！
  - 在繪圖工具列點選 **Board**，可一鍵切換成純淨格點白板繪製資料結構與架構圖。
  - 所有筆畫直接存於同一個 **AES-256-GCM 加密** 的 `Y.Doc`（`yDrawings`）並寫入 IndexedDB，無須任何額外伺服器。
- **CodeMirror 6 + Undo/Redo + 類 Git 編輯歷史**
  - 編輯器標頭提供可視化 **Undo**（`Ctrl/⌘+Z`）與 **Redo**（`Ctrl/⌘+Shift+Z` / `Ctrl+Y`），由 `Y.UndoManager` 驅動，多人協作時僅復原自己的修改。
  - **類 Git 編輯歷史（`History` 分頁）：** 編輯停頓 **3 秒** 自動產生版本紀錄存於 IndexedDB；按下 Run 前亦會自動存檔，並可隨時建立帶註解的手動 **Checkpoint**。
  - **統一 Diff 比對與一鍵還原：** 支援檢視每筆紀錄的 **Commit diff**（與前一版比較）或 **vs Current**（與目前內容比較），並可一鍵 **Restore** 取回任何歷史版本。
- **IndexedDB 歷史 Coding Sessions**
  - 自動將建立或加入過的房間記憶於瀏覽器本地 IndexedDB（`Room & Access` → **Saved Sessions**），顯示程式碼預覽與語言標籤，支援一鍵切換、重新命名、單筆刪除（同步清掉房間 Yjs 資料）與一鍵 **Clear all** 清空本地資料與金鑰。
- **選用 Vim 模式（`@replit/codemirror-vim`）**
  - 預設為標準編輯模式（`STANDARD`），隨時可點擊工具列 **Vim** 按鈕啟用 Vim 鍵位與 Ex 指令（`:w`、`:run`、`:clear`、`:lang`、`:set`、`:share`、`:help`）。
- **為什麼 GitHub Pages 需要公開 Broker？（與 Conclave WebRTC P2P 比較）**
  - GitHub Pages 僅為純靜態檔案伺服器（只支援 HTTP GET），無法開立 WebSocket 或作為兩端瀏覽器交換連線資訊的窗口。即使是採用 WebRTC + PeerJS 的 Conclave，在握手階段仍需具備公網 IP/Port 的 **Signaling Server + STUN**，且在公司防火牆或嚴格 NAT 下若無 **TURN 中繼伺服器** 容易卡在 `ice=checking`。
  - `coding-pages` 選擇在瀏覽器端先將所有 Yjs CRDT 資料以 **AES-256-GCM + AAD** 端對端加密，並使用 **SHA-256 雜湊的不透明 Topic** 經標準 TLS WebSocket 透過公開 MQTT Broker（`broker.emqx.io` 搭配 `test.mosquitto.org` 自動備援）傳輸，兼顧高穿透率與密碼學隱私（Broker 僅見密文）；同瀏覽器分頁則走 `BroadcastChannel` 零延遲同步。詳見 [系統架構與 P2P 原理](docs/zh-TW/architecture.md)。
- **隱私授權、簽章等候室與不透明來源沙盒**
  - 新房間預設啟用 **Host Approval（房主核准等候室）**（`?room=<id>&access=approval#h=<host-fp>`），搭配 **ECDSA P-256** 簽章、**6 碼 SAS 驗證碼**、**ECDH P-256 + HKDF-SHA-256** 金鑰交換、**Editor / View-only** 權限，以及 **Revoke & Re-key**（撤銷時同時清空訪客端本地 IndexedDB）。
- **五種程式語言執行環境（本地沙盒 vs 外部編譯器 API）**

  | 程式語言 | 執行模式 | 編譯器 / 沙盒引擎 | 按下 Run 會離開瀏覽器嗎？ |
  | --- | --- | --- | --- |
  | **JavaScript** | **本地瀏覽器沙盒** | 原生 JS 引擎於不透明 `<iframe sandbox="allow-scripts">`（CSP 封鎖網路） | **不會** — 100% 本地 |
  | **TypeScript** | **本地瀏覽器沙盒** | 內建 `sucrase` 轉譯 + 不透明 `<iframe sandbox="allow-scripts">`（CSP 封鎖網路） | **不會** — 100% 本地 |
  | **Python** | **本地 Wasm 沙盒** | Pyodide `v0.29.5` (CPython Wasm) 於不透明 `<iframe sandbox="allow-scripts">` | **不會** — 100% 本地 |
  | **Kotlin** | **外部編譯器 API** | JetBrains 公開編譯伺服器（`api.kotlinlang.org`） | **會** — 執行時經 HTTPS 送出 |
  | **Dart** | **外部編譯 + 本地沙盒** | Google DartPad DDC（`stable.api.dartpad.dev`）→ 不透明 `<iframe sandbox="allow-scripts">`（`hotRestart()`） | **會** — 編譯時經 HTTPS 送出 |

## 本地開發與測試

```bash
npm install
npm run dev
```

- 線上編輯器：`http://localhost:5173/`
- 互動介紹頁與說明文件：`http://localhost:5173/docs.html`

```bash
npm run typecheck
npm test
npm run build
```

## 完整文件

- **GitHub Pages 互動介紹與文件站（中/英切換）：** [`docs.html`](https://ghpages.github.io/coding/docs.html)
- **繁體中文 Markdown 文件：** [`docs/zh-TW/`](docs/zh-TW/README.md)
  - [系統架構與無後端 P2P / Broker 原理](docs/zh-TW/architecture.md)
  - [隱私加密與存取授權](docs/zh-TW/privacy-and-access.md)
  - [多語言執行環境（本地沙盒 vs 外部 API）](docs/zh-TW/runtimes.md)
  - [Vim Ex 指令與全域快捷鍵](docs/zh-TW/vim-commands.md)
  - [本地開發、測試與 GitHub Pages 部署](docs/zh-TW/deployment.md)
- **English Markdown Docs:** [`docs/`](docs/README.md)
