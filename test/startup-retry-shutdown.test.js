const test = require('node:test');
const assert = require('node:assert/strict');
const { startStartupRetry } = require('../lib/startupRetry');

test('shutdown espera a segunda tentativa de inicializacao e nao inicia jobs', async () => {
  let beginRetry, scheduled, beginResolve, ready = 0, tries = 0;
  const scheduledPromise = new Promise(resolve => { scheduled = resolve; });
  const pendingRetry = new Promise(resolve => { beginResolve = resolve; });
  const startup = startStartupRetry({
    initialize: async () => {
      if (++tries === 1) throw Object.assign(new Error('cota simulada'), { code: '53000' });
      await pendingRetry;
    },
    onReady: () => { ready++; },
    onFailure: () => {},
    delay: callback => { beginRetry = callback; scheduled(); return { unref() {} }; },
  });
  await scheduledPromise;
  const retry = beginRetry();
  let stopped = false;
  const stop = startup.stop().then(() => { stopped = true; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(tries, 2);
    assert.equal(stopped, false);
  } finally {
    beginResolve();
    await Promise.all([retry, stop]);
  }
  assert.equal(stopped, true);
  assert.equal(ready, 0);
  assert.equal(startup.isReady(), false);
});
