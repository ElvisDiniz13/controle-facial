"""Move o mouse, clica e captura a tela. Recebe um comando por linha na entrada padrão.

m DX DY        move o ponteiro (pixels, relativo)
a X Y         leva o ponteiro até o ponto (pixels, absoluto)
monitor       responde "monitor ESQUERDA TOPO LARGURA ALTURA" de onde está o ponteiro
d l | d r      aperta o botão principal (l) ou secundário (r)
u l | u r      solta o botão
print CAMINHO  salva em PNG o monitor onde está o ponteiro; responde "ok" ou "erro ..."
bipe HZ        toca um som curto

Usa só a biblioteca padrão do Python.
"""
import ctypes
import queue
import struct
import sys
import threading
import time
import winsound
import zlib
from ctypes import wintypes as w

user32 = ctypes.WinDLL("user32", use_last_error=True)
gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)

PASSO = 0.008  # segundos entre os passos do movimento
PAUSA_MANUAL = 1.0  # se a pessoa mexer no mouse de verdade, a cabeça espera este tempo
SEM_SINAL = 0.8  # solta os botões se a página parar de mandar comandos
CLIQUE_DUPLO_MAX = 0.9  # duas piscadas até este intervalo valem como clique duplo


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", w.LONG), ("dy", w.LONG), ("mouseData", w.DWORD), ("dwFlags", w.DWORD),
                ("time", w.DWORD), ("dwExtraInfo", ctypes.c_size_t)]


class INPUT(ctypes.Structure):
    _fields_ = [("type", w.DWORD), ("mi", MOUSEINPUT)]


class MONITORINFO(ctypes.Structure):
    _fields_ = [("cbSize", w.DWORD), ("rcMonitor", w.RECT), ("rcWork", w.RECT), ("dwFlags", w.DWORD)]


class BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [("biSize", w.DWORD), ("biWidth", w.LONG), ("biHeight", w.LONG), ("biPlanes", w.WORD),
                ("biBitCount", w.WORD), ("biCompression", w.DWORD), ("biSizeImage", w.DWORD),
                ("biXPelsPerMeter", w.LONG), ("biYPelsPerMeter", w.LONG), ("biClrUsed", w.DWORD),
                ("biClrImportant", w.DWORD)]


def declarar(funcao, retorno, *argumentos):
    funcao.restype, funcao.argtypes = retorno, argumentos


declarar(user32.SendInput, w.UINT, w.UINT, ctypes.POINTER(INPUT), ctypes.c_int)
declarar(user32.MonitorFromPoint, w.HANDLE, w.POINT, w.DWORD)
declarar(user32.GetMonitorInfoW, w.BOOL, w.HANDLE, ctypes.POINTER(MONITORINFO))
declarar(user32.GetDC, w.HDC, w.HWND)
declarar(user32.ReleaseDC, ctypes.c_int, w.HWND, w.HDC)
declarar(gdi32.CreateCompatibleDC, w.HDC, w.HDC)
declarar(gdi32.CreateCompatibleBitmap, w.HBITMAP, w.HDC, ctypes.c_int, ctypes.c_int)
declarar(gdi32.SelectObject, w.HGDIOBJ, w.HDC, w.HGDIOBJ)
declarar(gdi32.DeleteObject, w.BOOL, w.HGDIOBJ)
declarar(gdi32.DeleteDC, w.BOOL, w.HDC)
declarar(gdi32.BitBlt, w.BOOL, w.HDC, *[ctypes.c_int] * 4, w.HDC, ctypes.c_int, ctypes.c_int, w.DWORD)
declarar(gdi32.GetDIBits, ctypes.c_int, w.HDC, w.HBITMAP, w.UINT, w.UINT, ctypes.c_void_p, ctypes.c_void_p, w.UINT)
declarar(user32.SetProcessDpiAwarenessContext, w.BOOL, w.HANDLE)

# Coordenadas em pixels reais mesmo com monitores em escalas diferentes.
user32.SetProcessDpiAwarenessContext(w.HANDLE(-4))
ctypes.WinDLL("winmm").timeBeginPeriod(1)


def posicao():
    p = w.POINT()
    user32.GetCursorPos(ctypes.byref(p))
    return p.x, p.y


def botao(nome, apertar):
    # Respeita quem inverteu os botões do mouse no Windows (SM_SWAPBUTTON = 23).
    esquerdo = (nome == "l") != bool(user32.GetSystemMetrics(23))
    sinal = (0x0002 if apertar else 0x0004) if esquerdo else (0x0008 if apertar else 0x0010)
    evento = INPUT(0, MOUSEINPUT(0, 0, 0, sinal, 0, 0))
    user32.SendInput(1, ctypes.byref(evento), ctypes.sizeof(INPUT))


def monitor(ponto):
    info = MONITORINFO(cbSize=ctypes.sizeof(MONITORINFO))
    if not user32.GetMonitorInfoW(user32.MonitorFromPoint(w.POINT(*ponto), 2), ctypes.byref(info)):
        raise OSError("monitor não encontrado")
    r = info.rcMonitor
    return r.left, r.top, r.right - r.left, r.bottom - r.top


def capturar(caminho, ponto):
    esquerda, topo, largura, altura = monitor(ponto)
    tela = user32.GetDC(None)
    memoria = gdi32.CreateCompatibleDC(tela)
    mapa = gdi32.CreateCompatibleBitmap(tela, largura, altura)
    try:
        anterior = gdi32.SelectObject(memoria, mapa)
        copiou = gdi32.BitBlt(memoria, 0, 0, largura, altura, tela, esquerda, topo, 0x40CC0020)
        gdi32.SelectObject(memoria, anterior)
        cabecalho = BITMAPINFOHEADER(ctypes.sizeof(BITMAPINFOHEADER), largura, -altura, 1, 32)
        bgra = ctypes.create_string_buffer(largura * altura * 4)
        if not copiou or not gdi32.GetDIBits(memoria, mapa, 0, altura, bgra, ctypes.byref(cabecalho), 0):
            raise OSError("o Windows não permitiu capturar a tela")
    finally:
        gdi32.DeleteObject(mapa)
        gdi32.DeleteDC(memoria)
        user32.ReleaseDC(None, tela)

    bruto = bgra.raw
    rgb = bytearray(largura * altura * 3)
    rgb[0::3], rgb[1::3], rgb[2::3] = bruto[2::4], bruto[1::4], bruto[0::4]
    linha = largura * 3
    pontos = b"".join(b"\0" + rgb[i:i + linha] for i in range(0, len(rgb), linha))

    def bloco(tipo, dados):
        return struct.pack(">I", len(dados)) + tipo + dados + struct.pack(">I", zlib.crc32(tipo + dados))

    with open(caminho, "xb") as arquivo:
        arquivo.write(b"\x89PNG\r\n\x1a\n"
                      + bloco(b"IHDR", struct.pack(">IIBBBBB", largura, altura, 8, 2, 0, 0, 0))
                      + bloco(b"IDAT", zlib.compress(pontos, 3)) + bloco(b"IEND", b""))


def responder_print(caminho, ponto):
    try:
        capturar(caminho, ponto)
        print("ok", flush=True)
    except Exception as e:
        print("erro", str(e).replace("\n", " "), flush=True)


def ler(fila):
    for linha in sys.stdin:
        fila.put(linha.strip())
    fila.put(None)


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    fila = queue.Queue()
    threading.Thread(target=ler, args=(fila,), daemon=True).start()

    apertados = set()
    falta_x = falta_y = 0.0
    esperado = posicao()
    manual_ate = 0.0
    ultimo_sinal = ultimo_clique = 0.0
    duplo_do_windows = user32.GetDoubleClickTime() / 1000

    while True:
        movendo = abs(falta_x) >= 1 or abs(falta_y) >= 1
        try:
            comando = fila.get(timeout=PASSO if movendo else 0.2)
        except queue.Empty:
            comando = ""
        agora = time.monotonic()

        if comando is None:
            break
        if comando:
            ultimo_sinal = agora
            nome, _, resto = comando.partition(" ")
            if nome == "m":
                x, y = resto.split()
                falta_x += float(x)
                falta_y += float(y)
            elif nome == "a":
                atual = posicao()
                falta_x, falta_y = (float(v) - p for v, p in zip(resto.split(), atual))
            elif nome == "monitor":
                try:
                    print("monitor", *monitor(posicao()), flush=True)
                except OSError as e:
                    print("erro", e, flush=True)
            elif nome == "d" and resto not in apertados:
                # Chega primeiro ao ponto certo, para não clicar no meio do caminho.
                if agora >= manual_ate and (falta_x or falta_y):
                    x, y = posicao()
                    user32.SetCursorPos(x + round(falta_x), y + round(falta_y))
                    esperado = posicao()
                falta_x = falta_y = 0.0
                # Piscar leva mais tempo que clicar: refaz o 1º clique se o Windows já o "esqueceu".
                if resto == "l":
                    if duplo_do_windows * 0.9 < agora - ultimo_clique <= CLIQUE_DUPLO_MAX:
                        botao("l", True)
                        botao("l", False)
                        ultimo_clique = 0.0
                    else:
                        ultimo_clique = agora
                botao(resto, True)
                apertados.add(resto)
            elif nome == "u" and resto in apertados:
                botao(resto, False)
                apertados.discard(resto)
            elif nome == "print":
                threading.Thread(target=responder_print, args=(resto, posicao())).start()
            elif nome == "bipe":
                threading.Thread(target=winsound.Beep, args=(int(resto), 120), daemon=True).start()
            if not fila.empty():
                continue

        if apertados and agora - ultimo_sinal > SEM_SINAL:
            for b in list(apertados):
                botao(b, False)
            apertados.clear()

        atual = posicao()
        if abs(atual[0] - esperado[0]) > 3 or abs(atual[1] - esperado[1]) > 3:
            manual_ate = agora + PAUSA_MANUAL  # alguém mexeu no mouse de verdade
        esperado = atual
        if agora < manual_ate:
            falta_x = falta_y = 0.0
            continue
        if abs(falta_x) >= 1 or abs(falta_y) >= 1:
            # Anda uma fração por vez, para o ponteiro deslizar entre um quadro e outro da câmera.
            passo = [int(f * 0.35) or (0 if abs(f) < 1 else (1 if f > 0 else -1)) for f in (falta_x, falta_y)]
            falta_x -= passo[0]
            falta_y -= passo[1]
            user32.SetCursorPos(atual[0] + passo[0], atual[1] + passo[1])
            esperado = posicao()

    for b in apertados:
        botao(b, False)


if __name__ == "__main__":
    main()
