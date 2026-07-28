/**
 * Entry point — starts the Phantom Fox stealth browser server.
 */

import app from './api/server.js';
import browserManager from './browser/manager.js';

const PORT = process.env.PHANTOM_FOX_PORT || 9377;
const HOST = process.env.PHANTOM_FOX_HOST || '127.0.0.1';

const server = app.listen(PORT, HOST, () => {
  console.log(`\n  ╔══════════════════════════════════════════════════╗`);
  console.log(`  ║  🦊 Phantom Fox — Stealth Browser Server          ║`);
  console.log(`  ║  Listening on http://${HOST}:${PORT}                     ║`);
  console.log(`  ║  API key: ${process.env.PHANTOM_FOX_API_KEY ? '✅ enabled' : '⚠️  open (no auth)'}              ║`);
  console.log(`  ║  Docs: http://${HOST}:${PORT}/openapi.json                  ║`);
  console.log(`  ╚══════════════════════════════════════════════════╝\n`);
});

// Graceful shutdown
async function shutdown(signal) {
  console.log(`\n  ${signal} received — shutting down...`);
  await browserManager.close();
  server.close(() => {
    console.log('  Server closed.');
    process.exit(0);
  });
  // Force exit after 5s
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));