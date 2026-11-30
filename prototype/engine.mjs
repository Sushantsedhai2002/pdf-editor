// THROWAWAY feasibility engine. Horizontal, ordinary fill-text only.
import mupdf from '../node_modules/mupdf/dist/mupdf.js';
export { mupdf };
export const openPDF = bytes => new mupdf.PDFDocument(bytes);
export const savePDF = doc => {
  const buffer = doc.saveToBuffer('garbage=4,compress=yes');
  const bytes = buffer.asUint8Array().slice();
  buffer.destroy();
  return bytes;
};

export function inspectPage(doc, pageIndex = 0) {
  const page = doc.loadPage(pageIndex);
  const lines = [];
  const draws = [];
  const known = new Map();
  const device = new mupdf.Device({
    fillText(text, ctm, colorspace, color, alpha) {
      text.walk({ showGlyph(font, trm, gid, unicode, wmode) {
        const matrix = mupdf.Matrix.concat(trm, ctm);
        const key = font.pointer;
        if (!known.has(key)) known.set(key, new Map());
        if (gid >= 0 && unicode >= 0) known.get(key).set(String.fromCodePoint(unicode), gid);
        draws.push({ font, matrix, gid, unicode, wmode, colorspace, color: [...color], alpha });
      }});
    },
  });
  page.runPageContents(device, mupdf.Matrix.identity);
  device.close(); device.destroy();
  const structured = page.toStructuredText('preserve-whitespace');
  let line;
  structured.walk({
    beginLine(bbox, wmode, direction) {
      line = { id: lines.length, bbox, wmode, direction, text: '', chars: [] };
      lines.push(line);
    },
    onChar(c, origin, font, size, quad, color) {
      const draw = draws.find(d => d.unicode === c.codePointAt(0) && Math.abs(d.matrix[4] - origin[0]) < .05 && Math.abs(d.matrix[5] - origin[1]) < .05);
      line.text += c;
      line.chars.push({ c, origin, font, size, quad, color, draw });
    },
  });
  for (const l of lines) {
    const first = l.chars[0];
    l.fontName = first?.font.getName() || '';
    l.size = first?.size || 12;
    l.supported = l.wmode === 0 && Math.abs(l.direction[0] - 1) < .001 && Math.abs(l.direction[1]) < .001 && l.chars.every(c => c.draw && c.draw.wmode === 0 && c.draw.alpha === 1 && Math.abs(c.draw.matrix[1]) < .001 && Math.abs(c.draw.matrix[2]) < .001);
  }
  return { page, structured, lines, known, bounds: page.getBounds(), draws };
}

function glyphFor(font, c, known) {
  // A subset can lack a cmap. Reuse glyphs observed on this page first.
  return known.get(font.pointer)?.get(c) ?? font.encodeCharacter(c);
}

export function planEdit(inspection, lineId, value, fallbackFont = null) {
  const line = inspection.lines[lineId];
  if (!line?.supported) throw new Error('This experiment supports horizontal, opaque text. This line uses a different text structure.');
  if (/[\r\n]/.test(value)) throw new Error('Line breaks are not implemented in this feasibility experiment.');
  const before = Array.from(line.text), after = Array.from(value);
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let endBefore = before.length, endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) { endBefore--; endAfter--; }
  if (start === before.length && start === after.length) return { unchanged: true, missing: [], line, value };
  const anchor = line.chars[Math.min(start, line.chars.length - 1)];
  const font = anchor.draw.font;
  const missing = [...new Set(after.slice(start, endAfter).filter(c => glyphFor(font, c, inspection.known) <= 0))];
  if (missing.length && !fallbackFont) return { missing, line, value, fontName: font.getName() };
  let replacementFont = font;
  if (missing.length && fallbackFont) {
    replacementFont = fallbackFont;
    // Keep substitution uniform across the affected word, including unchanged letters.
    while (start > 0 && !/\s/.test(before[start - 1]) && !/\s/.test(after[start - 1])) start--;
    while (endBefore < before.length && !/\s/.test(before[endBefore])) endBefore++;
    while (endAfter < after.length && !/\s/.test(after[endAfter])) endAfter++;
    const unavailable = [...new Set(after.slice(start, endAfter).filter(c => glyphFor(replacementFont, c, inspection.known) <= 0))];
    if (unavailable.length) throw new Error(`The selected replacement font also lacks: ${unavailable.join(' ')}. Choose a font that includes these characters.`);
  }
  const template = line.chars[Math.min(start, line.chars.length - 1)].draw;
  const originalEnd = line.chars.at(-1).draw.matrix[4] + line.chars.at(-1).draw.font.advanceGlyph(line.chars.at(-1).draw.gid) * line.chars.at(-1).draw.matrix[0];
  let x = start < line.chars.length ? line.chars[start].draw.matrix[4] : originalEnd;
  const startX = x;
  const glyphs = line.chars.slice(0, start).map(c => ({ ...c.draw, matrix: [...c.draw.matrix] }));
  for (const c of after.slice(start, endAfter)) {
    const gid = glyphFor(replacementFont, c, inspection.known);
    const matrix = [...template.matrix]; matrix[4] = x;
    glyphs.push({ ...template, font: replacementFont, gid, unicode: c.codePointAt(0), matrix });
    x += replacementFont.advanceGlyph(gid) * matrix[0];
  }
  // Preserve the original spacing at the edit boundary. Equal-width glyph changes
  // must not shift the suffix due to rounded PDF width tables.
  const oldAdvance = line.chars.slice(start, endBefore).reduce((sum, c) => sum + c.draw.font.advanceGlyph(c.draw.gid) * c.draw.matrix[0], 0);
  const delta = x - startX - oldAdvance;
  for (const char of line.chars.slice(endBefore)) {
    const matrix = [...char.draw.matrix]; matrix[4] += delta;
    glyphs.push({ ...char.draw, matrix });
  }
  const right = originalEnd + delta;
  const overlap = inspection.lines.some(other => other.id !== lineId && other.bbox[1] < line.bbox[3] && other.bbox[3] > line.bbox[1] && other.bbox[0] < right && other.bbox[2] > line.bbox[2]);
  return { line, value, glyphs, missing, delta, substituted: missing.length > 0, substitution: missing.length ? replacementFont.getName() : null, overflow: right > inspection.bounds[2] - 12 || overlap };
}

export function applyPlan(doc, inspection, plan) {
  if (plan.unchanged) return savePDF(doc);
  if (!plan.glyphs) throw new Error('Choose a replacement font and preview it before continuing.');
  const { page } = inspection;
  // Write replacement glyphs using the original font objects, glyph IDs, transforms and colors.
  // DocumentWriter builds a proper Unicode map, including subset fonts without a cmap.
  const buf = new mupdf.Buffer();
  const writer = new mupdf.DocumentWriter(buf, 'pdf', 'compress=yes');
  const device = writer.beginPage(inspection.bounds);
  for (const glyph of plan.glyphs) {
    const text = new mupdf.Text();
    text.showGlyph(glyph.font, glyph.matrix, glyph.gid, glyph.unicode, 0);
    device.fillText(text, mupdf.Matrix.identity, glyph.colorspace, glyph.color, glyph.alpha);
    text.destroy();
  }
  writer.endPage(); writer.close();
  const replacement = new mupdf.PDFDocument(buf.asUint8Array());
  const overlayPage = replacement.findPage(0);
  const contentObject = overlayPage.get('Contents');
  const content = contentObject.readStream();
  const resources = doc.graftObject(overlayPage.getInheritable('Resources'));
  const form = doc.addStream(content, { Type: 'XObject', Subtype: 'Form', BBox: overlayPage.get('MediaBox').asJS(), Resources: resources });
  // Remove original text without touching vector graphics or images and without painting a box.
  const redact = page.createAnnotation('Redact');
  redact.setQuadPoints(plan.line.chars.map(c => c.quad));
  redact.applyRedaction(0, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  const object = page.getObject();
  // Copy dictionaries so edits cannot affect other pages with shared resources.
  const oldResources = object.getInheritable('Resources');
  const pageResources = doc.newDictionary();
  oldResources.forEach((val, key) => pageResources.put(key, val));
  const xobjects = doc.newDictionary();
  oldResources.get('XObject').forEach((val, key) => xobjects.put(key, val));
  let name = 'PrototypeEdit';
  while (!xobjects.get(name).isNull()) name += '_';
  xobjects.put(name, form); pageResources.put('XObject', xobjects); object.put('Resources', pageResources);
  // Overlay PDF space -> displayed page space -> original PDF space.
  const overlayTransform = replacement.loadPage(0).getTransform();
  const transform = mupdf.Matrix.concat(overlayTransform, mupdf.Matrix.invert(page.getTransform()));
  const contents = doc.newArray();
  contents.push(doc.addStream('q\n', {}));
  const oldContents = object.get('Contents');
  if (oldContents.isArray()) oldContents.forEach(val => contents.push(val));
  else if (!oldContents.isNull()) contents.push(oldContents);
  contents.push(doc.addStream(`\nQ\nq ${transform.join(' ')} cm /${name} Do Q\n`, {}));
  object.put('Contents', contents);
  const result = savePDF(doc);
  content.destroy(); replacement.destroy(); writer.destroy(); buf.destroy();
  return result;
}

export function renderPage(doc, pageIndex = 0, scale = 1.4) {
  const page = doc.loadPage(pageIndex);
  const pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false);
  const result = { width: pix.getWidth(), height: pix.getHeight(), pixels: pix.getPixels().slice(), png: pix.asPNG().slice() };
  pix.destroy(); page.destroy();
  return result;
}
