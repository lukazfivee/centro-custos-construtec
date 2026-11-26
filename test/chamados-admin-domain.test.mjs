import assert from 'node:assert/strict';
import test from 'node:test';
import { handleChamadosAdminPage } from '../cloudflare/center-container/chamados/worker/admin-page.js';

const panel='https://rcconstrutec.online/chamados/acessos';
const legacy='https://centro-custos-api.construtec-reports.workers.dev';
const get=(url,method='GET',enabled='true') =>
  handleChamadosAdminPage(new Request(url,{method}),{CHAMADOS_ENABLED:enabled});

test('o domínio oficial serve o painel administrativo sem redirecionar',async()=>{
  const res=get(panel);
  assert.equal(res.status,200);
  assert.equal(res.headers.get('location'),null);
  assert.equal(res.headers.get('link'),'<'+panel+'>; rel="canonical"');
  assert.match(res.headers.get('content-security-policy'),/form-action 'self'/);
  assert.match(await res.text(),/id="login-form"/);
  assert.equal(await get(panel,'HEAD').text(),'');
});
test('somente a página antiga redireciona para o painel oficial',async()=>{
  for(const method of ['GET','HEAD']){
    const res=get(legacy+'/chamados/acessos?origem=atalho',method);
    assert.equal(res.status,302);
    assert.equal(res.headers.get('location'),panel);
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.equal(await res.text(),'');
  }
  for(const suffix of ['.js','.css']){
    const res=get(legacy+'/chamados/acessos'+suffix);
    assert.equal(res.status,200);
    assert.equal(res.headers.get('location'),null);
  }
});
test('preserva os limites da rota e a revisão local',()=>{
  const former=legacy+'/chamados/acessos';
  assert.equal(get(former,'POST').status,405);
  assert.equal(get(former,'GET','false').status,404);
  assert.equal(get(legacy+'/v1/users/chamados-access'),undefined);
  assert.equal(get('https://central.test/chamados/acessos').status,200);
});
