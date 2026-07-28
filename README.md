# 🦊 Phantom Fox

**Stealth headless browser server for AI agents** — binary-level anti-detection via [Patchright](https://github.com/Kaliiiiiiiiii-Vinyzu/patchright), REST API with accessibility snapshots.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Why?

Browser automation tools (Playwright, Puppeteer, Selenium) are easily detected by anti-bot systems like Cloudflare, Datadome, and PerimeterX. Phantom Fox wraps **Patchright** — a binary-patched version of Playwright that eliminates CDP detection vectors — behind a clean REST API designed for AI agent workflows.

### How Patchright Works

Patchright patches Playwright at the binary/driver level to eliminate the signals that bot detectors look for:

- **No `Runtime.enable` leak** — Playwright normally enables the Chrome DevTools Protocol `Runtime` domain, which is detectable. Patchright doesn't.
- **No `navigator.webdriver`** — Set to `false` at the engine level, not via JS injection.
- **No CDP fingerprints** — `window.chrome.cdc_xxx` properties that reveal automation are removed.
- **No Playwright-specific bindings** — `__playwright__binding__`, `__playwright` are absent.

This is fundamentally different from JS-level stealth plugins (puppeteer-extra-plugin-stealth, playwright-extra), which inject JavaScript that can be detected via `Object.getOwnPropertyDescriptor`, `Function.toString()`, and worker thread context mismatches.

### Verified Against

- ✅ **bot.sannysoft.com** — 28/28 tests passed, 0 red
- ✅ **CreepJS** — 0 lies, "High Trust / Likely Human", 0% headless

## Quick Start

```bash
# Install
npm install

# Start the server (opens a headed browser window for maximum stealth)
npm start

# Or run headless (reduced stealth — only use if you have no display)
PHANTOM_FOX_HEADLESS=1 npm start
```

## REST API

### Create a Tab

```bash
curl -X POST http://localhost:9377/tabs \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com", "userId": "agent-1"}'
```

### Take a Snapshot (Accessibility Tree with Element Refs)

```bash
curl http://localhost:9377/tabs/<tabId>/snapshot
```

Returns a tree of interactive elements with stable refs (`e1`, `e2`, ...) that can be used for clicking and typing.

### Click an Element

```bash
curl -X POST http://localhost:9377/tabs/<tabId>/click \
  -H "Content-Type: application/json" \
  -d '{"ref": "e3"}'
```

### Type Text

```bash
curl -X POST http://localhost:9377/tabs/<tabId>/type \
  -H "Content-Type: application/json" \
  -d '{"ref": "e5", "text": "hello world"}'
```

### Full API Reference

| Endpoint | Method | Description |
|---|---|---|
| `/health` | GET | Health check |
| `/tabs` | POST | Create tab (url, proxy, cookies, userAgent, locale, timezone) |
| `/tabs` | GET | List tabs (optional `?userId=`) |
| `/tabs/:id` | GET | Tab info |
| `/tabs/:id` | DELETE | Close tab |
| `/tabs/user/:userId` | DELETE | Close all tabs for a user |
| `/tabs/:id/navigate` | POST | Navigate to URL |
| `/tabs/:id/snapshot` | GET | Accessibility tree snapshot with element refs |
| `/tabs/:id/click` | POST | Click element by ref or selector |
| `/tabs/:id/type` | POST | Type text into element |
| `/tabs/:id/scroll` | POST | Scroll page (up/down/left/right) |
| `/tabs/:id/screenshot` | GET | Take screenshot (returns base64 PNG) |
| `/tabs/:id/evaluate` | POST | Evaluate JavaScript |
| `/tabs/:id/content` | GET | Get page text content or HTML |
| `/tabs/:id/extract` | POST | Structured data extraction via CSS selectors |
| `/tabs/:id/cookies` | GET/POST | Get or add cookies |
| `/tabs/:id/wait` | POST | Wait for text/time/condition |

## Configuration

| Env Var | Default | Description |
|---|---|---|
| `PHANTOM_FOX_PORT` | `9377` | Server port |
| `PHANTOM_FOX_HOST` | `127.0.0.1` | Bind address (use `127.0.0.1` only!) |
| `PHANTOM_FOX_API_KEY` | none | Optional API key for authentication |
| `PHANTOM_FOX_HEADLESS` | `0` | Set to `1` for headless mode (reduced stealth) |

## Security Notes

- **Bind to `127.0.0.1` only** — never expose the API to the network without an API key
- **Set `PHANTOM_FOX_API_KEY`** in production to require authentication
- **Don't import sensitive cookies** — if using a third-party-patched browser binary, assume it could exfiltrate session data
- **Use residential proxies** — datacenter IPs are flagged regardless of browser stealth
- **Pin your dependencies** — use `npm ci` with a committed `package-lock.json` to prevent supply chain attacks

## Stealth Limitations

Patchright defeats **JS-level fingerprinting** but does NOT defeat:

- **TLS/JA3 fingerprinting** — network-layer detection before JS runs
- **HTTP/2 fingerprinting** — frame ordering and header table patterns
- **IP reputation** — datacenter/hosting IPs are flagged instantly
- **Behavioral analysis** — mouse movement, click timing, scroll velocity

For maximum stealth, combine Patchright with:
1. Residential proxies
2. Human-like interaction patterns
3. Realistic session durations

## License

MIT