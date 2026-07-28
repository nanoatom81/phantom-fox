/**
 * Fingerprint generator — produces realistic, internally-consistent
 * browser fingerprints for spoofing. Each profile is coherent: if the
 * screen is 1920x1080, the window can't be larger than the screen.
 */

import crypto from 'crypto';

const OS_PROFILES = [
  { name: 'windows', platform: 'Win32', architectures: ['Win32'] },
  { name: 'macos', platform: 'MacIntel', architectures: ['MacIntel'] },
  { name: 'linux', platform: 'Linux x86_64', architectures: ['Linux x86_64'] },
];

const GPU_VENDORS = [
  { vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
  { vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
  { vendor: 'Google Inc. (AMD)', renderer: 'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)' },
  { vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
  { vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)' },
];

const SCREEN_RESOLUTIONS = [
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 1440, height: 900 },
  { width: 1536, height: 864 },
  { width: 1366, height: 768 },
];

const USER_AGENTS = {
  windows: [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  ],
  macos: [
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  ],
  linux: [
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  ],
};

const LANGUAGES = [
  ['en-US', 'en'],
  ['en-GB', 'en'],
  ['en-US', 'en', 'zh-SG'],
  ['en-SG', 'en'],
];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickWeighted(arr, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < arr.length; i++) {
    r -= weights[i];
    if (r <= 0) return arr[i];
  }
  return arr[arr.length - 1];
}

/**
 * Generate a coherent browser fingerprint profile.
 * @param {object} opts - Override specific fields
 * @returns {object} Fingerprint profile
 */
export function generateFingerprint(opts = {}) {
  const os = opts.os || pickWeighted(
    OS_PROFILES,
    [0.65, 0.25, 0.10] // Windows dominant, then macOS, then Linux
  );
  const screen = opts.screen || pick(SCREEN_RESOLUTIONS);
  const gpu = opts.gpu || pick(GPU_VENDORS);
  const userAgents = USER_AGENTS[os.name] || USER_AGENTS.windows;
  const userAgent = opts.userAgent || pick(userAgents);
  const languages = opts.languages || pick(LANGUAGES);
  const hardwareConcurrency = opts.hardwareConcurrency || pickWeighted(
    [4, 8, 12, 16],
    [0.3, 0.4, 0.2, 0.1]
  );
  const deviceMemory = opts.deviceMemory || pickWeighted(
    [4, 8, 16],
    [0.25, 0.5, 0.25]
  );

  // Coherent window size — must be <= screen
  const windowWidth = opts.windowWidth || Math.floor(screen.width * (0.7 + Math.random() * 0.25));
  const windowHeight = opts.windowHeight || Math.floor(screen.height * (0.7 + Math.random() * 0.25));

  // Generate stable random values for this session
  const seed = crypto.randomBytes(16).toString('hex');
  const rng = mulberry32(parseInt(seed.substring(0, 8), 16));

  return {
    os: os.name,
    platform: os.platform,
    userAgent,
    languages,
    screen: {
      width: screen.width,
      height: screen.height,
      availWidth: screen.width,
      availHeight: screen.height - (os.name === 'windows' ? 40 : 0), // taskbar
      colorDepth: 24,
      pixelDepth: 24,
    },
    window: {
      width: Math.min(windowWidth, screen.width),
      height: Math.min(windowHeight, screen.height),
      devicePixelRatio: opts.devicePixelRatio || (os.name === 'macos' ? 2 : 1),
    },
    hardwareConcurrency,
    deviceMemory,
    gpu: {
      vendor: gpu.vendor,
      renderer: gpu.renderer,
    },
    webgl: {
      version: 'WebGL 1.0 (OpenGL ES 2.0 Chromium)',
      shadingLanguageVersion: 'WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 2.0 Chromium)',
      maxTextureSize: 16384,
      maxViewportDims: [16384, 16384],
      maxRenderbufferSize: 16384,
      maxCombinedTextureImageUnits: 32,
      maxTextureImageUnits: 16,
      maxVertexAttribs: 16,
      maxVaryingVectors: 30,
      maxVertexUniformVectors: 4095,
      maxFragmentUniformVectors: 1024,
    },
    audioContext: {
      sampleRate: 48000,
      baseLatency: 0.005,
      outputLatency: 0.01,
      state: 'suspended',
      maxChannelCount: 2,
      numberOfInputs: 1,
      numberOfOutputs: 1,
    },
    webRTC: {
      iceCandidatePoolSize: 0,
      // Prevent local IP leak
      localIPs: [],
    },
    timezone: opts.timezone || pick(['America/New_York', 'Europe/London', 'Asia/Singapore', 'Australia/Sydney']),
    plugins: generatePlugins(os.name),
    mimeTypes: generateMimeTypes(),
    canvasNoise: rng() * 0.0001, // subtle canvas noise factor
    seed,
  };
}

function generatePlugins(os) {
  // Chrome on different OSes reports different plugin sets
  if (os === 'macos') {
    return [
      { name: 'PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
      { name: 'Chrome PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
      { name: 'Chromium PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
      { name: 'Microsoft Edge PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
      { name: 'WebKit built-in PDF', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
    ];
  }
  return [
    { name: 'PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
    { name: 'Chrome PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
    { name: 'Chromium PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
    { name: 'Microsoft Edge PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
    { name: 'WebKit built-in PDF', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
  ];
}

function generateMimeTypes() {
  return [
    { type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' },
    { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' },
  ];
}

// Seeded PRNG for deterministic noise within a session
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}