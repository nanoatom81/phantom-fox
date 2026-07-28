/**
 * Fingerprint check example — test stealth against fingerprinting sites.
 * Run: node examples/fingerprint-check.js
 */

const BASE = 'http://localhost:9377';

async function main() {
  console.log('🦊 Phantom Fox — Fingerprint Check\n');

  // Create tab
  const tabRes = await fetch(`${BASE}/tabs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: 'https://bot.sannysoft.com/',
      userId: 'fp-check',
    }),
  });
  const { tabId } = await tabRes.json();
  console.log('Tab:', tabId);

  // Wait for page to load
  await new Promise(r => setTimeout(r, 3000));

  // Evaluate fingerprint checks
  const checks = [
    'navigator.webdriver',
    'navigator.platform',
    'navigator.hardwareConcurrency',
    'navigator.deviceMemory',
    'navigator.userAgent',
    'navigator.languages',
    'window.chrome !== undefined',
    'navigator.plugins.length',
    'screen.width + "x" + screen.height',
    'WebGLRenderingContext ? "yes" : "no"',
  ];

  console.log('\n--- Fingerprint Values ---');
  for (const check of checks) {
    const res = await fetch(`${BASE}/tabs/${tabId}/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ script: check }),
    });
    const { result } = await res.json();
    console.log(`  ${check.padEnd(45)} → ${result}`);
  }

  // Check WebGL vendor/renderer
  console.log('\n--- WebGL ---');
  const wglRes = await fetch(`${BASE}/tabs/${tabId}/evaluate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      script: `(() => {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl');
        if (!gl) return 'no WebGL';
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return {
          vendor: gl.getParameter(0x9245),
          renderer: gl.getParameter(0x9246),
        };
      })()`,
    }),
  });
  const wgl = await wglRes.json();
  console.log('  WebGL vendor:', wgl.result?.vendor);
  console.log('  WebGL renderer:', wgl.result?.renderer);

  // Clean up
  await fetch(`${BASE}/tabs/${tabId}`, { method: 'DELETE' });
  console.log('\n✅ Check complete!');
}

main().catch(console.error);