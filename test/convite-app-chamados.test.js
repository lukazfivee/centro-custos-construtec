const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const express = require('express');

// Convite de cliente: o app Chamados precisa poder ser escolhido sozinho no formulário
// e chegar ao Worker central (que já aceita "chamados" em SUITE_APPS).
const root = path.join(__dirname, '..');

function stub(relativePath, exports) {
  const file = require.resolve(path.join(root, relativePath));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

function cadastrosComWorkerFalso(chamadas) {
  stub('middleware/auth', { autenticar: (req, res, next) => { req.usuario = { cloud_user_id: 'admin-teste' }; next(); } });
  stub('services/notify', { notificationsConfigured: () => true, workerCall: async (rota, corpo) => { chamadas.push({ rota, corpo }); return { ok: true }; } });
  delete require.cache[require.resolve(path.join(root, 'routes/cadastros'))];
  return require(path.join(root, 'routes/cadastros'));
}

async function convidar(router, body) {
  const app = express();
  app.use(express.json());
  app.use('/cadastros', router);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ ok: false, error: error.message }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/cadastros/convites`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return response.status;
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('o formulário de convite oferece o app Chamados e O.S. junto dos outros dois', () => {
  const CC = { d: { ic: () => '' } };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'public/d/telas/usuarios-dados.js'), 'utf8'), { window: { CC } });
  const apps = CC.d.usu.APPS;
  assert.deepEqual([...apps.map((a) => a.valor)], ['orcamentos', 'centro', 'chamados']);
  const chamados = apps.find((a) => a.valor === 'chamados');
  assert.equal(chamados.rotulo, 'Chamados e O.S.');
  assert.ok(chamados.icone);
});

test('o convite só com Chamados chega ao Worker central sem perder o app', async () => {
  const chamadas = [];
  const router = cadastrosComWorkerFalso(chamadas);
  assert.equal(await convidar(router, { email: 'cliente@exemplo.invalid', papel: 'tecnico', apps: ['chamados'] }), 200);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].rota, '/v1/internal/signup');
  assert.deepEqual(chamadas[0].corpo.apps, ['chamados']);
  assert.equal(chamadas[0].corpo.action, 'invite');
});

test('apps desconhecidos são descartados e a ordem segue a lista oficial', async () => {
  const chamadas = [];
  const router = cadastrosComWorkerFalso(chamadas);
  await convidar(router, { email: 'x@exemplo.invalid', apps: ['financeiro', 'chamados', 'centro'] });
  assert.deepEqual(chamadas[0].corpo.apps, ['centro', 'chamados']);
});
