/**
 * Lightweight, RFC-4180-safe client-side CSV export helper with formula-injection neutralization.
 */
const NUMERIC_LITERAL_RE = /^[+-]?\d+(?:\.\d+)?$/;

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const escapeCell = (value: string | number | boolean | null | undefined): string => {
    if (value === null || value === undefined) return "";
    let str = String(value);
    if (
      typeof value === "string" &&
      str.length > 0 &&
      (str[0] === "=" ||
        str[0] === "@" ||
        str[0] === "\t" ||
        str[0] === "\r" ||
        ((str[0] === "+" || str[0] === "-") && !NUMERIC_LITERAL_RE.test(str)))
    ) {
      str = `'${str}`;
    }
    if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(","),
    ...rows.map((row) => row.map(escapeCell).join(",")),
  ];

  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
