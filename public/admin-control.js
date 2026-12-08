/**
 * AgriGuardian Private Limited — Admin Control Module Frontend Controller
 * Manages Company & Banking, Authorized Signatories, Document Templates & Versioning,
 * Operations SOP Manual, Configurable Numbering Rules, RBAC Roles & Permissions, and Audit Trail.
 */

(function () {
  const AdminState = {
    settings: null,
    signatories: [],
    documentTypes: [],
    templates: [],
    placeholders: [],
    currentTemplateKey: null,
    currentClauses: [],
    sops: [],
    sopAttachments: [],
    canManageSops: false,
    numberingRules: [],
    editingRuleOriginal: null,
    roles: [],
    modules: [],
    users: [],
    selectedRoleId: null,
    audits: [],
    lastFocusedTemplateField: null,
    bankRevealed: false,
    revealedAccountNumber: ''
  };

  const esc = (s) => (typeof window.escapeHTML === 'function'
    ? window.escapeHTML(s)
    : String(s || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])));

  // -------------------------------------------------------------------------
  // STATUS BANNER & NATIVE ACCESSIBLE <dialog> CONFIRMATION
  // -------------------------------------------------------------------------
  let statusTimer = null;
  function showAdminStatus(message, isError = false) {
    const banner = document.getElementById('admin-status-banner');
    const text = document.getElementById('admin-status-text');
    if (!banner || !text) {
      if (isError) alert(`Error: ${message}`);
      return;
    }
    text.textContent = (isError ? '⚠️ ' : '✅ ') + message;
    banner.classList.toggle('error', Boolean(isError));
    banner.classList.remove('hidden');
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => banner.classList.add('hidden'), isError ? 9000 : 6000);
  }

  function adminConfirm(title, message, confirmLabel = 'Confirm & Apply') {
    return new Promise((resolve) => {
      const dialog = document.getElementById('admin-confirm-dialog');
      if (!dialog || typeof dialog.showModal !== 'function') {
        resolve(window.confirm(`${title}\n\n${message}`));
        return;
      }
      document.getElementById('admin-confirm-title').textContent = title;
      document.getElementById('admin-confirm-message').textContent = message;
      document.getElementById('admin-confirm-ok-btn').textContent = confirmLabel;
      dialog.returnValue = '';

      const onClose = () => {
        const result = dialog.returnValue === 'confirm';
        dialog.returnValue = '';
        dialog.removeEventListener('close', onClose);
        resolve(result);
      };
      dialog.addEventListener('close', onClose);
      dialog.showModal();
    });
  }

  // -------------------------------------------------------------------------
  // RBAC PERMISSION HELPERS & FRONTEND NAVIGATION ENFORCEMENT
  // -------------------------------------------------------------------------
  function getPerms() {
    return window.State?.currentUser?.permissions || null;
  }

  function canDo(moduleKey, action = 'view') {
    const perms = getPerms();
    if (!perms) return true; // fallback until /api/auth/me resolves
    const mod = perms[moduleKey];
    if (!mod || !mod.scope || mod.scope === 'none') return false;
    return Boolean(mod[action]);
  }

  async function syncPermissionsAndUI() {
    if (!window.State?.authToken) return;
    try {
      const me = await window.API.get('/api/auth/me');
      if (me && me.ok && me.user) {
        window.State.currentUser = me.user;
        window.State.currentRole = me.user.role;
        window.State.currentUserName = me.user.name;
        localStorage.setItem('ag_user', JSON.stringify(me.user));
      }
    } catch (_) {}

    const user = window.State.currentUser;
    if (!user) return;

    const pill = document.getElementById('admin-role-pill');
    if (pill) pill.textContent = `ROLE: ${String(user.role || 'USER').toUpperCase()}`;

    // Gate sidebar navigation items according to RBAC permissions
    const isStaffOnly = user.role === 'Staff';
    const navRules = {
      'work-updates': canDo('daily_work_updates', 'view'),
      hr: canDo('employee_management', 'view') && !isStaffOnly,
      customers: canDo('quotations_invoices', 'view'),
      vendors: canDo('quotations_invoices', 'view'),
      sales: canDo('quotations_invoices', 'view'),
      documents: canDo('hr_documents', 'view') || canDo('quotations_invoices', 'view'),
      approvals: canDo('quotations_invoices', 'approve') || canDo('hr_documents', 'approve'),
      emails: canDo('hr_documents', 'send') || canDo('quotations_invoices', 'send') || user.role === 'Admin' || user.role === 'Director',
      reports: canDo('quotations_invoices', 'view') || user.role === 'Director' || user.role === 'Admin',
      settings: canDo('company_settings', 'view') || canDo('template_management', 'view') ||
        canDo('sop_manual', 'view') || canDo('numbering_rules', 'view') ||
        canDo('roles_permissions', 'view') || canDo('audit_trail', 'view')
    };

    Object.entries(navRules).forEach(([navKey, allowed]) => {
      const btn = document.querySelector(`[data-nav="${navKey}"]`);
      if (btn) btn.style.display = allowed ? '' : 'none';
    });

    // Gate the 7 Admin Control sub-tabs
    const tabPerms = {
      admin: canDo('company_settings', 'view'),
      signatories: canDo('company_settings', 'view'),
      templates: canDo('template_management', 'view'),
      sop: canDo('sop_manual', 'view'),
      numbering: canDo('numbering_rules', 'view'),
      roles: canDo('roles_permissions', 'view'),
      audit: canDo('audit_trail', 'view')
    };

    let activeVisible = false;
    let firstVisibleTab = null;
    document.querySelectorAll('[data-settingstab]').forEach(btn => {
      const key = btn.dataset.settingstab;
      const allowed = Boolean(tabPerms[key]);
      btn.style.display = allowed ? '' : 'none';
      if (allowed && !firstVisibleTab) firstVisibleTab = btn;
      if (allowed && btn.classList.contains('active')) activeVisible = true;
    });

    if (!activeVisible && firstVisibleTab) {
      activateAdminTab(firstVisibleTab.dataset.settingstab, false);
    }

    // Preload live company & signatory context for document generation across the portal
    await refreshGlobalDocumentContext();
  }

  async function refreshGlobalDocumentContext() {
    if (!window.State?.authToken) return;
    const res = await window.API.get('/api/settings/document-context?kind=financial');
    if (res && res.ok) {
      window.State.companySettings = res.company;
      window.State.signatories = res.signatories || [];
      window.State.templates = res.templates || [];
      applyBrandAcrossPortal(res.company);
      refreshDraftSignatoryDropdown();
    }
  }

  function applyBrandAcrossPortal(company) {
    if (!company) return;
    if (company.company_logo) {
      document.querySelectorAll('.brand-logo, .login-crest').forEach(img => {
        img.src = company.company_logo;
      });
    }
    const brandH1 = document.querySelector('.brand-title h1');
    if (brandH1 && company.company_name) {
      brandH1.textContent = company.company_name.replace(/\s+Private\s+Limited$/i, '');
    }
    const tagline = document.querySelector('.brand-title .tagline');
    if (tagline && company.brand_tagline) {
      tagline.textContent = company.brand_tagline.split('—')[0].trim();
    }
  }

  function refreshDraftSignatoryDropdown(docTypeName = null) {
    const sel = document.getElementById('draft-signatory');
    if (!sel) return;
    const sigs = (window.State?.signatories || []).filter(s => s.status === 'Active');
    if (sigs.length === 0) return;

    const typeLower = String(docTypeName || document.getElementById('draft-doc-type')?.value || '').toLowerCase();
    let docKey = 'employee_offer';
    if (typeLower.includes('cert') || typeLower.includes('completion')) docKey = 'internship_completion';
    else if (typeLower.includes('intern')) docKey = 'internship_offer';
    else if (typeLower.includes('experience') || typeLower.includes('relieving')) docKey = 'experience_certificate';

    const eligible = sigs.filter(s => !s.authorized_docs?.length || s.authorized_docs.includes(docKey));
    const list = eligible.length > 0 ? eligible : sigs;
    const defaultSig = list.find(s => (s.default_for_docs || []).includes(docKey)) || list[0];

    let html = list.map(s => {
      const val = `${s.full_name}|${s.designation}|${s.signature_asset}|${s.id}`;
      const isDef = defaultSig && s.id === defaultSig.id;
      return `<option value="${esc(val)}" ${isDef ? 'selected' : ''}>${esc(s.full_name)} (${esc(s.designation)})${isDef ? ' ★ Default' : ''}</option>`;
    }).join('');

    if (list.length >= 2) {
      const s1 = list[0];
      const s2 = list[1];
      html += `<option value="DUAL|DUAL|${esc(s1.signature_asset)}|${s1.id}" ${docKey === 'internship_completion' ? 'selected' : ''}>Dual Directors (${esc(s1.full_name)} &amp; ${esc(s2.full_name)})</option>`;
    }
    sel.innerHTML = html;

    // Also update quotation signatory dropdown if present
    const qSel = document.getElementById('quote-signatory');
    if (qSel) {
      const qEligible = sigs.filter(s => !s.authorized_docs?.length || s.authorized_docs.includes('school_quotation') || s.authorized_docs.includes('farmer_quotation'));
      const qList = qEligible.length > 0 ? qEligible : sigs;
      qSel.innerHTML = qList.map(s => `<option value="${esc(s.full_name)}">${esc(s.full_name)} (${esc(s.designation)})</option>`).join('');
    }
  }

  // -------------------------------------------------------------------------
  // TAB SWITCHING
  // -------------------------------------------------------------------------
  function activateAdminTab(tabKey, fetchNow = true) {
    document.querySelectorAll('[data-settingstab]').forEach(t => {
      const isTarget = t.dataset.settingstab === tabKey;
      t.classList.toggle('active', isTarget);
      t.setAttribute('aria-selected', isTarget ? 'true' : 'false');
    });

    const panels = ['admin', 'signatories', 'templates', 'sop', 'numbering', 'roles', 'audit'];
    panels.forEach(p => {
      const el = document.getElementById(`settings-view-${p}`);
      if (el) el.style.display = p === tabKey ? 'block' : 'none';
    });

    if (fetchNow) {
      if (tabKey === 'admin') loadCompanyAndBanking();
      if (tabKey === 'signatories') loadSignatories();
      if (tabKey === 'templates') loadTemplates();
      if (tabKey === 'sop') loadSOPs();
      if (tabKey === 'numbering') loadNumberingRules();
      if (tabKey === 'roles') loadRolesAndUsers();
      if (tabKey === 'audit') loadAdminAuditLogs();
    }
  }

  async function loadAdminControlSection() {
    await syncPermissionsAndUI();
    const activeTab = document.querySelector('[data-settingstab].active');
    const key = (activeTab && activeTab.style.display !== 'none')
      ? activeTab.dataset.settingstab
      : (document.querySelector('[data-settingstab]:not([style*="display: none"])')?.dataset.settingstab || 'sop');
    activateAdminTab(key, true);
  }

  // -------------------------------------------------------------------------
  // 1. COMPANY & BANKING DETAILS
  // -------------------------------------------------------------------------
  async function loadCompanyAndBanking() {
    if (!canDo('company_settings', 'view')) return;
    const settings = await window.API.get('/api/settings');
    if (!settings) {
      showAdminStatus('Unable to load company settings. Check your access permissions.', true);
      return;
    }
    AdminState.settings = settings;
    AdminState.bankRevealed = false;
    AdminState.revealedAccountNumber = '';

    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
    setVal('set-company-name', settings.company_name);
    setVal('set-brand-tagline', settings.brand_tagline);
    setVal('set-corp-reg', settings.corporate_reg_no || settings.cin);
    setVal('set-udyam-reg', settings.cin || settings.udyam_reg);
    setVal('set-gstin', settings.gstin);
    setVal('set-pan', settings.pan);
    setVal('set-other-reg', settings.other_reg_details);
    setVal('set-website', settings.website);
    setVal('set-reg-office', settings.registered_office);
    setVal('set-primary-email', settings.primary_email);
    setVal('set-primary-phone', settings.primary_phone);
    setVal('set-auth-contact-name', settings.authorized_contact_name);
    setVal('set-auth-contact-phone', settings.authorized_contact_phone);
    setVal('set-auth-contact-email', settings.authorized_contact_email);
    setVal('set-company-logo', settings.company_logo || 'logo-shield.png');

    const logoPreview = document.getElementById('set-company-logo-preview');
    if (logoPreview) logoPreview.src = settings.company_logo || 'logo-shield.png';

    setVal('set-bank-name', settings.bank_name);
    setVal('set-bank-holder', settings.bank_account_holder || settings.company_name);
    setVal('set-bank-acc', settings.bank_acc_masked || '');
    setVal('set-bank-ifsc', settings.bank_ifsc);
    setVal('set-bank-branch', settings.bank_branch);
    setVal('set-bank-type', settings.bank_account_type || 'Current Account');
    setVal('set-bank-upi', settings.bank_upi_id);

    const revealBtn = document.getElementById('btn-reveal-bank-acc');
    if (revealBtn) {
      revealBtn.textContent = '👁️ Reveal';
      revealBtn.setAttribute('aria-pressed', 'false');
      revealBtn.style.display = settings.can_reveal_banking ? '' : 'none';
    }

    // Lock inputs if user has read-only access (e.g. Director)
    const canEdit = Boolean(settings.can_edit_company);
    document.querySelectorAll('#form-edit-admin-settings input, #form-edit-admin-settings textarea, #form-edit-admin-settings select').forEach(el => {
      el.disabled = !canEdit;
    });
    const actionsBar = document.getElementById('admin-company-actions');
    if (actionsBar) actionsBar.style.display = canEdit ? 'flex' : 'none';
  }

  async function toggleRevealBankAccount() {
    const input = document.getElementById('set-bank-acc');
    const btn = document.getElementById('btn-reveal-bank-acc');
    if (!input || !btn) return;

    if (AdminState.bankRevealed) {
      AdminState.bankRevealed = false;
      input.value = AdminState.settings?.bank_acc_masked || '';
      btn.textContent = '👁️ Reveal';
      btn.setAttribute('aria-pressed', 'false');
      return;
    }

    const res = await window.API.get('/api/settings/banking/reveal');
    if (res && res.ok) {
      AdminState.bankRevealed = true;
      AdminState.revealedAccountNumber = res.bank_acc;
      input.value = res.bank_acc;
      btn.textContent = '🙈 Mask';
      btn.setAttribute('aria-pressed', 'true');
      showAdminStatus('Bank account number revealed (this view has been recorded in the Audit Trail).');
    } else {
      showAdminStatus(res?.error || 'You are not authorized to reveal banking credentials.', true);
    }
  }

  // -------------------------------------------------------------------------
  // 2. AUTHORIZED SIGNATORIES
  // -------------------------------------------------------------------------
  async function loadSignatories() {
    const res = await window.API.get('/api/admin/signatories');
    if (!res || !res.ok) return;
    AdminState.signatories = res.signatories || [];
    AdminState.documentTypes = res.document_types || [];

    const addBtn = document.getElementById('btn-add-signatory');
    if (addBtn) addBtn.style.display = res.can_manage ? '' : 'none';

    const grid = document.getElementById('admin-signatories-grid');
    if (!grid) return;

    const labelMap = Object.fromEntries(AdminState.documentTypes.map(d => [d.key, d.label]));

    grid.innerHTML = AdminState.signatories.map(sig => `
      <div class="signature-card" style="opacity:${sig.status === 'Active' ? '1' : '0.68'}; text-align:left; align-items:stretch;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; margin-bottom:0.5rem;">
          <span class="status-badge ${sig.status === 'Active' ? 'active' : 'draft'}">${esc(sig.status)}</span>
          <span class="code-pill" style="font-size:0.68rem;">${sig.signature_type === 'digital_certificate_provider' ? 'External DSC' : 'Genuine Asset'}</span>
        </div>
        <div class="signature-preview-box" style="margin-bottom:0.65rem;">
          <img src="${esc(sig.signature_asset)}" alt="Genuine signature of ${esc(sig.full_name)}">
        </div>
        <b style="font-size:0.98rem; color:var(--text-main);">${esc(sig.full_name)}</b>
        <span style="font-size:0.78rem; color:var(--primary); font-weight:700;">${esc(sig.designation)}</span>
        <span style="font-size:0.74rem; color:var(--text-muted); margin-bottom:0.5rem;">${esc(sig.department)}</span>
        <div style="font-size:0.72rem; margin-bottom:0.35rem;">
          <strong>Authorized For:</strong><br>
          ${(sig.authorized_docs || []).map(k => `<span class="code-pill" style="font-size:0.66rem; margin:2px 2px 0 0; display:inline-block;">${esc(labelMap[k] || k)}</span>`).join('') || '<span style="color:var(--text-muted);">None</span>'}
        </div>
        <div style="font-size:0.72rem; margin-bottom:0.75rem;">
          <strong>Default Signatory For:</strong><br>
          ${(sig.default_for_docs || []).map(k => `<span class="nav-badge gold" style="font-size:0.64rem; margin:2px 2px 0 0; display:inline-block;">★ ${esc(labelMap[k] || k)}</span>`).join('') || '<span style="color:var(--text-muted);">Not set as default</span>'}
        </div>
        ${res.can_manage ? `
          <div style="display:flex; gap:0.4rem; margin-top:auto; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="AdminControl.openSignatoryModal(${sig.id})">✏️ Edit / Replace Asset</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="AdminControl.toggleSignatoryStatus(${sig.id})">${sig.status === 'Active' ? 'Deactivate' : 'Activate'}</button>
          </div>
        ` : ''}
      </div>
    `).join('');
  }

  function openSignatoryModal(sigId = null) {
    const sig = sigId ? AdminState.signatories.find(s => s.id === Number(sigId)) : null;
    document.getElementById('sig-modal-title').textContent = sig ? `Edit Signatory — ${sig.full_name}` : 'Add Authorized Signatory';
    document.getElementById('sig-id').value = sig ? sig.id : '';
    document.getElementById('sig-full-name').value = sig ? sig.full_name : '';
    document.getElementById('sig-designation').value = sig ? sig.designation : '';
    document.getElementById('sig-department').value = sig ? sig.department : 'Executive Management';
    document.getElementById('sig-status').value = sig ? sig.status : 'Active';
    document.getElementById('sig-type').value = sig ? sig.signature_type : 'handwritten_asset';
    document.getElementById('sig-asset-value').value = sig ? sig.signature_asset : '';
    document.getElementById('sig-asset-preview').src = sig ? sig.signature_asset : 'sig-saivignesh.png';
    document.getElementById('sig-file-input').value = '';

    const authDocs = sig ? (sig.authorized_docs || []) : ['employee_offer', 'internship_offer'];
    const defDocs = sig ? (sig.default_for_docs || []) : [];

    document.getElementById('sig-authorized-docs-box').innerHTML = AdminState.documentTypes.map(d => `
      <label class="checkbox-pill-label">
        <input type="checkbox" name="sig_auth_doc" value="${esc(d.key)}" ${authDocs.includes(d.key) ? 'checked' : ''}>
        <span>${esc(d.label)}</span>
      </label>
    `).join('');

    document.getElementById('sig-default-docs-box').innerHTML = AdminState.documentTypes.map(d => `
      <label class="checkbox-pill-label">
        <input type="checkbox" name="sig_def_doc" value="${esc(d.key)}" ${defDocs.includes(d.key) ? 'checked' : ''}>
        <span>★ ${esc(d.label)}</span>
      </label>
    `).join('');

    window.openModal('modal-admin-signatory');
  }

  async function toggleSignatoryStatus(sigId) {
    const sig = AdminState.signatories.find(s => s.id === Number(sigId));
    if (!sig) return;
    const nextStatus = sig.status === 'Active' ? 'Inactive' : 'Active';
    const ok = await adminConfirm(
      `${nextStatus === 'Inactive' ? 'Deactivate' : 'Activate'} Signatory?`,
      `Change ${sig.full_name} (${sig.designation}) status to ${nextStatus}?\nThis action will be recorded in the Audit Trail.`
    );
    if (!ok) return;
    const res = await window.API.put(`/api/admin/signatories/${sig.id}`, { status: nextStatus });
    if (res && res.ok) {
      showAdminStatus(`${sig.full_name} marked ${nextStatus}.`);
      await loadSignatories();
      await refreshGlobalDocumentContext();
    } else {
      showAdminStatus(res?.error || 'Failed to update signatory status.', true);
    }
  }

  // -------------------------------------------------------------------------
  // 3. DOCUMENT TEMPLATES & CLAUSES EDITOR
  // -------------------------------------------------------------------------
  async function loadTemplates() {
    if (!canDo('template_management', 'view')) return;
    const res = await window.API.get('/api/admin/templates');
    if (!res || !res.ok) return;

    AdminState.templates = res.templates || [];
    AdminState.placeholders = res.placeholders || [];

    // Populate signatory options for template default signatory
    if (AdminState.signatories.length === 0) {
      const sigRes = await window.API.get('/api/admin/signatories');
      if (sigRes && sigRes.ok) AdminState.signatories = sigRes.signatories || [];
    }
    const sigSel = document.getElementById('tpl-default-signatory');
    if (sigSel) {
      sigSel.innerHTML = AdminState.signatories.map(s =>
        `<option value="${s.id}">${esc(s.full_name)} (${esc(s.designation)})${s.status !== 'Active' ? ' [Inactive]' : ''}</option>`
      ).join('');
    }

    // Render placeholder chips
    const palette = document.getElementById('tpl-placeholder-palette');
    if (palette) {
      palette.innerHTML = AdminState.placeholders.map(p =>
        `<button type="button" class="placeholder-chip" data-placeholder="${esc(p.key)}" title="${esc(p.group)}: ${esc(p.label)}">${esc(p.key)}</button>`
      ).join('');
      palette.querySelectorAll('.placeholder-chip').forEach(btn => {
        btn.addEventListener('click', () => insertPlaceholderIntoFocusedField(btn.dataset.placeholder));
      });
    }

    const selector = document.getElementById('tpl-selector');
    if (selector) {
      const keepKey = AdminState.currentTemplateKey && AdminState.templates.some(t => t.template_key === AdminState.currentTemplateKey)
        ? AdminState.currentTemplateKey
        : (AdminState.templates[0]?.template_key || null);
      selector.innerHTML = AdminState.templates.map(t =>
        `<option value="${esc(t.template_key)}" ${t.template_key === keepKey ? 'selected' : ''}>${esc(t.name)} (${esc(t.category)} — v${t.version})</option>`
      ).join('');
      if (keepKey) selectTemplateForEditing(keepKey);
    }
  }

  function insertPlaceholderIntoFocusedField(token) {
    const field = AdminState.lastFocusedTemplateField || document.getElementById('tpl-body');
    if (!field) return;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? field.value.length;
    field.value = field.value.slice(0, start) + token + field.value.slice(end);
    field.focus();
    field.setSelectionRange(start + token.length, start + token.length);
  }

  function selectTemplateForEditing(templateKey) {
    const tpl = AdminState.templates.find(t => t.template_key === templateKey);
    if (!tpl) return;
    AdminState.currentTemplateKey = templateKey;
    AdminState.currentClauses = (tpl.clauses || []).map(c => ({ title: c.title || '', content: c.content || '' }));

    document.getElementById('tpl-version-badge').textContent = `v${tpl.version}`;
    document.getElementById('tpl-category-badge').textContent = tpl.show_banking ? `${tpl.category} • Banking Enabled` : `${tpl.category} • Non-Financial`;
    document.getElementById('tpl-header-text').value = tpl.header_text || '';
    document.getElementById('tpl-footer-text').value = tpl.footer_text || '';
    document.getElementById('tpl-sig-position').value = tpl.signature_position || 'left';
    document.getElementById('tpl-default-signatory').value = tpl.default_signatory_id || (AdminState.signatories[0]?.id || '');
    document.getElementById('tpl-show-logo').checked = Boolean(tpl.show_logo);
    document.getElementById('tpl-intro').value = tpl.intro_paragraph || '';
    document.getElementById('tpl-body').value = tpl.body_content || '';
    document.getElementById('tpl-terms').value = tpl.terms_and_conditions || '';
    document.getElementById('tpl-closing').value = tpl.closing_paragraph || '';
    document.getElementById('tpl-change-note').value = '';
    document.getElementById('tpl-validation-alert')?.classList.add('hidden');

    renderClausesEditor(tpl.can_edit);

    const editable = Boolean(tpl.can_edit);
    document.querySelectorAll('#form-edit-doc-templates input, #form-edit-doc-templates textarea, #form-edit-doc-templates select').forEach(el => {
      el.disabled = !editable;
    });
    const saveBtn = document.getElementById('btn-save-template');
    if (saveBtn) saveBtn.style.display = editable ? '' : 'none';
    const addClauseBtn = document.getElementById('btn-add-tpl-clause');
    if (addClauseBtn) addClauseBtn.style.display = editable ? '' : 'none';

    loadTemplateVersions(templateKey);
  }

  function renderClausesEditor(canEdit = true) {
    const list = document.getElementById('tpl-clauses-list');
    if (!list) return;
    if (AdminState.currentClauses.length === 0) {
      list.innerHTML = '<div style="font-size:0.82rem; color:var(--text-muted); padding:0.5rem;">No clauses configured. Click "+ Add Clause" to insert one.</div>';
      return;
    }
    list.innerHTML = AdminState.currentClauses.map((c, idx) => `
      <div class="clause-item-card" data-clause-index="${idx}">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; margin-bottom:0.5rem;">
          <input type="text" class="form-input tpl-editable-field clause-title-input" value="${esc(c.title)}" placeholder="Clause Heading (e.g. 1. Probation & Confirmation)" ${canEdit ? '' : 'disabled'}>
          ${canEdit ? `<button type="button" class="btn btn-secondary btn-xs" onclick="AdminControl.removeClause(${idx})" title="Remove clause">🗑️ Remove</button>` : ''}
        </div>
        <textarea class="form-textarea tpl-editable-field clause-content-input" rows="2" placeholder="Clause body text (supports {{placeholders}})..." ${canEdit ? '' : 'disabled'}>${esc(c.content)}</textarea>
      </div>
    `).join('');

    list.querySelectorAll('.clause-title-input').forEach((inp, idx) => {
      inp.addEventListener('input', () => { AdminState.currentClauses[idx].title = inp.value; });
      inp.addEventListener('focus', () => { AdminState.lastFocusedTemplateField = inp; });
    });
    list.querySelectorAll('.clause-content-input').forEach((ta, idx) => {
      ta.addEventListener('input', () => { AdminState.currentClauses[idx].content = ta.value; });
      ta.addEventListener('focus', () => { AdminState.lastFocusedTemplateField = ta; });
    });
  }

  function collectCurrentTemplateForm() {
    const tpl = AdminState.templates.find(t => t.template_key === AdminState.currentTemplateKey);
    return {
      template_key: AdminState.currentTemplateKey,
      name: tpl?.name || 'Document Template',
      show_banking: Boolean(tpl?.show_banking),
      header_text: document.getElementById('tpl-header-text').value,
      footer_text: document.getElementById('tpl-footer-text').value,
      signature_position: document.getElementById('tpl-sig-position').value,
      default_signatory_id: parseInt(document.getElementById('tpl-default-signatory').value, 10) || null,
      show_logo: document.getElementById('tpl-show-logo').checked,
      intro_paragraph: document.getElementById('tpl-intro').value,
      body_content: document.getElementById('tpl-body').value,
      clauses: AdminState.currentClauses.map(c => ({ title: c.title, content: c.content })),
      terms_and_conditions: document.getElementById('tpl-terms').value,
      closing_paragraph: document.getElementById('tpl-closing').value,
      change_note: document.getElementById('tpl-change-note').value
    };
  }

  function validateClientPlaceholders(data, showSuccess = false) {
    const allowedSet = new Set(AdminState.placeholders.map(p => p.key));
    const fields = [
      data.header_text, data.intro_paragraph, data.body_content,
      data.terms_and_conditions, data.closing_paragraph, data.footer_text,
      ...(data.clauses || []).flatMap(c => [c.title, c.content])
    ].join('\n');

    const invalid = [];
    const found = [];
    const stripped = fields.replace(/\{\{[^{}]*\}\}/g, '');
    if (stripped.includes('{{') || stripped.includes('}}')) {
      invalid.push('Unclosed or malformed {{ }} braces detected');
    }
    const re = /\{\{([^}]+)\}\}/g;
    let m;
    while ((m = re.exec(fields)) !== null) {
      const tok = `{{${m[1].trim()}}}`;
      found.push(tok);
      if (!allowedSet.has(tok)) invalid.push(tok);
      if (!data.show_banking && tok.startsWith('{{bank_')) {
        invalid.push(`${tok} (banking placeholders restricted to financial documents)`);
      }
    }

    const alertEl = document.getElementById('tpl-validation-alert');
    if (alertEl) {
      if (invalid.length > 0) {
        alertEl.textContent = `❌ Invalid placeholders: ${[...new Set(invalid)].join(', ')}`;
        alertEl.classList.remove('hidden', 'ok');
      } else if (showSuccess) {
        alertEl.textContent = `✅ All ${[...new Set(found)].length} dynamic placeholders validated cleanly!`;
        alertEl.classList.remove('hidden');
        alertEl.classList.add('ok');
      } else {
        alertEl.classList.add('hidden');
      }
    }
    return invalid.length === 0;
  }

  async function loadTemplateVersions(templateKey) {
    const res = await window.API.get(`/api/admin/templates/${templateKey}/versions`);
    const tbody = document.getElementById('tpl-versions-list');
    if (!tbody || !res || !res.ok) return;
    const tpl = AdminState.templates.find(t => t.template_key === templateKey);
    const canEdit = Boolean(tpl?.can_edit);

    tbody.innerHTML = (res.versions || []).map(v => `
      <tr>
        <td><span class="code-pill">v${v.version}</span></td>
        <td style="font-family:var(--font-mono); font-size:0.75rem;">${esc(v.saved_at)}</td>
        <td>${esc(v.saved_by || 'System')}</td>
        <td>${esc(v.change_note || '-')}</td>
        <td>
          ${canEdit ? `<button type="button" class="btn btn-secondary btn-xs" onclick="AdminControl.restoreTemplateVersion('${esc(templateKey)}', ${v.version})">↺ Restore v${v.version}</button>` : '<span style="color:var(--text-muted); font-size:0.75rem;">Read-only</span>'}
        </td>
      </tr>
    `).join('');
  }

  async function restoreTemplateVersion(templateKey, version) {
    const ok = await adminConfirm(
      `Restore Template Version v${version}?`,
      `This creates a new active template version matching v${version} for FUTURE documents only. Previously issued documents will remain untouched.`
    );
    if (!ok) return;
    const res = await window.API.post(`/api/admin/templates/${templateKey}/restore/${version}`, {});
    if (res && res.ok) {
      showAdminStatus(res.message);
      await loadTemplates();
      await refreshGlobalDocumentContext();
    } else {
      showAdminStatus(res?.error || 'Failed to restore template version.', true);
    }
  }

  function previewCurrentTemplate() {
    const data = collectCurrentTemplateForm();
    if (!validateClientPlaceholders(data, false)) {
      showAdminStatus('Fix invalid placeholders before previewing.', true);
      return;
    }
    const company = window.State.companySettings || AdminState.settings || {};
    const sig = AdminState.signatories.find(s => s.id === data.default_signatory_id) || AdminState.signatories[0] || {
      full_name: 'SAIVIGNESH R V', designation: 'Founder & CEO', signature_asset: 'sig-saivignesh.png'
    };
    const sampleVars = {
      company_name: company.company_name || 'AgriGuardian Private Limited',
      company_tagline: company.brand_tagline || "A Farmer's Product",
      company_address: company.registered_office || 'Sriperumbudur, Tamil Nadu',
      company_cin: company.cin || 'U01639TN2026PTC194498',
      company_gstin: company.gstin || '33AABCA1234F1Z5',
      company_pan: company.pan || 'AABCA1234F',
      company_email: company.primary_email || 'agriguardians@gmail.com',
      company_phone: company.primary_phone || '+91 8072078836',
      company_website: company.website || 'https://agriguardian.in',
      employee_name: 'Aarthi R',
      employee_id: 'AG-EMP-2026-0011',
      designation: 'Machine Learning Specialist',
      department: 'Technical',
      joining_date: '2026-10-01',
      compensation: '₹4,20,000 per annum',
      internship_start_date: '2026-06-01',
      internship_end_date: '2026-08-31',
      intern_college: 'Panimalar Engineering College, Chennai',
      mentor_name: 'Jas Annuncia M',
      client_name: 'Shree A.G. Jain Higher Secondary School',
      client_address: 'Sowcarpet, Chennai - 600001, Tamil Nadu',
      quotation_number: data.template_key === 'farmer_quotation' ? 'AG-QUO-2026-0001' : 'QTN-2026-SCH01',
      invoice_number: 'AG-INV-2026-0001',
      receipt_number: 'AG-RCP-2026-0001',
      invoice_amount: '₹78,400',
      amount_paid: '₹31,360',
      balance_due: '₹47,040',
      issue_date: new Date().toISOString().substring(0, 10),
      valid_until: new Date(Date.now() + 30 * 86400000).toISOString().substring(0, 10),
      document_number: 'AG-PREVIEW-2026-0001',
      authorized_signatory_name: sig.full_name,
      authorized_signatory_designation: sig.designation,
      bank_name: data.show_banking ? (company.bank_name || 'Union Bank of India') : '',
      bank_account_holder: data.show_banking ? (company.bank_account_holder || company.company_name || '') : '',
      bank_account_number: data.show_banking ? (company.bank_acc || company.bank_acc_masked || '••••••••0136') : '',
      bank_ifsc: data.show_banking ? (company.bank_ifsc || 'UBIN0912786') : '',
      bank_branch: data.show_banking ? (company.bank_branch || 'Chennai Perambur Branch') : '',
      bank_upi_id: data.show_banking ? (company.bank_upi_id || '') : ''
    };

    const html = renderTemplatePreviewSheet(data, sampleVars, company, sig);
    const modalTitle = document.getElementById('doc-viewer-modal-title');
    const container = document.getElementById('doc-preview-container');
    if (modalTitle) modalTitle.textContent = `Template Live Preview — ${data.name}`;
    if (container) container.innerHTML = html;
    window.openModal('modal-doc-viewer');
  }

  function interpolatePlaceholders(text, vars) {
    return String(text || '').replace(/\{\{([^}]+)\}\}/g, (_, k) => {
      const key = k.trim();
      return vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : '';
    });
  }

  function renderTemplatePreviewSheet(tpl, vars, company, sig) {
    const logoSrc = company.company_logo || 'logo-shield.png';
    const headerLine = interpolatePlaceholders(tpl.header_text, vars);
    const intro = interpolatePlaceholders(tpl.intro_paragraph, vars);
    const body = interpolatePlaceholders(tpl.body_content, vars);
    const terms = interpolatePlaceholders(tpl.terms_and_conditions, vars);
    const closing = interpolatePlaceholders(tpl.closing_paragraph, vars);
    const footer = interpolatePlaceholders(tpl.footer_text, vars);
    const clausesHtml = (tpl.clauses || []).map(c => `
      <div class="doc-clause-title" style="margin-top:10px; font-weight:700; color:#0d5c3a;">${esc(interpolatePlaceholders(c.title, vars))}</div>
      <p style="margin:4px 0 8px 0;">${esc(interpolatePlaceholders(c.content, vars)).replace(/\n/g, '<br>')}</p>
    `).join('');

    const isDual = tpl.signature_position === 'dual';
    const sig2 = AdminState.signatories.find(s => s.id !== sig.id && s.status === 'Active') || null;
    const sigAlign = tpl.signature_position === 'right' ? 'justify-content:flex-end;' : 'justify-content:space-between;';

    return `
      <div class="a4-document-sheet">
        <div class="doc-letterhead-top">
          <div class="doc-letterhead-left">
            ${tpl.show_logo ? `<img src="${esc(logoSrc)}" class="logo" alt="Company Logo">` : ''}
            <div>
              <h2>${esc(vars.company_name)}</h2>
              <span class="cin">${esc(headerLine)}</span>
            </div>
          </div>
          <div class="doc-letterhead-right">
            <b>REGISTERED OFFICE:</b><br>
            ${esc(vars.company_address)}<br>
            📞 ${esc(vars.company_phone)} | ✉️ ${esc(vars.company_email)}
          </div>
        </div>

        <div class="doc-subject-bar" style="text-align:center; margin-top:12px;">
          ${esc(tpl.name).toUpperCase()} (TEMPLATE PREVIEW)
        </div>

        <div class="letter-body" style="font-size:9.6pt; line-height:1.65; margin-top:14px;">
          <p>${esc(intro).replace(/\n/g, '<br>')}</p>
          <p>${esc(body).replace(/\n/g, '<br>')}</p>
          ${clausesHtml}
          ${terms ? `<div style="margin-top:12px; padding:10px; background:#f8fafc; border-left:3px solid #0d5c3a; font-size:8.6pt;"><b>Terms &amp; Conditions:</b><br>${esc(terms).replace(/\n/g, '<br>')}</div>` : ''}
          ${closing ? `<p style="margin-top:12px;">${esc(closing).replace(/\n/g, '<br>')}</p>` : ''}
        </div>

        <div class="doc-signatures-wrap" style="margin-top:36px; ${sigAlign}">
          <div class="doc-sig-block">
            <span style="font-size:7.5pt; color:#64748b;">AUTHORIZED SIGNATORY:</span>
            <img src="${esc(sig.signature_asset)}" class="sig-img" alt="Signature of ${esc(sig.full_name)}">
            <b>${esc(sig.full_name)}</b>
            <span style="font-size:7.5pt; color:#64748b;">${esc(sig.designation)}</span>
          </div>
          <div style="text-align:center;">
            <img src="logo-seal.png" style="height:70px;" alt="Corporate Seal">
          </div>
          ${isDual && sig2 ? `
            <div class="doc-sig-block right">
              <span style="font-size:7.5pt; color:#64748b;">CO-AUTHORIZED SIGNATORY:</span>
              <img src="${esc(sig2.signature_asset)}" class="sig-img" alt="Signature of ${esc(sig2.full_name)}">
              <b>${esc(sig2.full_name)}</b>
              <span style="font-size:7.5pt; color:#64748b;">${esc(sig2.designation)}</span>
            </div>
          ` : ''}
        </div>

        <div style="margin-top:26px; padding-top:8px; border-top:1px solid #cbd5e1; font-size:7.6pt; color:#475569; text-align:center;">
          ${esc(footer)}
        </div>
      </div>
    `;
  }

  // -------------------------------------------------------------------------
  // 4. OPERATIONS SOP MANUAL
  // -------------------------------------------------------------------------
  async function loadSOPs() {
    if (!canDo('sop_manual', 'view')) return;
    const q = document.getElementById('sop-search-input')?.value || '';
    const cat = document.getElementById('sop-filter-category')?.value || '';
    const status = document.getElementById('sop-filter-status')?.value || '';
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (cat) params.set('category', cat);
    if (status) params.set('status', status);

    const res = await window.API.get(`/api/sops?${params.toString()}`);
    if (!res || !res.ok) return;
    AdminState.sops = res.sops || [];
    AdminState.canManageSops = Boolean(res.can_manage);

    const createBtn = document.getElementById('btn-create-sop');
    if (createBtn) createBtn.style.display = AdminState.canManageSops ? '' : 'none';

    const tbody = document.getElementById('admin-sop-list');
    if (!tbody) return;

    if (AdminState.sops.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:1.5rem; color:var(--text-muted);">No Operations SOPs match your filters.</td></tr>';
      return;
    }

    tbody.innerHTML = AdminState.sops.map(s => `
      <tr>
        <td><span class="code-pill">${esc(s.sop_code)}</span></td>
        <td><b>${esc(s.title)}</b><br><small style="color:var(--text-muted);">${esc(s.category)}</small></td>
        <td>${esc(s.department)}</td>
        <td>${esc(s.owner)}</td>
        <td style="font-size:0.78rem;"><b>Rev ${esc(s.revision_no)}</b><br><small style="color:var(--text-muted);">${esc(s.effective_date)}</small></td>
        <td><span class="status-badge ${s.status === 'Published' ? 'active' : (s.status === 'Archived' ? 'rejected' : 'draft')}">${esc(s.status)}</span></td>
        <td>
          <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-xs" onclick="AdminControl.openSopReader(${s.id})">📖 Read / Versions</button>
            ${AdminState.canManageSops ? `
              <button type="button" class="btn btn-secondary btn-xs" onclick="AdminControl.openSopEditor(${s.id})">✏️ Edit</button>
              <button type="button" class="btn btn-secondary btn-xs" onclick="AdminControl.toggleSopArchive(${s.id})">${s.status === 'Archived' ? 'Publish' : 'Archive'}</button>
            ` : ''}
          </div>
        </td>
      </tr>
    `).join('');
  }

  function openSopEditor(sopId = null) {
    const sop = sopId ? AdminState.sops.find(x => x.id === Number(sopId)) : null;
    document.getElementById('sop-modal-title').textContent = sop ? `Edit SOP — ${sop.sop_code}` : 'Create New Operations SOP';
    document.getElementById('sop-id').value = sop ? sop.id : '';
    document.getElementById('sop-code').value = sop ? sop.sop_code : `SOP-AG-${String(AdminState.sops.length + 1).padStart(2, '0')}`;
    document.getElementById('sop-code').disabled = Boolean(sop);
    document.getElementById('sop-category').value = sop ? sop.category : 'HR and employee management';
    document.getElementById('sop-title').value = sop ? sop.title : '';
    document.getElementById('sop-department').value = sop ? sop.department : 'Operations';
    document.getElementById('sop-owner').value = sop ? sop.owner : (window.State.currentUserName || '');
    document.getElementById('sop-revision').value = sop ? sop.revision_no : '1.0';
    document.getElementById('sop-effective-date').value = sop ? sop.effective_date : new Date().toISOString().substring(0, 10);
    document.getElementById('sop-status').value = sop ? sop.status : 'Published';
    document.getElementById('sop-content').value = sop ? sop.content : '';
    document.getElementById('sop-change-summary').value = '';
    document.getElementById('sop-attachment-file').value = '';

    const allowed = sop ? (sop.allowed_roles || ['All']) : ['All'];
    const rolesSel = document.getElementById('sop-allowed-roles');
    Array.from(rolesSel.options).forEach(opt => { opt.selected = allowed.includes(opt.value); });

    AdminState.sopAttachments = sop ? [...(sop.attachments || [])] : [];
    renderSopAttachmentsPreview();
    window.openModal('modal-admin-sop');
  }

  function renderSopAttachmentsPreview() {
    const box = document.getElementById('sop-attachments-preview');
    if (!box) return;
    box.innerHTML = AdminState.sopAttachments.map((a, idx) => `
      <span class="code-pill" style="display:inline-flex; align-items:center; gap:0.35rem;">
        📎 ${esc(a.name)}
        <button type="button" style="border:none; background:none; cursor:pointer; color:inherit;" onclick="AdminControl.removeSopAttachment(${idx})">✕</button>
      </span>
    `).join('');
  }

  async function openSopReader(sopId) {
    const sop = AdminState.sops.find(x => x.id === Number(sopId));
    if (!sop) return;
    const vRes = await window.API.get(`/api/sops/${sop.id}/versions`);
    const versions = (vRes && vRes.ok) ? vRes.versions : [];

    document.getElementById('sop-reader-title').textContent = `${sop.sop_code} — ${sop.title}`;
    document.getElementById('sop-reader-body').innerHTML = `
      <div style="display:flex; gap:0.75rem; flex-wrap:wrap; margin-bottom:1rem; font-size:0.82rem;">
        <span class="code-pill">${esc(sop.category)}</span>
        <span class="status-badge active">Rev ${esc(sop.revision_no)}</span>
        <span><b>Department:</b> ${esc(sop.department)}</span>
        <span><b>Owner:</b> ${esc(sop.owner)}</span>
        <span><b>Effective:</b> ${esc(sop.effective_date)}</span>
      </div>
      <div style="white-space:pre-wrap; line-height:1.65; padding:1rem; border-radius:8px; border:1px solid var(--border-color); background:var(--bg-main); font-size:0.9rem;">${esc(sop.content)}</div>
      ${(sop.attachments && sop.attachments.length > 0) ? `
        <div style="margin-top:1rem;">
          <strong style="font-size:0.84rem;">Attached Reference Files:</strong>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-top:0.4rem;">
            ${sop.attachments.map(a => `<a class="btn btn-secondary btn-xs" href="${esc(a.data_url)}" download="${esc(a.name)}">📎 ${esc(a.name)}</a>`).join('')}
          </div>
        </div>
      ` : ''}
      <div style="margin-top:1.25rem;">
        <strong style="font-size:0.86rem; color:var(--primary);">Revision History (${versions.length})</strong>
        <div class="table-responsive" style="margin-top:0.4rem;">
          <table class="enterprise-table">
            <thead><tr><th>Revision</th><th>Saved At</th><th>Author</th><th>Change Summary</th></tr></thead>
            <tbody>
              ${versions.map(v => `
                <tr>
                  <td><span class="code-pill">Rev ${esc(v.revision_no)}</span></td>
                  <td style="font-family:var(--font-mono); font-size:0.75rem;">${esc(v.saved_at)}</td>
                  <td>${esc(v.saved_by || 'System')}</td>
                  <td>${esc(v.change_summary || '-')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
    window.openModal('modal-sop-reader');
  }

  async function toggleSopArchive(sopId) {
    const sop = AdminState.sops.find(x => x.id === Number(sopId));
    if (!sop) return;
    const nextStatus = sop.status === 'Archived' ? 'Published' : 'Archived';
    const ok = await adminConfirm(`${nextStatus} SOP ${sop.sop_code}?`, `Set SOP "${sop.title}" status to ${nextStatus}?`);
    if (!ok) return;
    const res = await window.API.put(`/api/sops/${sop.id}`, { status: nextStatus, change_summary: `Status changed to ${nextStatus}` });
    if (res && res.ok) {
      showAdminStatus(res.message);
      loadSOPs();
    } else {
      showAdminStatus(res?.error || 'Failed to update SOP status.', true);
    }
  }

  // -------------------------------------------------------------------------
  // 5. DOCUMENT NUMBERING RULES
  // -------------------------------------------------------------------------
  async function loadNumberingRules() {
    if (!canDo('numbering_rules', 'view')) return;
    const res = await window.API.get('/api/admin/numbering-rules');
    if (!res || !res.ok) return;
    AdminState.numberingRules = res.rules || [];
    const canEdit = Boolean(res.can_edit);

    const tbody = document.getElementById('admin-numbering-table');
    if (!tbody) return;

    tbody.innerHTML = AdminState.numberingRules.map(r => `
      <tr>
        <td><b>${esc(r.record_type)}</b></td>
        <td><span class="status-badge ${r.category.toLowerCase() === 'school' ? 'school' : (r.category.toLowerCase() === 'farmer' ? 'farmer' : 'active')}">${esc(r.category)}</span></td>
        <td><code>${esc(r.format_pattern)}</code></td>
        <td><code>${esc(r.example)}</code></td>
        <td><span class="code-pill">${esc(r.next_number_preview)}</span></td>
        <td>${r.sequence_length} digits (start ${r.starting_value})</td>
        <td><span class="nav-badge ${r.reset_rule === 'continuous' ? 'gold' : ''}">${r.reset_rule === 'continuous' ? 'Continuous' : 'Annual reset'}</span></td>
        <td><span class="status-badge ${r.status === 'Active' ? 'active' : 'rejected'}">${esc(r.status)}</span></td>
        <td>
          ${canEdit ? `<button type="button" class="btn btn-secondary btn-xs" onclick="AdminControl.openNumberingModal('${esc(r.rule_key)}')">✏️ Edit Rule</button>` : '<span style="font-size:0.75rem; color:var(--text-muted);">View only</span>'}
        </td>
      </tr>
    `).join('');
  }

  function openNumberingModal(ruleKey) {
    const r = AdminState.numberingRules.find(x => x.rule_key === ruleKey);
    if (!r) return;
    AdminState.editingRuleOriginal = { ...r };
    document.getElementById('num-modal-title').textContent = `Edit Numbering Rule — ${r.record_type}`;
    document.getElementById('num-rule-key').value = r.rule_key;
    document.getElementById('num-record-type').value = r.record_type;
    document.getElementById('num-category').value = r.category;
    document.getElementById('num-prefix').value = r.prefix;
    document.getElementById('num-year-ph').value = r.year_placeholder || 'YYYY';
    document.getElementById('num-suffix-prefix').value = r.suffix_prefix ?? '-';
    document.getElementById('num-seq-length').value = r.sequence_length;
    document.getElementById('num-start-val').value = r.starting_value;
    document.getElementById('num-reset-rule').value = r.reset_rule;
    document.getElementById('num-status').value = r.status;
    document.getElementById('num-live-pattern').textContent = r.format_pattern;
    document.getElementById('num-live-preview').textContent = r.next_number_preview;
    window.openModal('modal-edit-numbering');
  }

  async function updateNumberingLivePreview() {
    const payload = {
      rule_key: document.getElementById('num-rule-key').value,
      prefix: document.getElementById('num-prefix').value,
      year_placeholder: document.getElementById('num-year-ph').value,
      suffix_prefix: document.getElementById('num-suffix-prefix').value,
      sequence_length: parseInt(document.getElementById('num-seq-length').value, 10) || 4,
      starting_value: parseInt(document.getElementById('num-start-val').value, 10) || 1,
      reset_rule: document.getElementById('num-reset-rule').value,
      status: document.getElementById('num-status').value
    };
    const res = await window.API.post('/api/admin/numbering-rules/preview', payload);
    if (res && res.ok) {
      document.getElementById('num-live-pattern').textContent = res.format_pattern;
      document.getElementById('num-live-preview').textContent = res.next_number_preview;
    } else {
      document.getElementById('num-live-preview').textContent = res?.error || 'Invalid config';
    }
  }

  // -------------------------------------------------------------------------
  // 6. ROLES & PERMISSIONS
  // -------------------------------------------------------------------------
  async function loadRolesAndUsers() {
    if (!canDo('roles_permissions', 'view')) return;
    const res = await window.API.get('/api/admin/roles');
    if (!res || !res.ok) return;
    AdminState.roles = res.roles || [];
    AdminState.modules = res.modules || [];
    AdminState.users = res.users || [];

    const sel = document.getElementById('admin-role-selector');
    if (sel) {
      const keepId = AdminState.selectedRoleId && AdminState.roles.some(r => r.id === AdminState.selectedRoleId)
        ? AdminState.selectedRoleId
        : (AdminState.roles[0]?.id || null);
      sel.innerHTML = AdminState.roles.map(r =>
        `<option value="${r.id}" ${r.id === keepId ? 'selected' : ''}>${esc(r.role_name)}${r.is_system ? ' (System Role)' : ' (Custom Role)'}</option>`
      ).join('');
      if (keepId) renderRoleMatrix(keepId);
    }

    const newUserRoleSel = document.getElementById('new-user-role');
    if (newUserRoleSel) {
      newUserRoleSel.innerHTML = AdminState.roles.map(r => `<option value="${esc(r.role_name)}">${esc(r.role_name)}</option>`).join('');
    }

    const uBody = document.getElementById('admin-users-role-table');
    if (uBody) {
      const roleOptions = AdminState.roles.map(r => r.role_name);
      uBody.innerHTML = AdminState.users.map(u => {
        const currentNorm = u.role === 'Super Admin' ? 'Admin' : u.role;
        return `
          <tr>
            <td><b>${esc(u.name)}</b><br><small style="color:var(--text-muted);">${esc(u.title || '')}</small></td>
            <td><code>${esc(u.username)}</code><br><small style="color:var(--text-muted);">${esc(u.email || '')}</small></td>
            <td>${esc(u.department || '-')}</td>
            <td>
              <select class="form-select" id="user-role-select-${u.id}" style="min-width:165px;">
                ${roleOptions.map(rn => `<option value="${esc(rn)}" ${rn === currentNorm ? 'selected' : ''}>${esc(rn)}</option>`).join('')}
              </select>
            </td>
            <td>
              <button type="button" class="btn btn-secondary btn-xs" onclick="AdminControl.saveUserRole(${u.id})">Update Role</button>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  function renderRoleMatrix(roleId) {
    const role = AdminState.roles.find(r => r.id === Number(roleId));
    if (!role) return;
    AdminState.selectedRoleId = role.id;
    document.getElementById('admin-role-description').textContent = role.description || '';

    const tbody = document.getElementById('admin-role-matrix');
    if (!tbody) return;

    const actions = ['view', 'create', 'edit', 'approve', 'send', 'delete'];
    const scopeOptions = [
      { v: 'none', l: 'No Access' },
      { v: 'own', l: 'Own Records Only' },
      { v: 'hr', l: 'HR Scoped' },
      { v: 'finance', l: 'Finance Scoped' },
      { v: 'role', l: 'Role Relevant' },
      { v: 'all', l: 'Full / Company-Wide' }
    ];

    tbody.innerHTML = AdminState.modules.map(m => {
      const p = (role.permissions && role.permissions[m.key]) || { scope: 'none' };
      return `
        <tr data-mod-key="${esc(m.key)}">
          <td><b>${esc(m.label)}</b></td>
          <td>
            <select class="form-select perm-scope-select" style="min-width:165px;">
              ${scopeOptions.map(o => `<option value="${o.v}" ${(p.scope || 'none') === o.v ? 'selected' : ''}>${o.l}</option>`).join('')}
            </select>
          </td>
          ${actions.map(act => `
            <td style="text-align:center;">
              <input type="checkbox" class="perm-act-cb" data-action="${act}" ${p[act] ? 'checked' : ''} style="width:17px; height:17px; accent-color:var(--primary);" ${m.key === 'audit_trail' && act !== 'view' ? 'disabled title="Audit trail is append-only"' : ''}>
            </td>
          `).join('')}
        </tr>
      `;
    }).join('');
  }

  async function saveSelectedRolePermissions() {
    const role = AdminState.roles.find(r => r.id === AdminState.selectedRoleId);
    if (!role) return;

    const permissions = {};
    document.querySelectorAll('#admin-role-matrix tr[data-mod-key]').forEach(tr => {
      const key = tr.dataset.modKey;
      const scope = tr.querySelector('.perm-scope-select').value;
      const entry = { scope };
      tr.querySelectorAll('.perm-act-cb').forEach(cb => {
        entry[cb.dataset.action] = scope === 'none' ? false : cb.checked;
      });
      permissions[key] = entry;
    });

    const ok = await adminConfirm(
      `Save Permissions for "${role.role_name}"?`,
      `Updated permissions will take effect immediately across both backend API routes and frontend views.`
    );
    if (!ok) return;

    const res = await window.API.put(`/api/admin/roles/${role.id}`, { permissions });
    if (res && res.ok) {
      showAdminStatus(res.message);
      await loadRolesAndUsers();
      await syncPermissionsAndUI();
    } else {
      showAdminStatus(res?.error || 'Failed to save role permissions.', true);
    }
  }

  async function saveUserRole(userId) {
    const sel = document.getElementById(`user-role-select-${userId}`);
    if (!sel) return;
    const nextRole = sel.value;
    const res = await window.API.put(`/api/admin/users/${userId}/role`, { role: nextRole });
    if (res && res.ok) {
      showAdminStatus(res.message);
      await loadRolesAndUsers();
    } else {
      showAdminStatus(res?.error || 'Failed to update user role.', true);
    }
  }

  // -------------------------------------------------------------------------
  // 7. AUDIT TRAIL (SEARCHABLE & APPEND-ONLY)
  // -------------------------------------------------------------------------
  async function loadAdminAuditLogs() {
    if (!canDo('audit_trail', 'view')) return;
    const params = new URLSearchParams();
    const u = document.getElementById('audit-filter-user')?.value.trim();
    const a = document.getElementById('audit-filter-action')?.value.trim();
    const r = document.getElementById('audit-filter-record-type')?.value.trim();
    const d = document.getElementById('audit-filter-docno')?.value.trim();
    const df = document.getElementById('audit-filter-from')?.value.trim();
    const dt = document.getElementById('audit-filter-to')?.value.trim();
    if (u) params.set('user', u);
    if (a) params.set('action', a);
    if (r) params.set('record_type', r);
    if (d) params.set('document_number', d);
    if (df) params.set('date_from', df);
    if (dt) params.set('date_to', dt);

    const audits = await window.API.get(`/api/audit-logs?${params.toString()}`);
    if (!Array.isArray(audits)) return;
    AdminState.audits = audits;

    const tbody = document.getElementById('table-settings-audits');
    if (!tbody) return;
    if (audits.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:1.5rem; color:var(--text-muted);">No audit entries match the selected filters.</td></tr>';
      return;
    }

    tbody.innerHTML = audits.map((row, idx) => {
      const resultStatus = row.action_result || 'Success';
      const badgeCls = resultStatus === 'Success' ? 'approved' : 'rejected';
      const hasDiff = Boolean(row.previous_value || row.new_value);
      return `
        <tr>
          <td style="font-family:var(--font-mono); font-size:0.74rem; white-space:nowrap;">${esc(row.timestamp)}</td>
          <td><b>${esc(row.user_name)}</b><br><small style="color:var(--text-muted);">${row.user_id ? `#${row.user_id} • ` : ''}${esc(row.user_role || 'System')}</small></td>
          <td><span class="code-pill">${esc(row.action)}</span></td>
          <td>${esc(row.record_type || row.entity)}<br><small style="color:var(--text-muted);">${esc(row.record_id || '-')}</small></td>
          <td><code>${esc(row.document_number || row.entity_ref || '-')}</code></td>
          <td><span class="status-badge ${badgeCls}">${esc(resultStatus)}</span></td>
          <td style="font-size:0.8rem;">
            <div>${esc(row.details || '-')}</div>
            ${hasDiff ? `<button type="button" class="btn btn-secondary btn-xs" style="margin-top:4px;" onclick="AdminControl.openAuditDiff(${idx})">🔎 Inspect Diff</button>` : ''}
          </td>
        </tr>
      `;
    }).join('');
  }

  function openAuditDiff(index) {
    const row = AdminState.audits[index];
    if (!row) return;
    const pretty = (val) => {
      if (!val) return '(None)';
      try { return JSON.stringify(typeof val === 'string' ? JSON.parse(val) : val, null, 2); }
      catch (_) { return String(val); }
    };
    document.getElementById('audit-diff-title').textContent = `${row.action} — ${row.document_number || row.record_id || row.timestamp}`;
    document.getElementById('audit-diff-body').innerHTML = `
      <p style="font-size:0.84rem; margin-bottom:0.85rem;">
        <b>Actor:</b> ${esc(row.user_name)} (${esc(row.user_role || 'System')}) •
        <b>Record:</b> ${esc(row.record_type || row.entity)} (${esc(row.record_id || '-')}) •
        <b>Timestamp:</b> ${esc(row.timestamp)}
      </p>
      <div class="audit-diff-grid">
        <div class="audit-diff-box">
          <strong style="display:block; margin-bottom:0.5rem; color:#b91c1c;">Previous Value</strong>
          <pre>${esc(pretty(row.previous_value))}</pre>
        </div>
        <div class="audit-diff-box">
          <strong style="display:block; margin-bottom:0.5rem; color:var(--primary);">New Value</strong>
          <pre>${esc(pretty(row.new_value))}</pre>
        </div>
      </div>
    `;
    window.openModal('modal-audit-diff');
  }

  function exportAuditCsv() {
    if (!AdminState.audits.length) {
      showAdminStatus('No audit records to export.', true);
      return;
    }
    const headers = ['Timestamp', 'User ID', 'User Name', 'Role', 'Action', 'Record Type', 'Record ID', 'Document Number', 'Result', 'Details'];
    const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [
      headers.join(','),
      ...AdminState.audits.map(r => [
        r.timestamp, r.user_id || '', r.user_name, r.user_role || '', r.action,
        r.record_type || r.entity, r.record_id || '', r.document_number || r.entity_ref || '',
        r.action_result || 'Success', r.details || ''
      ].map(csvCell).join(','))
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agriguardian_audit_trail_${new Date().toISOString().substring(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // -------------------------------------------------------------------------
  // FINANCIAL DOCUMENT RENDERERS (INVOICE, PAYMENT RECEIPT, FARMER QUOTATION)
  // Always honor immutable rendered_snapshot if present!
  // -------------------------------------------------------------------------
  function resolveCompanyAndBank(snapshot, allowBank) {
    const live = window.State?.companySettings || AdminState.settings || {};
    const c = snapshot?.company || live;
    const b = allowBank ? (snapshot?.banking || live) : null;
    const sig = snapshot?.signatory || (window.State?.signatories?.[0]) || {
      full_name: 'HARIPRIYA S', designation: 'Director & CFO', signature_asset: 'sig-haripriya.png'
    };
    return {
      company_name: c.company_name || 'AgriGuardian Private Limited',
      company_logo: c.company_logo || 'logo-shield.png',
      cin: c.cin || c.udyam_reg || 'U01639TN2026PTC194498',
      gstin: c.gstin || '',
      pan: c.pan || '',
      address: c.registered_office || 'Jeppiaar Institute, Kunnam, Sriperumbudur - 631604, Tamil Nadu',
      email: c.primary_email || 'agriguardians@gmail.com',
      phone: c.primary_phone || '+91 8072078836',
      website: c.website || 'https://agriguardian.in',
      banking: b ? {
        bank_name: b.bank_name || 'Union Bank of India',
        bank_account_holder: b.bank_account_holder || c.company_name || 'AgriGuardian Private Limited',
        bank_acc: b.bank_acc || b.bank_acc_masked || '520101269970136',
        bank_ifsc: b.bank_ifsc || 'UBIN0912786',
        bank_branch: b.bank_branch || 'Chennai Perambur Branch',
        bank_account_type: b.bank_account_type || 'Current Account',
        bank_upi_id: b.bank_upi_id || ''
      } : null,
      signatory: sig,
      template: snapshot?.template || null
    };
  }

  function renderInvoiceSheetHTML(inv) {
    const ctx = resolveCompanyAndBank(inv.rendered_snapshot, true);
    const items = Array.isArray(inv.line_items) ? inv.line_items : [];
    return `
      <div class="a4-document-sheet">
        <div class="doc-letterhead-top">
          <div class="doc-letterhead-left">
            <img src="${esc(ctx.company_logo)}" class="logo" alt="Company Logo">
            <div>
              <h2>${esc(ctx.company_name.toUpperCase())}</h2>
              <span class="cin">CIN: ${esc(ctx.cin)}${ctx.gstin ? ` • GSTIN: ${esc(ctx.gstin)}` : ''}${ctx.pan ? ` • PAN: ${esc(ctx.pan)}` : ''}</span>
            </div>
          </div>
          <div class="doc-letterhead-right">
            <b>TAX / COMMERCIAL INVOICE</b><br>
            ${esc(ctx.address)}<br>
            📞 ${esc(ctx.phone)} | ✉️ ${esc(ctx.email)}
          </div>
        </div>

        <div class="doc-meta-bar">
          <div><b>INVOICE NO:</b> <span class="code-pill">${esc(inv.invoice_no)}</span>${inv.quotation_ref ? ` <small>(Ref: ${esc(inv.quotation_ref)})</small>` : ''}</div>
          <div><b>DATE:</b> ${esc(inv.invoice_date)} • <b>DUE:</b> ${esc(inv.due_date)}</div>
        </div>

        <div style="margin-bottom:14px; font-size:9.5pt;">
          <b>BILL TO:</b><br>
          <b style="font-size:11pt; color:#0d5c3a;">${esc(inv.customer_name)}</b><br>
          ${esc(inv.billing_address || 'Tamil Nadu, India')}
        </div>

        <table class="quote-table">
          <thead>
            <tr>
              <th>Description / Grade</th>
              <th>Qty / Strength</th>
              <th>Unit Rate (₹)</th>
              <th>Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${items.length > 0 ? items.map(it => `
              <tr>
                <td><b>${esc(it.grade || it.description || 'Service Item')}</b></td>
                <td>${esc(it.strength || it.qty || 1)}</td>
                <td>₹${Number(it.fee || it.rate || 0).toLocaleString('en-IN')}</td>
                <td>₹${Number(it.total || 0).toLocaleString('en-IN')}</td>
              </tr>
            `).join('') : `
              <tr><td>Commercial Services (${esc(inv.customer_category)})</td><td>1</td><td>₹${Number(inv.total_amount).toLocaleString('en-IN')}</td><td>₹${Number(inv.total_amount).toLocaleString('en-IN')}</td></tr>
            `}
            <tr class="total-row">
              <td colspan="3">Total Invoice Amount</td>
              <td>₹${Number(inv.total_amount || 0).toLocaleString('en-IN')}</td>
            </tr>
            <tr>
              <td colspan="3">Amount Paid</td>
              <td>₹${Number(inv.amount_paid || 0).toLocaleString('en-IN')}</td>
            </tr>
            <tr style="font-weight:700; background:#fef9c3;">
              <td colspan="3">Balance Payable (${esc(inv.status)})</td>
              <td>₹${Number(inv.balance || 0).toLocaleString('en-IN')}</td>
            </tr>
          </tbody>
        </table>

        <div class="quote-bottom-grid" style="margin-top:16px;">
          <div class="quote-bottom-box border-right">
            <b style="color:#0d5c3a;">PAYMENT TERMS</b>
            <p style="margin-top:4px; white-space:pre-line;">${esc(inv.payment_terms || ctx.template?.terms_and_conditions || 'Payment due within 15 days of invoice date.')}</p>
          </div>
          <div class="quote-bottom-box">
            <b style="color:#0d5c3a;">AUTHORIZED BANKING &amp; REMITTANCE DETAILS</b>
            <p style="margin-top:4px;"><b>Account Holder:</b> ${esc(ctx.banking.bank_account_holder)}</p>
            <p><b>Bank:</b> ${esc(ctx.banking.bank_name)} (${esc(ctx.banking.bank_account_type)})</p>
            <p><b>A/C No:</b> ${esc(ctx.banking.bank_acc)} | <b>IFSC:</b> ${esc(ctx.banking.bank_ifsc)}</p>
            <p><b>Branch:</b> ${esc(ctx.banking.bank_branch)}${ctx.banking.bank_upi_id ? ` | <b>UPI:</b> ${esc(ctx.banking.bank_upi_id)}` : ''}</p>
          </div>
        </div>

        <div class="doc-signatures-wrap" style="margin-top:34px;">
          <div style="font-size:8pt; color:#64748b;">
            For billing inquiries contact:<br><b>${esc(ctx.email)}</b> | ${esc(ctx.phone)}
          </div>
          <div style="text-align:center;">
            <img src="logo-seal.png" style="height:68px;" alt="Corporate Seal">
          </div>
          <div class="doc-sig-block right">
            <span style="font-size:7.5pt; color:#64748b;">FOR ${esc(ctx.company_name.toUpperCase())}:</span>
            <img src="${esc(ctx.signatory.signature_asset)}" class="sig-img" alt="Signature">
            <b>${esc(ctx.signatory.full_name)}</b>
            <span style="font-size:7.5pt; color:#64748b;">${esc(ctx.signatory.designation)}</span>
          </div>
        </div>
      </div>
    `;
  }

  function renderPaymentReceiptSheetHTML(pay) {
    const ctx = resolveCompanyAndBank(pay.rendered_snapshot, true);
    return `
      <div class="a4-document-sheet">
        <div class="doc-letterhead-top">
          <div class="doc-letterhead-left">
            <img src="${esc(ctx.company_logo)}" class="logo" alt="Company Logo">
            <div>
              <h2>${esc(ctx.company_name.toUpperCase())}</h2>
              <span class="cin">CIN: ${esc(ctx.cin)}${ctx.gstin ? ` • GSTIN: ${esc(ctx.gstin)}` : ''}</span>
            </div>
          </div>
          <div class="doc-letterhead-right">
            <b>OFFICIAL PAYMENT RECEIPT</b><br>
            ${esc(ctx.address)}<br>
            📞 ${esc(ctx.phone)} | ✉️ ${esc(ctx.email)}
          </div>
        </div>

        <div class="doc-subject-bar" style="text-align:center; margin-top:14px;">
          OFFICIAL PAYMENT RECEIPT — ${esc(pay.receipt_no)}
        </div>

        <div class="doc-meta-bar">
          <div><b>RECEIPT NO:</b> <span class="code-pill">${esc(pay.receipt_no)}</span></div>
          <div><b>PAYMENT DATE:</b> ${esc(pay.payment_date)}</div>
        </div>

        <table class="quote-table" style="margin-top:12px;">
          <tbody>
            <tr><td style="width:36%;"><b>Received With Thanks From</b></td><td><b>${esc(pay.customer_name)}</b></td></tr>
            <tr><td><b>Against Invoice Number</b></td><td><code>${esc(pay.invoice_no)}</code></td></tr>
            <tr><td><b>Amount Received</b></td><td><b style="font-size:12pt; color:#0d5c3a;">₹${Number(pay.amount || 0).toLocaleString('en-IN')}</b></td></tr>
            <tr><td><b>Payment Mode</b></td><td>${esc(pay.payment_mode)}</td></tr>
            <tr><td><b>Bank / UTR Reference No.</b></td><td><code>${esc(pay.reference_no || '-')}</code></td></tr>
            <tr><td><b>Credited Company Bank Account</b></td><td>${esc(ctx.banking.bank_name)} — ${esc(ctx.banking.bank_branch)} (IFSC: ${esc(ctx.banking.bank_ifsc)})</td></tr>
            ${pay.notes ? `<tr><td><b>Remarks</b></td><td>${esc(pay.notes)}</td></tr>` : ''}
          </tbody>
        </table>

        <p style="font-size:8.6pt; color:#475569; margin-top:14px;">
          ${esc(ctx.template?.terms_and_conditions || 'This receipt acknowledges payment received into the authorized corporate account of ' + ctx.company_name + '. Subject to bank realization.')}
        </p>

        <div class="doc-signatures-wrap" style="margin-top:46px;">
          <div style="font-size:8pt; color:#64748b;">
            <b>${esc(ctx.company_name)}</b><br>
            ${esc(ctx.email)} | ${esc(ctx.phone)}
          </div>
          <div style="text-align:center;">
            <img src="logo-seal.png" style="height:68px;" alt="Corporate Seal">
          </div>
          <div class="doc-sig-block right">
            <span style="font-size:7.5pt; color:#64748b;">AUTHORIZED FINANCE SIGNATORY:</span>
            <img src="${esc(ctx.signatory.signature_asset)}" class="sig-img" alt="Signature">
            <b>${esc(ctx.signatory.full_name)}</b>
            <span style="font-size:7.5pt; color:#64748b;">${esc(ctx.signatory.designation)}</span>
          </div>
        </div>
      </div>
    `;
  }

  // -------------------------------------------------------------------------
  // EVENT BINDINGS
  // -------------------------------------------------------------------------
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btn-dismiss-admin-status')?.addEventListener('click', () => {
      document.getElementById('admin-status-banner')?.classList.add('hidden');
    });

    // Replace tab click handlers cleanly for all 7 Admin Control tabs
    document.querySelectorAll('[data-settingstab]').forEach(tab => {
      tab.addEventListener('click', () => activateAdminTab(tab.dataset.settingstab, true));
    });

    // Company Logo File Reader
    document.getElementById('set-company-logo-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        showAdminStatus('Logo image must be under 2 MB.', true);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        document.getElementById('set-company-logo').value = reader.result;
        document.getElementById('set-company-logo-preview').src = reader.result;
      };
      reader.readAsDataURL(file);
    });

    // Reveal / Mask Bank Account
    document.getElementById('btn-reveal-bank-acc')?.addEventListener('click', toggleRevealBankAccount);

    // Reset Company & Banking Form
    document.getElementById('btn-cancel-company-settings')?.addEventListener('click', () => {
      loadCompanyAndBanking();
      showAdminStatus('Company & banking form reset to last saved values.');
    });

    // Company & Banking Form Submit (intercepts cleanly in capture phase so legacy app.js handler doesn't double-fire)
    const companyForm = document.getElementById('form-edit-admin-settings');
    if (companyForm) {
      companyForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        const bankAccInput = document.getElementById('set-bank-acc').value.trim();
        const payload = {
          company_name: document.getElementById('set-company-name').value.trim(),
          brand_tagline: document.getElementById('set-brand-tagline').value.trim(),
          corporate_reg_no: document.getElementById('set-corp-reg').value.trim(),
          cin: document.getElementById('set-udyam-reg').value.trim(),
          gstin: document.getElementById('set-gstin').value.trim(),
          pan: document.getElementById('set-pan').value.trim(),
          other_reg_details: document.getElementById('set-other-reg').value.trim(),
          website: document.getElementById('set-website').value.trim(),
          registered_office: document.getElementById('set-reg-office').value.trim(),
          primary_email: document.getElementById('set-primary-email').value.trim(),
          primary_phone: document.getElementById('set-primary-phone').value.trim(),
          authorized_contact_name: document.getElementById('set-auth-contact-name').value.trim(),
          authorized_contact_phone: document.getElementById('set-auth-contact-phone').value.trim(),
          authorized_contact_email: document.getElementById('set-auth-contact-email').value.trim(),
          company_logo: document.getElementById('set-company-logo').value,
          bank_name: document.getElementById('set-bank-name').value.trim(),
          bank_account_holder: document.getElementById('set-bank-holder').value.trim(),
          bank_ifsc: document.getElementById('set-bank-ifsc').value.trim(),
          bank_branch: document.getElementById('set-bank-branch').value.trim(),
          bank_account_type: document.getElementById('set-bank-type').value,
          bank_upi_id: document.getElementById('set-bank-upi').value.trim()
        };
        if (bankAccInput && !bankAccInput.includes('•')) {
          payload.bank_acc = bankAccInput;
        }
        const res = await window.API.put('/api/settings', payload);
        if (res && res.ok) {
          showAdminStatus(res.message || 'Company & banking settings saved successfully.');
          await loadCompanyAndBanking();
          await refreshGlobalDocumentContext();
        } else {
          showAdminStatus(res?.error || 'Failed to save settings.', true);
        }
      }, true);
    }

    // Signatories Modal & File Upload
    document.getElementById('btn-add-signatory')?.addEventListener('click', () => openSignatoryModal(null));
    document.getElementById('sig-file-input')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        showAdminStatus('Signature image must be smaller than 2 MB.', true);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        document.getElementById('sig-asset-value').value = reader.result;
        document.getElementById('sig-asset-preview').src = reader.result;
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('form-admin-signatory')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('sig-id').value;
      const authDocs = Array.from(document.querySelectorAll('input[name="sig_auth_doc"]:checked')).map(el => el.value);
      const defDocs = Array.from(document.querySelectorAll('input[name="sig_def_doc"]:checked')).map(el => el.value);
      const payload = {
        full_name: document.getElementById('sig-full-name').value.trim(),
        designation: document.getElementById('sig-designation').value.trim(),
        department: document.getElementById('sig-department').value.trim(),
        status: document.getElementById('sig-status').value,
        signature_type: document.getElementById('sig-type').value,
        signature_asset: document.getElementById('sig-asset-value').value,
        authorized_docs: authDocs,
        default_for_docs: defDocs
      };
      if (!payload.signature_asset) {
        showAdminStatus('Please upload a genuine company-approved signature image.', true);
        return;
      }
      const res = id
        ? await window.API.put(`/api/admin/signatories/${id}`, payload)
        : await window.API.post('/api/admin/signatories', payload);
      if (res && res.ok) {
        window.closeModal('modal-admin-signatory');
        showAdminStatus(res.message || 'Authorized signatory saved.');
        await loadSignatories();
        await refreshGlobalDocumentContext();
      } else {
        showAdminStatus(res?.error || 'Failed to save signatory.', true);
      }
    });

    // Document Template Editor Listeners
    document.getElementById('tpl-selector')?.addEventListener('change', (e) => selectTemplateForEditing(e.target.value));
    document.querySelectorAll('.tpl-editable-field').forEach(el => {
      el.addEventListener('focus', () => { AdminState.lastFocusedTemplateField = el; });
    });
    document.getElementById('btn-add-tpl-clause')?.addEventListener('click', () => {
      AdminState.currentClauses.push({ title: `${AdminState.currentClauses.length + 1}. New Clause`, content: '' });
      renderClausesEditor(true);
    });
    document.getElementById('btn-validate-placeholders')?.addEventListener('click', () => {
      validateClientPlaceholders(collectCurrentTemplateForm(), true);
    });
    document.getElementById('btn-preview-template')?.addEventListener('click', previewCurrentTemplate);
    document.getElementById('btn-preview-template-bottom')?.addEventListener('click', previewCurrentTemplate);
    document.getElementById('btn-toggle-tpl-history')?.addEventListener('click', () => {
      document.getElementById('tpl-versions-panel')?.classList.toggle('hidden');
    });
    document.getElementById('btn-cancel-template')?.addEventListener('click', () => {
      if (AdminState.currentTemplateKey) selectTemplateForEditing(AdminState.currentTemplateKey);
      showAdminStatus('Unsaved template edits discarded.');
    });

    const tplForm = document.getElementById('form-edit-doc-templates');
    if (tplForm) {
      tplForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        const data = collectCurrentTemplateForm();
        if (!validateClientPlaceholders(data, false)) {
          showAdminStatus('Template contains invalid placeholders. Please fix highlighted errors.', true);
          return;
        }
        const res = await window.API.put(`/api/admin/templates/${data.template_key}`, data);
        if (res && res.ok) {
          showAdminStatus(res.message);
          await loadTemplates();
          await refreshGlobalDocumentContext();
        } else {
          showAdminStatus(res?.error || 'Failed to save document template.', true);
        }
      }, true);
    }

    // Operations SOP Manual Listeners
    let sopTimer = null;
    document.getElementById('sop-search-input')?.addEventListener('input', () => {
      clearTimeout(sopTimer);
      sopTimer = setTimeout(loadSOPs, 220);
    });
    document.getElementById('sop-filter-category')?.addEventListener('change', loadSOPs);
    document.getElementById('sop-filter-status')?.addEventListener('change', loadSOPs);
    document.getElementById('btn-create-sop')?.addEventListener('click', () => openSopEditor(null));
    document.getElementById('sop-attachment-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 1024 * 1024) {
        showAdminStatus('SOP attachment must be smaller than 1 MB.', true);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        AdminState.sopAttachments.push({
          name: file.name,
          mime_type: file.type,
          size: file.size,
          data_url: reader.result,
          uploaded_at: new Date().toISOString()
        });
        renderSopAttachmentsPreview();
      };
      reader.readAsDataURL(file);
    });
    document.getElementById('form-admin-sop')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('sop-id').value;
      const rolesSel = document.getElementById('sop-allowed-roles');
      const allowed_roles = Array.from(rolesSel.selectedOptions).map(o => o.value);
      const payload = {
        sop_code: document.getElementById('sop-code').value.trim(),
        title: document.getElementById('sop-title').value.trim(),
        category: document.getElementById('sop-category').value,
        department: document.getElementById('sop-department').value.trim(),
        owner: document.getElementById('sop-owner').value.trim(),
        revision_no: document.getElementById('sop-revision').value.trim(),
        effective_date: document.getElementById('sop-effective-date').value,
        status: document.getElementById('sop-status').value,
        allowed_roles: allowed_roles.length ? allowed_roles : ['All'],
        content: document.getElementById('sop-content').value.trim(),
        attachments: AdminState.sopAttachments,
        change_summary: document.getElementById('sop-change-summary').value.trim()
      };
      const res = id
        ? await window.API.put(`/api/sops/${id}`, payload)
        : await window.API.post('/api/sops', payload);
      if (res && res.ok) {
        window.closeModal('modal-admin-sop');
        showAdminStatus(res.message || 'Operations SOP saved.');
        loadSOPs();
      } else {
        showAdminStatus(res?.error || 'Failed to save SOP.', true);
      }
    });

    // Numbering Rules Listeners
    ['num-prefix', 'num-year-ph', 'num-suffix-prefix', 'num-seq-length', 'num-start-val', 'num-reset-rule'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', updateNumberingLivePreview);
      document.getElementById(id)?.addEventListener('change', updateNumberingLivePreview);
    });

    document.getElementById('form-edit-numbering')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ruleKey = document.getElementById('num-rule-key').value;
      const orig = AdminState.editingRuleOriginal || {};
      const payload = {
        record_type: document.getElementById('num-record-type').value.trim(),
        category: document.getElementById('num-category').value.trim(),
        prefix: document.getElementById('num-prefix').value.trim(),
        year_placeholder: document.getElementById('num-year-ph').value,
        suffix_prefix: document.getElementById('num-suffix-prefix').value,
        sequence_length: parseInt(document.getElementById('num-seq-length').value, 10),
        starting_value: parseInt(document.getElementById('num-start-val').value, 10),
        reset_rule: document.getElementById('num-reset-rule').value,
        status: document.getElementById('num-status').value,
        confirmed: false
      };

      const sensitiveChanged = (
        payload.prefix !== orig.prefix ||
        payload.year_placeholder !== orig.year_placeholder ||
        payload.suffix_prefix !== orig.suffix_prefix ||
        payload.sequence_length !== orig.sequence_length ||
        payload.starting_value !== orig.starting_value ||
        payload.reset_rule !== orig.reset_rule
      );

      if (sensitiveChanged) {
        const previewNum = document.getElementById('num-live-preview').textContent;
        const ok = await adminConfirm(
          `Confirm Numbering Rule Change for ${payload.record_type}?`,
          `You are modifying sequence formatting or reset parameters.\n\nNext generated number will be: ${previewNum}\n\nHistorical document numbers will NOT be overwritten or renumbered. Proceed?`,
          'Confirm Rule Update'
        );
        if (!ok) return;
        payload.confirmed = true;
      }

      const res = await window.API.put(`/api/admin/numbering-rules/${ruleKey}`, payload);
      if (res && res.ok) {
        window.closeModal('modal-edit-numbering');
        showAdminStatus(res.message);
        loadNumberingRules();
      } else {
        showAdminStatus(res?.error || 'Validation failed while saving numbering rule.', true);
      }
    });

    // Roles & Permissions Listeners
    document.getElementById('admin-role-selector')?.addEventListener('change', (e) => renderRoleMatrix(e.target.value));
    document.getElementById('btn-save-role-perms')?.addEventListener('click', saveSelectedRolePermissions);
    document.getElementById('btn-cancel-role-perms')?.addEventListener('click', () => {
      if (AdminState.selectedRoleId) renderRoleMatrix(AdminState.selectedRoleId);
      showAdminStatus('Role permission matrix reset.');
    });
    document.getElementById('btn-open-create-role')?.addEventListener('click', () => window.openModal('modal-create-role'));
    document.getElementById('btn-open-create-user')?.addEventListener('click', () => window.openModal('modal-create-user'));

    document.getElementById('form-create-role')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const baseName = document.getElementById('new-role-base').value;
      const baseRole = AdminState.roles.find(r => r.role_name === baseName) || AdminState.roles[0];
      const res = await window.API.post('/api/admin/roles', {
        role_name: document.getElementById('new-role-name').value.trim(),
        description: document.getElementById('new-role-desc').value.trim(),
        permissions: baseRole ? baseRole.permissions : {}
      });
      if (res && res.ok) {
        window.closeModal('modal-create-role');
        document.getElementById('form-create-role').reset();
        showAdminStatus(res.message);
        await loadRolesAndUsers();
      } else {
        showAdminStatus(res?.error || 'Failed to create role.', true);
      }
    });

    document.getElementById('form-create-user')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await window.API.post('/api/admin/users', {
        name: document.getElementById('new-user-name').value.trim(),
        username: document.getElementById('new-user-username').value.trim(),
        email: document.getElementById('new-user-email').value.trim(),
        password: document.getElementById('new-user-password').value,
        role: document.getElementById('new-user-role').value,
        department: document.getElementById('new-user-dept').value.trim()
      });
      if (res && res.ok) {
        window.closeModal('modal-create-user');
        document.getElementById('form-create-user').reset();
        showAdminStatus(res.message);
        await loadRolesAndUsers();
      } else {
        showAdminStatus(res?.error || 'Failed to create user.', true);
      }
    });

    // Audit Trail Filter Listeners
    document.getElementById('btn-apply-audit-filter')?.addEventListener('click', loadAdminAuditLogs);
    document.getElementById('btn-reset-audit-filter')?.addEventListener('click', () => {
      ['audit-filter-user', 'audit-filter-action', 'audit-filter-record-type', 'audit-filter-docno', 'audit-filter-from', 'audit-filter-to'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      loadAdminAuditLogs();
    });
    document.getElementById('btn-export-audit-csv')?.addEventListener('click', exportAuditCsv);

    // Keep Draft Document modal signatory dropdown synced when doc type changes
    document.getElementById('draft-doc-type')?.addEventListener('change', (e) => {
      refreshDraftSignatoryDropdown(e.target.value);
    });

    // Initial sync if already authenticated
    if (window.State?.authToken) {
      syncPermissionsAndUI();
    }
  });

  // Expose AdminControl API globally for app.js integration
  window.AdminControl = {
    AdminState,
    showAdminStatus,
    adminConfirm,
    syncPermissionsAndUI,
    refreshGlobalDocumentContext,
    refreshDraftSignatoryDropdown,
    loadAdminControlSection,
    loadCompanyAndBanking,
    loadSignatories,
    openSignatoryModal,
    toggleSignatoryStatus,
    loadTemplates,
    removeClause: (idx) => { AdminState.currentClauses.splice(idx, 1); renderClausesEditor(true); },
    restoreTemplateVersion,
    loadSOPs,
    openSopEditor,
    openSopReader,
    removeSopAttachment: (idx) => { AdminState.sopAttachments.splice(idx, 1); renderSopAttachmentsPreview(); },
    toggleSopArchive,
    loadNumberingRules,
    openNumberingModal,
    loadRolesAndUsers,
    saveUserRole,
    loadAdminAuditLogs,
    openAuditDiff,
    interpolatePlaceholders,
    resolveCompanyAndBank,
    renderInvoiceSheetHTML,
    renderPaymentReceiptSheetHTML
  };
})();
