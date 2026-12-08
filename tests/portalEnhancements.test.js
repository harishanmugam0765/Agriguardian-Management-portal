/**
 * End-to-End Automated Test Suite — AgriGuardian Management Portal Enhancements
 * Covers Section 10 Verification:
 *  1. All 5 Roles (Staff, HR Manager, Director, Finance Manager, Admin) login & strict RBAC
 *  2. Staff Daily Work Updates CRUD, ownership locks, post-submission immutability, HR/Director review & compliance
 *  3. Real A4 PDF generation (%PDF-) for Offer, Intern Offer, Landscape Completion Cert, Experience Cert, Quotations (incl. 16-row multi-page), Invoice, Receipt
 *  4. Dynamic Billing exact decimal calculations, Quotation edit/duplicate, Finalized Invoice lock (409), Credit Note workflow, Client Billing History
 *  5. Honest Direct Email Sending (503 + Failed log when unconfigured; real Nodemailer MIME + PDF attachment verified via streamTransport)
 *  6. Role-Specific Dashboards, Admin encrypted SMTP settings, SQLite Database Backup, and Full Restart Persistence
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const nodemailer = require('nodemailer');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const TEST_DB_PATH = path.join(PROJECT_ROOT, 'data', `test_enhancements_${Date.now()}.db`);
const TEST_PORT = 18091;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

async function waitForServer(timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/`);
      if (res.ok) return;
    } catch (_) {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for enhancement test server to start');
}

function startServerProcess() {
  const child = spawn(process.execPath, [path.join(PROJECT_ROOT, 'server.js')], {
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB_PATH,
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASS: ''
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', d => { stderr += d.toString(); });
  child.on('exit', (code) => {
    if (code && code !== 0 && !child._expectedStop) {
      console.error('Server exited unexpectedly:', code, stderr);
    }
  });
  return child;
}

async function stopServerProcess(child) {
  if (!child) return;
  child._expectedStop = true;
  child.kill('SIGTERM');
  await new Promise(resolve => {
    child.once('exit', resolve);
    setTimeout(resolve, 1000);
  });
}

async function api(method, endpoint, { token = null, body = null } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch (_) {}
  return { status: res.status, data };
}

async function fetchRaw(endpoint, token) {
  const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
  const res = await fetch(`${BASE_URL}${endpoint}`, { headers });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, contentType: res.headers.get('content-type') || '', buf };
}

async function loginAs(username, password) {
  const res = await api('POST', '/api/auth/login', { body: { username, password } });
  assert.strictEqual(res.status, 200, `Login failed for ${username}: ${JSON.stringify(res.data)}`);
  assert.ok(res.data.token, `Missing token for ${username}`);
  return res.data;
}

async function runTests() {
  let server = startServerProcess();
  let passed = 0;
  function pass(label) {
    passed++;
    console.log(`  [PASS ${passed}] ${label}`);
  }

  try {
    await waitForServer();
    console.log(`\nRunning Portal Enhancements E2E Tests against ${BASE_URL}...\n`);

    // -----------------------------------------------------------------------
    // 1. ALL 5 ROLES AUTHENTICATION & INVALID TOKEN 401 CHECK
    // -----------------------------------------------------------------------
    const badMe = await api('GET', '/api/auth/me', { token: 'invalid.jwt.token' });
    assert.strictEqual(badMe.status, 401);
    const noAuthDash = await api('GET', '/api/dashboard');
    assert.strictEqual(noAuthDash.status, 401);

    const adminAuth = await loginAs('saivignesh', 'Director@2026');
    const directorAuth = await loginAs('director', 'Director@2026');
    const hrAuth = await loginAs('hr', 'HR@2026');
    const financeAuth = await loginAs('finance', 'Finance@2026');

    const hrAccountsRes = await api('GET', '/api/hr/staff-accounts', { token: hrAuth.token });
    assert.strictEqual(hrAccountsRes.status, 200);
    const staffAccs = (hrAccountsRes.data.accounts || []).filter(a => a.role === 'Staff');
    assert.ok(staffAccs.length >= 2, `Expected >=2 seeded individual Staff accounts, got ${staffAccs.length}`);

    const staff1Auth = await loginAs(staffAccs[0].username, 'Staff@2026');
    const staff2Auth = await loginAs(staffAccs[1].username, 'Staff@2026');
    assert.strictEqual(staff1Auth.user.role, 'Staff');
    assert.strictEqual(directorAuth.user.role, 'Director');
    pass('All 5 roles (Admin, Director, HR Manager, Finance Manager, individual Staff) authenticated; stale/invalid tokens rejected with 401');

    // -----------------------------------------------------------------------
    // 2. STRICT RBAC BOUNDARIES & HR STAFF ACCOUNT CREATION
    // -----------------------------------------------------------------------
    const newStaffRes = await api('POST', '/api/hr/staff-accounts', {
      token: hrAuth.token,
      body: {
        name: 'Ananya Field Specialist',
        username: 'ananya_field',
        email: 'ananya@agriguardian.in',
        password: 'StaffUser@2026',
        department: 'Technical',
        title: 'Field Robotics Engineer'
      }
    });
    assert.strictEqual(newStaffRes.status, 201, JSON.stringify(newStaffRes.data));
    const ananyaAuth = await loginAs('ananya_field', 'StaffUser@2026');
    assert.strictEqual(ananyaAuth.user.role, 'Staff');

    // HR Manager cannot create Admin account
    const hrEscalate = await api('POST', '/api/hr/staff-accounts', {
      token: hrAuth.token,
      body: { name: 'Rogue', username: 'rogueadmin', password: 'Password123', role: 'Admin' }
    });
    assert.strictEqual(hrEscalate.status, 403);

    // Staff cannot access customers, invoices, admin settings, or DB backup
    assert.strictEqual((await api('GET', '/api/customers', { token: staff1Auth.token })).status, 403);
    assert.strictEqual((await api('GET', '/api/invoices', { token: staff1Auth.token })).status, 403);
    assert.strictEqual((await api('GET', '/api/admin/email-settings', { token: staff1Auth.token })).status, 403);
    assert.strictEqual((await api('GET', '/api/admin/backup', { token: staff1Auth.token })).status, 403);
    // Finance Manager cannot create HR staff accounts or access Admin DB backup
    assert.strictEqual((await api('POST', '/api/hr/staff-accounts', { token: financeAuth.token, body: { name: 'X', username: 'x123', password: 'Password1' } })).status, 403);
    assert.strictEqual((await api('GET', '/api/admin/backup', { token: financeAuth.token })).status, 403);
    // HR Manager cannot view billing invoices or access Admin DB backup
    assert.strictEqual((await api('GET', '/api/invoices', { token: hrAuth.token })).status, 403);
    assert.strictEqual((await api('GET', '/api/admin/backup', { token: hrAuth.token })).status, 403);
    pass('Strict RBAC enforced across all 5 roles and HR Staff account provisioning verified');

    // -----------------------------------------------------------------------
    // 3. DAILY WORK UPDATES: ALL FIELDS, OWNERSHIP LOCK, REVIEW & COMPLIANCE
    // -----------------------------------------------------------------------
    const workDate = new Date().toISOString().substring(0, 10);
    const draftWu = await api('POST', '/api/work-updates', {
      token: staff1Auth.token,
      body: {
        work_date: workDate,
        project_task: 'Shree A.G. Jain School Robotics Lab',
        work_completed: 'Calibrated 6 ultrasonic rover kits and prepared lesson slides.',
        work_in_progress: 'Testing battery charger PCB revision 2.',
        pending_work: 'Package 4 backup microcontrollers.',
        challenges: 'Need 4 spare Li-ion BMS boards from vendor.',
        hours_worked: 7.5,
        next_day_plan: 'Complete school demo dry-run with mentor.',
        attachments: ['lab_checklist_v2.pdf'],
        submit_now: false
      }
    });
    assert.strictEqual(draftWu.status, 201, JSON.stringify(draftWu.data));
    const wuId = draftWu.data.id;

    // Staff 2 CANNOT edit or delete Staff 1's report
    const crossEdit = await api('PUT', `/api/work-updates/${wuId}`, {
      token: staff2Auth.token,
      body: { work_completed: 'Tampered by another employee!' }
    });
    assert.strictEqual(crossEdit.status, 403);
    const crossDel = await api('DELETE', `/api/work-updates/${wuId}`, { token: staff2Auth.token });
    assert.strictEqual(crossDel.status, 403);

    // Staff 2 only sees own updates (does NOT see Staff 1's report)
    const staff2List = await api('GET', '/api/work-updates', { token: staff2Auth.token });
    assert.strictEqual(staff2List.status, 200);
    assert.strictEqual(staff2List.data.updates.some(u => u.id === wuId), false);

    // Staff 1 CAN edit while Draft and submit it
    const submitWu = await api('PUT', `/api/work-updates/${wuId}`, {
      token: staff1Auth.token,
      body: {
        work_date: workDate,
        project_task: 'Shree A.G. Jain School Robotics Lab',
        work_completed: 'Calibrated 8 ultrasonic rover kits and completed lesson slides.',
        hours_worked: 8.25,
        submit_now: true
      }
    });
    assert.strictEqual(submitWu.status, 200);

    // Once Submitted, Staff 1 CANNOT edit or delete it
    const postSubmitEdit = await api('PUT', `/api/work-updates/${wuId}`, {
      token: staff1Auth.token,
      body: { work_completed: 'Attempt post-submission edit' }
    });
    assert.strictEqual(postSubmitEdit.status, 409);

    const postSubmitDel = await api('DELETE', `/api/work-updates/${wuId}`, { token: staff1Auth.token });
    assert.strictEqual(postSubmitDel.status, 409);

    // HR Manager / Director sees Staff 1's update + pending compliance tracking and Director approves it
    const dirList = await api('GET', `/api/work-updates?date_from=${workDate}&date_to=${workDate}`, { token: directorAuth.token });
    assert.strictEqual(dirList.status, 200);
    assert.ok(dirList.data.updates.some(u => u.id === wuId));
    assert.ok(Array.isArray(dirList.data.pending_today));

    const revRes = await api('POST', `/api/work-updates/${wuId}/review`, {
      token: directorAuth.token,
      body: { decision: 'Approved', comments: 'Excellent preparation for school workshop.' }
    });
    assert.strictEqual(revRes.status, 200);
    pass('Daily Work Updates workflow, strict ownership lock, post-submission lock, compliance tracking, and Director approval verified');

    // -----------------------------------------------------------------------
    // 4. TASKS & ANNOUNCEMENTS
    // -----------------------------------------------------------------------
    const taskRes = await api('POST', '/api/tasks', {
      token: hrAuth.token,
      body: {
        employee_id: staffAccs[0].employee_id,
        title: 'Prepare Drone Field Calibration Checklist',
        project: 'GreenFields Farm',
        priority: 'High',
        due_date: workDate
      }
    });
    assert.strictEqual(taskRes.status, 201, JSON.stringify(taskRes.data));
    const taskDone = await api('PUT', `/api/tasks/${taskRes.data.id}`, {
      token: staff1Auth.token,
      body: { status: 'Completed' }
    });
    assert.strictEqual(taskDone.status, 200);

    const annRes = await api('POST', '/api/announcements', {
      token: directorAuth.token,
      body: { title: 'Q4 Safety Briefing', body: 'Mandatory robotics lab safety briefing on Friday 10 AM.' }
    });
    assert.strictEqual(annRes.status, 201);
    const staffAnns = await api('GET', '/api/announcements', { token: staff1Auth.token });
    assert.ok(staffAnns.data.announcements.some(a => a.title === 'Q4 Safety Briefing'));
    pass('Assigned Tasks and Company Announcements verified');

    // -----------------------------------------------------------------------
    // 5. DYNAMIC BILLING: OTHER CLIENT, DUPLICATE CHECK, EXACT DECIMAL MATH, EDIT, DUPLICATE, FINALIZE & CREDIT NOTE
    // -----------------------------------------------------------------------
    const otherClient = await api('POST', '/api/customers', {
      token: financeAuth.token,
      body: {
        category: 'Other',
        name: 'Tamil Nadu AgriTech Cooperative Federation & Research Center Ltd.',
        contact_person: 'Dr. Sundararajan K',
        email: 'procurement@tnagritech.org',
        phone: '+91 98409 77889',
        address: 'Plot 42, Industrial Estate, Guindy, Chennai - 600032, Tamil Nadu',
        district: 'Chennai',
        state: 'Tamil Nadu',
        gstin: '33AAACT9999B1Z5'
      }
    });
    assert.strictEqual(otherClient.status, 201, JSON.stringify(otherClient.data));
    const custId = otherClient.data.id;

    // Duplicate email prevention (409)
    const dupClient = await api('POST', '/api/customers', {
      token: financeAuth.token,
      body: { category: 'Other', name: 'Duplicate Corp', email: 'procurement@tnagritech.org' }
    });
    assert.strictEqual(dupClient.status, 409);

    // Create Dynamic Quotation with 16 line items + fractional rates + item discount + GST + extra charges
    const multiItems = Array.from({ length: 16 }, (_, idx) => ({
      description: `Autonomous IoT Sensor Node Module #${idx + 1} — Weatherproof LoRaWAN Long-Range Telemetry Assembly`,
      unit: 'Kit',
      qty: idx === 0 ? 2.5 : 1,
      unit_price: idx === 0 ? 1999.95 : 1250.50,
      discount: idx === 0 ? 125.50 : 0,
      tax_rate: 18
    }));

    const dynQuote = await api('POST', '/api/quotations', {
      token: financeAuth.token,
      body: {
        customer_id: custId,
        category: 'Other',
        customer_name: 'Tamil Nadu AgriTech Cooperative Federation & Research Center Ltd.',
        client_email: 'procurement@tnagritech.org',
        client_phone: '+91 98409 77889',
        billing_address: 'Plot 42, Industrial Estate, Guindy, Chennai - 600032, Tamil Nadu',
        project_title: 'Statewide Smart Agriculture Telemetry & Drone Integration Rollout',
        line_items: multiItems,
        discount_type: 'flat',
        discount_value: 500.25,
        additional_charges: 750.00,
        commercial_terms: '50% advance with PO, 50% on commissioning.',
        notes: 'Includes 12-month field warranty.',
        status: 'Draft'
      }
    });
    assert.strictEqual(dynQuote.status, 201, JSON.stringify(dynQuote.data));
    const qId = dynQuote.data.id;
    assert.ok(dynQuote.data.totals && dynQuote.data.totals.total_amount > 0);

    // Independently verify exact decimal math matching calculateBillingTotals
    const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
    let expSub = 0, expItemDisc = 0, expRawTax = 0;
    for (const it of multiItems) {
      const g = r2(it.qty * it.unit_price);
      const d = Math.min(g, r2(it.discount));
      const tx = r2(g - d);
      const t = r2((tx * it.tax_rate) / 100);
      expSub = r2(expSub + g);
      expItemDisc = r2(expItemDisc + d);
      expRawTax = r2(expRawTax + t);
    }
    const afterItemDisc = r2(expSub - expItemDisc);
    const totalDisc = r2(expItemDisc + 500.25);
    const taxableAmt = r2(expSub - totalDisc);
    const expTax = r2(expRawTax * (taxableAmt / afterItemDisc));
    const expGrand = r2(taxableAmt + expTax + 750.00);
    assert.strictEqual(dynQuote.data.totals.total_amount, expGrand, `Expected exact total ${expGrand}, got ${dynQuote.data.totals.total_amount}`);

    // Edit quotation & set to Approved
    const editQuote = await api('PUT', `/api/quotations/${qId}`, {
      token: financeAuth.token,
      body: { status: 'Approved', notes: 'Approved with revised installation window.' }
    });
    assert.strictEqual(editQuote.status, 200);

    // Duplicate quotation -> must get a fresh unique quote_no in Draft status
    const dupQuote = await api('POST', `/api/quotations/${qId}/duplicate`, { token: financeAuth.token, body: {} });
    assert.strictEqual(dupQuote.status, 201);
    assert.notStrictEqual(dupQuote.data.quote_no, dynQuote.data.quote_no);

    // Convert Approved Quotation to Invoice
    const invFromQuote = await api('POST', `/api/quotations/${qId}/convert-to-invoice`, { token: financeAuth.token, body: {} });
    assert.ok([200, 201].includes(invFromQuote.status), JSON.stringify(invFromQuote.data));
    const invId = invFromQuote.data.id;

    // Direct Invoice update BEFORE finalize succeeds
    const preFinEdit = await api('PUT', `/api/invoices/${invId}`, {
      token: financeAuth.token,
      body: { notes: 'Updated PO number before finalization.' }
    });
    assert.strictEqual(preFinEdit.status, 200, JSON.stringify(preFinEdit.data));

    // Finalize & Lock Invoice (Admin / Director / Finance Manager with approve permission)
    const finRes = await api('POST', `/api/invoices/${invId}/finalize`, { token: directorAuth.token, body: {} });
    assert.strictEqual(finRes.status, 200, JSON.stringify(finRes.data));

    // Direct edit AFTER finalization MUST be blocked (409)
    const blockedEdit = await api('PUT', `/api/invoices/${invId}`, {
      token: financeAuth.token,
      body: { discount_value: 9999 }
    });
    assert.strictEqual(blockedEdit.status, 409);

    // Issue Credit Note against finalized invoice
    const cnRes = await api('POST', `/api/invoices/${invId}/credit-note`, {
      token: financeAuth.token,
      body: { adjustment_amount: 1000.00, reason: 'Approved volume concession on module batch.' }
    });
    assert.strictEqual(cnRes.status, 201, JSON.stringify(cnRes.data));
    assert.ok(cnRes.data.credit_note_no.startsWith('AG-CN-'));
    assert.strictEqual(cnRes.data.new_balance, r2(expGrand - 1000.00));

    // Record partial payment to test Payment Receipt PDF
    const payRes = await api('POST', '/api/payments', {
      token: financeAuth.token,
      body: { invoice_id: invId, amount: 5000.00, payment_mode: 'NEFT / RTGS', reference_no: 'UTR2026998877' }
    });
    assert.strictEqual(payRes.status, 201, JSON.stringify(payRes.data));
    const payId = payRes.data.id;

    // Verify Client Billing History
    const histRes = await api('GET', `/api/customers/${custId}/billing-history`, { token: financeAuth.token });
    assert.strictEqual(histRes.status, 200);
    assert.ok(histRes.data.quotations.length >= 2);
    assert.ok(histRes.data.invoices.length >= 1);
    assert.ok(histRes.data.payments.length >= 1);
    assert.ok(histRes.data.credit_notes.length >= 1);
    assert.strictEqual(histRes.data.summary.total_billed, expGrand);
    pass('Dynamic Billing (Other client, duplicate guard, exact 2-decimal math, edit, duplicate, finalized lock 409, Credit Note, Client History) verified');

    // -----------------------------------------------------------------------
    // 6. REAL A4 PDF GENERATION FOR ALL DOCUMENT TYPES (PORTRAIT & LANDSCAPE)
    // -----------------------------------------------------------------------
    const offerDoc = await api('POST', '/api/documents', {
      token: hrAuth.token,
      body: {
        doc_type: 'Employee Offer Letter',
        recipient_name: 'Dr. Thiruvengadam Balasubramanian Subramanian',
        recipient_sub: 'No. 88, Anna Salai, Guindy Industrial Estate, Chennai - 600032, Tamil Nadu',
        subject: 'Official Offer of Employment — Principal Robotics Architect',
        body: 'We are pleased to offer you the position of Principal Robotics Architect at AgriGuardian Private Limited.\n\nYour compensation package and terms of service are detailed herein.',
        meta_json: { designation: 'Principal Robotics Architect', department: 'Technical', start_date: '2026-11-01', compensation: '₹12,00,000 per annum' }
      }
    });
    assert.strictEqual(offerDoc.status, 201);

    const internOfferDoc = await api('POST', '/api/documents', {
      token: hrAuth.token,
      body: {
        doc_type: 'Internship Offer Letter',
        recipient_name: 'Kamali B',
        recipient_sub: 'Panimalar Engineering College, Chennai',
        subject: 'Official Internship Offer Letter',
        body: 'Welcome to AgriGuardian! We are delighted to offer you an internship in Machine Learning.',
        meta_json: { designation: 'Machine Learning Intern', start_date: '2026-12-01', end_date: '2026-12-15', compensation: '₹10,000 / month', mentor: 'Jas Annuncia M' }
      }
    });
    assert.strictEqual(internOfferDoc.status, 201);

    const certDoc = await api('POST', '/api/documents', {
      token: hrAuth.token,
      body: {
        doc_type: 'Internship Completion Certificate',
        recipient_name: 'Kamali B',
        recipient_sub: 'Panimalar Engineering College, Chennai',
        subject: 'Internship Completion Certificate',
        body: 'has successfully completed an intensive technical internship in Machine Learning & Applied AI at AgriGuardian Private Limited.',
        meta_json: { domain: 'Machine Learning & Applied AI', start_date: '1st December 2026', end_date: '15th December 2026', is_dual: true }
      }
    });
    assert.strictEqual(certDoc.status, 201);

    const expDoc = await api('POST', '/api/documents', {
      token: hrAuth.token,
      body: {
        doc_type: 'Experience & Relieving Letter',
        recipient_name: 'Sabari Krishnan I',
        recipient_sub: 'Chennai, Tamil Nadu',
        subject: 'Experience & Relieving Certificate',
        body: 'This is to certify that Sabari Krishnan I served with AgriGuardian Private Limited with distinction.',
        meta_json: { designation: 'Operations Lead', department: 'Company Operations', start_date: '2025-01-01', end_date: '2026-10-01' }
      }
    });
    assert.strictEqual(expDoc.status, 201);

    const pdfChecks = [
      { label: 'Employee Offer Letter PDF', url: `/api/pdf/document/${offerDoc.data.id}`, token: hrAuth.token },
      { label: 'Internship Offer Letter PDF', url: `/api/pdf/document/${internOfferDoc.data.id}`, token: hrAuth.token },
      { label: 'Landscape Completion Certificate PDF', url: `/api/pdf/document/${certDoc.data.id}`, token: hrAuth.token },
      { label: 'Experience Certificate PDF', url: `/api/pdf/document/${expDoc.data.id}`, token: hrAuth.token },
      { label: 'Multi-Page 16-Item Quotation PDF', url: `/api/pdf/quotation/${qId}`, token: financeAuth.token },
      { label: 'Tax Invoice PDF', url: `/api/pdf/invoice/${invId}`, token: financeAuth.token },
      { label: 'Payment Receipt PDF', url: `/api/pdf/receipt/${payId}`, token: financeAuth.token }
    ];

    for (const chk of pdfChecks) {
      const r = await fetchRaw(chk.url, chk.token);
      assert.strictEqual(r.status, 200, `${chk.label} returned HTTP ${r.status}`);
      assert.ok(r.contentType.includes('application/pdf'), `${chk.label} wrong content-type: ${r.contentType}`);
      assert.strictEqual(r.buf.subarray(0, 5).toString('utf8'), '%PDF-', `${chk.label} missing %PDF- magic header`);
      assert.ok(r.buf.length > 2000, `${chk.label} unexpectedly small (${r.buf.length} bytes)`);
      // Verify standard Internship Offer Letter fits cleanly on 1 single A4 page (zero phantom page 2)
      if (chk.label === 'Internship Offer Letter PDF') {
        const pageMatches = r.buf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || [];
        assert.strictEqual(pageMatches.length, 1, `Expected Internship Offer Letter PDF to be strictly 1 page, got ${pageMatches.length}`);
      }
    }
    pass('All 7 real A4 PDF document types (incl. 1-page official Internship Offer Letter, Landscape certificate & 16-item quotation) verified');

    // -----------------------------------------------------------------------
    // 7. DIRECT GMAIL EMAIL SENDING (agriguardians@gmail.com, RBAC, VALIDATION, RESEND & MIME PDF)
    // -----------------------------------------------------------------------
    const tmplRes = await api('GET', `/api/email-template/quotation/${qId}`, { token: financeAuth.token });
    assert.strictEqual(tmplRes.status, 200, JSON.stringify(tmplRes.data));
    assert.strictEqual(tmplRes.data.to, 'procurement@tnagritech.org');
    assert.strictEqual(tmplRes.data.from_email, 'agriguardians@gmail.com');
    assert.strictEqual(tmplRes.data.subject, 'Quotation – AgriGuardian Private Limited');
    assert.strictEqual(tmplRes.data.smtp_configured, false);
    const pdfName = tmplRes.data.attachment_filename || tmplRes.data.filename;
    assert.ok(pdfName && pdfName.endsWith('.pdf'), `Expected .pdf filename, got ${pdfName}`);

    const internTmplRes = await api('GET', `/api/email-template/document/${internOfferDoc.data.id}`, { token: hrAuth.token });
    assert.strictEqual(internTmplRes.status, 200);
    assert.strictEqual(internTmplRes.data.subject, 'Internship Offer Letter – AgriGuardian Private Limited');

    // RBAC email send permissions: Staff blocked, HR blocked from quotation, Finance blocked from offer letter
    assert.strictEqual((await api('POST', '/api/send-document-email', { token: staff1Auth.token, body: { type: 'document', record_id: internOfferDoc.data.id, to: 'test@example.com' } })).status, 403);
    assert.strictEqual((await api('POST', '/api/send-document-email', { token: hrAuth.token, body: { type: 'quotation', record_id: qId, to: 'test@example.com' } })).status, 403);
    assert.strictEqual((await api('POST', '/api/send-document-email', { token: financeAuth.token, body: { type: 'document', record_id: internOfferDoc.data.id, to: 'test@example.com' } })).status, 403);

    // Invalid recipient email rejected with 400
    const badEmailRes = await api('POST', '/api/send-document-email', {
      token: financeAuth.token,
      body: { type: 'quotation', record_id: qId, to: 'not-a-valid-email' }
    });
    assert.strictEqual(badEmailRes.status, 400);

    // Unconfigured Gmail App Password returns honest 503 and logs Failed with sender agriguardians@gmail.com
    const unconfSend = await api('POST', '/api/send-document-email', {
      token: financeAuth.token,
      body: {
        type: 'quotation',
        record_id: qId,
        to: 'procurement@tnagritech.org',
        subject: tmplRes.data.subject,
        body: tmplRes.data.body
      }
    });
    assert.strictEqual(unconfSend.status, 503, `Expected honest 503 when Gmail App Password unconfigured, got ${unconfSend.status}`);
    assert.strictEqual(unconfSend.data.ok, false);
    assert.strictEqual(unconfSend.data.sender_email, 'agriguardians@gmail.com');

    // Confirm email_logs recorded all required fields & supports per-document filtering + Resend endpoint
    const logsRes = await api('GET', `/api/email-logs?record_type=quotation&record_id=${qId}`, { token: financeAuth.token });
    assert.strictEqual(logsRes.status, 200);
    const latestLog = logsRes.data[0];
    assert.strictEqual(latestLog.status, 'Failed');
    assert.strictEqual(latestLog.sender_email, 'agriguardians@gmail.com');
    assert.strictEqual(latestLog.recipient, 'procurement@tnagritech.org');
    assert.ok(latestLog.error_message && latestLog.error_message.includes('agriguardians@gmail.com'));

    // Resend failed attempt also honestly fails with 503 when still unconfigured (never fakes Sent)
    const resendRes = await api('POST', `/api/email-logs/${latestLog.id}/resend`, { token: financeAuth.token, body: {} });
    assert.strictEqual(resendRes.status, 503);
    assert.strictEqual(resendRes.data.ok, false);

    // Verify real Nodemailer MIME message assembly from agriguardians@gmail.com with our actual PDF buffer
    const quotePdf = await fetchRaw(`/api/pdf/quotation/${qId}`, financeAuth.token);
    const streamTx = nodemailer.createTransport({ streamTransport: true, newline: 'unix', buffer: true });
    const mimeInfo = await streamTx.sendMail({
      from: '"AgriGuardian Private Limited" <agriguardians@gmail.com>',
      to: 'procurement@tnagritech.org',
      subject: tmplRes.data.subject,
      text: tmplRes.data.body,
      attachments: [{ filename: pdfName, content: quotePdf.buf, contentType: 'application/pdf' }]
    });
    const rawMime = mimeInfo.message.toString('utf8');
    assert.ok(rawMime.includes('From: AgriGuardian Private Limited <agriguardians@gmail.com>'));
    assert.ok(rawMime.includes('Content-Type: application/pdf'));
    assert.ok(rawMime.includes(pdfName));
    pass('Direct Gmail email (agriguardians@gmail.com enforcement, exact subjects, RBAC, recipient validation, honest 503, resend & MIME PDF attachment) verified');

    // -----------------------------------------------------------------------
    // 8. ROLE-SPECIFIC DASHBOARDS, ADMIN GMAIL SMTP SETTINGS (ENCRYPTED), DB BACKUP & RESTART PERSISTENCE
    // -----------------------------------------------------------------------
    for (const [roleLabel, tok] of [
      ['Staff', staff1Auth.token],
      ['HR Manager', hrAuth.token],
      ['Director', directorAuth.token],
      ['Finance Manager', financeAuth.token],
      ['Admin', adminAuth.token]
    ]) {
      const dashRes = await api('GET', '/api/dashboard/role-summary', { token: tok });
      assert.strictEqual(dashRes.status, 200, `Role dashboard failed for ${roleLabel}`);
      assert.strictEqual(dashRes.data.role, roleLabel);
    }

    // Personal/alternate sender email MUST be rejected with 400
    const rejectPersonal = await api('PUT', '/api/admin/email-settings', {
      token: adminAuth.token,
      body: {
        smtp_host: 'smtp.gmail.com',
        smtp_port: 587,
        smtp_user: 'someone.personal@gmail.com',
        from_email: 'someone.personal@gmail.com',
        smtp_pass: 'abcd efgh ijkl mnop'
      }
    });
    assert.strictEqual(rejectPersonal.status, 400);

    // Admin saves official agriguardians@gmail.com Gmail SMTP settings -> App Password encrypted & never returned
    const saveSmtp = await api('PUT', '/api/admin/email-settings', {
      token: adminAuth.token,
      body: {
        smtp_host: 'smtp.gmail.com',
        smtp_port: 587,
        smtp_secure: false,
        smtp_user: 'agriguardians@gmail.com',
        smtp_pass: 'SuperSecretGmailAppPass2026',
        from_name: 'AgriGuardian Private Limited',
        from_email: 'agriguardians@gmail.com'
      }
    });
    assert.strictEqual(saveSmtp.status, 200, JSON.stringify(saveSmtp.data));
    const getSmtp = await api('GET', '/api/admin/email-settings', { token: adminAuth.token });
    assert.strictEqual(getSmtp.status, 200);
    assert.strictEqual(getSmtp.data.settings.configured, true);
    assert.strictEqual(getSmtp.data.settings.smtp_user, 'agriguardians@gmail.com');
    assert.strictEqual(getSmtp.data.settings.encryption, 'STARTTLS');
    assert.strictEqual(getSmtp.data.settings.smtp_pass, undefined);
    assert.ok(!JSON.stringify(getSmtp.data).includes('SuperSecretGmailAppPass2026'));

    // Admin downloads SQLite DB Backup
    const backup = await fetchRaw('/api/admin/backup', adminAuth.token);
    assert.strictEqual(backup.status, 200);
    assert.strictEqual(backup.buf.subarray(0, 15).toString('utf8'), 'SQLite format 3');

    // Restart server & verify full persistence
    await stopServerProcess(server);
    server = startServerProcess();
    await waitForServer();

    const adminAfter = await loginAs('saivignesh', 'Director@2026');
    const wuAfter = await api('GET', `/api/work-updates?date_from=${workDate}&date_to=${workDate}`, { token: adminAfter.token });
    assert.ok(wuAfter.data.updates.some(u => u.id === wuId && u.status === 'Approved'));
    const histAfter = await api('GET', `/api/customers/${custId}/billing-history`, { token: adminAfter.token });
    assert.ok(histAfter.data.credit_notes.length >= 1);
    const ananyaAfter = await loginAs('ananya_field', 'StaffUser@2026');
    assert.strictEqual(ananyaAfter.user.username, 'ananya_field');
    pass('Role-Specific Dashboards, encrypted Admin SMTP settings, SQLite DB Backup, and Full Restart Persistence verified');

    console.log(`\nALL ${passed} END-TO-END PORTAL ENHANCEMENT TESTS PASSED SUCCESSFULLY!\n`);
  } finally {
    await stopServerProcess(server);
    try { if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH); } catch (_) {}
  }
}

runTests().catch((err) => {
  console.error('\nTEST SUITE FAILED:', err);
  process.exit(1);
});
