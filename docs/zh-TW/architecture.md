# 系統架構與無後端通訊原理

[English](../architecture.md) | **繁體中文**

`coding-pages` 完整以純靜態檔案部署在 GitHub Pages 上，沒有任何自建後端伺服器或雲端資料庫。

## 系統總覽

```mermaid
flowchart TB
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

  Relay["公開 MQTT-over-WSS 中繼（emqx.io ⇄ mosquitto.org 自動備援）<br/>無法解密內容 · 無法枚舉房間名稱 · 無法偽造房主簽章"]

  BcA -. "同瀏覽器零延遲直連" .- BcB
  CryptoA <-->|"WSS 二進位加密封包（僅傳密文）<br/>Topic: coding-pages/v1/t/<sha256>"| Relay
  CryptoB <-->|"WSS 二進位加密封包（僅傳密文）<br/>Topic: coding-pages/v1/t/<sha256>"| Relay
```

## 為什麼需要公開 Broker？GitHub Pages vs Conclave (WebRTC)

1. **GitHub Pages 本身無法提供即時通訊窗口**
   - GitHub Pages 是純靜態 CDN（僅支援 HTTP GET 下載檔案），無法維持 WebSocket 連線或幫兩端瀏覽器交換封包。
   - 位於家用路由器、公司防火牆或 4G/5G NAT 後方的兩台瀏覽器彼此沒有公網 IP/Port，因此**任何純前端協作網站都必須透過至少一個具備公網 IP/Port 的第三方會合點**。
2. **與 Conclave（WebRTC + PeerJS）的比較**
   - [Conclave](https://conclave-team.github.io/conclave-site/#is-webrtc-secure) 採用 PeerJS + WebRTC DataChannel：握手前**同樣需要一台具公網 IP 的 Signaling Server（PeerJS Server）與 STUN Server** 來交換 SDP 與 ICE 資訊；握手成功後才點對點直連。
   - 在開放家用網路下 WebRTC 直連表現極佳，但在**企業防火牆、VPN、Symmetric NAT 或行動網路**環境下，僅靠 STUN 常會卡在 `ice=checking`，若要穩定穿透仍必須額外架設或付費租用公網 **TURN 中繼伺服器**。
3. **`coding-pages` 的務實加密中繼路線**
   - 所有 Yjs CRDT 狀態（程式碼、共用輸出、繪圖塗鴉、游標）都在瀏覽器端先以 **AES-256-GCM + AAD** 端對端加密，並以 **SHA-256 雜湊的不透明 Topic**（`coding-pages/v1/t/<hash>`）透過標準 TLS WebSocket 走公開 MQTT Broker（`wss://broker.emqx.io:8084/mqtt` 搭配 `wss://test.mosquitto.org:8081/mqtt` 自動切換）。
   - 第三方 Broker 無法解密內容、無法枚舉房間名稱，也無法偽造房主簽章；同時幾乎在任何公司防火牆與 VPN 下都能秒連。
   - 同瀏覽器分頁透過 `BroadcastChannel` 直接零延遲同步（完全不經網路），離線快照 `#s=` 亦完全不依賴任何外部 Broker。

## Yjs CRDT 資料結構與繪圖同步

- **`yText`（`codemirror`）**：多人即時協作的程式碼緩衝區，搭配 `Y.UndoManager` 支援獨立復原/重做。
- **`yMeta`（`meta`）**：同步目前選擇的程式語言。
- **`yOutput` / `yOutputMeta`**：同步執行輸出、執行者名稱/頭像色與耗時（單筆上限 16 KB、保留最新 500 筆）；View-only 訪客僅於本地執行。
- **`yDrawings`（`drawings`）**：類 PyTogether 的即時程式碼覆蓋繪圖與白板筆畫（`pen`、`highlighter`、`arrow`、`rect`），以編輯器捲動相對座標儲存，捲動程式碼時標註緊密跟隨對應行數，並支援切換純淨格點白板。
- **`Awareness`**：即時同步線上成員名單與游標選取範圍（接收端強制過濾合法 `#RRGGBB` 色碼以防 CSS 注入）。

## Undo/Redo、類 Git 編輯歷史與 IndexedDB Sessions

- **Undo / Redo**：編輯器標頭提供可視化按鈕，並綁定 `yUndoManagerKeymap`（`Ctrl/⌘+Z`、`Ctrl/⌘+Shift+Z` / `Ctrl+Y`）。
- **類 Git 閒置自動紀錄（`src/lib/editHistory.ts`、`src/lib/lineDiff.ts`）**：編輯停頓 **3 秒**、執行程式碼前或手動點擊 **Checkpoint** 時，自動計算 LCS 行級差異（`+N -M`）與 7 碼短 hash 存入 IndexedDB（`coding-pages-meta`），可在 **History** 分頁比對統一 Diff 並一鍵還原。
- **IndexedDB 歷史 Sessions（`src/lib/sessionStore.ts`）**：自動記憶開啟過的房間標題、語言、程式碼預覽與存取角色，可在 **Room & Access → Saved Sessions** 快速切換、重新命名、刪除單一房間或清空所有本地資料。
