/**
 * AgriGuardian Private Limited — Portal Enhancements Module
 * Staff Daily Work Updates, Tasks & Announcements, Individual Staff Accounts,
 * Dynamic Editable Billing & Credit Notes, Official PDF Endpoints, Direct Email + SMTP Settings,
 * Role-Specific Dashboard Summaries, and Admin Database Backups.
 */

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');

function round2(n) {
  const v = Number(n) || 0;
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function calculateBillingTotals(lineItems = [], opts = {}) {
  const normalizedItems = (Array.isArray(lineItems) ? lineItems : []).map((raw, idx) => {
    const qty = round2(raw.qty ?? raw.strength ?? 1);
    const unitPrice = round2(raw.unit_price ?? raw.fee ?? 0);
    const gross = round2(qty * unitPrice);
    const itemDiscount = Math.min(gross, Math.max(0, round2(raw.discount ?? 0)));
    const taxable = round2(gross - itemDiscount);
    const taxRate = Math.max(0, round2(raw.tax_rate ?? 0));
    const lineTax = round2((taxable * taxRate) / 100);
    const lineTotal = round2(taxable + lineTax);
    return {
      order: idx + 1,
      description: String(raw.description || raw.grade || 'Item').trim(),
      grade: String(raw.grade || raw.description || 'Item').trim(),
      qty,
      strength: qty,
      unit: String(raw.unit || 'Unit').trim(),
      unit_price: unitPrice,
      fee: unitPrice,
      discount: itemDiscount,
      tax_rate: taxRate,
      line_subtotal: gross,
      line_taxable: taxable,
      line_tax: lineTax,
      line_total: lineTotal,
      total: lineTotal,
      remarks: String(raw.remarks || '').trim()
    };
  });

  const totalQuantity = round2(normalizedItems.reduce((a, b) => a + b.qty, 0));
  const rawSubtotal = round2(normalizedItems.reduce((a, b) => a + b.line_subtotal, 0));
  const itemDiscounts = round2(normalizedItems.reduce((a, b) => a + b.discount, 0));
  const afterItemDisc = round2(rawSubtotal - itemDiscounts);

  const globalDiscountType = opts.discount_type === 'percent' ? 'percent' : 'flat';
  const globalDiscountVal = Math.max(0, round2(opts.discount_value ?? 0));
  const globalDiscountAmt = globalDiscountType === 'percent'
    ? round2((afterItemDisc * Math.min(100, globalDiscountVal)) / 100)
    : Math.min(afterItemDisc, globalDiscountVal);

  const totalDiscount = round2(itemDiscounts + globalDiscountAmt);
  const taxableAmount = Math.max(0, round2(rawSubtotal - totalDiscount));

  // Scale item taxes proportionally if a global invoice-level discount is applied
  const rawItemTax = round2(normalizedItems.reduce((a, b) => a + b.line_tax, 0));
  const taxScale = afterItemDisc > 0 ? (taxableAmount / afterItemDisc) : 1;
  const taxAmount = round2(rawItemTax * taxScale);
  const additionalCharges = Math.max(0, round2(opts.additional_charges ?? 0));
  const totalAmount = round2(taxableAmount + taxAmount + additionalCharges);

  return {
    line_items: normalizedItems,
    total_quantity: totalQuantity,
    subtotal: rawSubtotal,
    discount_type: globalDiscountType,
    discount_value: globalDiscountVal,
    discount: totalDiscount,
    taxable_amount: taxableAmount,
    tax_amount: taxAmount,
    additional_charges: additionalCharges,
    total_amount: totalAmount
  };
}

function createPortalEnhancements({ app, run, get, all, DB_PATH, numberingEngine, adminControl, pdfGenerator, emailService }) {
  async function ensureColumn(table, col, def) {
    const cols = await all(`PRAGMA table_info(${table})`);
    if (!cols.some(c => c.name === col)) {
      await run(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    }
  }

  async function initEnhancementsSchema() {
    // 1. Expand users table & provision individual staff accounts
    await ensureColumn('users', 'employee_id', `INTEGER`);
    await ensureColumn('users', 'status', `TEXT DEFAULT 'Active'`);
    await ensureColumn('users', 'must_change_password', `INTEGER DEFAULT 0`);

    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    // Ensure dedicated Director account exists for testing & operations
    const dirExists = await get(`SELECT id FROM users WHERE LOWER(username) = 'director'`);
    if (!dirExists) {
      const dirHash = await bcrypt.hash('Director@2026', 10);
      await run(
        `INSERT INTO users (username, password, name, role, title, department, email, status, created_at)
         VALUES ('director', ?, 'Director Authority', 'Director', 'Directory Authority / Director', 'Executive Management', 'director@agriguardian.in', 'Active', ?)`,
        [dirHash, now]
      );
    }

    // Link existing HR & Finance accounts to their employee rows and auto-provision individual Staff accounts for remaining employees
    const employees = await all(`SELECT * FROM employees ORDER BY id ASC`);
    const defaultStaffHash = await bcrypt.hash('Staff@2026', 10);
    for (const emp of employees) {
      const linked = await get(
        `SELECT id FROM users WHERE employee_id = ? OR LOWER(email) = LOWER(?) OR LOWER(name) = LOWER(?)`,
        [emp.id, emp.email || '__none__', emp.name]
      );
      if (linked) {
        await run(`UPDATE users SET employee_id = COALESCE(employee_id, ?) WHERE id = ?`, [emp.id, linked.id]);
      } else {
        const baseUsername = (emp.email && emp.email.includes('@'))
          ? emp.email.split('@')[0].toLowerCase().replace(/[^a-z0-9._]/g, '')
          : emp.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14);
        const uname = baseUsername || `staff${emp.id}`;
        const collision = await get(`SELECT id FROM users WHERE LOWER(username) = LOWER(?)`, [uname]);
        const finalUname = collision ? `${uname}${emp.id}` : uname;
        await run(
          `INSERT INTO users (username, password, name, role, title, department, email, employee_id, status, created_at)
           VALUES (?, ?, ?, 'Staff', ?, ?, ?, ?, 'Active', ?)`,
          [finalUname, defaultStaffHash, emp.name, emp.designation, emp.department, emp.email || '', emp.id, now]
        );
      }
    }

    // 2. Daily Work Updates table
    await run(`
      CREATE TABLE IF NOT EXISTS daily_work_updates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        employee_id INTEGER,
        employee_code TEXT,
        employee_name TEXT NOT NULL,
        department TEXT NOT NULL,
        designation TEXT NOT NULL,
        work_date TEXT NOT NULL,
        project_task TEXT NOT NULL,
        work_completed TEXT NOT NULL,
        work_in_progress TEXT DEFAULT '',
        pending_work TEXT DEFAULT '',
        challenges TEXT DEFAULT '',
        hours_worked REAL NOT NULL DEFAULT 8,
        attachments_json TEXT NOT NULL DEFAULT '[]',
        next_day_plan TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'Draft',
        submitted_at TEXT,
        reviewed_by TEXT,
        reviewed_at TEXT,
        review_comments TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);

    // 3. Staff Tasks & Deadlines table
    await run(`
      CREATE TABLE IF NOT EXISTS staff_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id INTEGER,
        user_id INTEGER,
        employee_name TEXT,
        department TEXT,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        project TEXT DEFAULT 'Core Operations',
        due_date TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'Medium',
        status TEXT NOT NULL DEFAULT 'Pending',
        assigned_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);

    const taskCount = (await get(`SELECT COUNT(*) as c FROM staff_tasks`)).c;
    if (taskCount === 0 && employees.length > 0) {
      const firstEmp = employees[0];
      const firstUser = await get(`SELECT id FROM users WHERE employee_id = ?`, [firstEmp.id]);
      const due = new Date(Date.now() + 3 * 86400000).toISOString().substring(0, 10);
      await run(
        `INSERT INTO staff_tasks (employee_id, user_id, employee_name, department, title, description, project, due_date, priority, status, assigned_by, created_at)
         VALUES (?, ?, ?, ?, 'Prepare School Robotics Lab Readiness Checklist', 'Verify kits, workbooks, and trainer rosters for upcoming cohort.', 'School Skill Program', ?, 'High', 'In Progress', 'Saivignesh R V', ?)`,
        [firstEmp.id, firstUser?.id || null, firstEmp.name, firstEmp.department, due, now]
      );
    }

    // 4. Announcements table
    await run(`
      CREATE TABLE IF NOT EXISTS announcements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        target_role TEXT NOT NULL DEFAULT 'All',
        author_name TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);

    const annCount = (await get(`SELECT COUNT(*) as c FROM announcements`)).c;
    if (annCount === 0) {
      await run(
        `INSERT INTO announcements (title, body, target_role, author_name, created_at)
         VALUES ('Daily Work Report Submission Reminder', 'All staff members are requested to submit their Daily Work Update before 6:00 PM IST each working day for HR and Director review.', 'All', 'Saivignesh R V', ?)`,
        [now]
      );
    }

    // 5. Expand quotations & invoices for full dynamic editable billing + credit notes
    for (const tbl of ['quotations', 'invoices']) {
      await ensureColumn(tbl, 'client_email', `TEXT DEFAULT ''`);
      await ensureColumn(tbl, 'client_phone', `TEXT DEFAULT ''`);
      await ensureColumn(tbl, 'client_code', `TEXT DEFAULT ''`);
      await ensureColumn(tbl, 'additional_charges', `REAL DEFAULT 0`);
      await ensureColumn(tbl, 'discount_type', `TEXT DEFAULT 'flat'`);
      await ensureColumn(tbl, 'discount_value', `REAL DEFAULT 0`);
      await ensureColumn(tbl, 'taxable_amount', `REAL DEFAULT 0`);
      await ensureColumn(tbl, 'notes', `TEXT DEFAULT ''`);
      await ensureColumn(tbl, 'finalized_at', `TEXT`);
      await ensureColumn(tbl, 'revision_of_id', `INTEGER`);
      await ensureColumn(tbl, 'credit_note_no', `TEXT`);
    }

    await run(`
      CREATE TABLE IF NOT EXISTS credit_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        credit_note_no TEXT UNIQUE NOT NULL,
        invoice_id INTEGER NOT NULL,
        invoice_no TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        reason TEXT NOT NULL,
        adjustment_amount REAL NOT NULL,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);

    // 6. Initialize Email Service schema
    await emailService.initEmailSchema();
  }

  function registerEnhancementRoutes() {
    // -----------------------------------------------------------------------
    // A. HR MANAGER & ADMIN STAFF ACCOUNT MANAGEMENT
    // -----------------------------------------------------------------------
    app.get('/api/hr/staff-accounts', adminControl.authenticateRequest, adminControl.requirePermission('employee_management', 'view'), async (req, res) => {
      try {
        const rows = await all(`
          SELECT u.id, u.username, u.name, u.role, u.title, u.department, u.email, u.employee_id, u.status, u.created_at,
                 e.employee_code
          FROM users u
          LEFT JOIN employees e ON e.id = u.employee_id
          ORDER BY u.id ASC
        `);
        res.json({ ok: true, accounts: rows });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/hr/staff-accounts', adminControl.authenticateRequest, adminControl.requirePermission('employee_management', 'create'), async (req, res) => {
      try {
        const { username, password, name, email, department, title, employee_id, role } = req.body || {};
        const cleanUname = String(username || '').trim().toLowerCase();
        if (!cleanUname || !password || String(password).length < 6 || !name) {
          return res.status(400).json({ ok: false, error: 'Username, full name, and password (min 6 chars) are required.' });
        }

        // Prevent non-Admin HR Managers from assigning elevated roles
        const isAdmin = req.user.normalized_role === 'Admin';
        const requestedRole = String(role || 'Staff').trim();
        const finalRole = isAdmin ? requestedRole : 'Staff';
        if (!isAdmin && requestedRole !== 'Staff') {
          return res.status(403).json({ ok: false, error: 'HR Managers can only create Staff accounts. Contact an Admin for privileged roles.' });
        }

        const dup = await get(`SELECT id FROM users WHERE LOWER(username) = ?`, [cleanUname]);
        if (dup) return res.status(409).json({ ok: false, error: `Username "${cleanUname}" already exists.` });

        const hashed = await bcrypt.hash(String(password), 10);
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const ins = await run(
          `INSERT INTO users (username, password, name, role, title, department, email, employee_id, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)`,
          [cleanUname, hashed, String(name).trim(), finalRole, String(title || 'Staff Member').trim(), String(department || 'Operations').trim(), String(email || '').trim(), employee_id ? parseInt(employee_id, 10) : null, now]
        );

        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'CREATE_STAFF_ACCOUNT',
          recordType: 'User Account',
          recordId: `USER-${ins.lastID}`,
          documentNumber: cleanUname,
          newValue: { username: cleanUname, name, role: finalRole, employee_id: employee_id || null },
          details: `Created individual login account "${cleanUname}" (${finalRole}) for ${name}`,
          actionResult: 'Success'
        });

        res.status(201).json({ ok: true, id: ins.lastID, username: cleanUname, role: finalRole, message: `Staff account "${cleanUname}" created.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // -----------------------------------------------------------------------
    // B. STAFF DAILY WORK UPDATE SYSTEM (WITH STRICT OWNERSHIP & APPROVALS)
    // -----------------------------------------------------------------------
    app.get('/api/work-updates', adminControl.authenticateRequest, adminControl.requirePermission('daily_work_updates', 'view'), async (req, res) => {
      try {
        const scope = req.user.permissions.daily_work_updates?.scope || 'own';
        const where = [];
        const params = [];

        if (scope === 'own') {
          where.push(`user_id = ?`);
          params.push(req.user.id);
        } else {
          if (req.query.employee_id) {
            where.push(`(employee_id = ? OR user_id = ?)`);
            params.push(parseInt(req.query.employee_id, 10), parseInt(req.query.employee_id, 10));
          }
          if (req.query.employee) {
            where.push(`(LOWER(employee_name) LIKE ? OR LOWER(COALESCE(employee_code,'')) LIKE ?)`);
            const q = `%${String(req.query.employee).trim().toLowerCase()}%`;
            params.push(q, q);
          }
          if (req.query.department) {
            where.push(`LOWER(department) = LOWER(?)`);
            params.push(String(req.query.department).trim());
          }
        }

        if (req.query.date_from) {
          where.push(`work_date >= ?`);
          params.push(String(req.query.date_from).trim());
        }
        if (req.query.date_to) {
          where.push(`work_date <= ?`);
          params.push(String(req.query.date_to).trim());
        }
        if (req.query.project) {
          where.push(`LOWER(project_task) LIKE ?`);
          params.push(`%${String(req.query.project).trim().toLowerCase()}%`);
        }
        if (req.query.status) {
          where.push(`status = ?`);
          params.push(String(req.query.status).trim());
        }

        const sql = `SELECT * FROM daily_work_updates ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY work_date DESC, id DESC LIMIT 250`;
        const rows = await all(sql, params);
        const parsed = rows.map(r => {
          let attachments = [];
          try { attachments = JSON.parse(r.attachments_json || '[]'); } catch (_) {}
          return { ...r, attachments };
        });

        // Compute pending submissions today for management visibility
        let pendingToday = [];
        let overdueCount = 0;
        if (scope === 'all') {
          const today = new Date().toISOString().substring(0, 10);
          const activeEmps = await all(`SELECT id, name, employee_code, department, designation FROM employees WHERE status = 'Active'`);
          const submittedToday = await all(`SELECT DISTINCT employee_id, employee_name FROM daily_work_updates WHERE work_date = ? AND status IN ('Submitted','Approved')`, [today]);
          const submittedIds = new Set(submittedToday.map(x => x.employee_id).filter(Boolean));
          const submittedNames = new Set(submittedToday.map(x => String(x.employee_name || '').toLowerCase()));
          pendingToday = activeEmps.filter(e => !submittedIds.has(e.id) && !submittedNames.has(e.name.toLowerCase()));
          overdueCount = (await get(`SELECT COUNT(*) as c FROM daily_work_updates WHERE status = 'Draft' AND work_date < ?`, [today]))?.c || 0;
        }

        res.json({
          ok: true,
          scope,
          can_review: ['Admin', 'Director', 'HR Manager'].includes(req.user.normalized_role),
          updates: parsed,
          pending_today: pendingToday,
          overdue_drafts_count: overdueCount
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/work-updates', adminControl.authenticateRequest, adminControl.requirePermission('daily_work_updates', 'create'), async (req, res) => {
      try {
        const b = req.body || {};
        const workDate = String(b.work_date || new Date().toISOString().substring(0, 10)).trim();
        const projectTask = String(b.project_task || '').trim();
        const workCompleted = String(b.work_completed || '').trim();
        const hoursWorked = Number(b.hours_worked);

        if (!projectTask || !workCompleted) {
          return res.status(400).json({ ok: false, error: 'Assigned task/project and work completed today are required.' });
        }
        if (Number.isNaN(hoursWorked) || hoursWorked <= 0 || hoursWorked > 24) {
          return res.status(400).json({ ok: false, error: 'Hours worked must be between 0.5 and 24.' });
        }

        // Automatically associate logged-in employee profile from DB
        const uRow = await get(`SELECT employee_id, name, department, title FROM users WHERE id = ?`, [req.user.id]);
        const emp = uRow?.employee_id
          ? await get(`SELECT * FROM employees WHERE id = ?`, [uRow.employee_id])
          : await get(`SELECT * FROM employees WHERE LOWER(name) = LOWER(?)`, [req.user.name]);

        const status = b.submit_now ? 'Submitted' : 'Draft';
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const attachments = Array.isArray(b.attachments) ? b.attachments.slice(0, 5) : [];

        const ins = await run(
          `INSERT INTO daily_work_updates (
            user_id, employee_id, employee_code, employee_name, department, designation,
            work_date, project_task, work_completed, work_in_progress, pending_work,
            challenges, hours_worked, attachments_json, next_day_plan, status,
            submitted_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            req.user.id,
            emp?.id || null,
            emp?.employee_code || `USER-${req.user.id}`,
            emp?.name || req.user.name,
            emp?.department || req.user.department || 'Operations',
            emp?.designation || req.user.title || 'Staff',
            workDate,
            projectTask,
            workCompleted,
            String(b.work_in_progress || '').trim(),
            String(b.pending_work || '').trim(),
            String(b.challenges || '').trim(),
            round2(hoursWorked),
            JSON.stringify(attachments),
            String(b.next_day_plan || '').trim(),
            status,
            status === 'Submitted' ? now : null,
            now, now
          ]
        );

        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: status === 'Submitted' ? 'SUBMIT_DAILY_WORK_UPDATE' : 'SAVE_DAILY_WORK_DRAFT',
          recordType: 'Daily Work Update',
          recordId: `DWU-${ins.lastID}`,
          documentNumber: `DWU-${workDate}-${ins.lastID}`,
          newValue: { work_date: workDate, project_task: projectTask, hours_worked: hoursWorked, status },
          details: `${status} daily work update for ${workDate} (${hoursWorked}h) — ${projectTask}`,
          actionResult: 'Success'
        });

        res.status(201).json({ ok: true, id: ins.lastID, status, message: `Daily work update ${status === 'Submitted' ? 'submitted' : 'saved as draft'}.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.put('/api/work-updates/:id', adminControl.authenticateRequest, adminControl.requirePermission('daily_work_updates', 'edit'), async (req, res) => {
      try {
        const id = parseInt(req.params.id, 10);
        const existing = await get(`SELECT * FROM daily_work_updates WHERE id = ?`, [id]);
        if (!existing) return res.status(404).json({ ok: false, error: 'Daily work update not found.' });

        // Strict ownership enforcement — employees cannot edit another employee's report
        if (existing.user_id !== req.user.id && req.user.normalized_role !== 'Admin') {
          return res.status(403).json({ ok: false, error: 'Access denied: you cannot edit another employee\'s work update.' });
        }
        // Workflow lock — once Submitted or Approved, employee cannot edit unless sent back for revision
        if (['Submitted', 'Approved'].includes(existing.status) && req.user.normalized_role !== 'Admin') {
          return res.status(409).json({ ok: false, error: `This report is already ${existing.status} and locked from editing.` });
        }

        const b = req.body || {};
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const nextStatus = b.submit_now ? 'Submitted' : existing.status;
        const attachments = Array.isArray(b.attachments)
          ? b.attachments.slice(0, 5)
          : (() => { try { return JSON.parse(existing.attachments_json || '[]'); } catch (_) { return []; } })();

        await run(
          `UPDATE daily_work_updates SET
            work_date = ?, project_task = ?, work_completed = ?, work_in_progress = ?,
            pending_work = ?, challenges = ?, hours_worked = ?, attachments_json = ?,
            next_day_plan = ?, status = ?, submitted_at = COALESCE(?, submitted_at), updated_at = ?
           WHERE id = ?`,
          [
            String(b.work_date || existing.work_date).trim(),
            String(b.project_task ?? existing.project_task).trim(),
            String(b.work_completed ?? existing.work_completed).trim(),
            String(b.work_in_progress ?? existing.work_in_progress).trim(),
            String(b.pending_work ?? existing.pending_work).trim(),
            String(b.challenges ?? existing.challenges).trim(),
            round2(b.hours_worked ?? existing.hours_worked),
            JSON.stringify(attachments),
            String(b.next_day_plan ?? existing.next_day_plan).trim(),
            nextStatus,
            nextStatus === 'Submitted' ? now : null,
            now,
            id
          ]
        );

        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'UPDATE_DAILY_WORK_UPDATE',
          recordType: 'Daily Work Update',
          recordId: `DWU-${id}`,
          documentNumber: `DWU-${existing.work_date}-${id}`,
          previousValue: { status: existing.status, hours_worked: existing.hours_worked },
          newValue: { status: nextStatus, hours_worked: round2(b.hours_worked ?? existing.hours_worked) },
          details: `Updated work report DWU-${id} (${nextStatus})`,
          actionResult: 'Success'
        });

        res.json({ ok: true, status: nextStatus, message: `Daily work update updated (${nextStatus}).` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.delete('/api/work-updates/:id', adminControl.authenticateRequest, async (req, res) => {
      try {
        const id = parseInt(req.params.id, 10);
        const existing = await get(`SELECT * FROM daily_work_updates WHERE id = ?`, [id]);
        if (!existing) return res.status(404).json({ ok: false, error: 'Work update not found.' });

        if (existing.user_id !== req.user.id && req.user.normalized_role !== 'Admin') {
          return res.status(403).json({ ok: false, error: 'Access denied: you cannot delete another employee\'s work update.' });
        }
        if (existing.status !== 'Draft' && req.user.normalized_role !== 'Admin') {
          return res.status(409).json({ ok: false, error: 'Submitted or approved work reports cannot be deleted.' });
        }

        await run(`DELETE FROM daily_work_updates WHERE id = ?`, [id]);
        res.json({ ok: true, message: 'Draft work update deleted.' });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/work-updates/:id/review', adminControl.authenticateRequest, async (req, res) => {
      try {
        if (!['Admin', 'Director', 'HR Manager'].includes(req.user.normalized_role)) {
          return res.status(403).json({ ok: false, error: 'Only HR Manager, Director, or Admin can review staff work updates.' });
        }
        const id = parseInt(req.params.id, 10);
        const existing = await get(`SELECT * FROM daily_work_updates WHERE id = ?`, [id]);
        if (!existing) return res.status(404).json({ ok: false, error: 'Work update not found.' });

        const decision = req.body?.decision === 'Needs Revision' ? 'Needs Revision' : 'Approved';
        const comments = String(req.body?.comments || '').trim();
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

        await run(
          `UPDATE daily_work_updates SET status = ?, reviewed_by = ?, reviewed_at = ?, review_comments = ?, updated_at = ? WHERE id = ?`,
          [decision, req.user.name, now, comments, now, id]
        );

        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: decision === 'Approved' ? 'APPROVE_WORK_UPDATE' : 'REQUEST_WORK_UPDATE_REVISION',
          recordType: 'Daily Work Update',
          recordId: `DWU-${id}`,
          documentNumber: `DWU-${existing.work_date}-${id}`,
          previousValue: { status: existing.status },
          newValue: { status: decision, review_comments: comments },
          details: `${decision} work update of ${existing.employee_name} (${existing.work_date})`,
          actionResult: 'Success'
        });

        res.json({ ok: true, status: decision, message: `Work update marked as ${decision}.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // Staff Tasks & Announcements
    app.get('/api/tasks', adminControl.authenticateRequest, async (req, res) => {
      try {
        const canSeeAll = ['Admin', 'Director', 'HR Manager'].includes(req.user.normalized_role);
        const rows = canSeeAll
          ? await all(`SELECT * FROM staff_tasks ORDER BY due_date ASC, id DESC`)
          : await all(`SELECT * FROM staff_tasks WHERE user_id = ? OR LOWER(employee_name) = LOWER(?) ORDER BY due_date ASC`, [req.user.id, req.user.name]);
        res.json({ ok: true, tasks: rows, can_assign: canSeeAll });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/tasks', adminControl.authenticateRequest, async (req, res) => {
      try {
        if (!['Admin', 'Director', 'HR Manager'].includes(req.user.normalized_role)) {
          return res.status(403).json({ ok: false, error: 'Only HR Manager, Director, or Admin can assign tasks.' });
        }
        const { employee_id, title, description, project, due_date, priority } = req.body || {};
        if (!title || !due_date) return res.status(400).json({ ok: false, error: 'Task title and due date are required.' });
        const emp = employee_id ? await get(`SELECT * FROM employees WHERE id = ?`, [parseInt(employee_id, 10)]) : null;
        const usr = emp ? await get(`SELECT id FROM users WHERE employee_id = ?`, [emp.id]) : null;
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const ins = await run(
          `INSERT INTO staff_tasks (employee_id, user_id, employee_name, department, title, description, project, due_date, priority, status, assigned_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`,
          [emp?.id || null, usr?.id || null, emp?.name || 'All Staff', emp?.department || 'Operations', String(title).trim(), String(description || '').trim(), String(project || 'Core Operations').trim(), due_date, priority || 'Medium', req.user.name, now]
        );
        res.status(201).json({ ok: true, id: ins.lastID, message: 'Task assigned successfully.' });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.put('/api/tasks/:id', adminControl.authenticateRequest, async (req, res) => {
      try {
        const tid = parseInt(req.params.id, 10);
        const task = await get(`SELECT * FROM staff_tasks WHERE id = ?`, [tid]);
        if (!task) return res.status(404).json({ ok: false, error: 'Task not found.' });
        const isMgmt = ['Admin', 'Director', 'HR Manager'].includes(req.user.normalized_role);
        if (!isMgmt && task.user_id !== req.user.id && String(task.employee_name || '').toLowerCase() !== req.user.name.toLowerCase()) {
          return res.status(403).json({ ok: false, error: 'Access denied.' });
        }
        const status = ['Pending', 'In Progress', 'Completed'].includes(req.body?.status) ? req.body.status : task.status;
        await run(`UPDATE staff_tasks SET status = ? WHERE id = ?`, [status, tid]);
        res.json({ ok: true, status });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.get('/api/announcements', adminControl.authenticateRequest, async (req, res) => {
      try {
        const list = await all(`SELECT * FROM announcements ORDER BY id DESC LIMIT 20`);
        res.json({ ok: true, announcements: list, can_post: ['Admin', 'Director', 'HR Manager'].includes(req.user.normalized_role) });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/announcements', adminControl.authenticateRequest, async (req, res) => {
      try {
        if (!['Admin', 'Director', 'HR Manager'].includes(req.user.normalized_role)) {
          return res.status(403).json({ ok: false, error: 'Not authorized to post announcements.' });
        }
        const { title, body, target_role } = req.body || {};
        if (!title || !body) return res.status(400).json({ ok: false, error: 'Title and message are required.' });
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const ins = await run(
          `INSERT INTO announcements (title, body, target_role, author_name, created_at) VALUES (?, ?, ?, ?, ?)`,
          [String(title).trim(), String(body).trim(), target_role || 'All', req.user.name, now]
        );
        res.status(201).json({ ok: true, id: ins.lastID });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // -----------------------------------------------------------------------
    // C. DYNAMIC EDITABLE BILLING, DUPLICATION, WORKFLOW & CREDIT NOTES
    // -----------------------------------------------------------------------
    app.put('/api/quotations/:id', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'edit'), async (req, res) => {
      try {
        const qid = parseInt(req.params.id, 10);
        const prev = await get(`SELECT * FROM quotations WHERE id = ?`, [qid]);
        if (!prev) return res.status(404).json({ ok: false, error: 'Quotation not found.' });
        if (prev.status === 'Converted to Invoice') {
          return res.status(409).json({ ok: false, error: 'Converted quotations are locked. Duplicate the quotation to create a new revision.' });
        }

        const b = req.body || {};
        const calc = calculateBillingTotals(b.line_items || JSON.parse(prev.line_items_json || '[]'), {
          discount_type: b.discount_type ?? prev.discount_type,
          discount_value: b.discount_value ?? prev.discount_value,
          additional_charges: b.additional_charges ?? prev.additional_charges
        });

        const category = ['School', 'Farmer', 'Other'].includes(b.category) ? b.category : prev.category;
        const templateKey = category === 'School' ? 'school_quotation' : 'farmer_quotation';
        const snapshot = await adminControl.buildDocumentSnapshot({
          templateKey,
          includeBanking: true,
          signatoryId: b.signatory_id,
          signatoryName: b.signatory || prev.signatory
        });

        const nextStatus = ['Draft', 'Review', 'Pending Approval', 'Approved', 'Sent'].includes(b.status) ? b.status : prev.status;

        await run(
          `UPDATE quotations SET
            category = ?, customer_id = ?, customer_name = ?, client_code = ?, client_email = ?,
            client_phone = ?, contact_details = ?, billing_address = ?, target_cohort = ?,
            project_title = ?, quote_date = ?, valid_until = ?, line_items_json = ?,
            milestones_json = ?, subtotal = ?, discount_type = ?, discount_value = ?,
            discount = ?, taxable_amount = ?, tax_amount = ?, additional_charges = ?,
            total_amount = ?, commercial_terms = ?, notes = ?, signatory = ?, status = ?,
            rendered_snapshot_json = ?
           WHERE id = ?`,
          [
            category, b.customer_id ?? prev.customer_id, b.customer_name ?? prev.customer_name,
            b.client_code ?? prev.client_code ?? '', b.client_email ?? prev.client_email ?? '',
            b.client_phone ?? prev.client_phone ?? '', b.contact_details ?? prev.contact_details ?? '',
            b.billing_address ?? prev.billing_address ?? '', b.target_cohort ?? prev.target_cohort ?? '',
            b.project_title ?? prev.project_title, b.quote_date ?? prev.quote_date,
            b.valid_until ?? prev.valid_until, JSON.stringify(calc.line_items),
            JSON.stringify(b.milestones || JSON.parse(prev.milestones_json || '[]')),
            calc.subtotal, calc.discount_type, calc.discount_value, calc.discount,
            calc.taxable_amount, calc.tax_amount, calc.additional_charges, calc.total_amount,
            b.commercial_terms ?? prev.commercial_terms ?? '', b.notes ?? prev.notes ?? '',
            snapshot.signatory?.full_name || b.signatory || prev.signatory,
            nextStatus, JSON.stringify(snapshot), qid
          ]
        );

        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'UPDATE_QUOTATION',
          recordType: 'Quotation',
          recordId: `QTN-${qid}`,
          documentNumber: prev.quote_no,
          previousValue: { total_amount: prev.total_amount, status: prev.status },
          newValue: { total_amount: calc.total_amount, tax_amount: calc.tax_amount, discount: calc.discount, status: nextStatus },
          details: `Updated quotation ${prev.quote_no} (Total: Rs. ${calc.total_amount})`,
          actionResult: 'Success'
        });

        res.json({ ok: true, quote_no: prev.quote_no, totals: calc, message: `Quotation ${prev.quote_no} saved.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/quotations/:id/duplicate', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'create'), async (req, res) => {
      try {
        const qid = parseInt(req.params.id, 10);
        const src = await get(`SELECT * FROM quotations WHERE id = ?`, [qid]);
        if (!src) return res.status(404).json({ ok: false, error: 'Source quotation not found.' });

        const ruleKey = src.category === 'School' ? 'school_quotation' : 'farmer_quotation';
        const gen = await numberingEngine.generateNextNumber(ruleKey);
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const validUntil = new Date(Date.now() + 30 * 86400000).toISOString().substring(0, 10);

        const ins = await run(
          `INSERT INTO quotations (
            quote_no, category, customer_id, customer_name, client_code, client_email, client_phone,
            contact_details, billing_address, target_cohort, project_title, quote_date, valid_until,
            line_items_json, milestones_json, subtotal, discount_type, discount_value, discount,
            taxable_amount, tax_amount, additional_charges, total_amount, commercial_terms, notes,
            bank_details, prepared_by, signatory, status, rendered_snapshot_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?)`,
          [
            gen.number, src.category, src.customer_id, src.customer_name, src.client_code || '',
            src.client_email || '', src.client_phone || '', src.contact_details || '', src.billing_address || '',
            src.target_cohort || '', src.project_title, now.substring(0, 10), validUntil,
            src.line_items_json, src.milestones_json, src.subtotal, src.discount_type || 'flat',
            src.discount_value || 0, src.discount || 0, src.taxable_amount || src.subtotal,
            src.tax_amount || 0, src.additional_charges || 0, src.total_amount, src.commercial_terms || '',
            src.notes || '', src.bank_details || '', req.user.name, src.signatory,
            src.rendered_snapshot_json, now
          ]
        );

        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'DUPLICATE_QUOTATION',
          recordType: 'Quotation',
          recordId: `QTN-${ins.lastID}`,
          documentNumber: gen.number,
          newValue: { duplicated_from: src.quote_no, quote_no: gen.number },
          details: `Duplicated ${src.quote_no} into new Draft ${gen.number}`,
          actionResult: 'Success'
        });

        res.status(201).json({ ok: true, id: ins.lastID, quote_no: gen.number, message: `Duplicated as ${gen.number}` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // Standalone Invoice Creation (Draft or Finalized)
    app.post('/api/invoices', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'create'), async (req, res) => {
      try {
        const b = req.body || {};
        const targetYear = b.year ? parseInt(b.year, 10) : new Date().getFullYear();
        const gen = await numberingEngine.generateNextNumber('invoice', { year: targetYear });
        const calc = calculateBillingTotals(b.line_items || [], {
          discount_type: b.discount_type,
          discount_value: b.discount_value,
          additional_charges: b.additional_charges
        });
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const dueDate = b.due_date || new Date(Date.now() + 15 * 86400000).toISOString().substring(0, 10);
        const snapshot = await adminControl.buildDocumentSnapshot({
          templateKey: 'invoice',
          includeBanking: true,
          signatoryId: b.signatory_id,
          signatoryName: b.signatory
        });

        const status = b.status === 'Draft' ? 'Draft' : 'Unpaid';
        const finalizedAt = status === 'Draft' ? null : now;

        const ins = await run(
          `INSERT INTO invoices (
            invoice_no, quotation_id, quotation_ref, customer_id, customer_name, customer_category,
            client_code, client_email, client_phone, billing_address, invoice_date, due_date,
            line_items_json, subtotal, discount_type, discount_value, discount, taxable_amount,
            tax_amount, additional_charges, total_amount, amount_paid, balance, status,
            payment_terms, notes, finalized_at, rendered_snapshot_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
          [
            gen.number, b.quotation_id || null, b.quotation_ref || '', b.customer_id || 1,
            b.customer_name || 'Client', b.customer_category || b.category || 'School',
            b.client_code || '', b.client_email || '', b.client_phone || '',
            b.billing_address || '', b.invoice_date || now.substring(0, 10), dueDate,
            JSON.stringify(calc.line_items), calc.subtotal, calc.discount_type, calc.discount_value,
            calc.discount, calc.taxable_amount, calc.tax_amount, calc.additional_charges,
            calc.total_amount, calc.total_amount, status,
            b.payment_terms || 'Payment due within 15 days of invoice date',
            b.notes || '', finalizedAt, JSON.stringify(snapshot), now
          ]
        );

        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'CREATE_INVOICE',
          recordType: 'Invoice',
          recordId: `INV-${ins.lastID}`,
          documentNumber: gen.number,
          newValue: { invoice_no: gen.number, customer_name: b.customer_name, total_amount: calc.total_amount, status },
          details: `Created invoice ${gen.number} (${status}) for Rs. ${calc.total_amount}`,
          actionResult: 'Success'
        });

        res.status(201).json({ ok: true, id: ins.lastID, invoice_no: gen.number, totals: calc, status });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // Edit Invoice (ONLY allowed while Draft/Review; strictly locked once finalized/issued!)
    app.put('/api/invoices/:id', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'edit'), async (req, res) => {
      try {
        const iid = parseInt(req.params.id, 10);
        const prev = await get(`SELECT * FROM invoices WHERE id = ?`, [iid]);
        if (!prev) return res.status(404).json({ ok: false, error: 'Invoice not found.' });

        const isFinalized = Boolean(prev.finalized_at) || ['Sent', 'Partially Paid', 'Paid', 'Overdue'].includes(prev.status) || Number(prev.amount_paid) > 0;
        if (isFinalized) {
          await adminControl.logAuditEvent({
            userId: req.user.id,
            userName: req.user.name,
            userRole: req.user.role,
            action: 'EDIT_FINALIZED_INVOICE_BLOCKED',
            recordType: 'Invoice',
            recordId: `INV-${iid}`,
            documentNumber: prev.invoice_no,
            details: `Blocked direct modification of finalized invoice ${prev.invoice_no}`,
            actionResult: 'Denied'
          });
          return res.status(409).json({
            ok: false,
            error: `Invoice ${prev.invoice_no} is finalized (${prev.status}) and its financial values are locked. Use the Credit Note / Revision workflow to record controlled adjustments.`
          });
        }

        const b = req.body || {};
        const calc = calculateBillingTotals(b.line_items || JSON.parse(prev.line_items_json || '[]'), {
          discount_type: b.discount_type ?? prev.discount_type,
          discount_value: b.discount_value ?? prev.discount_value,
          additional_charges: b.additional_charges ?? prev.additional_charges
        });
        const snapshot = await adminControl.buildDocumentSnapshot({ templateKey: 'invoice', includeBanking: true });
        const nextStatus = ['Draft', 'Review', 'Unpaid'].includes(b.status) ? b.status : prev.status;

        await run(
          `UPDATE invoices SET
            customer_name = ?, customer_category = ?, client_code = ?, client_email = ?, client_phone = ?,
            billing_address = ?, invoice_date = ?, due_date = ?, line_items_json = ?,
            subtotal = ?, discount_type = ?, discount_value = ?, discount = ?, taxable_amount = ?,
            tax_amount = ?, additional_charges = ?, total_amount = ?, balance = ?, status = ?,
            payment_terms = ?, notes = ?, rendered_snapshot_json = ?
           WHERE id = ?`,
          [
            b.customer_name ?? prev.customer_name, b.customer_category ?? prev.customer_category,
            b.client_code ?? prev.client_code ?? '', b.client_email ?? prev.client_email ?? '',
            b.client_phone ?? prev.client_phone ?? '', b.billing_address ?? prev.billing_address ?? '',
            b.invoice_date ?? prev.invoice_date, b.due_date ?? prev.due_date,
            JSON.stringify(calc.line_items), calc.subtotal, calc.discount_type, calc.discount_value,
            calc.discount, calc.taxable_amount, calc.tax_amount, calc.additional_charges,
            calc.total_amount, Math.max(0, round2(calc.total_amount - (prev.amount_paid || 0))),
            nextStatus, b.payment_terms ?? prev.payment_terms ?? '', b.notes ?? prev.notes ?? '',
            JSON.stringify(snapshot), iid
          ]
        );

        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'UPDATE_DRAFT_INVOICE',
          recordType: 'Invoice',
          recordId: `INV-${iid}`,
          documentNumber: prev.invoice_no,
          previousValue: { total_amount: prev.total_amount, status: prev.status },
          newValue: { total_amount: calc.total_amount, status: nextStatus },
          details: `Updated draft invoice ${prev.invoice_no} (Total: Rs. ${calc.total_amount})`,
          actionResult: 'Success'
        });

        res.json({ ok: true, invoice_no: prev.invoice_no, totals: calc, message: `Invoice ${prev.invoice_no} updated.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/invoices/:id/finalize', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'approve'), async (req, res) => {
      try {
        const iid = parseInt(req.params.id, 10);
        const inv = await get(`SELECT * FROM invoices WHERE id = ?`, [iid]);
        if (!inv) return res.status(404).json({ ok: false, error: 'Invoice not found.' });
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const nextStatus = Number(inv.balance) <= 0 ? 'Paid' : (Number(inv.amount_paid) > 0 ? 'Partially Paid' : 'Sent');
        await run(`UPDATE invoices SET status = ?, finalized_at = ? WHERE id = ?`, [nextStatus, now, iid]);

        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'FINALIZE_INVOICE',
          recordType: 'Invoice',
          recordId: `INV-${iid}`,
          documentNumber: inv.invoice_no,
          previousValue: { status: inv.status },
          newValue: { status: nextStatus, finalized_at: now },
          details: `Finalized & locked invoice ${inv.invoice_no}`,
          actionResult: 'Success'
        });
        res.json({ ok: true, status: nextStatus, finalized_at: now, message: `Invoice ${inv.invoice_no} finalized and locked.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // Controlled Credit Note / Revision Workflow for Finalized Invoices
    app.post('/api/invoices/:id/credit-note', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'edit'), async (req, res) => {
      try {
        const iid = parseInt(req.params.id, 10);
        const inv = await get(`SELECT * FROM invoices WHERE id = ?`, [iid]);
        if (!inv) return res.status(404).json({ ok: false, error: 'Invoice not found.' });

        const reason = String(req.body?.reason || '').trim();
        const adj = round2(req.body?.adjustment_amount || 0);
        if (!reason || adj <= 0 || adj > Number(inv.total_amount)) {
          return res.status(400).json({ ok: false, error: 'Valid reason and credit adjustment amount (> 0 and <= invoice total) are required.' });
        }

        const year = new Date().getFullYear();
        const cntRow = await get(`SELECT COUNT(*) as c FROM credit_notes`);
        const cnNo = `AG-CN-${year}-${String((cntRow?.c || 0) + 1).padStart(4, '0')}`;
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

        await run(
          `INSERT INTO credit_notes (credit_note_no, invoice_id, invoice_no, customer_name, reason, adjustment_amount, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [cnNo, inv.id, inv.invoice_no, inv.customer_name, reason, adj, req.user.name, now]
        );

        const newBalance = Math.max(0, round2(inv.balance - adj));
        const newStatus = newBalance <= 0 ? 'Paid' : inv.status;
        await run(`UPDATE invoices SET balance = ?, credit_note_no = ?, status = ? WHERE id = ?`, [newBalance, cnNo, newStatus, inv.id]);

        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'ISSUE_CREDIT_NOTE',
          recordType: 'Invoice',
          recordId: `INV-${inv.id}`,
          documentNumber: cnNo,
          previousValue: { invoice_no: inv.invoice_no, balance: inv.balance, total_amount: inv.total_amount },
          newValue: { credit_note_no: cnNo, adjustment_amount: adj, new_balance: newBalance, reason },
          details: `Issued Credit Note ${cnNo} (Rs. ${adj}) against finalized invoice ${inv.invoice_no}: ${reason}`,
          actionResult: 'Success'
        });

        res.status(201).json({ ok: true, credit_note_no: cnNo, new_balance: newBalance, message: `Credit Note ${cnNo} issued against ${inv.invoice_no}.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // Complete Client Billing History
    app.get('/api/customers/:id/billing-history', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'view'), async (req, res) => {
      try {
        const cid = parseInt(req.params.id, 10);
        const customer = await get(`SELECT * FROM customers WHERE id = ?`, [cid]);
        if (!customer) return res.status(404).json({ ok: false, error: 'Client not found.' });

        const quotes = await all(`SELECT * FROM quotations WHERE customer_id = ? OR LOWER(customer_name) = LOWER(?) ORDER BY id DESC`, [cid, customer.name]);
        const invoices = await all(`SELECT * FROM invoices WHERE customer_id = ? OR LOWER(customer_name) = LOWER(?) ORDER BY id DESC`, [cid, customer.name]);
        const payments = await all(`SELECT * FROM payments WHERE LOWER(customer_name) = LOWER(?) ORDER BY id DESC`, [customer.name]);
        const creditNotes = await all(`SELECT * FROM credit_notes WHERE LOWER(customer_name) = LOWER(?) ORDER BY id DESC`, [customer.name]);

        const totalBilled = round2(invoices.reduce((a, b) => a + (Number(b.total_amount) || 0), 0));
        const totalPaid = round2(invoices.reduce((a, b) => a + (Number(b.amount_paid) || 0), 0));
        const totalBalance = round2(invoices.reduce((a, b) => a + (Number(b.balance) || 0), 0));

        res.json({
          ok: true,
          customer,
          summary: { total_billed: totalBilled, total_paid: totalPaid, outstanding_balance: totalBalance },
          quotations: quotes,
          invoices,
          payments,
          credit_notes: creditNotes
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // -----------------------------------------------------------------------
    // D. OFFICIAL PDF DOWNLOAD & INLINE PREVIEW ENDPOINT
    // -----------------------------------------------------------------------
    app.get('/api/pdf/:type/:id', adminControl.authenticateRequest, async (req, res) => {
      try {
        const type = String(req.params.type || '').toLowerCase();
        const id = parseInt(req.params.id, 10);
        if (!['document', 'quotation', 'invoice', 'receipt'].includes(type)) {
          return res.status(400).json({ ok: false, error: 'Invalid PDF document type.' });
        }

        const isFinancial = ['quotation', 'invoice', 'receipt'].includes(type);
        const reqModule = isFinancial ? 'quotations_invoices' : 'hr_documents';
        if (!adminControl.hasPermission(req.user.permissions, reqModule, 'view')) {
          return res.status(403).json({ ok: false, error: `Access denied for ${type} PDF.` });
        }

        let record = null;
        if (type === 'document') record = await get(`SELECT * FROM documents WHERE id = ?`, [id]);
        else if (type === 'quotation') record = await get(`SELECT * FROM quotations WHERE id = ?`, [id]);
        else if (type === 'invoice') record = await get(`SELECT * FROM invoices WHERE id = ?`, [id]);
        else if (type === 'receipt') record = await get(`SELECT * FROM payments WHERE id = ?`, [id]);
        if (!record) return res.status(404).json({ ok: false, error: `${type} record not found.` });

        const company = await adminControl.getFullCompanySettings({ includeRawBank: isFinancial });
        const pdfBuffer = await pdfGenerator.generatePdfBuffer({ type, record, company });
        const ref = (record.doc_no || record.quote_no || record.invoice_no || record.receipt_no || `${type}_${id}`).replace(/[^a-zA-Z0-9_\-]/g, '_');
        const disp = req.query.inline === '1' ? 'inline' : 'attachment';

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `${disp}; filename="${ref}.pdf"`);
        res.setHeader('Content-Length', pdfBuffer.length);
        res.send(pdfBuffer);
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // -----------------------------------------------------------------------
    // E. DIRECT EMAIL COMPOSITION, SENDING & ADMIN SMTP CONFIGURATION
    // -----------------------------------------------------------------------
    app.get('/api/email-template/:type/:id', adminControl.authenticateRequest, async (req, res) => {
      try {
        const type = String(req.params.type || '').toLowerCase();
        const id = parseInt(req.params.id, 10);
        const isFinancial = ['quotation', 'invoice', 'receipt'].includes(type);
        const reqModule = isFinancial ? 'quotations_invoices' : 'hr_documents';
        if (!adminControl.hasPermission(req.user.permissions, reqModule, 'send')) {
          return res.status(403).json({ ok: false, error: `Your role (${req.user.role}) is not authorized to send ${type} emails.` });
        }

        let record = null;
        if (type === 'document') record = await get(`SELECT * FROM documents WHERE id = ?`, [id]);
        else if (type === 'quotation') record = await get(`SELECT * FROM quotations WHERE id = ?`, [id]);
        else if (type === 'invoice') record = await get(`SELECT * FROM invoices WHERE id = ?`, [id]);
        else if (type === 'receipt') record = await get(`SELECT * FROM payments WHERE id = ?`, [id]);
        if (!record) return res.status(404).json({ ok: false, error: 'Record not found.' });

        const company = await adminControl.getFullCompanySettings({ includeRawBank: false });
        const recipientEmail = await emailService.resolveRecipientEmail(type, record);
        const tmpl = emailService.buildEmailTemplate({ type, record, company, recipientEmail });
        const smtpCfg = await emailService.getSmtpConfig({ includePassword: false });

        res.json({
          ok: true,
          smtp_configured: smtpCfg.configured,
          from_email: smtpCfg.from_email,
          ...tmpl
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/send-document-email', adminControl.authenticateRequest, async (req, res) => {
      try {
        const { type, record_id, to, cc, subject, body } = req.body || {};
        const cleanType = String(type || 'document').toLowerCase();
        const isFinancial = ['quotation', 'invoice', 'receipt'].includes(cleanType);
        const reqModule = isFinancial ? 'quotations_invoices' : 'hr_documents';

        if (!adminControl.hasPermission(req.user.permissions, reqModule, 'send')) {
          return res.status(403).json({ ok: false, error: `Your role (${req.user.role}) does not have permission to send ${cleanType} emails.` });
        }

        const result = await emailService.sendDocumentEmail({
          type: cleanType,
          recordId: parseInt(record_id, 10),
          to,
          cc,
          subject,
          body,
          actorUser: req.user
        });

        res.status(result.statusCode || (result.ok ? 200 : 500)).json(result);
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/email-logs/:id/resend', adminControl.authenticateRequest, async (req, res) => {
      try {
        const logId = parseInt(req.params.id, 10);
        const existing = await get(`SELECT * FROM email_logs WHERE id = ?`, [logId]);
        if (!existing) return res.status(404).json({ ok: false, error: 'Email log record not found.' });

        const cleanType = String(existing.record_type || 'document').toLowerCase();
        const isFinancial = ['quotation', 'invoice', 'receipt'].includes(cleanType);
        const reqModule = isFinancial ? 'quotations_invoices' : 'hr_documents';
        if (!adminControl.hasPermission(req.user.permissions, reqModule, 'send')) {
          return res.status(403).json({ ok: false, error: `Your role (${req.user.role}) is not authorized to resend this ${cleanType} email.` });
        }

        const result = await emailService.resendEmailLog(logId, { actorUser: req.user });
        res.status(result.statusCode || (result.ok ? 200 : 500)).json(result);
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.get('/api/admin/email-settings', adminControl.authenticateRequest, adminControl.requirePermission('company_settings', 'view'), async (req, res) => {
      try {
        const cfg = await emailService.getSmtpConfig({ includePassword: false });
        res.json({ ok: true, settings: cfg, can_edit: adminControl.hasPermission(req.user.permissions, 'company_settings', 'edit') });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.put('/api/admin/email-settings', adminControl.authenticateRequest, adminControl.requirePermission('company_settings', 'edit'), async (req, res) => {
      try {
        const b = req.body || {};
        const requestedUser = String(b.smtp_user || emailService.COMPANY_GMAIL_ADDRESS).trim().toLowerCase();
        const requestedFrom = String(b.from_email || emailService.COMPANY_GMAIL_ADDRESS).trim().toLowerCase();
        if (requestedUser !== emailService.COMPANY_GMAIL_ADDRESS || requestedFrom !== emailService.COMPANY_GMAIL_ADDRESS) {
          return res.status(400).json({
            ok: false,
            error: `All official AgriGuardian emails must be sent exclusively from ${emailService.COMPANY_GMAIL_ADDRESS}. Personal or alternate sender accounts are not permitted.`
          });
        }

        const prev = await get(`SELECT * FROM email_settings WHERE id = 1`);
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const passEnc = (b.smtp_pass && String(b.smtp_pass).trim())
          ? adminControl.encryptSecret(String(b.smtp_pass).trim())
          : (prev?.smtp_pass_enc || '');

        const bridgeUrl = String(b.gmail_bridge_url ?? prev?.gmail_bridge_url ?? '').trim();
        if (bridgeUrl && !/^https:\/\/script\.google\.com\/macros\/s\//i.test(bridgeUrl)) {
          return res.status(400).json({
            ok: false,
            error: 'Gmail HTTPS Bridge URL must be a valid Google Apps Script Web App URL starting with https://script.google.com/macros/s/...'
          });
        }
        const bridgeSecretEnc = (b.gmail_bridge_secret && String(b.gmail_bridge_secret).trim())
          ? adminControl.encryptSecret(String(b.gmail_bridge_secret).trim())
          : (prev?.gmail_bridge_secret_enc || '');

        const host = String(b.smtp_host || emailService.COMPANY_GMAIL_HOST).trim() || emailService.COMPANY_GMAIL_HOST;
        const port = parseInt(b.smtp_port, 10) || emailService.COMPANY_GMAIL_PORT;
        const secure = b.smtp_secure ? 1 : 0;

        await run(
          `UPDATE email_settings SET
            smtp_host = ?, smtp_port = ?, smtp_secure = ?, smtp_user = ?, smtp_pass_enc = ?,
            gmail_bridge_url = ?, gmail_bridge_secret_enc = ?,
            from_name = ?, from_email = ?, reply_to = ?, updated_by = ?, updated_at = ?
           WHERE id = 1`,
          [
            host,
            port,
            secure,
            emailService.COMPANY_GMAIL_ADDRESS,
            passEnc,
            bridgeUrl,
            bridgeSecretEnc,
            String(b.from_name || emailService.COMPANY_SENDER_NAME).trim(),
            emailService.COMPANY_GMAIL_ADDRESS,
            emailService.COMPANY_GMAIL_ADDRESS,
            req.user.name,
            now
          ]
        );

        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'UPDATE_EMAIL_SMTP_SETTINGS',
          recordType: 'Email Settings',
          recordId: 'SMTP-CONFIG',
          documentNumber: 'SMTP-CONFIG',
          newValue: {
            smtp_host: host,
            smtp_port: port,
            smtp_user: emailService.COMPANY_GMAIL_ADDRESS,
            from_email: emailService.COMPANY_GMAIL_ADDRESS,
            bridge_configured: Boolean(bridgeUrl && bridgeSecretEnc)
          },
          details: `Updated AgriGuardian Gmail delivery configuration (${bridgeUrl ? 'HTTPS Bridge Port 443' : `${host}:${port}`} / ${emailService.COMPANY_GMAIL_ADDRESS})`,
          actionResult: 'Success'
        });

        const updated = await emailService.getSmtpConfig({ includePassword: false });
        res.json({ ok: true, settings: updated, message: `Gmail delivery settings for ${emailService.COMPANY_GMAIL_ADDRESS} saved securely.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/admin/email-settings/test', adminControl.authenticateRequest, adminControl.requirePermission('company_settings', 'edit'), async (req, res) => {
      try {
        const cfg = await emailService.getSmtpConfig({ includePassword: true });
        if (!cfg.configured) {
          return res.status(400).json({
            ok: false,
            error: `Please save either the Gmail HTTPS Bridge URL + Secret (recommended for Render Free Tier) or Gmail App Password for ${emailService.COMPANY_GMAIL_ADDRESS} before testing.`
          });
        }

        if (cfg.bridge_configured) {
          const check = await emailService.sendViaGmailBridge({
            bridgeUrl: cfg.gmail_bridge_url,
            bridgeSecret: cfg.gmail_bridge_secret,
            verifyOnly: true
          });
          return res.json({
            ok: true,
            mode: 'gmail_https_bridge',
            message: `AgriGuardian Gmail HTTPS Bridge (Port 443) verified successfully! Active sender: ${check.sender || cfg.from_email}.`
          });
        }

        const transporter = nodemailer.createTransport({
          host: cfg.smtp_host,
          port: cfg.smtp_port,
          secure: cfg.smtp_secure,
          requireTLS: !cfg.smtp_secure,
          family: 4,
          connectionTimeout: 10000,
          greetingTimeout: 10000,
          auth: { user: cfg.smtp_user, pass: cfg.smtp_pass }
        });
        await transporter.verify();
        res.json({ ok: true, mode: 'gmail_smtp', message: `Gmail SMTP connection verified successfully for ${cfg.smtp_user} (${cfg.smtp_host}:${cfg.smtp_port}, ${cfg.encryption}).` });
      } catch (err) {
        const isTimeout = /timeout|ETIMEDOUT/i.test(String(err.message || ''));
        const msg = isTimeout
          ? 'Connection timeout on SMTP port 587/465 — Render Free Tier blocks outbound SMTP ports. Use the free 1-minute Gmail HTTPS Bridge (Port 443) below to send directly from agriguardians@gmail.com!'
          : `Gmail verification failed: ${err.message}`;
        res.status(502).json({ ok: false, error: msg });
      }
    });

    // -----------------------------------------------------------------------
    // F. ROLE-SPECIFIC DASHBOARD SUMMARY & ADMIN DATABASE BACKUP
    // -----------------------------------------------------------------------
    app.get('/api/dashboard/role-summary', adminControl.authenticateRequest, async (req, res) => {
      try {
        const role = req.user.normalized_role;
        const today = new Date().toISOString().substring(0, 10);
        const announcements = await all(`SELECT * FROM announcements ORDER BY id DESC LIMIT 5`);

        if (role === 'Staff') {
          const myUpdates = await all(`SELECT * FROM daily_work_updates WHERE user_id = ? ORDER BY work_date DESC, id DESC LIMIT 10`, [req.user.id]);
          const todayUpdate = myUpdates.find(u => u.work_date === today) || null;
          const myTasks = await all(`SELECT * FROM staff_tasks WHERE user_id = ? OR LOWER(employee_name) = LOWER(?) ORDER BY due_date ASC`, [req.user.id, req.user.name]);
          const emp = req.user.employee_id
            ? await get(`SELECT * FROM employees WHERE id = ?`, [req.user.employee_id])
            : await get(`SELECT * FROM employees WHERE LOWER(name) = LOWER(?)`, [req.user.name]);
          return res.json({
            ok: true,
            role,
            today_submitted: Boolean(todayUpdate && todayUpdate.status !== 'Draft'),
            today_update: todayUpdate,
            my_tasks: myTasks,
            pending_tasks_count: myTasks.filter(t => t.status !== 'Completed').length,
            recent_updates: myUpdates,
            profile: emp || req.user,
            announcements
          });
        }

        const empCount = (await get(`SELECT COUNT(*) as c FROM employees`)).c;
        const intCount = (await get(`SELECT COUNT(*) as c FROM interns`)).c;
        const todayUpdates = await all(`SELECT * FROM daily_work_updates WHERE work_date = ? ORDER BY id DESC`, [today]);
        const recentUpdates = await all(`SELECT * FROM daily_work_updates ORDER BY work_date DESC, id DESC LIMIT 10`);
        const pendingWorkReview = (await get(`SELECT COUNT(*) as c FROM daily_work_updates WHERE status = 'Submitted'`)).c;

        const summary = {
          ok: true,
          role,
          employees: empCount,
          interns: intCount,
          today_work_updates_count: todayUpdates.length,
          pending_work_reviews: pendingWorkReview,
          recent_work_updates: recentUpdates,
          announcements
        };

        if (['HR Manager', 'Admin', 'Director'].includes(role)) {
          summary.recent_documents = await all(`SELECT id, doc_no, doc_type, recipient_name, issue_date, status FROM documents ORDER BY id DESC LIMIT 6`);
          summary.upcoming_joinings = await all(`SELECT id, name, employee_code, designation, department, joining_date FROM employees ORDER BY joining_date DESC LIMIT 5`);
          summary.department_summary = await all(`SELECT department, COUNT(*) as staff_count FROM employees GROUP BY department ORDER BY staff_count DESC`);
        }

        if (['Finance Manager', 'Admin', 'Director'].includes(role)) {
          summary.total_quotations = (await get(`SELECT COUNT(*) as c FROM quotations`)).c;
          summary.pending_approvals = (await get(`SELECT COUNT(*) as c FROM quotations WHERE status IN ('Pending Approval','Review')`)).c;
          summary.total_invoices = (await get(`SELECT COUNT(*) as c FROM invoices`)).c;
          summary.paid_invoices = (await get(`SELECT COUNT(*) as c FROM invoices WHERE status = 'Paid'`)).c;
          summary.unpaid_invoices = (await get(`SELECT COUNT(*) as c FROM invoices WHERE status != 'Paid'`)).c;
          const fin = await get(`SELECT SUM(total_amount) as invoiced, SUM(amount_paid) as collected, SUM(balance) as outstanding FROM invoices`);
          summary.total_invoiced = round2(fin?.invoiced || 0);
          summary.total_collected = round2(fin?.collected || 0);
          summary.outstanding_balance = round2(fin?.outstanding || 0);
          summary.recent_invoices = await all(`SELECT id, invoice_no, customer_name, total_amount, balance, status, due_date FROM invoices ORDER BY id DESC LIMIT 6`);
        }

        res.json(summary);
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // Admin Database Backup Download
    app.get('/api/admin/backup', adminControl.authenticateRequest, adminControl.requirePermission('company_settings', 'edit'), async (req, res) => {
      try {
        if (!fs.existsSync(DB_PATH)) return res.status(404).json({ ok: false, error: 'Database file not found.' });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
        const filename = `agriguardian_backup_${stamp}.db`;
        await adminControl.logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'DOWNLOAD_DB_BACKUP',
          recordType: 'System Backup',
          recordId: filename,
          documentNumber: filename,
          details: `${req.user.name} downloaded persistent SQLite database backup`,
          actionResult: 'Success'
        });
        res.download(DB_PATH, filename);
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });
  }

  return {
    calculateBillingTotals,
    initEnhancementsSchema,
    registerEnhancementRoutes
  };
}

module.exports = {
  round2,
  calculateBillingTotals,
  createPortalEnhancements
};
