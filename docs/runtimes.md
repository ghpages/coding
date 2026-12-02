# Language Runtimes

`coding-pages` requires **no backend server of its own** (static GitHub Pages hosting only), and clearly distinguishes between **100% in-browser local runtimes** and **external public compiler APIs** in both the language selector and Output header.

| Language | File | Execution Mode | Compiler / Engine | Source Code Leaves Browser on Run? | Offline? |
| --- | --- | --- | --- | --- | --- |
| **JavaScript** | `main.js` | **Local (In-Browser)** | Native browser JS engine in Web Worker (`jsWorker.ts`) | **No** — stays 100% local | Yes |
| **TypeScript** | `main.ts` | **Local (In-Browser)** | Bundled `sucrase` transpiler + Web Worker (`jsWorker.ts`) | **No** — stays 100% local | Yes |
| **Python** | `main.py` | **Local (In-Browser Wasm)** | Pyodide `v0.29.5` Wasm in Web Worker (`pyWorker.ts`, runtime fetched once from jsDelivr CDN) | **No** — stays 100% local | After CDN cache |
| **Kotlin** | `Main.kt` | **External Compiler API** | JetBrains public compiler server (`api.kotlinlang.org`, `kotlinRunner.ts`) | **Yes** — sent over HTTPS on Run | Requires network |
| **Dart** | `main.dart` | **External Compile API + Local Sandbox** | Google DartPad DDC (`stable.api.dartpad.dev`) + sandboxed `<iframe>` (`dartSandbox.ts`) | **Yes** — sent over HTTPS to compile on Run | Requires network |

> **Privacy note:** Room collaboration and cursor sync are always end-to-end encrypted (`AES-256-GCM`) regardless of language. However, clicking **Run** on **Kotlin** or **Dart** transmits the buffer to JetBrains' or Google's public compiler endpoint over HTTPS. Keep sensitive/proprietary code on the local in-browser runtimes (**JavaScript**, **TypeScript**, **Python**), or self-host [`kotlin-compiler-server`](https://github.com/JetBrains/kotlin-compiler-server) / [`dart_services`](https://github.com/dart-lang/dart-pad/tree/main/pkgs/dart_services) if needed.

## JavaScript & TypeScript (`src/runtime/jsWorker.ts`, `src/runtime/jsFormat.ts`)

- Runs inside a dedicated ES-module Web Worker so infinite loops never freeze the UI; clicking **Stop** terminates and discards the worker.
- TypeScript is transpiled locally in <1ms using `sucrase` (`transforms: ['typescript']`).
- Executes inside an `AsyncFunction` wrapper so top-level `await` works out of the box.
- Captures `console.log`, `info`, `warn`, `error`, `debug`, `dir`, `table` (rendered as Unicode box tables), `assert`, `time`/`timeEnd`, and `clear`, handling circular references, `Map`, `Set`, `BigInt`, `Date`, `RegExp`, and `Error`.

## Python (`src/runtime/pyWorker.ts`)

- Lazily downloads Pyodide (`https://cdn.jsdelivr.net/pyodide/v0.29.5/full/pyodide.mjs`) only when Python is first executed, then keeps the Wasm runtime warm in the worker for subsequent runs.
- Streams `stdout` and `stderr` via `pyodide.setStdout` / `pyodide.setStderr`.
- Automatically calls `pyodide.loadPackagesFromImports(code)` so built-in Pyodide packages (e.g., `numpy`) load automatically when imported.
- Executes each run in a fresh `__main__` globals dictionary via `runPythonAsync` so top-level `await` works without leaking state across runs.

## Kotlin (`src/runtime/kotlinRunner.ts`)

- Sends `{ args: "", files: [{ name: "File.kt", text: code }] }` to JetBrains' public Kotlin Playground backend (`POST https://api.kotlinlang.org/api/compiler/run`), which serves `Access-Control-Allow-Origin: *` for direct browser execution from GitHub Pages.
- Parses compiler diagnostics (`ERROR` / `WARNING` / `INFO` with 1-based `File.kt:line:col`), decodes `<outStream>` / `<errStream>` streams, and formats uncaught JVM runtime exceptions while filtering internal reflection frames.
- Clicking **Stop** cancels the in-flight request via `AbortController`.

## Dart (`src/runtime/dartSandbox.ts`)

- Compiles Dart 3 code via Google's public DartPad DDC endpoint (`POST https://stable.api.dartpad.dev/api/v3/compileNewDDC`, CORS-enabled).
- Compiler errors return immediately with line/column diagnostics before loading the SDK.
- On the first successful compile, loads official `ddc_module_loader.js` and `dart_sdk.js` inside a hidden, origin-isolated `<iframe sandbox="allow-scripts">` (no `allow-same-origin`, preventing access to parent storage or DOM).
- Hooks `window.dartPrint` to stream `print()` output back via `postMessage`.
- Subsequent runs reuse the already-loaded Dart SDK via `dartDevEmbedder.hotRestart()`, reducing compile + run latency to a few hundred milliseconds.
- Clicking **Stop** aborts any pending compile request and tears down the sandboxed iframe.
