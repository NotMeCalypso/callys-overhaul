/* Turns markdown, CSV, spreadsheet cells or plain numbered text into table rows. */
const NUMBER = /^(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?$/;
const value = s => s === "00" ? 100 : Number(s);
const range = cell => {
  const m = String(cell).trim().match(NUMBER);
  return m ? [value(m[1]), value(m[2] ?? m[1])] : null;
};

export function splitCsv(text, delimiter) {
  const rows = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], row = rows.at(-1);
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { row[row.length - 1] += '"'; i++; }
      else if (c === '"') quoted = false;
      else row[row.length - 1] += c;
    } else if (c === '"' && row.at(-1) === "") quoted = true;
    else if (c === delimiter) row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  return rows.filter(r => r.some(cell => cell.trim()));
}

/* Rows of cells: a first column of numbers or ranges becomes the roll range. */
export function fromCells(rows) {
  let data = rows.map(r => r.map(c => String(c ?? "").trim())).filter(r => r.some(Boolean));
  const numbered = data.filter(r => range(r[0])).length > data.length / 2;
  if (numbered && data.length && !range(data[0][0])) data = data.slice(1); // header row
  return data.map(r => numbered ? { range: range(r[0]), text: r.slice(1).filter(Boolean).join(" — ") } : { range: null, text: r.filter(Boolean).join(" — ") });
}

export function fromText(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const piped = lines.filter(l => l.startsWith("|"));
  if (piped.length > 1) {
    let rows = piped.map(l => l.replace(/^\||\|$/g, "").split("|").map(c => c.trim()));
    if (rows[1]?.every(c => /^:?-+:?$/.test(c))) rows = rows.slice(2); // markdown header and divider
    return fromCells(rows);
  }
  const numbered = /^(?:[-*+]\s+)?(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?(?:[.):|\t]\s*|\s+)(.+)$/;
  if (lines.filter(l => numbered.test(l)).length >= 2) {
    const rows = [];
    for (const line of lines) {
      const m = line.match(numbered);
      if (m) rows.push({ range: [value(m[1]), value(m[2] ?? m[1])], text: m[3] });
      else if (rows.length) rows.at(-1).text += ` ${line}`; // a wrapped line
    }
    return rows;
  }
  return lines.filter(l => !l.startsWith("#")).map(l => ({ range: null, text: l.replace(/^(?:[-*+]|\d+\.)\s+/, "") }));
}

export const toLines = rows => rows.map(r => r.range ? `${r.range[0]}${r.range[1] !== r.range[0] ? `-${r.range[1]}` : ""} | ${r.text}` : r.text).join("\n");

/* The preview box: "3-5 | text" or just "text", one result per line. */
export function fromPreview(text) {
  let next = 1;
  return text.split("\n").map(l => l.trim()).filter(Boolean).map(line => {
    const m = line.match(/^(\d{1,3}(?:\s*-\s*\d{1,3})?)\s*\|\s*(.*)$/);
    const row = m ? { range: range(m[1]), text: m[2] } : { range: [next, next], text: line };
    next = row.range[1] + 1;
    return row;
  });
}

export function formulaFor(rows) {
  const ends = rows.flatMap(r => r.range ?? []);
  const d66 = ends.length && ends.every(n => /^[1-6][1-6]$/.test(String(n)));
  return d66 ? "1d6*10+1d6" : `1d${ends.length ? Math.max(...ends) : rows.length}`;
}

/* First worksheet of an .xlsx file, read with the browser's own unzip. */
export async function readXlsx(buffer) {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer), files = {};
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("Not an .xlsx file");
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const size = view.getUint32(at + 20, true), nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files[name] = { method: view.getUint16(at + 10, true), data: bytes.subarray(start, start + size) };
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  const xml = async name => {
    const file = files[name];
    if (!file) return null;
    const blob = new Blob([file.data]);
    const text = await new Response(file.method ? blob.stream().pipeThrough(new DecompressionStream("deflate-raw")) : blob.stream()).text();
    return new DOMParser().parseFromString(text, "application/xml");
  };
  const all = (node, tag) => [...node.getElementsByTagName(tag)];
  const shared = all(await xml("xl/sharedStrings.xml") ?? document.createElement("x"), "si").map(si => all(si, "t").map(x => x.textContent).join(""));
  const sheet = await xml(Object.keys(files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0]);
  return all(sheet, "row").map(row => {
    const cells = [];
    for (const c of all(row, "c")) {
      const column = [...(c.getAttribute("r") ?? "A").replace(/\d/g, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const raw = all(c, "v")[0]?.textContent;
      cells[column] = c.getAttribute("t") === "s" ? shared[Number(raw)] : c.getAttribute("t") === "inlineStr" ? c.textContent : raw ?? "";
    }
    return Array.from(cells, v => v ?? "");
  });
}
