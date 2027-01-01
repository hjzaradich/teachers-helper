# Makes three PowerPoint files with the app's own code, opens them with python-pptx and turns them into pictures
# to look at: the sample deck, a deck as full as the instructions to Claude allow, and the largest the format allows.
# Needs python-pptx, LibreOffice and poppler, so run it in a cloud session:
#   python3 scripts/check-slides.py OUT-FOLDER
import json
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

from pptx import Presentation

ROOT = Path(__file__).parent.parent
BUILD = """
const { readFileSync, writeFileSync } = require('node:fs');
const [deck, out] = process.argv.slice(1);
import('vite')
  .then(({ runnerImport }) => runnerImport('./src/main/handoff/slides/build.ts'))
  .then(({ module }) => writeFileSync(out, module.buildSlides(JSON.parse(readFileSync(deck, 'utf8')))));
"""


def slide(title, bullets, table=None, kind='content', long=''):
    return dict(kind=kind, title=title, bullets=bullets, tables=[table] if table else [],
                pictureIdea=long[:500], answer=long[:2000], notes=long[:3000])


def sample():
    answer = ROOT / 'src/main/handoff/samples/slide-deck/result.json'
    return json.loads(answer.read_text())['jobs'][0]['output']


def full():
    title = 'Water moves across the membrane toward the side with more solute'
    bullet = 'Water molecules cross the membrane in both directions, but more of them move toward dissolved sugar.'
    table = dict(columns=['Round', 'Left to right', 'Right to left', 'Water on left', 'Water on right'],
                 rows=[['Plain water', 'toward more solute', 'stays the same', '', 'no net movement']] * 7)
    return dict(title='As full as the instructions allow', slides=[
        slide(title, [bullet] * 5),
        slide(title, [bullet] * 2, table),
        slide(title, [], table),
        slide(title, [bullet] * 2, dict(table, rows=table['rows'][:5])),
        slide(title, [bullet] * 2, dict(table, rows=[['heterozygous chromosome combination'] * 5] * 5)),
        slide(title, [bullet] * 2, kind='title'),
        slide(title, [bullet] * 5, kind='title'),
    ])


def largest():
    long = 'The membrane lets water through. ' * 100
    table = dict(columns=[long[:60].strip()] * 5, rows=[[long[:120].strip()] * 5] * 7)
    kinds = ['content', 'question', 'title']
    return dict(title=long[:200].strip(), slides=[
        slide(long[:120].strip(), [long[:200].strip()] * 6, table if i % 2 else None, kinds[i % 3], long)
        for i in range(40)
    ])


def check(path, deck):
    opened = Presentation(path)
    assert len(opened.slides) == len(deck['slides'])
    for shown, wanted in zip(opened.slides, deck['slides']):
        assert shown.shapes.title.text_frame.text == wanted['title']
        if wanted['bullets']:
            assert [p.text for p in shown.placeholders[1].text_frame.paragraphs] == wanted['bullets']
        tables = [s.table for s in shown.shapes if s.has_table]
        cells = [[[c.text for c in row.cells] for row in t.rows] for t in tables]
        assert cells == [[t['columns'], *t['rows']] for t in wanted['tables']]
        notes = shown.notes_slide.notes_text_frame.text
        assert all(wanted[field] in notes for field in ('answer', 'notes', 'pictureIdea'))


def draw(path, out):
    """Pictures of the slides at the sizes the app set. LibreOffice would shrink a text that is too long and hide it."""
    with tempfile.TemporaryDirectory() as folder:
        plain = Path(folder) / path.name
        with zipfile.ZipFile(path) as source, zipfile.ZipFile(plain, 'w') as target:
            for name in source.namelist():
                target.writestr(name, source.read(name).replace(b'<a:normAutofit/>', b'<a:noAutofit/>'))
        subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', folder, plain],
                       check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['pdftoppm', '-r', '60', '-png', plain.with_suffix('.pdf'), out / path.stem], check=True)


out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
for make in (sample, full, largest):
    deck, path = make(), out / f'{make.__name__}.pptx'
    with tempfile.NamedTemporaryFile('w', suffix='.json') as file:
        json.dump(deck, file)
        file.flush()
        subprocess.run(['node', '-e', BUILD, file.name, path], cwd=ROOT, check=True)
    check(path, deck)
    draw(path, out)
    print(f'{path}: {len(deck["slides"])} slides, opened and drawn')
