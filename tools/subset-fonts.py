#!/usr/bin/env python3
"""
Reduz as fontes variáveis normais (não itálicas) do site sem mudar o desenho.

O que sai de cada arquivo:
- o trecho do eixo de peso (wght) que o CSS nunca pede: o site usa 400, 500
  e 600, e os arquivos do Google Fonts traziam de 100 a 900. O eixo óptico
  (opsz) da Fraunces fica inteiro, porque os títulos usam de 18 a 144;
- os recursos OpenType que o site nunca liga (swash, frações, numerais
  tabulares). Ficam kern, liga, calt e os de acentuação.
Os caracteres de cada arquivo (cmap) continuam os mesmos, então o
unicode-range do style.css segue valendo.

Resultado em 2026-12: Work Sans latin 49 → 28 KB, Fraunces latin 66 → 57 KB.
Nos pesos usados o desenho é o mesmo (comparado por captura de tela: só
muda o antialiasing de borda, sem mudar largura de letra nem quebra de linha).

Precisa do fontTools com brotli (fora do projeto, que não tem dependências):

    python -m venv .venv-fontes
    .venv-fontes/Scripts/python -m pip install fonttools brotli   (Windows)
    .venv-fontes/bin/python -m pip install fonttools brotli       (Linux/macOS)
    <python do venv> tools/subset-fonts.py
    node tools/build.js     (atualiza o ?v= das fontes no CSS e nas páginas)

Rodar de novo sobre arquivos já reduzidos não corta mais nada: os contornos
ficam iguais e só a data interna (tabela head) e alguns bytes da compressão
mudam. Se algum dia o CSS passar a usar outro peso (300 ou 700, por exemplo),
volte aos arquivos originais (histórico do Git ou Google Fonts) antes de rodar
com o novo intervalo, porque o trecho cortado não volta.
"""

import os
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"

# Intervalo do eixo wght por arquivo: (mínimo, padrão, máximo). O padrão
# precisa estar dentro do intervalo; o da Fraunces original era 900.
PLAN = {
    "fraunces-latin.woff2": {"wght": (400, 600, 600)},
    "fraunces-latin-ext.woff2": {"wght": (400, 600, 600)},
    "work-sans-latin.woff2": {"wght": (400, 400, 600)},
    "work-sans-latin-ext.woff2": {"wght": (400, 400, 600)},
}

# Recursos OpenType mantidos: os que o navegador liga sozinho.
FEATURES = ["kern", "liga", "calt", "ccmp", "locl", "mark", "mkmk", "rvrn"]


def reduce(name, limits):
    path = FONTS / name
    before = path.stat().st_size
    font = TTFont(path, lazy=False)
    unicodes = list(font.getBestCmap().keys())

    options = subset.Options()
    options.flavor = "woff2"
    options.layout_features = FEATURES
    options.name_IDs = ["*"]
    options.notdef_outline = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=unicodes)
    subsetter.subset(font)

    font = instancer.instantiateVariableFont(font, limits)
    font.flavor = "woff2"
    tmp = path.with_suffix(".tmp")
    font.save(tmp)
    os.replace(tmp, path)
    print(f"{name}: {before // 1024} KB -> {path.stat().st_size // 1024} KB")


if __name__ == "__main__":
    for name, limits in PLAN.items():
        reduce(name, limits)
