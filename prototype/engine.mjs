// THROWAWAY feasibility engine. Horizontal, ordinary fill-text only.
import mupdf from '../node_modules/mupdf/dist/mupdf.js';
import { defineTextRegions, fitText } from './text-layout.mjs';
export { mupdf };
export const openPDF = bytes => new mupdf.PDFDocument(bytes);
export const savePDF = doc => {
  // Stream deduplication (garbage=4) corrupted the replacement form on a second edit.
  const buffer = doc.saveToBuffer('garbage=2,compress=yes');
  const bytes = buffer.asUint8Array().slice();
  buffer.destroy();
  return bytes;
};

export function inspectPage(doc, pageIndex = 0, wrapHints = []) {
  const page = doc.loadPage(pageIndex);
  const lines = [];
  const draws = [];
  const known = new Map();
  const obstacles = [];
  const device = new mupdf.Device({
    fillPath(path, _evenOdd, matrix) { obstacles.push(path.getBounds(null, matrix)); },
    strokePath(path, stroke, matrix) { obstacles.push(path.getBounds(stroke, matrix)); },
    fillImage(_image, matrix) { obstacles.push(mupdf.Rect.transform([0, 0, 1, 1], matrix)); },
    fillText(text, ctm, colorspace, color, alpha) {
      text.walk({ showGlyph(font, trm, gid, unicode, wmode) {
        const matrix = mupdf.Matrix.concat(trm, ctm);
        draws.push({ font, matrix, gid, unicode, wmode, colorspace, color: [...color], alpha });
      }});
    },
  });
  page.runPageContents(device, mupdf.Matrix.identity);
  device.close(); device.destroy();
  for (const [index, draw] of draws.entries()) {
    const next = draws[index + 1];
    const continuation = next?.gid < 0 && next.font.pointer === draw.font.pointer &&
      next.matrix[4] === draw.matrix[4] && next.matrix[5] === draw.matrix[5];
    if (continuation || draw.gid < 0 || draw.unicode < 0) continue;
    const key = draw.font.pointer;
    if (!known.has(key)) known.set(key, new Map());
    known.get(key).set(String.fromCodePoint(draw.unicode), draw.gid);
  }
  const structured = page.toStructuredText('preserve-whitespace');
  const underlines = page.getAnnotations().filter(annotation =>
    annotation.getType() === 'Underline' && annotation.getObject().get('FolioUnderline').asBoolean());
  const underlineQuads = underlines.flatMap(annotation => annotation.getQuadPoints());
  let line;
  let block = 0;
  structured.walk({
    beginTextBlock() { block++; },
    beginLine(bbox, wmode, direction) {
      line = { id: lines.length, block, bbox, wmode, direction, text: '', chars: [] };
      lines.push(line);
    },
    onChar(c, origin, font, size, quad, color) {
      const draw = draws.find(d => d.unicode === c.codePointAt(0) && Math.abs(d.matrix[4] - origin[0]) < .05 && Math.abs(d.matrix[5] - origin[1]) < .05);
      const underlined = underlineQuads.some(q => origin[0] >= q[0] - .05 && origin[0] < q[2] - .05 && origin[1] >= q[1] && origin[1] <= q[5]);
      line.text += c;
      line.chars.push({ c, origin, font, size, quad, color, draw: draw && { ...draw, underlined } });
    },
  });
  for (const l of lines) {
    const first = l.chars[0];
    l.fontName = first?.font.getName() || '';
    l.size = first?.size || 12;
    for (let index = 1; index < l.chars.length; index++) {
      const previous = l.chars[index - 1];
      const char = l.chars[index];
      if (char.draw || !previous.draw || !/^[fil]$/.test(char.c)) continue;
      const previousDraw = previous.draw;
      const continuation = draws.find(d => d.gid < 0 && d.unicode === char.c.codePointAt(0) &&
        d.font.pointer === previousDraw.font.pointer && d.matrix[4] === (previousDraw.ligatureX ?? previousDraw.matrix[4]) &&
        d.matrix[5] === previousDraw.matrix[5]);
      if (!continuation || !/^[fil]$/.test(previous.c)) continue;
      const first = glyphFor(previousDraw.font, previous.c, known);
      const second = glyphFor(previousDraw.font, char.c, known);
      if (first <= 0 || second <= 0 || first === previousDraw.gid && previousDraw.ligatureX === undefined) continue;
      previousDraw.gid = first;
      const matrix = [...previousDraw.matrix];
      matrix[4] += advance(previousDraw);
      char.draw = { ...previousDraw, matrix, gid: second, unicode: continuation.unicode, ligatureX: continuation.matrix[4] };
    }
    l.unsupported = unsupportedReason(l);
    l.supported = !l.unsupported;
  }
  const bounds = page.getBounds();
  const regions = defineTextRegions(lines, bounds, obstacles, wrapHints);
  return { page, structured, lines, regions, obstacles, underlines, known, bounds, draws };
}

function unsupportedReason(line) {
  if (line.wmode) return 'This line uses vertical text.';
  if (Math.abs(line.direction[1]) >= .001) return 'This line is rotated.';
  if (Math.abs(line.direction[0] - 1) >= .001) return 'This line uses an unsupported writing direction.';
  if (line.chars.some(c => c.draw && c.draw.alpha !== 1)) return 'This line uses transparent text.';
  if (line.chars.some(c => c.draw && (Math.abs(c.draw.matrix[1]) >= .001 || Math.abs(c.draw.matrix[2]) >= .001))) return 'This line uses transformed text.';
  if (!line.chars.length || line.chars.some(c => !c.draw || c.draw.gid < 0)) return 'The PDF stores this line in a way the editor can’t match to its letters.';
  return '';
}

const advance = glyph => glyph.font.advanceGlyph(glyph.gid) * glyph.matrix[0];

function glyphFor(font, c, known) {
  // A subset can lack a cmap. Reuse glyphs observed on this page first.
  return known.get(font.pointer)?.get(c) ?? font.encodeCharacter(c);
}

export function planEdit(inspection, lineId, value, fallbackFont = null, styles = []) {
  const line = typeof lineId === 'number' ? inspection.lines[lineId] : lineId;
  if (!line?.supported) throw new Error(line?.unsupported || 'This line cannot be edited.');
  if (!line.wrap && /[\r\n]/.test(value)) throw new Error('This field stays on one line.');
  const before = Array.from(line.text), after = Array.from(value);
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start] && !styles[start]) start++;
  let endBefore = before.length, endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1] && !styles[endAfter - 1]) { endBefore--; endAfter--; }
  if (start === before.length && start === after.length) return { unchanged: true, missing: [], line, value };
  const anchor = line.chars[Math.min(start, line.chars.length - 1)];
  const font = anchor.draw.font;
  const missing = [...new Set(after.slice(start, endAfter).filter((c, index) =>
    c !== '\n' && glyphFor(styles[start + index]?.font || font, c, inspection.known) <= 0))];
  if (missing.length && !fallbackFont) return { missing, line, value, fontName: font.getName() };
  let replacementFont = font;
  if (missing.length && fallbackFont) {
    replacementFont = fallbackFont;
    // Keep substitution uniform across the affected word, including unchanged letters.
    while (start > 0 && !/\s/.test(before[start - 1]) && !/\s/.test(after[start - 1])) start--;
    while (endBefore < before.length && !/\s/.test(before[endBefore])) endBefore++;
    while (endAfter < after.length && !/\s/.test(after[endAfter])) endAfter++;
    const unavailable = [...new Set(after.slice(start, endAfter).filter(c => c !== '\n' && glyphFor(replacementFont, c, inspection.known) <= 0))];
    if (unavailable.length) throw new Error(`The selected replacement font also lacks: ${unavailable.join(' ')}. Choose a font that includes these characters.`);
  }
  const template = line.chars[Math.min(start, line.chars.length - 1)].draw;
  const lastOriginal = line.chars.findLast(char => char.c !== '\n').draw;
  const originalEnd = lastOriginal.matrix[4] + advance(lastOriginal);
  let x = start < line.chars.length ? line.chars[start].draw.matrix[4] : originalEnd;
  const startX = x;
  const glyphs = line.chars.slice(0, start).map(c => c.c === '\n' ? null : { ...c.draw, matrix: [...c.draw.matrix] });
  for (let index = start; index < endAfter; index++) {
    const c = after[index];
    if (c === '\n') { glyphs.push(null); continue; }
    const style = styles[index];
    const chosen = missing.length ? replacementFont : style?.font || replacementFont;
    const gid = glyphFor(chosen, c, inspection.known);
    const matrix = [...template.matrix]; matrix[4] = x;
    const glyph = { ...template, font: chosen, gid, unicode: c.codePointAt(0), matrix, underlined: style?.underlined ?? template.underlined };
    glyphs.push(glyph);
    x += advance(glyph);
  }
  // Preserve the original spacing at the edit boundary. Equal-width glyph changes
  // must not shift the suffix due to rounded PDF width tables.
  const oldAdvance = line.chars.slice(start, endBefore).reduce((sum, c) => sum + (c.c === '\n' ? 0 : advance(c.draw)), 0);
  const delta = x - startX - oldAdvance;
  for (const char of line.chars.slice(endBefore)) {
    if (char.c === '\n') { glyphs.push(null); continue; }
    const matrix = [...char.draw.matrix]; matrix[4] += delta;
    glyphs.push({ ...char.draw, matrix });
  }
  const right = originalEnd + delta;
  const layout = layoutEdit(inspection, line, glyphs, right, line.bbox[1], line.bbox[3]);
  return { line, value, missing, delta, substituted: missing.length > 0, substitution: missing.length ? replacementFont.getName() : null, ...layout };
}

function layoutEdit(inspection, line, glyphs, right, top, bottom) {
  if (line.wrap && (right > line.wrap.right || line.sourceIds.length > 1 || glyphs.includes(null))) {
    return fitText(line, glyphs, advance);
  }
  const overlap = inspection.lines.some(other => !(line.sourceIds || [line.id]).includes(other.id) &&
    other.bbox[1] < bottom && other.bbox[3] > top && other.bbox[0] < right && other.bbox[2] > line.bbox[0]);
  const bounds = inspection.bounds;
  return { glyphs, right, bottom, overlap, overflow: right > bounds[2] || top < bounds[1] || bottom > bounds[3] };
}

export function planFormat(inspection, lineId, start, end, format) {
  const line = typeof lineId === 'number' ? inspection.lines[lineId] : lineId;
  let shift = 0;
  let top = line.bbox[1];
  let bottom = line.bbox[3];
  const glyphs = line.chars.map((char, index) => {
    if (char.c === '\n') return null;
    const original = char.draw;
    const glyph = { ...original, matrix: [...original.matrix] };
    glyph.matrix[4] += shift;
    if (index < start || index >= end) return glyph;

    const face = format.faces?.get(char.font.getName()) || format.font;
    if (face) {
      glyph.font = face;
      glyph.gid = glyphFor(glyph.font, char.c, inspection.known);
      if (glyph.gid <= 0) throw new Error(`This font cannot display “${char.c}”.`);
    }
    if (format.size) {
      const ratio = format.size / char.size;
      glyph.matrix[0] *= ratio;
      glyph.matrix[3] *= ratio;
      const baseline = glyph.matrix[5];
      top = Math.min(top, baseline + (char.quad[1] - baseline) * ratio);
      bottom = Math.max(bottom, baseline + (char.quad[7] - baseline) * ratio);
    }
    if (format.color) {
      glyph.colorspace = mupdf.ColorSpace.DeviceRGB;
      glyph.color = format.color;
    }
    if (format.underlined !== undefined) glyph.underlined = format.underlined;
    shift += advance(glyph) - advance(original);
    return glyph;
  });
  const last = glyphs.findLast(Boolean);
  const right = last.matrix[4] + advance(last);
  return { line, ...layoutEdit(inspection, line, glyphs, right, top, bottom) };
}

function removeOriginalText({ page, lines }, line) {
  const redact = page.createAnnotation('Redact');
  redact.setQuadPoints(line.chars.filter(char => !char.synthetic).map(char => char.quad));
  redact.applyRedaction(0, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);

  // A redaction quad can also cover text from another line. Verify that those
  // characters survived before returning any bytes to the editor.
  const remaining = new Map();
  const key = (char, [x, y]) => JSON.stringify([char, x.toFixed(1), y.toFixed(1)]);
  const text = page.toStructuredText('preserve-whitespace');
  try {
    text.walk({ onChar(char, origin) {
      if (/\s/.test(char)) return;
      const position = key(char, origin);
      remaining.set(position, (remaining.get(position) || 0) + 1);
    }});
  } finally { text.destroy(); }
  for (const other of lines) {
    if ((line.sourceIds || [line.id]).includes(other.id)) continue;
    for (const char of other.chars) {
      if (/\s/.test(char.c)) continue;
      const position = key(char.c, char.origin);
      const count = remaining.get(position) || 0;
      if (!count) throw new Error('This correction would remove nearby text. Press Escape to cancel, then undo the overlapping edit before trying again.');
      remaining.set(position, count - 1);
    }
  }
  if ([...remaining.values()].some(count => count > 0)) {
    throw new Error('The original text could not be removed cleanly. Press Escape to cancel this correction.');
  }
}

function updateUnderlines({ page, underlines }, { line, glyphs }) {
  for (const annotation of underlines) {
    const quads = annotation.getQuadPoints();
    if (quads.some(q => line.chars.some(char => char.draw?.underlined &&
        char.origin[0] >= q[0] - .05 && char.origin[0] < q[2] - .05 &&
        char.origin[1] >= q[1] && char.origin[1] <= q[5]))) {
      page.deleteAnnotation(annotation);
    }
  }
  const runs = [];
  let run;
  for (const glyph of glyphs) {
    if (!glyph.underlined) { run = null; continue; }
    const [left, baseline] = glyph.matrix.slice(4);
    const right = left + advance(glyph);
    if (right <= left) continue;
    const size = Math.abs(glyph.matrix[3]);
    if (run && run.baseline === baseline && run.size === size && run.color.join() === glyph.color.join() &&
        Math.abs(run.right - left) < size * .12) {
      run.right = right;
    } else {
      run = { left, right, baseline, size, color: glyph.color };
      runs.push(run);
    }
  }
  for (const { left, right, baseline, size, color } of runs) {
    const top = baseline - size * .82;
    const bottom = baseline + size * .26;
    const annotation = page.createAnnotation('Underline');
    annotation.getObject().put('FolioUnderline', true);
    annotation.setFlags(mupdf.PDFAnnotation.IS_PRINT);
    annotation.setColor(color);
    annotation.setQuadPoints([[left, top, right, top, left, bottom, right, bottom]]);
    annotation.update();
    annotation.destroy();
  }
}

export function applyPlan(doc, inspection, plan) {
  if (plan.unchanged) return savePDF(doc);
  if (!plan.glyphs) throw new Error('Choose a replacement font and preview it before continuing.');
  const { page } = inspection;
  removeOriginalText(inspection, plan.line);
  updateUnderlines(inspection, plan);
  // Write replacement glyphs using the original font objects, glyph IDs, transforms and colors.
  // DocumentWriter builds a proper Unicode map, including subset fonts without a cmap.
  if (plan.glyphs.length === 0) return savePDF(doc);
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

export function renderPage(doc, pageIndex = 0, scale = 1.4, includePNG = true) {
  const page = doc.loadPage(pageIndex);
  const pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false);
  const result = { width: pix.getWidth(), height: pix.getHeight(), pixels: pix.getPixels().slice() };
  if (includePNG) result.png = pix.asPNG().slice();
  pix.destroy(); page.destroy();
  return result;
}
