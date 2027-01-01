# Makes the empty PowerPoint file that the app fills with slides, as a module the app can import.
# Needs python-pptx, so run it in a cloud session. It writes the same bytes each time:
#   python3 scripts/make-slide-base.py
import base64
import io
import textwrap
import zipfile
from pathlib import Path

from lxml import etree
from pptx import Presentation
from pptx.enum.shapes import PP_PLACEHOLDER
from pptx.util import Pt

OUT = Path(__file__).parent.parent / 'src/main/handoff/slides/base.ts'
REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'

# Title and no author. `build.ts` fills the title in.
CORE = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" \
xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title></dc:title></cp:coreProperties>"""

deck = Presentation()
master = deck.slide_master

# python-pptx starts from a 4:3 file. Make it 16:9, and the places on it as much wider.
factor = 12192000 / deck.slide_width
deck.slide_width = 12192000
del deck.element.sldSz.attrib['type']
for holder in [master, *deck.slide_layouts]:
    for shape in holder.placeholders:
        if shape._element.spPr.xfrm is not None:
            shape.left, shape.width = round(shape.left * factor), round(shape.width * factor)


def set_sizes(style, sizes):
    for level, size in enumerate(sizes, 1):
        style.find(f'.//{{*}}lvl{level}pPr/{{*}}defRPr').set('sz', str(Pt(size).centipoints))


# The sizes most slides can have as they are. `build.ts` knows them too, and only sets smaller ones.
styles = master._element.find('.//{*}txStyles')
set_sizes(styles.find('{*}titleStyle'), [36])
set_sizes(styles.find('{*}bodyStyle'), [28, 24, 20, 18, 18])
title_style = deck.slide_layouts[0].placeholders[0]._element.txBody.find('{*}lstStyle')
level = etree.SubElement(title_style, title_style.tag.replace('lstStyle', 'lvl1pPr'))
etree.SubElement(level, title_style.tag.replace('lstStyle', 'defRPr')).set('sz', '4400')

# The notes of a first slide bring the notes master with them. The slide itself goes again.
deck.slides.add_slide(deck.slide_layouts[0]).notes_slide
# The picture of the slide on the notes page is 4:3 as well.
picture = next(s for s in deck.notes_master.placeholders if s.placeholder_format.type == PP_PLACEHOLDER.SLIDE_IMAGE)
picture.height = round(picture.width * 9 / 16)
slide_id = deck.slides._sldIdLst[0]
deck.part.drop_rel(slide_id.rId)
deck.slides._sldIdLst.remove(slide_id)
# Two tags and not one that closes itself, so that `build.ts` can put its slides in between.
deck.slides._sldIdLst.text = ''
# python-pptx does not list the notes master in the presentation, which the format asks for.
notes_rel = next(id for id, rel in deck.part.rels.items() if rel.reltype.endswith('/notesMaster'))
masters = deck.element.find('{*}sldMasterIdLst')
notes_masters = etree.Element(masters.tag.replace('sldMasterIdLst', 'notesMasterIdLst'))
etree.SubElement(notes_masters, masters.tag.replace('sldMasterIdLst', 'notesMasterId')).set(f'{REL}id', notes_rel)
masters.addnext(notes_masters)

# Left over from the file python-pptx starts from: a picture of it, a printer, guides for 4:3 and counts of
# slides and words that would be wrong. Every one of them may be missing.
for rels in (deck.part.package._rels, deck.part.rels):
    for id, rel in list(rels.items()):
        if rel.reltype.endswith(('/thumbnail', '/printerSettings', '/viewProps', '/extended-properties')):
            rels.pop(id)

saved = io.BytesIO()
deck.save(saved)
packed = io.BytesIO()
with zipfile.ZipFile(saved) as source, zipfile.ZipFile(packed, 'w') as target:
    for name in source.namelist():
        data = CORE if name == 'docProps/core.xml' else source.read(name)
        # ZipInfo's own date is 1 January 1980, so the day it is made does not show.
        target.writestr(zipfile.ZipInfo(name), data, zipfile.ZIP_DEFLATED, 9)

lines = '\n'.join(textwrap.wrap(base64.b64encode(packed.getvalue()).decode(), 116))
OUT.parent.mkdir(exist_ok=True)
OUT.write_text(
    '// Made by scripts/make-slide-base.py. Do not edit by hand.\n'
    '/** A PowerPoint file with a design and no slides, as base64. The line breaks are not part of it. */\n'
    f'export const SLIDE_BASE = `\n{lines}\n`;\n'
)
print(f'{OUT}: {len(packed.getvalue())} bytes as a PowerPoint file')
