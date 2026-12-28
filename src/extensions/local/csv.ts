/** 极简 CSV 导出（带 BOM，Excel 直接打开不乱码） */

export type CsvValue = string | number | boolean | null | undefined;

/** 电子表格公式注入防护：字符串以 = + - @ 或制表符/回车开头时前置单引号（数字不加，避免 -5 变成 '-5） */
const FORMULA_LEAD = /^[=+\-@\t\r]/;

export function csvCell(value: CsvValue): string {
  let raw = value === null || value === undefined ? "" : String(value);
  if (typeof value === "string" && FORMULA_LEAD.test(raw)) raw = "'" + raw;
  return /[",\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}

export function toCsv(rows: CsvValue[][]): string {
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function downloadText(filename: string, text: string, mime = "text/csv;charset=utf-8"): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 1000);
}
