/**
 * AgriGuardian Private Limited — Direct Gmail Email Service (HTTPS Gmail Bridge + Gmail SMTP)
 * Official Sender: agriguardians@gmail.com
 *
 * Supports:
 *  1. AgriGuardian Gmail HTTPS Bridge (Google Apps Script Web App deployed under agriguardians@gmail.com)
 *     -> Communicates over HTTPS Port 443 (works on Render Free Tier where outbound SMTP ports 25/465/587 are blocked!)
 *     -> Sends natively from agriguardians@gmail.com with real A4 PDF attachments and appears in Gmail Sent folder.
 *  2. Direct Gmail SMTP (smtp.gmail.com:587 STARTTLS + Gmail App Password)
 *     -> Works on local machines and Render Paid plans where outbound SMTP ports are open.
 *
 * Never exposes Gmail App Password or Bridge Secret in frontend code.
 * Never marks an email as Sent unless the configured Gmail transport confirms delivery.
 */

const nodemailer = require('nodemailer');

const COMPANY_GMAIL_ADDRESS = 'agriguardians@gmail.com';
const COMPANY_GMAIL_HOST = 'smtp.gmail.com';
const COMPANY_GMAIL_PORT = 587;
const COMPANY_SENDER_NAME = 'AgriGuardian Private Limited';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function createEmailService({ run, get, all, adminControl, pdfGenerator }) {
  const inFlightSendKeys = new Set();

  async function initEmailSchema() {
    await run(`
      CREATE TABLE IF NOT EXISTS email_settings (
        id INTEGER PRIMARY KEY DEFAULT 1,
        smtp_host TEXT DEFAULT 'smtp.gmail.com',
        smtp_port INTEGER DEFAULT 587,
        smtp_secure INTEGER DEFAULT 0,
        smtp_user TEXT DEFAULT 'agriguardians@gmail.com',
        smtp_pass_enc TEXT DEFAULT '',
        gmail_bridge_url TEXT DEFAULT '',
        gmail_bridge_secret_enc TEXT DEFAULT '',
        from_name TEXT DEFAULT 'AgriGuardian Private Limited',
        from_email TEXT DEFAULT 'agriguardians@gmail.com',
        reply_to TEXT DEFAULT 'agriguardians@gmail.com',
        updated_by TEXT,
        updated_at TEXT
      )
    `);

    const esCols = await all(`PRAGMA table_info(email_settings)`);
    if (!esCols.some(c => c.name === 'gmail_bridge_url')) {
      await run(`ALTER TABLE email_settings ADD COLUMN gmail_bridge_url TEXT DEFAULT ''`);
    }
    if (!esCols.some(c => c.name === 'gmail_bridge_secret_enc')) {
      await run(`ALTER TABLE email_settings ADD COLUMN gmail_bridge_secret_enc TEXT DEFAULT ''`);
    }

    const cols = await all(`PRAGMA table_info(email_logs)`);
    const ensure = async (name, def) => {
      if (!cols.some(c => c.name === name)) {
        await run(`ALTER TABLE email_logs ADD COLUMN ${name} ${def}`);
      }
    };
    await ensure('sender_email', `TEXT DEFAULT 'agriguardians@gmail.com'`);
    await ensure('cc_emails', `TEXT DEFAULT ''`);
    await ensure('body_snapshot', `TEXT DEFAULT ''`);
    await ensure('record_type', `TEXT DEFAULT 'document'`);
    await ensure('record_id', `INTEGER`);
    await ensure('attachment_name', `TEXT`);
    await ensure('sent_by', `TEXT`);
    await ensure('error_message', `TEXT`);

    const row = await get(`SELECT id FROM email_settings WHERE id = 1`);
    const envPass = process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || '';
    const envBridgeUrl = process.env.GMAIL_BRIDGE_URL || '';
    const envBridgeSecret = process.env.GMAIL_BRIDGE_SECRET || '';

    if (!row) {
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      await run(
        `INSERT INTO email_settings (id, smtp_host, smtp_port, smtp_secure, smtp_user, smtp_pass_enc, gmail_bridge_url, gmail_bridge_secret_enc, from_name, from_email, reply_to, updated_by, updated_at)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'System', ?)`,
        [
          process.env.SMTP_HOST || COMPANY_GMAIL_HOST,
          parseInt(process.env.SMTP_PORT, 10) || COMPANY_GMAIL_PORT,
          process.env.SMTP_SECURE === 'true' ? 1 : 0,
          COMPANY_GMAIL_ADDRESS,
          envPass ? adminControl.encryptSecret(envPass) : '',
          envBridgeUrl,
          envBridgeSecret ? adminControl.encryptSecret(envBridgeSecret) : '',
          COMPANY_SENDER_NAME,
          COMPANY_GMAIL_ADDRESS,
          COMPANY_GMAIL_ADDRESS,
          now
        ]
      );
    } else {
      await run(
        `UPDATE email_settings SET
          smtp_host = COALESCE(NULLIF(smtp_host, ''), ?),
          smtp_port = COALESCE(NULLIF(smtp_port, 0), ?),
          smtp_user = ?,
          from_name = COALESCE(NULLIF(from_name, ''), ?),
          from_email = ?,
          reply_to = ?
         WHERE id = 1`,
        [COMPANY_GMAIL_HOST, COMPANY_GMAIL_PORT, COMPANY_GMAIL_ADDRESS, COMPANY_SENDER_NAME, COMPANY_GMAIL_ADDRESS, COMPANY_GMAIL_ADDRESS]
      );
    }
  }

  async function getSmtpConfig({ includePassword = false } = {}) {
    const row = await get(`SELECT * FROM email_settings WHERE id = 1`);
    const host = (row && row.smtp_host) || process.env.SMTP_HOST || COMPANY_GMAIL_HOST;
    const port = (row && row.smtp_port) || parseInt(process.env.SMTP_PORT, 10) || COMPANY_GMAIL_PORT;
    const secure = row ? Boolean(row.smtp_secure) : (process.env.SMTP_SECURE === 'true');
    const user = COMPANY_GMAIL_ADDRESS;
    const pass = (row && row.smtp_pass_enc)
      ? adminControl.decryptSecret(row.smtp_pass_enc)
      : (process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || '');
    const bridgeUrl = String((row && row.gmail_bridge_url) || process.env.GMAIL_BRIDGE_URL || '').trim();
    const bridgeSecret = (row && row.gmail_bridge_secret_enc)
      ? adminControl.decryptSecret(row.gmail_bridge_secret_enc)
      : String(process.env.GMAIL_BRIDGE_SECRET || '').trim();
    const from_name = (row && row.from_name) || COMPANY_SENDER_NAME;
    const from_email = COMPANY_GMAIL_ADDRESS;
    const reply_to = COMPANY_GMAIL_ADDRESS;

    const bridgeConfigured = Boolean(bridgeUrl && /^https:\/\/script\.google\.com\/macros\/s\//i.test(bridgeUrl) && bridgeSecret);
    const smtpConfigured = Boolean(host && user && pass);
    const configured = bridgeConfigured || smtpConfigured;
    const activeMode = bridgeConfigured ? 'gmail_https_bridge' : (smtpConfigured ? 'gmail_smtp' : 'unconfigured');

    const cfg = {
      configured,
      active_mode: activeMode,
      bridge_configured: bridgeConfigured,
      smtp_configured: smtpConfigured,
      gmail_bridge_url: bridgeUrl,
      has_bridge_secret: Boolean(bridgeSecret),
      smtp_host: host,
      smtp_port: port,
      smtp_secure: secure,
      encryption: secure ? 'SSL/TLS' : 'STARTTLS',
      smtp_user: user,
      has_password: Boolean(pass),
      from_name,
      from_email,
      reply_to,
      updated_at: row?.updated_at || null
    };
    if (includePassword) {
      cfg.smtp_pass = pass;
      cfg.gmail_bridge_secret = bridgeSecret;
    }
    return cfg;
  }

  async function sendViaGmailBridge({ bridgeUrl, bridgeSecret, fromName, to, cc, subject, text, html, filename, pdfBuffer, verifyOnly = false }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const payload = verifyOnly
        ? { action: 'verify', secret: bridgeSecret }
        : {
            action: 'send',
            secret: bridgeSecret,
            fromName: fromName || COMPANY_SENDER_NAME,
            replyTo: COMPANY_GMAIL_ADDRESS,
            to,
            cc: cc || '',
            subject,
            text,
            html,
            attachment: {
              filename,
              mimeType: 'application/pdf',
              contentBase64: pdfBuffer.toString('base64')
            }
          };

      let res = await fetch(bridgeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'manual',
        signal: controller.signal
      });

      // Google Apps Script executes doPost() and responds with 302 -> script.googleusercontent.com/macros/echo?...
      let hops = 0;
      while ([301, 302, 303, 307, 308].includes(res.status) && hops < 5) {
        const loc = res.headers.get('location');
        if (!loc) break;
        const nextUrl = new URL(loc, bridgeUrl).toString();
        res = await fetch(nextUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal
        });
        hops++;
      }

      const rawText = await res.text();
      let data = null;
      try { data = JSON.parse(rawText); } catch (_) {}

      if (!res.ok || !data || !data.ok) {
        let detail = data?.error;
        if (!detail) {
          const titleMatch = rawText.match(/<title[^>]*>([^<]+)<\/title>/i);
          const cleanSnippet = rawText
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .substring(0, 260);
          detail = `Google Apps Script HTTP ${res.status}${titleMatch ? ` (${titleMatch[1].trim()})` : ''}: ${cleanSnippet || 'Empty response'}`;
        }
        throw new Error(detail);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function buildEmailTemplate({ type, record, company, recipientEmail }) {
    const companyName = company?.company_name || COMPANY_SENDER_NAME;
    const phone = company?.primary_phone || '+91 8072078836';
    const email = COMPANY_GMAIL_ADDRESS;
    let meta = {};
    try { meta = typeof record.meta_json === 'string' ? JSON.parse(record.meta_json) : (record.meta_json || {}); } catch (_) {}

    if (type === 'document') {
      const dt = String(record.doc_type || '').toLowerCase();
      const name = record.recipient_name || 'Candidate';
      const role = meta.designation || meta.domain || 'Specialist';
      const safeName = name.replace(/[^a-zA-Z0-9]/g, '_');

      if (dt.includes('intern') && dt.includes('offer')) {
        return {
          to: recipientEmail || '',
          from_email: COMPANY_GMAIL_ADDRESS,
          subject: `Internship Offer Letter – ${companyName}`,
          filename: `${record.doc_no}_Internship_Offer_${safeName}.pdf`,
          doc_type_label: 'Internship Offer Letter',
          body: `Dear ${name},\n\nCongratulations! We are delighted to offer you the ${role} Internship at ${companyName}.\n\nInternship Details:\n- Reference Number: ${record.doc_no}\n- Designation / Domain: ${role}\n- Start Date: ${meta.start_date || record.issue_date}\n- End Date: ${meta.end_date || record.valid_until || 'As agreed'}\n- Reporting Mentor: ${meta.mentor || 'Designated Technical Lead'}\n- Stipend: ${meta.compensation || 'As per offer terms'}\n\nPlease find your official Internship Offer Letter attached as a PDF document. Kindly review and confirm your acceptance by replying to this email.\n\nWarm regards,\nHuman Resources\n${companyName}\nPhone: ${phone} | Email: ${email}`
        };
      }
      if (dt.includes('cert') || dt.includes('completion')) {
        return {
          to: recipientEmail || '',
          from_email: COMPANY_GMAIL_ADDRESS,
          subject: `Internship Completion Letter – ${companyName}`,
          filename: `${record.doc_no}_Completion_Certificate_${safeName}.pdf`,
          doc_type_label: 'Internship Completion Letter',
          body: `Dear ${name},\n\nCongratulations on successfully completing your internship in ${role} at ${companyName} (${meta.start_date || ''} to ${meta.end_date || ''}).\n\nPlease find attached your official Internship Completion Letter / Certificate (${record.doc_no}) as a formatted PDF.\n\nWe appreciate your dedication and wish you continued success in your future career.\n\nBest regards,\nHuman Resources & Leadership\n${companyName}\n${email}`
        };
      }
      if (dt.includes('experience') || dt.includes('relieving')) {
        return {
          to: recipientEmail || '',
          from_email: COMPANY_GMAIL_ADDRESS,
          subject: `Experience Certificate – ${companyName}`,
          filename: `${record.doc_no}_Experience_Certificate_${safeName}.pdf`,
          doc_type_label: 'Experience & Relieving Letter',
          body: `Dear ${name},\n\nPlease find attached your official Experience & Relieving Certificate (${record.doc_no}) issued by ${companyName}.\n\nThank you for your contributions during your tenure as ${role}. We wish you all the best in your future endeavors.\n\nSincerely,\nHuman Resources\n${companyName}\n${email}`
        };
      }
      const label = record.doc_type || 'Official Document';
      return {
        to: recipientEmail || '',
        from_email: COMPANY_GMAIL_ADDRESS,
        subject: `${label} – ${companyName}`,
        filename: `${record.doc_no}_${safeName}.pdf`,
        doc_type_label: label,
        body: `Dear ${name},\n\nWe are pleased to share your official ${label} (${record.doc_no}) for the position of ${role} at ${companyName}.\n\n- Joining / Effective Date: ${meta.start_date || record.issue_date}\n- Department: ${meta.department || 'Operations'}\n- Compensation: ${meta.compensation || 'As outlined in the attached letter'}\n\nPlease find the official PDF document attached for your review and signature.\n\nWarm regards,\nHuman Resources\n${companyName}\nPhone: ${phone} | Email: ${email}`
      };
    }

    if (type === 'quotation') {
      return {
        to: recipientEmail || record.client_email || '',
        from_email: COMPANY_GMAIL_ADDRESS,
        subject: `Quotation – ${companyName}`,
        filename: `${record.quote_no}_Quotation.pdf`,
        doc_type_label: `${record.category || 'Commercial'} Quotation`,
        body: `Dear ${record.customer_name},\n\nGreetings from ${companyName}.\n\nPlease find attached our official ${record.category || ''} Quotation (${record.quote_no}) for "${record.project_title}".\n\nQuotation Summary:\n- Quotation Number: ${record.quote_no}\n- Quotation Date: ${record.quote_date}\n- Valid Until: ${record.valid_until}\n- Total Quotation Value: Rs. ${Number(record.total_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n\nPlease review the attached PDF and reply with your confirmation to proceed.\n\nBest regards,\nFinance & Commercial Team\n${companyName}\nPhone: ${phone} | Email: ${email}`
      };
    }

    if (type === 'invoice') {
      return {
        to: recipientEmail || record.client_email || '',
        from_email: COMPANY_GMAIL_ADDRESS,
        subject: `Invoice – ${companyName}`,
        filename: `${record.invoice_no}_Invoice.pdf`,
        doc_type_label: 'Invoice',
        body: `Dear ${record.customer_name},\n\nPlease find attached official Invoice ${record.invoice_no} from ${companyName}.\n\nInvoice Summary:\n- Invoice Number: ${record.invoice_no}\n- Invoice Date: ${record.invoice_date}\n- Due Date: ${record.due_date}\n- Total Amount: Rs. ${Number(record.total_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n- Amount Paid: Rs. ${Number(record.amount_paid || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n- Balance Payable: Rs. ${Number(record.balance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n\nAuthorized banking remittance details are included in the attached PDF. Please share the UTR/payment reference upon settlement.\n\nRegards,\nAccounts & Finance\n${companyName}\nPhone: ${phone} | Email: ${email}`
      };
    }

    return {
      to: recipientEmail || '',
      from_email: COMPANY_GMAIL_ADDRESS,
      subject: `Payment Receipt – ${companyName}`,
      filename: `${record.receipt_no}_Receipt.pdf`,
      doc_type_label: 'Payment Receipt',
      body: `Dear ${record.customer_name},\n\nThank you for your payment! Please find attached Official Payment Receipt ${record.receipt_no} against Invoice ${record.invoice_no}.\n\n- Amount Received: Rs. ${Number(record.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n- Payment Date: ${record.payment_date}\n- Mode & Reference: ${record.payment_mode} (${record.reference_no})\n\nBest regards,\nAccounts & Finance\n${companyName}\n${email}`
    };
  }

  async function resolveRecipientEmail(type, record) {
    if (record.client_email) return record.client_email;
    if (type === 'quotation' || type === 'invoice') {
      if (record.customer_id) {
        const cust = await get(`SELECT email FROM customers WHERE id = ?`, [record.customer_id]);
        if (cust?.email) return cust.email;
      }
      const custByName = await get(`SELECT email FROM customers WHERE LOWER(name) = LOWER(?)`, [record.customer_name || '']);
      if (custByName?.email) return custByName.email;
    }
    if (type === 'receipt') {
      const inv = await get(`SELECT customer_id, client_email FROM invoices WHERE id = ?`, [record.invoice_id]);
      if (inv?.client_email) return inv.client_email;
      if (inv?.customer_id) {
        const cust = await get(`SELECT email FROM customers WHERE id = ?`, [inv.customer_id]);
        if (cust?.email) return cust.email;
      }
    }
    if (type === 'document') {
      const emp = await get(`SELECT email FROM employees WHERE LOWER(name) = LOWER(?)`, [record.recipient_name || '']);
      if (emp?.email) return emp.email;
      const intern = await get(`SELECT email FROM interns WHERE LOWER(name) = LOWER(?)`, [record.recipient_name || '']);
      if (intern?.email) return intern.email;
    }
    return '';
  }

  function validateCcList(ccStr) {
    if (!ccStr || !String(ccStr).trim()) return { ok: true, clean: '' };
    const parts = String(ccStr).split(/[,;]/).map(s => s.trim()).filter(Boolean);
    for (const addr of parts) {
      if (!EMAIL_REGEX.test(addr)) {
        return { ok: false, error: `Invalid CC email address: "${addr}"` };
      }
    }
    return { ok: true, clean: parts.join(', ') };
  }

  async function sendDocumentEmail({ type, recordId, to, cc = '', subject, body, actorUser, customTransport = null }) {
    const cleanTo = String(to || '').trim();
    if (!cleanTo || !EMAIL_REGEX.test(cleanTo)) {
      return { ok: false, statusCode: 400, error: 'Please enter a valid recipient email address before sending.' };
    }
    const ccCheck = validateCcList(cc);
    if (!ccCheck.ok) {
      return { ok: false, statusCode: 400, error: ccCheck.error };
    }

    const dedupeKey = `${type}:${recordId}:${cleanTo.toLowerCase()}`;
    if (inFlightSendKeys.has(dedupeKey)) {
      return { ok: false, statusCode: 409, error: 'This email is already being sent. Please wait for confirmation.' };
    }
    inFlightSendKeys.add(dedupeKey);

    try {
      let record = null;
      if (type === 'document') record = await get(`SELECT * FROM documents WHERE id = ?`, [recordId]);
      else if (type === 'quotation') record = await get(`SELECT * FROM quotations WHERE id = ?`, [recordId]);
      else if (type === 'invoice') record = await get(`SELECT * FROM invoices WHERE id = ?`, [recordId]);
      else if (type === 'receipt') record = await get(`SELECT * FROM payments WHERE id = ?`, [recordId]);
      if (!record) return { ok: false, statusCode: 404, error: `${type} record #${recordId} not found.` };

      const company = await adminControl.getFullCompanySettings({ includeRawBank: ['quotation', 'invoice', 'receipt'].includes(type) });
      const pdfBuffer = await pdfGenerator.generatePdfBuffer({ type, record, company });
      const tmpl = buildEmailTemplate({ type, record, company, recipientEmail: cleanTo });
      const finalSubject = String(subject || tmpl.subject).trim();
      const finalBody = String(body || tmpl.body).trim();
      const htmlBody = `<div style="font-family:Segoe UI,Arial,sans-serif;line-height:1.65;color:#111827;max-width:640px;">${finalBody.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</div>`;
      const docRef = record.doc_no || record.quote_no || record.invoice_no || record.receipt_no || `${type}-${recordId}`;
      const docTypeLabel = tmpl.doc_type_label || record.doc_type || type;
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

      const smtpCfg = await getSmtpConfig({ includePassword: true });
      if (!customTransport && !smtpCfg.configured) {
        const errMsg = `Gmail delivery is not configured for ${COMPANY_GMAIL_ADDRESS}. On Render Free Tier, configure the 1-minute Gmail HTTPS Bridge (Port 443) in Admin Control → Official AgriGuardian Gmail Configuration, or set GMAIL_BRIDGE_URL + GMAIL_BRIDGE_SECRET (or GMAIL_APP_PASSWORD on paid/local servers).`;
        const ins = await run(
          `INSERT INTO email_logs (sender_email, recipient, cc_emails, subject, body_snapshot, doc_ref, doc_type, status, message_id, sent_at, record_type, record_id, attachment_name, sent_by, error_message)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'Failed', ?, ?, ?, ?, ?, ?, ?)`,
          [COMPANY_GMAIL_ADDRESS, cleanTo, ccCheck.clean, finalSubject, finalBody, docRef, docTypeLabel, `failed_${Date.now()}`, now, type, recordId, tmpl.filename, actorUser?.name || 'System', errMsg]
        );
        await adminControl.logAuditEvent({
          userId: actorUser?.id,
          userName: actorUser?.name || 'System',
          userRole: actorUser?.role || 'System',
          action: 'SEND_EMAIL_FAILED',
          recordType: 'Email',
          recordId: `${type}-${recordId}`,
          documentNumber: docRef,
          details: `Email not sent to ${cleanTo}: Gmail delivery not configured for ${COMPANY_GMAIL_ADDRESS}`,
          actionResult: 'Failed'
        });
        return { ok: false, statusCode: 503, error: errMsg, smtp_configured: false, log_id: ins.lastID, sender_email: COMPANY_GMAIL_ADDRESS };
      }

      try {
        let msgId = '';

        if (!customTransport && smtpCfg.bridge_configured) {
          // Preferred on Render Free Tier: send natively from agriguardians@gmail.com over HTTPS Port 443
          const bridgeRes = await sendViaGmailBridge({
            bridgeUrl: smtpCfg.gmail_bridge_url,
            bridgeSecret: smtpCfg.gmail_bridge_secret,
            fromName: smtpCfg.from_name || COMPANY_SENDER_NAME,
            to: cleanTo,
            cc: ccCheck.clean,
            subject: finalSubject,
            text: finalBody,
            html: htmlBody,
            filename: tmpl.filename,
            pdfBuffer
          });
          msgId = bridgeRes.messageId || `gmail_https_${Date.now()}`;
        } else {
          // Direct Gmail SMTP (for local / paid Render plans where outbound ports 587/465 are open)
          const transporter = customTransport || nodemailer.createTransport({
            host: smtpCfg.smtp_host,
            port: smtpCfg.smtp_port,
            secure: smtpCfg.smtp_secure,
            requireTLS: !smtpCfg.smtp_secure,
            family: 4,
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000,
            auth: { user: COMPANY_GMAIL_ADDRESS, pass: smtpCfg.smtp_pass }
          });

          const info = await transporter.sendMail({
            from: `"${smtpCfg.from_name || COMPANY_SENDER_NAME}" <${COMPANY_GMAIL_ADDRESS}>`,
            replyTo: COMPANY_GMAIL_ADDRESS,
            to: cleanTo,
            ...(ccCheck.clean ? { cc: ccCheck.clean } : {}),
            subject: finalSubject,
            text: finalBody,
            html: htmlBody,
            attachments: [
              {
                filename: tmpl.filename,
                content: pdfBuffer,
                contentType: 'application/pdf'
              }
            ]
          });
          msgId = info.messageId || `gmail_${Date.now()}`;
        }

        const ins = await run(
          `INSERT INTO email_logs (sender_email, recipient, cc_emails, subject, body_snapshot, doc_ref, doc_type, status, message_id, sent_at, record_type, record_id, attachment_name, sent_by, error_message)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'Sent', ?, ?, ?, ?, ?, ?, '')`,
          [COMPANY_GMAIL_ADDRESS, cleanTo, ccCheck.clean, finalSubject, finalBody, docRef, docTypeLabel, msgId, now, type, recordId, tmpl.filename, actorUser?.name || 'System']
        );

        if (type === 'quotation' && ['Approved', 'Draft', 'Review', 'Pending Approval'].includes(record.status)) {
          await run(`UPDATE quotations SET status = 'Sent' WHERE id = ?`, [recordId]);
        }

        await adminControl.logAuditEvent({
          userId: actorUser?.id,
          userName: actorUser?.name || 'System',
          userRole: actorUser?.role || 'System',
          action: 'SEND_DOCUMENT_EMAIL',
          recordType: 'Email',
          recordId: `${type}-${recordId}`,
          documentNumber: docRef,
          newValue: { from: COMPANY_GMAIL_ADDRESS, to: cleanTo, subject: finalSubject, attachment: tmpl.filename, message_id: msgId },
          details: `Sent ${docTypeLabel} (${docRef}) from ${COMPANY_GMAIL_ADDRESS} to ${cleanTo}`,
          actionResult: 'Success'
        });

        return {
          ok: true,
          status: 'Sent',
          log_id: ins.lastID,
          sender_email: COMPANY_GMAIL_ADDRESS,
          recipient: cleanTo,
          message_id: msgId,
          attachment: tmpl.filename
        };
      } catch (err) {
        const isTimeout = /timeout|ETIMEDOUT/i.test(String(err.message || ''));
        const errMsg = isTimeout && !smtpCfg.bridge_configured
          ? 'Gmail SMTP Connection timeout: Render Free Tier blocks outbound SMTP ports (25/465/587). Use the free 1-minute Gmail HTTPS Bridge (Port 443) in Admin Control → Official AgriGuardian Gmail Configuration to send natively from agriguardians@gmail.com.'
          : `Gmail delivery failed: ${err.message}`;

        const ins = await run(
          `INSERT INTO email_logs (sender_email, recipient, cc_emails, subject, body_snapshot, doc_ref, doc_type, status, message_id, sent_at, record_type, record_id, attachment_name, sent_by, error_message)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'Failed', ?, ?, ?, ?, ?, ?, ?)`,
          [COMPANY_GMAIL_ADDRESS, cleanTo, ccCheck.clean, finalSubject, finalBody, docRef, docTypeLabel, `err_${Date.now()}`, now, type, recordId, tmpl.filename, actorUser?.name || 'System', errMsg]
        );
        await adminControl.logAuditEvent({
          userId: actorUser?.id,
          userName: actorUser?.name || 'System',
          userRole: actorUser?.role || 'System',
          action: 'SEND_EMAIL_FAILED',
          recordType: 'Email',
          recordId: `${type}-${recordId}`,
          documentNumber: docRef,
          details: `Failed sending ${docRef} to ${cleanTo}: ${err.message}`,
          actionResult: 'Failed'
        });
        return { ok: false, statusCode: 502, error: errMsg, log_id: ins.lastID, sender_email: COMPANY_GMAIL_ADDRESS };
      }
    } finally {
      inFlightSendKeys.delete(dedupeKey);
    }
  }

  async function resendEmailLog(logId, { actorUser, customTransport = null } = {}) {
    const log = await get(`SELECT * FROM email_logs WHERE id = ?`, [logId]);
    if (!log) return { ok: false, statusCode: 404, error: 'Email log record not found.' };
    if (!log.record_type || !log.record_id) {
      return { ok: false, statusCode: 400, error: 'This legacy email log entry cannot be automatically resent because it has no linked document record.' };
    }
    return await sendDocumentEmail({
      type: log.record_type,
      recordId: log.record_id,
      to: log.recipient,
      cc: log.cc_emails || '',
      subject: log.subject,
      body: log.body_snapshot || '',
      actorUser,
      customTransport
    });
  }

  return {
    COMPANY_GMAIL_ADDRESS,
    COMPANY_GMAIL_HOST,
    COMPANY_GMAIL_PORT,
    COMPANY_SENDER_NAME,
    initEmailSchema,
    getSmtpConfig,
    sendViaGmailBridge,
    buildEmailTemplate,
    resolveRecipientEmail,
    sendDocumentEmail,
    resendEmailLog
  };
}

module.exports = {
  COMPANY_GMAIL_ADDRESS,
  COMPANY_GMAIL_HOST,
  COMPANY_GMAIL_PORT,
  COMPANY_SENDER_NAME,
  createEmailService
};
