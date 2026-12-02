# Language Runtimes

`coding-pages` supports five languages coordinated by `RuntimeRunner` (`src/runtime/runner.ts`). Every runtime supports cancellation via the **Stop** button and streams output into the right-hand **Output** console.

| Language | File | Compiler / Engine | Execution Environment | Offline? |
| --- | --- | --- | --- | --- |
| **JavaScript** | `main.js` | Native browser V8/JSC/SpiderMonkey | Dedicated Web Worker (`jsWorker.ts`) | Yes |
| **TypeScript** | `main.ts` | `sucrase` (bundled, type-stripping) | Dedicated Web Worker (`jsWorker.ts`) | Yes |
| **Python** | `main.py` | Pyodide `v0.29.5` (CPython Wasm, lazy CDN) | Dedicated Web Worker (`pyWorker.ts`) | After cache |
| **Kotlin** | `Main.kt` | JetBrains Kotlin Compiler Server API | `api.kotlinlang.org` (`kotlinRunner.ts`) | Requires network |
| **Dart** | `main.dart` | DartPad DDC (`stable.api.dartpad.dev`) | Sandboxed `<iframe>` (`dartSandbox.ts`) | Requires network |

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
