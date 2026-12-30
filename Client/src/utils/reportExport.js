import { jsPDF } from 'jspdf';

const safeFileName = value => String(value || 'business-report')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'business-report';

const csvValue = value => {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[\s]*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
};

export function downloadCsv(fileName, columns, rows) {
  const header = columns.map(column => csvValue(column.label)).join(',');
  const body = rows.map(row => columns.map(column => csvValue(
    typeof column.value === 'function' ? column.value(row) : row[column.key]
  )).join(','));
  const csv = '\uFEFF' + [header, ...body].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeFileName(fileName) + '.csv';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function clipText(doc, value, maxWidth) {
  let text = String(value ?? '');
  if (doc.getTextWidth(text) <= maxWidth) return text;
  while (text.length > 2 && doc.getTextWidth(text + '...') > maxWidth) text = text.slice(0, -1);
  return text + '...';
}

export function downloadPdf(fileName, title, subtitle, columns, rows, summaryLines = []) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 10;
  const usableWidth = pageWidth - margin * 2;
  const cellWidth = usableWidth / Math.max(columns.length, 1);
  const rowHeight = 7;
  let y = 10;

  const drawHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(21, 37, 59);
    doc.text(title, margin, y + 5);
    y += 8;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(90, 102, 118);
    doc.text(subtitle || '', margin, y + 2);
    y += 6;
    if (summaryLines.length) {
      doc.setFontSize(8);
      summaryLines.slice(0, 2).forEach(line => {
        doc.text(String(line), margin, y + 2);
        y += 4;
      });
    }
    y += 2;
    drawTableHeader();
  };

  const drawTableHeader = () => {
    doc.setFillColor(238, 242, 247);
    doc.rect(margin, y, usableWidth, rowHeight, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(columns.length > 8 ? 6.2 : 7.2);
    doc.setTextColor(51, 65, 85);
    columns.forEach((column, index) => {
      const text = clipText(doc, column.label, cellWidth - 2);
      doc.text(text, margin + index * cellWidth + 1, y + 4.7);
    });
    y += rowHeight;
  };

  drawHeader();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(columns.length > 8 ? 6.2 : 7);
  doc.setTextColor(45, 55, 72);
  rows.forEach((row, rowIndex) => {
    if (y + rowHeight > pageHeight - margin) {
      doc.addPage('a4', 'landscape');
      y = 10;
      drawHeader();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(columns.length > 8 ? 6.2 : 7);
      doc.setTextColor(45, 55, 72);
    }
    if (rowIndex % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, usableWidth, rowHeight, 'F');
    }
    columns.forEach((column, index) => {
      const raw = typeof column.value === 'function' ? column.value(row) : row[column.key];
      const text = clipText(doc, raw === null || raw === undefined ? '' : raw, cellWidth - 2);
      doc.text(text, margin + index * cellWidth + 1, y + 4.7);
    });
    y += rowHeight;
  });
  doc.setFontSize(7);
  doc.setTextColor(120, 130, 145);
  doc.text('Generated from SK Packaging ERP · ' + new Date().toLocaleString('en-IN'), margin, pageHeight - 5);
  doc.save(safeFileName(fileName) + '.pdf');
}
