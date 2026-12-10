/** French spreadsheet CSV: a BOM so accents open correctly, « ; » between columns, CRLF lines. */
export function toCsv(lines: string[][]): string {
  return '\uFEFF' + lines.map((cells) => cells.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

function csvCell(value: string): string {
  // A text starting like a formula would run in the spreadsheet (amounts never start so)
  if (/^[=+@\t\r]/.test(value)) value = `'${value}`;
  return /[;"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
