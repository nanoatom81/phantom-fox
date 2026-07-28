/**
 * Browser manager — launches Patchright (binary-patched Playwright Chromium)
 * with stealth at the engine level. No JS injection needed — Patchright patches
 * CDP leaks, Runtime.enable fingerprints, and navigator.webdriver at the binary
 * level before any page JS executes.
 *
 * IMPORTANT: Keep context options minimal. Patchright's stealth works best when
 * we don't override its defaults. Only set what's explicitly provided by the caller.
 */

import { chromium } from 'patchright';

class BrowserManager {
  constructor() {
    this.browser = null;
    this.contexts = new Map(); // tabId -> { context, page, createdAt }
    this.launchOpts = null;
  }

  /**
   * Launch the browser (lazy — only when first tab is created)
   * Patchright requires headless: false (or "new") for maximum stealth.
   * On headless servers, use xvfb-run or set PHANTOM_FOX_HEADLESS=1.
   */
  async ensureBrowser() {
    if (this.browser && this.browser.isConnected()) return this.browser;

    const headless = process.env.PHANTOM_FOX_HEADLESS === '1' ? true : false;

    this.launchOpts = {
      headless,
      args: [
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=1920,1080',
      ],
    };

    this.browser = await chromium.launch(this.launchOpts);
    return this.browser;
  }

  /**
   * Create a new tab with its own isolated context.
   * Only set context options that are explicitly provided — let Patchright's
   * defaults handle the rest for maximum stealth.
   *
   * @param {object} opts - { url, proxy, userId, cookies, headers, userAgent, locale, timezone, viewport }
   * @returns {object} { tabId, page }
   */
  async createTab(opts = {}) {
    await this.ensureBrowser();

    // Build context options — only include what's explicitly provided
    // so Patchright's defaults (which are designed for stealth) aren't overridden
    const contextOpts = {};

    if (opts.userAgent) contextOpts.userAgent = opts.userAgent;
    if (opts.locale) contextOpts.locale = opts.locale;
    if (opts.timezone) contextOpts.timezoneId = opts.timezone;
    if (opts.viewport) contextOpts.viewport = opts.viewport;

    contextOpts.ignoreHTTPSErrors = true;

    // Proxy support
    if (opts.proxy) {
      contextOpts.proxy = {
        server: opts.proxy.server,
        username: opts.proxy.username,
        password: opts.proxy.password,
      };
    }

    // Extra headers — only if explicitly provided
    if (opts.headers) {
      contextOpts.extraHTTPHeaders = opts.headers;
    }

    const context = await this.browser.newContext(contextOpts);

    // Import cookies if provided (array format)
    if (opts.cookies && Array.isArray(opts.cookies)) {
      await context.addCookies(opts.cookies);
    }

    // Import Netscape cookies if provided as a string
    if (opts.netscapeCookies) {
      const cookies = parseNetscapeCookies(opts.netscapeCookies);
      if (cookies.length > 0) await context.addCookies(cookies);
    }

    const page = await context.newPage();

    const tabId = opts.tabId || `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.contexts.set(tabId, {
      context,
      page,
      createdAt: Date.now(),
      userId: opts.userId || 'default',
      url: opts.url || null,
      stats: { toolCalls: 0, urlsVisited: [] },
    });

    // Navigate if URL provided
    if (opts.url) {
      try {
        await page.goto(opts.url, { waitUntil: 'load', timeout: 30000 });
        await page.waitForTimeout(1000).catch(() => {});
        this.contexts.get(tabId).url = opts.url;
        this.contexts.get(tabId).stats.urlsVisited.push(opts.url);
      } catch (e) {
        this.contexts.get(tabId).stats.urlsVisited.push(`${opts.url} (ERROR: ${e.message})`);
      }
    }

    return { tabId, page };
  }

  async getTab(tabId) {
    const entry = this.contexts.get(tabId);
    if (!entry) return null;
    entry.stats.toolCalls++;
    return entry;
  }

  async closeTab(tabId) {
    const entry = this.contexts.get(tabId);
    if (!entry) return false;
    await entry.context.close();
    this.contexts.delete(tabId);
    return true;
  }

  async closeTabsByUser(userId) {
    const toClose = [];
    for (const [tabId, entry] of this.contexts) {
      if (entry.userId === userId) toClose.push(tabId);
    }
    for (const tabId of toClose) await this.closeTab(tabId);
    return toClose.length;
  }

  listTabs(userId) {
    const tabs = [];
    for (const [tabId, entry] of this.contexts) {
      if (userId && entry.userId !== userId) continue;
      tabs.push({
        tabId,
        url: entry.page.url(),
        userId: entry.userId,
        createdAt: entry.createdAt,
        stats: entry.stats,
      });
    }
    return tabs;
  }

  async close() {
    if (this.browser) {
      for (const [, entry] of this.contexts) {
        try { await entry.context.close(); } catch (e) {}
      }
      this.contexts.clear();
      await this.browser.close();
      this.browser = null;
    }
  }
}

/**
 * Parse Netscape-format cookie string into Playwright/Patchright cookie objects
 */
function parseNetscapeCookies(cookieText) {
  const cookies = [];
  const lines = cookieText.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parts = trimmed.split('\t');
    if (parts.length < 7) continue;
    const [domain, flag, path, secure, expiration, name, value] = parts;
    cookies.push({
      name,
      value,
      domain: domain.replace(/^\./, ''),
      path: path || '/',
      secure: secure === 'TRUE',
      expires: parseInt(expiration) || -1,
    });
  }
  return cookies;
}

// Singleton
const manager = new BrowserManager();
export default manager;