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

Open <http://127.0.0.1:4173>. Pick a sample or open a PDF, click text, type a correction, preview it, keep the edit, and download. For the missing-character sample, choose a replacement font before previewing. Files remain in browser memory.

```sh
npm run experiment
```

This generates before/after PDFs, images, and measurements under `prototype/results/`. The browser demo is a real WebAssembly PDF experiment, so it needs a local static server rather than a double-clickable HTML mockup. It has no backend processing, accounts, or persistence.

The prototype is not production-ready. See the findings for limitations and the engine's licensing considerations. No site has been published.
