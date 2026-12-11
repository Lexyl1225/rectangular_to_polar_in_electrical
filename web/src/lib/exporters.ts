import type { Report } from './report';
import fontRegularUrl from 'dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf?url';
import fontBoldUrl from 'dejavu-fonts-ttf/ttf/DejaVuSansCondensed-Bold.ttf?url';

function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');

function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportCsv(r: Report) {
  const lines: string[] = [];
  lines.push(csvCell(r.title));
  lines.push(`Generated,${csvCell(new Date().toLocaleString())}`);
  for (const sec of r.sections) {
    lines.push('');
    lines.push(csvCell(sec.heading));
    lines.push('Quantity,Value');
    for (const [k, v] of sec.rows) lines.push(`${csvCell(k)},${csvCell(v)}`);
  }
  if (r.steps.length) {
    lines.push('', 'Step-by-step solution', 'Step,Formula,Substitution,Result,Note');
    r.steps.forEach((s, i) => lines.push([`${i + 1}. ${s.title}`, s.formula ?? '', s.substitution ?? '', s.result ?? '', s.note ?? ''].map(csvCell).join(',')));
  }
  for (const t of r.tables ?? []) {
    lines.push('', csvCell(t.name), t.columns.map(csvCell).join(','));
    for (const row of t.data) lines.push(row.map((x) => (Number.isFinite(x) ? x.toPrecision(8) : '')).join(','));
  }
  // BOM so Excel opens UTF-8 symbols (Ω, ∠, °) correctly
  download(`${slug(r.title)}-${stamp()}.csv`, new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
}

async function fontBase64(url: string): Promise<string> {
  const buf = await (await fetch(url)).arrayBuffer();
  let bin = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Render the report to a paginated A4 PDF. Charts are embedded from their on-screen SVGs. */
export async function exportPdf(r: Report, svgs: { title: string; svg: SVGSVGElement }[] = []) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const [reg, bold] = await Promise.all([fontBase64(fontRegularUrl), fontBase64(fontBoldUrl)]);
  doc.addFileToVFS('DejaVu.ttf', reg);
  doc.addFont('DejaVu.ttf', 'DejaVu', 'normal');
  doc.addFileToVFS('DejaVu-Bold.ttf', bold);
  doc.addFont('DejaVu-Bold.ttf', 'DejaVu', 'bold');

  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 44;
  let y = M;
  const ensure = (h: number) => { if (y + h > H - M) { doc.addPage(); y = M; } };
  const text = (s: string, size: number, style: 'normal' | 'bold' = 'normal', color = 30, indent = 0, font = 'DejaVu') => {
    doc.setFont(font, style);
    doc.setFontSize(size);
    doc.setTextColor(color);
    const lines = doc.splitTextToSize(s, W - 2 * M - indent) as string[];
    for (const ln of lines) { ensure(size * 1.35); doc.text(ln, M + indent, y + size); y += size * 1.35; }
  };

  doc.setFillColor(37, 125, 224);
  doc.rect(0, 0, W, 6, 'F');
  text(r.title, 18, 'bold', 20);
  text(`Electrical Engineering Calculator Suite · ${new Date().toLocaleString()}`, 9, 'normal', 110);
  y += 8;

  for (const sec of r.sections) {
    ensure(40);
    y += 6;
    text(sec.heading, 12, 'bold', 20);
    doc.setDrawColor(210);
    doc.line(M, y + 2, W - M, y + 2);
    y += 6;
    for (const [k, v] of sec.rows) {
      doc.setFont('DejaVu', 'normal');
      doc.setFontSize(9.5);
      const valLines = doc.splitTextToSize(v, (W - 2 * M) * 0.58) as string[];
      const h = valLines.length * 13;
      ensure(h + 2);
      doc.setTextColor(90);
      doc.text(k, M, y + 10);
      doc.setTextColor(20);
      valLines.forEach((ln, i) => doc.text(ln, M + (W - 2 * M) * 0.4, y + 10 + i * 13));
      y += h + 1;
    }
  }

  for (const { title, svg } of svgs) {
    try {
      const png = await svgToPng(svg);
      const iw = W - 2 * M;
      const ih = (iw * png.h) / png.w;
      ensure(ih + 30);
      y += 8;
      text(title, 11, 'bold', 20);
      doc.addImage(png.data, 'JPEG', M, y + 4, iw, ih);
      y += ih + 10;
    } catch {
      /* chart rasterisation is best-effort */
    }
  }

  if (r.steps.length) {
    ensure(40);
    y += 8;
    text('Step-by-step solution', 12, 'bold', 20);
    doc.setDrawColor(210);
    doc.line(M, y + 2, W - M, y + 2);
    y += 8;
    r.steps.forEach((s, i) => {
      ensure(30);
      text(`${i + 1}. ${s.title}`, 10, 'bold', 25);
      if (s.formula) text(s.formula, 9, 'normal', 60, 14, 'DejaVu');
      if (s.substitution) text(s.substitution, 9, 'normal', 60, 14, 'DejaVu');
      if (s.result) text(s.result, 9.5, 'bold', 20, 14);
      if (s.note) text(s.note, 8.5, 'normal', 100, 14);
      y += 4;
    });
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('DejaVu', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(140);
    doc.text(`Page ${p} of ${pages}`, W - M, H - 20, { align: 'right' });
  }
  doc.save(`${slug(r.title)}-${stamp()}.pdf`);
}

/** Serialise an on-screen SVG (with computed colours inlined) to a PNG data URL on a white background. */
async function svgToPng(svg: SVGSVGElement): Promise<{ data: string; w: number; h: number }> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const src = svg.querySelectorAll('*');
  const dst = clone.querySelectorAll('*');
  const props = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-size', 'font-family', 'font-weight', 'text-anchor', 'dominant-baseline', 'fill-opacity', 'stroke-opacity'];
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    const d = dst[i] as SVGElement;
    props.forEach((p) => d.style.setProperty(p, cs.getPropertyValue(p)));
    // Force print-friendly ink on text
    if (el.tagName === 'text' || el.tagName === 'tspan') d.style.setProperty('fill', '#222');
  });
  const box = svg.getBoundingClientRect();
  const w = Math.max(1, Math.round(box.width));
  const h = Math.max(1, Math.round(box.height));
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));
  clone.querySelectorAll('[data-noexport]').forEach((n) => n.remove());
  const xml = new XMLSerializer().serializeToString(clone);
  const img = new Image();
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('svg')); img.src = url; });
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(url);
  return { data: canvas.toDataURL('image/jpeg', 0.88), w, h };
}

export function exportJson(name: string, data: unknown) {
  download(`${slug(name)}-${stamp()}.json`, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
}
