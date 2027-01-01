/* global __dirname, Buffer */
// Makes the sample files in this folder, for the tests. Run it with `node` after changing it, and commit both.
// The text is made up. Nothing here comes from a real class.
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { zipSync, strToU8 } = require('fflate');

const save = (name, bytes) => writeFileSync(join(__dirname, name), bytes);
const sample = (name) => readFileSync(join(__dirname, name));

// A fixed date, so that the same text gives the same file.
const zip = (files) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${xml}`)])), {
    mtime: new Date(2000, 0, 1),
  });

const TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const RELATIONS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const typesOf = (parts) =>
  `<Types xmlns="${TYPES}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
  `${parts.map(([name, type]) => `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')}</Types>`;
const relationsOf = (...list) =>
  `<Relationships xmlns="${RELATIONS}">${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

// Word
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const run = (text) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
const paragraph = (...runs) => `<w:p>${runs.join('')}</w:p>`;
const cell = (text) => `<w:tc>${paragraph(run(text))}</w:tc>`;
const word = (body, more = {}) =>
  zip({
    '[Content_Types].xml': typesOf([
      ['word/document.xml', 'wordprocessingml.document.main'],
      ...Object.keys(more).map((name) => [`word/${name}.xml`, `wordprocessingml.${name.replace(/\d/, '')}`]),
    ]),
    '_rels/.rels': relationsOf(['officeDocument', 'word/document.xml']),
    'word/_rels/document.xml.rels': relationsOf(...Object.keys(more).map((name) => [name.replace(/\d/, ''), `${name}.xml`])),
    'word/document.xml': `<w:document ${W}><w:body>${body}</w:body></w:document>`,
    ...Object.fromEntries(Object.entries(more).map(([name, xml]) => [`word/${name}.xml`, xml])),
  });

save(
  'a.docx',
  word(
    paragraph(run('Os'), '<w:proofErr w:type="spellStart"/>', run('mosis moves wa'), '<w:bookmarkStart w:id="0" w:name="a &gt; b > c"/>', run('ter'), run(' across a membrane &amp; back.')) +
      paragraph(run('Before the tab'), '<w:r><w:tab/></w:r>', run('after the tab'), '<w:r><w:br/></w:r>', run('after the break')) +
      paragraph('<w:del w:id="1"><w:r><w:delText>crossed out</w:delText></w:r></w:del>', '<w:r><w:instrText>PAGE</w:instrText></w:r>', run('kept')),
    {
      header1: `<w:hdr ${W}>${paragraph(run('Made-up cell unit'))}</w:hdr>`,
      footnotes: `<w:footnotes ${W}><w:footnote w:id="2">${paragraph(run('A note on aquaporins'))}</w:footnote></w:footnotes>`,
    },
  ),
);
save('table.docx', word(`<w:tbl><w:tr>${cell('Tube one')}${cell('Tube two')}</w:tr><w:tr>${cell('Salt water')}${cell('Plain water')}</w:tr></w:tbl>${paragraph()}`));
save('damaged.docx', sample('a.docx').subarray(0, 700));

// PowerPoint, with only the parts that are read
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const slide = (kind, ...lines) =>
  `<p:${kind} ${A}><p:cSld><p:spTree><p:sp><p:txBody>${lines.map((runs) => `<a:p>${runs.map((t) => `<a:r><a:t>${t}</a:t></a:r>`).join('<a:br/>')}</a:p>`).join('')}</p:txBody></p:sp></p:spTree></p:cSld></p:${kind}>`;
save(
  'a.pptx',
  zip({
    'ppt/slides/slide10.xml': slide('sld', ['The last slide']),
    'ppt/slides/slide2.xml': slide('sld', ['Next slide'], ['Line one', 'line two']),
    'ppt/slides/slide1.xml': slide('sld', ['Osmosis moves water across a membrane']),
    'ppt/notesSlides/notesSlide1.xml': slide('notes', ['Ask what a turgid cell is']),
    'ppt/slideLayouts/slideLayout1.xml': slide('sldLayout', ['Click to add a title']),
  }),
);

// Text and web page
save('a.txt', 'Osmosis moves water\nacross a membrane.\n');
save(
  'a.html',
  `<!DOCTYPE html>
<html><head><title>Cells &amp; water</title>
<style>p > b { color: red }</style>
<script>function hidden() { return "<p>not text</p>"; }</script></head>
<body><!-- a <b>remark</b> --><h1>Transport</h1><p title="a > b">Osmosis moves <b>wa</b>ter across&nbsp;a&#32;membrane.</p>
<table><tr><td>Tube one</td><td>Tube two</td></tr></table>CO<sub>2</sub> caf&eacute; &#x3b1;<br>new line</body></html>
`,
);

// PDF, written by hand: two pages in a standard font
function pdf(pages, encrypt) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  pages.forEach((lines, i) => {
    const content = `BT /F1 14 Tf 72 720 Td 20 TL ${lines.map((line) => `(${line}) Tj T*`).join(' ')} ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
  });
  if (encrypt) objects.push(encrypt);
  let file = '%PDF-1.4\n';
  const places = objects.map((object, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const end = file.length;
  const id = '<00112233445566778899aabbccddeeff>';
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /ID [${id}${id}]${encrypt ? ` /Encrypt ${objects.length} 0 R` : ''} >>\nstartxref\n${end}\n%%EOF\n`;
  return Buffer.from(file, 'latin1');
}

const pages = [['Osmosis moves water across a mem-', 'brane from low to high solute.'], ['The second page is about diffusion.']];
save('a.pdf', pdf(pages));
// These keys fit no password, so a reader can only ask for one. That is all the tests need.
save('locked.pdf', pdf(pages, `<< /Filter /Standard /V 1 /R 2 /P -4 /O <${'5a'.repeat(32)}> /U <${'a5'.repeat(32)}> >>`));
