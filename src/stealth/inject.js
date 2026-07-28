/**
 * Stealth injection script — evaluated via addInitScript on every page load.
 * Spoofs fingerprint surfaces at the JS level before any site script runs.
 *
 * This is the "init script" that Playwright runs before any page JS executes.
 * It receives the fingerprint profile as a JSON string.
 */

export function buildInitScript(fp) {
  const profile = JSON.stringify(fp);
  return `
(() => {
  const FP = ${profile};

  // ─── Navigator overrides ────────────────────────────
  const navigatorOverrides = {
    userAgent: FP.userAgent,
    platform: FP.platform,
    language: FP.languages[0],
    languages: FP.languages,
    hardwareConcurrency: FP.hardwareConcurrency,
    deviceMemory: FP.deviceMemory,
    vendor: 'Google Inc.',
    vendorSub: '',
    product: 'Gecko',
    productSub: '20030107',
    appName: 'Netscape',
    appVersion: FP.userAgent.replace('Mozilla/', ''),
    maxTouchPoints: 0,
    webdriver: false,
    cookieEnabled: true,
    doNotTrack: null,
    onLine: true,
    pdfViewerEnabled: true,
    // Chrome-specific
    chrome: { runtime: {}, loadTimes: () => ({}), csi: () => ({}) },
  };

  for (const [key, value] of Object.entries(navigatorOverrides)) {
    if (value === undefined) continue;
    try {
      Object.defineProperty(navigator, key, {
        get: () => value,
        configurable: true,
      });
    } catch (e) {
      // Some props can't be overridden — silently skip
    }
  }

  // Explicitly kill the webdriver flag
  try {
    Object.defineProperty(navigator, 'webdriver', {
      get: () => false,
      configurable: true,
    });
  } catch (e) {}

  // ─── Screen overrides ────────────────────────────────
  try {
    Object.defineProperty(screen, 'width', { get: () => FP.screen.width, configurable: true });
    Object.defineProperty(screen, 'height', { get: () => FP.screen.height, configurable: true });
    Object.defineProperty(screen, 'availWidth', { get: () => FP.screen.availWidth, configurable: true });
    Object.defineProperty(screen, 'availHeight', { get: () => FP.screen.availHeight, configurable: true });
    Object.defineProperty(screen, 'colorDepth', { get: () => FP.screen.colorDepth, configurable: true });
    Object.defineProperty(screen, 'pixelDepth', { get: () => FP.screen.pixelDepth, configurable: true });
  } catch (e) {}

  // ─── WebGL spoofing ───────────────────────────────────
  const spoofGetParameter = (original) => {
    return function (parameter) {
      // UNMASKED_VENDOR_WEBGL = 0x9245
      // UNMASKED_RENDERER_WEBGL = 0x9246
      if (parameter === 0x9245) return FP.gpu.vendor;
      if (parameter === 0x9246) return FP.gpu.renderer;

      // Map known GL constants to spoofed values
      const map = {
        0x0D33: FP.webgl.maxTextureSize,       // MAX_TEXTURE_SIZE
        0x0D3A: FP.webgl.maxTextureSize,       // MAX_3D_TEXTURE_SIZE (reuse)
        0x0D32: FP.webgl.maxViewportDims,       // MAX_VIEWPORT_DIMS (returns array)
        0x84E8: FP.webgl.maxRenderbufferSize,  // MAX_RENDERBUFFER_SIZE
        0x8B4D: FP.webgl.maxCombinedTextureImageUnits,
        0x8872: FP.webgl.maxTextureImageUnits,
        0x8869: FP.webgl.maxVertexAttribs,
        0x8B4C: FP.webgl.maxVaryingVectors,
        0x8DFB: FP.webgl.maxVertexUniformVectors,
        0x8B4B: FP.webgl.maxFragmentUniformVectors,
      };
      if (parameter in map) return map[parameter];
      return original.call(this, parameter);
    };
  };

  const wrapWebGL = (proto) => {
    if (!proto) return;
    const orig = proto.getParameter;
    proto.getParameter = spoofGetParameter(orig);
    if (proto.getExtension) {
      const origExt = proto.getExtension;
      proto.getExtension = function (name) {
        if (name === 'WEBGL_debug_renderer_info') {
          return {
            UNMASKED_VENDOR_WEBGL: 0x9245,
            UNMASKED_RENDERER_WEBGL: 0x9246,
          };
        }
        return origExt.call(this, name);
      };
    }
  };

  // Apply to both WebGL1 and WebGL2
  if (typeof WebGLRenderingContext !== 'undefined') {
    wrapWebGL(WebGLRenderingContext.prototype);
  }
  if (typeof WebGL2RenderingContext !== 'undefined') {
    wrapWebGL(WebGL2RenderingContext.prototype);
  }

  // ─── Canvas noise injection ───────────────────────────
  // Adds subtle per-pixel noise to canvas.toDataURL/toImageData output
  // so canvas fingerprinting gets a stable but unique hash per session.
  const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function (...args) {
    if (this.width > 0 && this.height > 0) {
      try {
        const ctx = this.getContext('2d');
        if (ctx) {
          const imageData = ctx.getImageData(0, 0, Math.min(this.width, 16), Math.min(this.height, 16));
          const data = imageData.data;
          for (let i = 0; i < data.length; i += 4) {
            // Add noise to alpha channel — invisible but changes the hash
            data[i + 3] = data[i + 3] ^ (Math.floor(FP.canvasNoise * 255) & 1);
          }
          ctx.putImageData(imageData, 0, 0);
        }
      } catch (e) {
        // Tainted canvas — skip noise
      }
    }
    return origToDataURL.apply(this, args);
  };

  // ─── AudioContext spoofing ────────────────────────────
  if (typeof AudioContext !== 'undefined') {
    const origGetContext = AudioContext.prototype;
    try {
      Object.defineProperty(origGetContext, 'sampleRate', {
        get: () => FP.audioContext.sampleRate,
        configurable: true,
      });
      Object.defineProperty(origGetContext, 'baseLatency', {
        get: () => FP.audioContext.baseLatency,
        configurable: true,
      });
      // Spoof createAnalyser / createOscillator to add noise
      const origCreateAnalyser = origGetContext.createAnalyser;
      origGetContext.createAnalyser = function (...args) {
        const analyser = origCreateAnalyser.apply(this, args);
        const origGetFloatFrequencyData = analyser.getFloatFrequencyData;
        analyser.getFloatFrequencyData = function (array) {
          origGetFloatFrequencyData.call(this, array);
          // Add subtle noise to frequency data
          for (let i = 0; i < array.length; i++) {
            array[i] += (Math.random() - 0.5) * 0.0001;
          }
        };
        return analyser;
      };
    } catch (e) {}
  }

  // ─── WebRTC IP leak prevention ────────────────────────
  if (typeof RTCPeerConnection !== 'undefined') {
    const OrigRTC = RTCPeerConnection;
    window.RTCPeerConnection = function (config, constraints) {
      if (config && config.iceServers) {
        // Filter out STUN servers that could leak local IPs
        config.iceServers = config.iceServers.filter(s => s.urls && !s.urls.includes('stun:'));
      }
      return new OrigRTC(config, constraints);
    };
    window.RTCPeerConnection.prototype = OrigRTC.prototype;
  }

  // ─── Plugins / MimeTypes ──────────────────────────────
  try {
    const pluginData = FP.plugins.map((p, i) => ({
      name: p.name,
      filename: p.filename,
      description: p.description,
      length: FP.mimeTypes.length,
    }));
    Object.defineProperty(navigator, 'plugins', {
      get: () => {
        const arr = [...pluginData];
        arr.namedItem = (name) => arr.find(p => p.name === name) || null;
        arr.refresh = () => {};
        arr.item = (i) => arr[i] || null;
        return arr;
      },
      configurable: true,
    });
    Object.defineProperty(navigator, 'mimeTypes', {
      get: () => {
        const arr = [...FP.mimeTypes];
        arr.namedItem = (t) => arr.find(m => m.type === t) || null;
        arr.item = (i) => arr[i] || null;
        return arr;
      },
      configurable: true,
    });
  } catch (e) {}

  // ─── Permission API ───────────────────────────────────
  // Sites check navigator.permissions.query for notifications to detect headless
  if (navigator.permissions && navigator.permissions.query) {
    const origQuery = navigator.permissions.query;
    navigator.permissions.query = function (parameters) {
      if (parameters && parameters.name === 'notifications') {
        return Promise.resolve({ state: 'prompt', onchange: null });
      }
      return origQuery.call(this, parameters);
    };
  }

  // ─── Chrome runtime spoofing ──────────────────────────
  // Headless detection often checks window.chrome
  if (!window.chrome) {
    window.chrome = {
      runtime: {},
      loadTimes: () => ({
        requestTime: Date.now() / 1000 - 10,
        startLoadTime: Date.now() / 1000 - 10,
        commitLoadTime: Date.now() / 1000 - 8,
        finishDocumentLoadTime: Date.now() / 1000 - 5,
        finishLoadTime: Date.now() / 1000 - 3,
        firstPaintTime: Date.now() / 1000 - 7,
        firstPaintAfterLoadTime: 0,
        navigationType: 'Other',
        wasFetchedViaSpdy: true,
        wasNpnNegotiated: true,
        npnNegotiatedProtocol: 'h2',
        wasAlternateProtocolAvailable: false,
        connectionInfo: 'h2',
      }),
      csi: () => ({
        startE: Date.now() - 10000,
        onloadT: Date.now() - 3000,
        pageT: 10000,
        tran: 15,
      }),
      app: {
        isInstalled: false,
        InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
        RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
      },
    };
  }

  // ─── WebGL vendor/renderer via getParameter before context ──
  // Some detection scripts create a hidden canvas and check WebGL params
  // early. The prototype patch above handles this.

  // ─── Notification spoofing ─────────────────────────────
  if (typeof Notification !== 'undefined') {
    Object.defineProperty(Notification, 'permission', {
      get: () => 'default',
      configurable: true,
    });
  }

  // ─── Remove automation indicators ─────────────────────
  // Delete playwright-specific props
  try {
    delete window.__playwright;
    delete window.__pw_manual;

    // Override Function.toString to hide our modifications
    const origToString = Function.prototype.toString;
    const nativeToStringMap = new WeakMap();
    const spoofFunctions = [
      [navigator, 'webdriver'],
      [HTMLCanvasElement.prototype, 'toDataURL'],
    ];
    for (const [obj, key] of spoofFunctions) {
      const fn = Object.getOwnPropertyDescriptor(obj, key);
      if (fn && fn.get) nativeToStringMap.set(fn.get, origToString.bind(fn.get));
    }
    Function.prototype.toString = function () {
      if (nativeToStringMap.has(this)) return nativeToStringMap.get(this);
      return origToString.call(this);
    };
  } catch (e) {}

  // Signal that stealth is active
  window.__phantomFox = true;
})();
`;
}