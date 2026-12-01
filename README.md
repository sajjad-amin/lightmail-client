# LightMailClient

A fast, low-memory (~12 MB RSS), single-binary webmail client built on standard JMAP (**RFC 8620 / RFC 8621**) using Rust (Axum + SQLite) and React (Vite + TypeScript + Tailwind CSS + shadcn/ui). Works with Stalwart Mail Server and any standard JMAP-compliant mail server.

---

## Core Features

- **Multi-Account Sessions:** Sign in to multiple accounts (`/u/0`, `/u/1`, ...) in a single browser session backed by an encrypted credential vault (SQLite WAL + AES-256-GCM) with live per-account unread badges.
- **Conversation Threading & Composer:** Gmail-style thread stacking, automatic quote collapsing (`•••`), inline Reply / Reply All / Forward, draft auto-save & resume, and a desktop fullscreen composer mode.
- **Attachments & Inline Images:** Streaming uploads and downloads with zero server disk buffering, clipboard/toolbar inline `cid:` image paste, safe raster image & `blob:` PDF preview modal, and download confirmation warnings for potentially risky file types.
- **Real-Time Sync:** Live inbox updates via JMAP `EventSource` (SSE).
- **Folders & Multi-Labeling:** Full custom folder/label CRUD (`Mailbox/set`), drag-and-drop and keyboard/button reordering, and instant folder filtering.
- **Advanced Search:** Gmail-style search operators (`from:`, `to:`, `subject:`, `has:attachment`, `larger:`, `smaller:`, `after:`, `before:`, `is:unread`, `is:read`, `is:starred`, `in:all`) plus an interactive search filter popover.
- **Identity Management:** View, create, and update sender display name, `Reply-To`, and HTML/plain-text signatures (`Identity/get`, `Identity/set`).
- **Security Inspector & Raw Source:** Per-message SPF, DKIM, DMARC, TLS hop detection, `Mailed-by`, `Signed-by`, and a styled **Show Original** RFC 5322 raw source viewer with `.eml` download.
- **Responsive UI & Accessibility:** Mobile slide-over drawer, Dark/Light themes, persistent Full UI / Text-Only zoom scaling (`90%–130%`), and full keyboard shortcut navigation.
- **Configurable Branding:** Custom app title, logo, favicon (external URL or local file), optional admin link, and mount subpath via `.env`.

---

## Architecture & Security

- **Single Binary Deployment:** The compiled React SPA (`frontend/dist`) is embedded directly into the Rust binary via `rust-embed`. Uses bundled SQLite (`sqlx`) and pure-Rust TLS (`rustls` — zero OpenSSL dependency).
- **Startup Resilience:** Performs zero network calls to the JMAP server at startup. If the upstream mail server is unreachable or restarting, API routes degrade gracefully with `503 Service Unavailable` (`mail_server_unavailable`) without logging users out, and the SSE stream reconnects automatically.
- **HTML & Blob Hardening:**
  - HTML email bodies are sanitized with `DOMPurify` and rendered inside a scriptless `<iframe sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox">` with `CSP: script-src 'none'`.
  - Remote images and CSS `url(...)` / `@import` resources are blocked by default until explicitly allowed per message.
  - `/api/u/:slot/blobs/:blobId` forces `Content-Disposition: attachment` and `Content-Security-Policy: default-src 'none'; sandbox` for all non-raster files (including PDF, SVG, and HTML).
  - Streaming uploads enforce `MAX_UPLOAD_MB` and the JMAP session `maxSizeUpload` limit (`413 Payload Too Large`).
- **Session & Request Security:** `HttpOnly; SameSite=Lax` opaque session cookies (SHA-256 hashed in SQLite), `Sec-Fetch-Site` + `Origin`/`Host` CSRF validation on state-changing requests, and per-IP login rate limiting (`429 Too Many Requests`).

---

## Configuration (`.env` Reference)

Copy `.env.example` to `.env` in the working directory:

```bash
cp .env.example .env
```

Generate a 32-byte `SESSION_ENCRYPTION_KEY`:

```bash
openssl rand -hex 32
```

| Variable | Default | Description |
| :--- | :--- | :--- |
| `APP_NAME` | `LightMail` | Application title shown in the UI and `<title>`. |
| `APP_BASE_PATH` | `/mail` | Mount subpath (e.g. `/mail` or `/` for root). |
| `APP_LOGO` | `""` | External `https://...` URL or local file path next to `.env` (e.g. `./logo.png`). |
| `APP_FAVICON` | `""` | External `https://...` URL or local file path next to `.env` (e.g. `./favicon.ico`). |
| `ADMIN_PANEL_URL` | `""` | Optional external link shown in the sidebar footer. |
| `BIND_ADDR` | `127.0.0.1:3000` | Listen address for the Rust HTTP server. |
| `JMAP_INTERNAL_URL` | `http://127.0.0.1:8080` | Internal base URL of the upstream JMAP server (must serve `/.well-known/jmap`). |
| `DATABASE_URL` | `sqlite:./data/lightmail.db?mode=rwc` | SQLite vault database path (parent directory is auto-created). |
| `SESSION_ENCRYPTION_KEY` | *(required)* | 32-byte AES-256-GCM key (64 hex chars or 44-char base64). |
| `COOKIE_SECURE` | `true` | Set `false` for local HTTP development; keep `true` behind HTTPS. |
| `SESSION_TTL_DAYS` | `30` | Browser session lifetime in days. |
| `MAX_UPLOAD_MB` | `25` | Maximum attachment upload size in MB (capped by JMAP `maxSizeUpload` if smaller). |

To use local branding assets, place `logo.png` or `favicon.ico` alongside `.env` and set `APP_LOGO="./logo.png"` / `APP_FAVICON="./favicon.ico"`.

---

## Local Development & Testing

### Backend (Rust)

```bash
# Run unit and integration tests
cargo test

# Run the BFF server (reads .env in the current directory)
cargo run
```

### Frontend (React + Vite)

```bash
cd frontend
npm install

# Start Vite dev server on :5173 (proxies /api and /mail/api to BIND_ADDR)
npm run dev

# Run Vitest suite
npm run test

# Type-check and build production bundle (embedded by cargo build)
npm run build
```

If your backend runs on a non-default port during local development, set `VITE_API_PROXY_TARGET=http://127.0.0.1:<port>` before `npm run dev`.

---

## Building & Self-Hosting

### Native Release Build

```bash
npm --prefix frontend run build
cargo build --release
```

The resulting binary at `target/release/lightmail-client` contains the entire frontend and requires only `.env` (and optional local logo/favicon files) at runtime.

### Cross-Compiling (macOS to Linux `x86_64`)

```bash
npm --prefix frontend run build
cargo zigbuild --release --target x86_64-unknown-linux-gnu.2.39
```

### Deployment Templates

Reference templates are provided in `deploy/`:
- [deploy/lightmail.service.example](deploy/lightmail.service.example) — hardened `systemd` unit file for `/opt/lightmail`.
- [deploy/nginx-subpath.conf.example](deploy/nginx-subpath.conf.example) — Nginx reverse proxy config for `/mail/` including SSE buffering overrides and upload limits.

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `c` | Compose new message |
| `/` | Focus search bar |
| `j` / `k` | Next / previous conversation |
| `e` | Archive selected conversation |
| `#` | Move selected conversation to Trash |
| `r` | Reply |
| `a` | Reply All |
| `f` | Forward |
| `Ctrl/Cmd + Enter` | Send message (when composing) |
| `Escape` | Close modal or back to list |
| `?` | Toggle keyboard shortcuts help |
