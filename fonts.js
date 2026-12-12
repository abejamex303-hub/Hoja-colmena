// Catálogo de fuentes compatibles con Excel.
// El nombre de la fuente es lo que se guarda en el archivo .xlsx; la pila CSS solo
// decide cómo se ve en pantalla cuando la fuente real no está instalada en el dispositivo
// (por ejemplo, Segoe UI no existe en Android o macOS).

// family: valor <family> de OOXML (1 romana/serif, 2 swiss/sans, 3 monoespaciada, 4 manuscrita, 5 decorativa).
const F = (name, family, css) => ({ name, family, css });

export const FONT_GROUPS = [
  {
    id: 'sans',
    label: 'Sin remates (sans-serif)',
    fonts: [
      F('Arial', 2, 'Arial, Helvetica, "Liberation Sans", sans-serif'),
      F('Verdana', 2, 'Verdana, "DejaVu Sans", Geneva, sans-serif'),
      F('Candara', 2, 'Candara, Calibri, Carlito, "Trebuchet MS", sans-serif'),
      F('Segoe UI', 2, '"Segoe UI", Roboto, "Helvetica Neue", sans-serif'),
      F('Tahoma', 2, 'Tahoma, Verdana, Geneva, sans-serif'),
      F('Trebuchet MS', 2, '"Trebuchet MS", "Lucida Grande", "Segoe UI", sans-serif'),
      F('Century Gothic', 2, '"Century Gothic", "URW Gothic", "Avant Garde", Futura, sans-serif'),
      F('Calibri', 2, 'Calibri, Carlito, Roboto, "Segoe UI", sans-serif'),
    ],
  },
  {
    id: 'serif',
    label: 'Serif (con remates)',
    fonts: [
      F('Cambria', 1, 'Cambria, Caladea, Georgia, serif'),
      F('Times New Roman', 1, '"Times New Roman", Times, "Liberation Serif", serif'),
      F('Georgia', 1, 'Georgia, "Times New Roman", serif'),
      F('Constantia', 1, 'Constantia, Georgia, serif'),
      F('Book Antiqua', 1, '"Book Antiqua", Palatino, "Palatino Linotype", "URW Palladio L", serif'),
    ],
  },
  {
    id: 'mono',
    label: 'Monoespaciadas',
    fonts: [
      F('Courier New', 3, '"Courier New", Courier, "Liberation Mono", monospace'),
      F('Consolas', 3, 'Consolas, "Courier New", monospace'),
      F('Lucida Console', 3, '"Lucida Console", Monaco, "Courier New", monospace'),
    ],
  },
  {
    id: 'script',
    label: 'Manuscritas / decorativas',
    fonts: [
      F('Segoe Script', 4, '"Segoe Script", "Brush Script MT", cursive'),
      F('Segoe Print', 4, '"Segoe Print", "Bradley Hand", cursive'),
      F('Comic Sans MS', 4, '"Comic Sans MS", "Comic Neue", "Chalkboard SE", cursive'),
      F('Impact', 5, 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif'),
      F('Lucida Handwriting', 4, '"Lucida Handwriting", "Apple Chancery", cursive'),
    ],
  },
  {
    id: 'math',
    label: 'Matemáticas',
    fonts: [F('Cambria Math', 1, '"Cambria Math", Cambria, "STIX Two Math", "Latin Modern Math", serif')],
  },
  {
    id: 'office',
    label: 'Nuevas fuentes de Office (Aptos y candidatas)',
    fonts: [
      F('Aptos', 2, 'Aptos, "Segoe UI", Roboto, sans-serif'),
      F('Aptos Narrow', 2, '"Aptos Narrow", "Arial Narrow", "Segoe UI", sans-serif'),
      F('Grandview', 2, 'Grandview, "Segoe UI", Roboto, sans-serif'),
      F('Seaford', 2, 'Seaford, "Segoe UI", Roboto, sans-serif'),
      F('Skeena', 2, 'Skeena, "Segoe UI", Roboto, sans-serif'),
      F('Tenorite', 2, 'Tenorite, "Segoe UI", Roboto, sans-serif'),
    ],
  },
];

export const DEFAULT_FONT = Object.freeze({ name: 'Calibri', size: 11 });
export const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];

const BY_KEY = new Map();
for (const g of FONT_GROUPS) for (const f of g.fonts) BY_KEY.set(f.name.toLowerCase(), f);

// Excel limita el nombre de fuente a 31 caracteres y no admite caracteres de control.
export function cleanFontName(name) {
  return String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 31);
}

// Devuelve el nombre canónico del catálogo (sin distinguir mayúsculas) o el nombre limpio tal cual.
export function canonicalFontName(name) {
  const clean = cleanFontName(name);
  return BY_KEY.get(clean.toLowerCase())?.name ?? clean;
}

export const isKnownFont = name => BY_KEY.has(cleanFontName(name).toLowerCase());
export const fontFamilyId = name => BY_KEY.get(cleanFontName(name).toLowerCase())?.family;

// Pila CSS segura para insertar en un atributo style="…".
export function fontFamilyCss(name) {
  const clean = cleanFontName(name);
  const known = BY_KEY.get(clean.toLowerCase());
  if (known) return known.css;
  const safe = clean.replace(/["'\\;{}<>()]/g, '');
  return safe ? `"${safe}", sans-serif` : 'sans-serif';
}

// Equivalencia punto→píxel de la cuadrícula: los puntos de Excel se dibujan algo más grandes
// que los px del CSS original para que el texto sea legible con filas de 29 px.
export const cssFontSize = size => Math.round(Number(size) * 1.2 * 10) / 10;

// Detecta si la fuente está instalada midiendo texto con un canvas contra tres familias genéricas.
const installedCache = new Map();
export function isFontInstalled(name) {
  const key = cleanFontName(name).toLowerCase();
  if (installedCache.has(key)) return installedCache.get(key);
  let result = true; // sin canvas (tests, SSR) no podemos saberlo: no molestamos al usuario
  try {
    if (typeof document !== 'undefined') {
      const ctx = document.createElement('canvas').getContext('2d');
      const sample = 'mmmmmmmmmmlli1WQ@áñ';
      const safe = key ? cleanFontName(name).replace(/["\\]/g, '') : '';
      result = ['monospace', 'sans-serif', 'serif'].some(generic => {
        ctx.font = `72px ${generic}`;
        const base = ctx.measureText(sample).width;
        ctx.font = `72px "${safe}", ${generic}`;
        return ctx.measureText(sample).width !== base;
      });
    }
  } catch { result = true; }
  installedCache.set(key, result);
  return result;
}
