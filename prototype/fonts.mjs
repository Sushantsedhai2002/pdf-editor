import { mupdf } from './engine.mjs';

const standard = new Map([
  ['Helvetica', ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique']],
  ['Times Roman', ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic']],
  ['Courier', ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique']],
]);
const robotoFaces = [
  './fixtures/Roboto-Regular.ttf',
  'https://fonts.gstatic.com/s/roboto/v51/KFOMCnqEu92Fr1ME7kSn66aGLdTylUAMQXC89YmC2DPNWuYjammT.ttf',
  'https://fonts.gstatic.com/s/roboto/v51/KFOKCnqEu92Fr1Mu53ZEC9_Vu3r1gIhOszmOClHrs6ljXfMMLoHQiA8.ttf',
  'https://fonts.gstatic.com/s/roboto/v51/KFOKCnqEu92Fr1Mu53ZEC9_Vu3r1gIhOszmOClHrs6ljXfMMLmbXiA8.ttf',
];
const cache = new Map();
let catalogRequest;

export const fontName = font => font.getName().replace(/^[A-Z]{6}\+/, '').replace(/-\d{4}$/, '');
const keyFor = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const faceIndex = ({ bold = false, italic = false }) => Number(bold) + Number(italic) * 2;

export function loadCatalog() {
  catalogRequest ??= fetch('./font-catalog.json').then(async response => {
    if (!response.ok) throw new Error('The font catalog could not be loaded.');
    const { revision, families } = await response.json();
    return { revision, families: new Map(families), names: new Map(families.map(([name]) => [keyFor(name), name])) };
  }).catch(error => { catalogRequest = undefined; throw error; });
  return catalogRequest;
}

export async function familyOf(font) {
  const name = fontName(font);
  for (const [family, faces] of standard) {
    if (faces.includes(name)) return family;
  }
  if (name.startsWith('NimbusSans-')) return 'Helvetica';
  if (name.startsWith('NimbusRoman-')) return 'Times Roman';
  if (name.startsWith('NimbusMonoPS-')) return 'Courier';
  const base = name.replace(/[- ,]?(?:Regular|Roman|Book|Thin|ExtraLight|Light|Medium|SemiBold|ExtraBold|Bold|Black)?(?:Italic|Oblique)?$/i, '');
  if (base === 'Roboto') return base;
  const { names } = await loadCatalog();
  return names.get(keyFor(base)) || names.get(keyFor(name));
}

export async function listFamilies(style = {}) {
  const index = faceIndex(style);
  const { families } = await loadCatalog();
  const names = [...families].filter(([, faces]) => faces[index]).map(([name]) => name);
  return [...new Set([...standard.keys(), 'Roboto', ...names])].sort((a, b) => a.localeCompare(b));
}

export async function loadFont(family, style = {}) {
  const index = faceIndex(style);
  if (standard.has(family)) return new mupdf.Font(standard.get(family)[index]);
  let url = family === 'Roboto' && robotoFaces[index];
  if (!url) {
    const { revision, families } = await loadCatalog();
    const path = families.get(family)?.[index];
    if (!path) return null;
    url = 'https://raw.githubusercontent.com/google/fonts/' + revision + '/' +
      path.split('/').map(encodeURIComponent).join('/');
  }
  if (!cache.has(url)) {
    cache.set(url, fetch(url, { referrerPolicy: 'no-referrer' }).then(response => {
      if (!response.ok) throw new Error(`${family} could not be loaded. Try again or choose another font.`);
      return response.arrayBuffer();
    }).catch(error => {
      cache.delete(url);
      throw error;
    }));
  }
  const font = new mupdf.Font(family, await cache.get(url));
  if (index && (font.isBold() !== Boolean(style.bold) || font.isItalic() !== Boolean(style.italic))) {
    font.destroy();
    return null;
  }
  return font;
}
