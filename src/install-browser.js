/**
 * Postinstall script — installs Patchright's Chromium binary.
 * Runs automatically on `npm install`. Safe to fail (user can run manually).
 */

import { execSync } from 'child_process';

console.log('  🦎 Installing Patchright Chromium browser...');

try {
  execSync('npx patchright install chromium', {
    stdio: 'inherit',
    timeout: 120000,
  });
  console.log('  ✅ Chromium installed successfully.');
} catch (e) {
  console.log('  ⚠️  Auto-install skipped. Run manually: npx patchright install chromium');
  process.exit(0); // Don't fail npm install
}