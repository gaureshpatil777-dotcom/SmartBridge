import React, { useMemo, useState } from 'react';
import { getDefaultPermissionsForRole, useApp } from '../context/AppContext';
import { ApprovalRequest, PermissionSet, UserAccount, UserRole } from '../types/forensic';
import { Modal, RoleBadge, StatusBadge, UserAvatar } from '../components/ForensicBadges';
import { downloadTextFile, escapeCsvField } from '../utils/crypto';

export const UserManagementScreen: React.FC = () => {
  const {
    users,
    approvals,
    cases,
    auditLogs,
    provisionUser,
    updateUserAccount,
    decideApprovalRequest,
    formatTs,
    pushToast,
  } = useApp();

  const [tab, setTab] = useState<'directory' | 'approvals'>('directory');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(users[0]?.id || null);

  // Provision Modal
  const [provisionOpen, setProvisionOpen] = useState(false);
  const [pName, setPName] = useState('');
  const [pEmail, setPEmail] = useState('');
  const [pBadge, setPBadge] = useState('');
  const [pDept, setPDept] = useState('Digital Forensics Unit');
  const [pRole, setPRole] = useState<UserRole>('Investigator');

  // Reject Approval Modal
  const [rejectReq, setRejectReq] = useState<ApprovalRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'All' && u.role !== roleFilter) return false;
      if (statusFilter !== 'All' && u.status !== statusFilter) return false;
      if (
        q &&
        !u.name.toLowerCase().includes(q) &&
        !u.email.toLowerCase().includes(q) &&
        !u.badgeNumber.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [users, search, roleFilter, statusFilter]);

  const selectedUser: UserAccount | undefined =
    filteredUsers.find((u) => u.id === selectedUserId) || filteredUsers[0];

  const pendingApprovals = approvals.filter((a) => a.status === 'Pending');

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim() || !pEmail.trim()) return;
    try {
      const created = await provisionUser({
        name: pName.trim(),
        email: pEmail.trim(),
        badgeNumber: pBadge.trim() || `CV-${Math.floor(200 + Math.random() * 799)}`,
        department: pDept.trim(),
        role: pRole,
        assignedCaseIds: [],
      });
      setProvisionOpen(false);
      setPName('');
      setPEmail('');
      setPBadge('');
      setSelectedUserId(created.id);
    } catch (err) {
      pushToast({
        title: 'Unable to Provision Account',
        description: err instanceof Error ? err.message : 'Provisioning failed.',
        variant: 'error',
      });
    }
  };

  const handlePermissionToggle = async (permKey: keyof PermissionSet) => {
    if (!selectedUser) return;
    await updateUserAccount({
      ...selectedUser,
      permissions: {
        ...selectedUser.permissions,
        [permKey]: !selectedUser.permissions[permKey],
      },
    });
  };

  const handleExportAuditCsv = () => {
    const headers = ['ID', 'Timestamp', 'Actor', 'Role', 'Action', 'TargetType', 'TargetID', 'Details'];
    const rows = auditLogs.map((l) =>
      [
        escapeCsvField(l.id),
        escapeCsvField(l.timestamp),
        escapeCsvField(l.actorName),
        escapeCsvField(l.actorRole),
        escapeCsvField(l.action),
        escapeCsvField(l.targetType),
        escapeCsvField(l.targetId),
        escapeCsvField(l.details),
      ].join(','),
    );
    downloadTextFile('crimevision_user_audit.csv', [headers.join(','), ...rows].join('\n'), 'text/csv');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">User Management &amp; RBAC</h1>
          <p className="text-xs text-slate-500 dark:text-on-surface-variant mt-0.5">
            Administrator console for provisioning credentials, case-access scoping, and approval queues.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportAuditCsv}
            className="px-3 py-2 rounded-lg bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant text-xs font-semibold"
          >
            Export Audit CSV
          </button>
          <button
            type="button"
            onClick={() => setProvisionOpen(true)}
            className="px-3.5 py-2 rounded-lg bg-electric-blue hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[16px]">person_add</span>
            Provision User
          </button>
        </div>
      </div>

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4">
          <div className="text-xs text-slate-500">Total Users</div>
          <div className="text-2xl font-bold tabular-nums mt-1">{users.length}</div>
        </div>
        <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4">
          <div className="text-xs text-slate-500">Active Accounts</div>
          <div className="text-2xl font-bold tabular-nums text-status-verified mt-1">
            {users.filter((u) => u.status === 'Active').length}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4">
          <div className="text-xs text-slate-500">Administrators</div>
          <div className="text-2xl font-bold tabular-nums text-ai-violet mt-1">
            {users.filter((u) => u.role === 'Administrator').length}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4">
          <div className="text-xs text-slate-500">Pending Approvals</div>
          <div className="text-2xl font-bold tabular-nums text-status-pending mt-1">
            {pendingApprovals.length}
          </div>
        </div>
      </div>

      {/* Tab Toggle */}
      <div className="flex items-center justify-between gap-3">
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-surface-container p-0.5 border border-slate-200 dark:border-outline-variant">
          <button
            type="button"
            onClick={() => setTab('directory')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold ${
              tab === 'directory' ? 'bg-electric-blue text-white' : ''
            }`}
          >
            User Directory ({users.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('approvals')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold ${
              tab === 'approvals' ? 'bg-electric-blue text-white' : ''
            }`}
          >
            Pending Approvals ({pendingApprovals.length})
          </button>
        </div>
      </div>

      {tab === 'directory' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-7 space-y-3">
            {/* Filters */}
            <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2 flex-1">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, email, badge..."
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs flex-1 min-w-[180px]"
                />
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                >
                  <option value="All">All Roles</option>
                  <option value="Administrator">Administrator</option>
                  <option value="Primary Lead Investigator">Primary Lead Investigator</option>
                  <option value="Investigator">Investigator</option>
                  <option value="Forensic Analyst">Forensic Analyst</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                >
                  <option value="All">All Statuses</option>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
              <div className="inline-flex rounded-lg bg-slate-100 dark:bg-surface-container-high p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 rounded ${viewMode === 'table' ? 'bg-electric-blue text-white' : ''}`}
                >
                  <span className="material-symbols-outlined text-[16px]">table_rows</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('cards')}
                  className={`p-1.5 rounded ${viewMode === 'cards' ? 'bg-electric-blue text-white' : ''}`}
                >
                  <span className="material-symbols-outlined text-[16px]">grid_view</span>
                </button>
              </div>
            </div>

            {viewMode === 'table' ? (
              <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-surface-container-low text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">User</th>
                        <th className="px-4 py-2.5">Role</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Cases</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-outline-variant/30">
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                            No users match the active filters.
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => (
                          <tr
                            key={u.id}
                            onClick={() => setSelectedUserId(u.id)}
                            className={`cursor-pointer ${
                              selectedUser?.id === u.id
                                ? 'bg-electric-blue/10'
                                : 'hover:bg-slate-50 dark:hover:bg-surface-container-high'
                            }`}
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2.5">
                                <UserAvatar name={u.name} avatarUrl={u.avatarUrl} size="sm" />
                                <div>
                                  <div className="font-bold">{u.name}</div>
                                  <div className="text-[11px] text-slate-500">
                                    {u.badgeNumber} · {u.department}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <RoleBadge role={u.role} />
                            </td>
                            <td className="px-4 py-3">
                              <StatusBadge status={u.status === 'Active' ? 'Active' : 'Archived'} />
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              {u.assignedCaseIds.length}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              filteredUsers.length === 0 ? (
                <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-8 text-center text-xs text-slate-500">
                  No users match the active filters.
                </div>
              ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredUsers.map((u) => (
                  <div
                    key={u.id}
                    onClick={() => setSelectedUserId(u.id)}
                    className={`p-4 rounded-xl bg-white dark:bg-surface-container border cursor-pointer space-y-2 ${
                      selectedUser?.id === u.id
                        ? 'border-electric-blue'
                        : 'border-slate-200 dark:border-outline-variant/60'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <UserAvatar name={u.name} avatarUrl={u.avatarUrl} size="md" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{u.name}</div>
                        <div className="text-[11px] text-slate-500 truncate">{u.email}</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <RoleBadge role={u.role} />
                      <span className="font-mono text-[11px] text-slate-400">{u.badgeNumber}</span>
                    </div>
                  </div>
                ))}
              </div>
              )
            )}
          </div>

          {/* Right User Details & RBAC Panel */}
          <div className="xl:col-span-5 rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-4">
            {!selectedUser ? (
              <p className="text-xs text-slate-500">Select a user account to manage RBAC permissions.</p>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <UserAvatar name={selectedUser.name} avatarUrl={selectedUser.avatarUrl} size="lg" />
                    <div>
                      <div className="text-sm font-bold">{selectedUser.name}</div>
                      <div className="text-slate-500">{selectedUser.email}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void updateUserAccount({
                        ...selectedUser,
                        status: selectedUser.status === 'Active' ? 'Inactive' : 'Active',
                      })
                    }
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-outline-variant text-[11px] font-semibold"
                  >
                    {selectedUser.status === 'Active' ? 'Deactivate' : 'Activate'}
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold mb-1">Global Platform Role</label>
                  <select
                    value={selectedUser.role}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      void updateUserAccount({
                        ...selectedUser,
                        role: nextRole,
                        permissions: getDefaultPermissionsForRole(nextRole),
                      });
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs font-semibold"
                  >
                    <option value="Administrator">Administrator</option>
                    <option value="Primary Lead Investigator">Primary Lead Investigator</option>
                    <option value="Investigator">Investigator</option>
                    <option value="Forensic Analyst">Forensic Analyst</option>
                  </select>
                </div>

                <div>
                  <div className="text-[11px] font-bold mb-2">Permission Matrix</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(
                      [
                        ['createCases', 'Create Cases'],
                        ['uploadEvidence', 'Upload WORM Evidence'],
                        ['verifyObservations', 'Verify AI Observations'],
                        ['finalizeReports', 'Finalize Court Reports'],
                        ['manageUsers', 'Manage Users & RBAC'],
                        ['configureSystem', 'Configure System'],
                      ] as Array<[keyof PermissionSet, string]>
                    ).map(([key, label]) => (
                      <label
                        key={key}
                        className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-surface-container-high cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedUser.permissions[key]}
                          onChange={() => void handlePermissionToggle(key)}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-bold mb-2">Case-Specific Access</div>
                  <div className="flex flex-wrap gap-1.5">
                    {cases.map((c) => {
                      const assigned = selectedUser.assignedCaseIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            const next = assigned
                              ? selectedUser.assignedCaseIds.filter((id) => id !== c.id)
                              : [...selectedUser.assignedCaseIds, c.id];
                            void updateUserAccount({ ...selectedUser, assignedCaseIds: next });
                          }}
                          className={`px-2.5 py-1 rounded font-mono text-[11px] border ${
                            assigned
                              ? 'bg-electric-blue text-white border-electric-blue'
                              : 'bg-slate-50 dark:bg-surface-container-high border-slate-200 dark:border-outline-variant'
                          }`}
                        >
                          {c.id}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-outline-variant/40 text-[11px] text-slate-400 font-mono">
                  Last Auth: {formatTs(selectedUser.lastLogin)}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Pending Approvals Tab */
        <div className="space-y-3">
          {approvals.length === 0 ? (
            <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-8 text-center text-xs text-slate-500">
              No access approval requests in queue.
            </div>
          ) : (
            approvals.map((req) => (
            <div
              key={req.id}
              className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-electric-blue">{req.id}</span>
                  <span className="text-sm font-bold">{req.name}</span>
                  <RoleBadge role={req.requestedRole} />
                  <StatusBadge
                    status={
                      req.status === 'Pending'
                        ? 'Pending Review'
                        : req.status === 'Approved'
                        ? 'Approved'
                        : 'Rejected'
                    }
                  />
                </div>
                <div className="text-slate-500">
                  {req.email} · {req.department}
                </div>
                <p className="text-slate-600 dark:text-on-surface-variant">{req.justification}</p>
                {req.decisionReason && (
                  <p className="text-[11px] text-red-600 dark:text-red-300">
                    Rejection Reason: {req.decisionReason}
                  </p>
                )}
              </div>

              {req.status === 'Pending' && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void decideApprovalRequest(req.id, 'Approved')}
                    className="px-3.5 py-2 rounded-lg bg-status-verified text-white text-xs font-semibold hover:bg-emerald-600"
                  >
                    Approve &amp; Provision
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRejectReq(req);
                      setRejectReason('');
                    }}
                    className="px-3.5 py-2 rounded-lg bg-status-critical/15 text-red-700 dark:text-red-300 border border-status-critical/30 text-xs font-semibold"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))
          )}
        </div>
      )}

      {/* Provision User Modal */}
      <Modal
        open={provisionOpen}
        onClose={() => setProvisionOpen(false)}
        title="Provision Forensic Platform User"
      >
        <form onSubmit={handleProvision} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Full Name</label>
              <input
                type="text"
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Agency Email</label>
              <input
                type="email"
                required
                value={pEmail}
                onChange={(e) => setPEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Badge Number</label>
              <input
                type="text"
                value={pBadge}
                onChange={(e) => setPBadge(e.target.value)}
                placeholder="CV-504"
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Department</label>
              <input
                type="text"
                value={pDept}
                onChange={(e) => setPDept(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Role</label>
              <select
                value={pRole}
                onChange={(e) => setPRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              >
                <option value="Administrator">Administrator</option>
                <option value="Primary Lead Investigator">Primary Lead Investigator</option>
                <option value="Investigator">Investigator</option>
                <option value="Forensic Analyst">Forensic Analyst</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setProvisionOpen(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-outline-variant text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-electric-blue text-white text-xs font-semibold"
            >
              Provision Account
            </button>
          </div>
        </form>
      </Modal>

      {/* Reject Approval Modal */}
      <Modal
        open={Boolean(rejectReq)}
        onClose={() => setRejectReq(null)}
        title={`Reject Access Request ${rejectReq?.id || ''}`}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rejectReq || !rejectReason.trim()) return;
            await decideApprovalRequest(rejectReq.id, 'Rejected', rejectReason.trim());
            setRejectReq(null);
          }}
          className="space-y-4"
        >
          <textarea
            rows={3}
            required
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Mandatory administrative reason for rejecting account request..."
            className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectReq(null)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-outline-variant text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!rejectReason.trim()}
              className="px-4 py-2 rounded-lg bg-status-critical text-white text-xs font-semibold disabled:opacity-50"
            >
              Reject Request
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
