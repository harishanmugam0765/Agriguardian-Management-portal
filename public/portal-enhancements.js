/**
 * AgriGuardian Private Limited — Management Portal Enhancements Frontend Controller
 * Handles:
 *  - Role-Specific Dashboards (Staff, HR Manager, Director, Finance Manager, Admin)
 *  - Daily Work Updates, Assigned Tasks, Company Announcements & Team Review
 *  - HR Staff Login Account Provisioning
 *  - Dynamic Editable Billing System (Quotations, Invoices, Line Items, Exact Decimal Math, Duplicate, Finalize, Credit Notes, Client History)
 *  - Real Server-Generated A4 PDF Download & Exact Inline PDF Preview
 *  - Direct SMTP Email Sending with Auto-Attached PDFs
 *  - Admin SMTP Settings & SQLite Database Backup Download
 */

(function () {
  const PEState = {
    workUpdates: [],
    tasks: [],
    announcements: [],
    staffAccounts: [],
    billingItems: [],
    exactPdfMode: false,
    exactPdfBlobUrl: null,
    initialized: false
  };

  const esc = (s) => (typeof window.escapeHTML === 'function'
    ? window.escapeHTML(s)
    : String(s || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])));

  const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
  const fmtMoney = (n) => '₹' + round2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const todayISO = () => new Date().toISOString().substring(0, 10);

  function showWuStatus(msg, isError = false) {
    const banner = document.getElementById('work-update-status-banner');
    const text = document.getElementById('work-update-status-text');
    if (!banner || !text) {
      if (isError) alert(msg);
      return;
    }
    text.textContent = (isError ? '⚠️ ' : '✅ ') + msg;
    banner.classList.toggle('error', Boolean(isError));
    banner.classList.remove('hidden');
    clearTimeout(showWuStatus._t);
    showWuStatus._t = setTimeout(() => banner.classList.add('hidden'), isError ? 9000 : 5000);
  }

  // =========================================================================
  // 1. ROLE-SPECIFIC DASHBOARD RENDERER
  // =========================================================================
  async function loadRoleDashboard() {
    const container = document.getElementById('role-dashboard-container');
    if (!container || !window.State?.authToken) return;

    const sum = await window.API.get('/api/dashboard/role-summary');
    if (!sum || !sum.ok) return;

    const role = sum.role || window.State.currentUser?.role || 'Staff';

    const execBanner = document.getElementById('exec-dashboard-banner');
    const execStats = document.getElementById('exec-stats-grid');
    const execQuotes = document.getElementById('exec-quotes-panel');
    const execAudits = document.getElementById('exec-audits-panel');

    if (role === 'Staff') {
      if (execBanner) execBanner.style.display = 'none';
      if (execStats) execStats.style.display = 'none';
      if (execQuotes) execQuotes.style.display = 'none';
      if (execAudits) execAudits.style.display = 'none';
    } else if (role === 'HR Manager') {
      if (execBanner) execBanner.style.display = '';
      if (execStats) execStats.style.display = '';
      if (execQuotes) execQuotes.style.display = 'none';
      if (execAudits) execAudits.style.display = '';
    } else {
      if (execBanner) execBanner.style.display = '';
      if (execStats) execStats.style.display = '';
      if (execQuotes) execQuotes.style.display = '';
      if (execAudits) execAudits.style.display = '';
    }

    if (role === 'Staff') {
      const todayDone = Boolean(sum.today_submitted);
      container.innerHTML = `
        <div class="role-dashboard-banner">
          <div>
            <h3 style="margin:0 0 4px 0; color:var(--primary);">Welcome, ${esc(window.State.currentUser?.name || 'Team Member')}</h3>
            <p style="margin:0; font-size:0.85rem; color:var(--text-muted);">
              Staff Workspace • Today's Work Update:
              <strong style="color:${todayDone ? 'var(--primary)' : '#b91c1c'};">${todayDone ? 'Submitted ✓' : 'Pending Submission'}</strong>
            </p>
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" onclick="navigateTo('work-updates')">📝 ${todayDone ? 'View Work Updates' : 'Submit Today\'s Update'}</button>
            <button class="btn btn-secondary btn-sm" onclick="navigateTo('documents')">📄 My HR Documents</button>
          </div>
        </div>
        <div class="role-kpi-grid">
          <div class="stat-card">
            <div class="stat-label">Today's Report</div>
            <div class="stat-value" style="font-size:1.35rem; color:${todayDone ? 'var(--primary)' : '#b91c1c'};">${todayDone ? 'Submitted' : 'Pending'}</div>
            <div class="stat-subtext">${todayISO()}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Open Assigned Tasks</div>
            <div class="stat-value">${sum.pending_tasks_count || 0}</div>
            <div class="stat-subtext">Active deliverables</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Recent Reports Logged</div>
            <div class="stat-value">${(sum.recent_updates || []).length}</div>
            <div class="stat-subtext">Your daily work history</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">Department</div>
            <div class="stat-value" style="font-size:1.1rem;">${esc(sum.profile?.department || window.State.currentUser?.department || 'Operations')}</div>
            <div class="stat-subtext">${esc(sum.profile?.employee_code || '')}</div>
          </div>
        </div>
        <div class="panel" style="margin-bottom:1.25rem;">
          <div class="panel-header">
            <h3>Latest Company Announcements</h3>
            <button class="btn btn-secondary btn-sm" onclick="navigateTo('work-updates')">Open Work Hub →</button>
          </div>
          <div style="padding:1rem;">
            ${(sum.announcements || []).length === 0
              ? '<p style="color:var(--text-muted); font-size:0.85rem;">No announcements posted.</p>'
              : (sum.announcements || []).map(a => `
                <div style="padding:0.65rem 0; border-bottom:1px solid var(--border-color);">
                  <div style="display:flex; justify-content:space-between; gap:0.5rem;">
                    <strong>${esc(a.title)}</strong>
                    <small style="color:var(--text-muted);">${esc((a.created_at || '').substring(0, 10))}</small>
                  </div>
                  <p style="margin:4px 0 0 0; font-size:0.84rem; color:var(--text-muted);">${esc(a.body)}</p>
                </div>
              `).join('')}
          </div>
        </div>
      `;
    } else if (role === 'HR Manager') {
      container.innerHTML = `
        <div class="role-dashboard-banner">
          <div>
            <h3 style="margin:0 0 4px 0; color:var(--primary);">HR Manager Operations Dashboard</h3>
            <p style="margin:0; font-size:0.85rem; color:var(--text-muted);">Employee onboarding, internship tracking, staff login provisioning, and daily work update compliance.</p>
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" onclick="navigateTo('work-updates')">📋 Review Daily Updates (${sum.pending_work_reviews || 0})</button>
            <button class="btn btn-secondary btn-sm" onclick="navigateTo('hr')">👥 Manage Staff &amp; Logins</button>
            <button class="btn btn-gold btn-sm" onclick="openDraftDocumentModal()">📄 Draft HR Letter</button>
          </div>
        </div>
        <div class="role-kpi-grid">
          <div class="stat-card"><div class="stat-label">Active Staff</div><div class="stat-value">${sum.employees || 0}</div><div class="stat-subtext">${sum.interns || 0} active interns</div></div>
          <div class="stat-card"><div class="stat-label">Work Logs Today</div><div class="stat-value" style="color:var(--primary);">${sum.today_work_updates_count || 0}</div><div class="stat-subtext">Submitted on ${todayISO()}</div></div>
          <div class="stat-card"><div class="stat-label">Pending Review</div><div class="stat-value" style="color:#b45309;">${sum.pending_work_reviews || 0}</div><div class="stat-subtext">Awaiting HR/Director review</div></div>
          <div class="stat-card"><div class="stat-label">Recent HR Docs</div><div class="stat-value">${(sum.recent_documents || []).length}</div><div class="stat-subtext">Latest archived letters</div></div>
        </div>
      `;
    } else if (role === 'Finance Manager') {
      container.innerHTML = `
        <div class="role-dashboard-banner">
          <div>
            <h3 style="margin:0 0 4px 0; color:var(--primary);">Finance &amp; Billing Operations Dashboard</h3>
            <p style="margin:0; font-size:0.85rem; color:var(--text-muted);">Dynamic quotations, invoices, collections, credit notes, and client billing ledgers.</p>
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" onclick="window.PortalEnhancements.openBillingEditor('quotation')">+ New Quotation</button>
            <button class="btn btn-gold btn-sm" onclick="window.PortalEnhancements.openBillingEditor('invoice')">+ New Invoice</button>
            <button class="btn btn-secondary btn-sm" onclick="navigateTo('sales')">📊 Open Sales Ledger</button>
          </div>
        </div>
        <div class="role-kpi-grid">
          <div class="stat-card"><div class="stat-label">Pending Quotes</div><div class="stat-value">${sum.pending_approvals || 0}</div><div class="stat-subtext">Of ${sum.total_quotations || 0} total quotations</div></div>
          <div class="stat-card"><div class="stat-label">Unpaid Invoices</div><div class="stat-value" style="color:#b45309;">${sum.unpaid_invoices || 0}</div><div class="stat-subtext">${sum.paid_invoices || 0} settled invoices</div></div>
          <div class="stat-card"><div class="stat-label">Total Billed</div><div class="stat-value">${fmtMoney(sum.total_invoiced || 0)}</div><div class="stat-subtext">Collected: ${fmtMoney(sum.total_collected || 0)}</div></div>
          <div class="stat-card"><div class="stat-label">Outstanding Receivable</div><div class="stat-value" style="color:#b91c1c;">${fmtMoney(sum.outstanding_balance || 0)}</div><div class="stat-subtext">Pending collection</div></div>
        </div>
      `;
    } else {
      // Director & Admin
      container.innerHTML = `
        <div class="role-dashboard-banner">
          <div>
            <h3 style="margin:0 0 4px 0; color:var(--primary);">${esc(role)} Executive Command Summary</h3>
            <p style="margin:0; font-size:0.85rem; color:var(--text-muted);">Company-wide visibility across staff daily updates, pending approvals, billing performance, and system governance.</p>
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" onclick="navigateTo('work-updates')">📋 Team Work Updates (${sum.today_work_updates_count || 0} today)</button>
            <button class="btn btn-gold btn-sm" onclick="navigateTo('approvals')">✅ Pending Approvals (${sum.pending_approvals || 0})</button>
            ${role === 'Admin' ? `<button class="btn btn-secondary btn-sm" onclick="window.PortalEnhancements.downloadDbBackup()">🗄️ Backup DB</button>` : ''}
          </div>
        </div>
        <div class="role-kpi-grid">
          <div class="stat-card"><div class="stat-label">Today's Work Logs</div><div class="stat-value" style="color:var(--primary);">${sum.today_work_updates_count || 0}</div><div class="stat-subtext">${sum.pending_work_reviews || 0} awaiting review</div></div>
          <div class="stat-card"><div class="stat-label">Pending Quote Approvals</div><div class="stat-value" style="color:#b45309;">${sum.pending_approvals || 0}</div><div class="stat-subtext">Ready for Director sign-off</div></div>
          <div class="stat-card"><div class="stat-label">Outstanding Receivables</div><div class="stat-value">${fmtMoney(sum.outstanding_balance || 0)}</div><div class="stat-subtext">${sum.unpaid_invoices || 0} unpaid invoices</div></div>
          <div class="stat-card"><div class="stat-label">Total Staff &amp; Interns</div><div class="stat-value">${(sum.employees || 0) + (sum.interns || 0)}</div><div class="stat-subtext">${sum.employees || 0} staff • ${sum.interns || 0} interns</div></div>
        </div>
      `;
    }
  }

  function getNormRole(rawRole) {
    const r = String(rawRole || window.State?.currentUser?.normalized_role || window.State?.currentUser?.role || 'Staff').trim();
    if (r === 'Super Admin' || r === 'Admin' || r === 'System Administrator') return 'Admin';
    return r;
  }

  function scrollToGmailSettings() {
    if (typeof window.navigateTo === 'function') window.navigateTo('settings', 'tab-admin');
    setTimeout(() => {
      const el = document.getElementById('form-admin-email-settings');
      if (el) {
        el.style.display = '';
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.getElementById('smtp-pass')?.focus();
      }
    }, 180);
  }

  // =========================================================================
  // 2. DAILY WORK UPDATES, TASKS & ANNOUNCEMENTS
  // =========================================================================
  async function loadWorkUpdates(filters = null) {
    if (!window.State?.authToken) return;
    const role = getNormRole();
    const isReviewer = ['Admin', 'Director', 'HR Manager'].includes(role);

    const dateInput = document.getElementById('wu-date');
    if (dateInput && !dateInput.value) dateInput.value = todayISO();

    document.getElementById('wu-compliance-panel')?.classList.toggle('hidden', !isReviewer);
    document.getElementById('btn-open-assign-task')?.classList.toggle('hidden', !isReviewer);
    document.getElementById('btn-open-post-announcement')?.classList.toggle('hidden', !isReviewer);

    const qs = new URLSearchParams();
    if (filters) {
      if (filters.employee) qs.set('employee', filters.employee);
      if (filters.department) qs.set('department', filters.department);
      if (filters.date) { qs.set('date_from', filters.date); qs.set('date_to', filters.date); }
      if (filters.status) qs.set('status', filters.status);
    }

    const [wuRes, tasksRes, annRes] = await Promise.all([
      window.API.get('/api/work-updates' + (qs.toString() ? `?${qs.toString()}` : '')),
      window.API.get('/api/tasks'),
      window.API.get('/api/announcements')
    ]);

    PEState.workUpdates = wuRes?.updates || [];
    PEState.tasks = tasksRes?.tasks || [];
    PEState.announcements = annRes?.announcements || [];

    if (isReviewer && wuRes) {
      const missing = wuRes.pending_today || [];
      const overdue = wuRes.overdue_drafts_count || 0;
      const badge = document.getElementById('wu-missing-count-badge');
      const listEl = document.getElementById('wu-missing-staff-list');
      if (badge) {
        badge.textContent = `${missing.length} Pending Today • ${overdue} Overdue Drafts`;
        badge.className = `status-badge ${missing.length > 0 ? 'pending' : 'approved'}`;
      }
      if (listEl) {
        if (missing.length === 0) {
          listEl.innerHTML = `<strong style="color:var(--primary);">All active staff members have submitted their daily work update for ${todayISO()}.</strong>`;
        } else {
          listEl.innerHTML = `<strong>Pending submission today (${todayISO()}):</strong> ` +
            missing.map(s => `<span class="code-pill" style="margin:2px;">${esc(s.name)} (${esc(s.department || 'Staff')})</span>`).join(' ');
        }
      }
    }

    renderWorkUpdatesTable();
    renderTasksList();
    renderAnnouncementsList();
  }

  function renderWorkUpdatesTable() {
    const tbody = document.getElementById('table-work-updates');
    if (!tbody) return;
    const user = window.State.currentUser || {};
    const role = getNormRole(user.role);
    const canApprove = ['Admin', 'Director', 'HR Manager'].includes(role);

    if (!PEState.workUpdates.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:1.5rem; color:var(--text-muted);">No daily work updates found for the selected filter.</td></tr>';
      return;
    }

    tbody.innerHTML = PEState.workUpdates.map(u => {
      const isOwner = Number(u.user_id) === Number(user.id);
      const isEditableState = u.status === 'Draft' || u.status === 'Needs Revision';
      const canEdit = isOwner && isEditableState;
      const canDelete = (isOwner && u.status === 'Draft') || role === 'Admin';
      const canReview = canApprove && u.status === 'Submitted';

      return `
        <tr>
          <td style="white-space:nowrap;"><b>${esc(u.work_date)}</b></td>
          <td><b>${esc(u.employee_name)}</b><br><small style="color:var(--text-muted);">${esc(u.department || '-')} • ${esc(u.employee_code || '')}</small></td>
          <td>${esc(u.project_task || '-')}</td>
          <td style="max-width:340px; font-size:0.8rem;">
            <div><strong>Completed:</strong> ${esc(u.work_completed)}</div>
            ${u.work_in_progress ? `<div style="color:var(--text-muted);"><strong>In Progress:</strong> ${esc(u.work_in_progress)}</div>` : ''}
            ${u.pending_work ? `<div style="color:var(--text-muted);"><strong>Pending:</strong> ${esc(u.pending_work)}</div>` : ''}
            ${u.challenges ? `<div style="color:#b91c1c;"><strong>Challenges:</strong> ${esc(u.challenges)}</div>` : ''}
            ${u.next_day_plan ? `<div style="color:var(--text-muted);"><strong>Next Day:</strong> ${esc(u.next_day_plan)}</div>` : ''}
            ${u.review_comments ? `<div style="color:var(--primary); margin-top:3px;"><strong>Review Note (${esc(u.reviewed_by || '')}):</strong> ${esc(u.review_comments)}</div>` : ''}
          </td>
          <td><b>${Number(u.hours_worked || 0).toFixed(2)}h</b></td>
          <td>${(u.attachments && u.attachments.length) ? `<span class="code-pill">📎 ${u.attachments.length}</span>` : '-'}</td>
          <td><span class="status-badge ${String(u.status || 'draft').toLowerCase().replace(/\s+/g, '-')}">${esc(u.status || 'Draft')}</span></td>
          <td style="display:flex; flex-wrap:wrap; gap:4px;">
            ${canEdit ? `<button class="btn btn-secondary btn-xs" onclick="window.PortalEnhancements.editWorkUpdate(${u.id})">Edit</button>` : ''}
            ${canReview ? `<button class="btn btn-primary btn-xs" onclick="window.PortalEnhancements.reviewWorkUpdate(${u.id}, 'Approved')">Approve</button>` : ''}
            ${canReview ? `<button class="btn btn-gold btn-xs" onclick="window.PortalEnhancements.reviewWorkUpdate(${u.id}, 'Needs Revision')">Request Revision</button>` : ''}
            ${canDelete ? `<button class="btn btn-secondary btn-xs" onclick="window.PortalEnhancements.deleteWorkUpdate(${u.id})" title="Delete">🗑️</button>` : ''}
          </td>
        </tr>
      `;
    }).join('');
  }

  function editWorkUpdate(id) {
    const u = PEState.workUpdates.find(x => Number(x.id) === Number(id));
    if (!u) return;
    document.getElementById('wu-edit-id').value = u.id;
    document.getElementById('wu-form-title').textContent = `Edit Draft Update (${u.work_date})`;
    document.getElementById('wu-date').value = u.work_date || todayISO();
    document.getElementById('wu-project').value = u.project_task || '';
    document.getElementById('wu-hours').value = u.hours_worked || 8;
    document.getElementById('wu-completed').value = u.work_completed || '';
    document.getElementById('wu-in-progress').value = u.work_in_progress || '';
    document.getElementById('wu-blockers').value = u.challenges || '';
    document.getElementById('wu-plan-tomorrow').value = u.next_day_plan || '';
    document.getElementById('wu-attachments').value = Array.isArray(u.attachments) ? u.attachments.join(', ') : '';
    document.getElementById('wu-notes').value = u.pending_work || '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetWorkUpdateForm() {
    document.getElementById('form-work-update')?.reset();
    const editId = document.getElementById('wu-edit-id');
    if (editId) editId.value = '';
    const title = document.getElementById('wu-form-title');
    if (title) title.textContent = 'Submit Daily Work Update';
    const dateInput = document.getElementById('wu-date');
    if (dateInput) dateInput.value = todayISO();
    const hoursInput = document.getElementById('wu-hours');
    if (hoursInput) hoursInput.value = '8';
  }

  async function submitWorkUpdate(submitNow = true) {
    const editId = document.getElementById('wu-edit-id')?.value;
    const rawAtt = String(document.getElementById('wu-attachments')?.value || '').trim();
    const attachments = rawAtt ? rawAtt.split(',').map(s => s.trim()).filter(Boolean) : [];

    const payload = {
      work_date: document.getElementById('wu-date')?.value || todayISO(),
      project_task: document.getElementById('wu-project')?.value?.trim() || 'Daily Operations',
      work_completed: document.getElementById('wu-completed')?.value?.trim() || '',
      work_in_progress: document.getElementById('wu-in-progress')?.value?.trim() || '',
      pending_work: document.getElementById('wu-notes')?.value?.trim() || '',
      challenges: document.getElementById('wu-blockers')?.value?.trim() || '',
      hours_worked: parseFloat(document.getElementById('wu-hours')?.value || '8'),
      next_day_plan: document.getElementById('wu-plan-tomorrow')?.value?.trim() || '',
      attachments,
      submit_now: Boolean(submitNow)
    };

    if (!payload.work_completed) {
      showWuStatus('Please describe the tasks completed today before saving.', true);
      return;
    }

    const res = editId
      ? await window.API.put(`/api/work-updates/${editId}`, payload)
      : await window.API.post('/api/work-updates', payload);

    if (res && res.ok) {
      showWuStatus(submitNow ? 'Daily work update submitted successfully!' : 'Work update saved as Draft.');
      resetWorkUpdateForm();
      await loadWorkUpdates();
      loadRoleDashboard();
    } else {
      showWuStatus(res?.error || 'Failed to save daily work update.', true);
    }
  }

  async function reviewWorkUpdate(id, decision) {
    const comments = prompt(`Optional review remarks for marking this update as "${decision}":`, '') ?? '';
    const res = await window.API.post(`/api/work-updates/${id}/review`, { decision, comments });
    if (res && res.ok) {
      showWuStatus(`Work update marked as ${decision}.`);
      await loadWorkUpdates();
    } else {
      showWuStatus(res?.error || 'Failed to review work update.', true);
    }
  }

  async function deleteWorkUpdate(id) {
    if (!confirm('Delete this draft work update?')) return;
    const res = await window.API.delete(`/api/work-updates/${id}`);
    if (res && res.ok) {
      showWuStatus('Work update deleted.');
      await loadWorkUpdates();
    } else {
      showWuStatus(res?.error || 'Cannot delete this work update.', true);
    }
  }

  function renderTasksList() {
    const box = document.getElementById('wu-tasks-list');
    if (!box) return;
    if (!PEState.tasks.length) {
      box.innerHTML = '<p style="color:var(--text-muted); font-size:0.84rem; margin:0;">No assigned tasks at the moment.</p>';
      return;
    }
    box.innerHTML = PEState.tasks.slice(0, 8).map(t => `
      <div style="border:1px solid var(--border-color); border-radius:8px; padding:0.65rem 0.8rem; background:var(--bg-surface-subtle);">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
          <strong style="font-size:0.86rem;">${esc(t.title)}</strong>
          <span class="status-badge ${t.status === 'Completed' ? 'approved' : (t.priority === 'High' || t.priority === 'Urgent' ? 'rejected' : 'pending')}">${esc(t.status)}</span>
        </div>
        <div style="font-size:0.78rem; color:var(--text-muted); margin-top:3px;">
          ${esc(t.employee_name || '')} ${t.project ? `• ${esc(t.project)}` : ''} ${t.due_date ? `• Due ${esc(t.due_date)}` : ''}
        </div>
        ${t.description ? `<div style="font-size:0.8rem; margin-top:4px;">${esc(t.description)}</div>` : ''}
        ${t.status !== 'Completed' ? `
          <div style="margin-top:6px; display:flex; gap:6px;">
            <button type="button" class="btn btn-primary btn-xs" onclick="window.PortalEnhancements.updateTaskStatus(${t.id}, 'Completed')">✓ Mark Done</button>
            ${t.status === 'Pending' ? `<button type="button" class="btn btn-secondary btn-xs" onclick="window.PortalEnhancements.updateTaskStatus(${t.id}, 'In Progress')">Start</button>` : ''}
          </div>
        ` : ''}
      </div>
    `).join('');
  }

  async function updateTaskStatus(taskId, status) {
    const res = await window.API.put(`/api/tasks/${taskId}`, { status });
    if (res && res.ok) {
      await loadWorkUpdates();
    } else {
      alert(res?.error || 'Failed to update task');
    }
  }

  function renderAnnouncementsList() {
    const box = document.getElementById('wu-announcements-list');
    if (!box) return;
    if (!PEState.announcements.length) {
      box.innerHTML = '<p style="color:var(--text-muted); font-size:0.84rem; margin:0;">No company announcements yet.</p>';
      return;
    }
    box.innerHTML = PEState.announcements.slice(0, 6).map(a => `
      <div style="border-left:3px solid var(--primary); padding:0.5rem 0.75rem; background:var(--bg-surface-subtle); border-radius:0 6px 6px 0;">
        <div style="display:flex; justify-content:space-between; gap:0.4rem;">
          <strong style="font-size:0.85rem;">${esc(a.title)}</strong>
          <small style="color:var(--text-muted);">${esc((a.created_at || '').substring(0, 10))}</small>
        </div>
        <p style="margin:3px 0 0 0; font-size:0.8rem; color:var(--text-muted);">${esc(a.body)}</p>
      </div>
    `).join('');
  }

  // =========================================================================
  // 3. HR STAFF LOGIN ACCOUNTS
  // =========================================================================
  async function loadStaffAccounts() {
    const tbody = document.getElementById('table-hr-staff-accounts');
    if (!tbody || !window.State?.authToken) return;
    const res = await window.API.get('/api/hr/staff-accounts');
    if (!res || !res.ok) return;
    PEState.staffAccounts = res.accounts || [];

    if (!PEState.staffAccounts.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:1.5rem; color:var(--text-muted);">No staff login accounts found.</td></tr>';
      return;
    }
    tbody.innerHTML = PEState.staffAccounts.map(u => `
      <tr>
        <td><code>${esc(u.username)}</code></td>
        <td><b>${esc(u.name)}</b></td>
        <td>${u.employee_code ? `<span class="code-pill">${esc(u.employee_code)}</span>` : '-'}</td>
        <td><span class="status-badge active">${esc(u.role)}</span></td>
        <td>${esc(u.department || '-')}</td>
        <td style="font-size:0.8rem;">${esc(u.email || '-')}</td>
        <td><span class="status-badge ${u.status === 'Active' ? 'delivered' : 'rejected'}">${esc(u.status || 'Active')}</span></td>
      </tr>
    `).join('');
  }

  async function openCreateStaffAccountModal() {
    if (!window.State.employees || !window.State.employees.length) {
      const emps = await window.API.get('/api/employees');
      if (Array.isArray(emps)) window.State.employees = emps;
    }
    const sel = document.getElementById('hr-sa-employee');
    if (sel) {
      sel.innerHTML = '<option value="">-- Select Employee to Auto-Fill --</option>' +
        (window.State.employees || []).map(e =>
          `<option value="${e.id}">${esc(e.name)} (${esc(e.employee_code)}) — ${esc(e.department)}</option>`
        ).join('');
    }
    document.getElementById('form-hr-staff-account')?.reset();
    window.openModal('modal-hr-staff-account');
  }

  // =========================================================================
  // 4. DYNAMIC & EDITABLE BILLING SYSTEM (QUOTATIONS, INVOICES, CREDIT NOTES)
  // =========================================================================
  async function openBillingEditor(mode = 'quotation', editId = null, presetCustomerId = null) {
    if (!window.State.customers || !window.State.customers.length) {
      const custs = await window.API.get('/api/customers');
      if (Array.isArray(custs)) window.State.customers = custs;
    }

    const modeEl = document.getElementById('be-mode');
    const idEl = document.getElementById('be-edit-id');
    const titleEl = document.getElementById('billing-editor-title');
    const validLabel = document.getElementById('be-valid-due-label');
    const custSelect = document.getElementById('be-customer-select');

    modeEl.value = mode;
    idEl.value = editId ? String(editId) : '';
    titleEl.textContent = editId
      ? (mode === 'invoice' ? 'Edit Draft Invoice' : 'Edit Quotation')
      : (mode === 'invoice' ? 'Create New Dynamic Invoice' : 'Create New Dynamic Quotation');
    validLabel.textContent = mode === 'invoice' ? 'Payment Due Date *' : 'Valid Until Date *';

    if (custSelect) {
      custSelect.innerHTML = '<option value="">-- Custom / Manual Client Entry --</option>' +
        (window.State.customers || []).map(c =>
          `<option value="${c.id}">[${esc(c.category || 'Other')}] ${esc(c.name)} (${esc(c.customer_code)})</option>`
        ).join('');
    }

    const today = todayISO();
    const plus30 = new Date(Date.now() + 30 * 86400000).toISOString().substring(0, 10);

    document.getElementById('form-billing-editor')?.reset();
    document.getElementById('be-issue-date').value = today;
    document.getElementById('be-valid-due-date').value = plus30;
    document.getElementById('be-status').value = mode === 'invoice' ? 'Draft' : 'Draft';
    document.getElementById('be-discount-amount').value = '0';
    document.getElementById('be-additional-charges').value = '0';

    if (editId) {
      const list = mode === 'invoice' ? window.State.invoices : window.State.quotations;
      const rec = (list || []).find(r => Number(r.id) === Number(editId));
      if (!rec) {
        alert('Record not found. Refreshing list...');
        return;
      }
      if (mode === 'invoice' && (Boolean(rec.finalized_at) || ['Sent', 'Paid', 'Partially Paid', 'Overdue'].includes(rec.status))) {
        alert('This invoice is finalized and locked. Use "Credit Note" to record a controlled adjustment.');
        return;
      }

      if (custSelect && rec.customer_id) custSelect.value = String(rec.customer_id);
      document.getElementById('be-client-type').value = rec.customer_category || rec.category || 'School';
      document.getElementById('be-client-name').value = rec.customer_name || '';
      document.getElementById('be-client-contact').value = rec.contact_details || '';
      document.getElementById('be-client-email').value = rec.client_email || '';
      document.getElementById('be-client-phone').value = rec.client_phone || '';
      document.getElementById('be-client-address').value = rec.billing_address || '';
      document.getElementById('be-project-title').value = rec.project_title || '';
      document.getElementById('be-issue-date').value = (rec.quote_date || rec.invoice_date || today).substring(0, 10);
      document.getElementById('be-valid-due-date').value = (rec.valid_until || rec.due_date || plus30).substring(0, 10);
      document.getElementById('be-status').value = rec.status || 'Draft';
      document.getElementById('be-discount-amount').value = String(rec.discount_value || 0);
      document.getElementById('be-additional-charges').value = String(rec.additional_charges || 0);
      document.getElementById('be-terms').value = rec.commercial_terms || rec.payment_terms || '';
      document.getElementById('be-notes').value = rec.notes || '';

      let items = [];
      try {
        items = Array.isArray(rec.line_items) ? rec.line_items : JSON.parse(rec.line_items_json || '[]');
      } catch (_) { items = []; }

      PEState.billingItems = items.length ? items.map(normalizeItemForEditor) : [defaultBillingRow()];
    } else {
      PEState.billingItems = [defaultBillingRow()];
      if (presetCustomerId && custSelect) {
        custSelect.value = String(presetCustomerId);
        fillClientFieldsFromSelect(presetCustomerId);
      }
    }

    renderBillingLineItems();
    window.openModal('modal-billing-editor');
  }

  function defaultBillingRow() {
    return { description: '', unit: 'Unit', qty: 1, unit_price: 0, discount: 0, tax_rate: 0 };
  }

  function normalizeItemForEditor(it) {
    return {
      description: it.description || it.grade || it.name || '',
      unit: it.unit || 'Unit',
      qty: Number(it.qty ?? it.strength ?? 1),
      unit_price: Number(it.unit_price ?? it.fee ?? it.rate ?? 0),
      discount: Number(it.discount || 0),
      tax_rate: Number(it.tax_rate || 0)
    };
  }

  function fillClientFieldsFromSelect(customerId) {
    const c = (window.State.customers || []).find(x => Number(x.id) === Number(customerId));
    if (!c) return;
    document.getElementById('be-client-type').value = ['School', 'Farmer', 'Other'].includes(c.category) ? c.category : 'Other';
    document.getElementById('be-client-name').value = c.name || '';
    document.getElementById('be-client-contact').value = c.contact_person || '';
    document.getElementById('be-client-email').value = c.email || '';
    document.getElementById('be-client-phone').value = c.phone || '';
    document.getElementById('be-client-address').value = [c.address, c.district, c.state].filter(Boolean).join(', ');
  }

  function renderBillingLineItems() {
    const tbody = document.getElementById('be-line-items-body');
    if (!tbody) return;
    tbody.innerHTML = PEState.billingItems.map((row, idx) => {
      const gross = round2((Number(row.qty) || 0) * (Number(row.unit_price) || 0));
      const disc = Math.min(gross, Math.max(0, round2(row.discount || 0)));
      const taxable = round2(gross - disc);
      const tax = round2((taxable * (Number(row.tax_rate) || 0)) / 100);
      const lineTotal = round2(taxable + tax);
      return `
        <tr data-row-idx="${idx}">
          <td>${idx + 1}</td>
          <td><input type="text" data-field="description" value="${esc(row.description)}" placeholder="Item / Service description" required></td>
          <td><input type="text" data-field="unit" value="${esc(row.unit || 'Unit')}" placeholder="Unit"></td>
          <td><input type="number" step="0.01" min="0" data-field="qty" value="${row.qty}"></td>
          <td><input type="number" step="0.01" min="0" data-field="unit_price" value="${row.unit_price}"></td>
          <td><input type="number" step="0.01" min="0" data-field="discount" value="${row.discount}" title="Item discount (₹)"></td>
          <td><input type="number" step="0.01" min="0" max="100" data-field="tax_rate" value="${row.tax_rate}" title="GST / Tax (%)"></td>
          <td style="font-weight:700; white-space:nowrap;" class="be-line-total-cell">${fmtMoney(lineTotal)}</td>
          <td style="white-space:nowrap;">
            <button type="button" class="btn btn-secondary btn-xs" onclick="window.PortalEnhancements.moveBillingRow(${idx}, -1)" title="Move Up">↑</button>
            <button type="button" class="btn btn-secondary btn-xs" onclick="window.PortalEnhancements.moveBillingRow(${idx}, 1)" title="Move Down">↓</button>
            <button type="button" class="btn btn-secondary btn-xs" onclick="window.PortalEnhancements.removeBillingRow(${idx})" title="Remove">✕</button>
          </td>
        </tr>
      `;
    }).join('');
    recalcBillingTotals();
  }

  function recalcBillingTotals() {
    let grossSub = 0;
    let itemDisc = 0;
    let rawItemTax = 0;
    const rows = document.querySelectorAll('#be-line-items-body tr');
    rows.forEach((tr, idx) => {
      const it = PEState.billingItems[idx];
      if (!it) return;
      const gross = round2((Number(it.qty) || 0) * (Number(it.unit_price) || 0));
      const disc = Math.min(gross, Math.max(0, round2(it.discount || 0)));
      const taxable = round2(gross - disc);
      const tax = round2((taxable * (Number(it.tax_rate) || 0)) / 100);
      const lineTotal = round2(taxable + tax);
      grossSub = round2(grossSub + gross);
      itemDisc = round2(itemDisc + disc);
      rawItemTax = round2(rawItemTax + tax);
      const cell = tr.querySelector('.be-line-total-cell');
      if (cell) cell.textContent = fmtMoney(lineTotal);
    });

    const afterItemDisc = round2(grossSub - itemDisc);
    const extraDisc = Math.min(afterItemDisc, round2(Math.max(0, parseFloat(document.getElementById('be-discount-amount')?.value || '0') || 0)));
    const charges = round2(Math.max(0, parseFloat(document.getElementById('be-additional-charges')?.value || '0') || 0));
    const totalDisc = round2(itemDisc + extraDisc);
    const taxableAmt = Math.max(0, round2(grossSub - totalDisc));
    const taxScale = afterItemDisc > 0 ? (taxableAmt / afterItemDisc) : 1;
    const totalTax = round2(rawItemTax * taxScale);
    const grandTotal = round2(taxableAmt + totalTax + charges);

    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set('be-sum-subtotal', fmtMoney(grossSub));
    set('be-sum-discount', '- ' + fmtMoney(totalDisc));
    set('be-sum-taxable', fmtMoney(taxableAmt));
    set('be-sum-tax', fmtMoney(totalTax));
    set('be-sum-charges', fmtMoney(charges));
    set('be-sum-grand', fmtMoney(grandTotal));
  }

  function addBillingRow() {
    PEState.billingItems.push(defaultBillingRow());
    renderBillingLineItems();
  }

  function removeBillingRow(idx) {
    if (PEState.billingItems.length <= 1) {
      alert('At least one line item is required.');
      return;
    }
    PEState.billingItems.splice(idx, 1);
    renderBillingLineItems();
  }

  function moveBillingRow(idx, delta) {
    const target = idx + delta;
    if (target < 0 || target >= PEState.billingItems.length) return;
    const tmp = PEState.billingItems[idx];
    PEState.billingItems[idx] = PEState.billingItems[target];
    PEState.billingItems[target] = tmp;
    renderBillingLineItems();
  }

  async function saveBillingEditorForm(e) {
    e.preventDefault();
    const mode = document.getElementById('be-mode').value;
    const editId = document.getElementById('be-edit-id').value;
    const custVal = document.getElementById('be-customer-select')?.value;

    const validItems = PEState.billingItems.filter(it => String(it.description || '').trim());
    if (!validItems.length) {
      alert('Please enter at least one line item with a description.');
      return;
    }

    const clientType = document.getElementById('be-client-type').value;
    const payload = {
      customer_id: custVal ? parseInt(custVal, 10) : null,
      customer_category: clientType,
      category: clientType,
      customer_name: document.getElementById('be-client-name').value.trim(),
      contact_details: document.getElementById('be-client-contact').value.trim(),
      client_email: document.getElementById('be-client-email').value.trim(),
      client_phone: document.getElementById('be-client-phone').value.trim(),
      billing_address: document.getElementById('be-client-address').value.trim(),
      project_title: document.getElementById('be-project-title').value.trim(),
      quote_date: document.getElementById('be-issue-date').value,
      invoice_date: document.getElementById('be-issue-date').value,
      valid_until: document.getElementById('be-valid-due-date').value,
      due_date: document.getElementById('be-valid-due-date').value,
      status: document.getElementById('be-status').value,
      line_items: validItems,
      discount_type: 'flat',
      discount_value: parseFloat(document.getElementById('be-discount-amount').value || '0') || 0,
      additional_charges: parseFloat(document.getElementById('be-additional-charges').value || '0') || 0,
      commercial_terms: document.getElementById('be-terms').value.trim(),
      payment_terms: document.getElementById('be-terms').value.trim(),
      notes: document.getElementById('be-notes').value.trim()
    };

    let res;
    if (mode === 'invoice') {
      res = editId
        ? await window.API.put(`/api/invoices/${editId}`, payload)
        : await window.API.post('/api/invoices', payload);
    } else {
      res = editId
        ? await window.API.put(`/api/quotations/${editId}`, payload)
        : await window.API.post('/api/quotations', payload);
    }

    if (res && res.ok) {
      const ref = res.quote_no || res.invoice_no || '';
      alert(`${mode === 'invoice' ? 'Invoice' : 'Quotation'} saved successfully${ref ? `: ${ref}` : ''}!`);
      window.closeModal('modal-billing-editor');
      if (typeof window.loadSales === 'function') await window.loadSales();
      if (typeof window.loadDashboard === 'function') window.loadDashboard();
    } else {
      alert(`Error saving ${mode}: ${res?.error || 'Server error'}`);
    }
  }

  async function duplicateQuotation(quoteId) {
    if (!confirm('Duplicate this quotation into a new Draft quotation with a fresh sequential number?')) return;
    const res = await window.API.post(`/api/quotations/${quoteId}/duplicate`, {});
    if (res && res.ok) {
      alert(`Quotation duplicated as ${res.quote_no}!`);
      if (typeof window.loadSales === 'function') await window.loadSales();
    } else {
      alert(`Error duplicating quotation: ${res?.error || 'Failed'}`);
    }
  }

  async function finalizeInvoice(invoiceId, invoiceNo) {
    if (!confirm(`Finalize and lock Invoice ${invoiceNo}?\n\nOnce finalized, direct financial edits are blocked. Any future adjustments must be recorded via a Credit Note.`)) return;
    const res = await window.API.post(`/api/invoices/${invoiceId}/finalize`, {});
    if (res && res.ok) {
      alert(`Invoice ${invoiceNo} is now finalized and locked.`);
      if (typeof window.loadSales === 'function') await window.loadSales();
    } else {
      alert(`Error finalizing invoice: ${res?.error || 'Failed'}`);
    }
  }

  function openCreditNoteModal(invoiceId) {
    const inv = (window.State.invoices || []).find(i => Number(i.id) === Number(invoiceId));
    if (!inv) return;
    document.getElementById('cn-invoice-id').value = String(inv.id);
    document.getElementById('cn-invoice-summary').innerHTML =
      `Invoice <strong>${esc(inv.invoice_no)}</strong> (${esc(inv.customer_name)}) • Total: <strong>${fmtMoney(inv.total_amount)}</strong> • Balance: <strong>${fmtMoney(inv.balance)}</strong>`;
    document.getElementById('cn-amount').value = '';
    document.getElementById('cn-reason').value = '';
    window.openModal('modal-credit-note');
  }

  async function openClientBillingHistory(customerId) {
    const body = document.getElementById('cbh-body');
    const title = document.getElementById('cbh-title');
    if (body) body.innerHTML = '<p style="color:var(--text-muted);">Loading billing history...</p>';
    window.openModal('modal-client-billing-history');

    const res = await window.API.get(`/api/customers/${customerId}/billing-history`);
    if (!res || !res.ok) {
      if (body) body.innerHTML = `<p style="color:#b91c1c;">${esc(res?.error || 'Failed to load billing history.')}</p>`;
      return;
    }

    const c = res.customer;
    const sum = res.summary || {};
    if (title) title.textContent = `Billing History — ${c.name} (${c.customer_code})`;

    if (body) {
      body.innerHTML = `
        <div class="role-kpi-grid" style="margin-bottom:1rem;">
          <div class="stat-card"><div class="stat-label">Quotations</div><div class="stat-value">${(res.quotations || []).length}</div></div>
          <div class="stat-card"><div class="stat-label">Total Billed</div><div class="stat-value">${fmtMoney(sum.total_billed || 0)}</div></div>
          <div class="stat-card"><div class="stat-label">Total Paid</div><div class="stat-value" style="color:var(--primary);">${fmtMoney(sum.total_paid || 0)}</div></div>
          <div class="stat-card"><div class="stat-label">Balance Due</div><div class="stat-value" style="color:#b91c1c;">${fmtMoney(sum.outstanding_balance || 0)}</div></div>
        </div>
        <h4 style="margin:0.75rem 0 0.4rem;">Quotations (${(res.quotations || []).length})</h4>
        <div class="table-responsive" style="margin-bottom:1rem;">
          <table class="enterprise-table">
            <thead><tr><th>Quote No</th><th>Date</th><th>Title</th><th>Amount</th><th>Status</th><th>PDF</th></tr></thead>
            <tbody>
              ${(res.quotations || []).length === 0 ? '<tr><td colspan="6" style="text-align:center; color:var(--text-muted);">No quotations</td></tr>' :
                res.quotations.map(q => `<tr><td><span class="code-pill">${esc(q.quote_no)}</span></td><td>${esc(q.quote_date)}</td><td>${esc(q.project_title)}</td><td><b>${fmtMoney(q.total_amount)}</b></td><td><span class="status-badge">${esc(q.status)}</span></td><td><button class="btn btn-secondary btn-xs" onclick="window.PortalEnhancements.downloadPdf('quotation', ${q.id}, '${esc(q.quote_no)}')">PDF</button></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
        <h4 style="margin:0.75rem 0 0.4rem;">Invoices (${(res.invoices || []).length})</h4>
        <div class="table-responsive" style="margin-bottom:1rem;">
          <table class="enterprise-table">
            <thead><tr><th>Invoice No</th><th>Date</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead>
            <tbody>
              ${(res.invoices || []).length === 0 ? '<tr><td colspan="6" style="text-align:center; color:var(--text-muted);">No invoices</td></tr>' :
                res.invoices.map(i => `<tr><td><span class="code-pill">${esc(i.invoice_no)}</span></td><td>${esc(i.invoice_date)}</td><td><b>${fmtMoney(i.total_amount)}</b></td><td>${fmtMoney(i.amount_paid)}</td><td><b>${fmtMoney(i.balance)}</b></td><td><span class="status-badge">${esc(i.status)}</span></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
        <h4 style="margin:0.75rem 0 0.4rem;">Payments (${(res.payments || []).length}) &amp; Credit Notes (${(res.credit_notes || []).length})</h4>
        <div class="table-responsive">
          <table class="enterprise-table">
            <thead><tr><th>Reference</th><th>Type</th><th>Date</th><th>Amount</th><th>Mode / Reason</th></tr></thead>
            <tbody>
              ${([...(res.payments || []).map(p => ({ ref: p.receipt_no, type: 'Payment Receipt', date: p.payment_date, amt: p.amount, note: p.payment_mode })),
                 ...(res.credit_notes || []).map(cn => ({ ref: cn.credit_note_no, type: 'Credit Note', date: (cn.created_at || '').substring(0, 10), amt: -cn.adjustment_amount, note: cn.reason }))].length === 0)
                ? '<tr><td colspan="5" style="text-align:center; color:var(--text-muted);">No payments or credit notes recorded</td></tr>'
                : [...(res.payments || []).map(p => ({ ref: p.receipt_no, type: 'Payment Receipt', date: p.payment_date, amt: p.amount, note: p.payment_mode })),
                   ...(res.credit_notes || []).map(cn => ({ ref: cn.credit_note_no, type: 'Credit Note', date: (cn.created_at || '').substring(0, 10), amt: -cn.adjustment_amount, note: cn.reason }))]
                  .map(r => `<tr><td><code>${esc(r.ref)}</code></td><td>${esc(r.type)}</td><td>${esc(r.date)}</td><td><b>${fmtMoney(r.amt)}</b></td><td>${esc(r.note)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      `;
    }
  }

  // =========================================================================
  // 5. REAL SERVER-GENERATED A4 PDF DOWNLOAD & EXACT INLINE PDF PREVIEW
  // =========================================================================
  async function fetchPdfBlob(type, id) {
    const res = await fetch(`/api/pdf/${encodeURIComponent(type)}/${encodeURIComponent(id)}`, {
      headers: { ...(window.State.authToken ? { 'Authorization': `Bearer ${window.State.authToken}` } : {}) }
    });
    if (res.status === 401) {
      if (typeof window.handleSessionExpired === 'function') window.handleSessionExpired();
      throw new Error('Session expired');
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      throw new Error(err.error || `Failed to generate PDF (HTTP ${res.status})`);
    }
    return await res.blob();
  }

  async function downloadPdf(type, id, ref = 'AgriGuardian_Document') {
    try {
      const blob = await fetchPdfBlob(type, id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${String(ref || 'AgriGuardian_Document').replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      alert(`PDF Download Error: ${err.message}`);
    }
  }

  function syncViewerToolbar() {
    PEState.exactPdfMode = false;
    if (PEState.exactPdfBlobUrl) {
      URL.revokeObjectURL(PEState.exactPdfBlobUrl);
      PEState.exactPdfBlobUrl = null;
    }
    const hasRecord = Boolean(window.State.activePreviewDoc && window.State.activePreviewDoc.id);
    const pdfToggleBtn = document.getElementById('btn-toggle-exact-pdf');
    const emailBtn = document.getElementById('btn-email-current-doc');
    if (pdfToggleBtn) {
      pdfToggleBtn.style.display = hasRecord ? '' : 'none';
      pdfToggleBtn.textContent = '👁️ Exact PDF View';
    }
    if (emailBtn) {
      emailBtn.style.display = hasRecord ? '' : 'none';
    }
  }

  async function toggleExactPdfPreview() {
    const active = window.State.activePreviewDoc;
    const container = document.getElementById('doc-preview-container');
    const btn = document.getElementById('btn-toggle-exact-pdf');
    if (!active || !active.id || !container) return;

    if (PEState.exactPdfMode) {
      PEState.exactPdfMode = false;
      if (PEState.exactPdfBlobUrl) {
        URL.revokeObjectURL(PEState.exactPdfBlobUrl);
        PEState.exactPdfBlobUrl = null;
      }
      container.innerHTML = active.htmlBackup || '';
      if (btn) btn.textContent = '👁️ Exact PDF View';
      return;
    }

    try {
      if (btn) btn.textContent = '⏳ Rendering PDF...';
      const blob = await fetchPdfBlob(active.type, active.id);
      PEState.exactPdfBlobUrl = URL.createObjectURL(blob);
      PEState.exactPdfMode = true;
      container.innerHTML = `<iframe class="pdf-inline-iframe" src="${PEState.exactPdfBlobUrl}" title="Exact Official A4 PDF Preview"></iframe>`;
      if (btn) btn.textContent = '📄 Sheet View';
    } catch (err) {
      if (btn) btn.textContent = '👁️ Exact PDF View';
      alert(`Could not load exact PDF preview: ${err.message}`);
    }
  }

  // =========================================================================
  // 6. DIRECT EMAIL COMPOSER WITH AUTO-ATTACHED PDF & PER-DOC EMAIL HISTORY
  // =========================================================================
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function showEmailFeedback(msg, isError = false) {
    const box = document.getElementById('em-feedback-alert');
    if (!box) return;
    if (!msg) {
      box.classList.add('hidden');
      box.textContent = '';
      return;
    }
    box.textContent = (isError ? '❌ ' : '✅ ') + msg;
    box.style.background = isError ? '#fef2f2' : '#ecfdf5';
    box.style.color = isError ? '#991b1b' : '#065f46';
    box.style.borderColor = isError ? '#fecaca' : '#a7f3d0';
    box.classList.remove('hidden');
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  let _isSendingEmail = false;
  async function submitEmailForm(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (_isSendingEmail) return false;

    const toEl = document.getElementById('em-to');
    const to = (toEl?.value || '').trim();
    const cc = (document.getElementById('em-cc')?.value || '').trim();
    const subject = (document.getElementById('em-subject')?.value || '').trim();
    const body = (document.getElementById('em-body')?.value || '').trim();
    const type = (document.getElementById('em-type')?.value || '').trim();
    const recordId = parseInt(document.getElementById('em-record-id')?.value || '', 10);

    if (!type || !recordId || Number.isNaN(recordId)) {
      const m = 'No saved document is linked to this email dialog. Please open Email from a saved document, quotation, invoice, or payment receipt row.';
      showEmailFeedback(m, true);
      alert(m);
      return false;
    }
    if (!to || !EMAIL_REGEX.test(to)) {
      const m = 'Please enter a valid recipient email address (e.g. name@example.com) before sending.';
      showEmailFeedback(m, true);
      toEl?.focus();
      return false;
    }
    if (!subject || !body) {
      showEmailFeedback('Email subject and message body cannot be empty.', true);
      return false;
    }

    _isSendingEmail = true;
    showEmailFeedback('');
    const btn = document.getElementById('btn-em-submit');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Generating PDF & Sending via Gmail...'; }
    try {
      const res = await window.API.post('/api/send-document-email', {
        type,
        record_id: recordId,
        to,
        cc,
        subject,
        body
      });
      if (res && res.ok) {
        const okMsg = `Email sent successfully from agriguardians@gmail.com to ${to} with attachment ${res.attachment || 'PDF'}!`;
        showEmailFeedback(okMsg, false);
        alert('✅ ' + okMsg);
        if (typeof window.loadEmails === 'function') window.loadEmails();
        loadDocumentEmailHistory(type, recordId);
      } else {
        const errMsg = res?.error || 'Gmail delivery failed. Please check Admin Control → Official AgriGuardian Gmail Configuration.';
        showEmailFeedback(errMsg, true);
        alert('❌ Email Delivery Failed:\n' + errMsg);
        if (typeof window.loadEmails === 'function') window.loadEmails();
        loadDocumentEmailHistory(type, recordId);
      }
    } catch (err) {
      const errMsg = `Unexpected error sending email: ${err.message}`;
      showEmailFeedback(errMsg, true);
      alert('❌ ' + errMsg);
    } finally {
      _isSendingEmail = false;
      if (btn) { btn.disabled = false; btn.textContent = '📧 Confirm & Send from agriguardians@gmail.com'; }
    }
    return false;
  }

  async function loadDocumentEmailHistory(type, recordId) {
    const listBox = document.getElementById('em-doc-history-list');
    if (!listBox) return;
    listBox.innerHTML = 'Loading email history...';
    const logs = await window.API.get(`/api/email-logs?record_type=${encodeURIComponent(type)}&record_id=${encodeURIComponent(recordId)}`);
    if (!Array.isArray(logs) || logs.length === 0) {
      listBox.innerHTML = '<span style="color:var(--text-muted);">No previous emails recorded for this document.</span>';
      return;
    }
    listBox.innerHTML = logs.slice(0, 6).map(m => {
      const ok = String(m.status || '').toLowerCase() === 'sent';
      return `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; padding:0.4rem 0; border-bottom:1px solid var(--border-color);">
          <div>
            <strong>${esc(m.recipient)}</strong>
            <span class="status-badge ${ok ? 'delivered' : 'rejected'}" style="margin-left:4px;">${esc(m.status)}</span>
            <small style="color:var(--text-muted); margin-left:6px;">${esc(m.sent_at || '')}</small>
            ${m.error_message ? `<div style="color:#991b1b; font-size:0.72rem; margin-top:2px;">${esc(m.error_message)}</div>` : ''}
          </div>
          ${!ok ? `<button type="button" class="btn btn-gold btn-xs" onclick="window.PortalEnhancements.resendFailedEmail(${m.id}, this)">🔄 Resend</button>` : ''}
        </div>
      `;
    }).join('');
  }

  async function openEmailComposer(type, recordId) {
    showEmailFeedback('');
    let res = null;
    try {
      const resp = await fetch(`/api/email-template/${encodeURIComponent(type)}/${encodeURIComponent(recordId)}`, {
        headers: window.API.headers()
      });
      if (resp.status === 401) {
        if (typeof window.handleSessionExpired === 'function') {
          window.handleSessionExpired('Your session expired. Please sign in again.');
        }
        return;
      }
      res = await resp.json().catch(() => ({ ok: false, error: `Server returned HTTP ${resp.status}` }));
      if (!resp.ok && res.ok === undefined) res.ok = false;
    } catch (err) {
      res = { ok: false, error: err.message || 'Network error contacting server.' };
    }
    if (!res || !res.ok) {
      alert(`Unable to prepare email template: ${res?.error || 'Record not found or insufficient permissions.'}`);
      return;
    }

    document.getElementById('em-type').value = type;
    document.getElementById('em-record-id').value = String(recordId);
    const toInput = document.getElementById('em-to');
    const toHint = document.getElementById('em-to-hint');
    toInput.value = res.to || '';
    if (toHint) {
      toHint.textContent = res.to
        ? 'Auto-populated from saved records. You may edit this email address before confirming Send.'
        : 'No saved email address found for this recipient. Please enter the recipient email address manually.';
    }
    document.getElementById('em-cc').value = '';
    document.getElementById('em-subject').value = res.subject || '';
    document.getElementById('em-body').value = res.body || '';
    document.getElementById('em-attachment-label').textContent = `📎 Auto-attached A4 PDF: ${res.attachment_filename || res.filename || 'document.pdf'}`;

    const warnBox = document.getElementById('em-smtp-warning');
    if (warnBox) {
      if (!res.smtp_configured) {
        warnBox.textContent = '⚠️ Official AgriGuardian Gmail delivery is not configured yet. Configure the Gmail HTTPS Bridge (Port 443) in Admin Control → Official AgriGuardian Gmail Configuration before sending live emails.';
        warnBox.classList.remove('hidden');
      } else {
        warnBox.classList.add('hidden');
        warnBox.textContent = '';
      }
    }

    window.openModal('modal-send-email');
    if (!res.to && toInput) setTimeout(() => toInput.focus(), 60);
    loadDocumentEmailHistory(type, recordId);
  }

  async function resendFailedEmail(logId, btnEl = null) {
    if (!confirm('Resend this failed email now from agriguardians@gmail.com with a freshly generated PDF attachment?')) return;
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳ Resending...'; }
    try {
      const res = await window.API.post(`/api/email-logs/${logId}/resend`, {});
      if (res && res.ok) {
        alert(`✅ Email resent successfully from agriguardians@gmail.com to ${res.recipient}!\nMessage ID: ${res.message_id || 'Confirmed'}`);
      } else {
        alert(`❌ Resend Failed:\n${res?.error || 'Gmail delivery failed.'}`);
      }
      if (typeof window.loadEmails === 'function') window.loadEmails();
      const curType = document.getElementById('em-type')?.value;
      const curId = document.getElementById('em-record-id')?.value;
      if (curType && curId) loadDocumentEmailHistory(curType, curId);
    } finally {
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = '🔄 Resend'; }
    }
  }

  function emailActivePreviewDoc() {
    const active = window.State.activePreviewDoc;
    if (!active || !active.id) {
      alert('This is an unsaved template preview. Click "+ Draft Official Document" → Save & Issue first, or click "Email" directly on any saved document, quotation, invoice, or receipt row.');
      return;
    }
    openEmailComposer(active.type, active.id);
  }

  // =========================================================================
  // 7. ADMIN GMAIL SMTP SETTINGS & SQLITE DATABASE BACKUP
  // =========================================================================
  async function loadAdminEmailSettings() {
    const form = document.getElementById('form-admin-email-settings');
    if (!form || !window.State?.authToken) return;
    if (getNormRole() !== 'Admin') {
      form.style.display = 'none';
      return;
    }
    form.style.display = '';
    const res = await window.API.get('/api/admin/email-settings');
    if (!res || !res.ok) return;
    const s = res.settings || {};
    if (document.getElementById('gmail-bridge-url')) document.getElementById('gmail-bridge-url').value = s.gmail_bridge_url || '';
    if (document.getElementById('gmail-bridge-secret')) document.getElementById('gmail-bridge-secret').value = '';
    document.getElementById('smtp-host').value = s.smtp_host || 'smtp.gmail.com';
    document.getElementById('smtp-port').value = s.smtp_port || 587;
    document.getElementById('smtp-user').value = 'agriguardians@gmail.com';
    document.getElementById('smtp-pass').value = '';
    document.getElementById('smtp-from-name').value = s.from_name || 'AgriGuardian Private Limited';
    document.getElementById('smtp-from-email').value = 'agriguardians@gmail.com';
    document.getElementById('smtp-reply-to').value = 'agriguardians@gmail.com';
    document.getElementById('smtp-secure').checked = Boolean(s.smtp_secure);

    const callout = document.getElementById('smtp-status-callout');
    if (callout) {
      callout.innerHTML = s.bridge_configured
        ? `✅ <strong>AgriGuardian Gmail HTTPS Bridge Active (Port 443 — Render Free Tier Ready):</strong> Official documents send natively from <code>agriguardians@gmail.com</code> with real A4 PDF attachments.`
        : s.smtp_configured
          ? `⚠️ <strong>Gmail SMTP Configured (${esc(s.smtp_host)}:${s.smtp_port}):</strong> Works locally & on Render Paid plans. If hosted on <strong>Render Free Tier</strong> (which blocks ports 465/587), configure the <strong>Gmail HTTPS Bridge (Port 443)</strong> below.`
          : `📧 <strong>Gmail Setup Needed:</strong> On Render Free Tier, paste your <strong>Gmail Apps Script Web App URL + Bridge Secret</strong> below (or set <code>GMAIL_BRIDGE_URL</code> and <code>GMAIL_BRIDGE_SECRET</code> in Render Environment Variables) to send natively from <code>agriguardians@gmail.com</code> over HTTPS Port 443.`;
    }
  }

  async function downloadDbBackup() {
    try {
      const res = await fetch('/api/admin/backup', {
        headers: { ...(window.State.authToken ? { 'Authorization': `Bearer ${window.State.authToken}` } : {}) }
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || 'Backup download failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `agriguardian_backup_${todayISO()}.db`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      alert(`Database Backup Error: ${err.message}`);
    }
  }

  // =========================================================================
  // INITIALIZE EVENT LISTENERS
  // =========================================================================
  function init() {
    if (PEState.initialized) return;
    PEState.initialized = true;

    document.getElementById('form-work-update')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitWorkUpdate(true);
    });
    document.getElementById('btn-wu-save-draft')?.addEventListener('click', () => submitWorkUpdate(false));
    document.getElementById('btn-wu-reset')?.addEventListener('click', resetWorkUpdateForm);
    document.getElementById('btn-refresh-work-updates')?.addEventListener('click', () => loadWorkUpdates());

    document.getElementById('btn-wu-apply-filters')?.addEventListener('click', () => {
      loadWorkUpdates({
        employee: document.getElementById('wu-filter-employee')?.value || '',
        department: document.getElementById('wu-filter-dept')?.value || '',
        date: document.getElementById('wu-filter-date')?.value || '',
        status: document.getElementById('wu-filter-approval')?.value || ''
      });
    });
    document.getElementById('btn-wu-clear-filters')?.addEventListener('click', () => {
      ['wu-filter-employee', 'wu-filter-dept', 'wu-filter-date', 'wu-filter-approval'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      loadWorkUpdates();
    });

    // Assign Task Modal (assigns to employee_id)
    document.getElementById('btn-open-assign-task')?.addEventListener('click', async () => {
      const emps = await window.API.get('/api/employees');
      const sel = document.getElementById('task-assignee');
      if (sel && Array.isArray(emps)) {
        sel.innerHTML = emps.map(e => `<option value="${e.id}">${esc(e.name)} (${esc(e.employee_code)} — ${esc(e.department || '')})</option>`).join('');
      }
      document.getElementById('form-assign-task')?.reset();
      const due = document.getElementById('task-due-date');
      if (due && !due.value) due.value = todayISO();
      window.openModal('modal-assign-task');
    });
    document.getElementById('form-assign-task')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await window.API.post('/api/tasks', {
        employee_id: parseInt(document.getElementById('task-assignee').value, 10),
        title: document.getElementById('task-title').value,
        project: document.getElementById('task-project').value,
        due_date: document.getElementById('task-due-date').value || todayISO(),
        priority: document.getElementById('task-priority').value,
        description: document.getElementById('task-desc').value
      });
      if (res && res.ok) {
        window.closeModal('modal-assign-task');
        showWuStatus('Task assigned successfully.');
        await loadWorkUpdates();
      } else {
        alert(res?.error || 'Failed to assign task');
      }
    });

    // Post Announcement Modal
    document.getElementById('btn-open-post-announcement')?.addEventListener('click', () => {
      document.getElementById('form-post-announcement')?.reset();
      window.openModal('modal-post-announcement');
    });
    document.getElementById('form-post-announcement')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await window.API.post('/api/announcements', {
        title: document.getElementById('ann-title').value,
        target_role: 'All',
        body: document.getElementById('ann-body').value
      });
      if (res && res.ok) {
        window.closeModal('modal-post-announcement');
        showWuStatus('Announcement published.');
        await loadWorkUpdates();
      } else {
        alert(res?.error || 'Failed to post announcement');
      }
    });

    // HR Staff Account Creation Modal
    document.getElementById('btn-hr-create-staff-account')?.addEventListener('click', openCreateStaffAccountModal);
    document.getElementById('hr-sa-employee')?.addEventListener('change', (e) => {
      const emp = (window.State.employees || []).find(x => Number(x.id) === Number(e.target.value));
      if (!emp) return;
      document.getElementById('hr-sa-name').value = emp.name || '';
      document.getElementById('hr-sa-email').value = emp.email || '';
      document.getElementById('hr-sa-dept').value = emp.department || 'Technical';
      document.getElementById('hr-sa-title').value = emp.designation || 'Staff Member';
      const suggested = String(emp.name || '').toLowerCase().replace(/[^a-z0-9]/g, '').substring(0, 14);
      if (suggested && !document.getElementById('hr-sa-username').value) {
        document.getElementById('hr-sa-username').value = suggested;
      }
    });
    document.getElementById('form-hr-staff-account')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const empIdVal = document.getElementById('hr-sa-employee').value;
      const res = await window.API.post('/api/hr/staff-accounts', {
        employee_id: empIdVal ? parseInt(empIdVal, 10) : null,
        name: document.getElementById('hr-sa-name').value.trim(),
        username: document.getElementById('hr-sa-username').value.trim(),
        email: document.getElementById('hr-sa-email').value.trim(),
        password: document.getElementById('hr-sa-password').value,
        department: document.getElementById('hr-sa-dept').value.trim(),
        title: document.getElementById('hr-sa-title').value.trim()
      });
      if (res && res.ok) {
        alert(`Staff login account created for ${res.username}!`);
        window.closeModal('modal-hr-staff-account');
        await loadStaffAccounts();
      } else {
        alert(`Error: ${res?.error || 'Failed to create staff account'}`);
      }
    });

    // Dynamic Billing Editor listeners
    document.getElementById('be-customer-select')?.addEventListener('change', (e) => {
      if (e.target.value) fillClientFieldsFromSelect(e.target.value);
    });
    document.getElementById('btn-be-add-row')?.addEventListener('click', addBillingRow);
    document.getElementById('be-line-items-body')?.addEventListener('input', (e) => {
      const tr = e.target.closest('tr');
      const field = e.target.getAttribute('data-field');
      if (!tr || !field) return;
      const idx = parseInt(tr.getAttribute('data-row-idx'), 10);
      if (!PEState.billingItems[idx]) return;
      PEState.billingItems[idx][field] = ['qty', 'unit_price', 'discount', 'tax_rate'].includes(field)
        ? parseFloat(e.target.value || '0') || 0
        : e.target.value;
      recalcBillingTotals();
    });
    ['be-discount-amount', 'be-additional-charges'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', recalcBillingTotals);
    });
    document.getElementById('form-billing-editor')?.addEventListener('submit', saveBillingEditorForm);

    // Credit Note form
    document.getElementById('form-credit-note')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const invId = document.getElementById('cn-invoice-id').value;
      const res = await window.API.post(`/api/invoices/${invId}/credit-note`, {
        adjustment_amount: parseFloat(document.getElementById('cn-amount').value || '0'),
        reason: document.getElementById('cn-reason').value.trim()
      });
      if (res && res.ok) {
        alert(`Credit Note ${res.credit_note_no} issued! Updated invoice balance: ${fmtMoney(res.new_balance)}`);
        window.closeModal('modal-credit-note');
        if (typeof window.loadSales === 'function') await window.loadSales();
      } else {
        alert(`Error issuing credit note: ${res?.error || 'Failed'}`);
      }
    });

    // Note: #form-send-email calls window.PortalEnhancements.submitEmailForm(event) directly via onsubmit.

    // Admin Gmail Settings Save & Test
    document.getElementById('form-admin-email-settings')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await window.API.put('/api/admin/email-settings', {
        gmail_bridge_url: document.getElementById('gmail-bridge-url')?.value.trim() || '',
        gmail_bridge_secret: document.getElementById('gmail-bridge-secret')?.value || '',
        smtp_host: document.getElementById('smtp-host').value.trim() || 'smtp.gmail.com',
        smtp_port: parseInt(document.getElementById('smtp-port').value || '587', 10),
        smtp_secure: document.getElementById('smtp-secure').checked,
        smtp_user: 'agriguardians@gmail.com',
        smtp_pass: document.getElementById('smtp-pass').value,
        from_name: document.getElementById('smtp-from-name').value.trim() || 'AgriGuardian Private Limited',
        from_email: 'agriguardians@gmail.com',
        reply_to: 'agriguardians@gmail.com'
      });
      if (res && res.ok) {
        alert(res.message || 'AgriGuardian Gmail SMTP settings saved securely!');
        loadAdminEmailSettings();
      } else {
        alert(`Error saving Gmail settings: ${res?.error || 'Failed'}`);
      }
    });

    document.getElementById('btn-test-smtp')?.addEventListener('click', async () => {
      const btn = document.getElementById('btn-test-smtp');
      if (btn) { btn.disabled = true; btn.textContent = '⏳ Testing Gmail SMTP...'; }
      try {
        const res = await window.API.post('/api/admin/email-settings/test', {});
        if (res && res.ok) {
          alert(`✅ Gmail SMTP Connection Verified!\n${res.message || 'Server accepted authentication for agriguardians@gmail.com.'}`);
        } else {
          alert(`❌ Gmail SMTP Verification Failed:\n${res?.error || 'Check Gmail App Password, smtp.gmail.com, Port 587, STARTTLS.'}`);
        }
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = '🔌 Test Gmail SMTP Connection'; }
      }
    });

    document.getElementById('btn-download-db-backup')?.addEventListener('click', downloadDbBackup);
  }

  window.PortalEnhancements = {
    init,
    loadRoleDashboard,
    loadWorkUpdates,
    editWorkUpdate,
    reviewWorkUpdate,
    deleteWorkUpdate,
    updateTaskStatus,
    loadStaffAccounts,
    openBillingEditor,
    addBillingRow,
    removeBillingRow,
    moveBillingRow,
    duplicateQuotation,
    finalizeInvoice,
    openCreditNoteModal,
    openClientBillingHistory,
    downloadPdf,
    syncViewerToolbar,
    toggleExactPdfPreview,
    openEmailComposer,
    submitEmailForm,
    resendFailedEmail,
    emailActivePreviewDoc,
    loadAdminEmailSettings,
    scrollToGmailSettings,
    downloadDbBackup
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
