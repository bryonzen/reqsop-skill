import zlib from 'node:zlib';

/**
 * 轻量读取 ZIP / XLSX（零外部依赖，仅支持常见 STORE / DEFLATE 压缩）
 * 说明：用于 UI 自测下载导出文件后校验内容；复杂加密/宏文件不在此支持范围。
 */
function findEocd(buf) {
  const min = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

export function readZipEntries(buf) {
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('不是有效的 ZIP/XLSX 文件（未找到 EOCD）');
  const total = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < total; i++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.slice(offset + 46, offset + 46 + nameLen).toString('utf8');
    entries.set(name, { method, compressedSize, localOffset });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export function readZipFile(buf, entry) {
  if (!entry) return null;
  const o = entry.localOffset;
  if (o + 30 > buf.length || buf.readUInt32LE(o) !== 0x04034b50) throw new Error('ZIP local header 异常');
  const nameLen = buf.readUInt16LE(o + 26);
  const extraLen = buf.readUInt16LE(o + 28);
  const start = o + 30 + nameLen + extraLen;
  const data = buf.slice(start, start + entry.compressedSize);
  if (entry.method === 0) return data;
  if (entry.method === 8) return zlib.inflateRawSync(data);
  throw new Error(`不支持的 ZIP 压缩方式: ${entry.method}`);
}

function decodeXml(s) {
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
}

function colIndex(cellRef) {
  const m = /^([A-Z]+)/i.exec(String(cellRef || ''));
  if (!m) return 0;
  let n = 0;
  for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function parseSharedStrings(xml) {
  const out = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xml))) {
    const texts = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tm;
    while ((tm = tRe.exec(m[1]))) texts.push(decodeXml(tm[1]));
    out.push(texts.join(''));
  }
  return out;
}

function parseSheet(xml, shared) {
  const rows = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(xml))) {
    const arr = [];
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cm;
    while ((cm = cellRe.exec(rm[1]))) {
      const attrs = cm[1] || '';
      const ref = (/\br="([^"]+)"/.exec(attrs) || [])[1] || '';
      const type = (/\bt="([^"]+)"/.exec(attrs) || [])[1] || '';
      let value = '';
      if (type === 'inlineStr') {
        const t = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(cm[2]);
        value = t ? decodeXml(t[1]) : '';
      } else {
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cm[2]);
        const raw = v ? decodeXml(v[1]) : '';
        if (type === 's') value = shared[Number(raw)] !== undefined ? shared[Number(raw)] : '';
        else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
        else value = raw;
      }
      const idx = ref ? colIndex(ref) : arr.length;
      arr[idx] = value == null ? '' : String(value);
    }
    rows.push(Array.from({ length: arr.length }, (_, i) => arr[i] === undefined ? '' : arr[i]));
  }
  return rows;
}

export function parseXlsxBuffer(buf) {
  const entries = readZipEntries(buf);
  const shared = entries.has('xl/sharedStrings.xml')
    ? parseSharedStrings(readZipFile(buf, entries.get('xl/sharedStrings.xml')).toString('utf8'))
    : [];
  const sheetNames = Array.from(entries.keys()).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n))
    .sort((a, b) => {
      const na = Number((/sheet(\d+)/i.exec(a) || [])[1] || 0);
      const nb = Number((/sheet(\d+)/i.exec(b) || [])[1] || 0);
      return na - nb;
    });
  if (!sheetNames.length) throw new Error('XLSX 中未找到工作表（xl/worksheets/sheet*.xml）');
  const sheets = sheetNames.map((name, idx) => {
    const xml = readZipFile(buf, entries.get(name)).toString('utf8');
    return { name: `sheet${idx + 1}`, rows: parseSheet(xml, shared) };
  });
  return { sheets, rows: sheets[0]?.rows || [] };
}

export function parseCsvText(text, delimiter = ',') {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cur += '"'; i++; } else inQuotes = false;
      } else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delimiter) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else cur += ch;
  }
  if (cur !== '' || row.length) {
    row.push(cur);
    if (row.some((c) => c !== '')) rows.push(row);
  }
  return rows;
}
