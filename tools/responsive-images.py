#!/usr/bin/env python3
"""
Gera as versões menores (WebP) das fotos do site, usadas no srcset.

As fotos originais têm 1350 px de largura, mas no celular o hero ocupa só a
largura da tela (~400 px CSS, ~800 px físicos). Servir a original fazia o
celular baixar o dobro do necessário justamente na imagem do LCP.

Rode quando trocar ou adicionar uma foto em assets/img/ (precisa do Pillow):

    python tools/responsive-images.py
    node tools/build.js

O build.js detecta sozinho os arquivos <nome>-<largura>w.webp ao lado do
original e monta o srcset; sem eles, a página continua usando só a original.
Fotos já convertidas não são refeitas, a não ser que o original seja mais novo.
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
IMG = ROOT / "assets" / "img"

# Larguras geradas por foto. A original (1350 px) continua no srcset como a
# maior opção, então o desktop segue recebendo a mesma imagem de antes.
PHOTO_WIDTHS = (480, 800, 1080)
PHOTOS = [
    "massage-1", "massage-2", "massage-3", "massage-4", "massage-5",
    "portrait-about", "portrait-laugh3", "portrait-smile",
]

# Fotos do consultório (seção #consultorio da home). Vieram do celular com
# 1086 px de largura: a própria original já faz o papel da versão de 1080.
STUDIO_WIDTHS = (480, 800)
STUDIO_PHOTOS = [
    "consultorio-recepcao", "consultorio-espera", "consultorio-sala",
    "consultorio-sala-equipamentos", "consultorio-sala-clara",
    "consultorio-detalhe",
]

# O logo aparece com 53 px (cabeçalho) e 74 px (rodapé) de largura. 112 px
# cobre o cabeçalho até densidade 2x, 160 px o cabeçalho em 3x e o rodapé em
# 2x, 224 px o rodapé em 3x. É uma arte de cores chapadas: em WebP sem perdas
# fica menor que no WebP com perdas (112 px: 4,4 KB contra 4,8 KB em q80) e
# idêntico ao PNG. A fonte é o PNG, não o WebP, para não somar perdas.
LOGO_WIDTHS = (112, 160, 224)

QUALITY = 80


def generate(name, widths, source_ext="webp", lossless=False):
    source = IMG / f"{name}.{source_ext}"
    options = {"lossless": True} if lossless else {"quality": QUALITY}
    with Image.open(source) as im:
        for width in widths:
            if width >= im.width:
                continue
            target = IMG / f"{name}-{width}w.webp"
            if target.exists() and target.stat().st_mtime >= source.stat().st_mtime:
                continue
            height = round(im.height * width / im.width)
            im.resize((width, height), Image.LANCZOS).save(
                target, "WEBP", method=6, **options
            )
            print(f"{target.relative_to(ROOT)}  {target.stat().st_size // 1024} KB")


def logo_full_size():
    """logo-mark.webp (368 px, a maior opção do srcset) também sem perdas."""
    source = IMG / "logo-mark.png"
    target = IMG / "logo-mark.webp"
    if target.exists() and target.stat().st_mtime >= source.stat().st_mtime:
        return
    with Image.open(source) as im:
        im.save(target, "WEBP", lossless=True, method=6)
    print(f"{target.relative_to(ROOT)}  {target.stat().st_size // 1024} KB")


if __name__ == "__main__":
    for photo in PHOTOS:
        generate(photo, PHOTO_WIDTHS)
    for photo in STUDIO_PHOTOS:
        generate(photo, STUDIO_WIDTHS)
    generate("logo-mark", LOGO_WIDTHS, source_ext="png", lossless=True)
    logo_full_size()
