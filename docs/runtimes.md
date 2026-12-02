# Language Runtimes

`coding-pages` requires **no backend server of its own** (static GitHub Pages hosting only), and clearly distinguishes between **100% in-browser local sandboxes** and **external public compiler APIs** in both the language selector and Output header.

| Language | File | Execution Mode | Compiler / Sandbox | Source Code Leaves Browser on Run? | Offline? |
| --- | --- | --- | --- | --- | --- |
| **JavaScript** | `main.js` | **Local (In-Browser)** | Native browser JS engine in fresh opaque-origin `<iframe sandbox="allow-scripts">` (`jsSandbox.ts`, CSP `connect-src 'none'`, 15s timeout) | **No** — stays 100% local | Yes |
| **TypeScript** | `main.ts` | **Local (In-Browser)** | Bundled `sucrase` transpiler + fresh opaque-origin `<iframe sandbox="allow-scripts">` (`jsSandbox.ts`, CSP `connect-src 'none'`, 15s timeout) | **No** — stays 100% local | Yes |
| **Python** | `main.py` | **Local (In-Browser Wasm)** | Pyodide `v0.29.5` Wasm in opaque-origin `<iframe sandbox="allow-scripts">` (`pySandbox.ts`, 60s timeout, runtime fetched once from jsDelivr CDN) | **No** — stays 100% local | After CDN cache |
| **Kotlin** | `Main.kt` | **External Compiler API** | JetBrains public compiler server (`api.kotlinlang.org`, `kotlinRunner.ts`) | **Yes** — sent over HTTPS on Run | Requires network |
| **Dart** | `main.dart` | **External Compile API + Local Sandbox** | Google DartPad DDC (`stable.api.dartpad.dev`) + opaque-origin `<iframe sandbox="allow-scripts">` (`dartSandbox.ts`, CSP `connect-src 'none'`, 20s timeout) | **Yes** — sent over HTTPS to compile on Run | Requires network |

> **Privacy note:** Room collaboration and cursor sync are always end-to-end encrypted (`AES-256-GCM`) regardless of language. However, clicking **Run** on **Kotlin** or **Dart** transmits the buffer to JetBrains' or Google's public compiler endpoint over HTTPS. If another participant switches the room to Kotlin or Dart, `coding-pages` displays a one-time confirmation banner before sending code over HTTPS.

## JavaScript & TypeScript (`src/runtime/jsSandbox.ts`, `src/runtime/jsFormat.ts`)

- TypeScript is transpiled locally in <1ms via `sucrase` (`transforms: ['typescript']`) before being sent to the sandbox.
- Executes inside a **fresh opaque-origin `<iframe sandbox="allow-scripts">`** (no `allow-same-origin`) with a strict inner CSP (`connect-src 'none'; img-src 'none'; frame-src 'none'`) and communicates over a dedicated `MessageChannel`. Untrusted code has zero access to host origin `IndexedDB`, `localStorage`, `BroadcastChannel`, or external network endpoints.
- Supports top-level `await` via `AsyncFunction`, enforces a 15-second timeout, tears down cleanly after every run or **Stop**, and formats `console.log`, `info`, `warn`, `error`, `debug`, `dir`, `table`, `assert`, `time`/`timeEnd`, and `clear` (preserving active shared run telemetry).

## Python (`src/runtime/pySandbox.ts`)

- Runs Pyodide (`https://cdn.jsdelivr.net/pyodide/v0.29.5/full/pyodide.mjs`) inside an **opaque-origin `<iframe sandbox="allow-scripts">`** (no `allow-same-origin`) over a private `MessageChannel`, so untrusted Python / `js` bridge code cannot touch host origin IndexedDB or `localStorage`.
- Lazily downloads Pyodide on first Python run, keeps the sandbox warm for fast subsequent runs, and enforces a 60-second execution timeout.
- Streams `stdout` and `stderr`, auto-loads imported Pyodide packages (`loadPackagesFromImports`), and runs each invocation in a clean `__main__` globals dict via `runPythonAsync`.

## Kotlin (`src/runtime/kotlinRunner.ts`)

- Sends `{ args: "", files: [{ name: "File.kt", text: code }] }` to JetBrains' public Kotlin Playground backend (`POST https://api.kotlinlang.org/api/compiler/run`), which serves `Access-Control-Allow-Origin: *`.
- Parses compiler diagnostics (`ERROR` / `WARNING` / `INFO` with 1-based `File.kt:line:col`), decodes `<outStream>` / `<errStream>`, and formats uncaught JVM runtime exceptions while filtering internal reflection frames.
- Clicking **Stop** cancels the in-flight request via `AbortController`.

## Dart (`src/runtime/dartSandbox.ts`)

- Compiles Dart 3 code via Google's public DartPad DDC endpoint (`POST https://stable.api.dartpad.dev/api/v3/compileNewDDC`, CORS-enabled).
- Loads official `ddc_module_loader.js` and `dart_sdk.js` inside a hidden, opaque-origin `<iframe sandbox="allow-scripts">` with inner CSP (`connect-src 'none'; img-src 'none'`), strict `event.source` verification on both sides, and a 20-second execution timeout.
- Subsequent runs reuse the loaded Dart SDK via `dartDevEmbedder.hotRestart()` for sub-second reruns.
- Clicking **Stop** aborts any pending compile request and tears down the sandboxed iframe.
