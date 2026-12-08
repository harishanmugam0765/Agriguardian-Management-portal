/**
 * AgriGuardian Private Limited — Concurrency-Safe Document Numbering Engine
 * Implements configurable annual-reset and continuous sequences backed by SQLite transactions.
 */

const DEFAULT_NUMBERING_RULES = [
  {
    rule_key: 'school_quotation',
    record_type: 'School Quotation',
    category: 'School',
    prefix: 'QTN-',
    year_placeholder: 'YYYY',
    suffix_prefix: '-SCH',
    format_pattern: 'QTN-YYYY-SCHNN',
    sequence_length: 2,
    starting_value: 1,
    reset_rule: 'annual',
    status: 'Active'
  },
  {
    rule_key: 'farmer_quotation',
    record_type: 'Farmer Quotation',
    category: 'Farmer',
    prefix: 'AG-QUO-',
    year_placeholder: 'YYYY',
    suffix_prefix: '-',
    format_pattern: 'AG-QUO-YYYY-NNNN',
    sequence_length: 4,
    starting_value: 1,
    reset_rule: 'annual',
    status: 'Active'
  },
  {
    rule_key: 'invoice',
    record_type: 'Invoice',
    category: 'All Clients',
    prefix: 'AG-INV-',
    year_placeholder: 'YYYY',
    suffix_prefix: '-',
    format_pattern: 'AG-INV-YYYY-NNNN',
    sequence_length: 4,
    starting_value: 1,
    reset_rule: 'annual',
    status: 'Active'
  },
  {
    rule_key: 'payment_receipt',
    record_type: 'Payment Receipt',
    category: 'Finance',
    prefix: 'AG-RCP-',
    year_placeholder: 'YYYY',
    suffix_prefix: '-',
    format_pattern: 'AG-RCP-YYYY-NNNN',
    sequence_length: 4,
    starting_value: 1,
    reset_rule: 'annual',
    status: 'Active'
  },
  {
    rule_key: 'employee_id',
    record_type: 'Employee ID',
    category: 'HR',
    prefix: 'AG-EMP-',
    year_placeholder: 'YYYY',
    suffix_prefix: '-',
    format_pattern: 'AG-EMP-YYYY-NNNN',
    sequence_length: 4,
    starting_value: 1,
    reset_rule: 'continuous',
    status: 'Active'
  },
  {
    rule_key: 'intern_id',
    record_type: 'Intern ID',
    category: 'HR',
    prefix: 'AG-INT-',
    year_placeholder: 'YYYY',
    suffix_prefix: '-',
    format_pattern: 'AG-INT-YYYY-NNNN',
    sequence_length: 4,
    starting_value: 1,
    reset_rule: 'continuous',
    status: 'Active'
  }
];

function buildFormatPattern(rule) {
  const prefix = String(rule.prefix || '').trim();
  const yearPh = String(rule.year_placeholder || 'YYYY').toUpperCase();
  const suffixPrefix = rule.suffix_prefix !== undefined && rule.suffix_prefix !== null
    ? String(rule.suffix_prefix)
    : '-';
  const seqLen = Math.max(1, Math.min(8, parseInt(rule.sequence_length, 10) || 4));
  const seqToken = 'N'.repeat(seqLen);

  if (yearPh === 'NONE') {
    return `${prefix}${seqToken}`;
  }
  return `${prefix}${yearPh}${suffixPrefix}${seqToken}`;
}

function formatNumberWithRule(rule, sequenceNumber, year = new Date().getFullYear()) {
  const prefix = String(rule.prefix || '').trim();
  const yearPh = String(rule.year_placeholder || 'YYYY').toUpperCase();
  const suffixPrefix = rule.suffix_prefix !== undefined && rule.suffix_prefix !== null
    ? String(rule.suffix_prefix)
    : '-';
  const seqLen = Math.max(1, Math.min(8, parseInt(rule.sequence_length, 10) || 4));
  const paddedSeq = String(sequenceNumber).padStart(seqLen, '0');

  if (yearPh === 'NONE') {
    return `${prefix}${paddedSeq}`;
  }
  const yearText = yearPh === 'YY' ? String(year).slice(-2) : String(year);
  return `${prefix}${yearText}${suffixPrefix}${paddedSeq}`;
}

function validateRuleConfig(cfg) {
  const errors = [];
  const prefix = String(cfg.prefix || '').trim();
  const yearPh = String(cfg.year_placeholder || 'YYYY').toUpperCase();
  const suffixPrefix = cfg.suffix_prefix !== undefined && cfg.suffix_prefix !== null ? String(cfg.suffix_prefix) : '-';
  const seqLen = Number(cfg.sequence_length);
  const startVal = Number(cfg.starting_value);
  const resetRule = String(cfg.reset_rule || 'annual').toLowerCase();
  const status = String(cfg.status || 'Active');

  if (!prefix || !/^[A-Za-z0-9\-_/]{1,20}$/.test(prefix)) {
    errors.push('Prefix must be 1–20 alphanumeric, hyphen, slash, or underscore characters.');
  }
  if (!['YYYY', 'YY', 'NONE'].includes(yearPh)) {
    errors.push('Year placeholder must be YYYY, YY, or NONE.');
  }
  if (suffixPrefix && !/^[A-Za-z0-9\-_/]{0,12}$/.test(suffixPrefix)) {
    errors.push('Sub-prefix / separator must be 0–12 alphanumeric, hyphen, slash, or underscore characters.');
  }
  if (!Number.isInteger(seqLen) || seqLen < 1 || seqLen > 8) {
    errors.push('Sequence length must be an integer between 1 and 8.');
  }
  if (!Number.isInteger(startVal) || startVal < 1 || startVal > 999999) {
    errors.push('Sequence starting value must be an integer >= 1.');
  }
  if (!['annual', 'continuous'].includes(resetRule)) {
    errors.push('Reset rule must be either "annual" or "continuous".');
  }
  if (!['Active', 'Inactive'].includes(status)) {
    errors.push('Status must be either "Active" or "Inactive".');
  }

  return {
    valid: errors.length === 0,
    errors,
    normalized: {
      prefix,
      year_placeholder: yearPh,
      suffix_prefix: suffixPrefix,
      sequence_length: seqLen,
      starting_value: startVal,
      reset_rule: resetRule,
      status,
      format_pattern: buildFormatPattern({
        prefix,
        year_placeholder: yearPh,
        suffix_prefix: suffixPrefix,
        sequence_length: seqLen
      })
    }
  };
}

function createNumberingEngine({ run, get, all }) {
  // In-process serialized promise queue prevents concurrent SQLITE_BUSY races on counter generation
  let lockChain = Promise.resolve();

  function withLock(fn) {
    const next = lockChain.then(fn, fn);
    lockChain = next.then(() => {}, () => {});
    return next;
  }

  function extractTrailingDigits(code) {
    if (!code || typeof code !== 'string') return 0;
    const match = code.match(/(\d+)$/);
    return match ? parseInt(match[1], 10) : 0;
  }

  function extractYear(code) {
    if (!code || typeof code !== 'string') return null;
    const match = code.match(/(20\d{2})/);
    return match ? parseInt(match[1], 10) : null;
  }

  async function initNumberingSchema() {
    await run(`
      CREATE TABLE IF NOT EXISTS numbering_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        rule_key TEXT UNIQUE NOT NULL,
        record_type TEXT NOT NULL,
        category TEXT NOT NULL,
        prefix TEXT NOT NULL,
        year_placeholder TEXT NOT NULL DEFAULT 'YYYY',
        suffix_prefix TEXT NOT NULL DEFAULT '-',
        format_pattern TEXT NOT NULL,
        sequence_length INTEGER NOT NULL DEFAULT 4,
        starting_value INTEGER NOT NULL DEFAULT 1,
        reset_rule TEXT NOT NULL DEFAULT 'annual',
        status TEXT NOT NULL DEFAULT 'Active',
        updated_by TEXT,
        updated_at TEXT NOT NULL
      )
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS numbering_counters (
        counter_key TEXT PRIMARY KEY,
        rule_key TEXT NOT NULL,
        period_year INTEGER NOT NULL,
        last_seq INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )
    `);

    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    for (const def of DEFAULT_NUMBERING_RULES) {
      const existing = await get(`SELECT id FROM numbering_rules WHERE rule_key = ?`, [def.rule_key]);
      if (!existing) {
        await run(
          `INSERT INTO numbering_rules (
            rule_key, record_type, category, prefix, year_placeholder, suffix_prefix,
            format_pattern, sequence_length, starting_value, reset_rule, status, updated_by, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'System', ?)`,
          [
            def.rule_key, def.record_type, def.category, def.prefix, def.year_placeholder,
            def.suffix_prefix, def.format_pattern, def.sequence_length, def.starting_value,
            def.reset_rule, def.status, now
          ]
        );
      }
    }

    // One-time safe high-water-mark sync so newly introduced numbering_counters never collide with pre-seeded DB rows.
    // This only raises last_seq if a counter is lower than an existing issued number, never lowers or resets!
    const syncMax = async (ruleKey, periodYear, maxSeq) => {
      if (!maxSeq || maxSeq <= 0) return;
      const counterKey = periodYear === 0 ? `${ruleKey}:CONTINUOUS` : `${ruleKey}:${periodYear}`;
      const row = await get(`SELECT last_seq FROM numbering_counters WHERE counter_key = ?`, [counterKey]);
      if (!row) {
        await run(
          `INSERT INTO numbering_counters (counter_key, rule_key, period_year, last_seq, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
          [counterKey, ruleKey, periodYear, maxSeq, now]
        );
      } else if (row.last_seq < maxSeq) {
        await run(
          `UPDATE numbering_counters SET last_seq = ?, updated_at = ? WHERE counter_key = ?`,
          [maxSeq, now, counterKey]
        );
      }
    };

    try {
      // School & Farmer quotations (annual counters per year)
      const quotes = await all(`SELECT quote_no, category FROM quotations`);
      const quoteMaxByKey = {};
      for (const q of quotes) {
        const rk = q.category === 'School' ? 'school_quotation' : 'farmer_quotation';
        const yr = extractYear(q.quote_no) || new Date().getFullYear();
        const num = extractTrailingDigits(q.quote_no);
        const k = `${rk}|${yr}`;
        quoteMaxByKey[k] = Math.max(quoteMaxByKey[k] || 0, num);
      }
      for (const [k, maxSeq] of Object.entries(quoteMaxByKey)) {
        const [rk, yr] = k.split('|');
        await syncMax(rk, parseInt(yr, 10), maxSeq);
      }

      // Invoices (annual)
      const invs = await all(`SELECT invoice_no FROM invoices`);
      const invMaxByYr = {};
      for (const inv of invs) {
        const yr = extractYear(inv.invoice_no) || new Date().getFullYear();
        invMaxByYr[yr] = Math.max(invMaxByYr[yr] || 0, extractTrailingDigits(inv.invoice_no));
      }
      for (const [yr, maxSeq] of Object.entries(invMaxByYr)) {
        await syncMax('invoice', parseInt(yr, 10), maxSeq);
      }

      // Payment receipts (annual)
      const pays = await all(`SELECT receipt_no FROM payments`);
      const payMaxByYr = {};
      for (const p of pays) {
        const yr = extractYear(p.receipt_no) || new Date().getFullYear();
        payMaxByYr[yr] = Math.max(payMaxByYr[yr] || 0, extractTrailingDigits(p.receipt_no));
      }
      for (const [yr, maxSeq] of Object.entries(payMaxByYr)) {
        await syncMax('payment_receipt', parseInt(yr, 10), maxSeq);
      }

      // Employees (continuous across years -> period_year = 0)
      const emps = await all(`SELECT employee_code FROM employees`);
      let maxEmp = 0;
      for (const e of emps) maxEmp = Math.max(maxEmp, extractTrailingDigits(e.employee_code));
      await syncMax('employee_id', 0, maxEmp);

      // Interns (continuous across years -> period_year = 0)
      const ints = await all(`SELECT intern_code FROM interns`);
      let maxInt = 0;
      for (const i of ints) maxInt = Math.max(maxInt, extractTrailingDigits(i.intern_code));
      await syncMax('intern_id', 0, maxInt);
    } catch (syncErr) {
      console.error('Numbering counter sync notice:', syncErr.message);
    }
  }

  async function getCounterForRule(rule, year = new Date().getFullYear()) {
    const periodYear = rule.reset_rule === 'continuous' ? 0 : Number(year);
    const counterKey = rule.reset_rule === 'continuous'
      ? `${rule.rule_key}:CONTINUOUS`
      : `${rule.rule_key}:${periodYear}`;
    const row = await get(`SELECT * FROM numbering_counters WHERE counter_key = ?`, [counterKey]);
    return { counterKey, periodYear, lastSeq: row ? row.last_seq : 0 };
  }

  async function previewNextNumberForRule(rule, year = new Date().getFullYear()) {
    const { lastSeq } = await getCounterForRule(rule, year);
    const nextSeq = Math.max(lastSeq + 1, Number(rule.starting_value) || 1);
    return {
      next_seq: nextSeq,
      last_seq: lastSeq,
      next_number: formatNumberWithRule(rule, nextSeq, year),
      example: formatNumberWithRule(rule, Number(rule.starting_value) || 1, year)
    };
  }

  async function listRulesWithPreviews(year = new Date().getFullYear()) {
    const rules = await all(`SELECT * FROM numbering_rules ORDER BY id ASC`);
    const enriched = [];
    for (const rule of rules) {
      const preview = await previewNextNumberForRule(rule, year);
      enriched.push({
        ...rule,
        example: preview.example,
        last_seq: preview.last_seq,
        next_seq: preview.next_seq,
        next_number_preview: preview.next_number
      });
    }
    return enriched;
  }

  async function generateNextNumber(ruleKey, options = {}) {
    const targetYear = options.year ? parseInt(options.year, 10) : new Date().getFullYear();

    return withLock(async () => {
      const rule = await get(`SELECT * FROM numbering_rules WHERE rule_key = ?`, [ruleKey]);
      if (!rule) {
        throw new Error(`Numbering rule "${ruleKey}" is not configured.`);
      }
      if (rule.status !== 'Active') {
        throw new Error(`Numbering rule "${rule.record_type}" is currently Inactive. Enable it in Admin Control before generating new numbers.`);
      }

      const periodYear = rule.reset_rule === 'continuous' ? 0 : targetYear;
      const counterKey = rule.reset_rule === 'continuous'
        ? `${rule.rule_key}:CONTINUOUS`
        : `${rule.rule_key}:${periodYear}`;
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

      await run('BEGIN IMMEDIATE');
      try {
        const row = await get(`SELECT last_seq FROM numbering_counters WHERE counter_key = ?`, [counterKey]);
        const startVal = Math.max(1, parseInt(rule.starting_value, 10) || 1);
        let nextSeq;

        if (!row) {
          nextSeq = startVal;
          await run(
            `INSERT INTO numbering_counters (counter_key, rule_key, period_year, last_seq, updated_at)
             VALUES (?, ?, ?, ?, ?)`,
            [counterKey, rule.rule_key, periodYear, nextSeq, now]
          );
        } else {
          // Never go backwards below last_seq; honor updated starting_value only if higher
          nextSeq = Math.max(row.last_seq + 1, startVal);
          await run(
            `UPDATE numbering_counters SET last_seq = ?, updated_at = ? WHERE counter_key = ?`,
            [nextSeq, now, counterKey]
          );
        }

        await run('COMMIT');
        const formatted = formatNumberWithRule(rule, nextSeq, targetYear);
        return {
          number: formatted,
          sequence: nextSeq,
          periodYear,
          year: targetYear,
          rule
        };
      } catch (err) {
        try { await run('ROLLBACK'); } catch (_) {}
        throw err;
      }
    });
  }

  return {
    DEFAULT_NUMBERING_RULES,
    buildFormatPattern,
    formatNumberWithRule,
    validateRuleConfig,
    initNumberingSchema,
    listRulesWithPreviews,
    previewNextNumberForRule,
    generateNextNumber
  };
}

module.exports = {
  DEFAULT_NUMBERING_RULES,
  buildFormatPattern,
  formatNumberWithRule,
  validateRuleConfig,
  createNumberingEngine
};
