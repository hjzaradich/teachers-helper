// Made-up files for tests, here and end to end.
import { randomBytes } from 'node:crypto';

/** A PDF with `pages` pages, each with the same line of `text`. The page `badPage` leads back to the list of pages, so it cannot be read. */
export function makePdf({ pages = 1, text = 'A made-up lab report', trailer = '', extra = [] as string[], badPage = 0 } = {}): Buffer {
  const drawing = `0 0 0 rg 0 300 100 100 re f BT /F1 24 Tf 20 100 Td (${text}) Tj ET`;
  const kids = Array.from({ length: pages }, (_, i) => `${4 + i} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
    `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`,
    ...Array.from(
      { length: pages },
      (_, i) =>
        i + 1 === badPage
          ? '<< /Type /Pages /Kids [2 0 R] /Count 1 >>'
          : '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 3 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>',
    ),
    ...extra,
  ];
  let file = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  file += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${trailer}>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(file, 'latin1');
}

/** One that asks for a password: what it keeps about its passwords matches none. */
export function makeLockedPdf(): Buffer {
  const hex = (bytes: number) => randomBytes(bytes).toString('hex');
  const id = hex(16);
  return makePdf({
    trailer: `/Encrypt 5 0 R /ID [<${id}> <${id}>] `,
    extra: [`<< /Filter /Standard /V 1 /R 2 /P -4 /O <${hex(32)}> /U <${hex(32)}> >>`],
  });
}
