const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {hasSqlite,adminFixture,WORKER}=require('./chamados-admin-fixture.cjs');

// Painel de Acessos do Chamados: "Novo login de cliente" cria a conta só com o app Chamados e
// já a vincula ao cliente como portal, usando as mesmas APIs que o painel usa para concessões.
const UI=fs.readFileSync(path.join(WORKER,'chamados/worker/admin-ui.js'),'utf8');
function suggestPassword() {
 const source=UI.match(/function suggestPassword\(clientName\) \{[\s\S]*?\n \}/);
 assert.ok(source,'função suggestPassword existe no painel');
 return vm.runInNewContext('('+source[0].replace('function suggestPassword','function')+')');
}

test('senha padrão: nome do cliente sem acentos nem espaços + @123; nome grande fica curto; sempre 10 ou mais caracteres',()=>{
 const suggest=suggestPassword();
 assert.equal(suggest('Hospital Albert Einstein'),'Hospital@123');
 assert.equal(suggest('Hospital Ortopédico Albert Einstein'),'Hospital@123');
 assert.equal(suggest('CONDOMÍNIO São José'),'Condominio@123');
 assert.equal(suggest('Rio Verde'),'RioVerde@123');
 assert.equal(suggest('Supercalifragilistico Ltda'),'Supercalifra@123');
 assert.equal(suggest('Clínica Dr. Ávila'),'ClinicaDr@123');
 assert.equal(suggest('ABC'),'AbcChamados@123');
 assert.equal(suggest(''),'Chamados@123');
 for(const name of ['A','Hospital Um','Ótica','Hospital Ortopédico Albert Einstein','Supercalifragilistico Ltda']) assert.ok(suggest(name).length>=10 && suggest(name).length<=17,name);
});

test('painel tem o botão e o formulário de novo login de cliente',()=>{
 const html=fs.readFileSync(path.join(WORKER,'chamados/worker/admin-page.html'),'utf8');
 assert.match(html,/id="new-client"[^>]*>Novo login de cliente</);
 for(const text of ['Criar login do cliente','Senha provisória',"apps:['chamados']",'suiteRole:\'tecnico\'',"identityType:'portal'","capabilities:['chamados.ler','chamados.criar']"])
  assert.ok(UI.includes(text),text);
});

test('falha ao vincular não perde a senha e repete o mesmo corpo com a mesma chave',()=>{
 for(const text of ['Conta criada, vínculo pendente','id="retry-link"','Tentar vincular de novo','api(\'/v1/users/chamados-access\',link)'])
  assert.ok(UI.includes(text),text);
 // o corpo e a chave são montados uma vez, antes da primeira tentativa
 assert.equal(UI.split("key:crypto.randomUUID(),body:{action:'save'").length,2);
 assert.ok(UI.indexOf('const link=')<UI.indexOf("await api('/v1/users/chamados-access',link)"));
});

test('admin-assets.js está em dia com as fontes do painel',()=>{
 const dir=path.join(WORKER,'chamados/worker'),generated=fs.readFileSync(path.join(dir,'admin-assets.js'),'utf8');
 for(const file of ['admin-page.html','admin-page.css','admin-ui.js']) {
  const source=fs.readFileSync(path.join(dir,file),'utf8').replace(/\r\n?/g,'\n');
  assert.ok(generated.includes(JSON.stringify(source).slice(1,-1)),file+' difere do admin-assets.js; rode scripts/build-chamados-central-assets.cjs');
 }
});

if(!hasSqlite){test('Chamados: node:sqlite indisponível nesta versão do Node',{skip:true},()=>{});return;}

test('login de cliente: conta só com Chamados, portal vinculado ao cliente e entrada com a senha padrão',async t=>{
 const f=await adminFixture(t),email='cliente.um@rcconstrutec.com.br',password='HospitalUm@123';
 // 1) a mesma chamada que o painel faz para criar a conta
 const created=await f.call('POST','/v1/users',{token:f.token,body:{name:'Cliente Um',email,password,suiteRole:'tecnico',apps:['chamados']}});
 assert.equal(created.status,201,JSON.stringify(created.data));
 assert.deepEqual(created.data.user.apps,['chamados']);
 assert.equal(created.data.user.suiteRole,'tecnico');
 // 2) a mesma chamada que o painel faz para vincular ao cliente
 const body={action:'save',userId:created.data.user.id,expectedRevision:0,reason:'Login de cliente criado pela administração do Chamados',
  identityType:'portal',capabilities:['chamados.ler','chamados.criar'],scope:{restrito:true,clientes:['client-one'],somenteAtribuidos:false},expiresAt:null};
 const granted=await f.request('POST',{body,userId:created.data.user.id});
 assert.equal(granted.status,200,JSON.stringify(granted.data));
 assert.equal(granted.data.grant.identityType,'portal');
 assert.deepEqual(granted.data.grant.scope.clientes,['client-one']);
 assert.deepEqual(granted.data.user.apps,['chamados']);
 // sem acesso ao Centro de Custos nem aos Orçamentos
 const row=f.env.DB.raw.prepare('SELECT apps FROM cloud_users WHERE email=?').get(email);
 assert.deepEqual(JSON.parse(row.apps),['chamados']);
 // 3) o cliente entra com a senha padrão pelo login do Chamados
 const login=await f.call('POST','/v1/auth/login',{body:{email,password},headers:{'x-construtec-app':'chamados'}});
 assert.equal(login.status,200,JSON.stringify(login.data));
 assert.ok(login.data.sessionToken);
});

test('login de cliente: cliente inexistente, e-mail repetido e senha curta são recusados sem deixar acesso',async t=>{
 const f=await adminFixture(t);
 const make=(email,password='HospitalUm@123')=>f.call('POST','/v1/users',{token:f.token,body:{name:'Cliente',email,password,suiteRole:'tecnico',apps:['chamados']}});
 assert.equal((await make('curto@rcconstrutec.com.br','curta@1')).status,400);
 const first=await make('dois@rcconstrutec.com.br');assert.equal(first.status,201);
 assert.equal((await make('dois@rcconstrutec.com.br')).status,409);
 const bad=await f.request('POST',{userId:first.data.user.id,body:{action:'save',userId:first.data.user.id,expectedRevision:0,reason:'Teste de cliente',
  identityType:'portal',capabilities:['chamados.ler','chamados.criar'],scope:{restrito:true,clientes:['foreign'],somenteAtribuidos:false},expiresAt:null}});
 assert.equal(bad.status,400);
 assert.equal(f.env.DB.raw.prepare('SELECT COUNT(*) n FROM chamados_access_grants WHERE user_id=?').get(first.data.user.id).n,0);
});
