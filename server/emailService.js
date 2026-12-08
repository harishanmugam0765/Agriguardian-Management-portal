/**
 * AgriGuardian Private Limited — Direct Email Service (Nodemailer + Auto-Attached PDF)
 * Never exposes SMTP credentials in frontend code.
 * Never marks an email as Sent unless the SMTP server confirms delivery submission.
 */

const nodemailer = require('nodemailer');

function createEmailService({ run, get, all, adminControl, pdfGenerator }) {
  async function initEmailSchema() {
    await run(`
      CREATE TABLE IF NOT EXISTS email_settings (
        id INTEGER PRIMARY KEY DEFAULT 1,
        smtp_host TEXT DEFAULT '',
        smtp_port INTEGER DEFAULT 587,
        smtp_secure INTEGER DEFAULT 0,
        smtp_user TEXT DEFAULT '',
        smtp_pass_enc TEXT DEFAULT '',
        from_name TEXT DEFAULT 'AgriGuardian Private Limited',
        from_email TEXT DEFAULT 'agriguardians@gmail.com',
        reply_to TEXT DEFAULT 'agriguardians@gmail.com',
        updated_by TEXT,
        updated_at TEXT
      )
    `);

    const cols = await all(`PRAGMA table_info(email_logs)`);
    const ensure = async (name, def) => {
      if (!cols.some(c => c.name === name)) {
        await run(`ALTER TABLE email_logs ADD COLUMN ${name} ${def}`);
      }
    };
    await ensure('record_type', `TEXT DEFAULT 'document'`);
    await ensure('record_id', `INTEGER`);
    await ensure('attachment_name', `TEXT`);
    await ensure('sent_by', `TEXT`);
    await ensure('error_message', `TEXT`);

    const row = await get(`SELECT id FROM email_settings WHERE id = 1`);
    if (!row) {
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      await run(
        `INSERT INTO email_settings (id, smtp_host, smtp_port, smtp_secure, smtp_user, smtp_pass_enc, from_name, from_email, reply_to, updated_by, updated_at)
         VALUES (1, ?, ?, ?, ?, ?, 'AgriGuardian Private Limited', ?, ?, 'System', ?)`,
        [
          process.env.SMTP_HOST || '',
          parseInt(process.env.SMTP_PORT, 10) || 587,
          process.env.SMTP_SECURE === 'true' ? 1 : 0,
          process.env.SMTP_USER || '',
          process.env.SMTP_PASS ? adminControl.encryptSecret(process.env.SMTP_PASS) : '',
          process.env.SMTP_FROM || process.env.SMTP_USER || 'agriguardians@gmail.com',
          process.env.SMTP_FROM || 'agriguardians@gmail.com',
          now
        ]
      );
    }
  }

  async function getSmtpConfig({ includePassword = false } = {}) {
    const row = await get(`SELECT * FROM email_settings WHERE id = 1`);
    const host = (row && row.smtp_host) || process.env.SMTP_HOST || '';
    const port = (row && row.smtp_port) || parseInt(process.env.SMTP_PORT, 10) || 587;
    const secure = row ? Boolean(row.smtp_secure) : (process.env.SMTP_SECURE === 'true');
    const user = (row && row.smtp_user) || process.env.SMTP_USER || '';
    const pass = (row && row.smtp_pass_enc)
      ? adminControl.decryptSecret(row.smtp_pass_enc)
      : (process.env.SMTP_PASS || '');
    const from_name = (row && row.from_name) || 'AgriGuardian Private Limited';
    const from_email = (row && row.from_email) || user || 'agriguardians@gmail.com';
    const reply_to = (row && row.reply_to) || from_email;

    const configured = Boolean(host && user && pass);
    const cfg = {
      configured,
      smtp_host: host,
      smtp_port: port,
      smtp_secure: secure,
      smtp_user: user,
      has_password: Boolean(pass),
      from_name,
      from_email,
      reply_to,
      updated_at: row?.updated_at || null
    };
    if (includePassword) cfg.smtp_pass = pass;
    return cfg;
  }

  function buildEmailTemplate({ type, record, company, recipientEmail }) {
    const companyName = company?.company_name || 'AgriGuardian Private Limited';
    const phone = company?.primary_phone || '+91 8072078836';
    const email = company?.primary_email || 'agriguardians@gmail.com';
    let meta = {};
    try { meta = typeof record.meta_json === 'string' ? JSON.parse(record.meta_json) : (record.meta_json || {}); } catch (_) {}

    if (type === 'document') {
      const dt = String(record.doc_type || '').toLowerCase();
      const name = record.recipient_name || 'Candidate';
      const role = meta.designation || meta.domain || 'Specialist';

      if (dt.includes('intern') && dt.includes('offer')) {
        return {
          to: recipientEmail || '',
          subject: `Internship Offer Letter (${record.doc_no}) — ${role} at ${companyName}`,
          filename: `${record.doc_no}_Internship_Offer_${name.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`,
          body: `Dear ${name},\n\nCongratulations! We are delighted to offer you the ${role} Internship at ${companyName}.\n\nInternship Details:\n- Reference Number: ${record.doc_no}\n- Designation / Domain: ${role}\n- Start Date: ${meta.start_date || record.issue_date}\n- End Date: ${meta.end_date || record.valid_until || 'As agreed'}\n- Reporting Mentor: ${meta.mentor || 'Designated Technical Lead'}\n- Stipend: ${meta.compensation || 'As per offer terms'}\n\nPlease find your official Internship Offer Letter attached as a PDF document. Kindly review and confirm your acceptance by replying to this email.\n\nWarm regards,\nHuman Resources\n${companyName}\nPhone: ${phone} | Email: ${email}`
        };
      }
      if (dt.includes('cert') || dt.includes('completion')) {
        return {
          to: recipientEmail || '',
          subject: `Internship Completion Certificate (${record.doc_no}) — ${name}`,
          filename: `${record.doc_no}_Completion_Certificate_${name.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`,
          body: `Dear ${name},\n\nCongratulations on successfully completing your internship in ${role} at ${companyName} (${meta.start_date || ''} to ${meta.end_date || ''}).\n\nPlease find attached your official Internship Completion Certificate (${record.doc_no}) as a formatted PDF.\n\nWe appreciate your dedication and wish you continued success in your future career.\n\nBest regards,\nHuman Resources & Leadership\n${companyName}\n${email}`
        };
      }
      if (dt.includes('experience') || dt.includes('relieving')) {
        return {
          to: recipientEmail || '',
          subject: `Experience & Relieving Certificate (${record.doc_no}) — ${name}`,
          filename: `${record.doc_no}_Experience_Certificate_${name.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`,
          body: `Dear ${name},\n\nPlease find attached your official Experience & Relieving Certificate (${record.doc_no}) issued by ${companyName}.\n\nThank you for your contributions during your tenure as ${role}. We wish you all the best in your future endeavors.\n\nSincerely,\nHuman Resources\n${companyName}\n${email}`
        };
      }
      return {
        to: recipientEmail || '',
        subject: `${record.doc_type} (${record.doc_no}) — ${companyName}`,
        filename: `${record.doc_no}_${name.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`,
        body: `Dear ${name},\n\nWe are pleased to share your official ${record.doc_type} (${record.doc_no}) for the position of ${role} at ${companyName}.\n\n- Joining / Effective Date: ${meta.start_date || record.issue_date}\n- Department: ${meta.department || 'Operations'}\n- Compensation: ${meta.compensation || 'As outlined in the attached letter'}\n\nPlease find the official PDF document attached for your review and signature.\n\nWarm regards,\nHuman Resources\n${companyName}\nPhone: ${phone} | Email: ${email}`
      };
    }

    if (type === 'quotation') {
      const isSchool = record.category === 'School';
      return {
        to: recipientEmail || record.client_email || '',
        subject: `${isSchool ? 'School Program' : 'AgriTech'} Quotation ${record.quote_no} — ${companyName}`,
        filename: `${record.quote_no}_Quotation.pdf`,
        body: `Dear ${record.customer_name},\n\nGreetings from ${companyName}.\n\nPlease find attached our official ${record.category} Quotation (${record.quote_no}) for "${record.project_title}".\n\nQuotation Summary:\n- Quotation Number: ${record.quote_no}\n- Quotation Date: ${record.quote_date}\n- Valid Until: ${record.valid_until}\n- Total Quotation Value: Rs. ${Number(record.total_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n\nPlease review the attached PDF and reply with your confirmation to proceed.\n\nBest regards,\nFinance & Commercial Team\n${companyName}\nPhone: ${phone} | Email: ${email}`
      };
    }

    if (type === 'invoice') {
      return {
        to: recipientEmail || record.client_email || '',
        subject: `Official Invoice ${record.invoice_no} — Due ${record.due_date} (${companyName})`,
        filename: `${record.invoice_no}_Invoice.pdf`,
        body: `Dear ${record.customer_name},\n\nPlease find attached official Invoice ${record.invoice_no} from ${companyName}.\n\nInvoice Summary:\n- Invoice Number: ${record.invoice_no}\n- Invoice Date: ${record.invoice_date}\n- Due Date: ${record.due_date}\n- Total Amount: Rs. ${Number(record.total_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n- Amount Paid: Rs. ${Number(record.amount_paid || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n- Balance Payable: Rs. ${Number(record.balance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n\nAuthorized banking remittance details are included in the attached PDF. Please share the UTR/payment reference upon settlement.\n\nRegards,\nAccounts & Finance\n${companyName}\nPhone: ${phone} | Email: ${email}`
      };
    }

    return {
      to: recipientEmail || '',
      subject: `Payment Receipt ${record.receipt_no} — Thank You (${companyName})`,
      filename: `${record.receipt_no}_Receipt.pdf`,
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

  async function sendDocumentEmail({ type, recordId, to, subject, body, actorUser, customTransport = null }) {
    const cleanTo = String(to || '').trim();
    if (!cleanTo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
      return { ok: false, statusCode: 400, error: 'A valid recipient email address is required.' };
    }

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
    const docRef = record.doc_no || record.quote_no || record.invoice_no || record.receipt_no || `${type}-${recordId}`;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const smtpCfg = await getSmtpConfig({ includePassword: true });
    if (!customTransport && !smtpCfg.configured) {
      const errMsg = 'Email SMTP service is not configured yet. Please configure SMTP Host, Username, and App Password in Admin Control → Email Settings (or set SMTP_HOST, SMTP_USER, SMTP_PASS environment variables).';
      await run(
        `INSERT INTO email_logs (recipient, subject, doc_ref, doc_type, status, message_id, sent_at, record_type, record_id, attachment_name, sent_by, error_message)
         VALUES (?, ?, ?, ?, 'Failed', ?, ?, ?, ?, ?, ?, ?)`,
        [cleanTo, finalSubject, docRef, type, `failed_${Date.now()}`, now, type, recordId, tmpl.filename, actorUser?.name || 'System', errMsg]
      );
      await adminControl.logAuditEvent({
        userId: actorUser?.id,
        userName: actorUser?.name || 'System',
        userRole: actorUser?.role || 'System',
        action: 'SEND_EMAIL_FAILED',
        recordType: 'Email',
        recordId: `${type}-${recordId}`,
        documentNumber: docRef,
        details: `Email not sent to ${cleanTo}: SMTP not configured`,
        actionResult: 'Failed'
      });
      return { ok: false, statusCode: 503, error: errMsg, smtp_configured: false };
    }

    try {
      const transporter = customTransport || nodemailer.createTransport({
        host: smtpCfg.smtp_host,
        port: smtpCfg.smtp_port,
        secure: smtpCfg.smtp_secure,
        auth: { user: smtpCfg.smtp_user, pass: smtpCfg.smtp_pass }
      });

      const info = await transporter.sendMail({
        from: `"${smtpCfg.from_name}" <${smtpCfg.from_email}>`,
        replyTo: smtpCfg.reply_to,
        to: cleanTo,
        subject: finalSubject,
        text: finalBody,
        html: `<div style="font-family:Segoe UI,Arial,sans-serif;line-height:1.6;color:#111827;max-width:640px;">${finalBody.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</div>`,
        attachments: [
          {
            filename: tmpl.filename,
            content: pdfBuffer,
            contentType: 'application/pdf'
          }
        ]
      });

      const msgId = info.messageId || `smtp_${Date.now()}`;
      await run(
        `INSERT INTO email_logs (recipient, subject, doc_ref, doc_type, status, message_id, sent_at, record_type, record_id, attachment_name, sent_by, error_message)
         VALUES (?, ?, ?, ?, 'Sent', ?, ?, ?, ?, ?, ?, '')`,
        [cleanTo, finalSubject, docRef, type, msgId, now, type, recordId, tmpl.filename, actorUser?.name || 'System']
      );

      // Update quotation/invoice status to Sent if appropriate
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
        newValue: { to: cleanTo, subject: finalSubject, attachment: tmpl.filename, message_id: msgId },
        details: `Sent ${type} (${docRef}) with PDF attachment to ${cleanTo}`,
        actionResult: 'Success'
      });

      return { ok: true, status: 'Sent', message_id: msgId, attachment: tmpl.filename };
    } catch (err) {
      const errMsg = `SMTP delivery failed: ${err.message}`;
      await run(
        `INSERT INTO email_logs (recipient, subject, doc_ref, doc_type, status, message_id, sent_at, record_type, record_id, attachment_name, sent_by, error_message)
         VALUES (?, ?, ?, ?, 'Failed', ?, ?, ?, ?, ?, ?, ?)`,
        [cleanTo, finalSubject, docRef, type, `err_${Date.now()}`, now, type, recordId, tmpl.filename, actorUser?.name || 'System', errMsg]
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
      return { ok: false, statusCode: 502, error: errMsg };
    }
  }

  return {
    initEmailSchema,
    getSmtpConfig,
    buildEmailTemplate,
    resolveRecipientEmail,
    sendDocumentEmail
  };
}

module.exports = { createEmailService };
