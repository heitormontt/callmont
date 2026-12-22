const assert = require('node:assert/strict');
const { _electron: electron } = require('playwright-core');
const { version } = require('../package.json');

async function run(executablePath, profile) {
  const app = await electron.launch({
    executablePath,
    args: ['--user-data-dir=' + profile],
    timeout: 30000,
  });
  try {
    assert.equal(await app.evaluate(({ app }) => app.getVersion()), version);
    const page = await app.firstWindow();
    await page.locator('#auth-enter').waitFor();
    await page.waitForFunction(() => navigator.windowControlsOverlay?.visible);
    const window = await app.browserWindow(page);
    await window.evaluate((native) => native.close());
    assert(await window.evaluate((native) => !native.isVisible() && !native.isDestroyed()));
    await app.evaluate(({ app }) => app.emit('second-instance'));
    assert(await window.evaluate((native) => native.isVisible()));
  } finally {
    await app.close();
  }
}

run(...process.argv.slice(2)).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
