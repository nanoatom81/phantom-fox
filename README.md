# 🦊 Phantom Fox

**Stealth headless browser server for AI agents** — fingerprint spoofing, bot detection evasion, and a clean REST API with accessibility snapshots.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js >=18](https://img.shields.io/badge/node-%3E%3D18-green.svg)](https://nodejs.org/)

---

## Why It Exists

AI agents need to browse the real web. Standard Playwright/Puppeteer get fingerprinted — `navigator.webdriver` is `true`, WebGL renderers say "SwiftShader", and automation extensions are detectable.

**Phantom Fox** spoofs the browser fingerprint at the JavaScript level before any site script runs:

| Surface | What We Spoof |
|---|---|
| `navigator` | `userAgent`, `platform`, `hardwareConcurrency`, `deviceMemory`, `webdriver=false`, `languages` |
| `screen` | `width`, `height`, `availWidth`, `availHeight`, `colorDepth` |
| WebGL | `UNMASKED_VENDOR_WEBGL`, `UNMASKED_RENDERER_WEBGL` (real GPU names), `MAX_TEXTURE_SIZE`, viewport dims |
| Canvas | Subtle per-pixel alpha noise — stable per-session but unique across sessions |
| AudioContext | `sampleRate`, `baseLatency`, analyser frequency noise |
| WebRTC | ICE server filtering to prevent local IP leaks |
| Plugins/MimeTypes | Realistic Chrome plugin set (PDF Viewer, etc.) |
| Chrome runtime | `window.chrome.runtime`, `loadTimes()`, `csi()` — the props headless detection checks |
| Permissions API | `navigator.permissions.query` returns `prompt` for notifications |
| TLS / HTTP headers | Realistic `Sec-Ch-Ua`, `Sec-Fetch-*`, `Accept-Language` headers |

Each tab gets its **own coherent fingerprint** — if the screen is 1920×1080, the window won't be 2560×1440.

---

## Quick Start

```bash
git clone https://github.com/michaelmartin/phantom-fox && cd phantom-fox
npm install        # installs Chromium via Playwright
npm start
# → http://localhost:9377
```

### With API Key

```bash
PHANTOM_FOX_API_KEY=your-secret-key npm start
```

All requests then require `x-api-key: your-secret-key` header.

---

## API Reference

### Base URL
```
http://localhost:9377
```

### Tab Lifecycle

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/tabs` | Create tab with optional URL, proxy, cookies, fingerprint |
| `GET` | `/tabs?userId=X` | List open tabs |
| `GET` | `/tabs/:id` | Get tab info + stats |
| `DELETE` | `/tabs/:id` | Close tab |
| `DELETE` | `/tabs/user/:userId` | Close all tabs for a user |

### Navigation & Content

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/tabs/:id/navigate` | Navigate to URL |
| `GET` | `/tabs/:id/snapshot` | Accessibility-tree snapshot with element refs |
| `GET` | `/tabs/:id/content?type=text\|html` | Get page content |
| `GET` | `/tabs/:id/screenshot?fullPage=true` | Take screenshot (base64 PNG) |
| `POST` | `/tabs/:id/evaluate` | Evaluate JavaScript in page |
| `POST` | `/tabs/:id/extract` | Structured extraction with schema/refs |
| `POST` | `/tabs/:id/wait` | Wait for text/time/load |

### Interaction

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/tabs/:id/click` | Click element by ref (`{"ref": "e5"}`) or CSS selector |
| `POST` | `/tabs/:id/type` | Type text into element (`{"ref": "e3", "text": "hello", "pressEnter": true}`) |
| `POST` | `/tabs/:id/scroll` | Scroll page or scroll to element |

### Cookies

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/tabs/:id/cookies` | Add cookies to context |
| `GET` | `/tabs/:id/cookies` | Get cookies from context |

### System

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/health` | Health check |
| `GET` | `/openapi.json` | OpenAPI 3.0 spec |

---

## Usage Examples

### Create a tab and navigate

```bash
# Create tab with a custom fingerprint
curl -X POST http://localhost:9377/tabs \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com",
    "userId": "agent-1",
    "fingerprintOverrides": {
      "os": "macos",
      "timezone": "Asia/Singapore"
    }
  }'
```

Response:
```json
{
  "tabId": "tab_1234567890_abc123",
  "url": "https://example.com",
  "fingerprint": {
    "os": "macos",
    "userAgent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)...",
    "languages": ["en-SG", "en"],
    "timezone": "Asia/Singapore",
    "screen": { "width": 1920, "height": 1080 },
    "hardwareConcurrency": 8,
    "deviceMemory": 16,
    "gpu": {
      "vendor": "Google Inc. (Apple)",
      "renderer": "ANGLE (Apple, ANGLE Metal Renderer: Apple M2...)"
    }
  }
}
```

### Take a snapshot

```bash
curl http://localhost:9377/tabs/TAB_ID/snapshot
```

Returns an accessibility tree with element refs:
```
[e1]  document: ""
  [e2]  heading: "Welcome to Example.com"
  [e3]* link: "Sign In"
  [e4]* link: "About Us"
  [e5]* textbox: "Search" = ""
  [e6]* button: "Search"
```

### Click an element

```bash
curl -X POST http://localhost:9377/tabs/TAB_ID/click \
  -H "Content-Type: application/json" \
  -d '{"ref": "e3"}'
```

### Type into a field

```bash
curl -X POST http://localhost:9377/tabs/TAB_ID/type \
  -H "Content-Type: application/json" \
  -d '{"ref": "e5", "text": "AI agents", "pressEnter": true}'
```

### Use a proxy

```bash
curl -X POST http://localhost:9377/tabs \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com",
    "proxy": {
      "server": "http://proxy.example.com:8080",
      "username": "user",
      "password": "pass"
    }
  }'
```

### Import Netscape cookies

```bash
curl -X POST http://localhost:9377/tabs \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com",
    "netscapeCookies": "# Netscape HTTP Cookie File\n.example.com\tTRUE\t/\tFALSE\t9999999999\tsession\tabc123"
  }'
```

---

## Architecture

```
phantom-fox/
├── src/
│   ├── server.js              # Entry point — starts Express server
│   ├── cli.js                 # CLI entry (npx phantom-fox)
│   ├── install-browser.js     # Postinstall: npx playwright install chromium
│   ├── api/
│   │   └── server.js          # Express REST API (all endpoints)
│   ├── browser/
│   │   ├── manager.js         # Browser lifecycle, context/tab management
│   │   └── snapshot.js        # Accessibility snapshot + element ref resolver
│   └── stealth/
│       ├── fingerprint.js     # Coherent fingerprint generator
│       └── inject.js          # Init script injected before page JS
├── examples/
│   └── basic-usage.js         # Example: create tab, navigate, snapshot, click
├── package.json
└── README.md
```

### How Stealth Works

1. **Fingerprint generation** (`fingerprint.js`) — Creates a coherent profile: OS, GPU, screen, hardware concurrency, timezone, languages, plugins. All fields are internally consistent.

2. **Init script injection** (`inject.js`) — Before any page JS runs, Playwright's `addInitScript` evaluates our stealth script. It overrides `navigator`, `screen`, WebGL, Canvas, AudioContext, WebRTC, plugins, and `window.chrome`.

3. **Launch flags** — Chromium launches with `--disable-blink-features=AutomationControlled` and other anti-automation flags.

4. **HTTP headers** — Realistic `Sec-Ch-Ua`, `Sec-Fetch-*`, `Accept-Language` headers sent on every request.

5. **Per-tab isolation** — Each tab gets its own browser context with its own fingerprint, cookies, and storage. No cross-tab leakage.

---

## Agent Integration

### From an AI agent (Node.js)

```javascript
const BASE = 'http://localhost:9377';

// Create tab
const { tabId } = await fetch(`${BASE}/tabs`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
  body: JSON.stringify({ url: 'https://example.com' })
}).then(r => r.json());

// Snapshot
const snap = await fetch(`${BASE}/tabs/${tabId}/snapshot`, {
  headers: { 'x-api-key': API_KEY }
}).then(r => r.json());

// Click element e3
await fetch(`${BASE}/tabs/${tabId}/click`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
  body: JSON.stringify({ ref: 'e3' })
});

// Type into element e5
await fetch(`${BASE}/tabs/${tabId}/type`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
  body: JSON.stringify({ ref: 'e5', text: 'search query', pressEnter: true })
});

// Clean up
await fetch(`${BASE}/tabs/${tabId}`, { method: 'DELETE', headers: { 'x-api-key': API_KEY } });
```

---

## Docker

```dockerfile
FROM node:22-slim

WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .

ENV PHANTOM_FOX_HOST=0.0.0.0
ENV PHANTOM_FOX_PORT=9377

EXPOSE 9377
CMD ["npm", "start"]
```

```bash
docker build -t phantom-fox .
docker run -p 9377:9377 -e PHANTOM_FOX_API_KEY=secret phantom-fox
```

---

## Limitations & Honest Disclosure

- **JS-level spoofing is not perfect.** C++-level patches (like Camoufox) are harder to detect. This project spoofs at the JavaScript layer via Playwright's `addInitScript`, which is easier to set up but theoretically detectable by advanced bot protection (Cloudflare Turnstile, Datadome, etc.).
- **IP reputation matters.** Fingerprint spoofing doesn't help if your IP is flagged as a datacenter/proxy. Use residential proxies for best results.
- **TLS fingerprinting (JA3/JA4)** is not spoofed here — Chromium's TLS fingerprint is that of real Chrome, which is good, but it won't match a Firefox user-agent if you override it.
- **Canvas/WebGL noise** is subtle but deterministic per session. A sufficiently sophisticated fingerprinting script could still cluster sessions.
- **This is for legitimate research and automation.** Respect target sites' terms of service and robots.txt.

---

## Comparison

| Feature | Phantom Fox | Playwright (raw) | Puppeteer + Stealth |
|---|---|---|---|
| `navigator.webdriver` | ✅ Spoofed | ❌ `true` | ✅ Spoofed |
| WebGL vendor/renderer | ✅ Real GPU names | ❌ "SwiftShader" | ⚠️ JS shim (detectable) |
| Canvas fingerprint | ✅ Per-session noise | ❌ Identical | ⚠️ Plugin is the tell |
| AudioContext | ✅ Spoofed | ❌ Default | ⚠️ Partial |
| WebRTC IP leak | ✅ Filtered | ❌ Leaks | ⚠️ Partial |
| Per-tab fingerprint | ✅ Unique per tab | ❌ Shared | ❌ Shared |
| REST API for agents | ✅ Built-in | ❌ None | ❌ None |
| Accessibility snapshots | ✅ Element refs | ❌ Raw DOM | ❌ Raw DOM |
| Proxy support | ✅ Per-tab | ✅ Per-context | ✅ Per-context |
| Setup complexity | `npm install` | `npm install` | Plugin config |
| C++ level patches | ❌ JS only | ❌ | ❌ |

---

## Development

```bash
npm install      # installs deps + Chromium
npm start        # start server
npm run dev      # start with auto-reload
npm test         # run tests
```

## License

MIT — see [LICENSE](LICENSE).

## Contributing

PRs welcome. Please test against real sites before submitting stealth improvements — a change that "looks right" but gets detected is worse than no change.