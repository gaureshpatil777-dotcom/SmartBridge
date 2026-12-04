import React from 'react';
import { useApp } from '../context/AppContext';
import { PriorityBadge, StatusBadge, UserAvatar } from '../components/ForensicBadges';
import { UploadEvidenceModal } from '../components/UploadEvidenceModal';

export const DashboardScreen: React.FC = () => {
  const {
    cases,
    evidence,
    observations,
    tasks,
    auditLogs,
    users,
    currentUser,
    activeRole,
    navigate,
    formatTs,
  } = useApp();

  const [uploadOpen, setUploadOpen] = React.useState(false);

  const featuredCase =
    cases.find((c) => c.status === 'Active' && c.priority === 'Critical') ||
    cases.find((c) => c.status === 'Active') ||
    cases[0];

  const assignedCasesCount =
    activeRole === 'Administrator'
      ? cases.filter((c) => c.status === 'Active' || c.status === 'Under Review').length
      : cases.filter(
          (c) =>
            c.teamMemberIds.includes(currentUser.id) &&
            (c.status === 'Active' || c.status === 'Under Review'),
        ).length;

  const pendingObsCount = observations.filter((o) => o.status === 'Pending Review').length;
  const openTasksCount = tasks.filter((t) => t.status !== 'Completed').length;
  const wormLockedCount = evidence.filter((e) => e.readOnlyLocked).length;

  const recentCases = [...cases]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 5);

  const recentObservations = [...observations]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);

  const featuredLead = users.find((u) => u.id === featuredCase?.leadInvestigatorId);
  const featuredEvidenceCount = featuredCase
    ? evidence.filter((e) => e.caseId === featuredCase.id).length
    : 0;
  const featuredVerifiedCount = featuredCase
    ? observations.filter((o) => o.caseId === featuredCase.id && o.status === 'Verified').length
    : 0;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Operations Dashboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-on-surface-variant mt-0.5">
            Active caseload, cryptographic evidence vault telemetry, and human-in-the-loop AI review queue.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {currentUser.permissions.createCases && (
            <button
              type="button"
              onClick={() => navigate('cases', { mode: 'wizard' })}
              className="px-3.5 py-2 rounded-lg bg-electric-blue text-white text-xs font-semibold hover:bg-blue-700 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[17px]">add_circle</span>
              New Case
            </button>
          )}
          {currentUser.permissions.uploadEvidence && (
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="px-3.5 py-2 rounded-lg bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant text-xs font-semibold hover:bg-slate-50 dark:hover:bg-surface-container-high transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[17px]">upload_file</span>
              Ingest Evidence
            </button>
          )}
        </div>
      </div>

      {/* Featured Investigation Spotlight */}
      {featuredCase && (
        <section className="rounded-xl bg-gradient-to-br from-slate-900 via-[#101c36] to-[#0b1326] text-white border border-electric-blue/35 p-5 shadow-xl">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-electric-blue/25 border border-electric-blue/50 text-[11px] font-mono font-semibold text-blue-200">
                  SPOTLIGHT · {featuredCase.id}
                </span>
                <PriorityBadge priority={featuredCase.priority} />
                <StatusBadge status={featuredCase.status} />
              </div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight">{featuredCase.title}</h2>
              <p className="text-xs text-slate-300 leading-relaxed">{featuredCase.description}</p>
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-300">
                <span className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px] text-forensic-cyan">
                    location_on
                  </span>
                  {featuredCase.location}
                </span>
                {featuredLead && (
                  <span className="flex items-center gap-1.5">
                    <UserAvatar name={featuredLead.name} avatarUrl={featuredLead.avatarUrl} size="sm" />
                    Lead: {featuredLead.name}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
              <div className="grid grid-cols-2 gap-2.5 text-center">
                <div className="px-3.5 py-2 rounded-lg bg-white/5 border border-white/10">
                  <div className="text-lg font-bold tabular-nums">{featuredEvidenceCount}</div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Exhibits</div>
                </div>
                <div className="px-3.5 py-2 rounded-lg bg-white/5 border border-white/10">
                  <div className="text-lg font-bold tabular-nums text-emerald-400">
                    {featuredVerifiedCount}
                  </div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Verified</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    navigate('case-workspace', { caseId: featuredCase.id, subTab: 'Overview' })
                  }
                  className="px-3.5 py-2 rounded-lg bg-electric-blue hover:bg-blue-600 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Open Workspace
                </button>
                <button
                  type="button"
                  onClick={() => navigate('timeline', { caseId: featuredCase.id })}
                  className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Timeline
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 4 Dynamic KPI Panels */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => navigate('cases')}
          className="text-left rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 hover:border-electric-blue transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-on-surface-variant">
              Assigned Active Cases
            </span>
            <span className="material-symbols-outlined text-[20px] text-electric-blue">
              folder_managed
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{assignedCasesCount}</div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-outline">
            {cases.length} total cases in archive
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('evidence')}
          className="text-left rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 hover:border-forensic-cyan transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-on-surface-variant">
              Vault Evidence Exhibits
            </span>
            <span className="material-symbols-outlined text-[20px] text-forensic-cyan">
              verified_user
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{evidence.length}</div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-outline">
            {wormLockedCount} of {evidence.length} WORM locked
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('evidence-analysis')}
          className="text-left rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 hover:border-ai-violet transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-on-surface-variant">
              AI Verification Queue
            </span>
            <span className="material-symbols-outlined text-[20px] text-ai-violet">biotech</span>
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {pendingObsCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-outline">
            Observations awaiting investigator review
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('tasks')}
          className="text-left rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 hover:border-status-verified transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-on-surface-variant">
              Open Investigative Tasks
            </span>
            <span className="material-symbols-outlined text-[20px] text-status-verified">
              task_alt
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{openTasksCount}</div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-outline">
            {tasks.filter((t) => t.priority === 'Critical' && t.status !== 'Completed').length}{' '}
            critical priority
          </div>
        </button>
      </section>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Left 2 Columns: Active Cases + Recent AI Observations */}
        <div className="xl:col-span-2 space-y-6">
          {/* Active Cases Table */}
          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-outline-variant/50 flex items-center justify-between">
              <h3 className="text-sm font-bold">Recent &amp; Active Cases</h3>
              <button
                type="button"
                onClick={() => navigate('cases')}
                className="text-xs font-semibold text-electric-blue hover:underline"
              >
                View All Cases
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-surface-container-low text-[11px] uppercase tracking-wider text-slate-500 dark:text-outline">
                  <tr>
                    <th className="px-4 py-2.5">Case ID</th>
                    <th className="px-4 py-2.5">Title</th>
                    <th className="px-4 py-2.5">Priority</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-outline-variant/30">
                  {recentCases.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() =>
                        navigate('case-workspace', { caseId: c.id, subTab: 'Overview' })
                      }
                      className="hover:bg-slate-50 dark:hover:bg-surface-container-high cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3 font-mono font-semibold text-electric-blue whitespace-nowrap">
                        {c.id}
                      </td>
                      <td className="px-4 py-3 font-medium max-w-xs truncate">{c.title}</td>
                      <td className="px-4 py-3">
                        <PriorityBadge priority={c.priority} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={c.status} />
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[11px] text-slate-500 dark:text-outline tabular-nums whitespace-nowrap">
                        {c.updatedAt.slice(0, 10)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent AI Analysis Activity */}
          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-outline-variant/50 flex items-center justify-between">
              <h3 className="text-sm font-bold">Recent AI Analysis Observations</h3>
              <button
                type="button"
                onClick={() => navigate('evidence-analysis')}
                className="text-xs font-semibold text-electric-blue hover:underline"
              >
                Open Analysis Studio
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-surface-container-low text-[11px] uppercase tracking-wider text-slate-500 dark:text-outline">
                  <tr>
                    <th className="px-4 py-2.5">Observation</th>
                    <th className="px-4 py-2.5">Exhibit</th>
                    <th className="px-4 py-2.5">Confidence</th>
                    <th className="px-4 py-2.5">Review Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-outline-variant/30">
                  {recentObservations.map((obs) => (
                    <tr
                      key={obs.id}
                      onClick={() =>
                        navigate('evidence-analysis', {
                          caseId: obs.caseId,
                          evidenceId: obs.evidenceId,
                        })
                      }
                      className="hover:bg-slate-50 dark:hover:bg-surface-container-high cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold">{obs.label}</div>
                        <div className="text-[11px] text-slate-500 dark:text-outline">
                          {obs.category}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-forensic-cyan whitespace-nowrap">
                        {obs.evidenceId}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                        {Math.round(obs.confidence * 100)}%
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={obs.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Column: Quick Actions + Audit Activity Feed */}
        <div className="space-y-6">
          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 space-y-3">
            <h3 className="text-sm font-bold">Quick Actions ({activeRole})</h3>
            <div className="grid grid-cols-1 gap-2">
              {currentUser.permissions.uploadEvidence && (
                <button
                  type="button"
                  onClick={() => setUploadOpen(true)}
                  className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-surface-container-high hover:border-electric-blue border border-slate-200 dark:border-outline-variant/50 text-xs font-semibold transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-forensic-cyan">
                      cloud_upload
                    </span>
                    Ingest &amp; Hash Evidence
                  </span>
                  <span className="material-symbols-outlined text-[16px] text-slate-400">
                    chevron_right
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => navigate('timeline')}
                className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-surface-container-high hover:border-electric-blue border border-slate-200 dark:border-outline-variant/50 text-xs font-semibold transition-colors"
              >
                <span className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px] text-electric-blue">
                    timeline
                  </span>
                  Inspect Incident Timeline
                </span>
                <span className="material-symbols-outlined text-[16px] text-slate-400">
                  chevron_right
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigate('reports')}
                className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-surface-container-high hover:border-electric-blue border border-slate-200 dark:border-outline-variant/50 text-xs font-semibold transition-colors"
              >
                <span className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px] text-ai-violet">
                    description
                  </span>
                  Compile Forensic Report
                </span>
                <span className="material-symbols-outlined text-[16px] text-slate-400">
                  chevron_right
                </span>
              </button>

              {activeRole === 'Administrator' && (
                <button
                  type="button"
                  onClick={() => navigate('users')}
                  className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-ai-violet/10 border border-ai-violet/30 text-xs font-semibold transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-ai-violet">
                      admin_panel_settings
                    </span>
                    Review Access Requests
                  </span>
                  <span className="material-symbols-outlined text-[16px]">chevron_right</span>
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 space-y-3">
            <h3 className="text-sm font-bold">Immutable Audit Feed</h3>
            <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
              {auditLogs.slice(0, 7).map((entry) => (
                <div
                  key={entry.id}
                  className="pl-3 border-l-2 border-electric-blue/50 space-y-0.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-white">
                      {entry.action}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{entry.targetId}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-on-surface-variant">
                    {entry.details}
                  </p>
                  <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                    {entry.actorName} · {formatTs(entry.timestamp)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <UploadEvidenceModal open={uploadOpen} onClose={() => setUploadOpen(false)} />
    </div>
  );
};
