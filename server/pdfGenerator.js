/**
 * AgriGuardian Private Limited — Official A4 PDF Generation Engine (PDFKit)
 * Produces consistent, company-branded A4 Portrait & Landscape PDFs directly from DB records
 * and immutable rendered snapshots. Supports long text wrapping, multi-item pagination,
 * genuine company logos, corporate seals, and authorized signature assets.
 */

const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const COLORS = {
  primary: '#0d5c3a',
  primaryLight: '#eef7f2',
  navy: '#1e3a8a',
  gold: '#b8860b',
  text: '#111827',
  muted: '#4b5563',
  border: '#cbd5e1',
  rowAlt: '#f8fafc',
  danger: '#b91c1c',
  white: '#ffffff'
};

function formatINR(val) {
  const num = Number(val) || 0;
  return 'Rs. ' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function resolveImageBuffer(assetRef) {
  if (!assetRef || typeof assetRef !== 'string') return null;
  const trimmed = assetRef.trim();
  if (!trimmed) return null;

  // Handle uploaded base64 data URI
  if (trimmed.startsWith('data:image/')) {
    const idx = trimmed.indexOf('base64,');
    if (idx !== -1) {
      try {
        return Buffer.from(trimmed.slice(idx + 7), 'base64');
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  // Handle local public asset safely (prevent directory traversal)
  const safeName = path.basename(trimmed);
  const fullPath = path.join(PUBLIC_DIR, safeName);
  if (fs.existsSync(fullPath)) {
    try {
      return fs.readFileSync(fullPath);
    } catch (_) {
      return null;
    }
  }
  return null;
}

function drawSafeImage(doc, assetRef, x, y, opts) {
  const buf = resolveImageBuffer(assetRef);
  if (!buf) return false;
  try {
    doc.image(buf, x, y, opts);
    return true;
  } catch (_) {
    return false;
  }
}

function resolveBrandContext(snapshot, fallbackCompany, fallbackSignatory, includeBanking) {
  const co = snapshot?.company || fallbackCompany || {};
  const bank = includeBanking ? (snapshot?.banking || fallbackCompany || null) : null;
  const sig = snapshot?.signatory || fallbackSignatory || {
    full_name: 'SAIVIGNESH R V',
    designation: 'Founder & CEO',
    signature_asset: 'sig-saivignesh.png'
  };
  const sig2 = snapshot?.secondary_signatory || {
    full_name: 'HARIPRIYA S',
    designation: 'Director & CFO',
    signature_asset: 'sig-haripriya.png'
  };

  return {
    company_name: co.company_name || 'AgriGuardian Private Limited',
    brand_tagline: co.brand_tagline || "A Farmer's Product — Agricultural Robotics & Operations",
    company_logo: co.company_logo || 'logo-shield.png',
    cin: co.cin || co.udyam_reg || 'U01639TN2026PTC194498',
    gstin: co.gstin || '',
    pan: co.pan || '',
    address: co.registered_office || 'Jeppiaar Institute, Kunnam, Sriperumbudur, Kanchipuram - 631604, Tamil Nadu',
    email: co.primary_email || 'agriguardians@gmail.com',
    phone: co.primary_phone || '+91 8072078836',
    website: co.website || 'https://agriguardian.in',
    banking: bank ? {
      bank_name: bank.bank_name || 'Union Bank of India',
      bank_account_holder: bank.bank_account_holder || co.company_name || 'AgriGuardian Private Limited',
      bank_acc: bank.bank_acc || bank.bank_acc_masked || '',
      bank_ifsc: bank.bank_ifsc || 'UBIN0912786',
      bank_branch: bank.bank_branch || 'Chennai Perambur Branch',
      bank_account_type: bank.bank_account_type || 'Current Account',
      bank_upi_id: bank.bank_upi_id || ''
    } : null,
    signatory: sig,
    secondary_signatory: sig2,
    template: snapshot?.template || null
  };
}

function drawPortraitLetterhead(doc, ctx, docLabel) {
  const pageW = doc.page.width;
  const margin = 42;
  const contentW = pageW - margin * 2;

  // Top green accent bar
  doc.rect(0, 0, pageW, 8).fill(COLORS.primary);
  doc.rect(0, 8, pageW, 2.5).fill(COLORS.gold);

  const topY = 22;
  const logoDrawn = drawSafeImage(doc, ctx.company_logo, margin, topY, { fit: [48, 48] });
  const textX = logoDrawn ? margin + 56 : margin;

  doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(14)
    .text(String(ctx.company_name).toUpperCase(), textX, topY + 2, { width: 270 });

  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
    .text(`CIN: ${ctx.cin}${ctx.gstin ? `  |  GSTIN: ${ctx.gstin}` : ''}${ctx.pan ? `  |  PAN: ${ctx.pan}` : ''}`, textX, topY + 20, { width: 270 });

  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
    .text(ctx.brand_tagline, textX, topY + 32, { width: 270 });

  // Right contact block
  doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(10)
    .text(docLabel, pageW - margin - 205, topY + 1, { width: 205, align: 'right' });
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.3)
    .text(ctx.address, pageW - margin - 205, topY + 15, { width: 205, align: 'right', lineGap: 1.5 });
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.3)
    .text(`Ph: ${ctx.phone}  |  ${ctx.email}`, pageW - margin - 205, topY + 42, { width: 205, align: 'right' });

  const dividerY = topY + 58;
  doc.moveTo(margin, dividerY).lineTo(margin + contentW, dividerY).lineWidth(1.2).strokeColor(COLORS.primary).stroke();
  return dividerY + 10;
}

function drawPortraitFooter(doc, ctx, docRef) {
  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const margin = 42;
  const footerY = pageH - 30;
  const prevBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;

  doc.moveTo(margin, footerY - 6).lineTo(pageW - margin, footerY - 6).lineWidth(0.5).strokeColor(COLORS.border).stroke();
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7)
    .text(
      `${ctx.company_name}  •  CIN: ${ctx.cin}  •  ${ctx.email}  •  Ref: ${docRef || '-'}`,
      margin, footerY,
      { width: pageW - margin * 2, align: 'center', lineBreak: false }
    );
  doc.page.margins.bottom = prevBottom;
}

function ensureSpace(doc, ctx, docLabel, docRef, neededHeight) {
  const bottomLimit = doc.page.height - 52;
  if (doc.y + neededHeight > bottomLimit) {
    drawPortraitFooter(doc, ctx, docRef);
    doc.addPage({ size: 'A4', margin: 42 });
    const nextY = drawPortraitLetterhead(doc, ctx, docLabel);
    doc.y = nextY;
    return true;
  }
  return false;
}

function drawSignatureRow(doc, ctx, docLabel, docRef, opts = {}) {
  const margin = 42;
  const contentW = doc.page.width - margin * 2;
  ensureSpace(doc, ctx, docLabel, docRef, 108);

  const y = Math.max(doc.y + 14, 120);
  const sig = ctx.signatory;

  if (opts.acceptanceLeft) {
    // Left: Client / Candidate Acceptance
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7.5)
      .text(opts.leftHeading || 'ACCEPTED BY:', margin, y, { width: 170 });
    doc.moveTo(margin, y + 48).lineTo(margin + 150, y + 48).lineWidth(0.6).dash(3, { space: 2 }).strokeColor(COLORS.muted).stroke().undash();
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(8.5)
      .text(opts.leftName || 'Authorized Representative', margin, y + 53, { width: 175 });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
      .text(opts.leftSub || 'Signature & Date', margin, y + 65, { width: 175 });

    // Center: Corporate Seal
    drawSafeImage(doc, 'logo-seal.png', margin + contentW / 2 - 32, y + 4, { fit: [64, 64] });

    // Right: Authorized Signatory
    const rightX = margin + contentW - 185;
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7.5)
      .text(`FOR ${String(ctx.company_name).toUpperCase()}:`, rightX, y, { width: 185, align: 'right' });
    drawSafeImage(doc, sig.signature_asset, rightX + 65, y + 12, { fit: [120, 34] });
    doc.moveTo(rightX + 25, y + 48).lineTo(rightX + 185, y + 48).lineWidth(0.6).dash(3, { space: 2 }).strokeColor(COLORS.muted).stroke().undash();
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(8.5)
      .text(sig.full_name || 'SAIVIGNESH R V', rightX, y + 53, { width: 185, align: 'right' });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
      .text(sig.designation || 'Founder & CEO', rightX, y + 65, { width: 185, align: 'right' });
  } else {
    // Left: Authorized Signatory
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7.5)
      .text(`FOR ${String(ctx.company_name).toUpperCase()}:`, margin, y, { width: 200 });
    drawSafeImage(doc, sig.signature_asset, margin, y + 12, { fit: [125, 34] });
    doc.moveTo(margin, y + 48).lineTo(margin + 165, y + 48).lineWidth(0.6).dash(3, { space: 2 }).strokeColor(COLORS.muted).stroke().undash();
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(8.5)
      .text(sig.full_name || 'SAIVIGNESH R V', margin, y + 53, { width: 185 });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
      .text(sig.designation || 'Founder & CEO', margin, y + 65, { width: 185 });

    // Center: Seal
    drawSafeImage(doc, 'logo-seal.png', margin + contentW / 2 - 32, y + 4, { fit: [64, 64] });

    // Right: Verification Contact or Candidate Acceptance
    const rightX = margin + contentW - 185;
    if (opts.candidateRight) {
      doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7.5)
        .text('CANDIDATE ACCEPTANCE:', rightX, y, { width: 185, align: 'right' });
      doc.moveTo(rightX + 35, y + 48).lineTo(rightX + 185, y + 48).lineWidth(0.6).dash(3, { space: 2 }).strokeColor(COLORS.muted).stroke().undash();
      doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(8.5)
        .text(opts.candidateRight, rightX, y + 53, { width: 185, align: 'right' });
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
        .text('Signature & Date', rightX, y + 65, { width: 185, align: 'right' });
    } else {
      doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7.5)
        .text('VERIFICATION DESK:', rightX, y + 14, { width: 185, align: 'right' });
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
        .text(`${ctx.email}\n${ctx.phone}\nCIN: ${ctx.cin}`, rightX, y + 26, { width: 185, align: 'right', lineGap: 2 });
    }
  }

  doc.y = y + 82;
}

// ---------------------------------------------------------------------------
// 1. LANDSCAPE COMPLETION CERTIFICATE (A4 LANDSCAPE 841.89 x 595.28 pt)
// ---------------------------------------------------------------------------
function renderCertificatePdf(doc, record, ctx) {
  const w = doc.page.width;
  const h = doc.page.height;

  // Double ornate borders (Green outer, Gold inner)
  doc.rect(20, 20, w - 40, h - 40).lineWidth(3).strokeColor(COLORS.primary).stroke();
  doc.rect(28, 28, w - 56, h - 56).lineWidth(1.5).strokeColor(COLORS.gold).stroke();

  // Top header row
  drawSafeImage(doc, ctx.company_logo, 52, 46, { fit: [54, 54] });
  doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(17)
    .text(String(ctx.company_name).toUpperCase(), 116, 52, { width: 420 });
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8.5)
    .text(`CIN: ${ctx.cin}  •  ${ctx.address}`, 116, 74, { width: 430 });

  // MSME Box on right
  doc.rect(w - 220, 46, 168, 50).lineWidth(1).strokeColor(COLORS.navy).stroke();
  doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(7.5)
    .text('GOVERNMENT OF INDIA', w - 216, 52, { width: 160, align: 'center' });
  doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(14)
    .text('MSME', w - 216, 63, { width: 160, align: 'center' });
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(6)
    .text('MINISTRY OF MICRO, SMALL & MEDIUM ENTERPRISES', w - 216, 81, { width: 160, align: 'center' });

  // Center Title & Recipient
  doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(28)
    .text('Certificate of Completion', 50, 128, { width: w - 100, align: 'center' });
  doc.fillColor(COLORS.gold).font('Helvetica-Bold').fontSize(10)
    .text('THIS IS PROUDLY PRESENTED TO', 50, 166, { width: w - 100, align: 'center', characterSpacing: 2 });

  doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(24)
    .text(record.recipient_name || 'Candidate Name', 50, 192, { width: w - 100, align: 'center' });

  doc.moveTo(w / 2 - 140, 224).lineTo(w / 2 + 140, 224).lineWidth(1.2).strokeColor(COLORS.gold).stroke();

  if (record.recipient_sub) {
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(11)
      .text(record.recipient_sub, 60, 234, { width: w - 120, align: 'center' });
  }

  let meta = {};
  try { meta = typeof record.meta_json === 'string' ? JSON.parse(record.meta_json) : (record.meta_json || {}); } catch (_) {}

  const narrative = record.body && record.body.trim()
    ? record.body.trim()
    : `has successfully completed an intensive technical internship in ${meta.designation || meta.domain || 'Applied Robotics & Machine Learning'} at ${ctx.company_name} from ${meta.start_date || 'Start Date'} to ${meta.end_date || 'End Date'}. Throughout this tenure, the candidate demonstrated exceptional diligence, professional integrity, and technical capability.`;

  doc.fillColor(COLORS.text).font('Helvetica').fontSize(11.5)
    .text(narrative, 82, 266, { width: w - 164, align: 'center', lineGap: 5 });

  // Bottom Dual Signatures + Center Seal
  const sigY = h - 148;
  const sig1 = ctx.signatory;
  const sig2 = ctx.secondary_signatory;

  // Left Signatory
  drawSafeImage(doc, sig1.signature_asset, 95, sigY, { fit: [130, 42] });
  doc.moveTo(75, sigY + 48).lineTo(255, sigY + 48).lineWidth(0.8).strokeColor(COLORS.muted).stroke();
  doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(10)
    .text(sig1.full_name || 'SAIVIGNESH R V', 75, sigY + 54, { width: 180, align: 'center' });
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8.5)
    .text(sig1.designation || 'Founder & CEO', 75, sigY + 68, { width: 180, align: 'center' });

  // Center Seal & Serial
  drawSafeImage(doc, 'logo-seal.png', w / 2 - 36, sigY - 8, { fit: [72, 72] });
  doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(8.5)
    .text(record.doc_no || 'AG-CERT-2026-0001', w / 2 - 90, sigY + 68, { width: 180, align: 'center' });
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
    .text(`Issued: ${record.issue_date || ''}`, w / 2 - 90, sigY + 80, { width: 180, align: 'center' });

  // Right Signatory
  drawSafeImage(doc, sig2.signature_asset, w - 225, sigY, { fit: [130, 42] });
  doc.moveTo(w - 255, sigY + 48).lineTo(w - 75, sigY + 48).lineWidth(0.8).strokeColor(COLORS.muted).stroke();
  doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(10)
    .text(sig2.full_name || 'HARIPRIYA S', w - 255, sigY + 54, { width: 180, align: 'center' });
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8.5)
    .text(sig2.designation || 'Director & CFO', w - 255, sigY + 68, { width: 180, align: 'center' });
}

// ---------------------------------------------------------------------------
// 2. OFFICIAL HR / CORPORATE LETTER PDF (Offer, Intern Offer, Experience, etc.)
// ---------------------------------------------------------------------------
function renderOfficialLetterPdf(doc, record, ctx) {
  const margin = 42;
  const contentW = doc.page.width - margin * 2;
  const docLabel = String(record.doc_type || 'OFFICIAL LETTER').toUpperCase();
  const docRef = record.doc_no || 'AG-DOC';

  let y = drawPortraitLetterhead(doc, ctx, docLabel);

  // Meta bar
  doc.rect(margin, y, contentW, 22).fill(COLORS.primaryLight);
  doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(8.5)
    .text(`REF: ${docRef}`, margin + 8, y + 6, { width: 250 });
  doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(8.5)
    .text(`DATE OF ISSUE: ${record.issue_date || ''}`, margin + contentW - 210, y + 6, { width: 202, align: 'right' });
  y += 32;

  let meta = {};
  try { meta = typeof record.meta_json === 'string' ? JSON.parse(record.meta_json) : (record.meta_json || {}); } catch (_) {}

  // Recipient block
  doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(8).text('TO:', margin, y);
  y += 12;
  doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(11.5)
    .text(record.recipient_name || 'Recipient', margin, y, { width: contentW });
  y = doc.y + 2;
  if (record.recipient_sub) {
    doc.fillColor(COLORS.text).font('Helvetica').fontSize(9)
      .text(record.recipient_sub, margin, y, { width: contentW });
    y = doc.y + 2;
  }
  if (meta.designation || meta.department) {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8.5)
      .text(`Designation: ${meta.designation || '-'}   |   Department: ${meta.department || '-'}`, margin, y, { width: contentW });
    y = doc.y + 4;
  }

  // Subject bar
  y += 6;
  const subjText = `SUBJECT: ${record.subject || docLabel}`;
  const subjH = Math.max(22, doc.heightOfString(subjText, { width: contentW - 16, fontSize: 9 }) + 10);
  doc.rect(margin, y, contentW, subjH).fill(COLORS.primary);
  doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(9)
    .text(subjText, margin + 8, y + 6, { width: contentW - 16 });
  y += subjH + 14;
  doc.y = y;

  // Body paragraphs (handles long multi-paragraph text with clean page breaks)
  const paragraphs = String(record.body || '').split(/\n\n+/).map(p => p.trim()).filter(Boolean);
  for (const para of paragraphs) {
    const estH = doc.heightOfString(para, { width: contentW, lineGap: 3 }) + 10;
    ensureSpace(doc, ctx, docLabel, docRef, Math.min(estH, 80));
    const isHeading = /^\d+\.\s/.test(para) && para.length < 90 && !para.includes('\n');
    if (isHeading) {
      doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(9.5)
        .text(para, margin, doc.y, { width: contentW, lineGap: 2 });
      doc.y += 4;
    } else {
      doc.fillColor(COLORS.text).font('Helvetica').fontSize(9.3)
        .text(para, margin, doc.y, { width: contentW, lineGap: 3, align: 'justify' });
      doc.y += 8;
    }
  }

  const isOffer = docLabel.includes('OFFER') && !docLabel.includes('INTERN');
  drawSignatureRow(doc, ctx, docLabel, docRef, {
    candidateRight: isOffer ? record.recipient_name : null
  });

  if (isOffer) {
    ensureSpace(doc, ctx, docLabel, docRef, 52);
    const boxY = doc.y + 4;
    doc.rect(margin, boxY, contentW, 42).lineWidth(0.7).strokeColor(COLORS.primary).fillAndStroke(COLORS.primaryLight, COLORS.primary);
    doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(8)
      .text('ACKNOWLEDGEMENT & ACCEPTANCE:', margin + 8, boxY + 6, { width: contentW - 16 });
    doc.fillColor(COLORS.text).font('Helvetica').fontSize(7.8)
      .text(
        `I, ${record.recipient_name}, acknowledge receipt of this employment offer from ${ctx.company_name} and confirm unconditional acceptance of all terms and joining date (${meta.start_date || 'as agreed'}).`,
        margin + 8, boxY + 18, { width: contentW - 16 }
      );
  }

  drawPortraitFooter(doc, ctx, docRef);
}

// ---------------------------------------------------------------------------
// 3. QUOTATION / INVOICE PDF (Dynamic Line Items, Exact Decimals, Banking)
// ---------------------------------------------------------------------------
function renderBillingPdf(doc, record, kind, ctx) {
  const margin = 42;
  const contentW = doc.page.width - margin * 2;
  const isInvoice = kind === 'invoice';
  const docNo = isInvoice ? record.invoice_no : record.quote_no;
  const docLabel = isInvoice
    ? 'TAX / COMMERCIAL INVOICE'
    : (record.category === 'Farmer' ? 'AGRITECH QUOTATION' : 'COMMERCIAL QUOTATION');

  let y = drawPortraitLetterhead(doc, ctx, docLabel);

  // Two-column Client & Document Metadata box
  const leftW = Math.floor(contentW * 0.54);
  const rightW = contentW - leftW - 10;
  const clientName = record.customer_name || 'Valued Client';
  const clientAddr = record.billing_address || 'Tamil Nadu, India';
  const clientContact = [record.client_email, record.client_phone, record.contact_details].filter(Boolean).join(' | ');
  const leftTextH = doc.heightOfString(`${clientName}\n${clientAddr}\n${clientContact}`, { width: leftW - 14, fontSize: 8.5 });
  const metaBoxH = Math.max(66, leftTextH + 28);

  doc.rect(margin, y, leftW, metaBoxH).lineWidth(0.7).strokeColor(COLORS.border).stroke();
  doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(7.5)
    .text(isInvoice ? 'BILL TO (CLIENT):' : 'PREPARED FOR (CLIENT):', margin + 8, y + 6, { width: leftW - 16 });
  doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(9.5)
    .text(clientName, margin + 8, y + 17, { width: leftW - 16 });
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8)
    .text(clientAddr, margin + 8, doc.y + 2, { width: leftW - 16 });
  if (clientContact) {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
      .text(clientContact, margin + 8, doc.y + 2, { width: leftW - 16 });
  }

  const rightX = margin + leftW + 10;
  doc.rect(rightX, y, rightW, metaBoxH).lineWidth(0.7).strokeColor(COLORS.border).fillAndStroke(COLORS.rowAlt, COLORS.border);
  doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(9)
    .text(`${isInvoice ? 'Invoice' : 'Quotation'} No: ${docNo}`, rightX + 8, y + 7, { width: rightW - 16 });
  doc.fillColor(COLORS.text).font('Helvetica').fontSize(8)
    .text(`Date: ${isInvoice ? record.invoice_date : record.quote_date}`, rightX + 8, y + 21, { width: rightW - 16 });
  doc.text(`${isInvoice ? 'Due Date' : 'Valid Until'}: ${isInvoice ? record.due_date : record.valid_until}`, rightX + 8, y + 33, { width: rightW - 16 });
  doc.text(`Category: ${record.category || record.customer_category || 'General'}   |   Status: ${record.status}`, rightX + 8, y + 45, { width: rightW - 16 });
  if (isInvoice && record.quotation_ref) {
    doc.fillColor(COLORS.muted).fontSize(7.5).text(`Quotation Ref: ${record.quotation_ref}`, rightX + 8, y + 56, { width: rightW - 16 });
  }

  y += metaBoxH + 10;

  if (!isInvoice && record.project_title) {
    doc.rect(margin, y, contentW, 20).fill(COLORS.primary);
    doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(8.8)
      .text(String(record.project_title).toUpperCase(), margin + 8, y + 5, { width: contentW - 16, align: 'center' });
    y += 28;
  }

  // Line Items Table
  let items = [];
  try {
    items = Array.isArray(record.line_items)
      ? record.line_items
      : JSON.parse(record.line_items_json || '[]');
  } catch (_) { items = []; }

  const cols = [
    { label: '#', x: margin, w: 22, align: 'center' },
    { label: 'Description / Item', x: margin + 22, w: 196, align: 'left' },
    { label: 'Qty', x: margin + 218, w: 42, align: 'right' },
    { label: 'Unit', x: margin + 260, w: 46, align: 'center' },
    { label: 'Unit Price', x: margin + 306, w: 66, align: 'right' },
    { label: 'Disc.', x: margin + 372, w: 46, align: 'right' },
    { label: 'Tax %', x: margin + 418, w: 36, align: 'right' },
    { label: 'Line Total', x: margin + 454, w: contentW - 454, align: 'right' }
  ];

  const drawTableHeader = (startY) => {
    doc.rect(margin, startY, contentW, 20).fill(COLORS.navy);
    doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(7.5);
    for (const c of cols) {
      doc.text(c.label, c.x + 3, startY + 6, { width: c.w - 6, align: c.align });
    }
    return startY + 20;
  };

  doc.y = drawTableHeader(y);

  items.forEach((it, idx) => {
    const desc = it.description || it.grade || 'Service / Product';
    const qty = Number(it.qty ?? it.strength ?? 1);
    const unit = it.unit || (record.category === 'School' ? 'Student' : 'Unit');
    const rate = Number(it.unit_price ?? it.fee ?? 0);
    const disc = Number(it.discount ?? 0);
    const taxRate = Number(it.tax_rate ?? 0);
    const total = Number(it.line_total ?? it.total ?? (qty * rate - disc));

    const rowH = Math.max(18, doc.heightOfString(desc, { width: cols[1].w - 6, fontSize: 8 }) + 8);
    if (ensureSpace(doc, ctx, docLabel, docNo, rowH + 24)) {
      doc.y = drawTableHeader(doc.y);
    }

    const ry = doc.y;
    if (idx % 2 === 1) {
      doc.rect(margin, ry, contentW, rowH).fill(COLORS.rowAlt);
    }
    doc.rect(margin, ry, contentW, rowH).lineWidth(0.4).strokeColor(COLORS.border).stroke();

    doc.fillColor(COLORS.text).font('Helvetica').fontSize(7.8);
    doc.text(String(idx + 1), cols[0].x + 2, ry + 5, { width: cols[0].w - 4, align: 'center' });
    doc.font('Helvetica-Bold').text(desc, cols[1].x + 3, ry + 5, { width: cols[1].w - 6 });
    doc.font('Helvetica').text(String(qty), cols[2].x + 3, ry + 5, { width: cols[2].w - 6, align: 'right' });
    doc.text(unit, cols[3].x + 3, ry + 5, { width: cols[3].w - 6, align: 'center' });
    doc.text(rate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), cols[4].x + 3, ry + 5, { width: cols[4].w - 6, align: 'right' });
    doc.text(disc.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), cols[5].x + 3, ry + 5, { width: cols[5].w - 6, align: 'right' });
    doc.text(`${taxRate}%`, cols[6].x + 3, ry + 5, { width: cols[6].w - 6, align: 'right' });
    doc.font('Helvetica-Bold').text(total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), cols[7].x + 3, ry + 5, { width: cols[7].w - 6, align: 'right' });
    doc.y = ry + rowH;
  });

  // Totals Summary Box (Right aligned) + Banking & Terms (Left aligned)
  ensureSpace(doc, ctx, docLabel, docNo, 145);
  const sumY = doc.y + 10;
  const bankBoxW = Math.floor(contentW * 0.56);
  const totalsX = margin + bankBoxW + 10;
  const totalsW = contentW - bankBoxW - 10;

  // Left: Banking Details (Financial docs ONLY) + Terms
  const bank = ctx.banking || {};
  const terms = record.commercial_terms || record.payment_terms || record.notes || ctx.template?.terms_and_conditions || 'Payment due as per agreed terms.';
  const leftInfoH = 104;
  doc.rect(margin, sumY, bankBoxW, leftInfoH).lineWidth(0.7).strokeColor(COLORS.border).stroke();
  doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(7.8)
    .text('AUTHORIZED BANK & REMITTANCE DETAILS', margin + 8, sumY + 6, { width: bankBoxW - 16 });
  doc.fillColor(COLORS.text).font('Helvetica').fontSize(7.5)
    .text(
      `Account Holder: ${bank.bank_account_holder || ctx.company_name}\nBank: ${bank.bank_name || ''} (${bank.bank_account_type || 'Current'})\nA/C No: ${bank.bank_acc || ''}   |   IFSC: ${bank.bank_ifsc || ''}\nBranch: ${bank.bank_branch || ''}${bank.bank_upi_id ? `   |   UPI: ${bank.bank_upi_id}` : ''}`,
      margin + 8, sumY + 18, { width: bankBoxW - 16, lineGap: 1.5 }
    );
  doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(7.3)
    .text('TERMS & NOTES:', margin + 8, sumY + 64, { width: bankBoxW - 16 });
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7)
    .text(String(terms).slice(0, 220), margin + 8, sumY + 74, { width: bankBoxW - 16, lineGap: 1 });

  // Right: Exact Decimal Financial Summary
  const summaryRows = [
    ['Subtotal', formatINR(record.subtotal)],
    ['Total Discount', `- ${formatINR(record.discount || 0)}`],
    ['Taxable Amount', formatINR(record.taxable_amount || Math.max(0, (record.subtotal || 0) - (record.discount || 0)))],
    ['Applicable Tax (GST)', formatINR(record.tax_amount || 0)],
    ['Additional Charges', formatINR(record.additional_charges || 0)]
  ];
  let sy = sumY;
  for (const [lbl, val] of summaryRows) {
    doc.rect(totalsX, sy, totalsW, 15).lineWidth(0.4).strokeColor(COLORS.border).stroke();
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.6).text(lbl, totalsX + 6, sy + 4, { width: totalsW - 95 });
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(7.8).text(val, totalsX + totalsW - 92, sy + 4, { width: 86, align: 'right' });
    sy += 15;
  }
  doc.rect(totalsX, sy, totalsW, 20).fill(COLORS.primary);
  doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(8.5)
    .text('GRAND TOTAL', totalsX + 6, sy + 5, { width: totalsW - 95 });
  doc.text(formatINR(record.total_amount), totalsX + totalsW - 98, sy + 5, { width: 92, align: 'right' });
  sy += 20;

  if (isInvoice) {
    doc.rect(totalsX, sy, totalsW, 15).lineWidth(0.4).strokeColor(COLORS.border).stroke();
    doc.fillColor(COLORS.primary).font('Helvetica-Bold').fontSize(7.5).text('Amount Paid', totalsX + 6, sy + 4, { width: totalsW - 95 });
    doc.text(formatINR(record.amount_paid || 0), totalsX + totalsW - 92, sy + 4, { width: 86, align: 'right' });
    sy += 15;
    doc.rect(totalsX, sy, totalsW, 17).fill('#fef3c7');
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(8).text('Balance Due', totalsX + 6, sy + 4, { width: totalsW - 95 });
    doc.text(formatINR(record.balance || 0), totalsX + totalsW - 92, sy + 4, { width: 86, align: 'right' });
    sy += 17;
  }

  doc.y = Math.max(sumY + leftInfoH, sy) + 8;

  drawSignatureRow(doc, ctx, docLabel, docNo, {
    acceptanceLeft: true,
    leftHeading: isInvoice ? 'CLIENT ACKNOWLEDGEMENT:' : 'ACCEPTED BY (CLIENT):',
    leftName: clientName,
    leftSub: 'Authorized Signature & Stamp'
  });

  drawPortraitFooter(doc, ctx, docNo);
}

// ---------------------------------------------------------------------------
// 4. PAYMENT RECEIPT PDF
// ---------------------------------------------------------------------------
function renderReceiptPdf(doc, record, ctx) {
  const margin = 42;
  const contentW = doc.page.width - margin * 2;
  const docRef = record.receipt_no || 'AG-RCP';

  let y = drawPortraitLetterhead(doc, ctx, 'OFFICIAL PAYMENT RECEIPT');

  doc.rect(margin, y, contentW, 24).fill(COLORS.primary);
  doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(10)
    .text(`OFFICIAL PAYMENT RECEIPT — ${docRef}`, margin + 8, y + 6, { width: contentW - 16, align: 'center' });
  y += 34;

  const bank = ctx.banking || {};
  const rows = [
    ['Receipt Number', docRef],
    ['Payment Date', record.payment_date || '-'],
    ['Received With Thanks From', record.customer_name || '-'],
    ['Against Invoice Number', record.invoice_no || '-'],
    ['Amount Received', formatINR(record.amount)],
    ['Payment Mode', record.payment_mode || '-'],
    ['Transaction / UTR Reference', record.reference_no || '-'],
    ['Credited Company Account', `${bank.bank_name || ''} — ${bank.bank_branch || ''} (IFSC: ${bank.bank_ifsc || ''})`],
    ['Remarks / Notes', record.notes || 'Settled and verified']
  ];

  for (let i = 0; i < rows.length; i++) {
    const [k, v] = rows[i];
    const rowH = Math.max(24, doc.heightOfString(String(v), { width: contentW - 190, fontSize: 9 }) + 10);
    if (i % 2 === 0) doc.rect(margin, y, contentW, rowH).fill(COLORS.rowAlt);
    doc.rect(margin, y, contentW, rowH).lineWidth(0.5).strokeColor(COLORS.border).stroke();
    doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(8.8).text(k, margin + 10, y + 7, { width: 170 });
    doc.fillColor(i === 4 ? COLORS.primary : COLORS.text).font(i === 4 ? 'Helvetica-Bold' : 'Helvetica').fontSize(i === 4 ? 10.5 : 9)
      .text(String(v), margin + 185, y + 7, { width: contentW - 195 });
    y += rowH;
  }

  doc.y = y + 18;
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8.2)
    .text(
      `This official receipt acknowledges credit of ${formatINR(record.amount)} into the authorized corporate account of ${ctx.company_name}. Subject to realization for cheque/clearing transfers.`,
      margin, doc.y, { width: contentW, lineGap: 2 }
    );
  doc.y += 18;

  drawSignatureRow(doc, ctx, 'OFFICIAL PAYMENT RECEIPT', docRef, {});
  drawPortraitFooter(doc, ctx, docRef);
}

function formatFormalDate(dateStr) {
  if (!dateStr) return new Date().toISOString().substring(0, 10);
  const m = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(dateStr).toUpperCase();
  const year = parseInt(m[1], 10);
  const monthIdx = parseInt(m[2], 10) - 1;
  const day = parseInt(m[3], 10);
  const months = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
  const suf = (day % 10 === 1 && day !== 11) ? 'ST' : (day % 10 === 2 && day !== 12) ? 'ND' : (day % 10 === 3 && day !== 13) ? 'RD' : 'TH';
  return `${day}${suf} ${months[monthIdx] || ''} ${year}`;
}

// ---------------------------------------------------------------------------
// 2B. INTERNSHIP OFFER LETTER PDF (Exact Official AgriGuardian Format — 1 Page)
// ---------------------------------------------------------------------------
function renderInternshipOfferLetterPdf(doc, record, ctx) {
  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const margin = 48;
  const contentW = pageW - margin * 2;
  const docRef = record.doc_no || 'AG-INT-OFF-2026-0001';

  let meta = {};
  try { meta = typeof record.meta_json === 'string' ? JSON.parse(record.meta_json) : (record.meta_json || {}); } catch (_) {}

  // 1. Full-bleed green gradient top bar (matches .letter-top-art)
  const grad = doc.linearGradient(0, 0, pageW, 0);
  grad.stop(0, '#0e6236').stop(0.5, '#15803d').stop(1, '#4ade80');
  doc.rect(0, 0, pageW, 24).fill(grad);

  // 2. Centered Shield Logo + Company Name + CIN (matches .letter-header)
  drawSafeImage(doc, ctx.company_logo, pageW / 2 - 28, 36, { fit: [56, 56], align: 'center' });

  doc.fillColor('#0e6236').font('Helvetica-Bold').fontSize(17.5)
    .text(String(ctx.company_name || 'AGRIGUARDIAN PRIVATE LIMITED').toUpperCase(), margin, 98, {
      width: contentW, align: 'center', characterSpacing: 0.8
    });

  doc.fillColor('#4b5563').font('Courier-Bold').fontSize(8.8)
    .text(`CIN: ${ctx.cin || 'U01639TN2026PTC194498'}`, margin, 121, {
      width: contentW, align: 'center'
    });

  // 3. Centered Title + Dark Green Underline Rule (matches .letter-doc-title)
  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(15.5)
    .text('INTERNSHIP OFFER LETTER', margin, 144, {
      width: contentW, align: 'center', characterSpacing: 1.2
    });
  doc.moveTo(margin, 166).lineTo(pageW - margin, 166).lineWidth(1.8).strokeColor('#0e6236').stroke();

  // 4. Two-Column Recipient (Left) & Date + Ref Pill (Right)
  const metaY = 180;
  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(9.5)
    .text('To', margin, metaY, { width: 290 });
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(11)
    .text(record.recipient_name || 'Candidate Name', margin, metaY + 14, { width: 290 });
  const instLine = record.recipient_sub || meta.recipient_sub || meta.college || '';
  if (instLine) {
    doc.fillColor('#374151').font('Helvetica').fontSize(9.5)
      .text(instLine, margin, metaY + 29, { width: 290 });
  }
  const leftEndY = Math.max(doc.y, metaY + 42);

  // Right side: Formal Date + Rounded Ref Code Pill
  const formattedDate = formatFormalDate(record.issue_date);
  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(9.5)
    .text(formattedDate, pageW - margin - 200, metaY, { width: 200, align: 'right' });

  doc.font('Courier-Bold').fontSize(8.2);
  const pillTextW = doc.widthOfString(docRef);
  const pillW = Math.max(pillTextW + 18, 118);
  const pillX = pageW - margin - pillW;
  const pillY = metaY + 16;
  doc.roundedRect(pillX, pillY, pillW, 18, 4).fillAndStroke('#ecfdf5', '#a7f3d0');
  doc.fillColor('#065f46').font('Courier-Bold').fontSize(8.2)
    .text(docRef, pillX, pillY + 5, { width: pillW, align: 'center', lineBreak: false });

  // 5. Body Paragraphs (matches official Internship Offer Letter copy & layout)
  let bodyY = Math.max(leftEndY + 14, pillY + 30);
  doc.y = bodyY;

  const rawBody = String(record.body || '').trim();
  const paragraphs = rawBody
    ? rawBody.split(/\n\n+/).map(p => p.trim()).filter(Boolean)
    : [
        `Welcome to ${ctx.company_name},`,
        `Congratulations! We are delighted to make you an offer as ${meta.designation || meta.domain || 'Intern'}. This Internship offer letter confirms your selection for the ${meta.designation || meta.domain || 'Technical'} Internship at ${ctx.company_name} effective from ${meta.start_date || record.issue_date} to ${meta.end_date || record.valid_until || 'as agreed'}.`,
        'Your internship will embrace orientation and give emphasis on learning new skills with a deeper understanding of concepts through hands-on application. We look forward to a worthwhile and fruitful association.',
        'Wishing you the most enjoyable and truly meaningful internship program experience.'
      ];

  // Auto-fit font size slightly if user wrote extra-long custom paragraphs so standard letters stay cleanly on 1 page
  const totalChars = paragraphs.join(' ').length;
  const bodyFontSize = totalChars > 1150 ? 9.1 : 10;
  const bodyLineGap = totalChars > 1150 ? 2.6 : 4;
  const paraGap = totalChars > 1150 ? 7 : 10;

  // Ensure opening greeting if custom text doesn't start with Welcome/Dear
  if (rawBody && !/^(welcome|dear)\b/i.test(paragraphs[0])) {
    doc.fillColor('#111827').font('Helvetica-Bold').fontSize(bodyFontSize)
      .text(`Welcome to ${ctx.company_name},`, margin, doc.y, { width: contentW });
    doc.y += paraGap;
  }

  for (let i = 0; i < paragraphs.length; i++) {
    const para = paragraphs[i];
    const isGreeting = i === 0 && /^(welcome|dear)\b/i.test(para) && para.length < 90;
    const isClauseTitle = /^\d+\.\s/.test(para) && para.length < 90 && !para.includes('\n');

    // Only break page if genuinely overflowing past signature reservation on a multi-page custom letter
    if (doc.y > pageH - 220 && i < paragraphs.length - 1 && totalChars > 1600) {
      doc.addPage({ size: 'A4', margin: 48 });
      doc.y = 54;
    }

    if (isGreeting) {
      doc.fillColor('#111827').font('Helvetica-Bold').fontSize(bodyFontSize)
        .text(para, margin, doc.y, { width: contentW, lineGap: bodyLineGap });
    } else if (isClauseTitle) {
      doc.fillColor('#0e6236').font('Helvetica-Bold').fontSize(bodyFontSize)
        .text(para, margin, doc.y, { width: contentW, lineGap: 2 });
    } else {
      doc.fillColor('#1f2937').font('Helvetica').fontSize(bodyFontSize)
        .text(para, margin, doc.y, { width: contentW, lineGap: bodyLineGap, align: 'justify' });
    }
    doc.y += paraGap;
  }

  // 6. Sincerely + Handwritten Signature Block (left-aligned, matching official template)
  const sig = ctx.signatory;
  const sigStartY = Math.min(Math.max(doc.y + 8, 520), pageH - 215);
  doc.fillColor('#1f2937').font('Helvetica').fontSize(9.8)
    .text('Sincerely,', margin, sigStartY, { width: 220 });

  drawSafeImage(doc, sig.signature_asset, margin, sigStartY + 16, { fit: [135, 42] });

  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(10)
    .text(String(sig.full_name || 'SAIVIGNESH R V').toUpperCase(), margin, sigStartY + 62, { width: 240 });
  doc.fillColor('#4b5563').font('Helvetica').fontSize(8.2)
    .text(String(sig.designation || 'FOUNDER & CEO').toUpperCase(), margin, sigStartY + 75, { width: 240 });

  // 7. Bottom Footer Stamps Row (Official Seal | MSME Badge | Contact Details)
  const prevBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;

  const stampY = pageH - 108;
  doc.moveTo(margin, stampY - 12).lineTo(pageW - margin, stampY - 12).lineWidth(0.5).strokeColor('#e2e8f0').stroke();

  // Left: Official Corporate Seal
  drawSafeImage(doc, 'logo-seal.png', margin, stampY, { fit: [68, 68] });

  // Center: MSME Recognition Badge
  const msmeW = 210;
  const msmeX = pageW / 2 - msmeW / 2;
  doc.fillColor('#6b7280').font('Helvetica-Bold').fontSize(7)
    .text('GOVERNMENT OF INDIA', msmeX, stampY + 10, { width: msmeW, align: 'center', lineBreak: false });
  doc.fillColor('#1e3a8a').font('Helvetica-Bold').fontSize(15)
    .text('MSME', msmeX, stampY + 21, { width: msmeW, align: 'center', characterSpacing: 1.5, lineBreak: false });
  doc.fillColor('#6b7280').font('Helvetica').fontSize(6.2)
    .text('MINISTRY OF MICRO, SMALL & MEDIUM ENTERPRISES', msmeX, stampY + 40, { width: msmeW, align: 'center', lineBreak: false });

  // Right: Contact Phone & Official Email
  const contactX = pageW - margin - 170;
  doc.fillColor('#4b5563').font('Helvetica').fontSize(8.2)
    .text(`Phone: ${ctx.phone || '+91 8072078836'}`, contactX, stampY + 18, { width: 170, align: 'right', lineBreak: false });
  doc.fillColor('#0e6236').font('Helvetica-Bold').fontSize(8.2)
    .text(`Email: ${ctx.email || 'agriguardians@gmail.com'}`, contactX, stampY + 32, { width: 170, align: 'right', lineBreak: false });
  doc.fillColor('#6b7280').font('Helvetica').fontSize(7.2)
    .text(`CIN: ${ctx.cin || 'U01639TN2026PTC194498'}`, contactX, stampY + 46, { width: 170, align: 'right', lineBreak: false });

  doc.page.margins.bottom = prevBottom;
}

// ---------------------------------------------------------------------------
// PUBLIC BUFFER GENERATOR
// ---------------------------------------------------------------------------
function generatePdfBuffer({ type, record, company, signatory }) {
  return new Promise((resolve, reject) => {
    try {
      const snapshot = record.rendered_snapshot || (() => {
        try { return record.rendered_snapshot_json ? JSON.parse(record.rendered_snapshot_json) : null; }
        catch (_) { return null; }
      })();

      const docTypeLower = String(record.doc_type || '').toLowerCase();
      const isFinancial = ['quotation', 'invoice', 'receipt'].includes(type);
      const isCert = type === 'document' && docTypeLower.includes('cert')
        && !docTypeLower.includes('salary')
        && !docTypeLower.includes('experience');
      const isInternOffer = type === 'document' && docTypeLower.includes('intern') && docTypeLower.includes('offer');

      const ctx = resolveBrandContext(snapshot, company, signatory, isFinancial);
      const doc = new PDFDocument({
        size: 'A4',
        layout: isCert ? 'landscape' : 'portrait',
        margin: isCert ? 24 : (isInternOffer ? 48 : 42),
        info: {
          Title: record.doc_no || record.quote_no || record.invoice_no || record.receipt_no || 'AgriGuardian Official Document',
          Author: ctx.company_name,
          Creator: 'AgriGuardian Private Limited Management Portal'
        }
      });

      const chunks = [];
      doc.on('data', c => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      if (isCert) {
        renderCertificatePdf(doc, record, ctx);
      } else if (isInternOffer) {
        renderInternshipOfferLetterPdf(doc, record, ctx);
      } else if (type === 'quotation' || type === 'invoice') {
        renderBillingPdf(doc, record, type, ctx);
      } else if (type === 'receipt') {
        renderReceiptPdf(doc, record, ctx);
      } else {
        renderOfficialLetterPdf(doc, record, ctx);
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  generatePdfBuffer
};
