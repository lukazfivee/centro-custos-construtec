const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = (name) => fs.readFileSync(path.resolve(__dirname, '..', name), 'utf8');
function inOrder(html, labels) {
  let offset = -1;
  for (const label of labels) {
    const index = html.indexOf(label);
    assert.ok(index > offset, `${label} deve vir depois de ${labels[labels.indexOf(label) - 1] || 'início'}`);
    offset = index;
  }
}
test('celular: essenciais antes dos detalhes e ação primária continua na barra fixa', () => {
  const view = source('public/m/screen-lancar.js');
  const form = view.slice(view.indexOf('const page = CC.render('), view.indexOf("document.body.classList.add('no-tabs');"));
  inOrder(form, ['id="f-obra"', 'id="f-valor"', 'id="f-cat"', 'id="f-data"', 'id="f-detalhes"', 'id="f-nf"', 'id="f-obs"', 'id="f-cam"', 'id="f-gal"', 'class="actions lanc-actions"', 'id="err"', 'id="salvar"']);
  assert.match(form, /<details class="lanc-detalhes".*\$\{draft\.detalhes \? ' open' : ''\}/);
  assert.match(view, /detalhes: Boolean\(CC\.\$\('#f-detalhes', el\)\?\.open\)/);
  assert.match(view, /cat\.value = String\(forn\.categoria_id\)/);
  assert.match(view, /conteudoBase64: d\.foto/);
  assert.match(source('public/m/m.css'), /\.actions \{ position: sticky;/);
  assert.ok(Number(source('public/m/sw.js').match(/cc-celular-v(\d+)/)?.[1]) >= 45);
});

test('PC: ordem essencial também no lançamento rápido e descrição continua obrigatória', () => {
  for (const [path, start, end] of [
    ['public/d/telas/lancamento-form.js', '<form class="form-lanc"', '</form>'],
    ['public/d/telas/lancamento-rapido.js', '<form class="form-rapido"', '</form>'],
  ]) {
    const view = source(path);
    const form = view.slice(view.indexOf(start), view.indexOf(end));
    inOrder(form, ["name: 'cost_center_id'", "name: 'valor'", "name: 'category_id'", "name: 'descricao'", "name: 'data'"]);
    assert.match(view, /erros\.descricao = 'Preencha a descrição\.'/);
    if (path.endsWith('lancamento-form.js')) {
      inOrder(form, ['<details', "name: 'favorecido'", "name: 'documento'", "name: 'observacao'", '</details>']);
      assert.match(view, /if \(detalhes\) e\.detalhes = detalhes\.open/);
    } else {
      assert.match(view, /Completar e anexar/);
    }
  }
});
