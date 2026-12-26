"""Cuts Roboto Flex to the part of its design space the app uses (weight 400-600, width 100-151).

The files of @fontsource-variable/roboto-flex carry weight 100-1000 and width 25-151: 60 KB for Latin, where the app needs 34.
400 is the default weight of the font, so starting there drops a whole master (380-600 would be 39 KB).

    pip install fonttools==4.69.1 brotli
    python tools/fonts/limit-axes.py        # rewrites apps/web/src/styles/fonts/*.woff2

Run it again when the package is updated or when a token leaves these ranges (apps/web/src/styles/font.test.ts says so).
The licence (SIL OFL 1.1, no reserved font name) allows it and travels with the files as OFL.txt.
"""
import os
import shutil

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "apps", "web")
SOURCE = os.path.join(ROOT, "node_modules", "@fontsource-variable", "roboto-flex")
TARGET = os.path.join(ROOT, "src", "styles", "fonts")
RANGES = {"wght": (400, 600), "wdth": (100, 151)}

for subset in ("latin", "latin-ext"):
    font = TTFont(os.path.join(SOURCE, "files", f"roboto-flex-{subset}-wdth-normal.woff2"), recalcTimestamp=False)
    font = instancer.instantiateVariableFont(font, RANGES)
    font.flavor = "woff2"
    path = os.path.join(TARGET, f"roboto-flex-{subset}.woff2")
    font.save(path)
    print(path, os.path.getsize(path))
shutil.copyfile(os.path.join(SOURCE, "LICENSE"), os.path.join(TARGET, "OFL.txt"))
