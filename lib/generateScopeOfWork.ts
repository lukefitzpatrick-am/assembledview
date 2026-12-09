// /lib/generateScopeOfWork.ts

import { jsPDF } from "jspdf";
import { readFileSync } from 'fs';
import { join } from 'path';
import { formatAUD } from "./format/money";
import { applyBrandFonts, drawWrappedLeftHeader, PDF_COLOURS } from "./pdf/brandPdf";
import { SCOPE_TEXT_SECTIONS } from "./scopes/scopeForm";
import { formatScopeMonth } from "./scopes/scopeListHelpers";
import { formatDateLong } from "./format/date";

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

  const heading = (text: string) => {
    checkNewPage();
    doc.setFont("PlusJakartaSans", "bold");
    doc.setFontSize(10);
    doc.text(text, margin.left, y);
    y += lineHeight * 1.5;
    doc.setFont("PlusJakartaSans", "normal");
    doc.setFontSize(9);
  };

  const paragraph = (text: string) => {
    (doc.splitTextToSize(text, pageW) as string[]).forEach((line) => {
      checkNewPage();
      doc.text(line, margin.left, y);
      y += lineHeight;
    });
    y += lineHeight;
  };

  const reference = String(scopeData.scope_id ?? "").trim();

  addLogo();

  // Title block
  doc.setFont("PlusJakartaSans", "extrabold");
  doc.setFontSize(16);
  doc.text("Scope of work", margin.left, y);
  y += lineHeight * 1.6;
  doc.setFontSize(11);
  (doc.splitTextToSize(scopeData.project_name || "", pageW) as string[]).forEach((line) => {
    doc.text(line, margin.left, y);
    y += lineHeight * 1.2;
  });
  y += lineHeight * 0.5;

  doc.setFont("PlusJakartaSans", "normal");
  doc.setFontSize(9);
  if (scopeData.draft) {
    doc.setFont("PlusJakartaSans", "bold");
    doc.text("Draft, not for signature", margin.left, y);
    doc.setFont("PlusJakartaSans", "normal");
    y += lineHeight;
  }
  [
    `Prepared for: ${scopeData.client_name}`,
    [scopeData.contact_name, scopeData.contact_email].filter(Boolean).length
      ? `Contact: ${[scopeData.contact_name, scopeData.contact_email].filter(Boolean).join(", ")}`
      : "",
    `Date: ${formatDateLong(scopeData.scope_date)}`,
    reference ? `Reference: ${reference}` : "",
    `Version: ${scopeData.scope_version ?? 1}`,
  ].filter(Boolean).forEach((line) => {
    doc.text(line, margin.left, y);
    y += lineHeight;
  });
  y += lineHeight;

  // Text sections: empty ones are left out rather than printed as "N/A".
  for (const { key, label } of SCOPE_TEXT_SECTIONS) {
    const text = String(scopeData[key] ?? "").trim();
    if (!text) continue;
    heading(label);
    paragraph(text);
  }
  y += lineHeight;

  // Cost table
  heading("Fees");
  doc.setFont("PlusJakartaSans", "bold");
  const expenseHeaderExtra = drawWrappedLeftHeader(doc, "Category", margin.left, y, pageW, lineHeight);
  doc.text("Description", margin.left + 50, y);
  doc.text("Amount (ex GST)", margin.left + pageW, y, { align: 'right' });
  y += 2 + expenseHeaderExtra;
  doc.setDrawColor(...PDF_COLOURS.line);
  doc.line(margin.left, y, margin.left + pageW, y);
  y += lineHeight;

  doc.setFont("PlusJakartaSans", "normal");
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
        doc.text(categoryLines[i] || "", margin.left, y);
        doc.text(descLines[i] || "", margin.left + 50, y);
        if (i === 0) doc.text(formatAUD(costValue), margin.left + pageW, y, { align: 'right' });
        y += lineHeight;
      }
    });
  } else {
    doc.text("No fee lines", margin.left, y);
    y += lineHeight;
  }

  y += lineHeight;
  checkNewPage();
  doc.setDrawColor(...PDF_COLOURS.ink);
  doc.line(margin.left, y, margin.left + pageW, y);
  y += lineHeight;
  doc.setFont("PlusJakartaSans", "bold");
  doc.text("Total (ex GST)", margin.left + (pageW / 2), y, { align: 'right' });
  doc.text(formatAUD(totalCost), margin.left + pageW, y, { align: 'right' });
  y += lineHeight * 2;

  // Billing schedule
  const billingRows = Array.isArray(scopeData.billing_schedule) ? scopeData.billing_schedule : [];
  if (billingRows.length > 0) {
    heading("Billing schedule");
    doc.setFont("PlusJakartaSans", "bold");
    const monthHeaderExtra = drawWrappedLeftHeader(doc, "Month", margin.left, y, pageW, lineHeight);
    doc.text("Amount (ex GST)", margin.left + pageW, y, { align: 'right' });
    y += 2 + monthHeaderExtra;
    doc.setDrawColor(...PDF_COLOURS.line);
    doc.line(margin.left, y, margin.left + pageW, y);
    y += lineHeight;
    doc.setFont("PlusJakartaSans", "normal");
    billingRows.forEach((item) => {
      checkNewPage();
      const costValue = typeof item.cost === 'number' ? item.cost : parseFloat(String(item.cost)) || 0;
      doc.text(formatScopeMonth(item.month), margin.left, y);
      doc.text(formatAUD(costValue), margin.left + pageW, y, { align: 'right' });
      y += lineHeight;
    });
    y += lineHeight;
  }

  const paymentTerms = String(scopeData.payment_terms_and_conditions ?? "").trim();
  if (paymentTerms) {
    heading("Payment terms and conditions");
    paragraph(paymentTerms);
  }

  // Acceptance: the client and the Assembled Media account lead both sign (Q209).
  checkNewPage(75);
  heading("Acceptance");
  const colW = (pageW - 10) / 2;
  const signatureBlock = (title: string, x: number, top: number) => {
    let yy = top;
    doc.setFont("PlusJakartaSans", "bold");
    (doc.splitTextToSize(title, colW) as string[]).forEach((line) => {
      doc.text(line, x, yy);
      yy += lineHeight;
    });
    doc.setFont("PlusJakartaSans", "normal");
    yy += lineHeight;
    ['Name', 'Position', 'Signature', 'Date'].forEach((label) => {
      doc.text(label, x, yy);
      doc.setDrawColor(...PDF_COLOURS.line);
      doc.line(x + 20, yy, x + colW, yy);
      yy += lineHeight * 2;
    });
    return yy;
  };
  const top = y;
  y = Math.max(
    signatureBlock(`For ${scopeData.client_name}`, margin.left, top),
    signatureBlock("For Assembled Media (account lead)", margin.left + colW + 10, top),
  );

  // Footer on every page: reference, version and page number.
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont("PlusJakartaSans", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLOURS.muted);
    const left = [reference || scopeData.project_name, `Version ${scopeData.scope_version ?? 1}`, scopeData.draft ? "Draft, not for signature" : ""]
      .filter(Boolean)
      .join(" · ");
    doc.text(left, margin.left, pageH - 10);
    doc.text(`Page ${i} of ${pageCount}`, margin.left + pageW, pageH - 10, { align: 'right' });
    doc.setTextColor(...PDF_COLOURS.ink);
  }

  return doc.output('blob');
}
