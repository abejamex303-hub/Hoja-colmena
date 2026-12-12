// Lector y escritor ZIP sin dependencias (los .xlsx son archivos ZIP).
// La compresión usa DecompressionStream/CompressionStream, disponibles en Chrome/Android WebView 103+,
// Safari 16.4+, Firefox 113+ y Node 18+. Si no existen, se escribe sin comprimir y se avisa al leer.

const utf8 = new TextEncoder();
const utf8d = new TextDecoder('utf-8');

export const canInflate = () => typeof DecompressionStream === 'function' && typeof Blob === 'function';

let CRC_TABLE = null;
export function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

const toU8 = input => (input instanceof Uint8Array ? input : new Uint8Array(input.buffer ?? input, input.byteOffset ?? 0, input.byteLength));

export async function readZip(input) {
  const u8 = toU8(input);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('No es un archivo ZIP/XLSX válido.');
  const total = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries = new Map();
  for (let i = 0; i < total; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Directorio ZIP dañado.');
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const offset = dv.getUint32(p + 42, true);
    const name = utf8d.decode(u8.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/');
    entries.set(name, { method, compSize, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  const lookup = name => entries.get(name) ?? entries.get(name.replace(/^\//, '')) ?? [...entries].find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
  return {
    names: () => [...entries.keys()],
    has: name => !!lookup(name),
    async read(name) {
      const e = lookup(name);
      if (!e) return null;
      if (dv.getUint32(e.offset, true) !== 0x04034b50) throw new Error('Entrada ZIP dañada.');
      const start = e.offset + 30 + dv.getUint16(e.offset + 26, true) + dv.getUint16(e.offset + 28, true);
      const data = u8.subarray(start, start + e.compSize);
      if (e.method === 0) return data;
      if (e.method !== 8) throw new Error(`Compresión ZIP no admitida (${e.method}).`);
      if (!canInflate()) throw new Error('Este navegador no puede descomprimir archivos XLSX.');
      return pipe(data, new DecompressionStream('deflate-raw'));
    },
    async text(name) {
      const b = await this.read(name);
      return b ? utf8d.decode(b) : null;
    },
  };
}

// files: [{ name, data: Uint8Array | string }]. Devuelve un Uint8Array con el ZIP.
export async function writeZip(files) {
  const canDeflate = typeof CompressionStream === 'function' && typeof Blob === 'function';
  const parts = [], central = [];
  let offset = 0;
  const u16 = n => Uint8Array.of(n & 255, (n >> 8) & 255);
  const u32 = n => Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
  const push = (...chunks) => { for (const c of chunks) { parts.push(c); offset += c.length; } };
  for (const f of files) {
    const name = utf8.encode(f.name);
    const raw = typeof f.data === 'string' ? utf8.encode(f.data) : f.data;
    const crc = crc32(raw);
    let method = 0, body = raw;
    if (canDeflate && raw.length > 100) {
      const packed = await pipe(raw, new CompressionStream('deflate-raw'));
      if (packed.length < raw.length) { method = 8; body = packed; }
    }
    // 0x0800 = nombres en UTF-8. Fecha/hora fijas (1980-01-01) para que la salida sea reproducible.
    const common = [u16(20), u16(0x0800), u16(method), u16(0), u16(0x21), u32(crc), u32(body.length), u32(raw.length), u16(name.length), u16(0)];
    central.push({ common, name, offset });
    push(u32(0x04034b50), ...common, name, body);
  }
  const cdStart = offset;
  for (const c of central) push(u32(0x02014b50), u16(20), ...c.common, u16(0), u16(0), u16(0), u32(0), u32(c.offset), c.name);
  const cdSize = offset - cdStart;
  push(u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length), u32(cdSize), u32(cdStart), u16(0));
  const out = new Uint8Array(offset);
  let p = 0;
  for (const c of parts) { out.set(c, p); p += c.length; }
  return out;
}
