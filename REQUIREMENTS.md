# PDF editor requirements

## Agreed direction

- A public editor, initially free, with no watermark on exports and no signup required to open, edit, or download.
- Start with small corrections to existing text: numbers, names, dates, and typos.
- Direct on-page editing with natural typing, visible selection, simple formatting controls, and undo.
- Show ordinary corrections on the page as the user types. Keep Preview available as an optional check so users can make several corrections and download in one flow.
- On the start screen, make **Open PDF** the primary action and **Try a sample** the secondary action. Give the document the main workspace once it is open.
- Show a subtle outline when the pointer hovers over editable text. Clicking text places the caret at the clicked position so the user can select and replace individual characters.
- Keep **Undo**, **Redo**, **Preview**, and **Download** in the main toolbar. Show font, size, and color controls when text is selected and offer substitution choices when the original font lacks a needed character.
- **Preview** shows the PDF as it will appear when downloaded, in a read-only view. **Back to editing** returns the user to the same page.
- Clicking away from an ordinary correction keeps it in the session automatically. A continuous edit is one undo step.
- Scroll through pages in document order. The page indicator also lets users jump directly to a page.
- Preserve unchanged content's appearance and sharpness. Edited text should match the original styling and remain selectable and searchable. Disclose unsupported matches rather than silently substituting.
- Aim to process documents in the browser. Revisit server processing only if a technical experiment demonstrates a need; the architecture is not yet committed.
- Initially support PDFs containing actual text. Scanned and photographed pages are outside the initial editing scope.
- Opening a document preserves its original appearance. Editing defaults to the font and styling of the selected PDF text.
- Prose wraps at the boundary of its available column, and Enter can insert a line break. Quantities, prices, and other single-line fields stay on one line. Unrelated page content stays fixed. Flag edits that run out of room so users can adjust them before downloading.
- If exact font matching is unavailable, disclose the difference and allow the user to choose a replacement font and continue. Font mismatch alone must not block editing or export.
- Preview font substitutions before acceptance. Default substitution scope to the affected word, with the user able to select a larger span for uniform styling.
- When the original font lacks a needed character, retain the typed text and offer a font choice beside the edit. Show the proposed substitution on the page before the user accepts it.
- Provide Bold, Italic, and Underline toggles for selected text or the next characters typed at the caret. Keep the existing style by default. When the original font lacks the requested face, offer a replacement font.
- Offer a searchable More fonts picker with a broad catalog of embeddable Google Fonts. Load individual font files when they are chosen.
- Prioritize desktop and laptop browsers for the first release. Phone editing is deferred.
- Show the same wrapping while editing, in Preview, and in the downloaded PDF.
- Prefer supporting common PDF text structures, including ligatures such as “fl.” When editing is unavailable, explain the reason when the editor can identify it.
- Mark overlapping edited text with a red underline in the editor, similar to a spelling indicator. Let users decide whether to adjust the overlap before downloading.
- Users can drag selected text and adjust its editing boundary to make room. Images and other page elements remain fixed initially.
- Keep edits in the open session initially. Download PDF saves a new copy; warn before leaving with unsaved changes where the browser permits. Restoring drafts after closing the browser is deferred.

## Design status

The initial product scope above is agreed. The user confirmed shared understanding and authorized a browser-based feasibility prototype covering a same-font correction, a longer replacement, and a missing-font-character case.

The prototype updates the PDF page while typing, keeps ordinary corrections when users move to the next edit, and offers an optional, read-only **Preview**. It includes style toggles, a searchable font catalog, and wrapping for detected prose regions. Moving text remains a product requirement.

## Technical validation still required

- Validate browser-based replacement of existing PDF text while preserving unrelated content and original text styling.
- Validate font reuse, missing-character detection, and explicitly accepted substitutions.
- Validate exported text selection and search, positioning, and visual fidelity. The old corrected text should no longer remain as selectable text beneath the replacement.
- Determine which text structures can be edited reliably and how to explain limitations. No PDF engine or architecture has been selected.

The first controlled experiment is complete; see [the findings](docs/FEASIBILITY.md). It validates these mechanisms on three fixtures, not general PDF compatibility. Production engine selection remains open.

## First acceptance scenario

Open a supported PDF, click an existing “5,” and replace it with “6.” See the change on the page as you type, make another correction, and download without opening Preview. The exported corrections match the original styling and unrelated content keeps its appearance and position.
