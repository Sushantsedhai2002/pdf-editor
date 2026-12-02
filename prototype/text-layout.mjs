const whitespace = glyph => glyph && /\s/u.test(String.fromCodePoint(glyph.unicode));
const overlapsY = (a, b) => a[1] < b[3] && a[3] > b[1];

export function defineTextRegions(lines, bounds, obstacles, hints = []) {
  const regions = [];
  const saved = new Map();
  const reserved = new Set();
  for (const hint of hints) {
    const group = hint.rows.map(row => lines.find(line => line.supported &&
      Math.abs(line.chars[0].origin[0] - hint.left) < .25 &&
      Math.abs(line.chars[0].origin[1] - row.baseline) < .25));
    if (!group.length || group.some(line => !line || reserved.has(line.id))) continue;
    saved.set(group[0].id, { group, hint });
    for (const line of group) reserved.add(line.id);
  }
  const isolated = line => !lines.some(other => other !== line && other.block !== line.block && overlapsY(line.bbox, other.bbox));
  for (const line of lines) {
    if (saved.has(line.id)) regions.push(saved.get(line.id));
    if (reserved.has(line.id)) continue;
    const last = regions.at(-1);
    const previous = !last?.hint && last?.group.at(-1);
    const distance = previous && line.chars[0]?.origin[1] - previous.chars[0]?.origin[1];
    if (previous?.supported && line.supported && previous.block === line.block && isolated(previous) && isolated(line) &&
        Math.abs(line.bbox[0] - previous.bbox[0]) < 3 &&
        distance > previous.size * .8 && distance < previous.size * 1.8 &&
        Math.abs(line.size - previous.size) < 1) {
      last.group.push(line);
    } else {
      regions.push({ group: [line] });
    }
  }

  return regions.map(({ group, hint }) => {
    const first = group[0];
    const sourceIds = group.map(line => line.id);
    const region = { ...first, sourceIds };
    if (!first.supported) return region;
    const [left, top] = first.bbox;
    const unrelated = lines.filter(line => !sourceIds.includes(line.id));
    const sameRow = unrelated.some(line => overlapsY(line.bbox, first.bbox));
    if (!hint && group.length === 1 && (sameRow || first.text.trim().split(/\s+/u).length < 3)) return region;

    const separator = (value, char) => Array.from(value, c => {
      const draw = char.draw;
      const matrix = [...draw.matrix];
      matrix[4] += draw.font.advanceGlyph(draw.gid) * matrix[0];
      const gid = c === '\n' ? draw.gid : draw.font.encodeCharacter(c);
      return { ...char, c, origin: matrix.slice(4), synthetic: true, draw: { ...draw, matrix, gid, unicode: c.codePointAt(0), underlined: false } };
    });
    region.chars = group.flatMap((line, index) => {
      if (!index) return [...separator(hint?.rows[0].prefix ?? '', line.chars[0]), ...line.chars];
      const last = group[index - 1].chars.at(-1);
      const inferred = /\s/u.test(last.c) || /\s/u.test(line.chars[0].c) || last.draw.font.encodeCharacter(' ') <= 0 ? '' : ' ';
      return [...separator(hint ? hint.rows[index].prefix : inferred, last), ...line.chars];
    });
    if (hint?.trailing) region.chars.push(...separator(hint.trailing, region.chars.at(-1)));
    region.text = region.chars.map(char => char.c).join('');
    const right = Math.max(...group.map(line => line.bbox[2]));
    const bottom = group.at(-1).bbox[3];
    region.bbox = [left, top, right, bottom];

    const nearby = unrelated.map(line => line.bbox).concat(obstacles).filter(box =>
      box[2] > left && box[0] < bounds[2] && box[3] > top && box[1] < bounds[3]);
    const columnEdges = nearby.filter(box => box[0] >= right && box[1] < bottom + first.size * 3)
      .map(box => box[0] - 4);
    const margin = Math.max(12, Math.min(56, left - bounds[0]));
    const columnRight = Math.max(right, Math.min(bounds[2] - margin, ...columnEdges));
    const lowerEdges = nearby.filter(box => box[1] >= bottom - .5 && box[0] < columnRight)
      .map(box => box[1] - 2);
    const baseline = first.chars[0].origin[1];
    region.wrap = {
      right: columnRight,
      bottom: Math.max(bottom, Math.min(bounds[3] - 12, ...lowerEdges)),
      lineHeight: hint?.lineHeight ?? (group.length > 1 ? group[1].chars[0].origin[1] - baseline : first.size * 1.35),
      ascent: baseline - top,
      descent: first.bbox[3] - baseline,
    };
    return region;
  });
}

export function fitText(line, glyphs, advance) {
  const left = line.bbox[0];
  const { right: limit, bottom: floor, lineHeight, ascent, descent } = line.wrap;
  const laidOut = [];
  const rows = [];
  let separator = '';
  let baseline = line.chars[0].origin[1];
  let right = left;
  let bottom = line.bbox[1];
  let tooWide = false;

  for (let start = 0; start < glyphs.length;) {
    let end = start;
    let width = 0;
    let lastSpace = -1;
    while (end < glyphs.length && glyphs[end]) {
      const glyph = glyphs[end];
      const next = width + advance(glyph);
      if (next > limit - left && end > start) break;
      width = next;
      if (whitespace(glyph)) lastSpace = end;
      end++;
    }
    let nextStart = end;
    let skipped = '';
    if (end < glyphs.length) {
      if (!glyphs[end] || whitespace(glyphs[end])) {
        skipped = glyphs[end] ? String.fromCodePoint(glyphs[end].unicode) : '\n';
        nextStart++;
      } else if (lastSpace > start) {
        end = lastSpace;
        nextStart = lastSpace + 1;
        skipped = String.fromCodePoint(glyphs[lastSpace].unicode);
      }
    }
    let x = left;
    let scale = 1;
    for (const glyph of glyphs.slice(start, end)) {
      const matrix = [...glyph.matrix];
      matrix[4] = x;
      matrix[5] = baseline;
      laidOut.push({ ...glyph, matrix });
      x += advance(glyph);
      scale = Math.max(scale, Math.abs(matrix[3]) / line.size);
    }
    if (end > start) {
      rows.push({ baseline, prefix: separator });
      separator = '';
    }
    separator += skipped;
    right = Math.max(right, x);
    bottom = Math.max(bottom, baseline + descent * scale);
    tooWide ||= x > limit + .01;
    baseline += Math.max(lineHeight, (ascent + descent) * scale);
    start = nextStart;
  }
  if (separator.endsWith('\n')) bottom = Math.max(bottom, baseline + descent);
  const wrapHint = rows.length ? { left, lineHeight, rows, trailing: separator } : null;
  return { glyphs: laidOut, right, bottom, wrapHint, overlap: false, overflow: tooWide || bottom > floor + .01 };
}
