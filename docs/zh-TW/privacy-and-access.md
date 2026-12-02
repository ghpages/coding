# 隱私加密與存取授權

[English](../privacy-and-access.md) | **繁體中文**

`coding-pages` 透過瀏覽器原生的 **Web Crypto API** 實現端對端加密（E2EE）、房主簽章核准機制與不透明來源執行沙盒，無須任何後端驗證伺服器。

## 預設模式：房主簽章核准（Host Approval 等候室）

每個新建立的房間預設啟用 **Host Approval**（`?room=<id>&access=approval#h=<host-fp>`）：

- 房主瀏覽器產生隨機 **256-bit AES-GCM** 房間金鑰（絕不出現在網址中）。
- 房主同時產生一組 **ECDSA P-256** 簽章金鑰，並將公鑰的 128-bit SHA-256 指紋釘選於網址片段 `#h=`（不透過 HTTP 傳送至伺服器）。
- 採用高熵 CSPRNG 房間 ID 與 **SHA-256 不透明 MQTT Topic**，外部觀察者無法枚舉房間。

### 簽章握手與 SAS 驗證流程

1. **加密等候室**：訪客開啟邀請連結後進入等候室，自動產生臨時 **ECDH P-256** 金鑰對並計算 6 碼 **SAS 驗證碼**（`SHA-256(hostFp || guestPub || roomId)`），送出加入請求。
2. **房主一鍵核准**：房主畫面頂部會跳出核准橫幅（並同步列於 **Room & Access**），顯示訪客名稱與相同的 **6 碼 SAS 驗證碼**，房主可選擇：
   - **Approve · Edit**：以 **ECDH P-256 + HKDF-SHA-256 + AES-256-GCM (AAD)** 單獨加密交付房間金鑰，並附上房主 ECDSA 簽章與單調遞增 `seq`。
   - **Approve · View-only**：交付金鑰並將訪客編輯器設為唯讀（可檢視程式碼、查看歷史與本地執行）。
   - **Deny**：送出簽章拒絕通知，絕不洩漏金鑰。
3. **撤銷權限與自動輪換（Revoke & Re-key）**：
   - 房主可隨時調整成員權限或點擊 **Revoke**。
   - 撤銷時房主立即輪換全新 256-bit AES-GCM 金鑰與不透明 MQTT 主題，並僅重新發送給其餘已核准成員；被撤銷的訪客端會立即清空本地 IndexedDB 內的該房間快取明文。

## 選用模式：E2EE 加密連結（`#k=...`）

房主可在 **Room & Access** 切換至 **E2EE Link** 模式，將 256-bit 金鑰置於網址 `#k=` 片段中（依 HTTP 規範絕不會傳送給伺服器或記錄在存取日誌中）。若切回 **Host Approval**，系統會自動輪換金鑰並將 `#k=` 換成 `#h=`，使舊連結立即失效。

## 誠實揭露的安全邊界

- **防竊聽與防偽造**：由 AES-256-GCM + AAD、IV 重放快取、ECDH + HKDF 與 ECDSA P-256 簽章提供密碼學保護。
- **本地沙盒 vs 外部編譯 API**：JavaScript、TypeScript、Python (Wasm) 100% 於不透明來源 `<iframe sandbox="allow-scripts">` 本地執行；Kotlin 與 Dart 按下 **Run** 時會將程式碼經 HTTPS 送往公開編譯端點（若他人遠端切換為外部編譯語言，系統會先跳出一次確認提示）。
- **View-only 邊界**：因無後端權限過濾伺服器，唯讀模式屬於前端協作保護；若要徹底取消存取權，請點擊 **Revoke** 輪換金鑰。
- **GitHub Pages 同源提醒**：同一個 `<user>.github.io` 網域下的所有靜態專案共用瀏覽器 Origin（`localStorage`/`IndexedDB`），若有最高隔離需求建議使用獨立自訂網域。
