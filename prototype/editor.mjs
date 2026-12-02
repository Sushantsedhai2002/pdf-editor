import { openPDF, inspectPage, planEdit, planFormat, applyPlan, renderPage } from './engine.mjs';
import { familyOf, fontName, listFamilies, loadFont } from './fonts.mjs';

const $ = id => document.getElementById(id);
const viewport = $('viewport');
const input = $('text-edit');
const editLayer = $('edit-layer');
const state = {
  doc: null, snapshot: null, downloaded: null, active: null,
  pages: [], history: [], future: [], scale: 1, preview: false, filename: '',
};
let noticeTimer;
let pointerSelection;
let library;
const styleKeys = ['bold', 'italic', 'underline'];

function notice(message = '', temporary = false) {
  clearTimeout(noticeTimer);
  $('notice').textContent = message;
  $('notice').hidden = !message;
  if (temporary) noticeTimer = setTimeout(() => notice(), 4000);
}

function report(error) {
  console.error(error);
  const message = error?.message || 'Could not complete this action.';
  if (state.doc) notice(message);
  else {
    $('start-status').textContent = message;
    $('start-status').hidden = false;
  }
}

function on(element, type, handler) {
  element.addEventListener(type, event => {
    try {
      const result = handler(event);
      if (result instanceof Promise) result.catch(report);
    } catch (error) { report(error); }
  });
}

function controls() {
  const active = state.active;
  $('history').hidden = state.preview;
  $('undo').disabled = !state.history.length && (!active || active.value === active.line.text);
  $('redo').disabled = !state.future.length;
  $('preview').hidden = state.preview;
  $('back').hidden = !state.preview;
  $('format').hidden = !active || state.preview || active.pending || active.error;
  for (const id of ['font', 'font-size', 'font-color']) $(id).disabled = !active?.hasSelection;
  $('edit-hint').hidden = state.preview || !$('format').hidden;
  $('edit-hint').textContent = active ? 'Click away to keep your edit.' : 'Click text on the page to edit it.';
  if (active?.pending) $('edit-hint').textContent = 'Choose a font to keep this correction.';
  if (active?.error) $('edit-hint').textContent = 'Adjust the correction or press Escape to cancel.';
  if (active?.overflow) $('edit-hint').textContent = 'Shorten the correction to keep it.';
  $('preview-hint').hidden = !state.preview;
  $('session-label').textContent = hasChanges() ? 'Changes in this session' : 'Ready to edit';
}

function draw(view, doc = state.doc) {
  const density = Math.min(window.devicePixelRatio || 1, 2);
  const { width, height, pixels } = renderPage(doc, view.index, state.scale * density, false);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let from = 0, to = 0; from < pixels.length; from += 3, to += 4) {
    rgba[to] = pixels[from];
    rgba[to + 1] = pixels[from + 1];
    rgba[to + 2] = pixels[from + 2];
    rgba[to + 3] = 255;
  }
  view.canvas.width = width;
  view.canvas.height = height;
  view.canvas.getContext('2d').putImageData(new ImageData(rgba, width, height), 0, 0);
}

function position(box, bounds) {
  const [left, top, right, bottom] = box;
  const scale = state.scale;
  return {
    left: `${(left - bounds[0]) * scale}px`,
    top: `${(top - bounds[1]) * scale}px`,
    width: `${(right - left) * scale}px`,
    height: `${(bottom - top) * scale}px`,
  };
}

function drawWarnings(view) {
  view.warnings.replaceChildren();
  if (state.preview) return;
  const active = state.active?.view === view ? state.active : null;
  const warnings = state.snapshot.warnings.filter(mark => mark.page === view.index && mark.key !== active?.key);
  if (active?.warning) warnings.push(active.warning);
  for (const warning of warnings) {
    const mark = document.createElement('button');
    mark.type = 'button';
    mark.className = 'warning-mark';
    mark.setAttribute('aria-label', warning.message);
    Object.assign(mark.style, position(warning.box, view.bounds));
    view.warnings.append(mark);
  }
}

function releaseInspection(view) {
  if (!view.inspection) return;
  for (const annotation of view.inspection.underlines) annotation.destroy();
  view.inspection.page.destroy();
  view.inspection.structured.destroy();
  view.inspection = null;
}

function drawTargets(view) {
  view.targets.replaceChildren();
  if (state.preview) return;
  if (!view.inspection) {
    view.inspection = inspectPage(state.doc, view.index, state.snapshot.wrapHints[view.index]);
    if (!view.inspection.lines.length && view.index === 0) {
      notice('No editable text was found on this page. It may be a scan.');
    }
  }
  for (const line of view.inspection.regions) {
    const target = document.createElement('button');
    target.type = 'button';
    target.className = 'text-target';
    target.setAttribute('aria-label', `Edit: ${line.text}`);
    if (!line.supported) {
      target.classList.add('unsupported-text');
      target.title = line.unsupported;
      target.setAttribute('aria-label', line.text + '. ' + line.unsupported);
    }
    Object.assign(target.style, position(line.bbox, view.bounds));
    on(target, 'pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      selectLine(view, line, pagePoint(view, event));
      const active = state.active;
      if (active?.view === view && active.key === lineKey(view, line)) {
        pointerSelection = { pointer: event.pointerId, active, anchor: input.selectionStart };
      }
    });
    on(target, 'click', event => {
      if (event.detail === 0) selectLine(view, line);
    });
    view.targets.append(target);
  }
}

function render(view) {
  draw(view);
  drawTargets(view);
  drawWarnings(view);
  view.rendered = true;
}

const observer = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting || !state.doc) continue;
    const view = state.pages[Number(entry.target.dataset.index)];
    if (view?.element === entry.target && !view.rendered) {
      try { render(view); } catch (error) { report(error); }
    }
  }
}, { root: viewport, rootMargin: '500px 0px' });

function layout() {
  if (!state.pages.length) return;
  const maxWidth = Math.max(...state.pages.map(view => view.bounds[2] - view.bounds[0]));
  state.scale = Math.min(1.25, Math.max(260, viewport.clientWidth - 46) / maxWidth);
  for (const view of state.pages) {
    view.element.style.width = `${(view.bounds[2] - view.bounds[0]) * state.scale}px`;
    view.element.style.height = `${(view.bounds[3] - view.bounds[1]) * state.scale}px`;
    if (view.rendered) {
      drawTargets(view);
      drawWarnings(view);
    }
  }
  if (state.active) placeInput(state.active);
}

function makePages() {
  observer.disconnect();
  for (const view of state.pages) releaseInspection(view);
  state.pages = Array.from({ length: state.doc.countPages() }, (_, index) => {
    const page = state.doc.loadPage(index);
    const bounds = page.getBounds();
    page.destroy();
    const element = document.createElement('section');
    element.className = 'pdf-page';
    element.dataset.index = index;
    element.setAttribute('aria-label', `Page ${index + 1}`);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', `PDF page ${index + 1}`);
    const targets = document.createElement('div');
    const warnings = document.createElement('div');
    targets.className = warnings.className = 'page-targets';
    element.append(canvas, targets, warnings);
    return { index, bounds, element, canvas, targets, warnings, inspection: null, rendered: false };
  });
  $('pages').replaceChildren(...state.pages.map(view => view.element));
  layout();
  for (const view of state.pages) observer.observe(view.element);
  $('page-number').max = state.pages.length;
  $('page-number').value = 1;
  $('page-total').textContent = `of ${state.pages.length}`;
  viewport.scrollTop = 0;
}

function nearestLine(view, reference) {
  const [x, y] = reference.bbox;
  return view.inspection?.regions.find(line =>
    Math.abs(line.bbox[0] - x) < 2 && Math.abs(line.chars[0]?.origin[1] - reference.chars[0]?.origin[1]) < 2
  ) || view.inspection?.regions.find(line => line.text === reference.text && Math.abs(line.bbox[1] - y) < 2);
}

function lineKey(view, line) {
  return `${view.index}:${Math.round(line.bbox[0])}:${Math.round(line.chars[0].origin[1])}`;
}

function browserFont(name) {
  if (/Roboto/i.test(name)) return 'Roboto, sans-serif';
  if (/Times|serif/i.test(name)) return '"Times New Roman", serif';
  if (/Courier|mono/i.test(name)) return '"Courier New", monospace';
  return 'Arial, sans-serif';
}

function placeInput(active) {
  const { line, view, right } = active;
  const [x, y, lineRight, bottom] = line.bbox;
  const end = Math.min(view.bounds[2], line.wrap?.right ?? Math.max(right ?? lineRight, lineRight) + 10);
  const limit = Math.min(view.bounds[3], Math.max(active.bottom ?? bottom, bottom));
  Object.assign(editLayer.style, position([x, y, end, limit], view.bounds));
  const spaceToRight = (view.bounds[2] - x) * state.scale;
  $('font-prompt').style.left = `${Math.min(0, spaceToRight - 322)}px`;
  input.style.fontFamily = browserFont(line.fontName);
  input.style.fontSize = `${line.size * state.scale}px`;
  input.style.lineHeight = `${(line.wrap?.lineHeight ?? bottom - y) * state.scale}px`;
  input.wrap = line.wrap ? 'soft' : 'off';
}

function getCaret(line, point) {
  if (!point) return 0;
  const [x, y] = point;
  const nearest = line.chars.reduce((closest, char) =>
    Math.abs(char.origin[1] - y) < Math.abs(closest - y) ? char.origin[1] : closest, line.chars[0].origin[1]);
  let offset = 0;
  for (const char of line.chars) {
    if (char.origin[1] > nearest + .05 ||
        Math.abs(char.origin[1] - nearest) < .05 && (char.synthetic || x <= (char.quad[0] + char.quad[2]) / 2)) break;
    offset += char.c.length;
  }
  return offset;
}

function pagePoint(view, event) {
  const { left, top } = view.element.getBoundingClientRect();
  return [(event.clientX - left) / state.scale + view.bounds[0], (event.clientY - top) / state.scale + view.bounds[1]];
}

function selectLine(view, line, x, selection) {
  if (state.preview) return;
  if (state.active?.line === line && state.active.view === view) {
    input.focus({ preventScroll: true });
    return;
  }
  if (state.active && !finishEdit()) return;
  const original = nearestLine(view, line);
  if (!original?.supported) {
    notice(original?.unsupported || 'This text moved after the last edit. Click it again to continue.', true);
    return;
  }
  const active = { view, line: original, key: lineKey(view, original), value: original.text, styles: [], ownedFonts: [] };
  state.active = active;
  notice();
  input.value = original.text;
  input.classList.remove('pending');
  $('font-prompt').hidden = true;
  view.element.append(editLayer);
  editLayer.hidden = false;
  placeInput(active);
  const caret = getCaret(original, x);
  input.focus({ preventScroll: true });
  input.setSelectionRange(selection?.[0] ?? caret, selection?.[1] ?? caret);
  updateSelection();
}

function rgbHex(color) {
  return '#' + color.map(component => Math.round(component * 255).toString(16).padStart(2, '0')).join('');
}

function selectionStyles(active) {
  if (!active.hasSelection && active.typingStyle) return [active.typingStyle];
  const start = Array.from(active.value.slice(0, active.start)).length;
  const end = Array.from(active.value.slice(0, active.end)).length;
  const first = active.hasSelection ? start : Math.max(0, start - 1);
  return Array.from({ length: Math.max(1, end - first) }, (_, offset) => {
    const index = first + offset;
    const char = active.line.chars[Math.min(index, active.line.chars.length - 1)];
    const style = active.styles[index];
    const font = style?.font || char.draw.font;
    return { font, bold: font.isBold(), italic: font.isItalic(), underline: style?.underlined ?? char.draw.underlined };
  });
}

function trackDraftStyles(active, value) {
  if (active.value === value) return;
  const previous = Array.from(active.value);
  const next = Array.from(value);
  let start = 0;
  let oldEnd = previous.length;
  let newEnd = next.length;
  while (start < oldEnd && start < newEnd && previous[start] === next[start]) start++;
  while (oldEnd > start && newEnd > start && previous[oldEnd - 1] === next[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const style = active.typingStyle;
  const inserted = style && { font: style.font, underlined: style.underline };
  active.styles.length = previous.length;
  active.styles.splice(start, oldEnd - start, ...Array(newEnd - start).fill(inserted));
}

function updateSelection() {
  const active = state.active;
  if (!active) return;
  active.start = input.selectionStart;
  active.end = input.selectionEnd;
  active.hasSelection = active.start !== active.end;
  const offset = Array.from(input.value.slice(0, active.start)).length;
  const char = active.line.chars[Math.min(offset, active.line.chars.length - 1)];
  $('original-font').textContent = fontName(char.font);
  $('font').value = '';
  $('font-size').value = Number(char.size.toFixed(1));
  $('font-color').value = rgbHex(char.color);
  const styles = selectionStyles(active);
  for (const key of styleKeys) {
    const count = styles.filter(style => style[key]).length;
    $(key).setAttribute('aria-pressed', count === styles.length ? 'true' : count ? 'mixed' : 'false');
  }
  controls();
}

function makeWarning(active, plan) {
  if (!plan.overlap && !plan.overflow) return null;
  const [x, , , originalBottom] = plan.line.bbox;
  const bottom = Math.min(plan.bottom ?? originalBottom, active.view.bounds[3] - 10);
  const right = Math.min(plan.right, active.view.bounds[2] - 2);
  const message = plan.overflow ? (plan.line.wrap
    ? 'This paragraph runs out of room on the page.'
    : 'This field is too long to fit on the page.') : 'Edited text overlaps nearby text.';
  return { page: active.view.index, key: active.key, box: [x, bottom - 2, right, bottom + 11], message };
}

function withWorkingPage(view, change) {
  const working = openPDF(state.snapshot.bytes);
  let inspection;
  try {
    inspection = inspectPage(working, view.index, state.snapshot.wrapHints[view.index]);
    return change(working, inspection);
  } finally {
    for (const annotation of inspection?.underlines || []) annotation.destroy();
    inspection?.page.destroy();
    inspection?.structured.destroy();
    working.destroy();
  }
}

function paintCandidate(active, bytes) {
  if (!bytes) {
    draw(active.view);
    return;
  }
  const candidate = openPDF(bytes);
  try { draw(active.view, candidate); }
  finally { candidate.destroy(); }
}

function updateDraft(fallback = null) {
  const active = state.active;
  if (!active) return;
  trackDraftStyles(active, input.value);
  active.value = input.value;
  active.bytes = null;
  active.warning = null;
  active.right = null;
  active.bottom = null;
  active.pending = false;
  active.substituted = false;
  active.error = false;
  active.overflow = false;
  active.wrapHint = null;
  notice();
  let result;
  try {
    if (active.value !== active.line.text) {
      result = withWorkingPage(active.view, (doc, inspection) => {
        const line = inspection.regions.find(region => region.id === active.line.id);
        const plan = planEdit(inspection, line, active.value, fallback, active.styles);
        return { plan, bytes: plan.glyphs && !plan.overflow ? applyPlan(doc, inspection, plan) : null };
      });
    }
  } catch (error) {
    if (fallback) throw error;
    active.error = true;
    notice(error.message);
  }

  if (result) {
    const { plan, bytes } = result;
    active.bytes = bytes;
    active.right = plan.right;
    active.bottom = plan.bottom;
    active.overflow = plan.overflow;
    active.wrapHint = plan.wrapHint;
    active.pending = plan.missing.length > 0;
    active.substituted = plan.substituted;
    active.warning = makeWarning(active, plan);
    if (active.overflow) notice(active.warning.message);
    if (active.pending) {
      const characters = plan.missing.map(char => `“${char}”`).join(', ');
      $('font-message').textContent = plan.substituted
        ? `The page shows your correction in ${plan.substitution}. Use this font to keep it.`
        : `The original font can’t display ${characters}. Choose a font to see the correction on the page.`;
    }
  }
  if (!fallback) $('substitute-font').value = '';
  $('font-prompt').hidden = !active.pending;
  $('accept-font').disabled = !active.substituted || active.overflow;
  const showDraftText = active.error || active.overflow || (active.pending && !active.substituted);
  input.classList.toggle('pending', showDraftText);
  if (showDraftText) {
    active.right = active.line.bbox[0] + Math.max(active.line.bbox[2] - active.line.bbox[0], active.value.length * active.line.size * .6);
  }
  paintCandidate(active, active.bytes);
  drawWarnings(active.view);
  placeInput(active);
  updateSelection();
}

function clearActive() {
  const active = state.active;
  if (!active) return;
  for (const font of active.ownedFonts) font.destroy();
  state.active = null;
  editLayer.hidden = true;
  $('editor').append(editLayer);
  controls();
}

function newSnapshot(bytes, active, warning, wrapHint) {
  const warnings = state.snapshot.warnings.filter(mark => mark.key !== active.key);
  if (warning) warnings.push(warning);
  const page = active.view.index;
  const first = active.line.chars[0].origin;
  const wrapHints = { ...state.snapshot.wrapHints };
  wrapHints[page] = (wrapHints[page] || []).filter(hint =>
    Math.abs(hint.left - first[0]) >= .25 || Math.abs(hint.rows[0].baseline - first[1]) >= .25);
  if (wrapHint) wrapHints[page].push(wrapHint);
  return { bytes, warnings, wrapHints };
}

function restore(snapshot, view) {
  const doc = openPDF(snapshot.bytes);
  releaseInspection(view);
  state.doc.destroy();
  state.doc = doc;
  state.snapshot = snapshot;
  render(view);
  controls();
}

function keep(snapshot, view) {
  state.history.push({ snapshot: state.snapshot, view });
  state.future = [];
  restore(snapshot, view);
}

function finishEdit() {
  const active = state.active;
  if (!active) return true;
  if (active.pending) {
    $('substitute-font').focus({ preventScroll: true });
    return false;
  }
  if (active.error || active.overflow) {
    input.focus({ preventScroll: true });
    return false;
  }
  clearActive();
  if (active.bytes) keep(newSnapshot(active.bytes, active, active.warning, active.wrapHint), active.view);
  else drawWarnings(active.view);
  return true;
}

function cancelEdit() {
  const active = state.active;
  if (!active) return;
  clearActive();
  draw(active.view);
  drawWarnings(active.view);
  notice();
}

function formatSelection(format) {
  const active = state.active;
  if (!active?.hasSelection || active.pending) return;
  const selection = [active.start, active.end];
  if (!finishEdit()) return;
  const line = nearestLine(active.view, active.line);
  if (!line) return;
  const start = Array.from(line.text.slice(0, selection[0])).length;
  const end = Array.from(line.text.slice(0, selection[1])).length;
  let result;
  try {
    result = withWorkingPage(active.view, (doc, inspection) => {
      const region = inspection.regions.find(region => region.id === line.id);
      const plan = planFormat(inspection, region, start, end, format);
      const warning = makeWarning(active, plan);
      if (plan.overflow) throw new Error(warning.message);
      return { bytes: applyPlan(doc, inspection, plan), warning, wrapHint: plan.wrapHint };
    });
  } catch (error) {
    selectLine(active.view, line, undefined, selection);
    throw error;
  }
  keep(newSnapshot(result.bytes, active, result.warning, result.wrapHint), active.view);
  selectLine(active.view, active.line, undefined, selection);
}

function renderFontResults() {
  const results = $('font-results');
  const query = $('font-search').value.toLowerCase().trim();
  const matches = library.names.filter(name => name.toLowerCase().includes(query));
  results.replaceChildren(...matches.map(name => new Option(name, name)));
  results.selectedIndex = -1;
  $('apply-font').disabled = true;
  $('font-results-status').textContent = matches.length ? `${matches.length} fonts` : 'No fonts found.';
}

async function openFontLibrary(choose, style = {}, title = 'More fonts') {
  const dialog = $('font-library');
  const request = { choose, names: [] };
  library = request;
  $('font-library-title').textContent = title;
  $('font-search').value = '';
  $('font-results').replaceChildren();
  $('apply-font').disabled = true;
  $('font-results-status').textContent = 'Loading fonts…';
  if (!dialog.open) dialog.showModal();
  $('font-search').focus();
  try {
    request.names = await listFamilies(style);
    if (library === request) renderFontResults();
  } catch (error) {
    if (library === request) $('font-results-status').textContent = error.message;
  }
}

async function chooseFromLibrary() {
  const request = library;
  const name = $('font-results').value;
  if (!request || !name || request.busy) return;
  request.busy = true;
  $('apply-font').disabled = true;
  $('font-results-status').textContent = `Loading ${name}…`;
  try {
    await request.choose(name, () => library === request);
    if (library === request) $('font-library').close();
  } catch (error) {
    if (library === request) $('font-results-status').textContent = error.message;
  } finally {
    if (library === request) {
      request.busy = false;
      $('apply-font').disabled = !$('font-results').value;
    }
  }
}

async function toggleStyle(key) {
  const active = state.active;
  if (!active || active.pending || active.error || active.styling) return;
  const selection = selectionStyles(active);
  const value = !selection.every(style => style[key]);
  const start = active.start;
  const end = active.end;
  const text = active.value;
  const isCurrent = () => state.active === active && active.value === text && active.start === start && active.end === end;
  if (key === 'underline') {
    if (active.hasSelection) formatSelection({ underlined: value });
    else active.typingStyle = { ...selection[0], underline: value };
  } else {
    const styles = [...new Map(selection.map(style => [style.font.getName(), style])).values()];
    const missing = [];
    const faces = new Map();
    active.styling = true;
    const applyFaces = () => {
      if (active.hasSelection) {
        formatSelection({ faces });
      } else {
        const previous = selection[0];
        const font = faces.get(previous.font.getName());
        if (font) {
          active.ownedFonts.push(font);
          faces.delete(previous.font.getName());
        }
        active.typingStyle = { ...previous, [key]: value, font: font || previous.font };
      }
    };
    const releaseFaces = () => {
      for (const font of faces.values()) font.destroy();
      faces.clear();
    };
    try {
      for (const style of styles) {
        if (style[key] === value) continue;
        const desired = { ...style, [key]: value };
        let face;
        try {
          const family = await familyOf(style.font);
          if (family) face = await loadFont(family, desired);
        } catch {
          // The picker also offers local faces if the preferred face cannot load.
        }
        if (face) faces.set(style.font.getName(), face);
        else missing.push(desired);
      }
      if (!isCurrent()) return;
      if (!missing.length) {
        applyFaces();
      } else {
        await openFontLibrary(async (name, isOpen) => {
          try {
            for (const style of styles) {
              if (style[key] === value) continue;
              const face = await loadFont(name, { ...style, [key]: value });
              if (!face) throw new Error('Choose a font that offers all the selected styles.');
              faces.set(style.font.getName(), face);
            }
            if (isOpen() && isCurrent()) applyFaces();
          } finally { releaseFaces(); }
        }, missing[0], 'Choose a font for this style');
      }
    } finally {
      active.styling = false;
      releaseFaces();
    }
  }
  if (state.active === active && !$('font-library').open) input.focus({ preventScroll: true });
  updateSelection();
}

function moveHistory(from, to) {
  if (state.active?.pending) { cancelEdit(); return; }
  if (!finishEdit()) return;
  const previous = from.pop();
  if (!previous) return;
  to.push({ snapshot: state.snapshot, view: previous.view });
  restore(previous.snapshot, previous.view);
}

function jumpPage() {
  const page = Math.max(1, Math.min(state.pages.length, Number($('page-number').value) || 1));
  $('page-number').value = page;
  state.pages[page - 1].element.scrollIntoView({ block: 'start' });
}

function updatePageNumber() {
  if (document.activeElement === $('page-number')) return;
  const top = viewport.getBoundingClientRect().top + 35;
  const page = state.pages.find(view => view.element.getBoundingClientRect().bottom > top);
  if (page) $('page-number').value = page.index + 1;
}

function showPreview(preview) {
  if (!finishEdit()) return;
  state.preview = preview;
  notice();
  for (const view of state.pages) {
    if (!view.rendered) continue;
    drawTargets(view);
    drawWarnings(view);
  }
  controls();
  $(preview ? 'back' : 'preview').focus({ preventScroll: true });
}

function hasChanges() {
  return state.snapshot !== state.downloaded || Boolean(state.active && state.active.value !== state.active.line.text);
}

function resetDocument() {
  cancelEdit();
  observer.disconnect();
  for (const view of state.pages) releaseInspection(view);
  state.doc?.destroy();
  Object.assign(state, { doc: null, snapshot: null, downloaded: null, pages: [], history: [], future: [], preview: false });
  $('pages').replaceChildren();
  $('editor').hidden = $('editor-actions').hidden = $('filename').hidden = $('session-label').hidden = true;
  $('start').hidden = false;
  $('start-status').hidden = true;
  notice();
}

function openDocument(bytes, name) {
  const doc = openPDF(bytes);
  if (doc.needsPassword() || !doc.countPages()) {
    doc.destroy();
    throw new Error('Choose an unlocked PDF with at least one page.');
  }
  if (!doc.hasPermission('edit')) {
    doc.destroy();
    throw new Error('This PDF has editing restrictions.');
  }
  resetDocument();
  const snapshot = { bytes, warnings: [], wrapHints: {} };
  Object.assign(state, { doc, snapshot, downloaded: snapshot, filename: name });
  $('filename').textContent = name;
  $('editor').hidden = $('editor-actions').hidden = $('filename').hidden = $('session-label').hidden = false;
  $('start').hidden = true;
  makePages();
  controls();
  viewport.focus({ preventScroll: true });
}

on($('open'), 'click', () => $('file').click());
on($('file'), 'change', async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (file) openDocument(new Uint8Array(await file.arrayBuffer()), file.name);
});
on($('sample'), 'click', async () => {
  const button = $('sample');
  button.disabled = $('open').disabled = true;
  $('start-status').hidden = false;
  $('start-status').textContent = 'Opening sample…';
  try {
    const response = await fetch('./fixtures/order-summary.pdf');
    if (!response.ok) throw new Error('The sample PDF could not be opened.');
    openDocument(new Uint8Array(await response.arrayBuffer()), 'Order summary.pdf');
  } finally { button.disabled = $('open').disabled = false; }
});
on($('home'), 'click', () => {
  if (!state.doc) return;
  if (hasChanges() && !confirm('Close this PDF and discard your undownloaded changes?')) return;
  resetDocument();
  $('open').focus();
});

on(input, 'input', () => updateDraft());
on(input, 'select', updateSelection);
on(input, 'keyup', updateSelection);
on(input, 'pointerup', updateSelection);
on(input, 'pointerdown', () => { if (state.active) state.active.typingStyle = null; });
on(window, 'pointermove', event => {
  const selection = pointerSelection;
  if (!selection || selection.pointer !== event.pointerId || selection.active !== state.active) return;
  const { anchor, active } = selection;
  const focus = getCaret(active.line, pagePoint(active.view, event));
  input.setSelectionRange(Math.min(anchor, focus), Math.max(anchor, focus), focus < anchor ? 'backward' : 'forward');
  updateSelection();
});
for (const type of ['pointerup', 'pointercancel']) on(window, type, () => { pointerSelection = null; });
on(input, 'keydown', event => {
  if (event.isComposing) return;
  const shortcut = (event.metaKey || event.ctrlKey) && { b: 'bold', i: 'italic', u: 'underline' }[event.key.toLowerCase()];
  if (shortcut) {
    event.preventDefault();
    return toggleStyle(shortcut);
  }
  if (/^(Arrow|Home|End|Page)/.test(event.key) && state.active) state.active.typingStyle = null;
  if (event.key === 'Enter') {
    if (state.active?.line.wrap && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    finishEdit();
    if (!state.active) viewport.focus({ preventScroll: true });
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    cancelEdit();
    viewport.focus({ preventScroll: true });
  }
});
on(viewport, 'pointerdown', event => {
  if (!event.target.closest('#edit-layer, .text-target, .warning-mark')) finishEdit();
});

async function previewSubstitution(active, name, isCurrent) {
  $('accept-font').disabled = true;
  const value = active.value;
  const font = await loadFont(name);
  if (!font) throw new Error('This font is unavailable. Choose another font.');
  try {
    if (state.active !== active || active.value !== value || !isCurrent()) return;
    try { updateDraft(font); }
    catch (error) {
      updateDraft();
      $('font-message').textContent = error.message;
    }
  } finally { font.destroy(); }
}

on($('substitute-font'), 'change', async () => {
  const name = $('substitute-font').value;
  const active = state.active;
  if (!active) return;
  if (!name) { updateDraft(); return; }
  if (name === 'more') {
    $('substitute-font').value = '';
    return openFontLibrary((choice, isOpen) => previewSubstitution(active, choice, isOpen));
  }
  await previewSubstitution(active, name, () => $('substitute-font').value === name);
});
on($('accept-font'), 'click', () => {
  if (!state.active?.substituted || state.active.overflow) return;
  state.active.pending = false;
  finishEdit();
  viewport.focus({ preventScroll: true });
});
on($('cancel-input'), 'click', cancelEdit);
async function applyFont(active, name, isCurrent) {
  const selection = [active.start, active.end, active.value];
  const font = await loadFont(name);
  if (!font) throw new Error('This font is unavailable. Choose another font.');
  try {
    if (state.active === active && active.start === selection[0] && active.end === selection[1] &&
        active.value === selection[2] && isCurrent()) formatSelection({ font });
  } finally { font.destroy(); }
}
on($('font'), 'change', () => {
  const name = $('font').value;
  if (!name || !state.active) return;
  const active = state.active;
  $('font').value = '';
  if (name === 'more') return openFontLibrary((choice, isOpen) => applyFont(active, choice, isOpen));
  return applyFont(active, name, () => true);
});
for (const key of styleKeys) {
  on($(key), 'pointerdown', event => event.preventDefault());
  on($(key), 'click', () => toggleStyle(key));
}
on($('font-search'), 'input', () => { if (library) renderFontResults(); });
on($('font-results'), 'change', () => { $('apply-font').disabled = !library || library.busy || !$('font-results').value; });
on($('font-results'), 'dblclick', chooseFromLibrary);
on($('apply-font'), 'click', chooseFromLibrary);
on($('close-fonts'), 'click', () => $('font-library').close());
on($('font-library'), 'close', () => {
  library = undefined;
  if (state.active) input.focus({ preventScroll: true });
});
on($('font-size'), 'change', () => {
  if (!$('font-size').value || !$('font-size').checkValidity()) {
    updateSelection();
    return;
  }
  return formatSelection({ size: Number($('font-size').value) });
});
on($('font-color'), 'change', () => {
  const hex = $('font-color').value;
  const color = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
  return formatSelection({ color });
});
on($('undo'), 'click', () => moveHistory(state.history, state.future));
on($('redo'), 'click', () => moveHistory(state.future, state.history));
on(document, 'keydown', event => {
  if (!state.doc || state.preview || event.target.matches('input, select, textarea') || !(event.metaKey || event.ctrlKey)) return;
  if (event.key.toLowerCase() !== 'z' && event.key.toLowerCase() !== 'y') return;
  event.preventDefault();
  const redo = event.shiftKey || event.key.toLowerCase() === 'y';
  moveHistory(redo ? state.future : state.history, redo ? state.history : state.future);
});
on($('preview'), 'click', () => showPreview(true));
on($('back'), 'click', () => showPreview(false));
on($('page-number'), 'change', () => { if (finishEdit()) jumpPage(); });
on($('page-number'), 'keydown', event => {
  if (event.key === 'Enter') {
    if (finishEdit()) {
      jumpPage();
      viewport.focus({ preventScroll: true });
    }
  }
});
on(viewport, 'scroll', updatePageNumber);
on(window, 'resize', layout);
on($('download'), 'click', () => {
  if (!finishEdit()) return;
  const url = URL.createObjectURL(new Blob([state.snapshot.bytes], { type: 'application/pdf' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = state.filename.replace(/\.pdf$/i, '') + '-edited.pdf';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  state.downloaded = state.snapshot;
  controls();
  $('session-label').textContent = 'Copy downloaded';
});
on(window, 'beforeunload', event => {
  if (hasChanges()) {
    event.preventDefault();
    event.returnValue = '';
  }
});
