# 多語言執行環境（本地沙盒 vs 外部編譯器 API）

[English](../runtimes.md) | **繁體中文**

`coding-pages` 沒有自建執行後端，並在語言選單與 Output 標頭明確標示每個語言是 **本地瀏覽器沙盒（Local）** 還是 **外部公開編譯器 API（External API）**。

| 程式語言 | 檔名 | 執行模式 | 編譯器 / 沙盒架構 | 按下 Run 會離開瀏覽器嗎？ | 離線可用？ |
| --- | --- | --- | --- | --- | --- |
| **JavaScript** | `main.js` | **本地沙盒** | 瀏覽器原生引擎 + 獨立不透明 `<iframe sandbox="allow-scripts">`（CSP `connect-src 'none'`、15 秒逾時） | **不會** — 100% 本地 | 是 |
| **TypeScript** | `main.ts` | **本地沙盒** | 內建 `sucrase` 轉譯 + 獨立不透明 `<iframe sandbox="allow-scripts">`（CSP `connect-src 'none'`、15 秒逾時） | **不會** — 100% 本地 | 是 |
| **Python** | `main.py` | **本地 Wasm 沙盒** | Pyodide `v0.29.5` (CPython Wasm) 於不透明 `<iframe sandbox="allow-scripts">`（60 秒逾時） | **不會** — 100% 本地 | 快取後可 |
| **Kotlin** | `Main.kt` | **外部編譯器 API** | JetBrains 公開編譯伺服器（`api.kotlinlang.org`） | **會** — 執行時經 HTTPS 送出 | 需網路 |
| **Dart** | `main.dart` | **外部編譯 + 本地沙盒** | Google DartPad DDC（`stable.api.dartpad.dev`）→ 不透明 `<iframe sandbox="allow-scripts">`（`hotRestart()`、20 秒逾時） | **會** — 編譯時經 HTTPS 送出 | 需網路 |

> **隱私說明**：所有語言的程式碼編輯、繪圖與輸出同步全程皆採用 AES-256-GCM 端對端加密。若包含機密程式碼且執行時也不可離開本機，請使用 **JavaScript**、**TypeScript** 或 **Python (Wasm)**。

## 沙盒隔離設計

- **JavaScript / TypeScript（`src/runtime/jsSandbox.ts`）**：每次執行建立全新且不含 `allow-same-origin` 的 `<iframe sandbox="allow-scripts">`，透過獨立 `MessageChannel` 回傳輸出並封鎖網路連線（`connect-src 'none'`），使不受信任的程式碼完全無法存取宿主 `IndexedDB`、`localStorage` 或 `BroadcastChannel`。
- **Python（`src/runtime/pySandbox.ts`）**：首次執行時從 jsDelivr 下載 Pyodide Wasm 至不透明來源沙盒 iframe 並保持熱啟動，支援 `stdout`/`stderr` 即時串流、自動載入套件與 top-level `await`。
- **Kotlin（`src/runtime/kotlinRunner.ts`）**：呼叫 JetBrains 公開 API（支援 CORS），解析編譯錯誤行號、標準輸出與執行期例外，並支援 **Stop** 中止請求。
- **Dart（`src/runtime/dartSandbox.ts`）**：透過 Google DartPad DDC 編譯後在隔離沙盒 iframe 中以 `hotRestart()` 執行，二次執行僅需數百毫秒。
