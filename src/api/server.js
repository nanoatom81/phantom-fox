/**
 * REST API server — Express app exposing the stealth browser as an HTTP API.
 *
 * Endpoints:
 *   POST   /tabs                    Create a new tab (with optional URL, proxy, cookies, fingerprint)
 *   GET    /tabs                    List open tabs (optional ?userId=)
 *   GET    /tabs/:id                Get tab info
 *   DELETE /tabs/:id                Close tab
 *   DELETE /tabs/user/:userId       Close all tabs for a user
 *   POST   /tabs/:id/navigate       Navigate to URL
 *   GET    /tabs/:id/snapshot       Take accessibility snapshot
 *   POST   /tabs/:id/click          Click element by ref
 *   POST   /tabs/:id/type           Type text into element by ref
 *   POST   /tabs/:id/scroll         Scroll page
 *   GET    /tabs/:id/screenshot     Take screenshot
 *   POST   /tabs/:id/evaluate       Evaluate JS in page context
 *   POST   /tabs/:id/extract        Structured extraction with JSON schema
 *   GET    /tabs/:id/content        Get page HTML/text content
 *   POST   /tabs/:id/cookies        Add cookies to context
 *   GET    /tabs/:id/cookies        Get cookies from context
 *   GET    /health                  Health check
 *   GET    /openapi.json             OpenAPI spec
 */

import express from 'express';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';
import browserManager from '../browser/manager.js';
import { snapshotPage, resolveRef } from '../browser/snapshot.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// ─── Auth middleware ──────────────────────────────────
const API_KEY = process.env.PHANTOM_FOX_API_KEY;
function authMiddleware(req, res, next) {
  if (!API_KEY) return next(); // No key set = open access (dev mode)
  const key = req.headers['x-api-key'] || req.query.apiKey;
  if (key !== API_KEY) return res.status(401).json({ error: 'Invalid or missing API key' });
  next();
}

// ─── Health check ────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    browser: browserManager.browser ? 'running' : 'idle',
    tabs: browserManager.contexts.size,
    version: '1.0.0',
  });
});

// ─── Tab lifecycle ────────────────────────────────────
app.post('/tabs', authMiddleware, async (req, res) => {
  try {
    const { url, proxy, userId, cookies, netscapeCookies, headers, fingerprintOverrides, fingerprint } = req.body;
    const { tabId, page, fingerprint: fp } = await browserManager.createTab({
      url,
      proxy,
      userId,
      cookies,
      netscapeCookies,
      headers,
      fingerprintOverrides,
      fingerprint,
    });
    res.json({
      tabId,
      url: url || null,
      fingerprint: {
        os: fp.os,
        userAgent: fp.userAgent,
        languages: fp.languages,
        timezone: fp.timezone,
        screen: fp.screen,
        hardwareConcurrency: fp.hardwareConcurrency,
        deviceMemory: fp.deviceMemory,
        gpu: fp.gpu,
      },
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/tabs', authMiddleware, (req, res) => {
  const userId = req.query.userId;
  res.json({ tabs: browserManager.listTabs(userId) });
});

app.get('/tabs/:id', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });
  res.json({
    tabId: req.params.id,
    url: entry.page.url(),
    userId: entry.userId,
    createdAt: entry.createdAt,
    fingerprint: {
      os: entry.fingerprint.os,
      userAgent: entry.fingerprint.userAgent,
      timezone: entry.fingerprint.timezone,
    },
    stats: entry.stats,
  });
});

app.delete('/tabs/:id', authMiddleware, async (req, res) => {
  const closed = await browserManager.closeTab(req.params.id);
  if (!closed) return res.status(404).json({ error: 'Tab not found' });
  res.json({ closed: true, tabId: req.params.id });
});

app.delete('/tabs/user/:userId', authMiddleware, async (req, res) => {
  const count = await browserManager.closeTabsByUser(req.params.userId);
  res.json({ closed: count, userId: req.params.userId });
});

// ─── Navigation ───────────────────────────────────────
app.post('/tabs/:id/navigate', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const { url, waitUntil = 'domcontentloaded' } = req.body;
    if (!url) return res.status(400).json({ error: 'url is required' });

    await entry.page.goto(url, { waitUntil, timeout: 30000 });
    entry.url = url;
    entry.stats.urlsVisited.push(url);
    res.json({ url, title: await entry.page.title() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Snapshot ─────────────────────────────────────────
app.get('/tabs/:id/snapshot', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const maxElements = req.query.maxElements ? parseInt(req.query.maxElements) : 200;
    const snapshot = await snapshotPage(entry.page, { maxElements });
    res.json(snapshot);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Click ────────────────────────────────────────────
app.post('/tabs/:id/click', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const { ref, selector } = req.body;
    if (!ref && !selector) return res.status(400).json({ error: 'ref or selector is required' });

    let locator;
    if (ref) {
      const snapshot = await snapshotPage(entry.page);
      locator = await resolveRef(entry.page, ref, snapshot);
    } else {
      locator = entry.page.locator(selector);
    }

    await locator.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    await locator.click({ timeout: 10000 });
    // Wait a bit for any navigation/animation
    await entry.page.waitForTimeout(500).catch(() => {});

    const newSnapshot = await snapshotPage(entry.page);
    res.json({ clicked: true, ref: ref || selector, snapshot: newSnapshot });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Type ─────────────────────────────────────────────
app.post('/tabs/:id/type', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const { ref, selector, text, pressEnter = false, delay = 0 } = req.body;
    if (!text) return res.status(400).json({ error: 'text is required' });

    let locator;
    if (ref) {
      const snapshot = await snapshotPage(entry.page);
      locator = await resolveRef(entry.page, ref, snapshot);
    } else if (selector) {
      locator = entry.page.locator(selector);
    } else {
      // Type into whatever is currently focused
      locator = entry.page.locator(':focus');
    }

    await locator.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    await locator.click({ timeout: 5000 }).catch(() => {});
    await locator.fill(text, { timeout: 10000 });

    if (pressEnter) {
      await locator.press('Enter');
    }

    res.json({ typed: true, ref: ref || selector || 'focus', text });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Scroll ───────────────────────────────────────────
app.post('/tabs/:id/scroll', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const { direction = 'down', amount = 500, ref, selector } = req.body;

    if (ref || selector) {
      // Scroll to a specific element
      let locator;
      if (ref) {
        const snapshot = await snapshotPage(entry.page);
        locator = await resolveRef(entry.page, ref, snapshot);
      } else {
        locator = entry.page.locator(selector);
      }
      await locator.scrollIntoViewIfNeeded({ timeout: 5000 });
      res.json({ scrolled: true, target: ref || selector });
    } else {
      // Scroll page
      const scrollAmount = direction === 'up' ? -amount : amount;
      await entry.page.mouse.wheel(0, scrollAmount);
      await entry.page.waitForTimeout(300).catch(() => {});
      res.json({ scrolled: true, direction, amount });
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Screenshot ────────────────────────────────────────
app.get('/tabs/:id/screenshot', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const fullPage = req.query.fullPage === 'true';
    const format = req.query.format || 'png';
    const screenshot = await entry.page.screenshot({ fullPage, type: format });
    const base64 = screenshot.toString('base64');
    res.json({
      screenshot: `data:image/${format};base64,${base64}`,
      format,
      fullPage,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Evaluate JS ──────────────────────────────────────
app.post('/tabs/:id/evaluate', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const { script } = req.body;
    if (!script) return res.status(400).json({ error: 'script is required' });
    const result = await entry.page.evaluate(script);
    res.json({ result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Get page content ─────────────────────────────────
app.get('/tabs/:id/content', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const type = req.query.type || 'text';
    if (type === 'html') {
      const html = await entry.page.content();
      res.json({ type: 'html', content: html, url: entry.page.url() });
    } else {
      const text = await entry.page.innerText('body');
      res.json({ type: 'text', content: text, url: entry.page.url() });
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Structured extraction ────────────────────────────
app.post('/tabs/:id/extract', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const { schema, refs } = req.body;
    if (!schema) return res.status(400).json({ error: 'schema is required' });

    // Take a snapshot first
    const snapshot = await snapshotPage(entry.page);

    // If refs are provided, extract text content for each ref
    const extracted = {};
    if (refs && typeof refs === 'object') {
      for (const [key, ref] of Object.entries(refs)) {
        try {
          const locator = await resolveRef(entry.page, ref, snapshot);
          const text = await locator.innerText({ timeout: 3000 }).catch(() => '');
          extracted[key] = text;
        } catch (e) {
          extracted[key] = null;
        }
      }
    } else {
      // Use CSS selectors from schema
      for (const [key, selector] of Object.entries(schema)) {
        try {
          const text = await entry.page.innerText(selector, { timeout: 3000 }).catch(() => '');
          extracted[key] = text;
        } catch (e) {
          extracted[key] = null;
        }
      }
    }

    res.json({ extracted, url: entry.page.url(), snapshot: { elementCount: snapshot.elementCount } });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Cookie management ─────────────────────────────────
app.post('/tabs/:id/cookies', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const { cookies } = req.body;
    await entry.context.addCookies(cookies);
    res.json({ added: cookies.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/tabs/:id/cookies', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const cookies = await entry.context.cookies();
    res.json({ cookies });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Wait ─────────────────────────────────────────────
app.post('/tabs/:id/wait', authMiddleware, async (req, res) => {
  const entry = await browserManager.getTab(req.params.id);
  if (!entry) return res.status(404).json({ error: 'Tab not found' });

  try {
    const { text, textGone, time } = req.body;
    if (text) {
      await entry.page.waitForSelector(`text=${text}`, { timeout: 30000 });
    } else if (textGone) {
      await entry.page.waitForSelector(`text=${textGone}`, { state: 'detached', timeout: 30000 });
    } else if (time) {
      await entry.page.waitForTimeout(time * 1000);
    } else {
      await entry.page.waitForLoadState('domcontentloaded', { timeout: 30000 });
    }
    res.json({ waited: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── OpenAPI spec ──────────────────────────────────────
app.get('/openapi.json', (req, res) => {
  res.json({
    openapi: '3.0.0',
    info: { title: 'Phantom Fox', version: '1.0.0', description: 'Stealth headless browser API for AI agents' },
    paths: {
      '/health': { get: { summary: 'Health check' } },
      '/tabs': {
        get: { summary: 'List tabs' },
        post: { summary: 'Create tab', requestBody: { content: { 'application/json': { schema: { type: 'object', properties: {
          url: { type: 'string' },
          proxy: { type: 'object' },
          userId: { type: 'string' },
          cookies: { type: 'array' },
          fingerprintOverrides: { type: 'object' },
        } } } } } },
      },
      '/tabs/{id}': { get: { summary: 'Get tab info' }, delete: { summary: 'Close tab' } },
      '/tabs/{id}/navigate': { post: { summary: 'Navigate to URL' } },
      '/tabs/{id}/snapshot': { get: { summary: 'Accessibility snapshot' } },
      '/tabs/{id}/click': { post: { summary: 'Click element' } },
      '/tabs/{id}/type': { post: { summary: 'Type text' } },
      '/tabs/{id}/scroll': { post: { summary: 'Scroll page' } },
      '/tabs/{id}/screenshot': { get: { summary: 'Take screenshot' } },
      '/tabs/{id}/evaluate': { post: { summary: 'Evaluate JavaScript' } },
      '/tabs/{id}/content': { get: { summary: 'Get page content' } },
      '/tabs/{id}/extract': { post: { summary: 'Structured extraction' } },
      '/tabs/{id}/cookies': { get: { summary: 'Get cookies' }, post: { summary: 'Add cookies' } },
      '/tabs/{id}/wait': { post: { summary: 'Wait for condition' } },
    },
  });
});

// ─── 404 handler ──────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: 'Not found', path: req.path });
});

// ─── Error handler ────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error', message: err.message });
});

export default app;