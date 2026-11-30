// Throwaway fixtures with controlled fonts and PDF text objects.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { readFile, writeFile } from 'node:fs/promises';
const fontBytes = await readFile(new URL('./fixtures/Roboto-Regular.ttf', import.meta.url));
for (const kind of ['same-font', 'longer-text', 'missing-glyph']) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset: kind === 'missing-glyph' });
  const ui = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.drawText('A small correction. The same document.', { x: 48, y: 727, size: 20, font: ui, color: rgb(.12, .18, .28) });
  page.drawText('PDF editing feasibility sample', { x: 48, y: 700, size: 11, font: ui });
  page.drawRectangle({ x: 40, y: 520, width: 532, height: 110, color: rgb(.90, .95, 1) });
  page.drawLine({ start: { x: 40, y: 540 }, end: { x: 572, y: 540 }, thickness: .5, color: rgb(.4, .6, .8) });
  page.drawText(kind === 'longer-text' ? 'Qty: 9 items' : kind === 'missing-glyph' ? '5' : 'Qty: 5 items', { x: 60, y: 580, size: 24, font, color: rgb(.1, .2, .35) });
  page.drawText('The blue background and this rule must remain intact.', { x: 60, y: 550, size: 11, font: ui });
  page.drawText('Unrelated text stays exactly where it was.', { x: 48, y: 460, size: 14, font: ui });
  const image = await doc.embedPng(Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')));
  page.drawImage(image, { x: 48, y: 390, width: 28, height: 28 });
  const second = doc.addPage([612, 792]);
  second.drawText('Page two must remain unchanged.', { x: 48, y: 720, size: 18, font: ui });
  await writeFile(new URL(`./fixtures/${kind}.pdf`, import.meta.url), await doc.save());
}
