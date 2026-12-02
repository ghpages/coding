# 本地開發、測試與 GitHub Pages 部署

[English](../deployment.md) | **繁體中文**

## 本地開發

需要 **Node.js 22+** 與 **npm**。

```bash
npm install
npm run dev
```

- 協作編輯器：`http://localhost:5173/`
- 互動介紹與文件站：`http://localhost:5173/docs.html`

## 常用驗證與建置指令

```bash
npm run typecheck      # TypeScript 型別檢查（tsc -b --noEmit）
npm test               # 執行全部 Vitest 單元測試
npm run test:coverage  # 執行 Vitest 並產生 V8 LCOV 覆蓋率報告（coverage/lcov.info）
npm run build          # 型別檢查並建置多頁靜態產物至 dist/（index.html + docs.html）
npm run preview        # 本地預覽 dist/ 正式建置版本
```

## Dev Container（VS Code / GitHub Codespaces）

專案內建 [`.devcontainer/devcontainer.json`](../../.devcontainer/devcontainer.json)（Node.js 22、Git、GitHub CLI、Docker-outside-of-Docker、預轉發 `5173`/`4173` 埠與 Vitest / Coverage Gutters / Tailwind 擴充套件），可一鍵在 **GitHub Codespaces** 或 **VS Code Dev Containers** 開啟開發。詳見 [`.devcontainer/README.md`](../../.devcontainer/README.md)。

## GitHub Pages 自動化部署

專案內建最小權限 GitHub Actions 工作流程 [`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml)：

1. 每次推送至 `main` 分支（或手動觸發 `workflow_dispatch`），`build` 工作僅以 `contents: read` 權限執行 `npm ci`、`npm run typecheck && npm test` 與 `npm run build`。
2. 獨立的 `deploy` 工作才申請 `pages: write` 與 `id-token: write`，自動將 `./dist` 發佈至 GitHub Pages。
3. 只需在 GitHub Repository 的 **Settings → Pages → Build and deployment → Source** 選擇 **GitHub Actions** 即可啟用。
