// Rode com: node testes.mjs
import assert from "node:assert/strict";
import { Gestos, Ponteiro, OLHOS_PADRAO as P, classificar, bemFechados, conflito } from "./gestos.mjs";
import { PonteiroOlhar, calibrarOlhar, estimar } from "./olhar.mjs";

const A = [0.1, 0.1], D = [0.3, 0.75], E = [0.75, 0.3], X = [0.75, 0.75];
// trechos: [medida, duração em ms], a 30 quadros por segundo
function rodar(trechos, exemplos = P) {
  const g = new Gestos(), saida = [];
  let t = 0, fim = 0;
  for (const [m, ms] of [[A, 300], ...trechos, [A, 900]]) {
    for (fim += ms; t < fim; t += 33)
      for (const e of g.atualizar(classificar(m, exemplos), bemFechados(m, exemplos), t)) saida.push(e.botao ? e.tipo[0] + e.botao : e.tipo);
  }
  return saida.join(" ");
}
const igual = (nome, trechos, esperado, exemplos) => { assert.equal(rodar(trechos, exemplos), esperado, nome); console.log("ok", nome); };

igual("olho direito = botão esquerdo", [[D, 300]], "al sl");
igual("olho esquerdo = botão direito", [[E, 300]], "ar sr");
igual("um olho rápido demais não clica", [[D, 100]], "");
igual("piscada natural não clica", [[D, 66], [X, 100], [E, 66]], "piscada");
igual("segundo olho fecha 120 ms depois: não clica", [[D, 120], [X, 300]], "piscada");
igual("dois fechados e um abre antes: não clica", [[X, 200], [D, 400]], "");
igual("outro olho meio fechado: não clica", [[[0.55, 0.75], 600]], "");
igual("dois meio fechados: não clica", [[[0.5, 0.5], 600]], "");
igual("arraste aguenta uma oscilação", [[D, 400], [[0.52, 0.75], 66], [D, 400]], "al sl");
igual("outro olho fecha durante o arraste: solta", [[D, 700], [X, 200]], "al sl piscada");
igual("piscada dupla = print", [[X, 150], [A, 200], [X, 150]], "piscada print");
igual("duas piscadas espaçadas: sem print", [[X, 150], [A, 900], [X, 150]], "piscada piscada");
igual("2,5 s fechados = pausa, uma vez só", [[X, 4000]], "pausa");
igual("olhar para o teclado não pausa", [[[0.55, 0.55], 4000]], "");

// Rosto cujo olho aberto fecha bastante junto, e com os lados trocados na medida.
const rosto = { aberto: [0.1, 0.12], direito: [0.6, 0.35], esquerdo: [0.33, 0.62], ambos: [0.65, 0.68] };
assert.equal(conflito(rosto), null);
igual("calibração com lados trocados", [[[0.6, 0.35], 300]], "al sl", rosto);
igual("nesse rosto, outro olho fechando não clica", [[[0.6, 0.55], 600]], "", rosto);
assert.deepEqual(conflito({ ...rosto, direito: [0.63, 0.6] }), ["direito", "ambos"]);
assert.deepEqual(conflito({ ...rosto, esquerdo: [0.6, 0.33] }), ["direito", "esquerdo"]);

// Perder o rosto solta o botão, e reaparecer de olho fechado não clica.
const g = new Gestos();
g.atualizar("aberto", false, 0); g.atualizar("direito", false, 33);
assert.equal(g.atualizar("direito", false, 200)[0].tipo, "apertar");
assert.equal(g.perder()[0].tipo, "soltar");
g.atualizar("direito", false, 300);
assert.equal(g.atualizar("direito", false, 900).length, 0);

// Ponteiro: parado não anda; virar para a direita da pessoa (nariz vai à esquerda na imagem) anda à direita.
const andar = (posicao, quadros, parado = false) => {
  const p = new Ponteiro(); const s = [0, 0];
  for (let i = 0; i < quadros; i++) { const m = p.mover(...posicao(i), i * 33, parado); s[0] += m[0]; s[1] += m[1]; }
  return s.map(Math.round);
};
const tremor = andar((i) => [0.5 + Math.sin(i * 2.1) * 0.0006, 0.3 + Math.cos(i * 1.7) * 0.0006], 300);
const rapido = andar((i) => [0.5 - Math.min(0.1, i * 0.01), 0.3], 60), lento = andar((i) => [0.5 - Math.min(0.1, i * 0.0015), 0.3], 100);
console.log({ tremor, rapido, lento });
assert.ok(Math.abs(tremor[0]) < 10 && Math.abs(tremor[1]) < 10);
assert.ok(rapido[0] > 1500 && lento[0] > 300 && rapido[0] > 1.5 * lento[0] && rapido[1] === 0);
assert.deepEqual(andar((i) => [0.5 - i * 0.01, 0.3], 30, true), [0, 0]);

// Olhar: rosto simulado com tremor; mede o erro em pontos que não estavam na calibração.
let semente = 1;
const ruido = (a) => { semente = (semente * 16807) % 2147483647; return (semente / 2147483647 - 0.5) * 2 * a; };
const olharPara = ([x, y]) => [0.5 * (x - 0.5) + ruido(0.03), 0.15 * (y - 0.5) + ruido(0.02),
  -1.2 * (x - 0.5) + ruido(0.1), -0.9 * (y - 0.5) + ruido(0.1), 0.02 + ruido(0.004), 0.5 + ruido(0.004)];
const pontosTela = [0.5, 0.06, 0.94].flatMap((y) => [0.5, 0.05, 0.95].map((x) => [x, y]));
const modelo = calibrarOlhar(pontosTela.map((alvo) => ({ alvo, medidas: Array.from({ length: 25 }, () => olharPara(alvo)) })));
for (const alvo of [[0.25, 0.3], [0.8, 0.7], [0.5, 0.2]]) {
  const p = new PonteiroOlhar(); let ultimo, mudou = 0;
  for (let i = 0; i < 90; i++) {
    const r = p.mover(estimar(modelo, olharPara(alvo)), i * 33, false);
    if (r) { ultimo = r; if (i > 30) mudou++; }
  }
  const erro = Math.hypot(ultimo[0] - alvo[0], ultimo[1] - alvo[1]);
  console.log("olhar", { alvo, erro: +erro.toFixed(3), tremidas: mudou });
  assert.ok(erro < 0.08);
  assert.equal(p.mover([0, 0], 5000, true), null);
}
// Sem relação entre olhos e tela, o erro denuncia a calibração ruim.
assert.ok(calibrarOlhar(pontosTela.map((alvo) => ({ alvo, medidas: Array.from({ length: 25 }, () => olharPara([0.5, 0.5])) }))).erro > 0.3);
console.log("tudo ok");
