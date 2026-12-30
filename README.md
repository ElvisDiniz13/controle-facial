# Controle facial

Controle o mouse do Windows com a cabeça ou com o olhar e clique piscando, usando só uma webcam comum. A ideia é acessibilidade: usar o computador sem as mãos.

## Gestos

| Gesto | Ação |
|---|---|
| Mover a cabeça (ou os olhos) | Move o ponteiro |
| Fechar o olho direito | Botão esquerdo; no modo cabeça, mantenha fechado e mova para arrastar |
| Fechar o olho esquerdo | Botão direito |
| Piscar os dois olhos duas vezes | Captura a tela onde está o mouse |
| Fechar os dois olhos por 2,5 s | Pausa ou retoma o controle |

## Como usar

Você precisa de Windows, webcam, Chrome ou Edge, [Node.js](https://nodejs.org) e [Python 3](https://www.python.org) (com `python` no PATH). Não há pacotes para instalar.

1. Baixe o projeto e abra o `Iniciar.bat`.
2. Na página que abrir, clique em **Ligar câmera** e siga a calibração das piscadas.
3. Clique em **Controlar o mouse**. A página pode ficar atrás das outras janelas.

Depois da primeira vez, a câmera liga sozinha e dá para começar sem as mãos: feche os dois olhos por 2,5 s. É preciso internet para carregar o detector de rosto.

O modo **Olhos** tem uma calibração própria, com nove pontos na tela, e é menos preciso que o modo **Cabeça**.

## Detalhes que fazem diferença

- **Piscada natural não clica:** um olho só vale quando está bem fechado e o outro está claramente aberto.
- **Clique no lugar certo:** fechar o olho puxa um pouco o rosto, então o ponteiro volta para onde estava antes.
- **Calibração para cada pessoa:** se dois gestos ficam parecidos demais, o programa avisa e pede para repetir.
- **O mouse de verdade tem prioridade:** se alguém mexer nele, o controle facial espera um segundo.
- **Nada fica preso:** se o rosto some ou a página para de responder, os botões são soltos.

## Privacidade e segurança

A imagem da câmera é processada no navegador e não é enviada para a internet. As capturas de tela ficam na pasta `prints`, no seu computador, fora do Git.

O servidor só aceita conexões do próprio computador e recusa comandos vindos de outros sites.

## Como funciona

```
câmera → index.html → servidor.mjs → mouse.py → Windows
```

| Arquivo | Papel |
|---|---|
| `index.html` | Câmera, detecção do rosto, calibração e controles |
| `gestos.mjs` | Transforma piscadas em cliques e o movimento da cabeça em movimento do ponteiro |
| `olhar.mjs` | Estima para onde a pessoa olha a partir da íris |
| `servidor.mjs` | Servidor local que repassa os comandos |
| `mouse.py` | Move, clica e captura a tela pela API do Windows |
| `testes.mjs` | Testes da lógica, sem câmera |

A detecção do rosto usa o [MediaPipe Face Landmarker](https://github.com/google-ai-edge/mediapipe) (Apache 2.0), baixado na hora do uso.

Para rodar os testes:

```bash
node testes.mjs
```

## Limitações

- Só funciona no Windows.
- Luz fraca e reflexo nos óculos atrapalham a detecção.
- É um projeto pessoal, não um produto de tecnologia assistiva certificado.

## Feito com o Claude

O projeto foi desenvolvido com o Claude, da Anthropic.

## Licença

[MIT](LICENSE)
