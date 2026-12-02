# coding-pages 繁體中文文件

[English](../README.md) | **繁體中文** · [GitHub Pages 互動介紹與文件站 (`docs.html`)](https://ghpages.github.io/coding/docs.html)

歡迎閱讀 **coding-pages** 完整文件 — 專為 GitHub Pages 打造的零後端、端對端加密即時協作程式編輯器，內建類 PyTogether 程式碼覆蓋繪圖與白板、類 Git 編輯歷史、IndexedDB 歷史工作階段、選用 Vim 鍵位與多語言瀏覽器沙盒。

## 文件目錄

- **[系統架構與無後端 P2P / Broker 原理](architecture.md)** — 說明為何 GitHub Pages 需要公網會合點、與 Conclave (WebRTC + PeerJS) 的深入比較、Yjs CRDT（程式碼、共用輸出、繪圖塗鴉）、IndexedDB Sessions 與類 Git 編輯歷史。
- **[隱私加密與存取授權](privacy-and-access.md)** — AES-256-GCM + AAD 端對端加密、ECDSA 簽章房主核准等候室與 6 碼 SAS 驗證碼、ECDH + HKDF 金鑰交付、Editor/View-only 權限與撤銷輪換。
- **[多語言執行環境（本地沙盒 vs 外部 API）](runtimes.md)** — JavaScript、TypeScript、Python (Pyodide Wasm)、Dart 不透明來源沙盒與 Kotlin 公開編譯器 API 說明。
- **[Vim Ex 指令與全域快捷鍵](vim-commands.md)** — 內建 Ex 指令（`:w`、`:run`、`:clear`、`:lang`、`:set`、`:share`、`:help`）與全域快捷鍵（含 Undo/Redo）。
- **[本地開發、測試與 GitHub Pages 部署](deployment.md)** — 本地啟動、Vitest 測試清單與最小權限 GitHub Actions 自動部署流程。
