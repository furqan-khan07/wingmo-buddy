/**
 * Pre-dates the hackathon: ported unchanged from the Wingmo check-up (wingmo.app).
 *
 * A small CSV reader for bank exports. Handles quoted fields, commas and
 * newlines inside quotes, doubled quotes, \r\n line endings, a byte-order mark,
 * and semicolon- or tab-separated files. Blank lines are dropped.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const delimiter = sniffDelimiter(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      pushRow(rows, row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  pushRow(rows, row);
  return rows;
}

function pushRow(rows: string[][], row: string[]) {
  const cleaned = row.map((c) => c.trim());
  if (cleaned.some((c) => c !== "")) rows.push(cleaned);
}

/** Pick whichever of , ; or tab appears most in the first few lines. */
function sniffDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 10).join("\n");
  const counts = [",", ";", "\t"].map((d) => [d, sample.split(d).length - 1] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}
