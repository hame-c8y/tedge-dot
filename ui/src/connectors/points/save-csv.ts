/**
 * Downloads a CSV text as `name`. It starts with a byte order mark, so that a spreadsheet reads
 * a unit such as °C as it is; the list parser drops it.
 */
export function saveCsv(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
