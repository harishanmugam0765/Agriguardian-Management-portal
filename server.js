/**
 * AgriGuardian Private Limited — Production Enterprise Management Engine
 * Full-Stack Node.js + Express + Persistent SQLite & MongoDB Ready Backend
 */

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = process.env.PORT || 8080;
const JWT_SECRET = process.env.JWT_SECRET || 'agri-production-jwt-token-secret-2026';

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve Static Frontend Assets
const PUBLIC_DIR = path.join(__dirname, 'public');
app.use(express.static(PUBLIC_DIR));

// Ensure Data Directory Exists
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'agriguardian.db');

// Initialize SQLite Database
const db = new sqlite3.Database(DB_PATH, (err) => {
  if (err) {
    console.error('Failed to open database:', err.message);
  } else {
    console.log('Connected to SQLite persistent database at:', DB_PATH);
  }
});

// Helper for Promisified Queries
const run = (sql, params = []) => new Promise((resolve, reject) => {
  db.run(sql, params, function (err) {
    if (err) reject(err);
    else resolve({ lastID: this.lastID, changes: this.changes });
  });
});

const get = (sql, params = []) => new Promise((resolve, reject) => {
  db.get(sql, params, (err, row) => {
    if (err) reject(err);
    else resolve(row);
  });
});

const all = (sql, params = []) => new Promise((resolve, reject) => {
  db.all(sql, params, (err, rows) => {
    if (err) reject(err);
    else resolve(rows || []);
  });
});

// Initialize Configurable Numbering Engine, Admin Control, PDF Generator, Email Service & Portal Enhancements
const { createNumberingEngine } = require('./server/numberingEngine');
const { createAdminControl } = require('./server/adminControl');
const pdfGenerator = require('./server/pdfGenerator');
const { createEmailService } = require('./server/emailService');
const { createPortalEnhancements } = require('./server/portalEnhancements');

const numberingEngine = createNumberingEngine({ run, get, all });
const adminControl = createAdminControl({ app, run, get, all, JWT_SECRET, numberingEngine });
const emailService = createEmailService({ run, get, all, adminControl, pdfGenerator });
const portalEnhancements = createPortalEnhancements({ app, run, get, all, DB_PATH, numberingEngine, adminControl, pdfGenerator, emailService });

// Audit Logger (delegates to structured append-only audit logger)
async function logAudit(userName, action, entity, entityRef, details, extra = {}) {
  const actor = extra.req?.user;
  await adminControl.logAuditEvent({
    userId: actor?.id ?? extra.userId ?? null,
    userName: actor?.name || userName || 'System',
    userRole: actor?.role || extra.userRole || 'System',
    action,
    recordType: extra.recordType || entity || 'System',
    recordId: extra.recordId || entityRef || '-',
    documentNumber: extra.documentNumber || entityRef || '-',
    previousValue: extra.previousValue ?? null,
    newValue: extra.newValue ?? null,
    details: details || '',
    actionResult: extra.actionResult || 'Success'
  });
}

// Legacy Atomic Sequence Number Generator (used only for auxiliary codes like CUS/VEN/DOC)
async function getNextNumber(prefix, year) {
  const key = `${prefix}-${year}`;
  const tableMap = {
    CUS: { table: 'customers', col: 'customer_code' },
    VEN: { table: 'vendors', col: 'vendor_code' },
    DOC: { table: 'documents', col: 'doc_no' }
  };
  let maxExisting = 0;
  const meta = tableMap[prefix];
  if (meta) {
    const existingRows = await all(`SELECT ${meta.col} AS code FROM ${meta.table} WHERE ${meta.col} LIKE ?`, [`%-${year}-%`]);
    for (const r of existingRows) {
      const m = String(r.code || '').match(/(\d+)$/);
      if (m) maxExisting = Math.max(maxExisting, parseInt(m[1], 10));
    }
  }
  const row = await get(`SELECT current_seq FROM sequence_counters WHERE seq_key = ?`, [key]);
  let nextSeq = Math.max(1, maxExisting + 1);
  if (!row) {
    await run(`INSERT INTO sequence_counters (seq_key, year, current_seq) VALUES (?, ?, ?)`, [key, year, nextSeq]);
  } else {
    nextSeq = Math.max(row.current_seq + 1, maxExisting + 1);
    await run(`UPDATE sequence_counters SET current_seq = ? WHERE seq_key = ?`, [nextSeq, key]);
  }
  return nextSeq;
}

// Database Initialization & Schema Seeding
async function initDatabase() {
  await run(`
    CREATE TABLE IF NOT EXISTS sequence_counters (
      seq_key TEXT PRIMARY KEY,
      year INTEGER NOT NULL,
      current_seq INTEGER NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      title TEXT NOT NULL,
      department TEXT NOT NULL,
      email TEXT,
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS company_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      company_name TEXT NOT NULL,
      brand_tagline TEXT,
      udyam_reg TEXT NOT NULL,
      registered_office TEXT NOT NULL,
      primary_email TEXT NOT NULL,
      primary_phone TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      bank_acc TEXT NOT NULL,
      bank_ifsc TEXT NOT NULL,
      bank_branch TEXT NOT NULL,
      quote_terms TEXT,
      offer_terms TEXT,
      cert_text TEXT,
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      employee_code TEXT UNIQUE NOT NULL,
      designation TEXT NOT NULL,
      department TEXT NOT NULL,
      joining_date TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      status TEXT NOT NULL DEFAULT 'Active',
      salary TEXT,
      address TEXT,
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS interns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      intern_code TEXT UNIQUE NOT NULL,
      college TEXT NOT NULL,
      designation TEXT NOT NULL,
      domain TEXT,
      joining_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      mentor TEXT,
      stipend TEXT,
      email TEXT,
      phone TEXT,
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_code TEXT UNIQUE NOT NULL,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      contact_person TEXT,
      email TEXT,
      phone TEXT,
      address TEXT,
      village TEXT,
      district TEXT,
      state TEXT NOT NULL DEFAULT 'Tamil Nadu',
      gstin TEXT,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS vendors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      contact_person TEXT,
      email TEXT,
      phone TEXT,
      category TEXT NOT NULL,
      address TEXT,
      gstin TEXT,
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'Unit',
      unit_price REAL NOT NULL,
      tax_rate REAL DEFAULT 0
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS quotations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quote_no TEXT UNIQUE NOT NULL,
      category TEXT NOT NULL,
      customer_id INTEGER NOT NULL,
      customer_name TEXT NOT NULL,
      contact_details TEXT,
      billing_address TEXT,
      target_cohort TEXT,
      project_title TEXT NOT NULL,
      quote_date TEXT NOT NULL,
      valid_until TEXT NOT NULL,
      line_items_json TEXT NOT NULL,
      milestones_json TEXT NOT NULL,
      subtotal REAL NOT NULL,
      discount REAL DEFAULT 0,
      tax_amount REAL DEFAULT 0,
      total_amount REAL NOT NULL,
      commercial_terms TEXT,
      bank_details TEXT,
      prepared_by TEXT NOT NULL,
      signatory TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Draft',
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT UNIQUE NOT NULL,
      quotation_id INTEGER,
      quotation_ref TEXT,
      customer_id INTEGER,
      customer_name TEXT NOT NULL,
      customer_category TEXT NOT NULL,
      billing_address TEXT,
      invoice_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      line_items_json TEXT NOT NULL,
      subtotal REAL NOT NULL,
      discount REAL DEFAULT 0,
      tax_amount REAL DEFAULT 0,
      total_amount REAL NOT NULL,
      amount_paid REAL DEFAULT 0,
      balance REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Unpaid',
      payment_terms TEXT,
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT UNIQUE NOT NULL,
      invoice_id INTEGER NOT NULL,
      invoice_no TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      payment_date TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_mode TEXT NOT NULL,
      reference_no TEXT,
      notes TEXT,
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_no TEXT UNIQUE NOT NULL,
      doc_type TEXT NOT NULL,
      category TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      recipient_sub TEXT,
      subject TEXT,
      body TEXT,
      signatory TEXT NOT NULL,
      signatory_title TEXT,
      issue_date TEXT NOT NULL,
      valid_until TEXT,
      status TEXT NOT NULL DEFAULT 'Draft',
      meta_json TEXT,
      created_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id INTEGER NOT NULL,
      ref_no TEXT NOT NULL,
      approver_name TEXT NOT NULL,
      approver_role TEXT NOT NULL,
      decision TEXT NOT NULL,
      comments TEXT,
      decided_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      doc_ref TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      status TEXT NOT NULL,
      message_id TEXT NOT NULL,
      sent_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_name TEXT NOT NULL,
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      entity_ref TEXT,
      details TEXT,
      timestamp TEXT NOT NULL
    )
  `);

  // Seed 5 Core System Users
  const usersCount = (await get(`SELECT COUNT(*) as count FROM users`)).count;
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

  if (usersCount === 0) {
    const defaultUsers = [
      ['saivignesh', 'Director@2026', 'Saivignesh R V', 'Super Admin', 'Founder & CEO', 'Executive Management', 'saivignesh@agriguardian.in'],
      ['haripriya', 'Director@2026', 'Haripriya S', 'Super Admin', 'Director & CFO', 'Finance & Administration', 'haripriya@agriguardian.in'],
      ['shengian', 'Director@2026', 'Shengian T', 'Super Admin', 'Director & Managing Director', 'Operations & Strategy', 'shengian@agriguardian.in'],
      ['hr', 'HR@2026', 'Harini Sri M', 'HR Manager', 'Project Management Lead & HR', 'Human Resources', 'hr@agriguardian.in'],
      ['finance', 'Finance@2026', 'Kanika H A', 'Finance Manager', 'Financial Documentation Specialist', 'Finance', 'finance@agriguardian.in']
    ];
    for (const u of defaultUsers) {
      await run(
        `INSERT INTO users (username, password, name, role, title, department, email, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [...u, now]
      );
    }
    console.log('Seeded 5 core authorized accounts.');
  }

  // Seed Company Settings
  const settingsCount = (await get(`SELECT COUNT(*) as count FROM company_settings`)).count;
  if (settingsCount === 0) {
    await run(`
      INSERT INTO company_settings (
        id, company_name, brand_tagline, udyam_reg, registered_office, primary_email, primary_phone,
        bank_name, bank_acc, bank_ifsc, bank_branch, quote_terms, offer_terms, cert_text, updated_at
      ) VALUES (
        1, 'AgriGuardian Private Limited', 'A Farmer''s Product — Agricultural Robotics & Operations',
        'U01639TN2026PTC194498', 'Jeppiaar Institute, Jeppiaar Nagar, Kunnam, Sriperumbudur, Kanchipuram - 631604, Tamil Nadu',
        'agriguardians@gmail.com', '+91 8072078836',
        'Union Bank of India', '520101269970136', 'UBIN0912786', 'Chennai Perambur Branch',
        '1. Fee covers 196 students for full 3-month duration with all materials.\n2. Student attendance and performance tracking shared bi-weekly with school.',
        'Your internship will embrace orientation and give emphasis on learning new skills with a deeper understanding of concepts through hands-on application.',
        'has successfully completed a comprehensive technical internship in Machine Learning and Applied AI at AgriGuardian Private Limited.',
        ?
      )
    `, [now]);
  } else {
    // Migrate any existing database record to CIN
    await run(`UPDATE company_settings SET udyam_reg = 'U01639TN2026PTC194498' WHERE udyam_reg LIKE 'UDHAYAM%' OR udyam_reg IS NULL`);
  }

  // Seed 15 Real Employees
  const empCount = (await get(`SELECT COUNT(*) as count FROM employees`)).count;
  if (empCount === 0) {
    const EMPLOYEES = [
      ['Sabari Krishnan I', 'AG-EMP-2026-0001', 'Operations Analyst', 'Company Operations', '2026-09-22', 'sabari@agriguardian.in', '+91 94441 23001'],
      ['Kaviya Sri S', 'AG-EMP-2026-0002', 'GIS & Data Specialist', 'Technical', '2026-09-22', 'kaviya@agriguardian.in', '+91 94441 23002'],
      ['Jas Annuncia M', 'AG-EMP-2026-0003', 'Machine Learning Engineer', 'Technical', '2026-09-22', 'annuncia@agriguardian.in', '+91 94441 23003'],
      ['Harini Sri M', 'AG-EMP-2026-0004', 'Project Management Lead', 'Management', '2026-09-22', 'harini@agriguardian.in', '+91 94441 23004'],
      ['Kaarnikkaa S', 'AG-EMP-2026-0005', 'Software Integration Engineer', 'Technical', '2026-09-22', 'kaarnikkaa@agriguardian.in', '+91 94441 23005'],
      ['Kanika H A', 'AG-EMP-2026-0006', 'Financial Documentation Specialist', 'Financial', '2026-09-22', 'kanika@agriguardian.in', '+91 94441 23006'],
      ['Evelyn Lurdz J', 'AG-EMP-2026-0007', 'Operations Associate', 'Technical', '2026-09-22', 'evelyn@agriguardian.in', '+91 94441 23007'],
      ['Rishi Kumar J', 'AG-EMP-2026-0008', 'Geospatial Data Engineer', 'Technical', '2026-09-22', 'rishi@agriguardian.in', '+91 94441 23008'],
      ['Dharani Sri P', 'AG-EMP-2026-0009', 'Production Operations Specialist', 'Company Operations', '2026-09-22', 'dharani@agriguardian.in', '+91 94441 23009'],
      ['Kamalesh R', 'AG-EMP-2026-0010', 'Technical Operations Associate', 'Technical', '2026-09-22', 'kamalesh@agriguardian.in', '+91 94441 23010'],
      ['Aarthi R', 'AG-EMP-2026-0011', 'Machine Learning Specialist', 'Technical', '2026-09-22', 'aarthi@agriguardian.in', '+91 94441 23011'],
      ['Saman Nihal L R', 'AG-EMP-2026-0012', 'Project Documentation Associate', 'Management', '2026-09-22', 'saman@agriguardian.in', '+91 94441 23012'],
      ['Kavipriya A', 'AG-EMP-2026-0013', 'Operations Associate', 'Company Operations', '2026-09-22', 'kavipriya@agriguardian.in', '+91 94441 23013'],
      ['M. Kaviyarasu', 'AG-EMP-2026-0014', 'Technical Associate', 'Technical', '2026-09-22', 'kaviyarasu@agriguardian.in', '+91 94441 23014'],
      ['Raga Shri V S', 'AG-EMP-2026-0015', 'Technology & Media Specialist', 'Technology', '2026-09-22', 'ragashri@agriguardian.in', '+91 94441 23015']
    ];

    for (const emp of EMPLOYEES) {
      await run(
        `INSERT INTO employees (name, employee_code, designation, department, joining_date, email, phone, status, salary, address, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', '₹35,000/mo', 'Chennai, Tamil Nadu', ?)`,
        [...emp, now]
      );
    }
  }

  // Seed Sample Intern
  const internCount = (await get(`SELECT COUNT(*) as count FROM interns`)).count;
  if (internCount === 0) {
    await run(`
      INSERT INTO interns (name, intern_code, college, designation, domain, joining_date, end_date, mentor, stipend, email, phone, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      'Kamali B', 'AG-INT-2025-0001', 'Panimalar Engineering College, Chennai',
      'Machine Learning', 'Machine Learning Internship', '2025-12-01', '2025-12-15',
      'Jas Annuncia M', 'Performance Stipend', 'kamali.b@panimalar.edu', '+91 99401 55667',
      'Completed', now
    ]);
  }

  // Seed Sample Customers (School & Farmer)
  const custCount = (await get(`SELECT COUNT(*) as count FROM customers`)).count;
  if (custCount === 0) {
    await run(`
      INSERT INTO customers (customer_code, category, name, contact_person, email, phone, address, village, district, state, gstin, notes, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      'AG-CUS-2026-0001', 'School', 'Shree A.G. Jain Higher Secondary School',
      'School Principal / Management', 'agjain.school@gmail.com', '+91 44 2538 1200',
      'No. 19, Thulasingam Street, Elephant Gate Police Station Signal, Sowcarpet',
      '', 'Chennai - 600001', 'Tamil Nadu', '33AAAAA0000A1Z5', 'Target Cohort: Classes 6th to 9th',
      'Active', now
    ]);

    await run(`
      INSERT INTO customers (customer_code, category, name, contact_person, email, phone, address, village, district, state, gstin, notes, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      'AG-CUS-2026-0002', 'Farmer', 'Green Acres Organic Farm',
      'Thiru. R. Murugesan', 'murugesan.farms@gmail.com', '+91 94433 88123',
      'Survey No. 42/1, Vadakkipalayam Road', 'Vadakkipalayam', 'Pollachi, Coimbatore',
      'Tamil Nadu', '', 'Cardamom & Coconut plantation, 18 acres', 'Active', now
    ]);
  }

  // Seed Sample Vendors
  const venCount = (await get(`SELECT COUNT(*) as count FROM vendors`)).count;
  if (venCount === 0) {
    await run(`
      INSERT INTO vendors (vendor_code, name, contact_person, email, phone, category, address, gstin, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      'AG-VEN-2026-0001', 'RoboTech Components Pvt Ltd', 'Rajesh Sharma',
      'sales@robotechcomponents.in', '+91 98410 77123', 'IoT & Electronics',
      '14 Guindy Industrial Estate, Chennai', '33AABCR1234F1Z8', 'Active', now
    ]);
  }

  // Seed Products
  const prodCount = (await get(`SELECT COUNT(*) as count FROM products`)).count;
  if (prodCount === 0) {
    const products = [
      ['3-Month Student Skill Development Program', 'Hands-on robotics, AI, and electronics course for classes 6th to 9th with materials & bi-weekly reports', 'School Program', 'Student', 400.0, 0.0],
      ['Smart Agri IoT & Weather Station Node', 'Autonomous field weather station with soil moisture, temp, humidity, and LoRaWAN gateway', 'Hardware', 'Unit', 35000.0, 18.0],
      ['AI Drone Multispectral Crop Health Survey', 'High-resolution NDVI and thermal imaging mapping per session for disease detection', 'Service', 'Session', 15000.0, 18.0],
      ['Automated Micro-Drip Irrigation Controller', 'Solar-powered GSM irrigation controller with motorized valve interfaces', 'Hardware', 'Kit', 22000.0, 18.0]
    ];
    for (const p of products) {
      await run(`INSERT INTO products (name, description, category, unit, unit_price, tax_rate) VALUES (?, ?, ?, ?, ?, ?)`, p);
    }
  }

  // Seed Sample Quotation
  const quoteCount = (await get(`SELECT COUNT(*) as count FROM quotations`)).count;
  if (quoteCount === 0) {
    const lineItems = [
      { grade: 'Class 6th Standard', strength: 38, fee: 400, total: 15200, remarks: 'Confirmed Enrollment' },
      { grade: 'Class 7th Standard', strength: 46, fee: 400, total: 18400, remarks: 'Confirmed Enrollment' },
      { grade: 'Class 8th Standard', strength: 43, fee: 400, total: 17200, remarks: 'Confirmed Enrollment' },
      { grade: 'Class 9th Standard', strength: 69, fee: 400, total: 27600, remarks: 'Confirmed Enrollment' }
    ];
    const milestones = [
      { milestone: '1st Installment (Program Inception)', share: 40, due: 'Month 1 (Inception)', amount: 31360, scope: 'Curriculum onboarding, workbooks & week 1-4 sessions' },
      { milestone: '2nd Installment (Mid-Term Review)', share: 30, due: 'Month 2 (Mid-Term)', amount: 23520, scope: 'Mid-course assessment, practical tests & month 2 sessions' },
      { milestone: '3rd Installment (Final Review & Certificates)', share: 30, due: 'Month 3 (Completion)', amount: 23520, scope: 'Final evaluations, student certifications & showcase project' }
    ];

    await run(`
      INSERT INTO quotations (
        quote_no, category, customer_id, customer_name, contact_details, billing_address,
        target_cohort, project_title, quote_date, valid_until, line_items_json, milestones_json,
        subtotal, discount, tax_amount, total_amount, commercial_terms, bank_details,
        prepared_by, signatory, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      'QTN-2026-SCH01', 'School', 1, 'Shree A.G. Jain Higher Secondary School',
      '+91 44 2538 1200 | agjain.school@gmail.com', 'No. 19, Thulasingam Street, Sowcarpet, Chennai - 600001',
      'Grade 6th to 9th Standard', 'AI, ROBOTICS & DRONE TECHNOLOGY FOUNDATION PROGRAM',
      '2026-10-26', '2026-11-25', JSON.stringify(lineItems), JSON.stringify(milestones),
      78400.0, 0.0, 0.0, 78400.0,
      '1. Fee covers 196 students for full 3-month duration with all materials.\n2. Student attendance and performance tracking shared bi-weekly with school.',
      'Bank Name: Union Bank of India | A/c no: 520101269970136 | IFSC Code: UBIN0912786 | Branch: Chennai Perambur Branch',
      'Sabari Krishnan I', 'SAIVIGNESH R V', 'Approved', now
    ]);

    // Seed Corresponding Invoice
    await run(`
      INSERT INTO invoices (
        invoice_no, quotation_id, quotation_ref, customer_id, customer_name, customer_category,
        billing_address, invoice_date, due_date, line_items_json, subtotal, discount, tax_amount,
        total_amount, amount_paid, balance, status, payment_terms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      'AG-INV-2026-0001', 1, 'QTN-2026-SCH01', 1, 'Shree A.G. Jain Higher Secondary School', 'School',
      'No. 19, Thulasingam Street, Sowcarpet, Chennai - 600001', '2026-10-26', '2026-11-10',
      JSON.stringify(lineItems), 78400.0, 0.0, 0.0, 78400.0, 31360.0, 47040.0, 'Partially Paid',
      'Installment 1 paid upon inception; Installment 2 due in month 2', now
    ]);

    // Seed Milestone 1 Payment Receipt
    await run(`
      INSERT INTO payments (receipt_no, invoice_id, invoice_no, customer_name, payment_date, amount, payment_mode, reference_no, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      'AG-RCP-2026-0001', 1, 'AG-INV-2026-0001', 'Shree A.G. Jain Higher Secondary School',
      '2026-10-26', 31360.0, 'NEFT / RTGS', 'NEFT-UBIN-26102026-0091', '40% advance milestone 1 settled', now
    ]);

    // Seed Sample Documents
    await run(`
      INSERT INTO documents (doc_no, doc_type, category, recipient_name, recipient_sub, subject, body, signatory, signatory_title, issue_date, valid_until, status, meta_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      'AG-CERT-2025-0001', 'Internship Certificate', 'Intern', 'Kamali B', 'Panimalar Engineering College, Chennai',
      'Certificate of Internship Completion', 'Machine Learning & Applied AI Internship',
      'SAIVIGNESH R V', 'FOUNDER & CEO', '2025-12-15', '-', 'Issued', '{}', now
    ]);
  }

  // Initialize Admin Control tables, migrations, default roles, templates, SOPs, signatories, and numbering rules
  await adminControl.initAdminSchema();
  // Initialize Staff accounts, Daily Work Updates, Tasks, Announcements, Billing extensions, Credit Notes, and Email Service
  await portalEnhancements.initEnhancementsSchema();
}

// =========================================================================
// API ROUTES
// =========================================================================

// Auth: Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const cleanUser = String(username || '').trim().toLowerCase();
    const cleanPass = String(password || '').trim();

    const user = await get(
      `SELECT id, username, password, name, role, title, department, email, employee_id, status FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?`,
      [cleanUser, cleanUser]
    );

    if (!user) {
      await logAudit(cleanUser || 'Anonymous', 'LOGIN_FAILED', 'Authentication', '-', `Failed login for non-existent user: ${cleanUser}`, { actionResult: 'Failed' });
      return res.status(401).json({ ok: false, error: 'Invalid username or official email address.' });
    }

    if (user.status && user.status !== 'Active') {
      return res.status(403).json({ ok: false, error: 'This account is currently inactive. Contact HR or Admin.' });
    }

    // Verify password dynamically against database (supports bcrypt hash or direct stored password)
    let passwordValid = false;
    if (user.password && (user.password.startsWith('$2a$') || user.password.startsWith('$2b$'))) {
      passwordValid = await bcrypt.compare(cleanPass, user.password);
    } else {
      passwordValid = (user.password === cleanPass);
    }

    if (!passwordValid) {
      await logAudit(user.name, 'LOGIN_FAILED', 'Authentication', `USER-${user.id}`, `Incorrect password attempt for ${user.username}`, { userId: user.id, userRole: user.role, actionResult: 'Failed' });
      return res.status(401).json({ ok: false, error: 'Invalid username or password.' });
    }

    const permissions = await adminControl.getRolePermissions(user.role);

    // Issue signed JWT token (7-day session)
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role, name: user.name },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    await logAudit(user.name, 'USER_LOGIN', 'Authentication', `USER-${user.id}`, `${user.name} signed in dynamically as ${user.role}`, { userId: user.id, userRole: user.role });

    res.json({
      ok: true,
      token,
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        role: user.role,
        normalized_role: adminControl.normalizeRoleName(user.role),
        title: user.title,
        department: user.department,
        email: user.email,
        employee_id: user.employee_id || null,
        permissions
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Auth: Logout
app.post('/api/auth/logout', adminControl.attachOptionalUser, async (req, res) => {
  const author = req.user?.name || req.body.name || 'User';
  await logAudit(author, 'USER_LOGOUT', 'Authentication', req.user ? `USER-${req.user.id}` : '-', `${author} signed out`, { req });
  res.json({ ok: true, message: 'Logged out successfully' });
});

// Auth: Me
app.get('/api/auth/me', adminControl.authenticateRequest, async (req, res) => {
  res.json({ ok: true, user: req.user });
});

// Auth: Users List
app.get('/api/auth/users', adminControl.authenticateRequest, async (req, res) => {
  try {
    const users = await all(`SELECT id, username, name, role, title, department, email, employee_id, status FROM users ORDER BY id ASC`);
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Global Search (Role-Scoped & Authenticated)
app.get('/api/search', adminControl.authenticateRequest, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    if (!q) {
      return res.json({ employees: [], interns: [], customers: [], quotations: [], invoices: [] });
    }

    const likeQ = `%${q}%`;
    const canViewAllHR = adminControl.hasPermission(req.user.permissions, 'employee_management', 'view') && req.user.permissions.employee_management?.scope !== 'own';
    const canViewFinance = adminControl.hasPermission(req.user.permissions, 'quotations_invoices', 'view');

    const employees = canViewAllHR ? await all(
      `SELECT id, name, employee_code, designation, department, status FROM employees
       WHERE LOWER(name) LIKE ? OR LOWER(employee_code) LIKE ? OR LOWER(department) LIKE ? OR LOWER(designation) LIKE ?`,
      [likeQ, likeQ, likeQ, likeQ]
    ) : [];

    const interns = canViewAllHR ? await all(
      `SELECT id, name, intern_code, college, designation, status FROM interns
       WHERE LOWER(name) LIKE ? OR LOWER(intern_code) LIKE ? OR LOWER(college) LIKE ? OR LOWER(designation) LIKE ?`,
      [likeQ, likeQ, likeQ, likeQ]
    ) : [];

    const customers = canViewFinance ? await all(
      `SELECT id, name, customer_code, category, contact_person, district FROM customers
       WHERE LOWER(name) LIKE ? OR LOWER(customer_code) LIKE ? OR LOWER(category) LIKE ? OR LOWER(contact_person) LIKE ?`,
      [likeQ, likeQ, likeQ, likeQ]
    ) : [];

    const quotations = canViewFinance ? await all(
      `SELECT id, quote_no, customer_name, project_title, total_amount, status FROM quotations
       WHERE LOWER(quote_no) LIKE ? OR LOWER(customer_name) LIKE ? OR LOWER(project_title) LIKE ?`,
      [likeQ, likeQ, likeQ]
    ) : [];

    const invoices = canViewFinance ? await all(
      `SELECT id, invoice_no, customer_name, total_amount, balance, status FROM invoices
       WHERE LOWER(invoice_no) LIKE ? OR LOWER(customer_name) LIKE ?`,
      [likeQ, likeQ]
    ) : [];

    res.json({ employees, interns, customers, quotations, invoices });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dashboard Statistics (Authenticated & Role-Scoped)
app.get('/api/dashboard', adminControl.authenticateRequest, async (req, res) => {
  try {
    const canViewHR = adminControl.hasPermission(req.user.permissions, 'employee_management', 'view') && req.user.permissions.employee_management?.scope !== 'own';
    const canViewFinance = adminControl.hasPermission(req.user.permissions, 'quotations_invoices', 'view');

    const empCount = canViewHR ? (await get(`SELECT COUNT(*) as c FROM employees`)).c : 0;
    const intCount = canViewHR ? (await get(`SELECT COUNT(*) as c FROM interns`)).c : 0;
    const schCount = canViewFinance ? (await get(`SELECT COUNT(*) as c FROM customers WHERE category = 'School'`)).c : 0;
    const farCount = canViewFinance ? (await get(`SELECT COUNT(*) as c FROM customers WHERE category = 'Farmer'`)).c : 0;
    const pendingQuotes = canViewFinance ? (await get(`SELECT COUNT(*) as c FROM quotations WHERE status IN ('Pending Approval','Review')`)).c : 0;
    const issuedQuotes = canViewFinance ? (await get(`SELECT COUNT(*) as c FROM quotations WHERE status = 'Approved'`)).c : 0;

    const totals = canViewFinance
      ? await get(`SELECT SUM(total_amount) as total_inv, SUM(amount_paid) as total_col, SUM(balance) as total_bal FROM invoices`)
      : { total_inv: 0, total_col: 0, total_bal: 0 };
    const recentQuotes = canViewFinance ? await all(`SELECT id, quote_no, customer_name, total_amount, status, quote_date FROM quotations ORDER BY id DESC LIMIT 5`) : [];
    const recentInvoices = canViewFinance ? await all(`SELECT id, invoice_no, customer_name, total_amount, balance, status FROM invoices ORDER BY id DESC LIMIT 5`) : [];
    const recentAudits = req.user.normalized_role === 'Staff'
      ? await all(`SELECT * FROM audit_logs WHERE user_id = ? OR LOWER(user_name) = LOWER(?) ORDER BY id DESC LIMIT 6`, [req.user.id, req.user.name])
      : await all(`SELECT * FROM audit_logs ORDER BY id DESC LIMIT 6`);

    res.json({
      employees: empCount,
      interns: intCount,
      schools: schCount,
      farmers: farCount,
      pending_quotations: pendingQuotes,
      issued_quotations: issuedQuotes,
      total_invoiced: totals.total_inv || 0,
      total_collected: totals.total_col || 0,
      outstanding_balance: totals.total_bal || 0,
      recent_quotations: recentQuotes,
      recent_invoices: recentInvoices,
      recent_audits: recentAudits
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Employees CRUD
app.get('/api/employees', adminControl.authenticateRequest, adminControl.requirePermission('employee_management', 'view'), async (req, res) => {
  try {
    const scope = req.user.permissions.employee_management?.scope;
    let list;
    if (scope === 'own') {
      list = await all(`SELECT * FROM employees WHERE LOWER(email) = LOWER(?) OR LOWER(name) = LOWER(?) ORDER BY id ASC`, [req.user.email || '', req.user.name || '']);
    } else {
      list = await all(`SELECT * FROM employees ORDER BY id ASC`);
    }
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/employees', adminControl.authenticateRequest, adminControl.requirePermission('employee_management', 'create'), async (req, res) => {
  try {
    const targetYear = req.body.year ? parseInt(req.body.year, 10) : new Date().getFullYear();
    const generated = await numberingEngine.generateNextNumber('employee_id', { year: targetYear });
    const code = generated.number;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const { name, designation, department, joining_date, email, phone, salary, address } = req.body;
    const ins = await run(
      `INSERT INTO employees (name, employee_code, designation, department, joining_date, email, phone, status, salary, address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?)`,
      [name, code, designation, department, joining_date || now.substring(0, 10), email || '', phone || '', salary || '₹35,000/mo', address || '', now]
    );

    await logAudit(req.user.name, 'REGISTER_EMPLOYEE', 'Employee', code, `Onboarded ${name}`, {
      req, recordId: `EMP-${ins.lastID}`, documentNumber: code, newValue: { name, employee_code: code, designation, department }
    });
    res.status(201).json({ ok: true, id: ins.lastID, employee_code: code });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/employees/:id', adminControl.authenticateRequest, adminControl.requirePermission('employee_management', 'edit'), async (req, res) => {
  try {
    const eid = parseInt(req.params.id, 10);
    const prev = await get(`SELECT * FROM employees WHERE id = ?`, [eid]);
    if (!prev) return res.status(404).json({ error: 'Employee not found' });

    const { name, designation, department, joining_date, email, phone, salary, status } = req.body;
    await run(
      `UPDATE employees SET name=?, designation=?, department=?, joining_date=?, email=?, phone=?, salary=?, status=?
       WHERE id=?`,
      [name, designation, department, joining_date, email || '', phone || '', salary || '₹35,000/mo', status || 'Active', eid]
    );

    await logAudit(req.user.name, 'UPDATE_EMPLOYEE', 'Employee', prev.employee_code, `Updated employee ${name}`, {
      req, recordId: `EMP-${eid}`, documentNumber: prev.employee_code,
      previousValue: { name: prev.name, designation: prev.designation, department: prev.department, status: prev.status },
      newValue: { name, designation, department, status: status || 'Active' }
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/employees/:id', adminControl.authenticateRequest, adminControl.requirePermission('employee_management', 'delete'), async (req, res) => {
  try {
    const eid = parseInt(req.params.id, 10);
    const prev = await get(`SELECT * FROM employees WHERE id = ?`, [eid]);
    await run(`DELETE FROM employees WHERE id=?`, [eid]);
    await logAudit(req.user.name, 'DELETE_EMPLOYEE', 'Employee', prev?.employee_code || `EMP-${eid}`, `Removed employee ${prev?.name || eid} (ID permanently retired)`, {
      req, recordId: `EMP-${eid}`, documentNumber: prev?.employee_code || `EMP-${eid}`, previousValue: prev
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Interns CRUD
app.get('/api/interns', adminControl.authenticateRequest, adminControl.requirePermission('employee_management', 'view'), async (req, res) => {
  try {
    const list = await all(`SELECT * FROM interns ORDER BY id ASC`);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/interns', adminControl.authenticateRequest, adminControl.requirePermission('employee_management', 'create'), async (req, res) => {
  try {
    const targetYear = req.body.year ? parseInt(req.body.year, 10) : new Date().getFullYear();
    const generated = await numberingEngine.generateNextNumber('intern_id', { year: targetYear });
    const code = generated.number;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const { name, college, designation, domain, joining_date, end_date, mentor, stipend, email, phone } = req.body;
    const ins = await run(
      `INSERT INTO interns (name, intern_code, college, designation, domain, joining_date, end_date, mentor, stipend, email, phone, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)`,
      [name, code, college || '', designation, domain || designation, joining_date || now.substring(0, 10), end_date || now.substring(0, 10), mentor || 'Jas Annuncia M', stipend || 'Performance Stipend', email || '', phone || '', now]
    );

    await logAudit(req.user.name, 'REGISTER_INTERN', 'Intern', code, `Onboarded intern ${name}`, {
      req, recordId: `INT-${ins.lastID}`, documentNumber: code, newValue: { name, intern_code: code, college, designation }
    });
    res.status(201).json({ ok: true, id: ins.lastID, intern_code: code });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/interns/:id', adminControl.authenticateRequest, adminControl.requirePermission('employee_management', 'edit'), async (req, res) => {
  try {
    const iid = parseInt(req.params.id, 10);
    const prev = await get(`SELECT * FROM interns WHERE id = ?`, [iid]);
    if (!prev) return res.status(404).json({ error: 'Intern not found' });

    const { name, college, designation, domain, joining_date, end_date, mentor, stipend, email, phone, status } = req.body;
    await run(
      `UPDATE interns SET name=?, college=?, designation=?, domain=?, joining_date=?, end_date=?, mentor=?, stipend=?, email=?, phone=?, status=?
       WHERE id=?`,
      [name, college || '', designation, domain || designation, joining_date, end_date, mentor || 'Jas Annuncia M', stipend || 'Performance Stipend', email || '', phone || '', status || 'Active', iid]
    );

    await logAudit(req.user.name, 'UPDATE_INTERN', 'Intern', prev.intern_code, `Updated intern ${name}`, {
      req, recordId: `INT-${iid}`, documentNumber: prev.intern_code,
      previousValue: { name: prev.name, status: prev.status, mentor: prev.mentor },
      newValue: { name, status: status || 'Active', mentor: mentor || 'Jas Annuncia M' }
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/interns/:id', adminControl.authenticateRequest, adminControl.requirePermission('employee_management', 'delete'), async (req, res) => {
  try {
    const iid = parseInt(req.params.id, 10);
    const prev = await get(`SELECT * FROM interns WHERE id = ?`, [iid]);
    await run(`DELETE FROM interns WHERE id=?`, [iid]);
    await logAudit(req.user.name, 'DELETE_INTERN', 'Intern', prev?.intern_code || `INT-${iid}`, `Removed intern ${prev?.name || iid} (ID permanently retired)`, {
      req, recordId: `INT-${iid}`, documentNumber: prev?.intern_code || `INT-${iid}`, previousValue: prev
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Customers CRUD
app.get('/api/customers', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'view'), async (req, res) => {
  try {
    const list = await all(`SELECT * FROM customers ORDER BY id ASC`);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/customers', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'create'), async (req, res) => {
  try {
    const { category, name, contact_person, email, phone, address, village, district, state, gstin, notes } = req.body || {};
    const cleanName = String(name || '').trim();
    if (!cleanName) return res.status(400).json({ error: 'Client name is required.' });

    const allowedCategories = ['School', 'Farmer', 'Other'];
    const cleanCategory = allowedCategories.includes(category) ? category : 'Other';
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(phone || '').trim();

    if (cleanEmail) {
      const dupEmail = await get(`SELECT id, customer_code, name FROM customers WHERE LOWER(TRIM(email)) = ?`, [cleanEmail]);
      if (dupEmail) return res.status(409).json({ error: `Duplicate client: email already registered to ${dupEmail.name} (${dupEmail.customer_code}).` });
    }
    if (cleanPhone && cleanPhone.length >= 8) {
      const dupPhone = await get(`SELECT id, customer_code, name FROM customers WHERE TRIM(phone) = ?`, [cleanPhone]);
      if (dupPhone) return res.status(409).json({ error: `Duplicate client: phone already registered to ${dupPhone.name} (${dupPhone.customer_code}).` });
    }

    const year = new Date().getFullYear();
    const seq = await getNextNumber('CUS', year);
    const code = `AG-CUS-${year}-${String(seq).padStart(4, '0')}`;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const ins = await run(
      `INSERT INTO customers (customer_code, category, name, contact_person, email, phone, address, village, district, state, gstin, notes, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)`,
      [code, cleanCategory, cleanName, contact_person || '', cleanEmail, cleanPhone, address || '', village || '', district || '', state || 'Tamil Nadu', gstin || '', notes || '', now]
    );

    await logAudit(req.user.name, 'REGISTER_CUSTOMER', 'Customer', code, `Registered ${cleanCategory} ${cleanName}`, {
      req, recordId: `CUS-${ins.lastID}`, documentNumber: code, newValue: { name: cleanName, category: cleanCategory, email: cleanEmail }
    });
    res.status(201).json({ ok: true, id: ins.lastID, customer_code: code });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/customers/:id', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'edit'), async (req, res) => {
  try {
    const cid = parseInt(req.params.id, 10);
    const prev = await get(`SELECT * FROM customers WHERE id = ?`, [cid]);
    if (!prev) return res.status(404).json({ error: 'Client not found' });

    const { name, category, contact_person, email, phone, address, village, district, state, gstin, notes, status } = req.body || {};
    const allowedCategories = ['School', 'Farmer', 'Other'];
    const cleanCategory = allowedCategories.includes(category) ? category : (prev.category || 'School');

    await run(
      `UPDATE customers SET name=?, category=?, contact_person=?, email=?, phone=?, address=?, village=?, district=?, state=?, gstin=?, notes=?, status=?
       WHERE id=?`,
      [name || prev.name, cleanCategory, contact_person ?? prev.contact_person ?? '', email ?? prev.email ?? '', phone ?? prev.phone ?? '', address ?? prev.address ?? '', village ?? prev.village ?? '', district ?? prev.district ?? '', state || prev.state || 'Tamil Nadu', gstin ?? prev.gstin ?? '', notes ?? prev.notes ?? '', status || prev.status || 'Active', cid]
    );

    await logAudit(req.user.name, 'UPDATE_CUSTOMER', 'Customer', prev.customer_code, `Updated client ${name || prev.name}`, {
      req, recordId: `CUS-${cid}`, documentNumber: prev.customer_code,
      previousValue: { name: prev.name, category: prev.category, email: prev.email },
      newValue: { name: name || prev.name, category: cleanCategory, email: email ?? prev.email }
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/customers/:id', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'delete'), async (req, res) => {
  try {
    const cid = parseInt(req.params.id, 10);
    const prev = await get(`SELECT * FROM customers WHERE id = ?`, [cid]);
    if (!prev) return res.status(404).json({ error: 'Client not found' });
    await run(`DELETE FROM customers WHERE id=?`, [cid]);
    await logAudit(req.user.name, 'DELETE_CUSTOMER', 'Customer', prev.customer_code, `Removed client ${prev.name}`, {
      req, recordId: `CUS-${cid}`, documentNumber: prev.customer_code, previousValue: prev
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Vendors CRUD
app.get('/api/vendors', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'view'), async (req, res) => {
  try {
    const list = await all(`SELECT * FROM vendors ORDER BY id ASC`);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/vendors', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'create'), async (req, res) => {
  try {
    const year = new Date().getFullYear();
    const seq = await getNextNumber('VEN', year);
    const code = `AG-VEN-${year}-${String(seq).padStart(4, '0')}`;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const { name, contact_person, email, phone, category, address, gstin } = req.body || {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'Vendor name is required.' });
    const ins = await run(
      `INSERT INTO vendors (vendor_code, name, contact_person, email, phone, category, address, gstin, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)`,
      [code, String(name).trim(), contact_person || '', email || '', phone || '', category || 'IoT & Electronics', address || '', gstin || '', now]
    );

    await logAudit(req.user.name, 'REGISTER_VENDOR', 'Vendor', code, `Registered vendor ${name}`, {
      req, recordId: `VEN-${ins.lastID}`, documentNumber: code, newValue: { name, category }
    });
    res.status(201).json({ ok: true, id: ins.lastID, vendor_code: code });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/vendors/:id', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'edit'), async (req, res) => {
  try {
    const vid = parseInt(req.params.id, 10);
    const prev = await get(`SELECT * FROM vendors WHERE id = ?`, [vid]);
    if (!prev) return res.status(404).json({ error: 'Vendor not found' });
    const { name, category, contact_person, email, phone, address, gstin, status } = req.body || {};

    await run(
      `UPDATE vendors SET name=?, category=?, contact_person=?, email=?, phone=?, address=?, gstin=?, status=?
       WHERE id=?`,
      [name || prev.name, category || prev.category || 'IoT & Electronics', contact_person ?? prev.contact_person ?? '', email ?? prev.email ?? '', phone ?? prev.phone ?? '', address ?? prev.address ?? '', gstin ?? prev.gstin ?? '', status || prev.status || 'Active', vid]
    );

    await logAudit(req.user.name, 'UPDATE_VENDOR', 'Vendor', prev.vendor_code, `Updated vendor ${name || prev.name}`, {
      req, recordId: `VEN-${vid}`, documentNumber: prev.vendor_code
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/vendors/:id', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'delete'), async (req, res) => {
  try {
    const vid = parseInt(req.params.id, 10);
    const prev = await get(`SELECT * FROM vendors WHERE id = ?`, [vid]);
    if (!prev) return res.status(404).json({ error: 'Vendor not found' });
    await run(`DELETE FROM vendors WHERE id=?`, [vid]);
    await logAudit(req.user.name, 'DELETE_VENDOR', 'Vendor', prev.vendor_code, `Removed vendor ${prev.name}`, {
      req, recordId: `VEN-${vid}`, documentNumber: prev.vendor_code, previousValue: prev
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Products & Catalog
app.get('/api/products', adminControl.authenticateRequest, async (req, res) => {
  try {
    const list = await all(`SELECT * FROM products ORDER BY id ASC`);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Helper to parse rendered_snapshot_json safely
function parseSnapshotField(row) {
  if (!row) return row;
  if (row.rendered_snapshot_json) {
    try { row.rendered_snapshot = JSON.parse(row.rendered_snapshot_json); } catch (_) { row.rendered_snapshot = null; }
  }
  return row;
}

// Quotations
app.get('/api/quotations', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'view'), async (req, res) => {
  try {
    const list = await all(`SELECT * FROM quotations ORDER BY id DESC`);
    for (const q of list) {
      try { q.line_items = JSON.parse(q.line_items_json || '[]'); } catch (e) { q.line_items = []; }
      try { q.milestones = JSON.parse(q.milestones_json || '[]'); } catch (e) { q.milestones = []; }
      parseSnapshotField(q);
    }
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/quotations', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'create'), async (req, res) => {
  try {
    const targetYear = req.body.year ? parseInt(req.body.year, 10) : new Date().getFullYear();
    const {
      category, customer_id, customer_name, client_code, client_email, client_phone,
      contact_details, billing_address, target_cohort, project_title, quote_date, valid_until,
      line_items, milestones, subtotal, total_amount, discount_type, discount_value,
      additional_charges, commercial_terms, notes, status, signatory, signatory_id
    } = req.body;

    const cleanCat = ['School', 'Farmer', 'Other'].includes(category) ? category : 'School';
    const ruleKey = cleanCat === 'School' ? 'school_quotation' : 'farmer_quotation';
    const templateKey = cleanCat === 'School' ? 'school_quotation' : 'farmer_quotation';

    const generated = await numberingEngine.generateNextNumber(ruleKey, { year: targetYear });
    const quoteNo = generated.number;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const finalQuoteDate = quote_date || now.substring(0, 10);
    const finalValidUntil = valid_until || new Date(Date.now() + 30 * 86400000).toISOString().substring(0, 10);

    // Exact decimal billing calculation when line_items are supplied
    const hasItems = Array.isArray(line_items) && line_items.length > 0;
    const calc = hasItems
      ? portalEnhancements.calculateBillingTotals(line_items, { discount_type, discount_value, additional_charges })
      : {
          line_items: [],
          subtotal: Number(subtotal || total_amount || 0),
          discount_type: discount_type || 'flat',
          discount_value: Number(discount_value || 0),
          discount: Number(discount_value || 0),
          taxable_amount: Number(subtotal || total_amount || 0),
          tax_amount: 0,
          additional_charges: Number(additional_charges || 0),
          total_amount: Number(total_amount || subtotal || 0)
        };

    // Freeze live company details, banking info, active template, and signatory into immutable snapshot
    const snapshot = await adminControl.buildDocumentSnapshot({
      templateKey,
      includeBanking: true,
      signatoryId: signatory_id,
      signatoryName: signatory
    });
    const bankSummary = snapshot.banking
      ? `Bank Name: ${snapshot.banking.bank_name} | A/c Holder: ${snapshot.banking.bank_account_holder} | A/c no: ${snapshot.banking.bank_acc} | IFSC: ${snapshot.banking.bank_ifsc} | Branch: ${snapshot.banking.bank_branch}`
      : '';
    const termsText = commercial_terms || snapshot.template?.terms_and_conditions || '1. Fee covers all listed items/students with full materials.\n2. Payments due per agreed milestones.';
    const initialStatus = ['Draft', 'Review', 'Pending Approval'].includes(status) ? status : 'Pending Approval';

    const ins = await run(
      `INSERT INTO quotations (
        quote_no, category, customer_id, customer_name, client_code, client_email, client_phone,
        contact_details, billing_address, target_cohort, project_title, quote_date, valid_until,
        line_items_json, milestones_json, subtotal, discount_type, discount_value, discount,
        taxable_amount, tax_amount, additional_charges, total_amount, commercial_terms, notes,
        bank_details, prepared_by, signatory, status, rendered_snapshot_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        quoteNo, cleanCat, customer_id || 1, customer_name, client_code || '',
        client_email || '', client_phone || '', contact_details || '', billing_address || '',
        target_cohort || '', project_title || 'Commercial Proposal', finalQuoteDate, finalValidUntil,
        JSON.stringify(calc.line_items), JSON.stringify(milestones || []),
        calc.subtotal, calc.discount_type, calc.discount_value, calc.discount,
        calc.taxable_amount, calc.tax_amount, calc.additional_charges, calc.total_amount,
        termsText, notes || '', bankSummary,
        req.user.name, snapshot.signatory?.full_name || signatory || 'SAIVIGNESH R V',
        initialStatus, JSON.stringify(snapshot), now
      ]
    );

    await logAudit(req.user.name, 'CREATE_QUOTATION', 'Quotation', quoteNo, `Created ${cleanCat} quote for Rs. ${calc.total_amount}`, {
      req, recordId: `QTN-${ins.lastID}`, documentNumber: quoteNo,
      newValue: { quote_no: quoteNo, category: cleanCat, customer_name, total_amount: calc.total_amount, status: initialStatus, template_version: snapshot.template_version }
    });
    res.status(201).json({ ok: true, id: ins.lastID, quote_no: quoteNo, totals: calc, rendered_snapshot: snapshot });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Convert Quotation to Invoice
app.post('/api/quotations/:id/convert-to-invoice', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'create'), async (req, res) => {
  try {
    const qid = parseInt(req.params.id, 10);
    const quote = await get(`SELECT * FROM quotations WHERE id = ?`, [qid]);
    if (!quote) return res.status(404).json({ error: 'Quotation not found' });

    const targetYear = req.body.year ? parseInt(req.body.year, 10) : new Date().getFullYear();
    const generated = await numberingEngine.generateNextNumber('invoice', { year: targetYear });
    const invoiceNo = generated.number;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const dueDate = new Date(Date.now() + 15 * 86400000).toISOString().substring(0, 10);

    // Capture immutable invoice snapshot (with current company + banking + invoice template + default finance signatory)
    const snapshot = await adminControl.buildDocumentSnapshot({
      templateKey: 'invoice',
      includeBanking: true
    });

    const ins = await run(
      `INSERT INTO invoices (
        invoice_no, quotation_id, quotation_ref, customer_id, customer_name, customer_category,
        client_code, client_email, client_phone, billing_address, invoice_date, due_date,
        line_items_json, subtotal, discount_type, discount_value, discount, taxable_amount,
        tax_amount, additional_charges, total_amount, amount_paid, balance, status,
        payment_terms, notes, rendered_snapshot_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'Unpaid', ?, ?, ?, ?)`,
      [
        invoiceNo, quote.id, quote.quote_no, quote.customer_id, quote.customer_name, quote.category,
        quote.client_code || '', quote.client_email || '', quote.client_phone || '',
        quote.billing_address, now.substring(0, 10), dueDate, quote.line_items_json,
        quote.subtotal, quote.discount_type || 'flat', quote.discount_value || 0, quote.discount || 0,
        quote.taxable_amount || quote.subtotal, quote.tax_amount || 0, quote.additional_charges || 0,
        quote.total_amount, quote.total_amount,
        quote.commercial_terms || snapshot.template?.terms_and_conditions || 'Payment due within 15 days of invoice date',
        quote.notes || '', JSON.stringify(snapshot), now
      ]
    );

    await run(`UPDATE quotations SET status = 'Converted to Invoice' WHERE id = ?`, [qid]);
    await logAudit(req.user.name, 'CONVERT_QUOTE_TO_INVOICE', 'Invoice', invoiceNo, `Converted ${quote.quote_no} to ${invoiceNo}`, {
      req, recordId: `INV-${ins.lastID}`, documentNumber: invoiceNo,
      newValue: { invoice_no: invoiceNo, quotation_ref: quote.quote_no, total_amount: quote.total_amount, template_version: snapshot.template_version }
    });

    res.json({ ok: true, id: ins.lastID, invoice_no: invoiceNo, rendered_snapshot: snapshot });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Invoices
app.get('/api/invoices', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'view'), async (req, res) => {
  try {
    const list = await all(`SELECT * FROM invoices ORDER BY id DESC`);
    for (const inv of list) {
      try { inv.line_items = JSON.parse(inv.line_items_json || '[]'); } catch (e) { inv.line_items = []; }
      parseSnapshotField(inv);
    }
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Payments
app.get('/api/payments', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'view'), async (req, res) => {
  try {
    const list = await all(`SELECT * FROM payments ORDER BY id DESC`);
    for (const p of list) parseSnapshotField(p);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/payments', adminControl.authenticateRequest, adminControl.requirePermission('quotations_invoices', 'create'), async (req, res) => {
  try {
    const { invoice_id, amount, payment_mode, reference_no, notes, year } = req.body;
    const inv = await get(`SELECT * FROM invoices WHERE id = ?`, [invoice_id]);
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    const payAmount = parseFloat(amount) || 0;
    const targetYear = year ? parseInt(year, 10) : new Date().getFullYear();
    const generated = await numberingEngine.generateNextNumber('payment_receipt', { year: targetYear });
    const receiptNo = generated.number;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const snapshot = await adminControl.buildDocumentSnapshot({
      templateKey: 'payment_receipt',
      includeBanking: true
    });

    const ins = await run(
      `INSERT INTO payments (receipt_no, invoice_id, invoice_no, customer_name, payment_date, amount, payment_mode, reference_no, notes, rendered_snapshot_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [receiptNo, inv.id, inv.invoice_no, inv.customer_name, now.substring(0, 10), payAmount, payment_mode || 'Bank Transfer', reference_no || '-', notes || '', JSON.stringify(snapshot), now]
    );

    const newPaid = inv.amount_paid + payAmount;
    const newBalance = Math.max(0, inv.total_amount - newPaid);
    const newStatus = newBalance <= 0 ? 'Paid' : 'Partially Paid';

    await run(`UPDATE invoices SET amount_paid = ?, balance = ?, status = ? WHERE id = ?`, [newPaid, newBalance, newStatus, inv.id]);
    await logAudit(req.user.name, 'RECORD_PAYMENT', 'Payment', receiptNo, `Received ₹${payAmount} for ${inv.invoice_no}`, {
      req, recordId: `RCP-${ins.lastID}`, documentNumber: receiptNo,
      previousValue: { invoice_paid: inv.amount_paid, invoice_balance: inv.balance, status: inv.status },
      newValue: { receipt_no: receiptNo, amount: payAmount, invoice_paid: newPaid, invoice_balance: newBalance, status: newStatus }
    });

    res.status(201).json({ ok: true, id: ins.lastID, receipt_no: receiptNo, new_balance: newBalance, status: newStatus, rendered_snapshot: snapshot });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Helper: map doc_type text to canonical template key
function resolveTemplateKeyFromDocType(docType) {
  const s = String(docType || '').toLowerCase();
  if (s.includes('cert') || s.includes('completion')) return 'internship_completion';
  if (s.includes('intern') && s.includes('offer')) return 'internship_offer';
  if (s.includes('offer')) return 'employee_offer';
  if (s.includes('experience') || s.includes('relieving')) return 'experience_certificate';
  return null;
}

// Documents
app.get('/api/documents', adminControl.authenticateRequest, adminControl.requirePermission('hr_documents', 'view'), async (req, res) => {
  try {
    const scope = req.user.permissions.hr_documents?.scope;
    let list;
    if (scope === 'own') {
      list = await all(`SELECT * FROM documents WHERE LOWER(recipient_name) = LOWER(?) ORDER BY id DESC`, [req.user.name || '']);
    } else {
      list = await all(`SELECT * FROM documents ORDER BY id DESC`);
    }
    for (const d of list) parseSnapshotField(d);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/documents/:id', adminControl.authenticateRequest, adminControl.requirePermission('hr_documents', 'view'), async (req, res) => {
  try {
    const docId = parseInt(req.params.id, 10);
    const doc = await get(`SELECT * FROM documents WHERE id = ?`, [docId]);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    res.json(parseSnapshotField(doc));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/documents', adminControl.authenticateRequest, adminControl.requirePermission('hr_documents', 'create'), async (req, res) => {
  try {
    const {
      doc_type, category, recipient_name, recipient_sub, subject, body,
      signatory, signatory_id, signatory_title, issue_date, valid_until, status, meta_json
    } = req.body;

    const year = new Date().getFullYear();
    let prefix = 'DOC';
    const typeLower = String(doc_type || '').toLowerCase();
    if (typeLower.includes('cert') || typeLower.includes('completion')) prefix = 'CERT';
    else if (typeLower.includes('intern') && typeLower.includes('offer')) prefix = 'INT-OFF';
    else if (typeLower.includes('offer')) prefix = 'EMP-OFF';
    else if (typeLower.includes('appoint')) prefix = 'APT';
    else if (typeLower.includes('experience') || typeLower.includes('relieving')) prefix = 'EXP';
    else if (typeLower.includes('salary')) prefix = 'SAL-CERT';

    const seq = await getNextNumber(prefix, year);
    const doc_no = `AG-${prefix}-${year}-${String(seq).padStart(4, '0')}`;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const templateKey = resolveTemplateKeyFromDocType(doc_type);
    // Non-financial HR letters strictly exclude banking info
    const snapshot = await adminControl.buildDocumentSnapshot({
      templateKey,
      includeBanking: false,
      signatoryId: signatory_id,
      signatoryName: signatory
    });

    const parsedMeta = typeof meta_json === 'object' && meta_json !== null
      ? { ...meta_json }
      : (() => { try { return JSON.parse(meta_json || '{}'); } catch (_) { return {}; } })();

    // Bind verified signatory asset from authorized_signatories
    if (snapshot.signatory) {
      parsedMeta.signatory_id = snapshot.signatory.id;
      parsedMeta.signatory_img = snapshot.signatory.signature_asset;
      parsedMeta.signatory1_name = snapshot.signatory.full_name;
      parsedMeta.signatory1_title = snapshot.signatory.designation;
      parsedMeta.signatory1_img = snapshot.signatory.signature_asset;
    }
    if (snapshot.secondary_signatory) {
      parsedMeta.signatory2_name = snapshot.secondary_signatory.full_name;
      parsedMeta.signatory2_title = snapshot.secondary_signatory.designation;
      parsedMeta.signatory2_img = snapshot.secondary_signatory.signature_asset;
    }

    const finalSignatory = snapshot.signatory?.full_name || signatory || 'SAIVIGNESH R V';
    const finalSigTitle = snapshot.signatory?.designation || signatory_title || 'FOUNDER & CEO';

    const result = await run(`
      INSERT INTO documents (
        doc_no, doc_type, category, recipient_name, recipient_sub, subject,
        body, signatory, signatory_title, issue_date, valid_until, status, meta_json, rendered_snapshot_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      doc_no,
      doc_type || 'Official Letter',
      category || 'Official Correspondence',
      recipient_name || 'Recipient',
      recipient_sub || '',
      subject || `${doc_type || 'Official Document'} - ${recipient_name || ''}`,
      body || '',
      finalSignatory,
      finalSigTitle,
      issue_date || now.substring(0, 10),
      valid_until || '-',
      status || 'Issued',
      JSON.stringify(parsedMeta),
      JSON.stringify(snapshot),
      now
    ]);

    await logAudit(req.user.name, 'ISSUE_DOCUMENT', 'Document', doc_no, `Generated ${doc_type} for ${recipient_name} (Template v${snapshot.template_version})`, {
      req, recordId: `DOC-${result.lastID}`, documentNumber: doc_no,
      newValue: { doc_no, doc_type, recipient_name, signatory: finalSignatory, template_version: snapshot.template_version }
    });
    res.status(201).json({ ok: true, id: result.lastID, doc_no, rendered_snapshot: snapshot });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/documents/:id', adminControl.authenticateRequest, adminControl.requirePermission('hr_documents', 'delete'), async (req, res) => {
  try {
    const docId = parseInt(req.params.id, 10);
    const doc = await get(`SELECT doc_no, doc_type, recipient_name FROM documents WHERE id = ?`, [docId]);
    await run(`DELETE FROM documents WHERE id = ?`, [docId]);
    if (doc) {
      await logAudit(req.user.name, 'DELETE_DOCUMENT', 'Document', doc.doc_no, `Deleted document issued to ${doc.recipient_name}`, {
        req, recordId: `DOC-${docId}`, documentNumber: doc.doc_no, previousValue: doc
      });
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Approvals
app.get('/api/approvals', adminControl.authenticateRequest, async (req, res) => {
  try {
    const list = await all(`SELECT * FROM approvals ORDER BY id DESC`);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/approvals', adminControl.authenticateRequest, async (req, res) => {
  try {
    const { entity_type, entity_id, decision, comments } = req.body;
    const permModule = entity_type === 'quotation' ? 'quotations_invoices' : 'hr_documents';
    if (!adminControl.hasPermission(req.user.permissions, permModule, 'approve')) {
      return res.status(403).json({ ok: false, error: `Your role (${req.user.role}) is not authorized to approve ${entity_type} records.` });
    }

    let refNo = `${entity_type.toUpperCase()}-${entity_id}`;
    let prevStatus = 'Pending Approval';

    if (entity_type === 'quotation') {
      const q = await get(`SELECT quote_no, status FROM quotations WHERE id = ?`, [entity_id]);
      if (q) {
        refNo = q.quote_no;
        prevStatus = q.status;
      }
      const newStatus = decision === 'Approved' ? 'Approved' : 'Rejected';
      await run(`UPDATE quotations SET status = ? WHERE id = ?`, [newStatus, entity_id]);
    }

    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    await run(
      `INSERT INTO approvals (entity_type, entity_id, ref_no, approver_name, approver_role, decision, comments, decided_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [entity_type, entity_id, refNo, req.user.name, req.user.role, decision, comments || '', now]
    );

    await logAudit(req.user.name, `${decision.toUpperCase()}_${entity_type.toUpperCase()}`, entity_type, refNo, comments || `${decision} ${refNo}`, {
      req, recordId: `${entity_type.toUpperCase()}-${entity_id}`, documentNumber: refNo,
      previousValue: { status: prevStatus }, newValue: { status: decision }
    });
    res.json({ ok: true, decision, ref_no: refNo });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Email Logs (supports optional ?record_type=document&record_id=1 for per-document history)
app.get('/api/email-logs', adminControl.authenticateRequest, async (req, res) => {
  try {
    const canSee = adminControl.hasPermission(req.user.permissions, 'hr_documents', 'send')
      || adminControl.hasPermission(req.user.permissions, 'quotations_invoices', 'send')
      || ['Admin', 'Director'].includes(req.user.normalized_role);
    if (!canSee) {
      return res.status(403).json({ ok: false, error: 'You do not have permission to view official company email history.' });
    }
    const { record_type, record_id } = req.query || {};
    let list;
    if (record_type && record_id) {
      list = await all(
        `SELECT * FROM email_logs WHERE record_type = ? AND record_id = ? ORDER BY id DESC`,
        [String(record_type).toLowerCase(), parseInt(record_id, 10)]
      );
    } else {
      list = await all(`SELECT * FROM email_logs ORDER BY id DESC LIMIT 200`);
    }
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/send-email', adminControl.authenticateRequest, async (req, res) => {
  try {
    const { type, record_id, recipient, cc, subject, body, doc_ref, doc_type } = req.body || {};
    if (!type || !record_id) {
      return res.status(400).json({
        ok: false,
        error: 'Document type and record_id are required to dispatch a real email with PDF attachment via /api/send-document-email.'
      });
    }
    const result = await emailService.sendDocumentEmail({
      type,
      recordId: record_id,
      to: recipient,
      cc,
      subject,
      body,
      req
    });
    if (!result.ok) {
      return res.status(result.statusCode || 502).json(result);
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Register all Admin Control API routes (Settings, Banking Reveal, Signatories, Templates, SOPs, Numbering Rules, Roles & Permissions, Append-Only Audit Trail)
adminControl.registerAdminRoutes();

// Register Management Portal Enhancement routes (Staff Accounts, Daily Work Updates, Tasks, Announcements, Dynamic Billing, Real PDF, Direct SMTP Email, Role Dashboards, DB Backup)
portalEnhancements.registerEnhancementRoutes();

// Single Page Application Fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Start Server
const readyPromise = initDatabase().then(() => {
  if (require.main === module) {
    app.listen(PORT, '0.0.0.0', () => {
      console.log('='.repeat(70));
      console.log(' AGRIGUARDIAN PRIVATE LIMITED — PRODUCTION SERVER');
      console.log(` Running live on: http://0.0.0.0:${PORT}`);
      console.log(` Database: ${DB_PATH}`);
      console.log('='.repeat(70));
    });
  }
}).catch(err => {
  console.error('Failed to initialize database:', err);
});

module.exports = { app, readyPromise, db, numberingEngine, adminControl, pdfGenerator, emailService, portalEnhancements };
