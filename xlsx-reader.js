// Lee los estilos de celda de un .xlsx/.xlsm (fuente, tamaño, negrita, cursiva, subrayado, color,
// relleno, bordes y alineación). SheetJS Community solo entrega valores y fórmulas, así que los
// estilos se leen directamente del paquete OOXML y se unen a las celdas por referencia.
import { readZip } from './zip.js';
import { parseXml, parseAttrs, child, children } from './xml.js';
import { canonicalFontName, DEFAULT_FONT } from './fonts.js';

// Paleta indexada heredada de Excel (índices 0–63).
const INDEXED = (
  '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF ' +
  '800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF ' +
  '000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 ' +
  '3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'
).split(' ');

const DEFAULT_THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];

function hexToRgb(hex) { const n = parseInt(hex, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
const rgbToHex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

function applyTint([r, g, b], tint) {
  if (!tint) return [r, g, b];
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0, l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const hue = (p, q, t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
}

function parseTheme(xml) {
  const scheme = xml && child(child(parseXml(xml), 'themeElements'), 'clrScheme');
  if (!scheme) return DEFAULT_THEME;
  const pick = name => {
    const node = child(scheme, name)?.c[0];
    return (node?.a.lastClr ?? node?.a.val ?? '').toUpperCase();
  };
  // Orden de Excel: lt1, dk1, lt2, dk2, accent1…6, hlink, folHlink.
  const names = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  return names.map((n, i) => (/^[0-9A-F]{6}$/.test(pick(n)) ? pick(n) : DEFAULT_THEME[i]));
}

function resolveColor(node, theme) {
  if (!node) return null;
  const a = node.a;
  let rgb = null;
  if (a.rgb) { const hex = a.rgb.slice(-6); if (/^[0-9a-f]{6}$/i.test(hex)) rgb = hexToRgb(hex); }
  else if (a.theme !== undefined) { const hex = theme[Number(a.theme)]; if (hex) rgb = hexToRgb(hex); }
  else if (a.indexed !== undefined) { const hex = INDEXED[Number(a.indexed)]; if (hex) rgb = hexToRgb(hex); }
  if (!rgb) return null; // "auto" u otro: se usa el color por defecto
  return rgbToHex(...applyTint(rgb, Number(a.tint) || 0));
}

const flag = node => !!node && node.a.val !== '0' && node.a.val !== 'false';
const SIDES = [['left', 'l'], ['right', 'r'], ['top', 't'], ['bottom', 'b']];

function parseFont(node, theme) {
  const sz = Number(child(node, 'sz')?.a.val);
  const u = child(node, 'u');
  return {
    name: child(node, 'name')?.a.val ? canonicalFontName(child(node, 'name').a.val) : undefined,
    size: Number.isFinite(sz) && sz > 0 ? sz : undefined,
    bold: flag(child(node, 'b')),
    italic: flag(child(node, 'i')),
    underline: !!u && u.a.val !== 'none',
    color: resolveColor(child(node, 'color'), theme),
  };
}

function parseFill(node, theme) {
  const p = child(node, 'patternFill');
  if (!p || p.a.patternType !== 'solid') return null;
  return resolveColor(child(p, 'fgColor'), theme);
}

function parseBorder(node) {
  let sides = '';
  for (const [tag, letter] of SIDES) {
    const style = child(node, tag)?.a.style;
    if (style && style !== 'none') sides += letter;
  }
  return sides === 'lrtb' ? true : sides;
}

const resolvePath = (base, target) => {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/'); parts.pop();
  for (const seg of target.split('/')) { if (seg === '..') parts.pop(); else if (seg && seg !== '.') parts.push(seg); }
  return parts.join('/');
};

// Devuelve { defaultFont, sheets: { [nombreHoja]: { [A1]: estilo } } } o null si el archivo no es XLSX.
export async function readXlsxStyles(input) {
  const zip = await readZip(input);
  if (!zip.has('xl/workbook.xml') || !zip.has('xl/styles.xml')) return null;

  const theme = parseTheme(await zip.text('xl/theme/theme1.xml'));
  const styles = parseXml(await zip.text('xl/styles.xml'));
  const fonts = children(child(styles, 'fonts'), 'font').map(n => parseFont(n, theme));
  const fills = children(child(styles, 'fills'), 'fill').map(n => parseFill(n, theme));
  const borders = children(child(styles, 'borders'), 'border').map(parseBorder);
  const xfs = children(child(styles, 'cellXfs'), 'xf');

  const base = fonts[0] ?? {};
  const defaultFont = { name: base.name || DEFAULT_FONT.name, size: base.size || DEFAULT_FONT.size };

  // Estilo de la aplicación para cada índice de cellXfs (solo lo que difiere del estilo por defecto).
  const xfStyle = xfs.map(xf => {
    const font = fonts[Number(xf.a.fontId) || 0] ?? {};
    const s = {};
    if (font.name && font.name !== defaultFont.name) s.fontName = font.name;
    if (font.size && font.size !== defaultFont.size) s.fontSize = font.size;
    if (font.bold) s.bold = true;
    if (font.italic) s.italic = true;
    if (font.underline) s.underline = true;
    if (font.color && font.color !== '#000000') s.color = font.color;
    const fill = fills[Number(xf.a.fillId) || 0];
    if (fill) s.fill = fill;
    const border = borders[Number(xf.a.borderId) || 0];
    if (border) s.border = border;
    const h = child(xf, 'alignment')?.a.horizontal;
    if (h === 'left' || h === 'right') s.align = h;
    else if (h === 'center' || h === 'centerContinuous') s.align = 'center';
    return s;
  });

  const wb = parseXml(await zip.text('xl/workbook.xml'));
  const rels = {};
  const relsXml = await zip.text('xl/_rels/workbook.xml.rels');
  if (relsXml) for (const r of children(parseXml(relsXml), 'Relationship')) rels[r.a.Id] = resolvePath('xl/workbook.xml', r.a.Target);

  const result = {};
  for (const sh of children(child(wb, 'sheets'), 'sheet')) {
    const path = rels[sh.a.id];
    const xml = path && (await zip.text(path));
    if (!xml) continue;
    const cells = {};
    for (const m of xml.matchAll(/<c\s([^>]*?)\/?>/g)) {
      const a = parseAttrs(m[1]);
      const idx = Number(a.s);
      if (!a.r || !idx) continue; // s=0 es el estilo "Normal"
      const style = xfStyle[idx];
      if (style && Object.keys(style).length) cells[a.r.toUpperCase()] = style;
    }
    result[sh.a.name] = cells;
  }
  return { defaultFont, sheets: result };
}
