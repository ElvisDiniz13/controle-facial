// Lógica sem câmera nem tela: transforma as medidas do rosto em gestos e em movimento do ponteiro.
// Cada medida dos olhos é um par [a, b] de 0 (aberto) a 1 (fechado).

export const OLHOS_PADRAO = {
  aberto: [0.15, 0.15],
  direito: [0.35, 0.7],
  esquerdo: [0.7, 0.35],
  ambos: [0.7, 0.7],
};

const distancia = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

// Qual das duas medidas é a do olho que fica ABERTO quando a pessoa fecha o outro.
const olhoAberto = (um, { aberto, ambos }) => {
  const fechou = [0, 1].map((i) => (um[i] - aberto[i]) / (ambos[i] - aberto[i]));
  return fechou[0] < fechou[1] ? 0 : 1;
};

// Um olho só vale quando ele está bem fechado E o outro claramente aberto.
function umSo(medida, um, exemplos) {
  const outro = olhoAberto(um, exemplos), este = 1 - outro;
  const { aberto, ambos } = exemplos;
  return medida[outro] < um[outro] + 0.4 * (ambos[outro] - um[outro])
    && medida[este] > aberto[este] + 0.6 * (um[este] - aberto[este]);
}

// O estado é o exemplo da calibração mais parecido; se um olho só não for certeza, vira "duvida".
export function classificar(medida, exemplos) {
  const nome = maisParecido(medida, exemplos);
  return (nome === "direito" || nome === "esquerdo") && !umSo(medida, exemplos[nome], exemplos) ? "duvida" : nome;
}

function maisParecido(medida, exemplos) {
  let melhor = null, menor = Infinity;
  for (const [nome, exemplo] of Object.entries(exemplos)) {
    const d = distancia(medida, exemplo);
    if (d < menor) { menor = d; melhor = nome; }
  }
  return melhor;
}

// Fechados de verdade, e não só olhando para baixo.
export function bemFechados(medida, { aberto, ambos }) {
  const v = [ambos[0] - aberto[0], ambos[1] - aberto[1]];
  const t = ((medida[0] - aberto[0]) * v[0] + (medida[1] - aberto[1]) * v[1]) / (v[0] ** 2 + v[1] ** 2);
  return t > 0.8;
}

export function mediana(medidas) {
  const meio = (i) => medidas.map((m) => m[i]).sort((x, y) => x - y)[Math.floor(medidas.length / 2)];
  return [meio(0), meio(1)];
}

// Devolve os dois exemplos que ficaram parecidos demais, ou null se a calibração serve.
export function conflito(exemplos) {
  const nomes = Object.keys(exemplos);
  for (let i = 0; i < nomes.length; i++)
    for (let j = i + 1; j < nomes.length; j++)
      if (distancia(exemplos[nomes[i]], exemplos[nomes[j]]) < 0.15) return [nomes[i], nomes[j]];
  // Com um olho fechado, o outro tem que ficar bem mais aberto do que com os dois fechados.
  for (const nome of ["direito", "esquerdo"]) {
    const outro = olhoAberto(exemplos[nome], exemplos);
    if (exemplos.ambos[outro] - exemplos[nome][outro] < 0.15) return [nome, "ambos"];
  }
  // Cada olho tem que mexer na sua própria medida.
  if (olhoAberto(exemplos.direito, exemplos) === olhoAberto(exemplos.esquerdo, exemplos)) return ["direito", "esquerdo"];
  return null;
}

export class Gestos {
  constructor() {
    this.confirmar = 150; // ms com um olho só fechado até valer como clique
    this.intervalo = 700; // ms entre as duas piscadas do print
    this.arrastarApos = 500; // ms com o olho fechado até a cabeça voltar a mover o ponteiro
    this.pausaApos = 2500; // ms com os dois olhos fechados para pausar ou retomar
    this.piscadaMax = 500; // piscada mais longa que isso não conta
    this.tolerancia = 120; // ms de dúvida aceitos com o botão já apertado, para o arraste não soltar à toa
    this.descanso = 1500; // pausa depois de um print
    this.ultimoPrint = -Infinity;
    this.zerar();
  }

  zerar() {
    this.estado = "aberto";
    this.desde = 0;
    this.armado = true; // só vale um olho que fechou partindo dos dois abertos
    this.apertado = null;
    this.fechouAmbos = null;
    this.fortesDesde = null;
    this.pausou = false;
    this.ultimaPiscada = null;
  }

  // Rosto sumiu: solta o que estiver apertado.
  perder() {
    const eventos = this.apertado ? [{ tipo: "soltar", botao: this.apertado }] : [];
    this.zerar();
    this.armado = false;
    return eventos;
  }

  get arrastando() { return this.apertado !== null && this.agora - this.apertouEm > this.arrastarApos; }
  get parado() { return this.estado !== "aberto" && !this.arrastando; }

  atualizar(estado, fortes, agora) {
    this.agora = agora;
    const eventos = [];
    if (estado !== this.estado) { this.estado = estado; this.desde = agora; }

    // Botões: olho direito = botão esquerdo; olho esquerdo = botão direito.
    const botao = { direito: "l", esquerdo: "r" }[estado] ?? null;
    const oscilou = estado === "duvida" && agora - this.desde < this.tolerancia;
    if (this.apertado && botao !== this.apertado && !oscilou) {
      eventos.push({ tipo: "soltar", botao: this.apertado });
      this.apertado = null;
      this.armado = false;
    }
    if (estado === "aberto") this.armado = true;
    if (estado === "ambos") this.armado = false;
    if (botao && this.armado && !this.apertado && agora - this.desde >= this.confirmar) {
      this.apertado = botao;
      this.apertouEm = agora;
      this.ultimaPiscada = null;
      eventos.push({ tipo: "apertar", botao });
    }

    // Os dois olhos: piscada dupla tira print, fechados por um tempo pausa ou retoma.
    if (estado === "ambos") {
      this.fechouAmbos ??= agora;
      this.fortesDesde = fortes ? this.fortesDesde ?? agora : null;
      if (!this.pausou && this.fortesDesde !== null && agora - this.fortesDesde >= this.pausaApos) {
        this.pausou = true;
        eventos.push({ tipo: "pausa" });
      }
    } else if (estado === "aberto" && this.fechouAmbos !== null) {
      const curta = agora - this.fechouAmbos <= this.piscadaMax;
      this.fechouAmbos = this.fortesDesde = null;
      this.pausou = false;
      if (!curta) this.ultimaPiscada = null;
      else if (agora - this.ultimoPrint >= this.descanso) {
        if (this.ultimaPiscada !== null && agora - this.ultimaPiscada <= this.intervalo) {
          this.ultimaPiscada = null;
          this.ultimoPrint = agora;
          eventos.push({ tipo: "print" });
        } else {
          this.ultimaPiscada = agora;
          eventos.push({ tipo: "piscada" });
        }
      }
    }
    return eventos;
  }
}

// Filtro "One Euro": firme com a cabeça parada, sem atraso quando ela se move.
class Filtro {
  constructor(corte = 1.2, beta = 20) { Object.assign(this, { corte, beta, x: null, v: 0 }); }
  passar(x, dt) {
    if (this.x === null) return (this.x = x);
    const alfa = (c) => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.v += alfa(1) * ((x - this.x) / dt - this.v);
    return (this.x += alfa(this.corte + this.beta * Math.abs(this.v)) * (x - this.x));
  }
}

// Converte a posição do nariz (em larguras da imagem) em pixels de deslocamento do ponteiro.
export class Ponteiro {
  constructor() { this.sensibilidade = 1; this.zerar(); }

  zerar() {
    this.fx = new Filtro(); this.fy = new Filtro();
    this.antes = null;
    this.recentes = [];
  }

  // parado: olho fechando ou fechado. O filtro continua, mas o ponteiro não anda.
  mover(x, y, agora, parado) {
    const dt = this.antes ? Math.min(0.2, Math.max(0.001, (agora - this.antes.t) / 1000)) : 1 / 30;
    const px = this.fx.passar(x, dt), py = this.fy.passar(y, dt);
    const antes = this.antes;
    this.antes = { x: px, y: py, t: agora };
    if (parado) this.paradoAte = agora + 100; // espera o rosto assentar depois de abrir o olho
    if (!antes || parado || agora < this.paradoAte) return [0, 0];

    const dx = px - antes.x, dy = py - antes.y;
    const passo = Math.hypot(dx, dy);
    if (passo < 0.00025) return [0, 0]; // tremor
    // Devagar é preciso, rápido atravessa a tela.
    const ganho = 10000 * this.sensibilidade * Math.min(2.5, 0.5 + (passo / dt) * 6);
    const pixels = [-dx * ganho, dy * ganho * 1.3]; // a imagem da câmera não é espelhada
    this.recentes.push([agora, ...pixels]);
    this.recentes = this.recentes.filter((r) => agora - r[0] < 1000);
    return pixels;
  }

  // Fechar o olho puxa um pouco o rosto: desfaz o que andou logo antes do instante dado.
  desfazer(instante) {
    const soma = [0, 0];
    for (const [t, x, y] of this.recentes) if (t > instante - 100) { soma[0] -= x; soma[1] -= y; }
    this.recentes = [];
    return soma;
  }
}
