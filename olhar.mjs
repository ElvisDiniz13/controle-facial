// Estima para onde a pessoa olha a partir da posição da íris, ajustado por uma calibração com pontos na tela.
// Pontos e estimativas vão de 0 a 1 na largura e na altura do monitor calibrado.

const meio = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });

// Medidas do olhar. "pontos" são os marcos do rosto; "prop" é altura/largura da imagem.
export function medirOlhar(pontos, valor, prop) {
  const p = (i) => ({ x: pontos[i].x, y: pontos[i].y * prop });
  const iris = (centro, a, b) => { // íris em relação aos cantos do olho, em larguras do olho
    const c = p(centro), i = p(a), f = p(b), m = meio(i, f);
    const ex = f.x - i.x, ey = f.y - i.y, l2 = ex * ex + ey * ey;
    const vx = c.x - m.x, vy = c.y - m.y;
    return [(vx * ex + vy * ey) / l2, (vy * ex - vx * ey) / l2];
  };
  const [h1, v1] = iris(468, 33, 133), [h2, v2] = iris(473, 362, 263);
  const olhos = meio(p(33), p(263)), nariz = p(1);
  const largura = Math.hypot(p(263).x - p(33).x, p(263).y - p(33).y);
  return [
    (h1 + h2) * 2,
    (v1 + v2) * 2,
    valor("eyeLookInLeft") - valor("eyeLookOutLeft") + valor("eyeLookOutRight") - valor("eyeLookInRight"),
    valor("eyeLookUpLeft") + valor("eyeLookUpRight") - valor("eyeLookDownLeft") - valor("eyeLookDownRight"),
    (nariz.x - olhos.x) / largura, // para onde a cabeça aponta
    (nariz.y - olhos.y) / largura,
  ];
}

// Resolve A·X = B (B com duas colunas) por eliminação de Gauss.
function resolver(A, B) {
  const n = A.length, M = A.map((l, i) => [...l, ...B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let l = c + 1; l < n; l++) if (Math.abs(M[l][c]) > Math.abs(M[p][c])) p = l;
    [M[c], M[p]] = [M[p], M[c]];
    for (let l = 0; l < n; l++) {
      if (l === c) continue;
      const f = M[l][c] / M[c][c];
      for (let k = c; k < M[l].length; k++) M[l][k] -= f * M[c][k];
    }
  }
  return M.map((l, i) => l.slice(n).map((v) => v / l[i]));
}

// amostras: [{ alvo: [x, y], medidas: [[...], ...] }], uma por ponto da tela
function ajustar(amostras) {
  const linhas = amostras.flatMap(({ alvo, medidas }) => medidas.map((m) => ({ m, alvo, peso: 1 / medidas.length })));
  const n = linhas[0].m.length;
  const media = Array.from({ length: n }, (_, i) => linhas.reduce((s, l) => s + l.m[i] * l.peso, 0) / amostras.length);
  const A = Array.from({ length: n + 1 }, () => Array(n + 1).fill(0)), B = Array.from({ length: n + 1 }, () => [0, 0]);
  for (const { m, alvo, peso } of linhas) {
    const v = [1, ...m.map((x, i) => x - media[i])];
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n; j++) A[i][j] += peso * v[i] * v[j];
      B[i][0] += peso * v[i] * alvo[0];
      B[i][1] += peso * v[i] * alvo[1];
    }
  }
  // Regularização: medida que quase não variou na calibração (como a cabeça parada) não ganha peso exagerado.
  for (let i = 1; i <= n; i++) A[i][i] += 0.01;
  return { media, pesos: resolver(A, B) };
}

export function estimar({ media, pesos }, medida) {
  return [0, 1].map((e) => medida.reduce((s, x, i) => s + (x - media[i]) * pesos[i + 1][e], pesos[0][e]));
}

// O erro é medido em cada ponto com um ajuste que não viu esse ponto, para ser honesto.
export function calibrarOlhar(amostras) {
  let soma = 0;
  for (const fora of amostras) {
    const modelo = ajustar(amostras.filter((a) => a !== fora));
    const e = fora.medidas.map((m) => estimar(modelo, m));
    const centro = [0, 1].map((k) => e.reduce((s, v) => s + v[k], 0) / e.length);
    soma += Math.hypot(centro[0] - fora.alvo[0], centro[1] - fora.alvo[1]);
  }
  return { ...ajustar(amostras), erro: soma / amostras.length };
}

// Suaviza o olhar: ignora o tremor em volta de um ponto e acompanha os saltos de verdade.
export class PonteiroOlhar {
  constructor() { this.raio = 0.04; this.zerar(); }
  zerar() { this.ultimas = []; this.alvo = null; this.historico = []; }

  // Devolve a nova posição [x, y] de 0 a 1, ou null se o ponteiro deve ficar onde está.
  mover(posicao, agora, parado) {
    if (parado) { this.ultimas = []; this.liberaEm = agora + 200; return null; }
    if (agora < this.liberaEm) return null;
    this.ultimas.push(posicao);
    if (this.ultimas.length > 7) this.ultimas.shift();
    if (this.ultimas.length < 4) return null;
    const med = (k) => this.ultimas.map((p) => p[k]).sort((a, b) => a - b)[this.ultimas.length >> 1];
    const novo = [med(0), med(1)].map((v) => Math.min(1, Math.max(0, v)));
    if (this.alvo) {
      const d = Math.hypot(novo[0] - this.alvo[0], novo[1] - this.alvo[1]);
      if (d < this.raio) return null;
      const k = Math.min(1, (d - this.raio) / d + 0.15);
      this.alvo = [0, 1].map((i) => this.alvo[i] + (novo[i] - this.alvo[i]) * k);
    } else this.alvo = novo;
    this.historico.push([agora, this.alvo]);
    this.historico = this.historico.filter((h) => agora - h[0] < 2000);
    return this.alvo;
  }

  // Onde o ponteiro estava pouco antes de o olho começar a fechar.
  antesDe(instante) {
    const h = this.historico.findLast(([t]) => t <= instante - 120);
    if (h) this.alvo = h[1];
    return h?.[1] ?? null;
  }
}
