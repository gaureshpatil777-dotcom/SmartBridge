import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { CasePriority, CaseStatus } from '../types/forensic';
import { PriorityBadge, StatusBadge, UserAvatar } from '../components/ForensicBadges';
import { parseUtcDateTimeLocal } from '../utils/crypto';

export const CaseManagementScreen: React.FC = () => {
  const {
    cases,
    evidence,
    users,
    currentUser,
    createCase,
    updateCaseStatus,
    navigate,
    navIntent,
    clearNavIntent,
    pushToast,
  } = useApp();

  const [mode, setMode] = useState<'directory' | 'wizard'>('directory');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [priorityFilter, setPriorityFilter] = useState<string>('All');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<'updatedAt' | 'id' | 'priority'>('updatedAt');
  const [page, setPage] = useState(1);
  const pageSize = 5;

  // 3-Step Create Case Wizard State
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [wizId, setWizId] = useState(() => `CV-2025-${Math.floor(1000 + Math.random() * 8999)}`);
  const [wizTitle, setWizTitle] = useState('');
  const [wizCategory, setWizCategory] = useState('Commercial Burglary & Cyber Intrusion');
  const [wizPriority, setWizPriority] = useState<CasePriority>('High');
  const [wizStatus, setWizStatus] = useState<CaseStatus>('Active');
  const [wizLocation, setWizLocation] = useState('');
  const [wizIncidentDate, setWizIncidentDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [wizDescription, setWizDescription] = useState('');
  const [wizLeadId, setWizLeadId] = useState(
    users.find((u) => u.role === 'Primary Lead Investigator' && u.status === 'Active')?.id ||
      users.find((u) => u.status === 'Active')?.id ||
      'USR-1051',
  );
  const [wizTeamIds, setWizTeamIds] = useState<string[]>(['USR-1051', 'USR-1078']);

  useEffect(() => {
    if (navIntent?.screen === 'cases' && navIntent.mode === 'wizard') {
      if (currentUser.permissions.createCases) {
        setWizId(`CV-2025-${Math.floor(1000 + Math.random() * 8999)}`);
        setStep(1);
        setMode('wizard');
      }
      clearNavIntent();
    }
  }, [navIntent, clearNavIntent, currentUser.permissions.createCases]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = cases.filter((c) => {
      if (statusFilter !== 'All' && c.status !== statusFilter) return false;
      if (priorityFilter !== 'All' && c.priority !== priorityFilter) return false;
      if (q && !c.id.toLowerCase().includes(q) && !c.title.toLowerCase().includes(q) && !c.location.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    const priorityRank: Record<CasePriority, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };
    return [...list].sort((a, b) => {
      if (sortBy === 'id') return b.id.localeCompare(a.id);
      if (sortBy === 'priority') return priorityRank[a.priority] - priorityRank[b.priority];
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [cases, search, statusFilter, priorityFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const activeCount = cases.filter((c) => c.status === 'Active').length;
  const reviewCount = cases.filter((c) => c.status === 'Under Review').length;
  const closedCount = cases.filter((c) => c.status === 'Archived' || c.status === 'Closed').length;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulkStatus = async (status: CaseStatus) => {
    for (const id of selectedIds) {
      await updateCaseStatus(id, status);
    }
    setSelectedIds([]);
  };

  const handleCreateSubmit = async () => {
    if (!wizId.trim()) {
      pushToast({ title: 'Case identifier is required', variant: 'warning' });
      setStep(1);
      return;
    }
    if (!wizTitle.trim() || !wizDescription.trim()) {
      pushToast({ title: 'Case title and description are required', variant: 'warning' });
      setStep(1);
      return;
    }
    try {
      const created = await createCase({
        id: wizId.trim(),
        title: wizTitle.trim(),
        category: wizCategory.trim() || 'General Investigation',
        priority: wizPriority,
        status: wizStatus,
        location: wizLocation.trim() || 'Sector Unspecified',
        incidentDate: parseUtcDateTimeLocal(wizIncidentDate),
        description: wizDescription.trim(),
        leadInvestigatorId: wizLeadId,
        teamMemberIds: wizTeamIds,
      });
      setMode('directory');
      setStep(1);
      setWizTitle('');
      setWizLocation('');
      setWizDescription('');
      setWizCategory('Commercial Burglary & Cyber Intrusion');
      setWizPriority('High');
      setWizStatus('Active');
      setWizTeamIds([wizLeadId]);
      navigate('case-workspace', { caseId: created.id, subTab: 'Overview' });
    } catch (err) {
      pushToast({
        title: 'Unable to Create Case',
        description: err instanceof Error ? err.message : 'Case creation failed.',
        variant: 'error',
      });
      setStep(1);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Mode Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Case Management</h1>
          <p className="text-xs text-slate-500 dark:text-on-surface-variant mt-0.5">
            Active investigation registry, team assignment, and new case initialization wizard.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode('directory')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
              mode === 'directory'
                ? 'bg-electric-blue text-white border-electric-blue'
                : 'bg-white dark:bg-surface-container border-slate-200 dark:border-outline-variant'
            }`}
          >
            Case Directory
          </button>
          {currentUser.permissions.createCases && (
            <button
              type="button"
              onClick={() => {
                setWizId(`CV-2025-${Math.floor(1000 + Math.random() * 8999)}`);
                setMode('wizard');
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 ${
                mode === 'wizard'
                  ? 'bg-electric-blue text-white border-electric-blue'
                  : 'bg-white dark:bg-surface-container border-slate-200 dark:border-outline-variant hover:border-electric-blue'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">add</span>
              Create New Case
            </button>
          )}
        </div>
      </div>

      {mode === 'directory' ? (
        <>
          {/* Status Distribution Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500 dark:text-on-surface-variant">Active Cases</div>
                <div className="text-2xl font-bold tabular-nums text-status-verified mt-1">
                  {activeCount}
                </div>
              </div>
              <span className="material-symbols-outlined text-[28px] text-status-verified/70">
                folder_open
              </span>
            </div>
            <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500 dark:text-on-surface-variant">Under Review</div>
                <div className="text-2xl font-bold tabular-nums text-status-pending mt-1">
                  {reviewCount}
                </div>
              </div>
              <span className="material-symbols-outlined text-[28px] text-status-pending/70">
                pending_actions
              </span>
            </div>
            <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500 dark:text-on-surface-variant">
                  Archived &amp; Closed
                </div>
                <div className="text-2xl font-bold tabular-nums mt-1">{closedCount}</div>
              </div>
              <span className="material-symbols-outlined text-[28px] text-slate-400">archive</span>
            </div>
          </div>

          {/* Filter & Sort Toolbar */}
          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative min-w-[220px] flex-1 max-w-xs">
                <span className="material-symbols-outlined text-[17px] text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2">
                  search
                </span>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filter by ID, title, location..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Under Review">Under Review</option>
                <option value="Archived">Archived</option>
                <option value="Closed">Closed</option>
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => {
                  setPriorityFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              >
                <option value="All">All Priorities</option>
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'updatedAt' | 'id' | 'priority')}
                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              >
                <option value="updatedAt">Sort: Recently Updated</option>
                <option value="priority">Sort: Highest Priority</option>
                <option value="id">Sort: Case ID</option>
              </select>
            </div>

            {selectedIds.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-electric-blue">
                  {selectedIds.length} selected
                </span>
                <button
                  type="button"
                  onClick={() => void handleBulkStatus('Under Review')}
                  className="px-2.5 py-1 rounded bg-status-pending/15 text-amber-700 dark:text-amber-300 text-xs font-semibold"
                >
                  Mark Under Review
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulkStatus('Archived')}
                  className="px-2.5 py-1 rounded bg-slate-200 dark:bg-surface-container-highest text-xs font-semibold"
                >
                  Archive
                </button>
              </div>
            )}
          </div>

          {/* Directory Table */}
          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-surface-container-low text-[11px] uppercase tracking-wider text-slate-500 dark:text-outline">
                  <tr>
                    <th className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        checked={paginated.length > 0 && paginated.every((c) => selectedIds.includes(c.id))}
                        onChange={(e) =>
                          setSelectedIds(e.target.checked ? paginated.map((c) => c.id) : [])
                        }
                        aria-label="Select all cases on page"
                      />
                    </th>
                    <th className="px-4 py-3">Case ID</th>
                    <th className="px-4 py-3">Investigation &amp; Location</th>
                    <th className="px-4 py-3">Lead Investigator</th>
                    <th className="px-4 py-3">Priority</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Exhibits</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-outline-variant/30">
                  {paginated.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        No cases match the active filters.
                      </td>
                    </tr>
                  ) : (
                    paginated.map((c) => {
                      const lead = users.find((u) => u.id === c.leadInvestigatorId);
                      const evCount = evidence.filter((e) => e.caseId === c.id).length;
                      return (
                        <tr
                          key={c.id}
                          className="hover:bg-slate-50 dark:hover:bg-surface-container-high transition-colors"
                        >
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(c.id)}
                              onChange={() => toggleSelect(c.id)}
                              aria-label={`Select case ${c.id}`}
                            />
                          </td>
                          <td className="px-4 py-3 font-mono font-bold text-electric-blue whitespace-nowrap">
                            {c.id}
                          </td>
                          <td className="px-4 py-3 max-w-sm">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {c.title}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-outline truncate">
                              {c.category} · {c.location}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {lead && (
                              <div className="flex items-center gap-2">
                                <UserAvatar name={lead.name} avatarUrl={lead.avatarUrl} size="sm" />
                                <span className="font-medium whitespace-nowrap">{lead.name}</span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <PriorityBadge priority={c.priority} />
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={c.status} />
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                            {evCount}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                navigate('case-workspace', { caseId: c.id, subTab: 'Overview' })
                              }
                              className="px-3 py-1.5 rounded-lg bg-electric-blue/15 text-electric-blue dark:text-primary font-semibold hover:bg-electric-blue hover:text-white transition-colors whitespace-nowrap"
                            >
                              Open Workspace
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3 border-t border-slate-200 dark:border-outline-variant/40 flex items-center justify-between text-xs text-slate-500 dark:text-outline">
              <span className="tabular-nums">
                Showing {paginated.length} of {filtered.length} cases
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 dark:border-outline-variant disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="px-2 font-mono tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-slate-200 dark:border-outline-variant disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        /* 3-Step Create Case Wizard */
        <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-6 max-w-3xl mx-auto space-y-6">
          {/* Stepper Bar */}
          <div className="grid grid-cols-3 gap-3">
            {[
              { n: 1, label: '1. Case Information' },
              { n: 2, label: '2. Investigation Team' },
              { n: 3, label: '3. Review & Create' },
            ].map((item) => (
              <button
                key={item.n}
                type="button"
                onClick={() => setStep(item.n as 1 | 2 | 3)}
                className={`px-3 py-2.5 rounded-lg text-xs font-semibold border text-left transition-colors ${
                  step === item.n
                    ? 'bg-electric-blue text-white border-electric-blue'
                    : step > item.n
                    ? 'bg-status-verified/10 text-emerald-700 dark:text-emerald-300 border-status-verified/30'
                    : 'bg-slate-50 dark:bg-surface-container-high border-slate-200 dark:border-outline-variant text-slate-500'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Case Identifier</label>
                  <input
                    type="text"
                    value={wizId}
                    onChange={(e) => setWizId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Incident Date &amp; Time (UTC)</label>
                  <input
                    type="datetime-local"
                    value={wizIncidentDate}
                    onChange={(e) => setWizIncidentDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Case Title</label>
                <input
                  type="text"
                  value={wizTitle}
                  onChange={(e) => setWizTitle(e.target.value)}
                  placeholder="e.g., Midtown Sub-Station Perimeter Tampering"
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Category</label>
                  <input
                    type="text"
                    value={wizCategory}
                    onChange={(e) => setWizCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Priority</label>
                  <select
                    value={wizPriority}
                    onChange={(e) => setWizPriority(e.target.value as CasePriority)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                  >
                    <option value="Critical">Critical</option>
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Initial Status</label>
                  <select
                    value={wizStatus}
                    onChange={(e) => setWizStatus(e.target.value as CaseStatus)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                  >
                    <option value="Active">Active</option>
                    <option value="Under Review">Under Review</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Primary Incident Location</label>
                <input
                  type="text"
                  value={wizLocation}
                  onChange={(e) => setWizLocation(e.target.value)}
                  placeholder="Street address, facility bay, or terminal"
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Forensic Scope &amp; Synopsis</label>
                <textarea
                  rows={4}
                  value={wizDescription}
                  onChange={(e) => setWizDescription(e.target.value)}
                  placeholder="Summarize initial scene parameters, known sensors, and preservation scope..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-4 py-2 rounded-lg bg-electric-blue text-white text-xs font-semibold hover:bg-blue-700"
                >
                  Continue to Team Assignment
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Lead Investigator</label>
                <select
                  value={wizLeadId}
                  onChange={(e) => setWizLeadId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                >
                  {users
                    .filter((u) => u.status === 'Active')
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} — {u.role} ({u.department})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <div className="text-xs font-semibold mb-2">Assign Investigation Team Members</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {users
                    .filter((u) => u.status === 'Active')
                    .map((u) => {
                      const checked = wizTeamIds.includes(u.id) || wizLeadId === u.id;
                      return (
                        <label
                          key={u.id}
                          className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 dark:border-outline-variant bg-slate-50 dark:bg-surface-container-high cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={wizLeadId === u.id}
                            onChange={(e) => {
                              setWizTeamIds((prev) =>
                                e.target.checked
                                  ? [...prev, u.id]
                                  : prev.filter((id) => id !== u.id),
                              );
                            }}
                          />
                          <UserAvatar name={u.name} avatarUrl={u.avatarUrl} size="sm" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{u.name}</div>
                            <div className="text-[11px] text-slate-500 dark:text-outline truncate">
                              {u.role}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                </div>
              </div>

              <div className="flex justify-between">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-outline-variant text-xs font-semibold"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="px-4 py-2 rounded-lg bg-electric-blue text-white text-xs font-semibold hover:bg-blue-700"
                >
                  Review Case Summary
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-electric-blue">{wizId}</span>
                  <div className="flex gap-2">
                    <PriorityBadge priority={wizPriority} />
                    <StatusBadge status={wizStatus} />
                  </div>
                </div>
                <div className="text-base font-bold">{wizTitle || '(Untitled Case)'}</div>
                <p className="text-slate-600 dark:text-on-surface-variant">
                  {wizDescription || '(No description entered)'}
                </p>
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-outline-variant/50 text-[11px]">
                  <div>
                    <span className="text-slate-400">Location:</span> {wizLocation || 'Unspecified'}
                  </div>
                  <div>
                    <span className="text-slate-400">Incident Time:</span> {wizIncidentDate} UTC
                  </div>
                  <div>
                    <span className="text-slate-400">Lead:</span>{' '}
                    {users.find((u) => u.id === wizLeadId)?.name}
                  </div>
                  <div>
                    <span className="text-slate-400">Team Size:</span>{' '}
                    {Array.from(new Set([wizLeadId, ...wizTeamIds])).length} personnel
                  </div>
                </div>
              </div>

              <div className="flex justify-between">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-outline-variant text-xs font-semibold"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreateSubmit()}
                  className="px-5 py-2 rounded-lg bg-status-verified text-white text-xs font-bold hover:bg-emerald-600 flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[17px]">check_circle</span>
                  Initialize Investigation Workspace
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
