// Utilidades XML mínimas, sin dependencias y sin DOMParser (funcionan igual en navegador y Node).

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function decodeXml(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(code); } catch { return ''; }
    }
    return ENTITIES[e.toLowerCase()];
  });
}

// Escapa texto/atributos y elimina caracteres de control no permitidos por XML 1.0.
export function escapeXml(s) {
  return String(s ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const quote = '(?:"[^"]*"|\'[^\']*\')';
const TOKEN = new RegExp(
  `<!--[\\s\\S]*?-->|<\\?[\\s\\S]*?\\?>|<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|<!DOCTYPE[^>]*>|<(/?)([^\\s/>]+)((?:\\s+[^\\s=/>]+\\s*=\\s*${quote})*)\\s*(/?)>|([^<]+)`,
  'gi',
);
const ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

export function parseAttrs(src) {
  const out = {};
  for (const m of String(src).matchAll(ATTR)) {
    const key = m[1].replace(/^.*:/, '');
    if (m[1] === 'xmlns' || m[1].startsWith('xmlns:')) continue;
    out[key] = decodeXml(m[2] ?? m[3] ?? '');
  }
  return out;
}

// Devuelve el elemento raíz: { n: nombre local, a: atributos, c: hijos, t: texto }.
export function parseXml(xml) {
  const root = { n: '#root', a: {}, c: [], t: '' };
  const stack = [root];
  for (const m of String(xml).matchAll(TOKEN)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) { top.t += m[1]; continue; }
    if (m[6] !== undefined) { top.t += decodeXml(m[6]); continue; }
    if (m[3] === undefined) continue; // comentario, PI o doctype
    const name = m[3].replace(/^.*:/, '');
    if (m[2] === '/') { if (stack.length > 1) stack.pop(); continue; }
    const node = { n: name, a: parseAttrs(m[4] || ''), c: [], t: '' };
    top.c.push(node);
    if (m[5] !== '/') stack.push(node);
  }
  return root.c[0] || root;
}

export const child = (node, name) => node?.c.find(x => x.n === name);
export const children = (node, name) => (node?.c || []).filter(x => x.n === name);
