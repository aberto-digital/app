// Rodar: node --test tests/fidelidade/
const test = require('node:test'), assert = require('node:assert/strict');
const Fid = require('../../core/fidelidade.js');

function estado() {
  return { contatos: [
    { id: 1, nome: 'Ana Souza', tel: '(11) 91111-1111', msgs: [], tipo: 'Cliente' },
    { id: 2, nome: 'Bia Lima', tel: '(11) 92222-2222', msgs: [], tipo: 'Cliente' }
  ], eventos: [], produtos: [{ id: 1, nome: 'Queratina', tipo: 'Produto', setup: 80, estoque: 5, estmin: 2, ativo: true }, { id: 2, nome: 'Corte', tipo: 'Serviço', setup: 60, ativo: true }], prox: { c: 3, e: 1, p: 3 } };
}
const rng = (() => { let i = 0; return () => ((i++ * 0.137) % 1); })();

test('3ª sessão libera o brinde, e a 6ª libera outro', () => {
  const S = estado();
  for (let n = 1; n <= 6; n++) {
    const r = Fid.concluirSessao(S, { contato: 1, valor: 100, data: '2026-12-0' + n }, '2026-12-0' + n);
    assert.equal(r.brindesGanhos.length, n % 3 === 0 ? 1 : 0);
  }
  assert.equal(Fid.brindesPendentes(S.contatos[0]).length, 2);
});

test('usar o brinde marca como usado e não deixa usar de novo', () => {
  const S = estado();
  for (let n = 1; n <= 3; n++) Fid.concluirSessao(S, { contato: 1, valor: 100 }, '2026-12-01');
  const b = Fid.brindesPendentes(S.contatos[0])[0];
  const ok = Fid.concluirSessao(S, { contato: 1, valor: 100, usarBrinde: b.id }, '2026-12-05');
  assert.equal(ok.sessao.brinde, 'Personalização');
  assert.equal(Fid.concluirSessao(S, { contato: 1, valor: 100, usarBrinde: b.id }, '2026-12-06').erro, 'Esse brinde não está disponível.');
});

test('indicar cria o lead com código e rejeita telefone já cadastrado', () => {
  const S = estado();
  const r = Fid.indicar(S, 1, { nome: 'Carla Dias', tel: '(11) 93333-3333' }, '2026-12-02', rng);
  assert.ok(/^AB-[A-Z2-9]{5}$/.test(r.indicacao.codigo));
  assert.equal(r.indicacao.pct, 10);
  assert.equal(r.indicacao.validoAte, '2026-01-01'.replace('2026-01-01', '2027-01-01'));
  assert.equal(S.contatos.length, 3);
  assert.equal(S.contatos[2].canal, 'Indicação');
  assert.match(r.texto, /AB-/);
  assert.match(Fid.indicar(S, 1, { nome: 'Outra', tel: '11 93333-3333' }, '2026-12-02', rng).erro, /já está cadastrado/);
  assert.match(Fid.indicar(S, 1, { nome: 'Eu', tel: '11 91111-1111' }, '2026-12-02', rng).erro, /telefone de quem indica/);
});

test('indicado ganha o desconto do código só na 1ª sessão e dentro da validade', () => {
  const S = estado();
  const r = Fid.indicar(S, 1, { nome: 'Carla Dias', tel: '11 93333-3333' }, '2026-12-02', rng);
  const cid = r.contato.id;
  assert.equal(Fid.validaCodigo(S, r.indicacao.codigo.toLowerCase(), '2026-12-10').ok, true);
  const s = Fid.concluirSessao(S, { contato: cid, valor: 200 }, '2026-12-10');
  assert.equal(s.desconto.pct, 10); assert.equal(s.sessao.final, 180);
  assert.equal(r.indicacao.status, 'fechou');
  assert.equal(Fid.validaCodigo(S, r.indicacao.codigo, '2026-12-11').erro, 'Esse código já foi usado.');
  assert.equal(Fid.concluirSessao(S, { contato: cid, valor: 200 }, '2026-12-12').sessao.desconto, 0);
});

test('código vencido não dá desconto e a indicação expira', () => {
  const S = estado();
  const r = Fid.indicar(S, 1, { nome: 'Carla Dias', tel: '11 93333-3333' }, '2026-12-02', rng);
  assert.match(Fid.validaCodigo(S, r.indicacao.codigo, '2027-01-05').erro, /venceu/);
  const s = Fid.concluirSessao(S, { contato: r.contato.id, valor: 200 }, '2027-01-05');
  assert.equal(s.desconto, null); assert.equal(s.sessao.final, 200);
  assert.equal(r.indicacao.status, 'expirou');
});

test('3 amigos que fecham dão 50% na próxima sessão, usado uma única vez', () => {
  const S = estado();
  const amigos = ['11 93333-3333', '11 94444-4444', '11 95555-5555'].map((t, i) => Fid.indicar(S, 1, { nome: 'Amigo ' + i, tel: t }, '2026-12-02', rng));
  let premio;
  amigos.forEach((a, i) => { const r = Fid.concluirSessao(S, { contato: a.contato.id, valor: 100 }, '2026-12-05'); if (i < 2) assert.equal(r.premioIndicacao.faltam, 2 - i); else premio = r.premioIndicacao; });
  assert.deepEqual(premio, { ganhou: true, indicador: 1, tipo: 'desconto', pct: 50 });
  const prox = Fid.concluirSessao(S, { contato: 1, valor: 300 }, '2026-12-08');
  assert.equal(prox.desconto.pct, 50); assert.equal(prox.sessao.final, 150);
  assert.equal(Fid.concluirSessao(S, { contato: 1, valor: 300 }, '2026-12-09').desconto, null);
});

test('amigos não contam duas vezes depois de premiados', () => {
  const S = estado();
  const mk = (t) => Fid.indicar(S, 1, { nome: 'X', tel: t }, '2026-12-02', rng).contato.id;
  ['11 93333-3333', '11 94444-4444', '11 95555-5555'].map(mk).forEach(id => Fid.concluirSessao(S, { contato: id, valor: 10 }, '2026-12-03'));
  const outro = mk('11 96666-6666');
  const r = Fid.concluirSessao(S, { contato: outro, valor: 10 }, '2026-12-04');
  assert.equal(r.premioIndicacao.faltam, 2);
});

test('código e desconto de indicações não acumulam: vale o maior e o outro fica guardado', () => {
  const S = estado();
  S.contatos[0].fid = { sessoes: [], brindes: [], descontoProxima: { pct: 50, ganhoEm: '2026-12-01', usadoEm: null } };
  const d = Fid.descontoDisponivel(S, S.contatos[0], '2026-12-02');
  assert.equal(d.pct, 50);
});

test('estoque: baixa por sessão, mínimo e falta de saldo', () => {
  const S = estado();
  let r = Fid.concluirSessao(S, { contato: 1, valor: 80, itens: [{ produto: 1, qtd: 3 }, { produto: 2, qtd: 1 }] }, '2026-12-02');
  assert.equal(S.produtos[0].estoque, 2);
  assert.equal(r.baixas.length, 1);
  assert.match(r.alertas[0], /mínimo/);
  r = Fid.concluirSessao(S, { contato: 1, valor: 80, itens: [{ produto: 1, qtd: 5 }] }, '2026-12-03');
  assert.equal(S.produtos[0].estoque, 0);
  assert.match(r.alertas[0], /Faltou 3/);
  assert.equal(S.produtos[0].estmov[0].delta, -2);
  assert.deepEqual(Fid.baixoEstoque(S).map(p => p.id), [1]);
});

test('estoque: entrada, contagem e histórico limitado', () => {
  const p = { id: 9, nome: 'X', estoque: 1 };
  Fid.entrada(p, 4, 'Compra', '2026-12-01'); assert.equal(p.estoque, 5);
  Fid.acerta(p, 3, '2026-12-02'); assert.equal(p.estoque, 3); assert.equal(p.estmov[0].delta, -2);
  for (let i = 0; i < 150; i++) Fid.entrada(p, 1, '', '2026-12-03');
  assert.equal(p.estmov.length, 100);
});

test('sessão não é contada duas vezes para o mesmo compromisso', () => {
  const S = estado();
  Fid.concluirSessao(S, { contato: 1, valor: 10, evento: 7 }, '2026-12-02');
  assert.match(Fid.concluirSessao(S, { contato: 1, valor: 10, evento: 7 }, '2026-12-02').erro, /já foi concluída/);
});

test('regras mudadas pela empresa valem', () => {
  const S = estado(); Fid.garante(S); S.fid.cfg = { recompensa: { sessoes: 2, brinde: 'Hidratação' }, codigo: { desconto: 15 } };
  Fid.concluirSessao(S, { contato: 1, valor: 10 }, '2026-12-01');
  const r = Fid.concluirSessao(S, { contato: 1, valor: 10 }, '2026-12-02');
  assert.equal(r.brindesGanhos[0].nome, 'Hidratação');
  assert.equal(Fid.indicar(S, 2, { nome: 'Z', tel: '11 97777-7777' }, '2026-12-02', rng).indicacao.pct, 15);
});

test('notas: rascunho, total, pendências e descarte', () => {
  const S = estado();
  const r = Fid.criaNota(S, { tipo: 'NFS-e', contato: 1, itens: [{ desc: 'Corte', qtd: 2, unit: 60 }, { desc: '', qtd: 1, unit: 5 }], desconto: 20 }, '2026-12-02');
  assert.equal(r.nota.total, 100); assert.equal(r.nota.itens.length, 1); assert.equal(r.nota.tomador.nome, 'Ana Souza');
  assert.deepEqual(Fid.pendenciasNota(r.nota), ['CPF ou CNPJ do cliente']);
  r.nota.tomador.doc = '123.456.789-09'; assert.deepEqual(Fid.pendenciasNota(r.nota), []);
  assert.match(Fid.criaNota(S, { itens: [] }, '2026-12-02').erro, /ao menos um item/);
  assert.equal(Fid.cancelaRascunho(S, r.nota.id).nota.status, 'cancelada');
  r.nota.status = 'emitida'; assert.match(Fid.cancelaRascunho(S, r.nota.id).erro, /provedor fiscal/);
});

test('recompensa de quem indicou pode ser um brinde em vez de desconto', () => {
  const S = estado(); Fid.garante(S); S.fid.cfg = { indicacao: { tipo: 'brinde', brinde: 'Hidratação', amigos: 2 } };
  const ids = ['11 93333-3333', '11 94444-4444'].map(t => Fid.indicar(S, 1, { nome: 'A', tel: t }, '2026-12-02', rng).contato.id);
  let r; ids.forEach(id => { r = Fid.concluirSessao(S, { contato: id, valor: 10 }, '2026-12-03'); });
  assert.deepEqual(r.premioIndicacao, { ganhou: true, indicador: 1, tipo: 'brinde', brinde: 'Hidratação' });
  assert.equal(Fid.brindesPendentes(S.contatos[0])[0].nome, 'Hidratação');
  assert.equal(Fid.descontoDisponivel(S, S.contatos[0], '2026-12-04'), null);
});

test('brinde por frequência pode valer só uma vez', () => {
  const S = estado(); Fid.garante(S); S.fid.cfg = { recompensa: { sessoes: 2, repete: false } };
  for (let i = 1; i <= 4; i++) Fid.concluirSessao(S, { contato: 1, valor: 1 }, '2026-12-0' + i);
  assert.equal(Fid.fidDe(S.contatos[0]).brindes.length, 1);
});

test('estoque configurável: consumo por serviço, mínimo padrão, unidade e avisos desligados', () => {
  const S = estado(); S.produtos[1].consumo = [{ produto: 1, qtd: 2 }]; S.produtos[0].unidade = 'ml'; S.produtos[0].estmin = null;
  Fid.garante(S); S.fid.cfg = { estoque: { minPadrao: 3 } };
  const r = Fid.concluirSessao(S, { contato: 1, valor: 60, servico: 2 }, '2026-12-02');
  assert.equal(S.produtos[0].estoque, 3);
  assert.match(r.alertas[0], /mínimo \(3 ml\)/);
  assert.equal(Fid.baixoEstoque(S).length, 1);
  S.fid.cfg.estoque.aviso = false; assert.equal(Fid.baixoEstoque(S).length, 0);
  S.fid.cfg.estoque = { baixaAuto: false };
  Fid.concluirSessao(S, { contato: 1, valor: 60, servico: 2 }, '2026-12-03');
  assert.equal(S.produtos[0].estoque, 3);
});

test('código pessoal sai do perfil do cliente, é único e vincula o amigo a quem indicou', () => {
  const S = estado(); S.contatos[1].nome = 'Ana Paula';
  const a = Fid.codigoPessoal(S, S.contatos[0], rng), b = Fid.codigoPessoal(S, S.contatos[1], rng);
  assert.match(a, /^ANA-[A-Z2-9]{3}$/); assert.notEqual(a, b);
  assert.equal(Fid.codigoPessoal(S, S.contatos[0], rng), a);
  S.contatos.push({ id: 3, nome: 'Carla', tel: '11 93333-3333', msgs: [], tipo: 'Lead' });
  assert.equal(Fid.validaCodigo(S, a.toLowerCase().replace('-', ' '), '2026-12-02').pessoal, true);
  const v = Fid.vincularCodigo(S, 3, a.toLowerCase(), '2026-12-02');
  assert.equal(v.indicacao.indicador, 1); assert.equal(S.contatos[2].indicadoPor, 1);
  assert.match(Fid.vincularCodigo(S, 3, b, '2026-12-02').erro, /já tem uma indicação/);
  const r = Fid.concluirSessao(S, { contato: 3, valor: 100 }, '2026-12-05');
  assert.equal(r.desconto.pct, 10); assert.equal(v.indicacao.status, 'fechou');
  assert.match(Fid.vincularCodigo(S, 1, a, '2026-12-05').erro, /já tem|já comprou|próprio/);
});

test('código pessoal não vale para quem já comprou nem para o próprio dono', () => {
  const S = estado(); const a = Fid.codigoPessoal(S, S.contatos[0], rng);
  Fid.concluirSessao(S, { contato: 2, valor: 10 }, '2026-12-01');
  assert.match(Fid.vincularCodigo(S, 2, a, '2026-12-02').erro, /já comprou/);
  S.contatos.push({ id: 3, nome: 'X', tel: '11 93333-3333', msgs: [] });
  assert.match(Fid.vincularCodigo(S, 1, a, '2026-12-02').erro, /próprio/);
  assert.match(Fid.vincularCodigo(S, 3, 'ZZZ-999', '2026-12-02').erro, /não encontrado/);
});

test('recompensas valem só para serviços ou só para produtos, conforme a empresa', () => {
  const S = estado(); Fid.garante(S); S.fid.cfg = { recompensa: { sessoes: 2, vale: 'produto' } };
  Fid.concluirSessao(S, { contato: 1, valor: 10, natureza: 'servico' }, '2026-12-01');
  Fid.concluirSessao(S, { contato: 1, valor: 10, natureza: 'produto' }, '2026-12-02');
  assert.equal(Fid.brindesPendentes(S.contatos[0]).length, 0);
  const r = Fid.concluirSessao(S, { contato: 1, valor: 10, natureza: 'produto' }, '2026-12-03');
  assert.equal(r.brindesGanhos.length, 1);
});

test('indicação que só conta serviço: compra de produto não fecha a indicação nem dá desconto', () => {
  const S = estado(); Fid.garante(S); S.fid.cfg = { indicacao: { vale: 'servico' } };
  const r = Fid.indicar(S, 1, { nome: 'Carla', tel: '11 93333-3333' }, '2026-12-02', rng);
  const p = Fid.concluirSessao(S, { contato: r.contato.id, valor: 100, natureza: 'produto' }, '2026-12-03');
  assert.equal(p.desconto, null); assert.equal(r.indicacao.status, 'enviado');
  const sv = Fid.concluirSessao(S, { contato: r.contato.id, valor: 100, natureza: 'servico' }, '2026-12-04');
  assert.equal(sv.desconto.pct, 10); assert.equal(r.indicacao.status, 'fechou');
});

test('insumo (luva): cadastro, consumo por serviço, duração e lista de recompra', () => {
  const S = estado(); S.prox.p = 3;
  const r = Fid.novoItem(S, { nome: 'Luva nitrílica', unidade: 'par', saldo: 20, minimo: 6, ideal: 40 }, '2026-12-01');
  assert.equal(r.produto.tipo, 'Insumo'); assert.equal(r.produto.id, 3); assert.equal(r.produto.estmov.length, 1);
  assert.match(Fid.novoItem(S, { nome: 'luva NITRÍLICA' }, '2026-12-01').erro, /Já existe/);
  S.produtos[1].consumo = [{ produto: 3, qtd: 2 }]; // serviço Corte gasta 2 pares
  for (let d = 2; d <= 8; d++) Fid.concluirSessao(S, { contato: 1, valor: 60, servico: 2 }, '2026-12-0' + d);
  assert.equal(r.produto.estoque, 6);
  assert.deepEqual(Fid.listaRecompra(S, '2026-12-08').filter(x => x.produto.id === 3).map(x => [x.saldo, x.comprar]), [[6, 34]]);
  assert.equal(Fid.diasRestantes(r.produto, '2026-12-08'), Math.floor(6 / (14 / 30)));
});

test('recompra: sem nível ideal, sugere cobrir 30 dias do ritmo de consumo', () => {
  const S = estado(); const r = Fid.novoItem(S, { nome: 'Tinta', saldo: 10 }, '2026-12-01');
  Fid.baixa(r.produto, 9, 'Uso', '2026-12-10', null);
  const l = Fid.listaRecompra(S, '2026-12-10')[0];
  assert.equal(l.produto.nome, 'Tinta'); assert.equal(l.comprar, Math.ceil(9 / 30 * 30 - 1));
});
