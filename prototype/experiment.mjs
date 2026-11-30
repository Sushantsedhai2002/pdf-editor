// Reproducible feasibility measurements; not a production test suite.
import fs from 'node:fs/promises';
import { mupdf, openPDF, inspectPage, planEdit, applyPlan, renderPage } from './engine.mjs';
await fs.mkdir('prototype/results', { recursive: true });
const report = { engine: 'MuPDF.js 1.28.6', cases: [] };
for (const [name, replacement] of [['same-font', 'Qty: 6 items'], ['longer-text', 'Qty: 100 items'], ['missing-glyph', '6']]) {
  const bytes = new Uint8Array(await fs.readFile(`prototype/fixtures/${name}.pdf`));
  const doc = openPDF(bytes);
  const inspection = inspectPage(doc);
  const line = inspection.lines.find(l => l.text.startsWith('Qty:') || l.text === '5');
  const original = renderPage(doc, 0, 2);
  const originalSecond = renderPage(doc, 1, 2);
  let plan = planEdit(inspection, line.id, replacement);
  const detectedMissing = [...plan.missing];
  if (plan.missing.length) plan = planEdit(inspection, line.id, replacement, new mupdf.Font('Helvetica'));
  const output = applyPlan(doc, inspection, plan);
  const reopened = openPDF(output);
  const updated = renderPage(reopened, 0, 2);
  const updatedSecond = renderPage(reopened, 1, 2);
  const extracted = reopened.loadPage(0).toStructuredText('').asText();
  // For same-width correction exclude only the changed digit; everything else must match.
  const digit = line.chars.find(c => c.c === '5');
  const region = name === 'same-font'
    ? [digit.quad[0] - 1, digit.quad[1] - 1, digit.quad[2] + 1, digit.quad[7] + 1]
    : [line.bbox[0] - 2, line.bbox[1] - 2, Math.max(line.bbox[2], line.bbox[2] + plan.delta) + 2, line.bbox[3] + 2];
  let changedOutside = 0, changedInside = 0;
  const channels = original.pixels.length / original.width / original.height;
  for (let y = 0; y < original.height; y++) for (let x = 0; x < original.width; x++) {
    const n = (y * original.width + x) * channels;
    let differs = false;
    for (let c = 0; c < channels; c++) if (original.pixels[n+c] !== updated.pixels[n+c]) differs = true;
    if (!differs) continue;
    if (x / 2 >= region[0] && x / 2 <= region[2] && y / 2 >= region[1] && y / 2 <= region[3]) changedInside++;
    else changedOutside++;
  }
  const secondPageIdentical = Buffer.from(originalSecond.pixels).equals(Buffer.from(updatedSecond.pixels));
  const originalImages = inspection.page.getObject().getInheritable('Resources').get('XObject');
  const outputImages = reopened.findPage(0).getInheritable('Resources').get('XObject');
  let imageStreamsIdentical = true, imagesChecked = 0;
  originalImages.forEach((obj, key) => {
    if (obj.get('Subtype').asName() === 'Image') {
      imagesChecked++;
      imageStreamsIdentical &&= Buffer.from(obj.readStream().asUint8Array()).equals(Buffer.from(outputImages.get(key).readStream().asUint8Array()));
    }
  });
  const result = { name, before: line.text, after: replacement, originalFont: line.fontName, detectedMissing, substitution: plan.substitution, suffixShiftPoints: plan.delta, replacementSearchable: reopened.loadPage(0).search(replacement).length > 0, originalTextAbsent: !extracted.includes(line.text), changedInside, changedOutside, secondPageIdentical, imagesChecked, imageStreamsIdentical, inputBytes: bytes.length, outputBytes: output.length };
  result.passed = result.replacementSearchable && result.originalTextAbsent && changedInside > 0 && changedOutside === 0 && secondPageIdentical && imageStreamsIdentical && (name !== 'missing-glyph' || detectedMissing.includes('6'));
  report.cases.push(result);
  await fs.writeFile(`prototype/results/${name}.pdf`, output);
  await fs.writeFile(`prototype/results/${name}-before.png`, original.png);
  await fs.writeFile(`prototype/results/${name}-after.png`, updated.png);
  console.log(JSON.stringify(result, null, 2));
}
await fs.writeFile('prototype/results/report.json', JSON.stringify(report, null, 2));
if (report.cases.some(c => !c.passed)) process.exitCode = 1;
