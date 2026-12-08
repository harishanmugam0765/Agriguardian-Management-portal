/**
 * AgriGuardian Private Limited — Admin Control Module
 * Company & Banking Settings, Authorized Signatories, Document Templates & Versioning,
 * Operations SOP Manual, Configurable Numbering Rules API, RBAC Roles & Permissions, and Append-Only Audit Trail.
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const ALLOWED_PLACEHOLDERS = [
  { key: '{{company_name}}', label: 'Company Name', group: 'Company' },
  { key: '{{company_tagline}}', label: 'Brand Tagline', group: 'Company' },
  { key: '{{company_address}}', label: 'Registered Office Address', group: 'Company' },
  { key: '{{company_cin}}', label: 'Corporate ID (CIN)', group: 'Company' },
  { key: '{{company_gstin}}', label: 'Company GSTIN', group: 'Company' },
  { key: '{{company_pan}}', label: 'Company PAN', group: 'Company' },
  { key: '{{company_email}}', label: 'Company Email', group: 'Company' },
  { key: '{{company_phone}}', label: 'Company Phone', group: 'Company' },
  { key: '{{company_website}}', label: 'Company Website', group: 'Company' },
  { key: '{{employee_name}}', label: 'Employee / Intern Name', group: 'HR & Personnel' },
  { key: '{{employee_id}}', label: 'Employee / Intern ID', group: 'HR & Personnel' },
  { key: '{{designation}}', label: 'Designation / Role', group: 'HR & Personnel' },
  { key: '{{department}}', label: 'Department', group: 'HR & Personnel' },
  { key: '{{joining_date}}', label: 'Joining / Start Date', group: 'HR & Personnel' },
  { key: '{{compensation}}', label: 'CTC / Stipend', group: 'HR & Personnel' },
  { key: '{{internship_start_date}}', label: 'Internship Start Date', group: 'Internship' },
  { key: '{{internship_end_date}}', label: 'Internship End Date', group: 'Internship' },
  { key: '{{intern_college}}', label: 'Institution / College', group: 'Internship' },
  { key: '{{mentor_name}}', label: 'Reporting Mentor', group: 'Internship' },
  { key: '{{client_name}}', label: 'Client / School / Farmer Name', group: 'Commercial & Billing' },
  { key: '{{client_address}}', label: 'Client Billing Address', group: 'Commercial & Billing' },
  { key: '{{quotation_number}}', label: 'Quotation Number', group: 'Commercial & Billing' },
  { key: '{{invoice_number}}', label: 'Invoice Number', group: 'Commercial & Billing' },
  { key: '{{receipt_number}}', label: 'Payment Receipt Number', group: 'Commercial & Billing' },
  { key: '{{invoice_amount}}', label: 'Invoice / Quotation Amount', group: 'Commercial & Billing' },
  { key: '{{amount_paid}}', label: 'Amount Paid', group: 'Commercial & Billing' },
  { key: '{{balance_due}}', label: 'Balance Due', group: 'Commercial & Billing' },
  { key: '{{issue_date}}', label: 'Issue / Document Date', group: 'Document Meta' },
  { key: '{{valid_until}}', label: 'Valid Until / Due Date', group: 'Document Meta' },
  { key: '{{document_number}}', label: 'Document Reference No.', group: 'Document Meta' },
  { key: '{{authorized_signatory_name}}', label: 'Authorized Signatory Name', group: 'Signatory' },
  { key: '{{authorized_signatory_designation}}', label: 'Authorized Signatory Designation', group: 'Signatory' },
  { key: '{{bank_name}}', label: 'Bank Name (Financial Only)', group: 'Banking (Financial Docs Only)' },
  { key: '{{bank_account_holder}}', label: 'Account Holder (Financial Only)', group: 'Banking (Financial Docs Only)' },
  { key: '{{bank_account_number}}', label: 'Account Number (Financial Only)', group: 'Banking (Financial Docs Only)' },
  { key: '{{bank_ifsc}}', label: 'IFSC Code (Financial Only)', group: 'Banking (Financial Docs Only)' },
  { key: '{{bank_branch}}', label: 'Bank Branch (Financial Only)', group: 'Banking (Financial Docs Only)' },
  { key: '{{bank_upi_id}}', label: 'UPI ID (Financial Only)', group: 'Banking (Financial Docs Only)' }
];

const ALLOWED_PLACEHOLDER_SET = new Set(ALLOWED_PLACEHOLDERS.map(p => p.key));

const DOCUMENT_TYPE_CATALOG = [
  { key: 'employee_offer', label: 'Employee Offer Letter', category: 'HR', financial: false },
  { key: 'internship_offer', label: 'Internship Offer Letter', category: 'HR', financial: false },
  { key: 'internship_completion', label: 'Internship Completion Letter', category: 'HR', financial: false },
  { key: 'experience_certificate', label: 'Experience Certificate', category: 'HR', financial: false },
  { key: 'school_quotation', label: 'School Quotation', category: 'Finance', financial: true },
  { key: 'farmer_quotation', label: 'Farmer Quotation', category: 'Finance', financial: true },
  { key: 'invoice', label: 'Invoice', category: 'Finance', financial: true },
  { key: 'payment_receipt', label: 'Payment Receipt', category: 'Finance', financial: true }
];

const MODULE_CATALOG = [
  { key: 'daily_work_updates', label: 'Daily Work Updates' },
  { key: 'employee_management', label: 'Employee Management' },
  { key: 'hr_documents', label: 'HR Documents' },
  { key: 'quotations_invoices', label: 'Quotations & Invoices' },
  { key: 'company_settings', label: 'Company Settings' },
  { key: 'template_management', label: 'Template Management' },
  { key: 'numbering_rules', label: 'Numbering Rules' },
  { key: 'roles_permissions', label: 'Roles & Permissions' },
  { key: 'audit_trail', label: 'Audit Trail' },
  { key: 'sop_manual', label: 'Operations SOP Manual' }
];

const DEFAULT_ROLES = [
  {
    role_name: 'Staff',
    description: 'General company employee with access to own profile, own HR documents, own daily work updates, and published SOPs.',
    is_system: 1,
    permissions: {
      daily_work_updates: { scope: 'own', view: true, create: true, edit: true, approve: false, send: false, delete: false },
      employee_management: { scope: 'own', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      hr_documents: { scope: 'own', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      quotations_invoices: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      company_settings: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      template_management: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      numbering_rules: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      roles_permissions: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      audit_trail: { scope: 'own', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      sop_manual: { scope: 'role', view: true, create: false, edit: false, approve: false, send: false, delete: false }
    }
  },
  {
    role_name: 'HR Manager',
    description: 'Manages employees, interns, HR letters/certificates, HR document templates, and HR audit activity.',
    is_system: 1,
    permissions: {
      daily_work_updates: { scope: 'all', view: true, create: true, edit: false, approve: false, send: false, delete: false },
      employee_management: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true },
      hr_documents: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true },
      quotations_invoices: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      company_settings: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      template_management: { scope: 'hr', view: true, create: true, edit: true, approve: false, send: false, delete: false },
      numbering_rules: { scope: 'all', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      roles_permissions: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      audit_trail: { scope: 'hr', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      sop_manual: { scope: 'role', view: true, create: false, edit: false, approve: false, send: false, delete: false }
    }
  },
  {
    role_name: 'Director',
    description: 'Executive leadership with company-wide visibility, document/quotation approval authority, and read-only governance access.',
    is_system: 1,
    permissions: {
      daily_work_updates: { scope: 'all', view: true, create: false, edit: false, approve: true, send: false, delete: false },
      employee_management: { scope: 'all', view: true, create: false, edit: false, approve: true, send: false, delete: false },
      hr_documents: { scope: 'all', view: true, create: false, edit: false, approve: true, send: true, delete: false },
      quotations_invoices: { scope: 'all', view: true, create: false, edit: false, approve: true, send: true, delete: false },
      company_settings: { scope: 'all', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      template_management: { scope: 'all', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      numbering_rules: { scope: 'all', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      roles_permissions: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      audit_trail: { scope: 'all', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      sop_manual: { scope: 'all', view: true, create: false, edit: false, approve: true, send: false, delete: false }
    }
  },
  {
    role_name: 'Finance Manager',
    description: 'Full access to quotations, invoices, payment receipts, finance templates, and finance audit activity.',
    is_system: 1,
    permissions: {
      daily_work_updates: { scope: 'own', view: true, create: true, edit: true, approve: false, send: false, delete: false },
      employee_management: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      hr_documents: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      quotations_invoices: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true },
      company_settings: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      template_management: { scope: 'finance', view: true, create: true, edit: true, approve: false, send: false, delete: false },
      numbering_rules: { scope: 'all', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      roles_permissions: { scope: 'none', view: false, create: false, edit: false, approve: false, send: false, delete: false },
      audit_trail: { scope: 'finance', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      sop_manual: { scope: 'role', view: true, create: false, edit: false, approve: false, send: false, delete: false }
    }
  },
  {
    role_name: 'Admin',
    description: 'Full administrative control across all modules, company & banking settings, signatories, templates, SOPs, numbering rules, roles, and audit logs.',
    is_system: 1,
    permissions: {
      daily_work_updates: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true },
      employee_management: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true },
      hr_documents: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true },
      quotations_invoices: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true },
      company_settings: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true },
      template_management: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true },
      numbering_rules: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true },
      roles_permissions: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true },
      audit_trail: { scope: 'all', view: true, create: false, edit: false, approve: false, send: false, delete: false },
      sop_manual: { scope: 'all', view: true, create: true, edit: true, approve: true, send: true, delete: true }
    }
  }
];

const DEFAULT_TEMPLATES = [
  {
    template_key: 'employee_offer',
    name: 'Employee Offer Letter',
    category: 'HR',
    header_text: '{{company_name}} | CIN: {{company_cin}}',
    intro_paragraph: 'Dear {{employee_name}}, on behalf of {{company_name}}, we are pleased to extend this formal offer of employment for the full-time position of {{designation}} in our {{department}} Department, effective {{joining_date}}.',
    body_content: 'Your annual Cost to Company (CTC) will be {{compensation}}, payable in 12 equal monthly installments subject to applicable statutory deductions.',
    clauses: [
      { title: '1. Probation & Confirmation', content: 'You will serve an initial probationary period of 3 months from {{joining_date}}. Upon satisfactory performance review, your employment will be formally confirmed in writing.' },
      { title: '2. Confidentiality & Intellectual Property', content: 'All source code, robotics designs, AI models, datasets, and operational records created during your tenure remain the exclusive proprietary intellectual property of {{company_name}}.' },
      { title: '3. Notice Period & Working Hours', content: 'Standard working hours are Monday through Saturday, 9:00 AM to 5:30 PM at {{company_address}}. Notice period is 30 days during probation and 60 days post-confirmation.' }
    ],
    terms_and_conditions: 'This offer is contingent upon verification of academic/employment credentials and signing of the corporate NDA.',
    closing_paragraph: 'We look forward to welcoming you to {{company_name}}. Please sign and return a copy of this letter to confirm acceptance.',
    footer_text: '{{company_name}} • {{company_address}} • {{company_email}} • {{company_phone}}',
    signature_position: 'left',
    show_logo: 1,
    show_banking: 0
  },
  {
    template_key: 'internship_offer',
    name: 'Internship Offer Letter',
    category: 'HR',
    header_text: '{{company_name}} | CIN: {{company_cin}}',
    intro_paragraph: 'Welcome to {{company_name}}! Congratulations {{employee_name}} ({{intern_college}}) on your selection for the {{designation}} Internship from {{internship_start_date}} to {{internship_end_date}}.',
    body_content: 'Your internship will embrace structured orientation and hands-on engineering application under the mentorship of {{mentor_name}}. Stipend/Remuneration: {{compensation}}.',
    clauses: [
      { title: '1. Learning & Deliverables', content: 'You will actively participate in assigned research, software/robotics builds, and periodic evaluations conducted by {{mentor_name}}.' },
      { title: '2. Code of Conduct & Confidentiality', content: 'All proprietary research, codebases, and client data accessed at {{company_name}} must remain strictly confidential during and after the internship.' }
    ],
    terms_and_conditions: 'Completion certificates are awarded upon full attendance and submission of final project documentation.',
    closing_paragraph: 'Wishing you a rewarding and impactful internship experience at {{company_name}}.',
    footer_text: '{{company_name}} • {{company_email}} • {{company_phone}}',
    signature_position: 'left',
    show_logo: 1,
    show_banking: 0
  },
  {
    template_key: 'internship_completion',
    name: 'Internship Completion Letter',
    category: 'HR',
    header_text: '{{company_name}} | CIN: {{company_cin}}',
    intro_paragraph: 'This is to proudly certify that {{employee_name}} from {{intern_college}} has successfully completed a comprehensive technical internship in {{designation}} at {{company_name}}.',
    body_content: 'The internship was conducted from {{internship_start_date}} to {{internship_end_date}} under the supervision of {{mentor_name}}. Throughout this tenure, the candidate demonstrated strong diligence, professional integrity, and applied technical capability.',
    clauses: [
      { title: 'Performance Commendation', content: 'All assigned project milestones, technical assessments, and documentation deliverables were completed satisfactorily.' }
    ],
    terms_and_conditions: 'Verification inquiries may be directed to {{company_email}} quoting certificate reference {{document_number}}.',
    closing_paragraph: 'We wish {{employee_name}} continued success in all future academic and professional endeavors.',
    footer_text: 'Issued on {{issue_date}} • {{company_name}} • CIN: {{company_cin}}',
    signature_position: 'dual',
    show_logo: 1,
    show_banking: 0
  },
  {
    template_key: 'experience_certificate',
    name: 'Experience Certificate',
    category: 'HR',
    header_text: '{{company_name}} | CIN: {{company_cin}}',
    intro_paragraph: 'TO WHOMSOEVER IT MAY CONCERN: This is to certify that {{employee_name}} (Employee ID: {{employee_id}}) was employed with {{company_name}} as {{designation}} in the {{department}} Department.',
    body_content: 'Service Tenure: {{joining_date}} to {{valid_until}}. During their association with {{company_name}}, {{employee_name}} exhibited commendable technical competence, reliability, and ethical conduct.',
    clauses: [
      { title: 'Relieving & Clearance Confirmation', content: 'All assigned responsibilities, company assets, and project handovers were formally completed, and there are no outstanding dues against the employee.' }
    ],
    terms_and_conditions: 'This certificate is issued for official employment verification purposes.',
    closing_paragraph: 'We appreciate their contributions to {{company_name}} and wish them every success ahead.',
    footer_text: '{{company_name}} • {{company_address}} • {{company_email}}',
    signature_position: 'left',
    show_logo: 1,
    show_banking: 0
  },
  {
    template_key: 'school_quotation',
    name: 'School Quotation',
    category: 'Finance',
    header_text: '{{company_name}} • {{company_address}} • {{company_phone}}',
    intro_paragraph: 'Commercial Proposal & Skill Development Quotation ({{quotation_number}}) prepared for {{client_name}}, {{client_address}}.',
    body_content: 'Total Quotation Value: {{invoice_amount}}. Valid Until: {{valid_until}}. Program includes hands-on STEM, AI, Robotics & Drone lab curriculum, training workbooks, kits, and completion certificates.',
    clauses: [
      { title: '1. Program Coverage & Materials', content: 'Quoted fee covers the full student cohort for the scheduled program duration including lab kits and training materials.' },
      { title: '2. Progress Reporting', content: 'Student attendance, assessment scores, and project showcase updates will be shared bi-weekly with school leadership.' }
    ],
    terms_and_conditions: '1. Fee covers all enrolled students for full duration with materials.\n2. Payments to be remitted as per milestone schedule to our official bank account.',
    closing_paragraph: 'For acceptance, please sign and return this quotation or issue a formal Work Order referencing {{quotation_number}}.',
    footer_text: 'Bank: {{bank_name}} | A/C Holder: {{bank_account_holder}} | A/C: {{bank_account_number}} | IFSC: {{bank_ifsc}} | Branch: {{bank_branch}}',
    signature_position: 'right',
    show_logo: 1,
    show_banking: 1
  },
  {
    template_key: 'farmer_quotation',
    name: 'Farmer Quotation',
    category: 'Finance',
    header_text: '{{company_name}} • Agricultural Robotics & IoT Solutions • {{company_phone}}',
    intro_paragraph: 'AgriTech Equipment & Field Service Quotation ({{quotation_number}}) prepared for {{client_name}}, {{client_address}}.',
    body_content: 'Total Commercial Value: {{invoice_amount}}. Quotation Date: {{issue_date}} | Valid Until: {{valid_until}}.',
    clauses: [
      { title: '1. Hardware Warranty & Field Commissioning', content: 'All AgriGuardian smart IoT nodes and irrigation controllers include on-site installation, calibration, and 12-month hardware warranty.' },
      { title: '2. Payment & Delivery Timeline', content: '50% advance upon order confirmation and 50% upon on-site commissioning and field demonstration.' }
    ],
    terms_and_conditions: 'Taxes (GST) applicable as per HSN/SAC codes. Delivery within 10–14 business days from advance receipt.',
    closing_paragraph: 'Thank you for partnering with {{company_name}} for precision farming automation.',
    footer_text: 'Bank: {{bank_name}} | A/C: {{bank_account_number}} | IFSC: {{bank_ifsc}} | UPI: {{bank_upi_id}}',
    signature_position: 'right',
    show_logo: 1,
    show_banking: 1
  },
  {
    template_key: 'invoice',
    name: 'Invoice',
    category: 'Finance',
    header_text: '{{company_name}} • CIN: {{company_cin}} • GSTIN: {{company_gstin}}',
    intro_paragraph: 'TAX / COMMERCIAL INVOICE {{invoice_number}} billed to {{client_name}}, {{client_address}}.',
    body_content: 'Invoice Date: {{issue_date}} | Due Date: {{valid_until}} | Total Amount: {{invoice_amount}} | Paid: {{amount_paid}} | Balance Due: {{balance_due}}.',
    clauses: [
      { title: '1. Payment Remittance Instructions', content: 'Please remit payment via NEFT/RTGS/IMPS/UPI referencing Invoice Number {{invoice_number}} to the authorized bank account listed below.' },
      { title: '2. Late Payment Policy', content: 'Invoices are payable by {{valid_until}}. Please share UTR/transaction reference with {{company_email}} for immediate receipt issuance.' }
    ],
    terms_and_conditions: 'All disputes are subject to Chennai, Tamil Nadu jurisdiction. This is an officially authorized invoice from {{company_name}}.',
    closing_paragraph: 'We appreciate your timely payment and continued association with {{company_name}}.',
    footer_text: 'Remit To: {{bank_account_holder}} | {{bank_name}} | A/C: {{bank_account_number}} | IFSC: {{bank_ifsc}} | Branch: {{bank_branch}}',
    signature_position: 'right',
    show_logo: 1,
    show_banking: 1
  },
  {
    template_key: 'payment_receipt',
    name: 'Payment Receipt',
    category: 'Finance',
    header_text: '{{company_name}} • Official Payment Acknowledgment • CIN: {{company_cin}}',
    intro_paragraph: 'OFFICIAL PAYMENT RECEIPT {{receipt_number}} acknowledging payment received from {{client_name}} against Invoice {{invoice_number}}.',
    body_content: 'Payment Date: {{issue_date}} | Amount Received: {{amount_paid}} | Remaining Balance on Invoice: {{balance_due}}.',
    clauses: [
      { title: 'Settlement Confirmation', content: 'This receipt confirms verified credit into {{company_name}} bank account ({{bank_name}}, {{bank_branch}}). Subject to realization for cheque/NEFT transfers.' }
    ],
    terms_and_conditions: 'Retain this official receipt for accounting and audit records.',
    closing_paragraph: 'Thank you for your payment to {{company_name}}.',
    footer_text: '{{company_name}} • {{company_email}} • {{company_phone}} • Bank: {{bank_name}} ({{bank_ifsc}})',
    signature_position: 'right',
    show_logo: 1,
    show_banking: 1
  }
];

const DEFAULT_SOPS = [
  {
    sop_code: 'SOP-HR-01',
    title: 'Employee Onboarding, ID Issuance & Directory Governance',
    category: 'HR and employee management',
    department: 'Human Resources',
    owner: 'Harini Sri M',
    revision_no: '2.0',
    effective_date: '2026-01-15',
    status: 'Published',
    allowed_roles: ['All'],
    content: '1. Purpose: Standardize employee onboarding, permanent AG-EMP ID assignment, and personnel record updates.\n2. Scope: Applies to all full-time, probationary, and executive staff.\n3. Procedure:\n- Verify identity, academic certificates, and signed NDA prior to Day 1.\n- Register the employee in HR Management to auto-generate a continuous Employee ID (AG-EMP-YYYY-NNNN).\n- Draft and issue the Employee Offer Letter using the approved HR template.\n- Record any role, compensation, or status updates in the portal; all mutations are permanently audited.'
  },
  {
    sop_code: 'SOP-INT-02',
    title: 'Internship Cohort Lifecycle & Completion Certification',
    category: 'Internship management',
    department: 'Technical & HR',
    owner: 'Jas Annuncia M',
    revision_no: '1.4',
    effective_date: '2026-02-01',
    status: 'Published',
    allowed_roles: ['All'],
    content: '1. Purpose: Govern selection, mentoring, evaluation, and certification of engineering interns.\n2. Procedure:\n- Onboard interns with college details, domain, mentor, and dates to generate a continuous AG-INT ID.\n- Issue Internship Offer Letter via Document Centre using the active template and default signatory.\n- Upon project showcase and mentor sign-off, issue the official Landscape Completion Certificate with dual director signatures.'
  },
  {
    sop_code: 'SOP-FIN-03',
    title: 'Quotation-to-Cash Billing, Invoicing & Payment Reconciliation',
    category: 'Finance and billing',
    department: 'Finance',
    owner: 'Haripriya S',
    revision_no: '2.1',
    effective_date: '2026-03-01',
    status: 'Published',
    allowed_roles: ['Admin', 'Director', 'Finance Manager'],
    content: '1. Purpose: Ensure accurate revenue recognition, unique annual sequence numbers, and verified banking disclosures.\n2. Procedure:\n- Create School Quotations (QTN-YYYY-SCHNN) or Farmer Quotations (AG-QUO-YYYY-NNNN).\n- Route quotations for Director approval prior to client dispatch.\n- Convert approved quotations into official Invoices (AG-INV-YYYY-NNNN).\n- Record verified UTR/NEFT/UPI settlements to generate Payment Receipts (AG-RCP-YYYY-NNNN) and update outstanding balances.\n- Banking details must appear ONLY on financial documents and remain masked in general UI views.'
  },
  {
    sop_code: 'SOP-CRM-04',
    title: 'School & Farmer Client Onboarding and Account Management',
    category: 'Client management',
    department: 'Company Operations',
    owner: 'Sabari Krishnan I',
    revision_no: '1.2',
    effective_date: '2026-02-15',
    status: 'Published',
    allowed_roles: ['Admin', 'Director', 'Finance Manager', 'Staff'],
    content: '1. Purpose: Maintain accurate institutional (School) and agricultural (Farmer) client profiles.\n2. Procedure:\n- Capture verified contact person, billing address, district, state, and GSTIN (if applicable).\n- Assign unique customer codes and link every quotation and invoice directly to the master client profile.'
  },
  {
    sop_code: 'SOP-DOC-05',
    title: 'Official Document Generation, Signatory Authorization & Archival',
    category: 'Document generation and approval',
    department: 'Executive Management',
    owner: 'Saivignesh R V',
    revision_no: '2.0',
    effective_date: '2026-03-10',
    status: 'Published',
    allowed_roles: ['All'],
    content: '1. Purpose: Guarantee brand consistency, genuine signatory authorization, and historical document immutability.\n2. Controls:\n- Only active authorized signatories uploaded and approved in Admin Control may sign company documents.\n- Template edits create new template versions and affect future documents only.\n- All issued letters, quotations, invoices, and receipts store an immutable snapshot at issue time.'
  },
  {
    sop_code: 'SOP-OPS-06',
    title: 'Staff Daily Work Reporting & Operational Accountability',
    category: 'Staff daily work reporting',
    department: 'Company Operations',
    owner: 'Harini Sri M',
    revision_no: '1.1',
    effective_date: '2026-02-20',
    status: 'Published',
    allowed_roles: ['All'],
    content: '1. Purpose: Track daily engineering, field deployment, and school training deliverables.\n2. Procedure:\n- Staff submit daily task progress before 6:00 PM IST.\n- HR Managers and Directors review cross-departmental updates for milestone tracking.'
  },
  {
    sop_code: 'SOP-ADM-07',
    title: 'System Administration, RBAC Governance & Audit Compliance',
    category: 'Company administration',
    department: 'Executive Management',
    owner: 'Shengian T',
    revision_no: '1.5',
    effective_date: '2026-03-15',
    status: 'Published',
    allowed_roles: ['Admin', 'Director'],
    content: '1. Purpose: Protect sensitive corporate settings, banking credentials, numbering sequences, and audit trails.\n2. Controls:\n- Only authorized Admins may edit company registration, banking details, numbering rules, or role permissions.\n- All modifications to numbering prefixes, lengths, starting values, or reset rules require explicit confirmation and never renumber historical records.\n- Audit trail entries are strictly append-only and cannot be edited or deleted.'
  }
];

function createAdminControl({ app, run, get, all, JWT_SECRET, numberingEngine }) {
  // Derive a stable 32-byte key for AES-256-GCM banking field encryption at rest
  const ENC_KEY = crypto
    .createHash('sha256')
    .update(String(process.env.BANKING_ENC_KEY || JWT_SECRET || 'agriguardian-bank-vault-2026'))
    .digest();

  function encryptSecret(plaintext) {
    if (!plaintext) return '';
    const str = String(plaintext);
    if (str.startsWith('enc:v1:')) return str;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
    let encrypted = cipher.update(str, 'utf8', 'base64');
    encrypted += cipher.final('base64');
    const tag = cipher.getAuthTag().toString('base64');
    return `enc:v1:${iv.toString('base64')}:${tag}:${encrypted}`;
  }

  function decryptSecret(stored) {
    if (!stored) return '';
    const str = String(stored);
    if (!str.startsWith('enc:v1:')) return str; // backward-compatible legacy plaintext
    try {
      const parts = str.split(':');
      if (parts.length !== 5) return '';
      const iv = Buffer.from(parts[2], 'base64');
      const tag = Buffer.from(parts[3], 'base64');
      const data = parts[4];
      const decipher = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, iv);
      decipher.setAuthTag(tag);
      let dec = decipher.update(data, 'base64', 'utf8');
      dec += decipher.final('utf8');
      return dec;
    } catch (e) {
      return '';
    }
  }

  function maskAccountNumber(acc) {
    const clean = String(acc || '').trim();
    if (!clean) return 'Not Configured';
    if (clean.length <= 4) return '•'.repeat(clean.length);
    return '•'.repeat(clean.length - 4) + clean.slice(-4);
  }

  function normalizeRoleName(role) {
    if (!role) return 'Staff';
    if (role === 'Super Admin' || role === 'Administrator') return 'Admin';
    return role;
  }

  async function ensureColumn(tableName, colName, colDef) {
    const cols = await all(`PRAGMA table_info(${tableName})`);
    if (!cols.some(c => c.name === colName)) {
      await run(`ALTER TABLE ${tableName} ADD COLUMN ${colName} ${colDef}`);
    }
  }

  // Enhanced structured audit logger (append-only)
  async function logAuditEvent({
    userId = null,
    userName = 'System',
    userRole = 'System',
    action = 'SYSTEM_EVENT',
    recordType = 'System',
    recordId = '-',
    documentNumber = '-',
    previousValue = null,
    newValue = null,
    details = '',
    actionResult = 'Success'
  }) {
    try {
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const prevStr = previousValue !== null && previousValue !== undefined
        ? (typeof previousValue === 'string' ? previousValue : JSON.stringify(previousValue))
        : null;
      const newStr = newValue !== null && newValue !== undefined
        ? (typeof newValue === 'string' ? newValue : JSON.stringify(newValue))
        : null;

      await run(
        `INSERT INTO audit_logs (
          user_id, user_name, user_role, action, entity, record_type, record_id,
          entity_ref, document_number, previous_value, new_value, details, action_result, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          userName || 'System',
          userRole || 'System',
          action,
          recordType || 'System',
          recordType || 'System',
          String(recordId || '-'),
          String(documentNumber || recordId || '-'),
          String(documentNumber || '-'),
          prevStr,
          newStr,
          details || '',
          actionResult || 'Success',
          now
        ]
      );
    } catch (err) {
      console.error('Structured audit log error:', err.message);
    }
  }

  function validateTemplatePlaceholders(templateObj) {
    const fields = [
      templateObj.header_text || '',
      templateObj.intro_paragraph || '',
      templateObj.body_content || '',
      templateObj.terms_and_conditions || '',
      templateObj.closing_paragraph || '',
      templateObj.footer_text || ''
    ];
    if (Array.isArray(templateObj.clauses)) {
      for (const c of templateObj.clauses) {
        fields.push(c.title || '', c.content || '');
      }
    }
    const combined = fields.join('\n');
    const invalid = [];
    const found = [];

    // Detect malformed braces like {{foo or foo}}
    const malformedOpen = combined.replace(/\{\{[^{}]*\}\}/g, '');
    if (malformedOpen.includes('{{') || malformedOpen.includes('}}')) {
      invalid.push('Malformed placeholder braces detected (check unclosed {{ or }}).');
    }

    const regex = /\{\{([^}]+)\}\}/g;
    let m;
    while ((m = regex.exec(combined)) !== null) {
      const token = `{{${m[1].trim()}}}`;
      found.push(token);
      if (!ALLOWED_PLACEHOLDER_SET.has(token)) {
        invalid.push(token);
      }
    }

    return {
      valid: invalid.length === 0,
      invalid: [...new Set(invalid)],
      found: [...new Set(found)]
    };
  }

  // Initialize all Admin Control tables and safe column migrations
  async function initAdminSchema() {
    // 1. Expand company_settings safely
    await ensureColumn('company_settings', 'company_logo', `TEXT DEFAULT 'logo-shield.png'`);
    await ensureColumn('company_settings', 'corporate_reg_no', `TEXT DEFAULT 'U01639TN2026PTC194498'`);
    await ensureColumn('company_settings', 'cin', `TEXT DEFAULT 'U01639TN2026PTC194498'`);
    await ensureColumn('company_settings', 'gstin', `TEXT DEFAULT ''`);
    await ensureColumn('company_settings', 'pan', `TEXT DEFAULT ''`);
    await ensureColumn('company_settings', 'other_reg_details', `TEXT DEFAULT 'MSME Registered Enterprise'`);
    await ensureColumn('company_settings', 'website', `TEXT DEFAULT 'https://agriguardian.in'`);
    await ensureColumn('company_settings', 'authorized_contact_name', `TEXT DEFAULT 'Saivignesh R V'`);
    await ensureColumn('company_settings', 'authorized_contact_phone', `TEXT DEFAULT '+91 8072078836'`);
    await ensureColumn('company_settings', 'authorized_contact_email', `TEXT DEFAULT 'agriguardians@gmail.com'`);
    await ensureColumn('company_settings', 'bank_account_holder', `TEXT DEFAULT 'AgriGuardian Private Limited'`);
    await ensureColumn('company_settings', 'bank_account_type', `TEXT DEFAULT 'Current Account'`);
    await ensureColumn('company_settings', 'bank_upi_id', `TEXT DEFAULT ''`);

    // Encrypt existing plaintext bank_acc at rest if needed
    const currentSettings = await get(`SELECT * FROM company_settings WHERE id = 1`);
    if (currentSettings) {
      const updates = [];
      const params = [];
      if (!currentSettings.cin) {
        updates.push(`cin = ?`);
        params.push(currentSettings.udyam_reg || 'U01639TN2026PTC194498');
      }
      if (!currentSettings.corporate_reg_no) {
        updates.push(`corporate_reg_no = ?`);
        params.push(currentSettings.udyam_reg || 'U01639TN2026PTC194498');
      }
      if (currentSettings.bank_acc && !String(currentSettings.bank_acc).startsWith('enc:v1:')) {
        updates.push(`bank_acc = ?`);
        params.push(encryptSecret(currentSettings.bank_acc));
      }
      if (updates.length > 0) {
        params.push(1);
        await run(`UPDATE company_settings SET ${updates.join(', ')} WHERE id = ?`, params);
      }
    }

    // 2. Expand audit_logs safely and enforce database-level append-only immutability
    await ensureColumn('audit_logs', 'user_id', `INTEGER`);
    await ensureColumn('audit_logs', 'user_role', `TEXT DEFAULT 'System'`);
    await ensureColumn('audit_logs', 'record_type', `TEXT`);
    await ensureColumn('audit_logs', 'record_id', `TEXT`);
    await ensureColumn('audit_logs', 'previous_value', `TEXT`);
    await ensureColumn('audit_logs', 'new_value', `TEXT`);
    await ensureColumn('audit_logs', 'document_number', `TEXT`);
    await ensureColumn('audit_logs', 'action_result', `TEXT DEFAULT 'Success'`);

    // Backfill legacy rows' record_type/document_number BEFORE creating no-update trigger
    await run(`DROP TRIGGER IF EXISTS trg_audit_logs_no_update`);
    await run(`DROP TRIGGER IF EXISTS trg_audit_logs_no_delete`);
    await run(`UPDATE audit_logs SET record_type = COALESCE(record_type, entity), document_number = COALESCE(document_number, entity_ref), action_result = COALESCE(action_result, 'Success') WHERE record_type IS NULL OR document_number IS NULL`);

    await run(`
      CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
      BEFORE UPDATE ON audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'Audit trail is strictly append-only; historical audit logs cannot be modified.');
      END
    `);
    await run(`
      CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
      BEFORE DELETE ON audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'Audit trail is strictly append-only; historical audit logs cannot be deleted.');
      END
    `);

    // 3. Immutable rendered snapshots on issued records
    await ensureColumn('documents', 'rendered_snapshot_json', `TEXT`);
    await ensureColumn('quotations', 'rendered_snapshot_json', `TEXT`);
    await ensureColumn('invoices', 'rendered_snapshot_json', `TEXT`);
    await ensureColumn('payments', 'rendered_snapshot_json', `TEXT`);

    // 4. Authorized Signatories table
    await run(`
      CREATE TABLE IF NOT EXISTS authorized_signatories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        designation TEXT NOT NULL,
        department TEXT NOT NULL,
        signature_asset TEXT NOT NULL,
        signature_type TEXT NOT NULL DEFAULT 'handwritten_asset',
        authorized_docs_json TEXT NOT NULL DEFAULT '[]',
        default_for_docs_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'Active',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);

    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const sigCount = (await get(`SELECT COUNT(*) as c FROM authorized_signatories`)).c;
    if (sigCount === 0) {
      const defaults = [
        [
          'SAIVIGNESH R V', 'Founder & CEO', 'Executive Management', 'sig-saivignesh.png', 'handwritten_asset',
          JSON.stringify(['employee_offer', 'internship_offer', 'internship_completion', 'experience_certificate', 'school_quotation', 'farmer_quotation', 'invoice', 'payment_receipt']),
          JSON.stringify(['employee_offer', 'internship_offer', 'internship_completion', 'experience_certificate', 'school_quotation', 'farmer_quotation']),
          'Active'
        ],
        [
          'HARIPRIYA S', 'Director & CFO', 'Finance & Administration', 'sig-haripriya.png', 'handwritten_asset',
          JSON.stringify(['internship_completion', 'school_quotation', 'farmer_quotation', 'invoice', 'payment_receipt']),
          JSON.stringify(['invoice', 'payment_receipt']),
          'Active'
        ],
        [
          'SHENGIAN T', 'Director & Managing Director', 'Operations & Strategy', 'sig-shengian.png', 'handwritten_asset',
          JSON.stringify(['employee_offer', 'internship_offer', 'experience_certificate', 'school_quotation', 'farmer_quotation', 'invoice']),
          JSON.stringify([]),
          'Active'
        ]
      ];
      for (const s of defaults) {
        await run(
          `INSERT INTO authorized_signatories (
            full_name, designation, department, signature_asset, signature_type,
            authorized_docs_json, default_for_docs_json, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [...s, now, now]
        );
      }
    }

    // 5. Document Templates & Version History tables
    await run(`
      CREATE TABLE IF NOT EXISTS document_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        template_key TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        header_text TEXT,
        intro_paragraph TEXT,
        body_content TEXT,
        clauses_json TEXT NOT NULL DEFAULT '[]',
        terms_and_conditions TEXT,
        closing_paragraph TEXT,
        footer_text TEXT,
        signature_position TEXT NOT NULL DEFAULT 'left',
        show_logo INTEGER NOT NULL DEFAULT 1,
        show_banking INTEGER NOT NULL DEFAULT 0,
        default_signatory_id INTEGER,
        updated_by TEXT,
        updated_at TEXT NOT NULL
      )
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS document_template_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        template_id INTEGER NOT NULL,
        template_key TEXT NOT NULL,
        version INTEGER NOT NULL,
        snapshot_json TEXT NOT NULL,
        change_note TEXT,
        saved_by TEXT,
        saved_at TEXT NOT NULL
      )
    `);

    const sigRows = await all(`SELECT id, full_name FROM authorized_signatories ORDER BY id ASC`);
    const ceoId = sigRows.find(s => s.full_name.includes('SAIVIGNESH'))?.id || 1;
    const cfoId = sigRows.find(s => s.full_name.includes('HARIPRIYA'))?.id || ceoId;

    for (const tpl of DEFAULT_TEMPLATES) {
      const existing = await get(`SELECT id FROM document_templates WHERE template_key = ?`, [tpl.template_key]);
      if (!existing) {
        const defaultSigId = ['invoice', 'payment_receipt'].includes(tpl.template_key) ? cfoId : ceoId;
        const clausesJson = JSON.stringify(tpl.clauses || []);
        const ins = await run(
          `INSERT INTO document_templates (
            template_key, name, category, version, header_text, intro_paragraph, body_content,
            clauses_json, terms_and_conditions, closing_paragraph, footer_text,
            signature_position, show_logo, show_banking, default_signatory_id, updated_by, updated_at
          ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'System', ?)`,
          [
            tpl.template_key, tpl.name, tpl.category, tpl.header_text, tpl.intro_paragraph,
            tpl.body_content, clausesJson, tpl.terms_and_conditions, tpl.closing_paragraph,
            tpl.footer_text, tpl.signature_position, tpl.show_logo, tpl.show_banking, defaultSigId, now
          ]
        );
        const snap = {
          ...tpl,
          version: 1,
          default_signatory_id: defaultSigId,
          clauses: tpl.clauses || []
        };
        await run(
          `INSERT INTO document_template_versions (template_id, template_key, version, snapshot_json, change_note, saved_by, saved_at)
           VALUES (?, ?, 1, ?, 'Initial default system template', 'System', ?)`,
          [ins.lastID, tpl.template_key, JSON.stringify(snap), now]
        );
      }
    }

    // 6. Operations SOP Manual tables
    await run(`
      CREATE TABLE IF NOT EXISTS sop_documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sop_code TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        department TEXT NOT NULL,
        owner TEXT NOT NULL,
        revision_no TEXT NOT NULL DEFAULT '1.0',
        effective_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Published',
        allowed_roles_json TEXT NOT NULL DEFAULT '["All"]',
        content TEXT NOT NULL,
        attachments_json TEXT NOT NULL DEFAULT '[]',
        updated_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS sop_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sop_id INTEGER NOT NULL,
        revision_no TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        change_summary TEXT,
        saved_by TEXT,
        saved_at TEXT NOT NULL
      )
    `);

    const sopCount = (await get(`SELECT COUNT(*) as c FROM sop_documents`)).c;
    if (sopCount === 0) {
      for (const sop of DEFAULT_SOPS) {
        const ins = await run(
          `INSERT INTO sop_documents (
            sop_code, title, category, department, owner, revision_no, effective_date,
            status, allowed_roles_json, content, attachments_json, updated_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 'System', ?, ?)`,
          [
            sop.sop_code, sop.title, sop.category, sop.department, sop.owner, sop.revision_no,
            sop.effective_date, sop.status, JSON.stringify(sop.allowed_roles), sop.content, now, now
          ]
        );
        await run(
          `INSERT INTO sop_versions (sop_id, revision_no, snapshot_json, change_summary, saved_by, saved_at)
           VALUES (?, ?, ?, 'Initial published SOP', 'System', ?)`,
          [ins.lastID, sop.revision_no, JSON.stringify({ ...sop, attachments: [] }), now]
        );
      }
    }

    // 7. Roles & Permissions table
    await run(`
      CREATE TABLE IF NOT EXISTS roles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role_name TEXT UNIQUE NOT NULL,
        description TEXT,
        is_system INTEGER NOT NULL DEFAULT 1,
        permissions_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);

    for (const r of DEFAULT_ROLES) {
      const existing = await get(`SELECT id FROM roles WHERE role_name = ?`, [r.role_name]);
      if (!existing) {
        await run(
          `INSERT INTO roles (role_name, description, is_system, permissions_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [r.role_name, r.description, r.is_system, JSON.stringify(r.permissions), now, now]
        );
      }
    }

    // 8. Initialize numbering rules & counters
    await numberingEngine.initNumberingSchema();
  }

  // Resolve live permissions for any user role from DB
  async function getRolePermissions(roleName) {
    const normalized = normalizeRoleName(roleName);
    const row = await get(`SELECT * FROM roles WHERE role_name = ?`, [normalized]);
    if (row) {
      try {
        return JSON.parse(row.permissions_json);
      } catch (_) {}
    }
    const fallback = DEFAULT_ROLES.find(r => r.role_name === normalized) || DEFAULT_ROLES[0];
    return fallback.permissions;
  }

  function hasPermission(permissions, moduleKey, action = 'view') {
    if (!permissions || !permissions[moduleKey]) return false;
    const mod = permissions[moduleKey];
    if (!mod.scope || mod.scope === 'none') return false;
    return Boolean(mod[action]);
  }

  // Express middleware: authenticate JWT Bearer token and attach live role + permissions
  async function authenticateRequest(req, res, next) {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (!token) {
        return res.status(401).json({ ok: false, error: 'Authentication required. Please sign in.' });
      }

      let userId = null;
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        userId = decoded.id;
      } catch (e) {
        return res.status(401).json({ ok: false, error: 'Invalid or expired session token. Please sign in again.' });
      }

      const user = await get(
        `SELECT id, username, name, role, title, department, email FROM users WHERE id = ?`,
        [userId]
      );
      if (!user) {
        return res.status(401).json({ ok: false, error: 'Authenticated user account no longer exists.' });
      }

      user.normalized_role = normalizeRoleName(user.role);
      user.permissions = await getRolePermissions(user.role);
      req.user = user;
      next();
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  }

  // Optional auth helper (extracts req.user if present without failing)
  async function attachOptionalUser(req, res, next) {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (token) {
        try {
          const decoded = jwt.verify(token, JWT_SECRET);
          const user = await get(`SELECT id, username, name, role, title, department, email FROM users WHERE id = ?`, [decoded.id]);
          if (user) {
            user.normalized_role = normalizeRoleName(user.role);
            user.permissions = await getRolePermissions(user.role);
            req.user = user;
          }
        } catch (_) {}
      }
    } catch (_) {}
    next();
  }

  function requirePermission(moduleKey, action = 'view') {
    return async (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({ ok: false, error: 'Authentication required.' });
      }
      if (!hasPermission(req.user.permissions, moduleKey, action)) {
        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'ACCESS_DENIED',
          recordType: moduleKey,
          recordId: req.originalUrl,
          details: `Unauthorized attempt to ${action} on ${moduleKey}`,
          actionResult: 'Denied'
        });
        return res.status(403).json({
          ok: false,
          error: `Access denied: your role (${req.user.role}) does not have "${action}" permission for "${moduleKey}".`
        });
      }
      next();
    };
  }

  // Helper to fetch full sanitized company settings (with decrypted bank account only internally)
  async function getFullCompanySettings({ includeRawBank = false } = {}) {
    const row = await get(`SELECT * FROM company_settings WHERE id = 1`);
    if (!row) return null;
    const rawAcc = decryptSecret(row.bank_acc);
    const maskedAcc = maskAccountNumber(rawAcc);
    const result = {
      id: row.id,
      company_name: row.company_name,
      brand_tagline: row.brand_tagline || '',
      company_logo: row.company_logo || 'logo-shield.png',
      corporate_reg_no: row.corporate_reg_no || row.udyam_reg || 'U01639TN2026PTC194498',
      cin: row.cin || row.udyam_reg || 'U01639TN2026PTC194498',
      udyam_reg: row.cin || row.udyam_reg || 'U01639TN2026PTC194498',
      gstin: row.gstin || '',
      pan: row.pan || '',
      other_reg_details: row.other_reg_details || '',
      registered_office: row.registered_office || '',
      primary_email: row.primary_email || '',
      primary_phone: row.primary_phone || '',
      website: row.website || '',
      authorized_contact_name: row.authorized_contact_name || '',
      authorized_contact_phone: row.authorized_contact_phone || '',
      authorized_contact_email: row.authorized_contact_email || '',
      bank_name: row.bank_name || '',
      bank_account_holder: row.bank_account_holder || row.company_name || '',
      bank_acc_masked: maskedAcc,
      bank_ifsc: row.bank_ifsc || '',
      bank_branch: row.bank_branch || '',
      bank_account_type: row.bank_account_type || 'Current Account',
      bank_upi_id: row.bank_upi_id || '',
      quote_terms: row.quote_terms || '',
      offer_terms: row.offer_terms || '',
      cert_text: row.cert_text || '',
      updated_at: row.updated_at
    };
    if (includeRawBank) {
      result.bank_acc = rawAcc;
    }
    return result;
  }

  // Helper: get formatted signatories list
  async function getAllSignatories({ activeOnly = false } = {}) {
    const sql = activeOnly
      ? `SELECT * FROM authorized_signatories WHERE status = 'Active' ORDER BY id ASC`
      : `SELECT * FROM authorized_signatories ORDER BY id ASC`;
    const rows = await all(sql);
    return rows.map(r => {
      let authDocs = [];
      let defDocs = [];
      try { authDocs = JSON.parse(r.authorized_docs_json || '[]'); } catch (_) {}
      try { defDocs = JSON.parse(r.default_for_docs_json || '[]'); } catch (_) {}
      return {
        ...r,
        authorized_docs: authDocs,
        default_for_docs: defDocs
      };
    });
  }

  // Helper: build immutable document snapshot at creation time
  async function buildDocumentSnapshot({ templateKey, includeBanking = false, signatoryId = null, signatoryName = null }) {
    const company = await getFullCompanySettings({ includeRawBank: includeBanking });
    const tpl = templateKey
      ? await get(`SELECT * FROM document_templates WHERE template_key = ?`, [templateKey])
      : null;

    const allSigs = await getAllSignatories({ activeOnly: true });
    let chosenSig = null;
    if (signatoryId) {
      chosenSig = allSigs.find(s => s.id === Number(signatoryId));
    }
    if (!chosenSig && signatoryName) {
      const target = String(signatoryName).toUpperCase();
      chosenSig = allSigs.find(s => target.includes(s.full_name.toUpperCase()));
    }
    if (!chosenSig && templateKey) {
      chosenSig = allSigs.find(s => s.default_for_docs.includes(templateKey));
    }
    if (!chosenSig && tpl && tpl.default_signatory_id) {
      chosenSig = allSigs.find(s => s.id === tpl.default_signatory_id);
    }
    if (!chosenSig) {
      chosenSig = allSigs[0] || {
        full_name: 'SAIVIGNESH R V',
        designation: 'Founder & CEO',
        department: 'Executive Management',
        signature_asset: 'sig-saivignesh.png'
      };
    }

    // Secondary signatory for dual-signature certificates
    const secondSig = allSigs.find(s => s.id !== chosenSig.id && s.authorized_docs.includes(templateKey || 'internship_completion'))
      || allSigs.find(s => s.id !== chosenSig.id)
      || null;

    let clauses = [];
    if (tpl) {
      try { clauses = JSON.parse(tpl.clauses_json || '[]'); } catch (_) {}
    }

    const snapshot = {
      captured_at: new Date().toISOString(),
      template_key: templateKey || null,
      template_version: tpl ? tpl.version : 1,
      company: {
        company_name: company.company_name,
        brand_tagline: company.brand_tagline,
        company_logo: company.company_logo,
        corporate_reg_no: company.corporate_reg_no,
        cin: company.cin,
        gstin: company.gstin,
        pan: company.pan,
        other_reg_details: company.other_reg_details,
        registered_office: company.registered_office,
        primary_email: company.primary_email,
        primary_phone: company.primary_phone,
        website: company.website,
        authorized_contact_name: company.authorized_contact_name,
        authorized_contact_phone: company.authorized_contact_phone,
        authorized_contact_email: company.authorized_contact_email
      },
      // Banking strictly included ONLY for appropriate financial documents
      banking: includeBanking ? {
        bank_name: company.bank_name,
        bank_account_holder: company.bank_account_holder,
        bank_acc: company.bank_acc,
        bank_ifsc: company.bank_ifsc,
        bank_branch: company.bank_branch,
        bank_account_type: company.bank_account_type,
        bank_upi_id: company.bank_upi_id
      } : null,
      signatory: {
        id: chosenSig.id || null,
        full_name: chosenSig.full_name,
        designation: chosenSig.designation,
        department: chosenSig.department,
        signature_asset: chosenSig.signature_asset,
        signature_type: chosenSig.signature_type || 'handwritten_asset'
      },
      secondary_signatory: secondSig ? {
        id: secondSig.id,
        full_name: secondSig.full_name,
        designation: secondSig.designation,
        signature_asset: secondSig.signature_asset
      } : null,
      template: tpl ? {
        name: tpl.name,
        version: tpl.version,
        header_text: tpl.header_text,
        intro_paragraph: tpl.intro_paragraph,
        body_content: tpl.body_content,
        clauses,
        terms_and_conditions: tpl.terms_and_conditions,
        closing_paragraph: tpl.closing_paragraph,
        footer_text: tpl.footer_text,
        signature_position: tpl.signature_position,
        show_logo: Boolean(tpl.show_logo),
        show_banking: Boolean(tpl.show_banking)
      } : null
    };

    return snapshot;
  }

  // Register all Admin Control routes
  function registerAdminRoutes() {
    // -----------------------------------------------------------------------
    // 1. COMPANY & BANKING SETTINGS
    // -----------------------------------------------------------------------
    app.get('/api/settings', authenticateRequest, requirePermission('company_settings', 'view'), async (req, res) => {
      try {
        const settings = await getFullCompanySettings({ includeRawBank: false });
        const canViewBanking = hasPermission(req.user.permissions, 'company_settings', 'view')
          || hasPermission(req.user.permissions, 'quotations_invoices', 'view');

        if (!canViewBanking) {
          settings.bank_name = '';
          settings.bank_account_holder = '';
          settings.bank_acc_masked = 'Restricted';
          settings.bank_ifsc = '';
          settings.bank_branch = '';
          settings.bank_account_type = '';
          settings.bank_upi_id = '';
        }

        const signatories = await getAllSignatories({ activeOnly: false });
        settings.signatories = signatories;
        settings.can_edit_company = hasPermission(req.user.permissions, 'company_settings', 'edit');
        settings.can_reveal_banking = hasPermission(req.user.permissions, 'company_settings', 'edit')
          || hasPermission(req.user.permissions, 'quotations_invoices', 'create');

        res.json(settings);
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // Explicit banking account reveal endpoint (authorized + audit-logged)
    app.get('/api/settings/banking/reveal', authenticateRequest, async (req, res) => {
      try {
        const canReveal = hasPermission(req.user.permissions, 'company_settings', 'edit')
          || hasPermission(req.user.permissions, 'company_settings', 'view')
          || hasPermission(req.user.permissions, 'quotations_invoices', 'create');

        if (!canReveal) {
          await logAuditEvent({
            userId: req.user.id,
            userName: req.user.name,
            userRole: req.user.role,
            action: 'REVEAL_BANKING_DENIED',
            recordType: 'Banking Information',
            recordId: 'AG-BANK',
            details: 'Unauthorized attempt to reveal bank account number',
            actionResult: 'Denied'
          });
          return res.status(403).json({ ok: false, error: 'Access denied: not authorized to view unmasked banking details.' });
        }

        const settings = await getFullCompanySettings({ includeRawBank: true });
        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'REVEAL_BANKING_ACCOUNT',
          recordType: 'Banking Information',
          recordId: 'AG-BANK',
          details: `${req.user.name} explicitly revealed masked bank account (${settings.bank_acc_masked})`,
          actionResult: 'Success'
        });

        res.json({
          ok: true,
          bank_acc: settings.bank_acc,
          bank_acc_masked: settings.bank_acc_masked
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // Document rendering context for drafting/previewing future documents
    app.get('/api/settings/document-context', authenticateRequest, async (req, res) => {
      try {
        const docKind = String(req.query.kind || 'general').toLowerCase();
        const isFinancial = ['school_quotation', 'farmer_quotation', 'invoice', 'payment_receipt', 'financial'].includes(docKind);
        const allowBank = isFinancial && (
          hasPermission(req.user.permissions, 'quotations_invoices', 'view')
          || hasPermission(req.user.permissions, 'company_settings', 'view')
        );
        const company = await getFullCompanySettings({ includeRawBank: allowBank });
        if (!allowBank) {
          delete company.bank_acc;
        }
        const signatories = await getAllSignatories({ activeOnly: true });
        const templates = await all(`SELECT * FROM document_templates ORDER BY id ASC`);
        const parsedTemplates = templates.map(t => {
          let clauses = [];
          try { clauses = JSON.parse(t.clauses_json || '[]'); } catch (_) {}
          return { ...t, clauses };
        });
        res.json({ ok: true, company, signatories, templates: parsedTemplates });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.put('/api/settings', authenticateRequest, requirePermission('company_settings', 'edit'), async (req, res) => {
      try {
        const prev = await getFullCompanySettings({ includeRawBank: true });
        const b = req.body || {};

        if (b.company_name !== undefined && !String(b.company_name).trim()) {
          return res.status(400).json({ ok: false, error: 'Registered company name cannot be empty.' });
        }

        // Validate uploaded logo if data URL
        let logoValue = b.company_logo !== undefined ? String(b.company_logo).trim() : prev.company_logo;
        if (logoValue && logoValue.startsWith('data:')) {
          if (!/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(logoValue)) {
            return res.status(400).json({ ok: false, error: 'Invalid company logo format. Use PNG, JPG, or WEBP.' });
          }
          if (logoValue.length > 3 * 1024 * 1024) {
            return res.status(400).json({ ok: false, error: 'Company logo image must be smaller than 2 MB.' });
          }
        }

        // Determine bank account update (keep existing if blank or masked placeholder submitted)
        let newRawAcc = prev.bank_acc;
        if (b.bank_acc !== undefined && String(b.bank_acc).trim() && !String(b.bank_acc).includes('•')) {
          newRawAcc = String(b.bank_acc).trim();
        }
        const encryptedAcc = encryptSecret(newRawAcc);

        const nextCin = (b.cin !== undefined ? b.cin : (b.udyam_reg !== undefined ? b.udyam_reg : prev.cin)) || prev.cin;
        const nextCorpReg = (b.corporate_reg_no !== undefined ? b.corporate_reg_no : nextCin) || nextCin;
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

        await run(`
          UPDATE company_settings SET
            company_name = ?,
            brand_tagline = ?,
            company_logo = ?,
            corporate_reg_no = ?,
            cin = ?,
            udyam_reg = ?,
            gstin = ?,
            pan = ?,
            other_reg_details = ?,
            registered_office = ?,
            primary_email = ?,
            primary_phone = ?,
            website = ?,
            authorized_contact_name = ?,
            authorized_contact_phone = ?,
            authorized_contact_email = ?,
            bank_name = ?,
            bank_account_holder = ?,
            bank_acc = ?,
            bank_ifsc = ?,
            bank_branch = ?,
            bank_account_type = ?,
            bank_upi_id = ?,
            quote_terms = ?,
            offer_terms = ?,
            cert_text = ?,
            updated_at = ?
          WHERE id = 1
        `, [
          b.company_name ?? prev.company_name,
          b.brand_tagline ?? prev.brand_tagline,
          logoValue || 'logo-shield.png',
          nextCorpReg,
          nextCin,
          nextCin,
          b.gstin ?? prev.gstin,
          b.pan ?? prev.pan,
          b.other_reg_details ?? prev.other_reg_details,
          b.registered_office ?? prev.registered_office,
          b.primary_email ?? prev.primary_email,
          b.primary_phone ?? prev.primary_phone,
          b.website ?? prev.website,
          b.authorized_contact_name ?? prev.authorized_contact_name,
          b.authorized_contact_phone ?? prev.authorized_contact_phone,
          b.authorized_contact_email ?? prev.authorized_contact_email,
          b.bank_name ?? prev.bank_name,
          b.bank_account_holder ?? prev.bank_account_holder,
          encryptedAcc,
          b.bank_ifsc ?? prev.bank_ifsc,
          b.bank_branch ?? prev.bank_branch,
          b.bank_account_type ?? prev.bank_account_type,
          b.bank_upi_id ?? prev.bank_upi_id,
          b.quote_terms ?? prev.quote_terms,
          b.offer_terms ?? prev.offer_terms,
          b.cert_text ?? prev.cert_text,
          now
        ]);

        const updated = await getFullCompanySettings({ includeRawBank: false });
        const bankingChanged = (
          (b.bank_name !== undefined && b.bank_name !== prev.bank_name) ||
          (b.bank_account_holder !== undefined && b.bank_account_holder !== prev.bank_account_holder) ||
          (newRawAcc !== prev.bank_acc) ||
          (b.bank_ifsc !== undefined && b.bank_ifsc !== prev.bank_ifsc) ||
          (b.bank_branch !== undefined && b.bank_branch !== prev.bank_branch) ||
          (b.bank_account_type !== undefined && b.bank_account_type !== prev.bank_account_type) ||
          (b.bank_upi_id !== undefined && b.bank_upi_id !== prev.bank_upi_id)
        );

        // Mask sensitive banking fields in audit log diffs
        const prevMasked = { ...prev, bank_acc: maskAccountNumber(prev.bank_acc), company_logo: prev.company_logo?.startsWith('data:') ? '[data-uri-image]' : prev.company_logo };
        const nextMasked = { ...updated, company_logo: updated.company_logo?.startsWith('data:') ? '[data-uri-image]' : updated.company_logo };

        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: bankingChanged ? 'UPDATE_COMPANY_AND_BANKING' : 'UPDATE_COMPANY_SETTINGS',
          recordType: bankingChanged ? 'Banking Information' : 'Company Settings',
          recordId: 'AG-CONFIG-1',
          documentNumber: 'AG-CONFIG',
          previousValue: prevMasked,
          newValue: nextMasked,
          details: bankingChanged
            ? 'Updated company registration profile and banking remittance details'
            : 'Updated company registration and contact settings',
          actionResult: 'Success'
        });

        res.json({ ok: true, message: 'Company & banking settings saved successfully.', settings: updated });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // -----------------------------------------------------------------------
    // 2. AUTHORIZED SIGNATORIES MANAGEMENT
    // -----------------------------------------------------------------------
    app.get('/api/admin/signatories', authenticateRequest, async (req, res) => {
      try {
        const signatories = await getAllSignatories({ activeOnly: false });
        res.json({
          ok: true,
          signatories,
          document_types: DOCUMENT_TYPE_CATALOG,
          can_manage: hasPermission(req.user.permissions, 'company_settings', 'edit')
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    async function clearConflictingDefaults(excludeId, defaultDocs) {
      if (!Array.isArray(defaultDocs) || defaultDocs.length === 0) return;
      const allSigs = await getAllSignatories({ activeOnly: false });
      for (const s of allSigs) {
        if (excludeId && s.id === Number(excludeId)) continue;
        const filtered = s.default_for_docs.filter(d => !defaultDocs.includes(d));
        if (filtered.length !== s.default_for_docs.length) {
          await run(
            `UPDATE authorized_signatories SET default_for_docs_json = ? WHERE id = ?`,
            [JSON.stringify(filtered), s.id]
          );
        }
      }
    }

    app.post('/api/admin/signatories', authenticateRequest, requirePermission('company_settings', 'edit'), async (req, res) => {
      try {
        const {
          full_name, designation, department, signature_asset,
          signature_type, authorized_docs, default_for_docs, status
        } = req.body || {};

        if (!String(full_name || '').trim() || !String(designation || '').trim()) {
          return res.status(400).json({ ok: false, error: 'Full name and designation are required.' });
        }
        if (!String(signature_asset || '').trim()) {
          return res.status(400).json({ ok: false, error: 'A genuine company-approved signature image asset is required.' });
        }
        if (String(signature_asset).startsWith('data:') && !/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(signature_asset)) {
          return res.status(400).json({ ok: false, error: 'Signature asset must be a valid PNG, JPG, or WEBP image.' });
        }

        const authDocs = Array.isArray(authorized_docs) ? authorized_docs : [];
        const defDocs = Array.isArray(default_for_docs) ? default_for_docs.filter(d => authDocs.includes(d)) : [];
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

        await clearConflictingDefaults(null, defDocs);

        const ins = await run(
          `INSERT INTO authorized_signatories (
            full_name, designation, department, signature_asset, signature_type,
            authorized_docs_json, default_for_docs_json, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            String(full_name).trim(),
            String(designation).trim(),
            String(department || 'Executive Management').trim(),
            String(signature_asset).trim(),
            signature_type === 'digital_certificate_provider' ? 'digital_certificate_provider' : 'handwritten_asset',
            JSON.stringify(authDocs),
            JSON.stringify(defDocs),
            status === 'Inactive' ? 'Inactive' : 'Active',
            now, now
          ]
        );

        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'ADD_AUTHORIZED_SIGNATORY',
          recordType: 'Authorized Signatory',
          recordId: `SIG-${ins.lastID}`,
          documentNumber: `SIG-${ins.lastID}`,
          newValue: { full_name, designation, department, authorized_docs: authDocs, default_for_docs: defDocs, status: status || 'Active' },
          details: `Added authorized signatory ${full_name} (${designation})`,
          actionResult: 'Success'
        });

        res.status(201).json({ ok: true, id: ins.lastID, message: 'Authorized signatory added successfully.' });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.put('/api/admin/signatories/:id', authenticateRequest, requirePermission('company_settings', 'edit'), async (req, res) => {
      try {
        const sid = parseInt(req.params.id, 10);
        const existing = await get(`SELECT * FROM authorized_signatories WHERE id = ?`, [sid]);
        if (!existing) return res.status(404).json({ ok: false, error: 'Signatory not found.' });

        const b = req.body || {};
        const full_name = String(b.full_name ?? existing.full_name).trim();
        const designation = String(b.designation ?? existing.designation).trim();
        const department = String(b.department ?? existing.department).trim();
        const signature_asset = b.signature_asset ? String(b.signature_asset).trim() : existing.signature_asset;
        const signature_type = b.signature_type || existing.signature_type || 'handwritten_asset';
        const status = b.status === 'Inactive' ? 'Inactive' : 'Active';

        if (signature_asset.startsWith('data:') && !/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(signature_asset)) {
          return res.status(400).json({ ok: false, error: 'Signature asset must be a valid PNG, JPG, or WEBP image.' });
        }

        let prevAuth = [];
        let prevDef = [];
        try { prevAuth = JSON.parse(existing.authorized_docs_json || '[]'); } catch (_) {}
        try { prevDef = JSON.parse(existing.default_for_docs_json || '[]'); } catch (_) {}

        const authDocs = Array.isArray(b.authorized_docs) ? b.authorized_docs : prevAuth;
        const defDocs = Array.isArray(b.default_for_docs)
          ? b.default_for_docs.filter(d => authDocs.includes(d))
          : prevDef;

        await clearConflictingDefaults(sid, defDocs);

        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        await run(
          `UPDATE authorized_signatories SET
            full_name = ?, designation = ?, department = ?, signature_asset = ?,
            signature_type = ?, authorized_docs_json = ?, default_for_docs_json = ?,
            status = ?, updated_at = ?
           WHERE id = ?`,
          [
            full_name, designation, department, signature_asset, signature_type,
            JSON.stringify(authDocs), JSON.stringify(defDocs), status, now, sid
          ]
        );

        // Also sync default_signatory_id on document_templates where this signatory was marked default
        for (const docKey of defDocs) {
          await run(`UPDATE document_templates SET default_signatory_id = ? WHERE template_key = ?`, [sid, docKey]);
        }

        const assetReplaced = signature_asset !== existing.signature_asset;
        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: assetReplaced ? 'UPDATE_SIGNATORY_ASSET' : 'UPDATE_AUTHORIZED_SIGNATORY',
          recordType: 'Authorized Signatory',
          recordId: `SIG-${sid}`,
          documentNumber: `SIG-${sid}`,
          previousValue: { full_name: existing.full_name, designation: existing.designation, status: existing.status, authorized_docs: prevAuth, default_for_docs: prevDef },
          newValue: { full_name, designation, status, authorized_docs: authDocs, default_for_docs: defDocs, asset_replaced: assetReplaced },
          details: `Updated authorized signatory ${full_name}${assetReplaced ? ' (replaced signature asset)' : ''}`,
          actionResult: 'Success'
        });

        res.json({ ok: true, message: 'Authorized signatory updated successfully.' });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // -----------------------------------------------------------------------
    // 3. DOCUMENT TEMPLATES & VERSIONING
    // -----------------------------------------------------------------------
    function canAccessTemplateCategory(user, category, action = 'view') {
      const mod = user.permissions?.template_management;
      if (!mod || !mod.scope || mod.scope === 'none' || !mod[action]) return false;
      if (mod.scope === 'all') return true;
      if (mod.scope === 'hr' && category === 'HR') return true;
      if (mod.scope === 'finance' && category === 'Finance') return true;
      return false;
    }

    app.get('/api/admin/templates', authenticateRequest, requirePermission('template_management', 'view'), async (req, res) => {
      try {
        const rows = await all(`SELECT * FROM document_templates ORDER BY id ASC`);
        const filtered = rows
          .filter(t => canAccessTemplateCategory(req.user, t.category, 'view'))
          .map(t => {
            let clauses = [];
            try { clauses = JSON.parse(t.clauses_json || '[]'); } catch (_) {}
            return {
              ...t,
              clauses,
              can_edit: canAccessTemplateCategory(req.user, t.category, 'edit')
            };
          });
        res.json({
          ok: true,
          templates: filtered,
          placeholders: ALLOWED_PLACEHOLDERS
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.get('/api/admin/templates/:key/versions', authenticateRequest, requirePermission('template_management', 'view'), async (req, res) => {
      try {
        const tpl = await get(`SELECT * FROM document_templates WHERE template_key = ?`, [req.params.key]);
        if (!tpl) return res.status(404).json({ ok: false, error: 'Template not found.' });
        if (!canAccessTemplateCategory(req.user, tpl.category, 'view')) {
          return res.status(403).json({ ok: false, error: 'Access denied for this template category.' });
        }
        const versions = await all(
          `SELECT * FROM document_template_versions WHERE template_key = ? ORDER BY version DESC`,
          [req.params.key]
        );
        res.json({
          ok: true,
          versions: versions.map(v => {
            let snap = {};
            try { snap = JSON.parse(v.snapshot_json || '{}'); } catch (_) {}
            return { ...v, snapshot: snap };
          })
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.put('/api/admin/templates/:key', authenticateRequest, requirePermission('template_management', 'edit'), async (req, res) => {
      try {
        const key = req.params.key;
        const existing = await get(`SELECT * FROM document_templates WHERE template_key = ?`, [key]);
        if (!existing) return res.status(404).json({ ok: false, error: 'Template not found.' });

        if (!canAccessTemplateCategory(req.user, existing.category, 'edit')) {
          return res.status(403).json({ ok: false, error: `Your role cannot edit ${existing.category} templates.` });
        }

        const b = req.body || {};
        const clauses = Array.isArray(b.clauses)
          ? b.clauses.map(c => ({ title: String(c.title || '').trim(), content: String(c.content || '').trim() })).filter(c => c.title || c.content)
          : [];

        const candidate = {
          header_text: String(b.header_text ?? existing.header_text ?? ''),
          intro_paragraph: String(b.intro_paragraph ?? existing.intro_paragraph ?? ''),
          body_content: String(b.body_content ?? existing.body_content ?? ''),
          clauses,
          terms_and_conditions: String(b.terms_and_conditions ?? existing.terms_and_conditions ?? ''),
          closing_paragraph: String(b.closing_paragraph ?? existing.closing_paragraph ?? ''),
          footer_text: String(b.footer_text ?? existing.footer_text ?? ''),
          signature_position: ['left', 'right', 'dual'].includes(b.signature_position) ? b.signature_position : existing.signature_position,
          show_logo: b.show_logo !== undefined ? (b.show_logo ? 1 : 0) : existing.show_logo,
          show_banking: existing.show_banking, // Preserve financial-only banking guard
          default_signatory_id: b.default_signatory_id ? parseInt(b.default_signatory_id, 10) : existing.default_signatory_id
        };

        // Validate placeholders strictly before saving
        const validation = validateTemplatePlaceholders(candidate);
        if (!validation.valid) {
          return res.status(400).json({
            ok: false,
            error: `Invalid placeholders found: ${validation.invalid.join(', ')}. Use only supported placeholders from the palette.`,
            invalid_placeholders: validation.invalid
          });
        }

        // Prevent non-financial templates from using banking placeholders
        if (!existing.show_banking) {
          const bankTokens = validation.found.filter(tok => tok.startsWith('{{bank_'));
          if (bankTokens.length > 0) {
            return res.status(400).json({
              ok: false,
              error: `Banking placeholders (${bankTokens.join(', ')}) are restricted to financial documents (quotations, invoices, payment receipts).`
            });
          }
        }

        const nextVersion = (existing.version || 1) + 1;
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const changeNote = String(b.change_note || `Updated template v${nextVersion}`).trim();

        await run(
          `UPDATE document_templates SET
            version = ?, header_text = ?, intro_paragraph = ?, body_content = ?,
            clauses_json = ?, terms_and_conditions = ?, closing_paragraph = ?,
            footer_text = ?, signature_position = ?, show_logo = ?,
            default_signatory_id = ?, updated_by = ?, updated_at = ?
           WHERE template_key = ?`,
          [
            nextVersion, candidate.header_text, candidate.intro_paragraph, candidate.body_content,
            JSON.stringify(candidate.clauses), candidate.terms_and_conditions, candidate.closing_paragraph,
            candidate.footer_text, candidate.signature_position, candidate.show_logo,
            candidate.default_signatory_id, req.user.name, now, key
          ]
        );

        const snapshot = {
          template_key: key,
          name: existing.name,
          category: existing.category,
          version: nextVersion,
          ...candidate
        };
        await run(
          `INSERT INTO document_template_versions (template_id, template_key, version, snapshot_json, change_note, saved_by, saved_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [existing.id, key, nextVersion, JSON.stringify(snapshot), changeNote, req.user.name, now]
        );

        let prevClauses = [];
        try { prevClauses = JSON.parse(existing.clauses_json || '[]'); } catch (_) {}

        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'UPDATE_DOCUMENT_TEMPLATE',
          recordType: 'Document Template',
          recordId: key,
          documentNumber: `${key}@v${nextVersion}`,
          previousValue: { version: existing.version, intro_paragraph: existing.intro_paragraph, clauses: prevClauses },
          newValue: { version: nextVersion, intro_paragraph: candidate.intro_paragraph, clauses: candidate.clauses, change_note: changeNote },
          details: `Saved ${existing.name} v${nextVersion} (applies to future documents only): ${changeNote}`,
          actionResult: 'Success'
        });

        res.json({ ok: true, version: nextVersion, template: snapshot, message: `${existing.name} saved as version v${nextVersion}.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/admin/templates/:key/restore/:version', authenticateRequest, requirePermission('template_management', 'edit'), async (req, res) => {
      try {
        const key = req.params.key;
        const targetVersion = parseInt(req.params.version, 10);
        const existing = await get(`SELECT * FROM document_templates WHERE template_key = ?`, [key]);
        if (!existing) return res.status(404).json({ ok: false, error: 'Template not found.' });
        if (!canAccessTemplateCategory(req.user, existing.category, 'edit')) {
          return res.status(403).json({ ok: false, error: `Your role cannot restore ${existing.category} templates.` });
        }

        const versionRow = await get(
          `SELECT * FROM document_template_versions WHERE template_key = ? AND version = ?`,
          [key, targetVersion]
        );
        if (!versionRow) return res.status(404).json({ ok: false, error: `Version v${targetVersion} not found.` });

        const snap = JSON.parse(versionRow.snapshot_json || '{}');
        const nextVersion = (existing.version || 1) + 1;
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

        await run(
          `UPDATE document_templates SET
            version = ?, header_text = ?, intro_paragraph = ?, body_content = ?,
            clauses_json = ?, terms_and_conditions = ?, closing_paragraph = ?,
            footer_text = ?, signature_position = ?, show_logo = ?,
            default_signatory_id = ?, updated_by = ?, updated_at = ?
           WHERE template_key = ?`,
          [
            nextVersion, snap.header_text || '', snap.intro_paragraph || '', snap.body_content || '',
            JSON.stringify(snap.clauses || []), snap.terms_and_conditions || '', snap.closing_paragraph || '',
            snap.footer_text || '', snap.signature_position || 'left', snap.show_logo ? 1 : 0,
            snap.default_signatory_id || existing.default_signatory_id, req.user.name, now, key
          ]
        );

        const newSnap = { ...snap, version: nextVersion };
        await run(
          `INSERT INTO document_template_versions (template_id, template_key, version, snapshot_json, change_note, saved_by, saved_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [existing.id, key, nextVersion, JSON.stringify(newSnap), `Restored from v${targetVersion}`, req.user.name, now]
        );

        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'RESTORE_DOCUMENT_TEMPLATE',
          recordType: 'Document Template',
          recordId: key,
          documentNumber: `${key}@v${nextVersion}`,
          previousValue: { version: existing.version },
          newValue: { version: nextVersion, restored_from: targetVersion },
          details: `Restored ${existing.name} from v${targetVersion} as new v${nextVersion}`,
          actionResult: 'Success'
        });

        res.json({ ok: true, version: nextVersion, message: `Restored ${existing.name} from v${targetVersion} as v${nextVersion}.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // -----------------------------------------------------------------------
    // 4. OPERATIONS SOP MANUAL
    // -----------------------------------------------------------------------
    app.get('/api/sops', authenticateRequest, requirePermission('sop_manual', 'view'), async (req, res) => {
      try {
        const q = String(req.query.q || '').trim().toLowerCase();
        const category = String(req.query.category || '').trim();
        const department = String(req.query.department || '').trim();
        const statusFilter = String(req.query.status || '').trim();
        const canManage = hasPermission(req.user.permissions, 'sop_manual', 'edit');

        const rows = await all(`SELECT * FROM sop_documents ORDER BY sop_code ASC`);
        const filtered = rows
          .map(r => {
            let allowedRoles = ['All'];
            let attachments = [];
            try { allowedRoles = JSON.parse(r.allowed_roles_json || '["All"]'); } catch (_) {}
            try { attachments = JSON.parse(r.attachments_json || '[]'); } catch (_) {}
            return { ...r, allowed_roles: allowedRoles, attachments };
          })
          .filter(sop => {
            if (!canManage) {
              if (sop.status !== 'Published') return false;
              const roleOk = sop.allowed_roles.includes('All') ||
                sop.allowed_roles.includes(req.user.role) ||
                sop.allowed_roles.includes(req.user.normalized_role);
              if (!roleOk) return false;
            }
            if (category && sop.category !== category) return false;
            if (department && sop.department !== department) return false;
            if (statusFilter && sop.status !== statusFilter) return false;
            if (q) {
              const hay = `${sop.sop_code} ${sop.title} ${sop.category} ${sop.department} ${sop.owner} ${sop.content}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

        res.json({ ok: true, sops: filtered, can_manage: canManage });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.get('/api/sops/:id/versions', authenticateRequest, requirePermission('sop_manual', 'view'), async (req, res) => {
      try {
        const sid = parseInt(req.params.id, 10);
        const versions = await all(`SELECT * FROM sop_versions WHERE sop_id = ? ORDER BY id DESC`, [sid]);
        res.json({
          ok: true,
          versions: versions.map(v => {
            let snapshot = {};
            try { snapshot = JSON.parse(v.snapshot_json || '{}'); } catch (_) {}
            return { ...v, snapshot };
          })
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/sops', authenticateRequest, requirePermission('sop_manual', 'create'), async (req, res) => {
      try {
        const b = req.body || {};
        const title = String(b.title || '').trim();
        const content = String(b.content || '').trim();
        if (!title || !content) {
          return res.status(400).json({ ok: false, error: 'SOP title and procedural content are required.' });
        }

        const countRow = await get(`SELECT COUNT(*) as c FROM sop_documents`);
        const sopCode = String(b.sop_code || `SOP-AG-${String((countRow?.c || 0) + 1).padStart(2, '0')}`).trim().toUpperCase();
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const allowedRoles = Array.isArray(b.allowed_roles) && b.allowed_roles.length > 0 ? b.allowed_roles : ['All'];
        const attachments = Array.isArray(b.attachments) ? b.attachments.slice(0, 5) : [];
        const status = ['Draft', 'Published', 'Archived'].includes(b.status) ? b.status : 'Published';
        const rev = String(b.revision_no || '1.0').trim();

        const ins = await run(
          `INSERT INTO sop_documents (
            sop_code, title, category, department, owner, revision_no, effective_date,
            status, allowed_roles_json, content, attachments_json, updated_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            sopCode, title, b.category || 'Company administration', b.department || 'Operations',
            b.owner || req.user.name, rev, b.effective_date || now.substring(0, 10),
            status, JSON.stringify(allowedRoles), content, JSON.stringify(attachments), req.user.name, now, now
          ]
        );

        await run(
          `INSERT INTO sop_versions (sop_id, revision_no, snapshot_json, change_summary, saved_by, saved_at)
           VALUES (?, ?, ?, 'Initial SOP created', ?, ?)`,
          [ins.lastID, rev, JSON.stringify({ sop_code: sopCode, title, category: b.category, department: b.department, owner: b.owner || req.user.name, revision_no: rev, effective_date: b.effective_date || now.substring(0, 10), status, allowed_roles: allowedRoles, content, attachments }), req.user.name, now]
        );

        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'CREATE_SOP',
          recordType: 'Operations SOP',
          recordId: `SOP-${ins.lastID}`,
          documentNumber: sopCode,
          newValue: { sop_code: sopCode, title, revision_no: rev, status },
          details: `Created SOP ${sopCode}: ${title}`,
          actionResult: 'Success'
        });

        res.status(201).json({ ok: true, id: ins.lastID, sop_code: sopCode, message: `SOP ${sopCode} created successfully.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.put('/api/sops/:id', authenticateRequest, requirePermission('sop_manual', 'edit'), async (req, res) => {
      try {
        const sid = parseInt(req.params.id, 10);
        const existing = await get(`SELECT * FROM sop_documents WHERE id = ?`, [sid]);
        if (!existing) return res.status(404).json({ ok: false, error: 'SOP document not found.' });

        const b = req.body || {};
        const title = String(b.title ?? existing.title).trim();
        const content = String(b.content ?? existing.content).trim();
        const category = b.category ?? existing.category;
        const department = b.department ?? existing.department;
        const owner = b.owner ?? existing.owner;
        const revision_no = String(b.revision_no ?? existing.revision_no).trim();
        const effective_date = b.effective_date ?? existing.effective_date;
        const status = ['Draft', 'Published', 'Archived'].includes(b.status) ? b.status : existing.status;

        let prevRoles = ['All'];
        let prevAttach = [];
        try { prevRoles = JSON.parse(existing.allowed_roles_json || '["All"]'); } catch (_) {}
        try { prevAttach = JSON.parse(existing.attachments_json || '[]'); } catch (_) {}

        const allowedRoles = Array.isArray(b.allowed_roles) ? b.allowed_roles : prevRoles;
        const attachments = Array.isArray(b.attachments) ? b.attachments.slice(0, 5) : prevAttach;
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

        await run(
          `UPDATE sop_documents SET
            title = ?, category = ?, department = ?, owner = ?, revision_no = ?,
            effective_date = ?, status = ?, allowed_roles_json = ?, content = ?,
            attachments_json = ?, updated_by = ?, updated_at = ?
           WHERE id = ?`,
          [
            title, category, department, owner, revision_no, effective_date,
            status, JSON.stringify(allowedRoles), content, JSON.stringify(attachments),
            req.user.name, now, sid
          ]
        );

        const snap = {
          sop_code: existing.sop_code, title, category, department, owner, revision_no,
          effective_date, status, allowed_roles: allowedRoles, content, attachments
        };
        await run(
          `INSERT INTO sop_versions (sop_id, revision_no, snapshot_json, change_summary, saved_by, saved_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [sid, revision_no, JSON.stringify(snap), b.change_summary || `Updated to rev ${revision_no} (${status})`, req.user.name, now]
        );

        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: status !== existing.status ? `SOP_${status.toUpperCase()}` : 'UPDATE_SOP',
          recordType: 'Operations SOP',
          recordId: `SOP-${sid}`,
          documentNumber: existing.sop_code,
          previousValue: { title: existing.title, revision_no: existing.revision_no, status: existing.status },
          newValue: { title, revision_no, status },
          details: `Updated SOP ${existing.sop_code} (Rev ${revision_no}, Status: ${status})`,
          actionResult: 'Success'
        });

        res.json({ ok: true, message: `SOP ${existing.sop_code} updated successfully.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // -----------------------------------------------------------------------
    // 5. DOCUMENT NUMBERING RULES
    // -----------------------------------------------------------------------
    app.get('/api/admin/numbering-rules', authenticateRequest, requirePermission('numbering_rules', 'view'), async (req, res) => {
      try {
        const year = req.query.year ? parseInt(req.query.year, 10) : new Date().getFullYear();
        const rules = await numberingEngine.listRulesWithPreviews(year);
        res.json({
          ok: true,
          year,
          rules,
          can_edit: hasPermission(req.user.permissions, 'numbering_rules', 'edit')
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/admin/numbering-rules/preview', authenticateRequest, requirePermission('numbering_rules', 'view'), async (req, res) => {
      try {
        const b = req.body || {};
        const check = numberingEngine.validateRuleConfig(b);
        if (!check.valid) {
          return res.status(400).json({ ok: false, errors: check.errors, error: check.errors.join(' ') });
        }
        const year = b.year ? parseInt(b.year, 10) : new Date().getFullYear();
        const candidateRule = {
          rule_key: b.rule_key || 'preview',
          ...check.normalized
        };
        const preview = await numberingEngine.previewNextNumberForRule(candidateRule, year);
        res.json({
          ok: true,
          format_pattern: check.normalized.format_pattern,
          next_number_preview: preview.next_number,
          example: preview.example,
          next_seq: preview.next_seq
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.put('/api/admin/numbering-rules/:ruleKey', authenticateRequest, requirePermission('numbering_rules', 'edit'), async (req, res) => {
      try {
        const ruleKey = req.params.ruleKey;
        const existing = await get(`SELECT * FROM numbering_rules WHERE rule_key = ?`, [ruleKey]);
        if (!existing) return res.status(404).json({ ok: false, error: 'Numbering rule not found.' });

        const b = req.body || {};
        const merged = {
          prefix: b.prefix !== undefined ? b.prefix : existing.prefix,
          year_placeholder: b.year_placeholder !== undefined ? b.year_placeholder : existing.year_placeholder,
          suffix_prefix: b.suffix_prefix !== undefined ? b.suffix_prefix : existing.suffix_prefix,
          sequence_length: b.sequence_length !== undefined ? parseInt(b.sequence_length, 10) : existing.sequence_length,
          starting_value: b.starting_value !== undefined ? parseInt(b.starting_value, 10) : existing.starting_value,
          reset_rule: b.reset_rule !== undefined ? b.reset_rule : existing.reset_rule,
          status: b.status !== undefined ? b.status : existing.status
        };

        const check = numberingEngine.validateRuleConfig(merged);
        if (!check.valid) {
          return res.status(400).json({ ok: false, errors: check.errors, error: check.errors.join(' ') });
        }

        const sensitiveChanged = (
          check.normalized.prefix !== existing.prefix ||
          check.normalized.suffix_prefix !== existing.suffix_prefix ||
          check.normalized.year_placeholder !== existing.year_placeholder ||
          check.normalized.sequence_length !== existing.sequence_length ||
          check.normalized.reset_rule !== existing.reset_rule ||
          check.normalized.starting_value !== existing.starting_value
        );

        if (sensitiveChanged && b.confirmed !== true) {
          return res.status(409).json({
            ok: false,
            confirmation_required: true,
            error: 'Explicit confirmation is required before changing prefix, sequence length, reset rule, or starting value.'
          });
        }

        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        await run(
          `UPDATE numbering_rules SET
            record_type = ?, category = ?, prefix = ?, year_placeholder = ?, suffix_prefix = ?,
            format_pattern = ?, sequence_length = ?, starting_value = ?, reset_rule = ?,
            status = ?, updated_by = ?, updated_at = ?
           WHERE rule_key = ?`,
          [
            String(b.record_type || existing.record_type).trim(),
            String(b.category || existing.category).trim(),
            check.normalized.prefix,
            check.normalized.year_placeholder,
            check.normalized.suffix_prefix,
            check.normalized.format_pattern,
            check.normalized.sequence_length,
            check.normalized.starting_value,
            check.normalized.reset_rule,
            check.normalized.status,
            req.user.name,
            now,
            ruleKey
          ]
        );

        const updated = await get(`SELECT * FROM numbering_rules WHERE rule_key = ?`, [ruleKey]);
        const preview = await numberingEngine.previewNextNumberForRule(updated);

        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'UPDATE_NUMBERING_RULE',
          recordType: 'Numbering Rule',
          recordId: ruleKey,
          documentNumber: check.normalized.format_pattern,
          previousValue: {
            format_pattern: existing.format_pattern,
            sequence_length: existing.sequence_length,
            starting_value: existing.starting_value,
            reset_rule: existing.reset_rule,
            status: existing.status
          },
          newValue: {
            format_pattern: updated.format_pattern,
            sequence_length: updated.sequence_length,
            starting_value: updated.starting_value,
            reset_rule: updated.reset_rule,
            status: updated.status,
            next_number_preview: preview.next_number
          },
          details: `Updated numbering rule for ${updated.record_type} (applies to future records only; historical numbers preserved)`,
          actionResult: 'Success'
        });

        res.json({
          ok: true,
          rule: { ...updated, next_number_preview: preview.next_number, example: preview.example },
          message: `Numbering rule for ${updated.record_type} saved. Next number: ${preview.next_number}`
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // -----------------------------------------------------------------------
    // 6. ROLES & PERMISSIONS MANAGEMENT
    // -----------------------------------------------------------------------
    function validateNoPrivilegeEscalation(actorPermissions, targetPermissions) {
      const actions = ['view', 'create', 'edit', 'approve', 'send', 'delete'];
      for (const mod of MODULE_CATALOG) {
        const targetMod = targetPermissions[mod.key] || {};
        const actorMod = actorPermissions[mod.key] || {};
        for (const act of actions) {
          if (targetMod[act] && !actorMod[act]) {
            return `Cannot grant "${act}" on "${mod.label}" because your own role does not hold that permission.`;
          }
        }
      }
      return null;
    }

    app.get('/api/admin/roles', authenticateRequest, requirePermission('roles_permissions', 'view'), async (req, res) => {
      try {
        const roles = await all(`SELECT * FROM roles ORDER BY is_system DESC, id ASC`);
        const users = await all(`SELECT id, username, name, role, title, department, email, created_at FROM users ORDER BY id ASC`);
        res.json({
          ok: true,
          modules: MODULE_CATALOG,
          roles: roles.map(r => ({
            ...r,
            permissions: JSON.parse(r.permissions_json || '{}')
          })),
          users
        });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/admin/roles', authenticateRequest, requirePermission('roles_permissions', 'create'), async (req, res) => {
      try {
        const { role_name, description, permissions } = req.body || {};
        const cleanName = String(role_name || '').trim();
        if (!cleanName || cleanName.length < 2) {
          return res.status(400).json({ ok: false, error: 'Role name must be at least 2 characters.' });
        }
        const escalationErr = validateNoPrivilegeEscalation(req.user.permissions, permissions || {});
        if (escalationErr) {
          return res.status(403).json({ ok: false, error: escalationErr });
        }

        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const ins = await run(
          `INSERT INTO roles (role_name, description, is_system, permissions_json, created_at, updated_at)
           VALUES (?, ?, 0, ?, ?, ?)`,
          [cleanName, String(description || '').trim(), JSON.stringify(permissions || {}), now, now]
        );

        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'CREATE_ROLE',
          recordType: 'Roles & Permissions',
          recordId: `ROLE-${ins.lastID}`,
          documentNumber: cleanName,
          newValue: { role_name: cleanName, description, permissions },
          details: `Created custom role "${cleanName}"`,
          actionResult: 'Success'
        });

        res.status(201).json({ ok: true, id: ins.lastID, message: `Custom role "${cleanName}" created.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.put('/api/admin/roles/:id', authenticateRequest, requirePermission('roles_permissions', 'edit'), async (req, res) => {
      try {
        const rid = parseInt(req.params.id, 10);
        const existing = await get(`SELECT * FROM roles WHERE id = ?`, [rid]);
        if (!existing) return res.status(404).json({ ok: false, error: 'Role not found.' });

        const { description, permissions } = req.body || {};
        const newPerms = permissions || JSON.parse(existing.permissions_json || '{}');

        // Protect Admin role from being locked out of Roles & Permissions
        if (existing.role_name === 'Admin') {
          if (!newPerms.roles_permissions || !newPerms.roles_permissions.view || !newPerms.roles_permissions.edit) {
            return res.status(400).json({ ok: false, error: 'The Admin role must retain view and edit access to Roles & Permissions.' });
          }
        }

        const escalationErr = validateNoPrivilegeEscalation(req.user.permissions, newPerms);
        if (escalationErr) {
          return res.status(403).json({ ok: false, error: escalationErr });
        }

        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const prevPerms = JSON.parse(existing.permissions_json || '{}');

        await run(
          `UPDATE roles SET description = ?, permissions_json = ?, updated_at = ? WHERE id = ?`,
          [description !== undefined ? String(description).trim() : existing.description, JSON.stringify(newPerms), now, rid]
        );

        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'UPDATE_ROLE_PERMISSIONS',
          recordType: 'Roles & Permissions',
          recordId: `ROLE-${rid}`,
          documentNumber: existing.role_name,
          previousValue: prevPerms,
          newValue: newPerms,
          details: `Updated module permissions for role "${existing.role_name}"`,
          actionResult: 'Success'
        });

        res.json({ ok: true, message: `Permissions for "${existing.role_name}" saved and enforced.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.put('/api/admin/users/:id/role', authenticateRequest, requirePermission('roles_permissions', 'edit'), async (req, res) => {
      try {
        const uid = parseInt(req.params.id, 10);
        const target = await get(`SELECT id, username, name, role, title, department FROM users WHERE id = ?`, [uid]);
        if (!target) return res.status(404).json({ ok: false, error: 'User not found.' });

        const nextRole = String(req.body?.role || '').trim();
        const roleExists = await get(`SELECT role_name FROM roles WHERE role_name = ?`, [normalizeRoleName(nextRole)]);
        if (!roleExists) return res.status(400).json({ ok: false, error: `Role "${nextRole}" does not exist.` });

        if (uid === req.user.id && normalizeRoleName(nextRole) !== 'Admin') {
          return res.status(400).json({ ok: false, error: 'You cannot demote your own active Admin account.' });
        }

        await run(`UPDATE users SET role = ? WHERE id = ?`, [nextRole, uid]);

        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'UPDATE_USER_ROLE',
          recordType: 'Roles & Permissions',
          recordId: `USER-${uid}`,
          documentNumber: target.username,
          previousValue: { role: target.role },
          newValue: { role: nextRole },
          details: `Changed role of ${target.name} (${target.username}) from ${target.role} to ${nextRole}`,
          actionResult: 'Success'
        });

        res.json({ ok: true, message: `Assigned role "${nextRole}" to ${target.name}.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    app.post('/api/admin/users', authenticateRequest, requirePermission('roles_permissions', 'create'), async (req, res) => {
      try {
        const { username, password, name, role, title, department, email } = req.body || {};
        if (!username || !password || !name || !role) {
          return res.status(400).json({ ok: false, error: 'Username, password, full name, and role are required.' });
        }
        const hashed = await bcrypt.hash(String(password), 10);
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const ins = await run(
          `INSERT INTO users (username, password, name, role, title, department, email, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [String(username).trim().toLowerCase(), hashed, String(name).trim(), String(role).trim(), String(title || role).trim(), String(department || 'Operations').trim(), String(email || '').trim(), now]
        );

        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'CREATE_USER_ACCOUNT',
          recordType: 'Roles & Permissions',
          recordId: `USER-${ins.lastID}`,
          documentNumber: String(username).trim().toLowerCase(),
          newValue: { username: String(username).trim().toLowerCase(), name, role },
          details: `Created portal account for ${name} with role ${role}`,
          actionResult: 'Success'
        });

        res.status(201).json({ ok: true, id: ins.lastID, message: `User ${name} created.` });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // -----------------------------------------------------------------------
    // 7. AUDIT TRAIL (SEARCHABLE, ROLE-SCOPED, STRICTLY APPEND-ONLY)
    // -----------------------------------------------------------------------
    app.get('/api/audit-logs', authenticateRequest, requirePermission('audit_trail', 'view'), async (req, res) => {
      try {
        const scope = req.user.permissions.audit_trail?.scope || 'own';
        const where = [];
        const params = [];

        if (scope === 'own') {
          where.push(`(user_id = ? OR LOWER(user_name) = LOWER(?))`);
          params.push(req.user.id, req.user.name);
        } else if (scope === 'hr') {
          where.push(`(LOWER(COALESCE(record_type, entity)) IN ('employee', 'intern', 'document', 'hr_documents', 'employee_management', 'document template') OR user_id = ?)`);
          params.push(req.user.id);
        } else if (scope === 'finance') {
          where.push(`(LOWER(COALESCE(record_type, entity)) IN ('quotation', 'invoice', 'payment', 'banking information', 'quotations_invoices', 'document template') OR user_id = ?)`);
          params.push(req.user.id);
        }

        if (req.query.user) {
          where.push(`(LOWER(user_name) LIKE ? OR LOWER(COALESCE(user_role, '')) LIKE ?)`);
          const u = `%${String(req.query.user).trim().toLowerCase()}%`;
          params.push(u, u);
        }
        if (req.query.action) {
          where.push(`LOWER(action) LIKE ?`);
          params.push(`%${String(req.query.action).trim().toLowerCase()}%`);
        }
        if (req.query.record_type) {
          where.push(`LOWER(COALESCE(record_type, entity)) LIKE ?`);
          params.push(`%${String(req.query.record_type).trim().toLowerCase()}%`);
        }
        if (req.query.document_number) {
          where.push(`(LOWER(COALESCE(document_number, '')) LIKE ? OR LOWER(COALESCE(entity_ref, '')) LIKE ?)`);
          const d = `%${String(req.query.document_number).trim().toLowerCase()}%`;
          params.push(d, d);
        }
        if (req.query.date_from) {
          where.push(`substr(timestamp, 1, 10) >= ?`);
          params.push(String(req.query.date_from).trim());
        }
        if (req.query.date_to) {
          where.push(`substr(timestamp, 1, 10) <= ?`);
          params.push(String(req.query.date_to).trim());
        }

        const limit = Math.min(500, Math.max(10, parseInt(req.query.limit, 10) || 150));
        const sql = `SELECT * FROM audit_logs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
        params.push(limit);

        const list = await all(sql, params);
        res.json(list);
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    });

    // Explicitly block any modification or deletion of audit logs
    const blockAuditMutation = async (req, res) => {
      if (req.user) {
        await logAuditEvent({
          userId: req.user.id,
          userName: req.user.name,
          userRole: req.user.role,
          action: 'AUDIT_TAMPER_BLOCKED',
          recordType: 'Audit Trail',
          recordId: req.params.id || 'all',
          details: `Blocked ${req.method} request on immutable audit trail`,
          actionResult: 'Denied'
        });
      }
      res.status(405).json({ ok: false, error: 'Audit logs are strictly append-only and cannot be edited or deleted.' });
    };
    app.put('/api/audit-logs/:id?', authenticateRequest, blockAuditMutation);
    app.patch('/api/audit-logs/:id?', authenticateRequest, blockAuditMutation);
    app.delete('/api/audit-logs/:id?', authenticateRequest, blockAuditMutation);
  }

  return {
    ALLOWED_PLACEHOLDERS,
    DOCUMENT_TYPE_CATALOG,
    MODULE_CATALOG,
    encryptSecret,
    decryptSecret,
    maskAccountNumber,
    normalizeRoleName,
    logAuditEvent,
    validateTemplatePlaceholders,
    initAdminSchema,
    getRolePermissions,
    hasPermission,
    authenticateRequest,
    attachOptionalUser,
    requirePermission,
    getFullCompanySettings,
    getAllSignatories,
    buildDocumentSnapshot,
    registerAdminRoutes
  };
}

module.exports = {
  ALLOWED_PLACEHOLDERS,
  DOCUMENT_TYPE_CATALOG,
  MODULE_CATALOG,
  createAdminControl
};
