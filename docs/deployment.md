# Deployment & Development

## Local Development

Requires **Node.js 22+** and **npm**.

```bash
npm install
npm run dev
```

Open the local Vite URL printed in the terminal (default `http://localhost:5173`).

## Scripts & Verification

```bash
npm run typecheck      # TypeScript project reference check (tsc -b --noEmit)
npm test               # Run all Vitest unit tests once
npm run test:coverage  # Run Vitest unit tests with V8 LCOV coverage (coverage/lcov.info)
npm run build          # Typecheck and build static production bundle to dist/ (index.html + docs.html)
npm run preview        # Preview production dist/ bundle locally
```

### Dev Container (VS Code & GitHub Codespaces)

Open the repository in VS Code (**Dev Containers: Reopen in Container**) or **GitHub Codespaces** using [`.devcontainer/devcontainer.json`](../.devcontainer/devcontainer.json) (Node.js 22, Git, GitHub CLI, Docker-outside-of-Docker, forwarded ports `5173`/`4173`, and Vitest/Coverage/Tailwind extensions). See [`.devcontainer/README.md`](../.devcontainer/README.md).

### Unit Test Suite

Tests live alongside the modules they cover and run via Vitest (`npm test`):

- `src/lib/snapshot.test.ts` — URL snapshot compression/decompression (all 5 languages + Unicode + malformed input) and room ID sanitization.
- `src/lib/vimCommands.test.ts` — Language alias parsing (`js`, `ts`, `py`, `kt`, `dart`) and `:set` directive evaluation.
- `src/lib/collab.test.ts` — Yjs SyncStep1/SyncStep2 wire protocol, incremental updates, awareness queries, and `CollabSession` lifecycle.
- `src/lib/mqttTransport.test.ts` — MQTT 3.1.1 binary packet codec, variable-byte length encoding, concatenated frame parsing, and sender ID framing.
- `src/lib/defaults.test.ts` — Language metadata completeness, starter templates, room/user generators, and deterministic peer colors.
- `src/runtime/jsFormat.test.ts` — Console value formatting (circular refs, `Map`, `Set`, `BigInt`), ASCII table rendering, and Sucrase TypeScript transpilation.
- `src/runtime/kotlinRunner.test.ts` — Kotlin compiler diagnostic parsing, HTML entity unescaping, runtime exception formatting, and HTTP error handling.
- `src/runtime/dartSandbox.test.ts` — DartPad DDC error propagation, empty payload handling, and abort cleanup.

## Automated GitHub Pages Deployment

The repository includes [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml):

1. On every push to `main` (or manual `workflow_dispatch`), GitHub Actions installs dependencies (`npm ci`), runs `npm run typecheck && npm test`, and builds `./dist`.
2. `vite.config.ts` sets `base: './'`, ensuring all asset and Web Worker URLs resolve cleanly under `https://<username>.github.io/coding-pages/`.
3. Enable deployment once in your repository settings:
   **Settings → Pages → Build and deployment → Source → GitHub Actions**.
