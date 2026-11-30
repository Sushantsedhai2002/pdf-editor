# PDF editor requirements

## Agreed direction

- A public editor, initially free, with no watermark on exports and no signup required to open, edit, or download.
- Start with small corrections to existing text: numbers, names, dates, and typos.
- Direct on-page editing with natural typing, visible selection, simple formatting controls, and undo.
- Show ordinary corrections on the page as the user types. Keep Preview available as an optional check so users can make several corrections and download in one flow.
- Preserve unchanged content's appearance and sharpness. Edited text should match the original styling and remain selectable and searchable. Disclose unsupported matches rather than silently substituting.
- Aim to process documents in the browser. Revisit server processing only if a technical experiment demonstrates a need; the architecture is not yet committed.
- Initially support PDFs containing actual text. Scanned and photographed pages are outside the initial editing scope.
- Opening a document preserves its original appearance. Editing defaults to the font and styling of the selected PDF text.
- Typing moves following text within the same line. Unrelated content stays fixed. The user controls line breaks and spacing; insufficient room is flagged rather than triggering automatic shrinking or paragraph reflow.
- If exact font matching is unavailable, disclose the difference and allow the user to choose a replacement font and continue. Font mismatch alone must not block editing or export.
- Preview font substitutions before acceptance. Default substitution scope to the affected word, with the user able to select a larger span for uniform styling.
- Initial formatting controls include font, size, and color for selected text, alongside typing, deleting, and undo/redo. Broader page-design tools are deferred.
- Prioritize desktop and laptop browsers for the first release. Phone editing is deferred.
- Enter splits the text being edited onto a new line without moving unrelated content below it. Flag resulting overlaps for the user to resolve.
- Users can drag selected text and adjust its editing boundary to make room. Images and other page elements remain fixed initially.
- Keep edits in the open session initially. Download PDF saves a new copy; warn before leaving with unsaved changes where the browser permits. Restoring drafts after closing the browser is deferred.

## Design status

The initial product scope above is agreed. The user confirmed shared understanding and authorized a browser-based feasibility prototype covering a same-font correction, a longer replacement, and a missing-font-character case.

The editing experience is under design. The feasibility prototype requires **Preview edit** and **Keep this edit** for each correction. The user wants the page to update during typing with a separate, optional **Preview** action. The role of Preview and the controls for opening and editing a document are still open.

## Technical validation still required

- Validate browser-based replacement of existing PDF text while preserving unrelated content and original text styling.
- Validate font reuse, missing-character detection, and explicitly accepted substitutions.
- Validate exported text selection and search, positioning, and visual fidelity. The old corrected text should no longer remain as selectable text beneath the replacement.
- Determine which text structures can be edited reliably and how to explain limitations. No PDF engine or architecture has been selected.

The first controlled experiment is complete; see [the findings](docs/FEASIBILITY.md). It validates these mechanisms on three fixtures, not general PDF compatibility. Production engine selection remains open.

## First acceptance scenario

Open a supported PDF, click an existing “5,” and replace it with “6.” See the change on the page as you type, make another correction, and download without opening Preview. The exported corrections match the original styling and unrelated content keeps its appearance and position.
