# PDF Editing

Language for correcting existing PDF text while preserving the document's appearance and usability.

## Language

**Text correction**:
A small change to existing document text, such as replacing a number, name, date, or typo, with unrelated page content staying in place.
_Avoid_: Rewrite, annotation

**Direct text editing**:
Editing existing text by selecting it on the page and seeing the correction in place as you type. An ordinary correction does not require a separate preview step.
_Avoid_: Overlay editing

**PDF preview**:
A read-only view of the PDF as it will appear when downloaded, including the corrections made in the current session.
_Avoid_: Edit confirmation

**Quality preservation**:
Unchanged content retains its appearance and sharpness, while edited text remains selectable and searchable and matches the original styling unless the user accepts a disclosed substitution.
_Avoid_: Lossless editing

**Font substitution**:
A user-approved replacement of the original text font when editing. A substitution may change the appearance of the edited text.
_Avoid_: Exact match

**Text overlap**:
Edited text that occupies part of the same space as nearby content on the page. The editor flags the overlap so the user can assess it before downloading.

**Text region**:
An area of a page occupied by related text, such as the lines of a paragraph or the contents of a table cell.

**Text wrapping**:
Moving text onto another line when it reaches the edge of its **Text region**. Wrapping keeps unrelated page content in place.
