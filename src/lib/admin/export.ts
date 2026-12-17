import "server-only";
import { strToU8, zipSync } from "fflate";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { ORG_TIMEZONE } from "@/lib/monitoring/summary";

export type ColType = "text" | "number" | "hours" | "minutes" | "percent" | "datetime" | "date" | "time";
export type Column = { key: string; label: string; type?: ColType };
export type Cell = string | number | null | undefined;
export type Report = { title: string; subtitle: string; columns: Column[]; rows: Record<string, Cell>[] };

const dtFmt = new Intl.DateTimeFormat("en-GB", { timeZone: ORG_TIMEZONE, dateStyle: "medium", timeStyle: "short" });
const tFmt = new Intl.DateTimeFormat("en-GB", { timeZone: ORG_TIMEZONE, hour: "2-digit", minute: "2-digit" });

/** Human text for a cell (CSV and PDF). Durations are stored in seconds and shown as hours. */
export function cellText(v: Cell, type: ColType = "text"): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") {
    if (type === "hours") return (v / 3600).toFixed(2);
    if (type === "minutes") return String(Math.round(v / 60));
    if (type === "percent") return `${v}%`;
    if (type === "datetime") return dtFmt.format(new Date(v));
    if (type === "time") return tFmt.format(new Date(v));
    return String(v);
  }
  return v;
}
/** Value for Excel: numbers stay numeric (hours as decimals) so they can be summed. */
function cellValue(v: Cell, type: ColType = "text"): string | number {
  if (typeof v === "number") {
    if (type === "hours") return Math.round((v / 3600) * 100) / 100;
    if (type === "minutes") return Math.round(v / 60);
    if (type === "datetime" || type === "time") return cellText(v, type);
    return v;
  }
  return v ?? "";
}
const headerLabel = (c: Column) => c.type === "hours" ? `${c.label} (h)` : c.type === "minutes" ? `${c.label} (min)` : c.label;

// ---------- CSV ----------
// Cells starting with = + - @ are prefixed with ' so spreadsheet apps never evaluate them (CSV injection).
const safe = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
export function toCsv(r: Report) {
  const q = (s: string) => `"${safe(s).replace(/"/g, '""')}"`;
  const lines = [r.columns.map(c => q(headerLabel(c))).join(",")];
  for (const row of r.rows) lines.push(r.columns.map(c => { const v = cellValue(row[c.key], c.type); return typeof v === "number" ? String(v) : q(v); }).join(","));
  return new TextEncoder().encode(`﻿${lines.join("\r\n")}\r\n`);
}

// ---------- XLSX (minimal Office Open XML, one sheet, bold frozen header) ----------
const x = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = (i: number) => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
export function toXlsx(r: Report) {
  const cell = (ref: string, v: string | number, style = 0) => typeof v === "number"
    ? `<c r="${ref}"${style ? ` s="${style}"` : ""}><v>${v}</v></c>`
    : `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${x(safe(v))}</t></is></c>`;
  const rows = [`<row r="1">${r.columns.map((c, i) => cell(`${colName(i)}1`, headerLabel(c), 1)).join("")}</row>`];
  r.rows.forEach((row, ri) => rows.push(`<row r="${ri + 2}">${r.columns.map((c, i) => cell(`${colName(i)}${ri + 2}`, cellValue(row[c.key], c.type))).join("")}</row>`));
  const widths = r.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(48, Math.max(10, headerLabel(c).length + 2, ...r.rows.slice(0, 200).map(row => cellText(row[c.key], c.type).length + 2)))}" customWidth="1"/>`).join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths}</cols><sheetData>${rows.join("")}</sheetData></worksheet>`;
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${x(r.title.slice(0, 31).replace(/[\\/?*[\]:]/g, " "))}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF8"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" fillId="0" borderId="0"/><xf fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`),
    "xl/worksheets/sheet1.xml": strToU8(sheet)
  };
  return zipSync(files, { level: 6 });
}

// ---------- PDF (landscape A4 table, header repeated on each page) ----------
// Standard PDF fonts only cover Latin-1; other characters are replaced so generation never fails.
const latin = (s: string) => s.replace(/[–—]/g, "-").replace(/[→]/g, "->").replace(/[·•]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
export async function toPdf(r: Report) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 842, H = 595, M = 32, size = 7.5, rowH = 14;
  const texts = r.rows.map(row => r.columns.map(c => latin(cellText(row[c.key], c.type))));
  const heads = r.columns.map(c => latin(headerLabel(c)));
  // Column widths ∝ content length (sampled), scaled to the printable width.
  const want = r.columns.map((_, i) => Math.min(160, Math.max(36, bold.widthOfTextAtSize(heads[i], size) + 8, ...texts.slice(0, 300).map(t => font.widthOfTextAtSize(t[i], size) + 8))));
  const scale = (W - 2 * M) / want.reduce((a, b) => a + b, 0);
  const widths = want.map(w => w * Math.min(scale, 1.6));
  const fit = (s: string, w: number, f = font) => { if (f.widthOfTextAtSize(s, size) <= w - 6) return s; let t = s; while (t && f.widthOfTextAtSize(`${t}...`, size) > w - 6) t = t.slice(0, -1); return `${t}...`; };
  const generated = latin(`Generated ${dtFmt.format(new Date())} (${ORG_TIMEZONE})`);

  let page = doc.addPage([W, H]); let y = H - M;
  const header = (first: boolean) => {
    if (first) {
      page.drawText(latin(r.title), { x: M, y: y - 14, size: 15, font: bold, color: rgb(0.06, 0.1, 0.2) });
      page.drawText(latin(r.subtitle), { x: M, y: y - 30, size: 9, font, color: rgb(0.35, 0.4, 0.5) });
      y -= 44;
    }
    page.drawRectangle({ x: M, y: y - rowH + 3, width: widths.reduce((a, b) => a + b, 0), height: rowH, color: rgb(0.91, 0.93, 0.97) });
    let cx = M;
    heads.forEach((h, i) => { page.drawText(fit(h, widths[i], bold), { x: cx + 3, y: y - 7, size, font: bold, color: rgb(0.1, 0.12, 0.2) }); cx += widths[i]; });
    y -= rowH;
  };
  header(true);
  if (!texts.length) page.drawText("No data for the selected filters.", { x: M, y: y - 12, size: 9, font, color: rgb(0.4, 0.4, 0.45) });
  texts.forEach((t, ri) => {
    if (y - rowH < M + 16) { page = doc.addPage([W, H]); y = H - M; header(false); }
    if (ri % 2) page.drawRectangle({ x: M, y: y - rowH + 3, width: widths.reduce((a, b) => a + b, 0), height: rowH, color: rgb(0.97, 0.975, 0.985) });
    let cx = M;
    t.forEach((s, i) => { page.drawText(fit(s, widths[i]), { x: cx + 3, y: y - 7, size, font, color: rgb(0.12, 0.14, 0.2) }); cx += widths[i]; });
    y -= rowH;
  });
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawText(generated, { x: M, y: 16, size: 7, font, color: rgb(0.45, 0.48, 0.55) });
    const label = `Page ${i + 1} of ${pages.length}`;
    p.drawText(label, { x: W - M - font.widthOfTextAtSize(label, 7), y: 16, size: 7, font, color: rgb(0.45, 0.48, 0.55) });
  });
  doc.setTitle(latin(r.title)); doc.setCreator("Work Pulse Analyzer CRM");
  return doc.save();
}

export const EXPORT_TYPES = {
  csv: { mime: "text/csv; charset=utf-8", ext: "csv" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" },
  pdf: { mime: "application/pdf", ext: "pdf" }
} as const;
export type ExportFormat = keyof typeof EXPORT_TYPES;
export async function renderReport(r: Report, format: ExportFormat): Promise<Uint8Array> {
  return format === "csv" ? toCsv(r) : format === "xlsx" ? toXlsx(r) : toPdf(r);
}
