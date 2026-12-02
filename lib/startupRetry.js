// Mantem a porta aberta enquanto o PostgreSQL de producao nao esta pronto.
// Cada tentativa e serial; o intervalo cresce ate o teto e recebe jitter.
function startStartupRetry({ initialize, onReady, onFailure, delay = setTimeout, random = Math.random }) {
  let stopped = false;
  let timer = null;
  let failures = 0;
  let ready = false;
  let active;

  async function attempt() {
    if (stopped) return;
    try {
      const info = await initialize();
      if (stopped) return;
      await onReady(info, () => stopped);
      if (stopped) return;
      ready = true;
    } catch (error) {
      if (stopped) return;
      failures += 1;
      const base = Math.min(30000, 1000 * 2 ** Math.min(failures - 1, 5));
      const delayMs = Math.round(base * (0.75 + random() * 0.5));
      const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,12}$/.test(error.code) ? error.code : 'STARTUP_ERROR';
      await onFailure({ code, attempt: failures, retryMs: delayMs });
      if (stopped) return;
      timer = delay(attempt, delayMs);
      timer?.unref?.();
    }
  }

  function run() { active = attempt(); return active; }
  void run();
  return { isReady: () => ready && !stopped, stop: () => { stopped = true; if (timer) clearTimeout(timer); return active; } };
}

module.exports = { startStartupRetry };
