import assert from 'node:assert/strict';
import { FONT_GROUPS, canonicalFontName, fontFamilyCss, isKnownFont } from './fonts.js';
import { crc32, readZip, writeZip } from './zip.js';
import { parseXml, escapeXml } from './xml.js';
import { writeXlsx, normalizeFormulaForExport, asNumber, safeSheetName } from './xlsx-writer.js';
import { readXlsxStyles } from './xlsx-reader.js';
import { evaluateFormula } from './formulas.js';

// ── Catálogo: las 29 fuentes pedidas están disponibles
const REQUIRED = ['Arial','Verdana','Candara','Segoe UI','Tahoma','Trebuchet MS','Century Gothic','Cambria','Times New Roman','Georgia','Constantia','Book Antiqua','Courier New','Consolas','Lucida Console','Segoe Script','Segoe Print','Comic Sans MS','Impact','Lucida Handwriting','Cambria Math','Aptos','Grandview','Seaford','Skeena','Tenorite'];
const ALL = FONT_GROUPS.flatMap(g => g.fonts.map(f => f.name));
for (const name of REQUIRED) assert.ok(ALL.includes(name), `falta la fuente ${name}`);
assert.equal(new Set(ALL).size, ALL.length, 'fuentes duplicadas en el catálogo');
assert.equal(canonicalFontName('  segoe ui '), 'Segoe UI');
assert.equal(canonicalFontName('Mi Fuente Rara'), 'Mi Fuente Rara');
assert.equal(canonicalFontName('x'.repeat(60)).length, 31);
assert.ok(isKnownFont('CENTURY GOTHIC') && !isKnownFont('Zapfino XYZ'));
assert.ok(!/["<>]/.test(fontFamilyCss('Evil"; background:url(x) <b>').replace(/"[^"]*"/, '')), 'la pila CSS no debe permitir inyección');

// ── ZIP
assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
const zip = await writeZip([{ name: 'a.txt', data: 'hola' }, { name: 'dir/ñandú.xml', data: '<x>' + 'abc'.repeat(500) + '</x>' }]);
const rz = await readZip(zip);
assert.equal(await rz.text('a.txt'), 'hola');
assert.equal((await rz.text('dir/ñandú.xml')).length, 1507);

// ── XML
const doc = parseXml('<?xml version="1.0"?><a:r xmlns:a="u"><a:x v="1 &amp; 2"/><a:y><![CDATA[<z>]]></a:y></a:r>');
assert.equal(doc.n, 'r'); assert.equal(doc.c[0].a.v, '1 & 2'); assert.equal(doc.c[1].t, '<z>');
assert.equal(escapeXml('a<b&"c"\u0001'), 'a&lt;b&amp;&quot;c&quot;');

// ── Valores y fórmulas
assert.equal(asNumber('12,5'), 12.5); assert.equal(asNumber('1e3'), 1000); assert.equal(asNumber(' 7 '), 7);
assert.equal(asNumber('0123'), null); assert.equal(asNumber('12345678901234567'), null); assert.equal(asNumber('0x10'), null); assert.equal(asNumber('abc'), null);
assert.equal(asNumber('0.5'), 0.5);
assert.equal(normalizeFormulaForExport('=SUMA(a1;B2)'), 'SUM(A1,B2)');
assert.equal(normalizeFormulaForExport('=si(A1>1;"sí; no";"x")'), 'IF(A1>1,"sí; no","x")');
assert.equal(normalizeFormulaForExport('=REDONDEAR.MAS(A1;2)+CONCAT(A1;"b")'), 'ROUNDUP(A1,2)+_xlfn.CONCAT(A1,"b")');
assert.equal(normalizeFormulaForExport('=_xlfn.CONCAT(A1,B1)'), '_xlfn.CONCAT(A1,B1)');
assert.equal(safeSheetName('Ventas/2025:[x]'), 'Ventas-2025--x-');
const taken = new Set(); assert.equal(safeSheetName('A', taken), 'A'); assert.equal(safeSheetName('a', taken), 'a (2)');

// ── Ida y vuelta de estilos con todas las fuentes
const cells = {};
ALL.forEach((name, i) => { cells[`A${i + 1}`] = { v: name, s: { fontName: name } }; });
const n = ALL.length;
cells[`B1`] = { v: 'Fuente desconocida', s: { fontName: 'Mi Fuente Rara', fontSize: 14, bold: true, italic: true, underline: true, color: '#C00000', fill: '#FFF1C2', border: true, align: 'center' } };
cells[`B2`] = { v: 'segoe script', s: { fontName: 'segoe script' } }; // mayúsculas/minúsculas distintas
cells[`B3`] = { v: 5, s: { numberFormat: 'currency', border: 'bt', align: 'right' } };
cells[`B4`] = { v: '0,25', s: { numberFormat: 'percent' } };
cells[`B5`] = { f: '=SUMA(B3;B4)', s: { fontName: 'Consolas', fontSize: 16 } };
cells[`B6`] = { v: '', s: { fill: '#00FF00' } }; // celda vacía con relleno
cells[`B7`] = { v: '00123' }; cells[`B8`] = { v: 'a & <b> "c"' }; cells[`B9`] = { v: true };
cells[`C1`] = { f: '=IF(A1="Arial";"sí";"no")' };
const book = { activeSheetId: 's2', defaultFont: { name: 'Aptos Narrow', size: 11 }, sheets: [
  { id: 's1', name: 'Fuentes', cells, merges: [{ s: { r: 0, c: 1 }, e: { r: 0, c: 3 } }] },
  { id: 's2', name: 'Fuentes', cells: { A1: { v: 'segunda', s: { fontName: 'Tenorite', fontSize: 11 } } }, merges: [] },
] };
const bytes = await writeXlsx(book, { evaluate: (sheet, ref, cell) => evaluateFormula(cell.f, sheet.cells, { current: ref }) });
const back = await readXlsxStyles(bytes);
assert.deepEqual(back.defaultFont, { name: 'Aptos Narrow', size: 11 });
assert.deepEqual(Object.keys(back.sheets), ['Fuentes', 'Fuentes (2)'], 'nombres de hoja únicos');
const st = back.sheets.Fuentes;
// La fuente predeterminada del libro (aquí Aptos Narrow) no se guarda como estilo de celda: se hereda.
ALL.forEach((name, i) => assert.equal(st[`A${i + 1}`]?.fontName, name === back.defaultFont.name ? undefined : name, `fuente ${name} no sobrevivió`));
assert.deepEqual(st.B1, { fontName: 'Mi Fuente Rara', fontSize: 14, bold: true, italic: true, underline: true, color: '#c00000', fill: '#fff1c2', border: true, align: 'center' });
assert.equal(st.B2.fontName, 'Segoe Script');
assert.deepEqual(st.B3, { border: 'tb', align: 'right' });
assert.deepEqual(st.B5, { fontName: 'Consolas', fontSize: 16 });
assert.deepEqual(st.B6, { fill: '#00ff00' });
assert.equal(st.B7, undefined);
assert.equal(back.sheets['Fuentes (2)'].A1.fontName, 'Tenorite');
assert.equal(back.sheets['Fuentes (2)'].A1.fontSize, undefined, 'el tamaño por defecto no se guarda como estilo');

const files = await readZip(bytes);
const sheet1 = await files.text('xl/worksheets/sheet1.xml');
assert.match(sheet1, /<mergeCell ref="B1:D1"\/>/);
assert.match(sheet1, /<c r="B5" s="\d+"><f>SUM\(B3,B4\)<\/f><v>5.25<\/v><\/c>/, 'valor en caché de la fórmula');
assert.match(sheet1, /<c r="B7" t="s">/, 'los códigos con ceros a la izquierda siguen siendo texto');
assert.match(sheet1, /<c r="B9" t="b"><v>1<\/v><\/c>/);
assert.match(await files.text('xl/workbook.xml'), /activeTab="1"/);
assert.match(await files.text('xl/sharedStrings.xml'), /a &amp; &lt;b&gt; &quot;c&quot;/);

assert.equal(await readXlsxStyles(await writeZip([{ name: 'x.txt', data: 'no soy xlsx' }])), null);
console.log(`OK: ${ALL.length} fuentes, ida y vuelta de estilos, ZIP, XML y fórmulas`);

import { preserveXlsx } from './xlsx-preserve.js';
// Preservación del paquete: una edición de celdas no debe borrar recursos OOXML ajenos a la cuadrícula.
const originalZip = await readZip(bytes);
const packageFiles = [];
for (const name of originalZip.names()) packageFiles.push({ name, data: await originalZip.read(name) });
packageFiles.push({ name: 'xl/media/colmena-test.bin', data: new Uint8Array([0, 1, 2, 255]) });
const withAsset = await writeZip(packageFiles);
const changedCells = { ...cells, A1: { ...cells.A1, v: 'valor editado' }, Z30: { v: 'celda nueva' } };
const preserved = await preserveXlsx(withAsset, { sheets: [{ name: 'Fuentes', cells: changedCells }, { name: 'Fuentes (2)', cells: book.sheets[1].cells }], sourceXlsxSnapshot: { Fuentes: cells, 'Fuentes (2)': book.sheets[1].cells } });
const preservedZip = await readZip(preserved);
assert.deepEqual([...await preservedZip.read('xl/media/colmena-test.bin')], [0, 1, 2, 255], 'se conservan recursos binarios originales');
const preservedSheet = await preservedZip.text('xl/worksheets/sheet1.xml');
assert.match(preservedSheet, /valor editado/);
assert.match(preservedSheet, /r="Z30"/);
assert.match(preservedSheet, /r="A2"/, 'las celdas no representadas por el editor se conservan');
