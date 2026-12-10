// Разбор и запись CSV: кавычки, переносы строк внутри кавычек, разделители , ; и табуляция, BOM.

export function detectDelimiter(line) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (const ch of line) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch in counts) counts[ch]++;
  }
  const [best, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return n > 0 ? best : ',';
}

export function parseCsv(input) {
  let text = String(input ?? '');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const delimiter = detectDelimiter(text.split(/\r?\n/).find((line) => line.trim()) ?? '');

  const table = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  let line = 1;
  let rowLine = 1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else {
        cell += ch;
        if (ch === '\n') line++;
      }
      continue;
    }
    if (ch === '"' && cell === '') { inQuotes = true; continue; }
    if (ch === delimiter) { row.push(cell); cell = ''; continue; }
    if (ch === '\r') continue;
    if (ch === '\n') {
      row.push(cell);
      table.push({ cells: row, line: rowLine });
      row = [];
      cell = '';
      line++;
      rowLine = line;
      continue;
    }
    cell += ch;
  }
  if (inQuotes) throw new Error(`Незакрытые кавычки в записи со строки ${rowLine}.`);
  if (cell !== '' || row.length) { row.push(cell); table.push({ cells: row, line: rowLine }); }

  const filled = table.filter((r) => r.cells.some((c) => c.trim() !== ''));
  if (!filled.length) return { header: [], rows: [], delimiter };

  const header = filled[0].cells.map((h) => h.trim());
  const rows = filled.slice(1).map((r, idx) => {
    if (r.cells.length > header.length) throw new Error(`Лишние ячейки в записи со строки ${r.line}.`);
    const o = { __row: idx + 1 };
    header.forEach((h, j) => { o[h] = r.cells[j] ?? ''; });
    o.__line = r.line;
    return o;
  });
  return { header, rows, delimiter };
}

export function toCsv(header, rows, delimiter = ',') {
  const esc = (v) => {
    const s = String(v ?? '');
    return /["\n\r]/.test(s) || s.includes(delimiter) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.map(esc).join(delimiter)];
  for (const r of rows) lines.push(header.map((h) => esc(r[h])).join(delimiter));
  return lines.join('\n') + '\n';
}
