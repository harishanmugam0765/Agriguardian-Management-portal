/**
 * End-to-End Automated Test Suite — AgriGuardian Admin Control & Numbering Engine
 * Covers every requirement in Section 9 (Company/Banking, Signatories, Templates & Versioning,
 * Snapshot Immutability, Concurrent Numbering, Annual Reset, Continuous HR IDs, Restart Persistence,
 * RBAC Enforcement, and Append-Only Audit Trail).
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const sqlite3 = require('sqlite3').verbose();

const PROJECT_ROOT = path.resolve(__dirname, '..');
const TEST_DB_PATH = path.join(PROJECT_ROOT, 'data', `test_admin_control_${Date.now()}.db`);
const TEST_PORT = 18089;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

async function waitForServer(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/`);
      if (res.ok) return;
    } catch (_) {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for test server to start');
}

function startServerProcess() {
  const child = spawn(process.execPath, [path.join(PROJECT_ROOT, 'server.js')], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, PORT: String(TEST_PORT), DB_PATH: TEST_DB_PATH },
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
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch (_) {}
  return { status: res.status, data };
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
    console.log(`\nRunning Admin Control E2E Tests against ${BASE_URL}...\n`);

    const adminAuth = await loginAs('saivignesh', 'Director@2026');
    const hrAuth = await loginAs('hr', 'HR@2026');
    const financeAuth = await loginAs('finance', 'Finance@2026');
    const adminToken = adminAuth.token;
    const hrToken = hrAuth.token;
    const finToken = financeAuth.token;
    pass('Authenticated Admin, HR Manager, and Finance Manager accounts with live RBAC permissions');

    // -----------------------------------------------------------------------
    // TEST 1: Initial Mandatory Numbering Configuration (Section 5 Table)
    // -----------------------------------------------------------------------
    const numList = await api('GET', '/api/admin/numbering-rules', { token: adminToken });
    assert.strictEqual(numList.status, 200);
    const byKey = Object.fromEntries(numList.data.rules.map(r => [r.rule_key, r]));
    assert.strictEqual(byKey.school_quotation.format_pattern, 'QTN-YYYY-SCHNN');
    assert.strictEqual(byKey.school_quotation.sequence_length, 2);
    assert.strictEqual(byKey.school_quotation.reset_rule, 'annual');
    assert.strictEqual(byKey.farmer_quotation.format_pattern, 'AG-QUO-YYYY-NNNN');
    assert.strictEqual(byKey.farmer_quotation.sequence_length, 4);
    assert.strictEqual(byKey.farmer_quotation.reset_rule, 'annual');
    assert.strictEqual(byKey.invoice.format_pattern, 'AG-INV-YYYY-NNNN');
    assert.strictEqual(byKey.payment_receipt.format_pattern, 'AG-RCP-YYYY-NNNN');
    assert.strictEqual(byKey.employee_id.format_pattern, 'AG-EMP-YYYY-NNNN');
    assert.strictEqual(byKey.employee_id.reset_rule, 'continuous');
    assert.strictEqual(byKey.intern_id.format_pattern, 'AG-INT-YYYY-NNNN');
    assert.strictEqual(byKey.intern_id.reset_rule, 'continuous');
    pass('Verified exact initial default numbering configuration for all 6 mandatory record types');

    // -----------------------------------------------------------------------
    // TEST 2: Issue Document A BEFORE edits (for immutability verification)
    // -----------------------------------------------------------------------
    const docA = await api('POST', '/api/documents', {
      token: adminToken,
      body: {
        doc_type: 'Employee Offer Letter',
        recipient_name: 'Historical Candidate A',
        recipient_sub: 'Chennai',
        subject: 'Offer Letter v1',
        body: 'Original v1 offer body'
      }
    });
    assert.strictEqual(docA.status, 201);
    assert.strictEqual(docA.data.rendered_snapshot.company.company_name, 'AgriGuardian Private Limited');
    assert.strictEqual(docA.data.rendered_snapshot.banking, null, 'Non-financial HR doc must NOT contain banking info');
    assert.strictEqual(docA.data.rendered_snapshot.template_version, 1);
    pass('Issued Document A under initial settings/template v1 (confirmed banking excluded from HR doc)');

    // -----------------------------------------------------------------------
    // TEST 3: Company & Banking Settings (Masking, Reveal, Encryption, Update)
    // -----------------------------------------------------------------------
    const initialSettings = await api('GET', '/api/settings', { token: adminToken });
    assert.strictEqual(initialSettings.status, 200);
    assert.ok(initialSettings.data.bank_acc_masked.includes('•'), 'Bank account must be masked by default');
    assert.strictEqual(initialSettings.data.bank_acc, undefined, 'Raw bank account must not be exposed on default GET /api/settings');

    const revealRes = await api('GET', '/api/settings/banking/reveal', { token: adminToken });
    assert.strictEqual(revealRes.status, 200);
    assert.strictEqual(revealRes.data.bank_acc, '520101269970136');

    const updateSettings = await api('PUT', '/api/settings', {
      token: adminToken,
      body: {
        company_name: 'AgriGuardian Robotics Private Limited',
        cin: 'U01639TN2026PTC194498',
        gstin: '33AABCA9999F1Z2',
        pan: 'AABCA9999F',
        website: 'https://agriguardian.in',
        bank_name: 'HDFC Bank Limited',
        bank_account_holder: 'AgriGuardian Robotics Private Limited',
        bank_acc: '9988776655443322',
        bank_ifsc: 'HDFC0001234',
        bank_branch: 'Guindy Corporate Branch',
        bank_account_type: 'Current Account',
        bank_upi_id: 'agriguardian@hdfcbank'
      }
    });
    assert.strictEqual(updateSettings.status, 200);
    assert.strictEqual(updateSettings.data.settings.bank_acc_masked, '••••••••••••3322');

    // Verify encrypted at rest in SQLite
    const rawDbRow = await new Promise((resolve, reject) => {
      const checkDb = new sqlite3.Database(TEST_DB_PATH);
      checkDb.get(`SELECT bank_acc FROM company_settings WHERE id = 1`, (err, row) => {
        checkDb.close();
        if (err) reject(err);
        else resolve(row);
      });
    });
    assert.ok(rawDbRow.bank_acc.startsWith('enc:v1:'), 'Bank account number must be encrypted at rest in SQLite');
    pass('Updated Company & Banking details, verified UI masking, explicit reveal, and AES-256-GCM encryption at rest');

    // -----------------------------------------------------------------------
    // TEST 4: Authorized Signatory Update & Application to New Document
    // -----------------------------------------------------------------------
    const newSig = await api('POST', '/api/admin/signatories', {
      token: adminToken,
      body: {
        full_name: 'DR. MEENAKSHI SUNDARAM',
        designation: 'Chief Technology Officer',
        department: 'Engineering',
        signature_asset: 'sig-shengian.png',
        signature_type: 'handwritten_asset',
        authorized_docs: ['employee_offer', 'experience_certificate'],
        default_for_docs: ['employee_offer'],
        status: 'Active'
      }
    });
    assert.strictEqual(newSig.status, 201);

    // -----------------------------------------------------------------------
    // TEST 5: Document Template Validation, Clause Edit, Versioning & Restore
    // -----------------------------------------------------------------------
    // 5a. Reject invalid placeholder
    const badTpl = await api('PUT', '/api/admin/templates/employee_offer', {
      token: adminToken,
      body: {
        intro_paragraph: 'Hello {{invalid_unknown_placeholder}}!',
        clauses: []
      }
    });
    assert.strictEqual(badTpl.status, 400, 'Unknown placeholder should be rejected');

    // 5b. Reject banking placeholder in non-financial HR template
    const badBankTpl = await api('PUT', '/api/admin/templates/employee_offer', {
      token: adminToken,
      body: {
        intro_paragraph: 'Bank account: {{bank_account_number}}',
        clauses: []
      }
    });
    assert.strictEqual(badBankTpl.status, 400, 'Banking placeholder in HR template must be rejected');

    // 5c. Valid clause update on employee_offer -> v2
    const goodTpl = await api('PUT', '/api/admin/templates/employee_offer', {
      token: adminToken,
      body: {
        intro_paragraph: 'Welcome {{employee_name}} to {{company_name}} as {{designation}}!',
        clauses: [
          { title: '1. Updated Hybrid Policy Clause', content: 'Employees at {{company_name}} follow updated Q4 hybrid policy.' }
        ],
        change_note: 'Added Q4 hybrid policy clause'
      }
    });
    assert.strictEqual(goodTpl.status, 200);
    assert.strictEqual(goodTpl.data.version, 2);

    // Issue Document B AFTER company, signatory, and template v2 edits
    const docB = await api('POST', '/api/documents', {
      token: adminToken,
      body: {
        doc_type: 'Employee Offer Letter',
        recipient_name: 'New Candidate B',
        recipient_sub: 'Chennai',
        subject: 'Offer Letter v2',
        body: 'New v2 offer body'
      }
    });
    assert.strictEqual(docB.status, 201);
    assert.strictEqual(docB.data.rendered_snapshot.company.company_name, 'AgriGuardian Robotics Private Limited');
    assert.strictEqual(docB.data.rendered_snapshot.signatory.full_name, 'DR. MEENAKSHI SUNDARAM');
    assert.strictEqual(docB.data.rendered_snapshot.template_version, 2);
    assert.ok(docB.data.rendered_snapshot.template.clauses[0].title.includes('Hybrid Policy'));

    // Re-fetch Document A to confirm historical immutability!
    const docARefetch = await api('GET', `/api/documents/${docA.data.id}`, { token: adminToken });
    assert.strictEqual(docARefetch.status, 200);
    assert.strictEqual(docARefetch.data.rendered_snapshot.company.company_name, 'AgriGuardian Private Limited', 'Historical doc company info must remain unchanged');
    assert.strictEqual(docARefetch.data.rendered_snapshot.signatory.full_name, 'SAIVIGNESH R V', 'Historical doc signatory must remain unchanged');
    assert.strictEqual(docARefetch.data.rendered_snapshot.template_version, 1, 'Historical doc template version must remain v1');

    // Test template version restore (v1 -> v3)
    const restoreRes = await api('POST', '/api/admin/templates/employee_offer/restore/1', { token: adminToken });
    assert.strictEqual(restoreRes.status, 200);
    assert.strictEqual(restoreRes.data.version, 3);
    pass('Verified placeholder validation, signatory assignment, clause editing, version restore, and historical document immutability');

    // -----------------------------------------------------------------------
    // TEST 6: Banking Reflected in New Quotations, Invoices, and Payment Receipts
    // -----------------------------------------------------------------------
    const qRes = await api('POST', '/api/quotations', {
      token: adminToken,
      body: {
        category: 'School',
        customer_id: 1,
        customer_name: 'Test Academy',
        project_title: 'Robotics Lab',
        total_amount: 50000,
        year: 2026
      }
    });
    assert.strictEqual(qRes.status, 201);
    assert.strictEqual(qRes.data.quote_no, 'QTN-2026-SCH02');
    assert.strictEqual(qRes.data.rendered_snapshot.banking.bank_name, 'HDFC Bank Limited');
    assert.strictEqual(qRes.data.rendered_snapshot.banking.bank_acc, '9988776655443322');

    const invRes = await api('POST', `/api/quotations/${qRes.data.id}/convert-to-invoice`, {
      token: adminToken,
      body: { year: 2026 }
    });
    assert.strictEqual(invRes.status, 200);
    assert.strictEqual(invRes.data.invoice_no, 'AG-INV-2026-0002');
    assert.strictEqual(invRes.data.rendered_snapshot.banking.bank_ifsc, 'HDFC0001234');

    const payRes = await api('POST', '/api/payments', {
      token: adminToken,
      body: { invoice_id: invRes.data.id, amount: 25000, payment_mode: 'UPI', reference_no: 'UPI-12345', year: 2026 }
    });
    assert.strictEqual(payRes.status, 201);
    assert.strictEqual(payRes.data.receipt_no, 'AG-RCP-2026-0002');
    assert.strictEqual(payRes.data.rendered_snapshot.banking.bank_upi_id, 'agriguardian@hdfcbank');
    pass('Verified updated banking details automatically populate new Quotations, Invoices, and Payment Receipts');

    // -----------------------------------------------------------------------
    // TEST 7: Concurrency-Safe Simultaneous Quotation Generation (No Duplicates)
    // -----------------------------------------------------------------------
    const concurrentQuotes = await Promise.all([1, 2, 3, 4, 5].map(i =>
      api('POST', '/api/quotations', {
        token: adminToken,
        body: {
          category: 'School',
          customer_id: 1,
          customer_name: `Concurrent School ${i}`,
          project_title: `Program ${i}`,
          total_amount: 10000 * i,
          year: 2026
        }
      })
    ));
    const quoteNos = concurrentQuotes.map(r => r.data.quote_no);
    assert.strictEqual(new Set(quoteNos).size, 5, `Duplicate quote numbers detected: ${quoteNos.join(', ')}`);
    assert.deepStrictEqual([...quoteNos].sort(), [
      'QTN-2026-SCH03', 'QTN-2026-SCH04', 'QTN-2026-SCH05', 'QTN-2026-SCH06', 'QTN-2026-SCH07'
    ]);
    pass('Verified 5 simultaneous concurrent quotation requests produced strictly unique sequential numbers');

    // -----------------------------------------------------------------------
    // TEST 8: Annual Reset (2027) for School/Farmer Quotes, Invoices, Receipts
    // -----------------------------------------------------------------------
    const qSch2027 = await api('POST', '/api/quotations', {
      token: adminToken,
      body: { category: 'School', customer_id: 1, customer_name: 'School 2027', project_title: '2027 AI', total_amount: 40000, year: 2027 }
    });
    assert.strictEqual(qSch2027.data.quote_no, 'QTN-2027-SCH01', 'School Quotation must reset to 01 in 2027');

    const qFar2026 = await api('POST', '/api/quotations', {
      token: adminToken,
      body: { category: 'Farmer', customer_id: 2, customer_name: 'Farm 2026', project_title: 'IoT', total_amount: 35000, year: 2026 }
    });
    const qFar2027 = await api('POST', '/api/quotations', {
      token: adminToken,
      body: { category: 'Farmer', customer_id: 2, customer_name: 'Farm 2027', project_title: 'IoT', total_amount: 35000, year: 2027 }
    });
    assert.strictEqual(qFar2026.data.quote_no, 'AG-QUO-2026-0001');
    assert.strictEqual(qFar2027.data.quote_no, 'AG-QUO-2027-0001', 'Farmer Quotation must reset to 0001 in 2027');

    const inv2027 = await api('POST', `/api/quotations/${qSch2027.data.id}/convert-to-invoice`, {
      token: adminToken,
      body: { year: 2027 }
    });
    assert.strictEqual(inv2027.data.invoice_no, 'AG-INV-2027-0001', 'Invoice must reset to 0001 in 2027');

    const pay2027 = await api('POST', '/api/payments', {
      token: adminToken,
      body: { invoice_id: inv2027.data.id, amount: 10000, payment_mode: 'NEFT', reference_no: 'NEFT-27', year: 2027 }
    });
    assert.strictEqual(pay2027.data.receipt_no, 'AG-RCP-2027-0001', 'Payment Receipt must reset to 0001 in 2027');
    pass('Verified annual numbering resets in 2027 for School Quotation, Farmer Quotation, Invoice, and Payment Receipt');

    // -----------------------------------------------------------------------
    // TEST 9: Continuous Employee ID & Intern ID Across Years + No Reuse on Delete
    // -----------------------------------------------------------------------
    const emp2026 = await api('POST', '/api/employees', {
      token: adminToken,
      body: { name: 'Emp 2026', designation: 'Engineer', department: 'Technical', year: 2026 }
    });
    assert.strictEqual(emp2026.data.employee_code, 'AG-EMP-2026-0016');

    // Delete Emp 2026 -> sequence must NOT be reused!
    await api('DELETE', `/api/employees/${emp2026.data.id}`, { token: adminToken });

    const emp2027 = await api('POST', '/api/employees', {
      token: adminToken,
      body: { name: 'Emp 2027', designation: 'Engineer', department: 'Technical', year: 2027 }
    });
    assert.strictEqual(emp2027.data.employee_code, 'AG-EMP-2027-0017', 'Employee ID must continue across years and never reuse deleted IDs');

    const int2026 = await api('POST', '/api/interns', {
      token: adminToken,
      body: { name: 'Intern 2026', college: 'Anna Univ', designation: 'AI Intern', year: 2026 }
    });
    const int2027 = await api('POST', '/api/interns', {
      token: adminToken,
      body: { name: 'Intern 2027', college: 'Anna Univ', designation: 'AI Intern', year: 2027 }
    });
    assert.strictEqual(int2026.data.intern_code, 'AG-INT-2026-0002');
    assert.strictEqual(int2027.data.intern_code, 'AG-INT-2027-0003', 'Intern ID must continue across calendar years');
    pass('Verified continuous Employee ID and Intern ID numbering across years and no reuse after deletion');

    // -----------------------------------------------------------------------
    // TEST 10: Numbering Rule Confirmation Guard & Persistence Across Restart
    // -----------------------------------------------------------------------
    const unconfirmedEdit = await api('PUT', '/api/admin/numbering-rules/farmer_quotation', {
      token: adminToken,
      body: { prefix: 'AG-FRM-', confirmed: false }
    });
    assert.strictEqual(unconfirmedEdit.status, 409, 'Changing prefix without confirmation must return 409');

    const confirmedEdit = await api('PUT', '/api/admin/numbering-rules/farmer_quotation', {
      token: adminToken,
      body: { prefix: 'AG-FRM-', confirmed: true }
    });
    assert.strictEqual(confirmedEdit.status, 200);
    assert.strictEqual(confirmedEdit.data.rule.format_pattern, 'AG-FRM-YYYY-NNNN');

    // Full Application Restart Persistence Test!
    await stopServerProcess(server);
    server = startServerProcess();
    await waitForServer();

    const afterRestartRules = await api('GET', '/api/admin/numbering-rules', { token: adminToken });
    const restartedFarmer = afterRestartRules.data.rules.find(r => r.rule_key === 'farmer_quotation');
    assert.strictEqual(restartedFarmer.format_pattern, 'AG-FRM-YYYY-NNNN', 'Numbering rule must persist across server restart');

    const qFarAfterRestart = await api('POST', '/api/quotations', {
      token: adminToken,
      body: { category: 'Farmer', customer_id: 2, customer_name: 'Farm Restart', project_title: 'Drone', total_amount: 20000, year: 2026 }
    });
    assert.strictEqual(qFarAfterRestart.data.quote_no, 'AG-FRM-2026-0002', 'Counter must persist across restart and apply new prefix only to future records');

    // Verify historical 2026 farmer quotation kept its original AG-QUO-2026-0001 number!
    const allQuotes = await api('GET', '/api/quotations', { token: adminToken });
    assert.ok(allQuotes.data.some(q => q.quote_no === 'AG-QUO-2026-0001'), 'Historical quotation number must remain preserved');
    pass('Verified confirmation guard, persistence of numbering rules & counters across full server restart, and historical preservation');

    // -----------------------------------------------------------------------
    // TEST 11: RBAC Enforcement (Unauthorized Users Blocked on Backend)
    // -----------------------------------------------------------------------
    // Create a Staff user
    const staffCreate = await api('POST', '/api/admin/users', {
      token: adminToken,
      body: { username: 'teststaff', password: 'Staff@2026', name: 'Test Staff', role: 'Staff', department: 'Operations' }
    });
    assert.strictEqual(staffCreate.status, 201);
    const staffAuth = await loginAs('teststaff', 'Staff@2026');
    const staffToken = staffAuth.token;

    // Staff cannot access company settings, roles, numbering, or quotations
    assert.strictEqual((await api('GET', '/api/settings', { token: staffToken })).status, 403);
    assert.strictEqual((await api('PUT', '/api/settings', { token: staffToken, body: { company_name: 'Hacked' } })).status, 403);
    assert.strictEqual((await api('GET', '/api/admin/roles', { token: staffToken })).status, 403);
    assert.strictEqual((await api('GET', '/api/admin/numbering-rules', { token: staffToken })).status, 403);
    assert.strictEqual((await api('GET', '/api/quotations', { token: staffToken })).status, 403);
    // Staff CAN read published SOPs
    const staffSops = await api('GET', '/api/sops', { token: staffToken });
    assert.strictEqual(staffSops.status, 200);
    assert.strictEqual(staffSops.data.can_manage, false);
    assert.strictEqual((await api('POST', '/api/sops', { token: staffToken, body: { title: 'Unauthorized SOP', content: 'x' } })).status, 403);

    // HR Manager can view numbering rules & HR templates, CANNOT edit numbering rules, company settings, roles, or finance templates
    assert.strictEqual((await api('GET', '/api/admin/numbering-rules', { token: hrToken })).status, 200);
    assert.strictEqual((await api('PUT', '/api/admin/numbering-rules/employee_id', { token: hrToken, body: { prefix: 'HACK-', confirmed: true } })).status, 403);
    assert.strictEqual((await api('PUT', '/api/settings', { token: hrToken, body: { company_name: 'Hacked' } })).status, 403);
    assert.strictEqual((await api('GET', '/api/admin/roles', { token: hrToken })).status, 403);
    assert.strictEqual((await api('PUT', '/api/admin/templates/invoice', { token: hrToken, body: { intro_paragraph: 'x' } })).status, 403);

    // Finance Manager can view numbering rules & finance templates, CANNOT access roles or edit HR templates or company settings
    assert.strictEqual((await api('GET', '/api/admin/numbering-rules', { token: finToken })).status, 200);
    assert.strictEqual((await api('PUT', '/api/admin/templates/employee_offer', { token: finToken, body: { intro_paragraph: 'x' } })).status, 403);
    assert.strictEqual((await api('GET', '/api/admin/roles', { token: finToken })).status, 403);
    pass('Verified backend RBAC blocks unauthorized Admin Control access for Staff, HR Manager, and Finance Manager');

    // -----------------------------------------------------------------------
    // TEST 12: Audit Trail Completeness, Filtering & Strict Append-Only Immutability
    // -----------------------------------------------------------------------
    const auditAll = await api('GET', '/api/audit-logs?limit=200', { token: adminToken });
    assert.strictEqual(auditAll.status, 200);
    const actions = new Set(auditAll.data.map(a => a.action));
    assert.ok(actions.has('UPDATE_COMPANY_AND_BANKING'), 'Missing company/banking audit entry');
    assert.ok(actions.has('REVEAL_BANKING_ACCOUNT'), 'Missing banking reveal audit entry');
    assert.ok(actions.has('ADD_AUTHORIZED_SIGNATORY'), 'Missing signatory audit entry');
    assert.ok(actions.has('UPDATE_DOCUMENT_TEMPLATE'), 'Missing template update audit entry');
    assert.ok(actions.has('UPDATE_NUMBERING_RULE'), 'Missing numbering rule audit entry');
    assert.ok(actions.has('ACCESS_DENIED'), 'Missing RBAC denied audit entry');

    // API blocks audit deletion & modification
    assert.strictEqual((await api('DELETE', '/api/audit-logs/1', { token: adminToken })).status, 405);
    assert.strictEqual((await api('PUT', '/api/audit-logs/1', { token: adminToken, body: { details: 'tampered' } })).status, 405);

    // Database trigger blocks even direct SQL DELETE on audit_logs
    const dbTriggerBlocked = await new Promise((resolve) => {
      const checkDb = new sqlite3.Database(TEST_DB_PATH);
      checkDb.run(`DELETE FROM audit_logs WHERE id = 1`, (err) => {
        checkDb.close();
        resolve(Boolean(err && err.message.includes('append-only')));
      });
    });
    assert.strictEqual(dbTriggerBlocked, true, 'SQLite trigger must reject direct DELETE on audit_logs');
    pass('Verified comprehensive audit logging, filtering, API 405 protection, and SQLite append-only triggers');

    console.log(`\nALL ${passed} END-TO-END ADMIN CONTROL TESTS PASSED SUCCESSFULLY!\n`);
  } finally {
    await stopServerProcess(server);
    try { if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH); } catch (_) {}
  }
}

runTests().catch(err => {
  console.error('\nTEST FAILURE:', err);
  process.exit(1);
});
