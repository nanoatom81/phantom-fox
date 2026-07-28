/**
 * Browser manager — launches Playwright Chromium with stealth config,
 * manages contexts and pages. Each tab gets its own fingerprint.
 */

import { chromium } from 'playwright';
import { generateFingerprint } from '../stealth/fingerprint.js';
import { buildInitScript } from '../stealth/inject.js';

class BrowserManager {
  constructor() {
    this.browser = null;
    this.contexts = new Map(); // tabId -> { context, page, fingerprint, createdAt }
    this.launchOpts = null;
  }

  /**
   * Launch the browser (lazy — only when first tab is created)
   */
  async ensureBrowser() {
    if (this.browser && this.browser.isConnected()) return this.browser;

    this.launchOpts = {
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--disable-features=IsolateOrigins,site-per-process',
        '--disable-infobars',
        '--window-position=0,0',
        '--ignore-certificate-errors',
        '--ignore-certificate-errors-spki-list',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-dev-shm-usage',
        '--disable-extensions',
        // Realistic window size for headless
        '--window-size=1920,1080',
      ],
    };

    this.browser = await chromium.launch(this.launchOpts);
    return this.browser;
  }

  /**
   * Create a new tab with its own context + fingerprint
   * @param {object} opts - { url, proxy, userId, fingerprint, cookies, headers }
   * @returns {object} { tabId, page, fingerprint }
   */
  async createTab(opts = {}) {
    await this.ensureBrowser();

    const fingerprint = opts.fingerprint || generateFingerprint(opts.fingerprintOverrides || {});
    const initScript = buildInitScript(fingerprint);

    const contextOpts = {
      // Use the spoofed user agent
      userAgent: fingerprint.userAgent,
      locale: fingerprint.languages[0],
      timezoneId: fingerprint.timezone,
      viewport: {
        width: fingerprint.window.width,
        height: fingerprint.window.height,
      },
      deviceScaleFactor: fingerprint.window.devicePixelRatio,
      // Don't leak that we're automated
      ignoreHTTPSErrors: true,
      // Block unnecessary permissions
      permissions: [],
      // Extra HTTP headers that look natural
      extraHTTPHeaders: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
        'Accept-Language': fingerprint.languages.join(','),
        'Accept-Encoding': 'gzip, deflate, br',
        'Sec-Ch-Ua': '"Chromium";v="131", "Not_A Brand";v="24", "Google Chrome";v="131"',
        'Sec-Ch-Ua-Mobile': '?0',
        'Sec-Ch-Ua-Platform': `"${fingerprint.os === 'windows' ? 'Windows' : fingerprint.os === 'macos' ? 'macOS' : 'Linux'}"`,
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1',
        'Upgrade-Insecure-Requests': '1',
      },
    };

    // Proxy support
    if (opts.proxy) {
      contextOpts.proxy = {
        server: opts.proxy.server,
        username: opts.proxy.username,
        password: opts.proxy.password,
      };
    }

    const context = await this.browser.newContext(contextOpts);

    // Inject stealth script before any page JS runs
    await context.addInitScript(initScript);

    // Apply screen dimensions via init script (already in inject.js, but reinforce)
    await context.addInitScript(`
      Object.defineProperty(screen, 'width', { get: () => ${fingerprint.screen.width}, configurable: true });
      Object.defineProperty(screen, 'height', { get: () => ${fingerprint.screen.height}, configurable: true });
      Object.defineProperty(screen, 'availWidth', { get: () => ${fingerprint.screen.availWidth}, configurable: true });
      Object.defineProperty(screen, 'availHeight', { get: () => ${fingerprint.screen.availHeight}, configurable: true });
    `);

    // Import cookies if provided (Netscape format or simple array)
    if (opts.cookies && Array.isArray(opts.cookies)) {
      await context.addCookies(opts.cookies);
    }

    // Import Netscape cookies if provided as a string
    if (opts.netscapeCookies) {
      const cookies = parseNetscapeCookies(opts.netscapeCookies);
      if (cookies.length > 0) await context.addCookies(cookies);
    }

    // Set extra headers if provided
    if (opts.headers) {
      await context.setExtraHTTPHeaders(opts.headers);
    }

    const page = await context.newPage();

    const tabId = opts.tabId || `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.contexts.set(tabId, {
      context,
      page,
      fingerprint,
      createdAt: Date.now(),
      userId: opts.userId || 'default',
      url: opts.url || null,
      stats: { toolCalls: 0, urlsVisited: [] },
    });

    // Navigate if URL provided
    if (opts.url) {
      try {
        await page.goto(opts.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        this.contexts.get(tabId).url = opts.url;
        this.contexts.get(tabId).stats.urlsVisited.push(opts.url);
      } catch (e) {
        // Don't fail tab creation if nav fails — page is still usable
        this.contexts.get(tabId).stats.urlsVisited.push(`${opts.url} (ERROR: ${e.message})`);
      }
    }

    return { tabId, page, fingerprint };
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
        fingerprint: {
          os: entry.fingerprint.os,
          userAgent: entry.fingerprint.userAgent,
          timezone: entry.fingerprint.timezone,
        },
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
 * Parse Netscape-format cookie string into Playwright cookie objects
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