// /lib/generateScopeOfWork.ts

import { jsPDF } from "jspdf";
import { readFileSync } from 'fs';
import { join } from 'path';
import { formatAUD } from "./format/money";
import { applyBrandFonts, drawWrappedLeftHeader, PDF_COLOURS } from "./pdf/brandPdf";
import { SCOPE_TEXT_SECTIONS } from "./scopes/scopeForm";
import { formatScopeMonth } from "./scopes/scopeListHelpers";
import { formatDateLong } from "./format/date";
import { SCOPE_CHANGES_TEXT, SCOPE_TERMS_TEXT, scopeDocFacts } from "./scopes/scopeDocument";

export interface ScopeOfWorkData {
  client_name: string;
  contact_name: string;
  contact_email: string;
  scope_date: string;
  scope_version: number;
  project_name: string;
  project_status: string;
  project_overview: string;
  deliverables: string;
  tasks_steps: string;
  timelines: string;
  responsibilities: string;
  requirements: string;
  assumptions: string;
  exclusions: string;
  cost: Array<{
    expense_category: string;
    description: string;
    cost: number;
  }>;
  payment_terms_and_conditions: string;
  billing_schedule?: Array<{
    month: string;
    cost: number;
  }>;
  /** Reference printed on every page. */
  scope_id?: string | null;
  scope_type?: string | null;
  bill_shape?: string | null;
  valued_at_cents?: number | string | null;
  valued_at?: number | string | null;
  /** Made from unsaved form data: every page says "Draft, not for signature". */
  draft?: boolean;
}


// Helper to fetch the logo and convert it to a format jspdf can use
// Works in both browser and Node.js environments
const getImageBase64 = async (url: string) => {
    try {
        // Check if we're in a browser environment
        if (typeof window !== 'undefined') {
            // Browser environment: use fetch
            const response = await fetch(url);
            const buffer = await response.arrayBuffer();
            let binary = '';
            const bytes = new Uint8Array(buffer);
            bytes.forEach((b) => binary += String.fromCharCode(b));
            return window.btoa(binary);
        } else {
            // Node.js environment: read from filesystem
            const logoPath = join(process.cwd(), 'public', url.replace(/^\//, ''));
            const imageBuffer = readFileSync(logoPath);
            return imageBuffer.toString('base64');
        }
    } catch (error) {
        console.error("Error loading image for PDF:", error);
        return null;
    }
};

export async function generateScopeOfWork(scopeData: ScopeOfWorkData): Promise<Blob> {
  const logoBase64 = await getImageBase64('/brand/logo-full-colour.png');

  const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
  await applyBrandFonts(doc);

  const margin = { top: 25, left: 20, right: 20, bottom: 20 };
  const pageW = doc.internal.pageSize.getWidth() - margin.left - margin.right;
  const pageH = doc.internal.pageSize.getHeight();
  const lineHeight = 5;
  let y = margin.top;
  let sectionNo = 0;

  const facts = scopeDocFacts(scopeData);
  const reference = String(scopeData.scope_id ?? "").trim();
  const version = scopeData.scope_version ?? 1;

  const addLogo = () => {
    if (!logoBase64) return;
    const logoWidth = 45;
    const logoHeight = logoWidth * 148 / 1000;
    doc.addImage(logoBase64, 'PNG', doc.internal.pageSize.getWidth() - margin.right - logoWidth, margin.top - 15, logoWidth, logoHeight);
  };

  const checkNewPage = (needed = 20) => {
    if (y > pageH - margin.bottom - needed) {
      doc.addPage();
      y = margin.top;
      addLogo();
    }
  };

  const setBody = () => {
    doc.setFont("PlusJakartaSans", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...PDF_COLOURS.body);
  };

  // Layout A: numbered sections, a forest dot with the number beside the heading.
  const heading = (text: string, needed = 32) => {
    checkNewPage(needed);
    sectionNo += 1;
    doc.setFillColor(...PDF_COLOURS.forest);
    doc.circle(margin.left + 2.5, y - 1.2, 2.5, 'F');
    doc.setFont("PlusJakartaSans", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...PDF_COLOURS.white);
    doc.text(String(sectionNo), margin.left + 2.5, y, { align: 'center' });
    doc.setFontSize(10.5);
    doc.setTextColor(...PDF_COLOURS.ink);
    doc.text(text, margin.left + 7.5, y);
    y += lineHeight * 1.4;
    setBody();
  };

  const paragraph = (text: string) => {
    (doc.splitTextToSize(text, pageW) as string[]).forEach((line) => {
      checkNewPage();
      doc.text(line, margin.left, y);
      y += lineHeight;
    });
    y += lineHeight * 0.8;
  };

  // A table header row on sand.
  const tableHeader = (cells: Array<{ text: string; x: number; align?: 'right' }>) => {
    checkNewPage(25);
    doc.setFillColor(...PDF_COLOURS.sand);
    doc.rect(margin.left, y - 4.2, pageW, 6.5, 'F');
    doc.setFont("PlusJakartaSans", "bold");
    doc.setTextColor(...PDF_COLOURS.ink);
    cells.forEach((c) => doc.text(c.text, c.x, y, c.align ? { align: c.align } : undefined));
    y += lineHeight * 1.3;
    setBody();
  };

  const rule = (colour: readonly [number, number, number] = PDF_COLOURS.line) => {
    doc.setDrawColor(...colour);
    doc.line(margin.left, y - 3.5, margin.left + pageW, y - 3.5);
  };

  // At most `max` wrapped lines; the last is shortened with an ellipsis if more text remains.
  const fitLines = (text: string, width: number, max: number): string[] => {
    const lines = doc.splitTextToSize(text, width) as string[];
    if (lines.length <= max) return lines;
    let last = lines[max - 1];
    while (last.length > 1 && doc.getTextWidth(`${last}…`) > width) last = last.slice(0, -1);
    return [...lines.slice(0, max - 1), `${last.trimEnd()}…`];
  };

  // A lime pill with ink text (lime is never text on white).
  const pill = (text: string, x: number, top: number) => {
    doc.setFont("PlusJakartaSans", "bold");
    doc.setFontSize(8.5);
    const w = doc.getTextWidth(text) + 8;
    doc.setFillColor(...PDF_COLOURS.lime);
    doc.roundedRect(x, top, w, 6, 3, 3, 'F');
    doc.setTextColor(...PDF_COLOURS.ink);
    doc.text(text, x + 4, top + 4.1);
    setBody();
  };

  addLogo();

  // Title block
  doc.setFont("PlusJakartaSans", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_COLOURS.muted);
  doc.text(["Scope of work", reference, `Version ${version}`].filter(Boolean).join(" · "), margin.left, y);
  y += lineHeight * 1.6;
  doc.setFont("PlusJakartaSans", "extrabold");
  doc.setFontSize(18);
  doc.setTextColor(...PDF_COLOURS.ink);
  (doc.splitTextToSize(scopeData.project_name || "", pageW) as string[]).forEach((line) => {
    doc.text(line, margin.left, y);
    y += lineHeight * 1.5;
  });
  setBody();
  if (scopeData.draft) {
    doc.setFont("PlusJakartaSans", "bold");
    doc.text("Draft, not for signature", margin.left, y);
    setBody();
    y += lineHeight;
  }
  if (facts.valuedAtText) {
    pill(facts.valuedAtText, margin.left, y - 3);
    y += lineHeight * 1.6;
  }

  // At a glance (Q202: layout B's box on layout A), sand card, three columns by two rows.
  const contact = [scopeData.contact_name, scopeData.contact_email].filter(Boolean);
  const cells: Array<[string, string, string]> = [
    ["Client", scopeData.client_name || "", ""],
    ["Runs", facts.runs ?? (facts.complimentary ? "Not billed" : "To be set"), facts.runsNote ?? ""],
    ["Fees", facts.complimentary ? "No charge" : formatAUD(facts.fees), facts.feesNote],
    ["Client contact", String(contact[0] ?? ""), String(contact[1] ?? "")],
    ["Type", facts.typeLabel ?? "Scope of work", "Assembled Media"],
    ["Issued", scopeData.scope_date ? formatDateLong(scopeData.scope_date) : "", ""],
  ];
  const boxTop = y;
  const boxH = 42;
  const colW3 = (pageW - 12) / 3;
  doc.setFillColor(...PDF_COLOURS.sand);
  doc.roundedRect(margin.left, boxTop, pageW, boxH, 4, 4, 'F');
  cells.forEach(([label, value, note], i) => {
    const x = margin.left + 6 + (i % 3) * colW3;
    const top = boxTop + 7 + Math.floor(i / 3) * 18;
    doc.setFontSize(7.5);
    doc.setFont("PlusJakartaSans", "normal");
    doc.setTextColor(...PDF_COLOURS.muted);
    doc.text(label, x, top);
    doc.setFontSize(9);
    doc.setFont("PlusJakartaSans", "bold");
    doc.setTextColor(...PDF_COLOURS.ink);
    // Up to two lines each: a long client name or run ("January 2027 to December 2027") wraps, never cut.
    const valueLines = fitLines(value, colW3 - 4, 2);
    valueLines.forEach((line, n) => doc.text(line, x, top + 4.5 + n * 3.8));
    if (note) {
      doc.setFontSize(7.5);
      doc.setFont("PlusJakartaSans", "normal");
      doc.setTextColor(...PDF_COLOURS.muted);
      doc.text(fitLines(note, colW3 - 4, 1)[0] ?? "", x, top + 4.5 + valueLines.length * 3.8 + 0.4);
    }
  });
  setBody();
  y = boxTop + boxH + lineHeight * 2;

  // Text sections: empty ones are left out rather than printed as "N/A".
  for (const { key, label } of SCOPE_TEXT_SECTIONS) {
    const text = String(scopeData[key] ?? "").trim();
    if (!text) continue;
    heading(label);
    paragraph(text);
  }

  // Fees
  heading("Fees", facts.valuedAtText ? 45 : 35);
  if (facts.valuedAtText) {
    pill(facts.valuedAtText, margin.left, y - 3.5);
    y += lineHeight * 1.6;
  }
  const descX = margin.left + 50;
  tableHeader([
    { text: "Fee", x: margin.left + 2 },
    { text: "Description", x: descX },
    { text: "Amount", x: margin.left + pageW - 2, align: 'right' },
  ]);
  let totalCost = 0;
  const costRows = Array.isArray(scopeData.cost) ? scopeData.cost : [];
  if (costRows.length > 0) {
    costRows.forEach((item) => {
      checkNewPage();
      const costValue = typeof item.cost === 'number' ? item.cost : parseFloat(String(item.cost)) || 0;
      totalCost += costValue;
      const categoryLines = doc.splitTextToSize(item.expense_category || "", 45) as string[];
      const descLines = doc.splitTextToSize(item.description || "", 80) as string[];
      const maxLines = Math.max(categoryLines.length, descLines.length, 1);
      for (let i = 0; i < maxLines; i++) {
        if (i > 0) checkNewPage();
        doc.text(categoryLines[i] || "", margin.left + 2, y);
        doc.text(descLines[i] || "", descX, y);
        if (i === 0) doc.text(facts.complimentary ? "Included" : formatAUD(costValue), margin.left + pageW - 2, y, { align: 'right' });
        y += lineHeight;
      }
      y += 1.5;
      rule();
    });
  } else {
    doc.text("No fee lines", margin.left + 2, y);
    y += lineHeight;
  }
  checkNewPage(lineHeight * 2);
  y += 1;
  doc.setFont("PlusJakartaSans", "bold");
  doc.setTextColor(...PDF_COLOURS.ink);
  doc.text("Total fees (ex GST)", margin.left + 2, y);
  // A complimentary scope never bills, whatever its fee lines hold.
  doc.text(facts.complimentary ? "No charge" : formatAUD(totalCost), margin.left + pageW - 2, y, { align: 'right' });
  setBody();
  y += lineHeight * 2.2;

  // Billing schedule
  const billingRows = Array.isArray(scopeData.billing_schedule) ? scopeData.billing_schedule : [];
  if (billingRows.length > 0 && !facts.complimentary) {
    heading("Billing schedule", 35);
    tableHeader([
      { text: "Invoice month", x: margin.left + 2 },
      { text: "Amount (ex GST)", x: margin.left + pageW - 2, align: 'right' },
    ]);
    let scheduled = 0;
    billingRows.forEach((item) => {
      checkNewPage();
      const costValue = typeof item.cost === 'number' ? item.cost : parseFloat(String(item.cost)) || 0;
      scheduled += costValue;
      doc.text(formatScopeMonth(item.month), margin.left + 2, y);
      doc.text(formatAUD(costValue), margin.left + pageW - 2, y, { align: 'right' });
      y += lineHeight + 1.5;
      rule();
    });
    // Keep the total with the reference note, not alone at the top of a page.
    checkNewPage(lineHeight * 4);
    y += 1;
    doc.setFont("PlusJakartaSans", "bold");
    doc.setTextColor(...PDF_COLOURS.ink);
    doc.text("Total", margin.left + 2, y);
    doc.text(formatAUD(scheduled), margin.left + pageW - 2, y, { align: 'right' });
    setBody();
    y += lineHeight * 1.4;
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLOURS.muted);
    doc.text(`${reference ? `Invoices quote reference ${reference}. ` : ""}GST is added at the current rate.`, margin.left, y);
    setBody();
    y += lineHeight * 2;
  }

  const paymentTerms = String(scopeData.payment_terms_and_conditions ?? "").trim();
  if (paymentTerms) {
    heading("Payment terms");
    paragraph(paymentTerms);
  }

  heading("Changes to this scope");
  paragraph(SCOPE_CHANGES_TEXT);

  // Q209: the scope sits under the services agreement.
  heading("Terms");
  paragraph(SCOPE_TERMS_TEXT);

  // Sign-off: the client and the Assembled Media account lead both sign (Q209).
  heading("Sign-off", 70);
  const colW = (pageW - 6) / 2;
  doc.setFont("PlusJakartaSans", "bold");
  const clientTitle = fitLines(`For ${scopeData.client_name}`, colW - 10, 2);
  const agencyTitle = fitLines("For Assembled Media (account lead)", colW - 10, 2);
  const titleRows = Math.max(clientTitle.length, agencyTitle.length);
  const cardH = 47 + titleRows * lineHeight;
  const signatureBlock = (titleLines: string[], x: number, top: number) => {
    doc.setFillColor(...PDF_COLOURS.sand);
    doc.roundedRect(x, top - 5, colW, cardH, 4, 4, 'F');
    let yy = top + 1;
    doc.setFont("PlusJakartaSans", "bold");
    doc.setTextColor(...PDF_COLOURS.ink);
    titleLines.forEach((line, n) => doc.text(line, x + 5, yy + n * lineHeight));
    yy += titleRows * lineHeight;
    setBody();
    ['Signature', 'Name and position', 'Date'].forEach((label) => {
      yy += lineHeight * 1.6;
      doc.setDrawColor(...PDF_COLOURS.context);
      doc.line(x + 5, yy, x + colW - 5, yy);
      doc.setFontSize(7.5);
      doc.setTextColor(...PDF_COLOURS.muted);
      doc.text(label, x + 5, yy + 3.5);
      setBody();
      yy += 3.5;
    });
    return top + cardH;
  };
  const top = y;
  y = Math.max(
    signatureBlock(clientTitle, margin.left, top),
    signatureBlock(agencyTitle, margin.left + colW + 6, top),
  );

  // Footer on every page: client, reference, version and page number.
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(...PDF_COLOURS.line);
    doc.line(margin.left, pageH - 14, margin.left + pageW, pageH - 14);
    doc.setFont("PlusJakartaSans", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLOURS.muted);
    // The draft marker and version always show; the client and reference shorten to fit.
    const tail = [`Version ${version}`, scopeData.draft ? "Draft, not for signature" : ""].filter(Boolean).join(" · ");
    const headWidth = pageW - 25 - doc.getTextWidth(` · ${tail}`);
    const head = fitLines([scopeData.client_name, reference ? `Scope of work ${reference}` : scopeData.project_name].filter(Boolean).join(" · "), headWidth, 1)[0] ?? "";
    doc.text([head, tail].filter(Boolean).join(" · "), margin.left, pageH - 10);
    doc.text(`Page ${i} of ${pageCount}`, margin.left + pageW, pageH - 10, { align: 'right' });
    doc.setTextColor(...PDF_COLOURS.ink);
  }

  return doc.output('blob');
}
