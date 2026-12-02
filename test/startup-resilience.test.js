const test = require('node:test');
const assert = require('node:assert/strict');

test('startup PostgreSQL: 53000 mantem HTTP 503 ate recuperar, sem iniciar jobs antes', async () => {
  const previous = Object.fromEntries(['NODE_ENV', 'DATABASE_URL', 'JWT_SECRET', 'PORT', 'HOST'].map(key => [key, process.env[key]]));
  Object.assign(process.env, { NODE_ENV:'production', DATABASE_URL:'postgresql://segredo@invalido/db', JWT_SECRET:'x'.repeat(32), PORT:'0', HOST:'127.0.0.1' });
  const db = require('../db');
  const jobs = require('../lib/jobs');
  const backup = require('../services/autoBackup');
  const reports = require('../services/reportDelivery');
  const control = require('../lib/localControl');
  const retry = require('../lib/startupRetry');
  const original = { initializeDatabase:db.initializeDatabase, closeDatabase:db.closeDatabase, getDb:db.getDb,
    getInstanceIdentity:db.getInstanceIdentity, startJobRunner:jobs.startJobRunner,
    startAutoBackup:backup.startAutoBackup, stopAutoBackup:backup.stopAutoBackup,
    startReportDelivery:reports.startReportDelivery, stopReportDelivery:reports.stopReportDelivery,
    registerControl:control.registerControl, startStartupRetry:retry.startStartupRetry };
  let attempt = 0;
  let jobsStarted = 0;
  let backupsStarted = 0;
  let reportsStarted = 0;
  let retryAttempt;
  let retryDelay;
  let queryError = null;
  const warnings = [];
  const oldWarn = console.warn;
  let server;
  try {
    db.initializeDatabase = async () => {
      if (++attempt === 1) throw Object.assign(new Error('postgresql://segredo@invalido/db'), { code:'53000' });
      return { mode:'postgres', instance:{ id:'test', name:'Teste' } };
    };
    db.closeDatabase = async () => {};
    db.getDb = () => ({ query: async () => { if (queryError) throw queryError; return { rows:[{ '?column?':1 }] }; } });
    db.getInstanceIdentity = () => ({ id:'test', name:'Teste' });
    jobs.startJobRunner = async () => { jobsStarted++; };
    backup.startAutoBackup = () => { backupsStarted++; };
    backup.stopAutoBackup = () => {};
    reports.startReportDelivery = () => { reportsStarted++; };
    reports.stopReportDelivery = () => {};
    control.registerControl = async () => {};
    retry.startStartupRetry = (dependencies) => original.startStartupRetry({ ...dependencies,
      random:() => 0, delay:(fn, ms) => { retryAttempt = fn; retryDelay = ms; return { unref() {} }; } });
    console.warn = (value) => warnings.push(value);

    const { start } = require('../server');
    server = await start();
    const url = `http://127.0.0.1:${server.address().port}`;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(attempt, 1);
    assert.equal(jobsStarted, 0);
    assert.equal(backupsStarted, 0);
    assert.equal(reportsStarted, 0);
    assert.equal(retryDelay, 750);
    assert.equal((await fetch(url + '/api/health/live')).status, 200);
    assert.equal((await fetch(url + '/api/health/ready')).status, 503);
    assert.equal((await fetch(url + '/api/centros-custo')).status, 503);
    assert.ok(warnings.some(value => value.includes('53000')));
    assert.ok(warnings.every(value => !value.includes('segredo')));

    await retryAttempt();
    assert.equal(attempt, 2);
    assert.equal(jobsStarted, 1);
    assert.equal(backupsStarted, 1);
    assert.equal(reportsStarted, 1);
    const ready = await fetch(url + '/api/health/ready');
    assert.equal(ready.status, 200);
    assert.equal((await ready.json()).database, 'connected');
    queryError = Object.assign(new Error('postgresql://segredo@invalido/db'), { code:'53000' });
    assert.equal((await fetch(url + '/api/health/ready')).status, 503);
    assert.equal((await fetch(url + '/api/health')).status, 503);
  } finally {
    if (server) await server.shutdownGracefully('test');
    console.warn = oldWarn;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    for (const [key, value] of Object.entries(original)) {
      if (key in db) db[key] = value;
      else if (key in jobs) jobs[key] = value;
      else if (key in backup) backup[key] = value;
      else if (key in reports) reports[key] = value;
      else if (key in control) control[key] = value;
      else retry[key] = value;
    }
  }
});

test('shutdown concorrente aguarda initializeDatabase e nao inicia jobs', async () => {
  const { startStartupRetry } = require('../lib/startupRetry');
  let releaseInitialize;
  let entered;
  const initialized = new Promise(resolve => { entered = resolve; });
  const pending = new Promise(resolve => { releaseInitialize = resolve; });
  let jobsStarted = 0;
  let poolClosed = 0;
  const startup = startStartupRetry({
    initialize: async () => { entered(); await pending; return { mode:'postgres' }; },
    onReady: async () => { jobsStarted++; },
    onFailure: async () => { throw new Error('unexpected failure'); },
  });
  await initialized;
  const shutdown = (async () => { await startup.stop(); poolClosed++; })();
  assert.equal(poolClosed, 0);
  releaseInitialize();
  await shutdown;
  assert.equal(poolClosed, 1);
  assert.equal(jobsStarted, 0);
  assert.equal(startup.isReady(), false);
});

test('shutdown concorrente aguarda onReady e impede jobs seguintes', async () => {
  const { startStartupRetry } = require('../lib/startupRetry');
  let entered;
  let releaseJob;
  const jobEntered = new Promise(resolve => { entered = resolve; });
  const jobPending = new Promise(resolve => { releaseJob = resolve; });
  let nextJobs = 0;
  let poolClosed = 0;
  const startup = startStartupRetry({
    initialize: async () => ({ mode:'postgres' }),
    onReady: async (_info, isStopped) => {
      entered(); await jobPending;
      if (!isStopped()) nextJobs++;
    },
    onFailure: async () => { throw new Error('unexpected failure'); },
  });
  await jobEntered;
  const shutdown = (async () => { await startup.stop(); poolClosed++; })();
  assert.equal(poolClosed, 0);
  releaseJob();
  await shutdown;
  assert.equal(poolClosed, 1);
  assert.equal(nextJobs, 0);
  assert.equal(startup.isReady(), false);
});
