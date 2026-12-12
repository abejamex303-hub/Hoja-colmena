// Escritor de libros .xlsx (OOXML) con estilos reales de celda: fuente, tamaño, negrita, cursiva,
// subrayado, color, relleno, bordes, alineación y formato numérico. SheetJS Community no escribe
// estilos, por eso el paquete se construye aquí. Excel, LibreOffice y Google Sheets lo abren sin reparaciones.
import { writeZip } from './zip.js';
import { escapeXml } from './xml.js';
import { decodeRef, encodeRef } from './formulas.js';
import { canonicalFontName, fontFamilyId, DEFAULT_FONT } from './fonts.js';

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// ───────────────────────── Fórmulas ─────────────────────────
const FN_MAP = {
  SUMA: 'SUM', PROMEDIO: 'AVERAGE', CONTAR: 'COUNT', CONTARA: 'COUNTA', SI: 'IF', Y: 'AND', O: 'OR', NO: 'NOT',
  REDONDEAR: 'ROUND', 'REDONDEAR.MAS': 'ROUNDUP', 'REDONDEAR.MENOS': 'ROUNDDOWN',
  CONCAT: '_xlfn.CONCAT', // funciones posteriores a Excel 2007 se guardan con prefijo _xlfn.
};

// Convierte una fórmula de la app (con o sin "=") a la sintaxis del archivo: nombres de función en
// inglés y mayúsculas, separador de argumentos "," y sin tocar el texto entre comillas.
export function normalizeFormulaForExport(formula) {
  return String(formula).replace(/^=/, '').split(/("(?:[^"]|"")*")/).map((part, i) => {
    if (i % 2) return part;
    return part.toUpperCase().replace(/_XLFN\./g, '_xlfn.')
      .replace(/(?<![\w.])([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9.]*)\s*\(/g, (m, name) => `${FN_MAP[name] || name}(`)
      .replace(/;/g, ',');
  }).join('');
}

// ───────────────────────── Valores ─────────────────────────
const NUM_RE = /^[-+]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][-+]?\d+)?$/;
// Los textos que parecen números pasan a número, salvo códigos con ceros a la izquierda (0123) o de
// más de 15 dígitos (DNI, tarjetas, teléfonos): convertirlos perdería información.
export function asNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!NUM_RE.test(t) || /^[-+]?0\d/.test(t) || t.replace(/\D/g, '').length > 15) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const ERRORS = new Set(['#REF!', '#VALUE!', '#DIV/0!', '#NAME?', '#N/A', '#NUM!', '#NULL!']);

export function safeSheetName(name, taken = new Set(), fallback = 'Hoja') {
  let base = String(name ?? '').replace(/[\\/?*[\]:]/g, '-').replace(/^'+|'+$/g, '').trim().slice(0, 31) || fallback;
  let out = base, n = 2;
  while (taken.has(out.toLowerCase())) { const suffix = ` (${n++})`; out = base.slice(0, 31 - suffix.length) + suffix; }
  taken.add(out.toLowerCase());
  return out;
}

// ───────────────────────── Estilos ─────────────────────────
const BUILTIN_FMT = { General: 0, '0': 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '0%': 9, '0.00%': 10, '0.00E+00': 11, '@': 49 };
const KEYWORD_FMT = { currency: '"$"#,##0.00', percent: '0.00%' };
const hex = c => (/^#[0-9a-f]{6}$/i.test(c ?? '') ? c.slice(1).toUpperCase() : null);

function createStyles(defaultFont) {
  const def = {
    name: canonicalFontName(defaultFont?.name) || DEFAULT_FONT.name,
    size: Number(defaultFont?.size) > 0 ? Number(defaultFont.size) : DEFAULT_FONT.size,
  };
  const fonts = [], fontIds = new Map();
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const fillIds = new Map();
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'], borderIds = new Map();
  const numFmts = new Map(); // código → id personalizado
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'], xfIds = new Map();

  const fontId = f => {
    const key = JSON.stringify(f);
    if (!fontIds.has(key)) {
      const fam = fontFamilyId(f.name);
      fonts.push(`<font>${f.bold ? '<b/>' : ''}${f.italic ? '<i/>' : ''}${f.underline ? '<u/>' : ''}<sz val="${f.size}"/>` +
        `${f.color ? `<color rgb="FF${f.color}"/>` : '<color auto="1"/>'}<name val="${escapeXml(f.name)}"/>${fam ? `<family val="${fam}"/>` : ''}</font>`);
      fontIds.set(key, fonts.length - 1);
    }
    return fontIds.get(key);
  };
  fontId({ name: def.name, size: def.size, bold: false, italic: false, underline: false, color: null }); // fuente 0 = predeterminada

  const fillId = color => {
    if (!color) return 0;
    if (!fillIds.has(color)) { fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`); fillIds.set(color, fills.length - 1); }
    return fillIds.get(color);
  };
  const borderId = sides => {
    if (!sides) return 0;
    if (!borderIds.has(sides)) {
      const side = (tag, letter) => (sides.includes(letter) ? `<${tag} style="thin"><color auto="1"/></${tag}>` : `<${tag}/>`);
      borders.push(`<border>${side('left', 'l')}${side('right', 'r')}${side('top', 't')}${side('bottom', 'b')}<diagonal/></border>`);
      borderIds.set(sides, borders.length - 1);
    }
    return borderIds.get(sides);
  };
  const numFmtId = nf => {
    const code = KEYWORD_FMT[nf] ?? (typeof nf === 'string' ? nf.slice(0, 255) : '');
    if (!code || code === 'General') return 0;
    if (code in BUILTIN_FMT) return BUILTIN_FMT[code];
    if (!numFmts.has(code)) numFmts.set(code, 164 + numFmts.size);
    return numFmts.get(code);
  };

  function styleId(s) {
    if (!s) return 0;
    const size = Number(s.fontSize);
    const f = {
      name: s.fontName ? canonicalFontName(s.fontName) || def.name : def.name,
      size: size > 0 && size <= 409 ? size : def.size,
      bold: !!s.bold, italic: !!s.italic, underline: !!s.underline, color: hex(s.color),
    };
    const sides = s.border === true ? 'lrtb' : typeof s.border === 'string' ? [...'lrtb'].filter(x => s.border.includes(x)).join('') : '';
    const align = ['left', 'center', 'right'].includes(s.align) ? s.align : '';
    const ids = [numFmtId(s.numberFormat), fontId(f), fillId(hex(s.fill)), borderId(sides)];
    if (ids.every(x => x === 0) && !align) return 0;
    const key = ids.join('|') + '|' + align;
    if (!xfIds.has(key)) {
      const [n, fo, fi, b] = ids;
      xfs.push(`<xf numFmtId="${n}" fontId="${fo}" fillId="${fi}" borderId="${b}" xfId="0"` +
        `${n ? ' applyNumberFormat="1"' : ''}${fo ? ' applyFont="1"' : ''}${fi ? ' applyFill="1"' : ''}${b ? ' applyBorder="1"' : ''}` +
        (align ? ` applyAlignment="1"><alignment horizontal="${align}"/></xf>` : '/>'));
      xfIds.set(key, xfs.length - 1);
    }
    return xfIds.get(key);
  }

  const toXml = () => XML_HEAD + `<styleSheet xmlns="${NS}">` +
    (numFmts.size ? `<numFmts count="${numFmts.size}">${[...numFmts].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${escapeXml(code)}"/>`).join('')}</numFmts>` : '') +
    `<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills>` +
    `<borders count="${borders.length}">${borders.join('')}</borders>` +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  return { styleId, toXml };
}

// ───────────────────────── Libro ─────────────────────────
// book: { sheets:[{ name, cells:{A1:{v,f,s}}, merges:[{s:{r,c},e:{r,c}}] }], activeSheetId, defaultFont }
// options.evaluate(sheet, ref, cell) → valor calculado de una fórmula (se guarda como caché para vistas previas).
export async function writeXlsx(book, options = {}) {
  const styles = createStyles(book.defaultFont);
  const sst = new Map();
  let sstRefs = 0;
  const shared = text => { sstRefs++; if (!sst.has(text)) sst.set(text, sst.size); return sst.get(text); };

  const taken = new Set();
  const sheets = book.sheets.map((sheet, i) => ({ sheet, name: safeSheetName(sheet.name, taken, `Hoja${i + 1}`) }));
  const activeTab = Math.max(0, book.sheets.findIndex(s => s.id === book.activeSheetId));

  function sheetXml({ sheet }, index) {
    const entries = [];
    for (const [ref, cell] of Object.entries(sheet.cells || {})) {
      const p = decodeRef(ref);
      if (p && cell) entries.push({ r: p.r, c: p.c, ref: encodeRef(p.r, p.c), cell });
    }
    entries.sort((a, b) => a.r - b.r || a.c - b.c);

    let minR = Infinity, minC = Infinity, maxR = -1, maxC = -1;
    const rows = [];
    let current = null;
    for (const { r, c, ref, cell } of entries) {
      const sid = styles.styleId(cell.s);
      const hasFormula = typeof cell.f === 'string' && cell.f.length > 1;
      const hasValue = cell.v !== undefined && cell.v !== null && cell.v !== '';
      if (!hasFormula && !hasValue && !sid) continue;
      let xml;
      const sAttr = sid ? ` s="${sid}"` : '';
      if (hasFormula) {
        const f = `<f>${escapeXml(normalizeFormulaForExport(cell.f))}</f>`;
        let cached;
        try { cached = options.evaluate?.(sheet, ref, cell); } catch { cached = undefined; }
        if (typeof cached === 'number' && Number.isFinite(cached)) xml = `<c r="${ref}"${sAttr}>${f}<v>${cached}</v></c>`;
        else if (typeof cached === 'boolean') xml = `<c r="${ref}"${sAttr} t="b">${f}<v>${cached ? 1 : 0}</v></c>`;
        else if (typeof cached === 'string' && ERRORS.has(cached)) xml = `<c r="${ref}"${sAttr} t="e">${f}<v>${escapeXml(cached)}</v></c>`;
        else if (typeof cached === 'string') xml = `<c r="${ref}"${sAttr} t="str">${f}<v>${escapeXml(cached)}</v></c>`;
        else xml = `<c r="${ref}"${sAttr}>${f}</c>`;
      } else if (!hasValue) {
        xml = `<c r="${ref}"${sAttr}/>`;
      } else if (typeof cell.v === 'boolean') {
        xml = `<c r="${ref}"${sAttr} t="b"><v>${cell.v ? 1 : 0}</v></c>`;
      } else {
        const n = asNumber(cell.v);
        xml = n !== null ? `<c r="${ref}"${sAttr}><v>${n}</v></c>` : `<c r="${ref}"${sAttr} t="s"><v>${shared(String(cell.v))}</v></c>`;
      }
      if (!current || current.r !== r) { current = { r, cells: [] }; rows.push(current); }
      current.cells.push(xml);
      minR = Math.min(minR, r); minC = Math.min(minC, c); maxR = Math.max(maxR, r); maxC = Math.max(maxC, c);
    }

    const merges = (sheet.merges || []).filter(m => m?.s && m?.e && (m.s.r !== m.e.r || m.s.c !== m.e.c))
      .map(m => `<mergeCell ref="${encodeRef(m.s.r, m.s.c)}:${encodeRef(m.e.r, m.e.c)}"/>`);
    const dimension = maxR < 0 ? 'A1' : `${encodeRef(minR, minC)}:${encodeRef(maxR, maxC)}`;
    return XML_HEAD + `<worksheet xmlns="${NS}" xmlns:r="${NS_R}"><dimension ref="${dimension}"/>` +
      `<sheetViews><sheetView workbookViewId="0"${index === activeTab ? ' tabSelected="1"' : ''}/></sheetViews>` +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      `<sheetData>${rows.map(row => `<row r="${row.r + 1}">${row.cells.join('')}</row>`).join('')}</sheetData>` +
      (merges.length ? `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` : '') +
      '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
  }

  // Las hojas se generan primero para que estilos y cadenas compartidas estén completos.
  const sheetFiles = sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s, i) }));
  const n = sheets.length;
  const sstXml = XML_HEAD + `<sst xmlns="${NS}" count="${sstRefs}" uniqueCount="${sst.size}">` +
    [...sst.keys()].map(t => `<si><t xml:space="preserve">${escapeXml(t)}</t></si>`).join('') + '</sst>';

  const files = [
    { name: '[Content_Types].xml', data: XML_HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      `<Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/>` +
      sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}.worksheet+xml"/>`).join('') +
      `<Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${CT}.sharedStrings+xml"/></Types>` },
    { name: '_rels/.rels', data: XML_HEAD + `<Relationships xmlns="${NS_PKG_REL}"><Relationship Id="rId1" Type="${NS_R}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: XML_HEAD + `<workbook xmlns="${NS}" xmlns:r="${NS_R}"><bookViews><workbookView activeTab="${activeTab}"/></bookViews><sheets>` +
      sheets.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
      '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: XML_HEAD + `<Relationships xmlns="${NS_PKG_REL}">` +
      sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${n + 1}" Type="${NS_R}/styles" Target="styles.xml"/><Relationship Id="rId${n + 2}" Type="${NS_R}/sharedStrings" Target="sharedStrings.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: styles.toXml() },
    { name: 'xl/sharedStrings.xml', data: sstXml },
    ...sheetFiles,
  ];
  return writeZip(files);
}

