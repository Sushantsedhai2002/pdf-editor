# Browser PDF text editing: first experiment

Date: 2026-11-30. Status: promising for the tested cases; not a production engine decision.

## Question and verdict

Can a browser replace existing PDF text, reuse its actual font where possible, and export searchable text without flattening the page?

**Yes for the three controlled cases below.** MuPDF.js 1.28.6 can perform the work locally through WebAssembly. This validates continuing with a browser-based implementation; it does not establish reliable editing for arbitrary PDFs.

The throwaway implementation is on branch `prototype/pdf-text-feasibility`. Run `npm install` and `npm run prototype` there. Run `npm run experiment` to reproduce the measurements and generate before/after images, PDFs, and a JSON report under `prototype/results/`.

## Measurements

Rendered comparisons used MuPDF at 2× scale (144 dpi) before editing and after reopening each exported PDF.

| Case | Original font or chosen substitute | Pixels changed outside edit area | Original text gone; new text searchable | Second page identical | Image data preserved |
| --- | --- | ---: | --- | --- | --- |
| `Qty: 5 items` → `Qty: 6 items` | Original embedded Roboto | 0 | Yes | Yes | Yes |
| `Qty: 9 items` → `Qty: 100 items` | Original embedded Roboto | 0 | Yes | Yes | Yes |
| Subset `5` → `6` | Explicitly chosen Helvetica | 0 | Yes | Yes | Yes |

For the first case, the excluded edit area is only the digit, not the whole line. Following text moves by 0 points. For the longer replacement, it moves by 26.953125 points. Background vectors and a raster image are included in each fixture. The full decoded image stream remains identical; this is a minimal raster fixture, not a broad image compatibility evaluation.

The missing-character sample genuinely embeds a subset without `6`. The initial plan identifies the missing character and does not silently choose another font. The user can select a substitute, preview it, and keep the edit. Substitution defaults to the affected word.

Independent validation with Apple's PDFKit opened all three output PDFs, found the replacement text, confirmed that the old text was absent, and retained both pages. A Chromium browser run exercised original-font preview, download and re-extraction, undo/redo, the longer replacement, missing-glyph disclosure, explicitly accepted substitution, page navigation, and local file opening. All passed, with no page errors or upload requests. These are local experiment observations, not cross-browser certification.

## How the experiment works

1. Render the original PDF and locate text lines using structured text.
2. Inspect drawn glyphs to retain their font objects, glyph IDs, positions, colors, and transforms.
3. Reuse observed character-to-glyph mappings where an embedded subset lacks a usable character map. Consult the font for additional characters.
4. Remove the selected line's original text using a targeted text-only redaction, without removing images or vector graphics and without painting a rectangle.
5. Recreate the edited line using the original glyph placements except for the changed span and the explicit shift of the suffix. Write a Unicode map so the replacement is searchable.
6. Append the replacement as a vector/text form and save a new PDF. Preview and export use the same bytes.

This is removal plus reconstruction of a line, not a general content-stream text editor. Other lines remain in the document. A white rectangle hiding the original text is not used.

## Limits that matter for the product

- **Reading order:** replacement content is appended. It can occur later in extracted text order despite appearing in its original position. Tagged PDF structure and accessibility preservation have not been implemented. This approach is insufficient for the final fidelity promise without further work.
- **Removal geometry:** overlapping unrelated text may be removed by the selected line's redaction area. The prototype can separate common Latin ligatures when the original font contains the individual letters. Complex clipping, transparency, right-to-left shaping, rotated text, and unusual encodings remain outside tested coverage.
- **Font coverage:** an existing font name is not enough. Reusing observed glyphs succeeds in this experiment, but exact matching can still require a complete font. Substitution changes appearance only with explicit user acceptance. The bundled full Roboto font can also be selected in the demo.
- **File size:** the subset sample grows from 3,482 to 35,511 bytes after substitution. Visual quality does not imply identical file size or identical document bytes.
- **Performance:** processing currently runs on the browser's main thread. Large documents need worker isolation, resource limits, memory-lifetime work, and performance measurements.
- **Workflow:** the interface includes Bold, Italic, and Underline toggles and wraps detected prose within the space inferred from nearby text, paths, and images. Text that would run off the page or beyond that space stays in the draft until adjusted. Layout detection is approximate because a PDF often stores positioned text without paragraph or table structure. Existing underlines drawn as page artwork stay fixed. Dragging, draft recovery, OCR, and comprehensive collision detection remain outside the prototype.
- **Font picker:** the searchable index is a snapshot of the open source [Google Fonts catalog](https://github.com/google/fonts). The browser fetches a font file when the user chooses it. Some families have only a regular face or use variable axes that the prototype cannot set. Style toggles offer a replacement when the matching face is unavailable.
- **Compatibility:** controlled synthetic fixtures establish a mechanism, not a compatibility rate. A varied real-document corpus and independent viewers are required before release.
- **Distribution:** MuPDF is offered under AGPL or a commercial license. No public deployment or project licensing decision is made by this experiment.

## Engine comparison

- **MuPDF.js:** chosen as the experiment candidate because its API exposes rendering, structured text, glyph walking, fonts, text removal, and PDF output in one browser-capable engine. [Official package and licensing](https://www.npmjs.com/package/mupdf), [JavaScript API](https://mupdf.readthedocs.io/en/latest/reference/javascript/).
- **pdf-lib:** used to independently create fixtures with full and subset fonts. Its documented high-level API does not edit existing page text outside form fields, so it was not selected as the editing engine. [Official limitations](https://github.com/Hopding/pdf-lib#limitations).

## Recommended next decision

Retain MuPDF as a candidate, but investigate content-stream-level replacement and reading-order preservation before committing to the production engine. Expand the corpus to real PDFs with subset fonts, mixed styles, kerning, shared resources, overlapping text, non-Latin scripts, and rotated/cropped pages. Keep font substitution as an explicit preview-and-accept action.

No ADR is recorded: the experiment has not established a hard-to-reverse production architecture decision.
