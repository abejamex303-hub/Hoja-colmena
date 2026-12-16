import { readZip, writeZip } from './zip.js';
import { escapeXml, parseXml, children } from './xml.js';
import { normalizeFormulaForExport } from './xlsx-writer.js';

const resolvePath = (base, target) => {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/'); parts.pop();
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
};
const attr = (source, name) => new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(source)?.[1] ?? '';

function serializeCell(ref, cell, originalAttrs = '') {
  const attrs = new Map([...originalAttrs.matchAll(/([\w:.-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
  attrs.set('r', ref);
  attrs.delete('t');
  let body = '';
  if (cell?.f) {
    body = '<f>' + escapeXml(normalizeFormulaForExport(cell.f)) + '</f>';
    if (cell.v !== undefined && cell.v !== null) body += '<v>' + escapeXml(cell.v) + '</v>';
  } else if (typeof cell?.v === 'boolean') {
    attrs.set('t', 'b'); body = '<v>' + (cell.v ? 1 : 0) + '</v>';
  } else if (typeof cell?.v === 'number' && Number.isFinite(cell.v)) {
    body = '<v>' + cell.v + '</v>';
  } else if (cell?.v !== undefined && cell.v !== null && cell.v !== '') {
    attrs.set('t', 'inlineStr');
    body = '<is><t xml:space="preserve">' + escapeXml(cell.v) + '</t></is>';
  }
  const encodedAttrs = [...attrs].map(([key, value]) => ' ' + key + '="' + escapeXml(value) + '"').join('');
  return body ? '<c' + encodedAttrs + '>' + body + '</c>' : '<c' + encodedAttrs + '/>';
}

function sameCell(a,b) { if (!a || !b) return a === b; return a.v === b.v && a.f === b.f && JSON.stringify(a.s || null) === JSON.stringify(b.s || null); }
function patchSheet(xml, sheet, originalCells = {}) {
  const match = /<sheetData\b([^>]*)>([\s\S]*?)<\/sheetData>/.exec(xml);
  if (!match) throw new Error('La hoja no contiene sheetData.');
  const pending = new Map(Object.entries(sheet.cells || {}));
  let body = match[2];

  body = body.replace(/<row\b([^>]*)>([\s\S]*?)<\/row>/g, (whole, rowAttrs, rowBody) => {
    const patched = rowBody.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (oldCell, attrs) => {
      const ref = attr(attrs, 'r');
      if (!ref) return oldCell;
      const current = pending.get(ref);
      const original = originalCells[ref];
      if (current && sameCell(current, original)) { pending.delete(ref); return oldCell; }
      if (!current && original === undefined) return oldCell;
      if (current && JSON.stringify(current.s || null) !== JSON.stringify(original?.s || null)) throw new Error('Se modificó el formato de ' + ref + ', pero todavía no hay un mapeo seguro de estilos XLSX. El original no se sobrescribió.');
      pending.delete(ref);
      return serializeCell(ref, current || {}, attrs);
    });
    return '<row' + rowAttrs + '>' + patched + '</row>';
  });

  const additions = [...pending].filter(([, cell]) =>
    cell && (cell.f || (cell.v !== undefined && cell.v !== null && cell.v !== '') || cell.s)
  );
  if (additions.some(([, cell]) => cell?.s)) throw new Error('No se puede asignar todavía un estilo nuevo a una celda nueva en un XLSX importado. El original permanece intacto.');
  const byRow = new Map();
  for (const [ref, cell] of additions) {
    const row = Number((/\d+$/.exec(ref) || [])[0]);
    const list = byRow.get(row) || [];
    list.push({ ref, cell });
    byRow.set(row, list);
  }
  for (const [row, items] of byRow) {
    const newCells = items.map(item => serializeCell(item.ref, item.cell)).join('');
    const rowPattern = new RegExp('<row\\b([^>]*\\br="' + row + '"[^>]*)>([\\s\\S]*?)<\\/row>');
    const existing = rowPattern.exec(body);
    if (existing) {
      body = body.replace(existing[0], '<row' + existing[1] + existing[2] + newCells + '</row>');
    } else {
      body += '<row r="' + row + '">' + newCells + '</row>';
    }
  }
  return xml.slice(0, match.index) + '<sheetData' + match[1] + '>' + body + '</sheetData>' +
    xml.slice(match.index + match[0].length);
}

export async function preserveXlsx(originalBytes, book) {
  if (book.sourceStructureChanged) throw new Error('Se insertaron o eliminaron filas/columnas. Esta operación estructural todavía no se puede exportar con seguridad sobre el XLSX original. El archivo fuente permanece intacto.');
  const zip = await readZip(originalBytes);
  const workbookXml = await zip.text('xl/workbook.xml');
  const relsXml = await zip.text('xl/_rels/workbook.xml.rels');
  if (!workbookXml || !relsXml) throw new Error('El paquete no es un XLSX compatible.');
  const relationships = {};
  for (const rel of children(parseXml(relsXml), 'Relationship')) {
    relationships[rel.a.Id] = resolvePath('xl/workbook.xml', rel.a.Target);
  }
  const workbook = parseXml(workbookXml);
  const sheetNodes = children(children(workbook, 'sheets')[0], 'sheet');
  const replacements = new Map();
  for (const node of sheetNodes) {
    const path = relationships[node.a.id];
    const model = book.sheets.find(sheet => sheet.name === node.a.name);
    const expectedNames = sheetNodes.map(x => x.a.name);
    if (book.sheets.length !== expectedNames.length || expectedNames.some(name => !book.sheets.some(s => s.name === name))) throw new Error('Se cambió la cantidad o el nombre de las hojas. La exportación estructural se bloquea para no perder contenido del libro original.');
    if (!path || !model) continue;
    const source = await zip.text(path);
    if (source) replacements.set(path, patchSheet(source, model, book.sourceXlsxSnapshot?.[node.a.name] || {}));
  }
  const files = [];
  for (const name of zip.names()) {
    files.push({ name, data: replacements.has(name) ? replacements.get(name) : await zip.read(name) });
  }
  return writeZip(files);
}
