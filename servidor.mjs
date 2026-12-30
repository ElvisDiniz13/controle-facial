// Serve a página, repassa os comandos ao mouse.py e grava os prints em ./prints.
// Só aceita conexões deste computador.
import { createServer } from "node:http";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import path from "node:path";

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const PRINTS = path.join(RAIZ, "prints");
const PORTA = Number(process.env.PORT) || 8791;
const ENDERECO = `http://localhost:${PORTA}`;
const LIMITE = 64 * 1024;
const NOME_VALIDO = /^print_[\d_-]+\.(png|jpg)$/;
const PAGINAS = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/gestos.mjs": ["gestos.mjs", "text/javascript; charset=utf-8"],
  "/olhar.mjs": ["olhar.mjs", "text/javascript; charset=utf-8"],
};

// ---- mouse.py ----
let mouse = null;
let esperando = []; // quem aguarda resposta do mouse.py, na ordem

function ligarMouse() {
  const p = spawn("python", [path.join(RAIZ, "mouse.py")], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
  mouse = p;
  const caiu = (motivo) => {
    if (mouse !== p) return;
    mouse = null;
    console.error("Controle do mouse parou:", motivo);
    esperando.forEach((f) => f("erro controle do mouse parou"));
    esperando = [];
  };
  p.on("error", (e) => caiu(e.code === "ENOENT" ? "Python não encontrado" : e.message));
  p.on("exit", (codigo) => caiu(`código ${codigo}`));
  p.stdin.on("error", () => {});
  createInterface({ input: p.stdout }).on("line", (linha) => esperando.shift()?.(linha));
}

function enviar(linha) {
  if (!mouse) ligarMouse();
  mouse.stdin.write(linha + "\n");
}

function perguntar(linha) {
  return new Promise((ok) => {
    if (!mouse) ligarMouse();
    esperando.push(ok);
    enviar(linha);
  });
}

function traduzir(c) {
  if (!Array.isArray(c)) return null;
  const [nome, a, b] = c;
  const limitar = (v) => Math.max(-50000, Math.min(50000, v)).toFixed(2);
  if ((nome === "m" || nome === "a") && Number.isFinite(a) && Number.isFinite(b)) return `${nome} ${limitar(a)} ${limitar(b)}`;
  if ((nome === "d" || nome === "u") && (a === "l" || a === "r")) return `${nome} ${a}`;
  if (nome === "bipe" && Number.isInteger(a) && a >= 100 && a <= 5000) return `bipe ${a}`;
  return null;
}

// ---- HTTP ----
function nomeDoArquivo() {
  const d = new Date();
  const n = (v, t = 2) => String(v).padStart(t, "0");
  return `print_${d.getFullYear()}-${n(d.getMonth() + 1)}-${n(d.getDate())}` +
    `_${n(d.getHours())}-${n(d.getMinutes())}-${n(d.getSeconds())}-${n(d.getMilliseconds(), 3)}.png`;
}

function responder(res, status, corpo, tipo = "application/json; charset=utf-8") {
  res.writeHead(status, { "Content-Type": tipo, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(Buffer.isBuffer(corpo) || typeof corpo === "string" ? corpo : JSON.stringify(corpo));
}

async function controlar(req, res) {
  const partes = [];
  let total = 0;
  for await (const parte of req) {
    total += parte.length;
    if (total > LIMITE) return responder(res, 413, { erro: "Pedido grande demais" });
    partes.push(parte);
  }
  let comandos;
  try { comandos = JSON.parse(Buffer.concat(partes)).map(traduzir); } catch { comandos = [null]; }
  if (comandos.includes(null)) return responder(res, 400, { erro: "Comando inválido" });
  comandos.forEach(enviar);
  responder(res, 200, {});
}

async function tirarPrint(res) {
  await mkdir(PRINTS, { recursive: true });
  const nome = nomeDoArquivo();
  const resposta = await perguntar("print " + path.join(PRINTS, nome));
  if (resposta !== "ok") return responder(res, 500, { erro: resposta.replace(/^erro /, "") });
  console.log(`Salvo: prints\\${nome}`);
  responder(res, 201, { nome });
}

const servidor = createServer(async (req, res) => {
  try {
    if (req.headers.host !== `localhost:${PORTA}`) return responder(res, 403, { erro: "Host não permitido" });
    const { pathname } = new URL(req.url, ENDERECO);

    if (req.method === "POST") {
      // Impede que outro site aberto no navegador mexa no mouse ou tire prints.
      if (req.headers.origin !== ENDERECO) return responder(res, 403, { erro: "Origem não permitida" });
      if (pathname === "/api/controle") return await controlar(req, res);
      if (pathname === "/api/prints") return await tirarPrint(res);
      if (pathname === "/api/monitor") {
        const [tipo, ...medidas] = (await perguntar("monitor")).split(" ");
        return tipo === "monitor" ? responder(res, 200, medidas.map(Number)) : responder(res, 500, { erro: medidas.join(" ") });
      }
    }
    if (req.method !== "GET") return responder(res, 405, { erro: "Método não permitido" });
    if (pathname === "/api/prints") {
      const nomes = (await readdir(PRINTS)).filter((n) => NOME_VALIDO.test(n)).sort().reverse();
      return responder(res, 200, { pasta: PRINTS, total: nomes.length, nomes: nomes.slice(0, 12) });
    }
    if (pathname.startsWith("/prints/")) {
      const nome = pathname.slice("/prints/".length);
      if (NOME_VALIDO.test(nome)) {
        return responder(res, 200, await readFile(path.join(PRINTS, nome)), nome.endsWith("png") ? "image/png" : "image/jpeg");
      }
    }
    if (Object.hasOwn(PAGINAS, pathname)) {
      const [arquivo, tipo] = PAGINAS[pathname];
      return responder(res, 200, await readFile(path.join(RAIZ, arquivo)), tipo);
    }
    responder(res, 404, { erro: "Não encontrado" });
  } catch (e) {
    if (e.code !== "ENOENT") console.error(e);
    if (!res.headersSent) responder(res, e.code === "ENOENT" ? 404 : 500, { erro: e.message });
  }
});

servidor.on("error", (e) => {
  console.error(e.code === "EADDRINUSE"
    ? `A porta ${PORTA} já está em uso. Se o programa já estiver aberto, acesse ${ENDERECO}`
    : e.message);
  process.exit(1);
});

await mkdir(PRINTS, { recursive: true });
servidor.listen(PORTA, "localhost", () => {
  ligarMouse();
  console.log(`Aberto em ${ENDERECO}\nPrints em ${PRINTS}\nFeche esta janela para encerrar.`);
  if (process.argv.includes("--abrir")) spawn("cmd", ["/c", "start", "", ENDERECO], { stdio: "ignore" });
});
