/**
 * Postinstall script — installs Playwright's Chromium binary.
 * Runs automatically on `npm install`. Safe to fail (user can run manually).
 */

import { execSync } from 'child_process';

console.log('  🦎 Installing Playwright Chromium browser...');

try {
  execSync('npx playwright install chromium', {
    stdio: 'inherit',
    timeout: 120000,
  });
  console.log('  ✅ Chromium installed successfully.');
} catch (e) {
  console.log('  ⚠️  Auto-install skipped. Run manually: npx playwright install chromium');
  process.exit(0); // Don't fail npm install
}