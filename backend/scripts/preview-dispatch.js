// Isolated, disposable MySQL data for browser acceptance checks. Never uses real users.
const { createDispatchFixture } = require('../test-support/dispatch-fixture');
async function main() {
  const fixture = await createDispatchFixture();
  const server = require('../src/app').listen(5000, '127.0.0.1', () => console.log('Isolated dispatch preview ready on port 5000. Login: dispatch-test@example.test / Preview-Dispatch-2026!'));
  let closing = false;
  async function stop() {
    if (closing) return; closing = true;
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    await fixture.cleanup(); process.exit(0);
  }
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  server.on('error', async error => { console.error(error.code); await fixture.cleanup(); process.exit(1); });
}
main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
