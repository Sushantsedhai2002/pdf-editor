# PDF editor

A public, initially free PDF editor focused on small corrections to existing text, with original styling as the default.

- [Agreed requirements](REQUIREMENTS.md)
- [Domain language](GLOSSARY.md)
- [Feasibility findings and measured limits](docs/FEASIBILITY.md)

## Try the throwaway prototype

The experimental implementation is kept on `prototype/pdf-text-feasibility`, separate from `main`.

```sh
git switch prototype/pdf-text-feasibility
npm install
npm run prototype
```

Open the local URL printed by the server. Choose **Try a sample**, click a quantity, and replace it. Click the next quantity to keep editing, then choose **Download PDF**. Use **Preview** to review the exported document whenever you want. Files remain in browser memory.

Select text to change its font, size, color, or styling. Use **More fonts** to search the Google Fonts catalog. To try wrapping, extend the sentence under **Notes** on page 1. **Enter** adds a line break in prose. In a quantity or other single-line field it keeps the edit.

To try an overlap warning, enter a long number in the first quantity. To try the font prompt, open `prototype/fixtures/missing-glyph.pdf` and type `q` after `5`. The draft keeps `5q` while you choose and preview a replacement font.

```sh
npm run experiment
```

This generates before/after PDFs, images, and measurements under `prototype/results/`. The browser demo is a real WebAssembly PDF experiment, so it needs a local static server rather than a double-clickable HTML mockup. It has no backend processing, accounts, or persistence.

The prototype is not production-ready. See the findings for limitations and the engine's licensing considerations. No site has been published.
