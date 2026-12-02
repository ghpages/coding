# coding-pages Dev Container

This directory provides the standard [Development Container](https://containers.dev/) configuration for developing and testing **coding-pages**.

## Quick Start

### Option 1: GitHub Codespaces
1. Open the [ghpages/coding repository](https://github.com/ghpages/coding).
2. Click **Code** → **Codespaces** → **Create codespace on main**.
3. Node.js 22, Git, GitHub CLI (`gh`), dependencies, and VS Code extensions install automatically.

### Option 2: VS Code Dev Containers
1. Install [Docker Desktop](https://www.docker.com/) and the [Dev Containers extension](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers).
2. Open this repository in VS Code.
3. Run **Dev Containers: Reopen in Container** from the Command Palette (`F1` / `Cmd+Shift+P`).

### Option 3: Dev Container CLI
```bash
npm install -g @devcontainers/cli
devcontainer up --workspace-folder .
```

## Included Environment
- **Node.js 22 LTS (Debian Bookworm)** + TypeScript
- **Git & GitHub CLI (`gh`)** + **Docker-outside-of-Docker**
- **Forwarded Ports**:
  - `5173` — Vite dev server (`npm run dev`, pad at `/` and bilingual docs at `/docs.html`)
  - `4173` — Vite production preview (`npm run preview`)
- **VS Code Extensions**: ESLint, Prettier, Tailwind CSS IntelliSense, Vitest Explorer, Coverage Gutters, GitLens
- **Automatic Setup**: Runs `npm ci && npm run build` on container creation

## Common Commands Inside the Container
```bash
npm run dev            # Start Vite dev server on :5173
npm run typecheck      # Run TypeScript check
npm test               # Run Vitest unit tests
npm run test:coverage  # Run Vitest with V8 LCOV coverage
```
