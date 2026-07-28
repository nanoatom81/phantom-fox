/**
 * Basic usage example — demonstrates the full Phantom Fox workflow.
 * Run: node examples/basic-usage.js
 */

const BASE = 'http://localhost:9377';

async function main() {
  // 1. Create a tab and navigate
  console.log('1. Creating tab...');
  const tabRes = await fetch(`${BASE}/tabs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: 'https://example.com',
      userId: 'demo',
      fingerprintOverrides: {
        os: 'macos',
        timezone: 'Asia/Singapore',
        languages: ['en-SG', 'en'],
      },
    }),
  });
  const { tabId, fingerprint } = await tabRes.json();
  console.log('   Tab:', tabId);
  console.log('   Fingerprint OS:', fingerprint.os);
  console.log('   User-Agent:', fingerprint.userAgent.slice(0, 60) + '...');

  // 2. Take a snapshot
  console.log('\n2. Taking snapshot...');
  const snapRes = await fetch(`${BASE}/tabs/${tabId}/snapshot`);
  const snapshot = await snapRes.json();
  console.log('   Title:', snapshot.title);
  console.log('   Elements:', snapshot.elementCount);
  console.log('   Tree:\n' + snapshot.treeText.split('\n').map(l => '     ' + l).join('\n'));

  // 3. Take a screenshot
  console.log('\n3. Taking screenshot...');
  const ssRes = await fetch(`${BASE}/tabs/${tabId}/screenshot`);
  const ss = await ssRes.json();
  console.log('   Screenshot length:', ss.screenshot.length, 'chars (base64)');

  // 4. Get page content
  console.log('\n4. Getting page text...');
  const contentRes = await fetch(`${BASE}/tabs/${tabId}/content?type=text`);
  const content = await contentRes.json();
  console.log('   Content preview:', content.content.slice(0, 200));

  // 5. Evaluate JS
  console.log('\n5. Evaluating JavaScript...');
  const evalRes = await fetch(`${BASE}/tabs/${tabId}/evaluate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ script: '({ webdriver: navigator.webdriver, platform: navigator.platform, hw: navigator.hardwareConcurrency })' }),
  });
  const evalResult = await evalRes.json();
  console.log('   Result:', JSON.stringify(evalResult.result));

  // 6. Clean up
  console.log('\n6. Closing tab...');
  await fetch(`${BASE}/tabs/${tabId}`, { method: 'DELETE' });
  console.log('   Closed.');

  console.log('\n✅ Done!');
}

main().catch(console.error);