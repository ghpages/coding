# Privacy, Encryption & Access Control

`coding-pages` uses the browser's native **Web Crypto API** to provide real end-to-end encryption (E2EE) and cryptographic Host Approval without needing a backend authentication server.

## End-to-End Encryption (Default: `E2EE Link`)

- Every new room generates a random **256-bit AES-GCM** key (`src/lib/crypto.ts`) encoded in the URL fragment:
  `?room=<room-id>#k=<base64url-key>`
- Per HTTP specifications, the URL fragment (`#k=...`) is **never sent** to GitHub Pages, proxies, or access logs, and is never used as the MQTT topic name.
- Every Yjs document update and Awareness cursor packet is encrypted with a fresh random 12-byte IV (`AES-256-GCM`) before publishing to the public MQTT WebSocket relay (`src/lib/collab.ts`).
- The public relay only sees authenticated ciphertext bytes. Packets with an invalid or mismatched key are silently rejected.

## Host Approval Mode (Waiting Room)

Hosts can switch a room from **E2EE Link** to **Host Approval** inside the **Room & Access** tab:

1. **Automatic Key Rotation:** Switching to Host Approval generates a brand-new 256-bit room key and removes `#k=...` from the URL (`?room=<id>&access=approval`). Any previously shared `#k=...` link can no longer decrypt future updates.
2. **Cryptographic Waiting Room:** Guests opening `?room=<id>&access=approval` do not have the room key and see the Waiting Room (`src/components/WaitingRoom.tsx`). Their browser generates an ephemeral **ECDH P-256** keypair and sends a knock request with their display name and public key.
3. **One-Click Host Decision:** The host sees an inline Primer approval banner (and pending list in **Room & Access**) with three choices:
   - **Approve · Edit** — wraps `{ roomKey, role: 'editor' }` specifically for the guest's ECDH public key using ephemeral ECDH + AES-256-GCM.
   - **Approve · View-only** — wraps `{ roomKey, role: 'viewer' }` and places the guest's CodeMirror editor into `readOnly` mode (viewers can still read, copy, and run code locally).
   - **Deny** — declines the request without ever sharing the room key.
4. **Role Changes & Revoke + Re-key:**
   - The host can switch an approved guest between **Editor** and **View-only** at any time.
   - Clicking **Revoke** notifies the guest, rotates the room to a brand-new 256-bit AES-GCM key, and re-wraps the new key via ECDH exclusively for remaining approved members—cryptographically preventing the revoked guest from reading future edits.

## Honest Security Boundaries

- **Confidentiality against relay & unapproved guests:** Cryptographically enforced by **AES-256-GCM** and **ECDH P-256**. Unapproved guests and public MQTT brokers cannot decrypt room content.
- **Local vs External Compiler APIs when clicking Run:** **JavaScript**, **TypeScript**, and **Python (Pyodide Wasm)** compile and execute 100% locally inside your browser—source code never leaves your device. **Kotlin** (`api.kotlinlang.org`) and **Dart** (`stable.api.dartpad.dev`) send source code over HTTPS to third-party public compiler endpoints when you click **Run** (clearly marked as `External API` in the UI and detailed in [runtimes.md](runtimes.md)).
- **View-only enforcement:** Because `coding-pages` has no backend authority filtering writes, `View-only` is enforced at the client editor layer (`EditorState.readOnly`) for cooperative collaboration rather than against a malicious client that already holds the room key. Revoking access rotates the room key cryptographically.
- **Host identity:** Stored per-room in the creator's browser `localStorage` (`coding-pages:host:<roomId>`) so the host retains authority across page reloads.
