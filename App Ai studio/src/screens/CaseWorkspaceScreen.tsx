import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { ModalityIcon, PriorityBadge, StatusBadge, UserAvatar } from '../components/ForensicBadges';
import { UploadEvidenceModal } from '../components/UploadEvidenceModal';
import { CaseStatus } from '../types/forensic';

const TABS = ['Overview', 'Evidence', 'Timeline', 'Analysis', 'Tasks', 'Reports'] as const;

export const CaseWorkspaceScreen: React.FC = () => {
  const {
    cases,
    selectedCaseId,
    setSelectedCaseId,
    caseWorkspaceTab,
    setCaseWorkspaceTab,
    evidence,
    observations,
    timeline,
    tasks,
    reports,
    users,
    auditLogs,
    currentUser,
    updateCaseStatus,
    updateTaskStatus,
    navigate,
    formatTs,
    pushToast,
  } = useApp();

  const [uploadOpen, setUploadOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const [queryText, setQueryText] = useState('');
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState('');
  const [queryResult, setQueryResult] = useState<{
    answer: string;
    citedIds: string[];
    caveats: string[];
    model?: string;
  } | null>(null);

  const activeCase = cases.find((c) => c.id === selectedCaseId) || cases[0];

  useEffect(() => {
    setQueryResult(null);
    setQueryError('');
    setQueryText('');
    setMoreOpen(false);
  }, [activeCase?.id]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  if (!activeCase) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        No cases found. Create a case in Case Management.
      </div>
    );
  }

  const caseEvidence = evidence.filter((e) => e.caseId === activeCase.id);
  const caseObs = observations.filter((o) => o.caseId === activeCase.id);
  const caseTimeline = timeline
    .filter((t) => t.caseId === activeCase.id)
    .sort((a, b) => a.originalEventTime.localeCompare(b.originalEventTime));
  const caseTasks = tasks.filter((t) => t.caseId === activeCase.id);
  const caseReports = reports.filter((r) => r.caseId === activeCase.id);
  const lead = users.find((u) => u.id === activeCase.leadInvestigatorId);
  const team = users.filter((u) => activeCase.teamMemberIds.includes(u.id));

  const handleInvestigatorQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryText.trim()) return;
    setQueryLoading(true);
    setQueryError('');
    try {
      const contextItems = [
        ...caseEvidence.map((ev) => ({
          id: ev.id,
          type: `Evidence (${ev.modality})`,
          title: ev.fileName,
          timestamp: ev.capturedAt,
          status: ev.status,
          content: ev.aiSummary || ev.transcript || ev.textContent || ev.sourceDevice,
        })),
        ...caseObs.map((o) => ({
          id: o.id,
          type: 'AI Observation',
          title: o.label,
          timestamp: o.createdAt,
          status: o.status,
          content: `${o.description} (Confidence ${Math.round(o.confidence * 100)}%)`,
        })),
        ...caseTimeline.map((tl) => ({
          id: tl.id,
          type: `Timeline (${tl.category})`,
          title: tl.title,
          timestamp: tl.originalEventTime,
          status: tl.verified ? 'Verified' : 'Unverified',
          content: tl.description,
        })),
        ...caseTasks.map((tk) => ({
          id: tk.id,
          type: 'Investigative Task',
          title: tk.title,
          timestamp: tk.updatedAt,
          status: tk.status,
          content: `${tk.description} (Due ${tk.dueDate})`,
        })),
        ...caseReports.map((rp) => ({
          id: rp.id,
          type: `Report (${rp.reportType})`,
          title: rp.title,
          timestamp: rp.updatedAt,
          status: rp.status,
          content: rp.sections.map((s) => `${s.title}: ${s.content}`).join(' '),
        })),
      ];

      const controller = new AbortController();
      const timeoutTimer = window.setTimeout(() => controller.abort(), 45000);
      let res: Response;
      let textBody: string;
      try {
        res = await fetch('/api/ai/investigator-query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            caseId: activeCase.id,
            caseTitle: activeCase.title,
            question: queryText.trim(),
            contextItems,
          }),
        });
        textBody = await res.text();
      } finally {
        window.clearTimeout(timeoutTimer);
      }
      let data: {
        answer?: string;
        citedIds?: string[];
        caveats?: string[];
        model?: string;
        error?: string;
      };
      try {
        data = JSON.parse(textBody);
      } catch {
        throw new Error(`Query service error (${res.status}).`);
      }
      if (!res.ok) {
        throw new Error(data.error || 'Investigator query failed.');
      }
      setQueryResult({
        answer: data.answer || '',
        citedIds: Array.isArray(data.citedIds) ? data.citedIds : [],
        caveats: Array.isArray(data.caveats) ? data.caveats : [],
        model: data.model,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setQueryError('Investigator query timed out after 45 seconds. Please try again.');
      } else {
        setQueryError(err instanceof Error ? err.message : 'Investigator query failed.');
      }
    } finally {
      setQueryLoading(false);
    }
  };

  const handleCitedClick = (cid: string) => {
    const ev = caseEvidence.find((item) => item.id === cid);
    if (ev) {
      navigate('evidence-analysis', { caseId: activeCase.id, evidenceId: ev.id });
      return;
    }
    const obs = caseObs.find((item) => item.id === cid);
    if (obs) {
      navigate('evidence-analysis', { caseId: activeCase.id, evidenceId: obs.evidenceId });
      return;
    }
    const tl = caseTimeline.find((item) => item.id === cid);
    if (tl) {
      navigate('timeline', { caseId: activeCase.id });
      return;
    }
    const rpt = caseReports.find((item) => item.id === cid);
    if (rpt) {
      navigate('reports', { caseId: activeCase.id, reportId: rpt.id });
      return;
    }
    const tsk = caseTasks.find((item) => item.id === cid);
    if (tsk) {
      navigate('tasks', { caseId: activeCase.id, filterCaseId: activeCase.id });
    }
  };

  return (
    <div className="space-y-6">
      {/* Case Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => navigate('cases')}
            className="text-slate-500 hover:text-electric-blue flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[16px]">arrow_back</span>
            Cases
          </button>
          <span className="text-slate-400">/</span>
          <select
            value={activeCase.id}
            onChange={(e) => setSelectedCaseId(e.target.value)}
            className="px-2.5 py-1 rounded-lg bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant font-mono font-semibold text-xs"
          >
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id} — {c.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Atmospheric Case Header */}
      <section className="rounded-xl bg-gradient-to-r from-[#0f172a] via-[#14203b] to-[#11192e] text-white border border-outline-variant/60 p-5 shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-electric-blue/25 border border-electric-blue/50 text-blue-200">
                {activeCase.id}
              </span>
              <StatusBadge status={activeCase.status} />
              <PriorityBadge priority={activeCase.priority} />
            </div>
            <h1 className="text-xl font-bold tracking-tight">{activeCase.title}</h1>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
              <span>{activeCase.category}</span>
              <span>·</span>
              <span>{activeCase.location}</span>
              {lead && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <UserAvatar name={lead.name} avatarUrl={lead.avatarUrl} size="sm" />
                    Lead: {lead.name}
                  </span>
                </>
              )}
            </div>
          </div>

          <div ref={moreMenuRef} className="flex flex-wrap items-center gap-2 relative shrink-0">
            {currentUser.permissions.uploadEvidence && (
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="px-3.5 py-2 rounded-lg bg-electric-blue hover:bg-blue-600 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[16px]">add_photo_alternate</span>
                Add Evidence
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const targetEv = caseEvidence[0];
                if (!targetEv) {
                  pushToast({
                    title: 'No Case Exhibits Yet',
                    description: 'Ingest an evidence file to launch AI Analysis Studio.',
                    variant: 'info',
                  });
                  if (currentUser.permissions.uploadEvidence) {
                    setUploadOpen(true);
                  }
                  return;
                }
                navigate('evidence-analysis', {
                  caseId: activeCase.id,
                  evidenceId: targetEv.id,
                });
              }}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]">biotech</span>
              Run Analysis
            </button>
            <button
              type="button"
              onClick={() => navigate('reports', { caseId: activeCase.id, mode: 'editor' })}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]">summarize</span>
              Generate Report
            </button>
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15"
              aria-label="More case actions"
            >
              <span className="material-symbols-outlined text-[18px]">more_vert</span>
            </button>
            {moreOpen && (
              <div className="absolute right-0 top-11 w-48 rounded-xl bg-white dark:bg-surface-container text-slate-900 dark:text-on-surface border border-slate-200 dark:border-outline-variant shadow-2xl p-1.5 z-40">
                {(['Active', 'Under Review', 'Archived', 'Closed'] as CaseStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      void updateCaseStatus(activeCase.id, st);
                      setMoreOpen(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-lg text-xs flex items-center justify-between ${
                      activeCase.status === st
                        ? 'bg-electric-blue/15 text-electric-blue font-semibold'
                        : 'hover:bg-slate-100 dark:hover:bg-surface-container-high'
                    }`}
                  >
                    <span>Set Status: {st}</span>
                    {activeCase.status === st && (
                      <span className="material-symbols-outlined text-[14px]">check</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 6 Sub-Tabs */}
        <div className="mt-5 pt-3 border-t border-white/10 flex flex-wrap gap-1.5">
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setCaseWorkspaceTab(tab)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                caseWorkspaceTab === tab
                  ? 'bg-white text-slate-900'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {tab}
              {tab === 'Evidence' && ` (${caseEvidence.length})`}
              {tab === 'Tasks' && ` (${caseTasks.length})`}
              {tab === 'Reports' && ` (${caseReports.length})`}
            </button>
          ))}
        </div>
      </section>

      {/* Tab Content */}
      {caseWorkspaceTab === 'Overview' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 space-y-6">
            <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-4">
              <h2 className="text-sm font-bold">Case Description &amp; Parameters</h2>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-on-surface-variant">
                {activeCase.description}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high">
                  <div className="text-[11px] text-slate-500 dark:text-outline">Incident Date</div>
                  <div className="text-xs font-mono font-semibold mt-1 tabular-nums">
                    {activeCase.incidentDate.slice(0, 10)}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high">
                  <div className="text-[11px] text-slate-500 dark:text-outline">Evidence Items</div>
                  <div className="text-xs font-mono font-semibold mt-1 tabular-nums">
                    {caseEvidence.length} WORM Locked
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high">
                  <div className="text-[11px] text-slate-500 dark:text-outline">Verified Findings</div>
                  <div className="text-xs font-mono font-semibold text-status-verified mt-1 tabular-nums">
                    {caseObs.filter((o) => o.status === 'Verified').length} Confirmed
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high">
                  <div className="text-[11px] text-slate-500 dark:text-outline">Pending Review</div>
                  <div className="text-xs font-mono font-semibold text-status-pending mt-1 tabular-nums">
                    {caseObs.filter((o) => o.status === 'Pending Review').length} Queued
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-outline-variant/50 flex items-center justify-between">
                <h3 className="text-sm font-bold">Case Exhibits</h3>
                <button
                  type="button"
                  onClick={() => setCaseWorkspaceTab('Evidence')}
                  className="text-xs font-semibold text-electric-blue hover:underline"
                >
                  See All
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-outline-variant/30">
                {caseEvidence.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-slate-500">
                    No exhibits ingested for {activeCase.id} yet.
                  </div>
                ) : (
                  caseEvidence.slice(0, 4).map((ev) => (
                    <div key={ev.id} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-surface-container-high flex items-center justify-center text-forensic-cyan shrink-0">
                          <ModalityIcon modality={ev.modality} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{ev.fileName}</div>
                          <div className="text-[11px] font-mono text-slate-400 truncate">
                            {ev.id} · SHA-256 {ev.sha256.slice(0, 12)}...
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge status={ev.status} />
                        <button
                          type="button"
                          onClick={() =>
                            navigate('evidence-analysis', {
                              caseId: activeCase.id,
                              evidenceId: ev.id,
                            })
                          }
                          className="px-2.5 py-1 rounded bg-electric-blue/15 text-electric-blue dark:text-primary text-xs font-semibold hover:bg-electric-blue hover:text-white"
                        >
                          Inspect
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 space-y-3">
              <h3 className="text-sm font-bold">Investigation Team</h3>
              <div className="space-y-2.5">
                {team.map((member) => (
                  <div key={member.id} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar
                        name={member.name}
                        avatarUrl={member.avatarUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{member.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-outline truncate">
                          {member.role}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-[10px] text-slate-400">{member.badgeNumber}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-4 space-y-3">
              <h3 className="text-sm font-bold">Recent Case Audit Activity</h3>
              <div className="space-y-2.5 text-xs">
                {auditLogs
                  .filter(
                    (a) =>
                      a.targetId === activeCase.id ||
                      caseEvidence.some((e) => e.id === a.targetId) ||
                      caseObs.some((o) => o.id === a.targetId) ||
                      caseTasks.some((t) => t.id === a.targetId) ||
                      caseReports.some((r) => r.id === a.targetId),
                  )
                  .slice(0, 5)
                  .map((a) => (
                    <div key={a.id} className="border-l-2 border-electric-blue/50 pl-2.5">
                      <div className="font-semibold">{a.action}</div>
                      <div className="text-[11px] text-slate-500 dark:text-on-surface-variant">
                        {a.details}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {caseWorkspaceTab === 'Evidence' && (
        <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-outline-variant/50 flex items-center justify-between">
            <h2 className="text-sm font-bold">Case Evidence Vault ({caseEvidence.length})</h2>
            <button
              type="button"
              onClick={() => navigate('evidence', { caseId: activeCase.id })}
              className="text-xs font-semibold text-electric-blue hover:underline"
            >
              Open Global Evidence Library
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-surface-container-low text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Exhibit ID</th>
                  <th className="px-4 py-2.5">Filename</th>
                  <th className="px-4 py-2.5">Modality</th>
                  <th className="px-4 py-2.5">SHA-256 Digest</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-outline-variant/30">
                {caseEvidence.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No evidence exhibits uploaded for {activeCase.id} yet.
                    </td>
                  </tr>
                ) : (
                  caseEvidence.map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-4 py-3 font-mono font-bold text-forensic-cyan">{ev.id}</td>
                      <td className="px-4 py-3 font-medium">{ev.fileName}</td>
                      <td className="px-4 py-3">{ev.modality}</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                        {ev.sha256.slice(0, 18)}...
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={ev.status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            navigate('evidence-analysis', {
                              caseId: activeCase.id,
                              evidenceId: ev.id,
                            })
                          }
                          className="px-3 py-1 rounded bg-electric-blue text-white font-semibold"
                        >
                          View &amp; Analyze
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {caseWorkspaceTab === 'Timeline' && (
        <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold">Chronological Event Sequence</h2>
              <p className="text-[11px] text-slate-500 dark:text-outline">
                Chronological proximity does not imply causal relationship.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('timeline', { caseId: activeCase.id })}
              className="px-3 py-1.5 rounded-lg bg-electric-blue text-white text-xs font-semibold"
            >
              Open Interactive &amp; 3D Timeline
            </button>
          </div>
          <div className="space-y-3">
            {caseTimeline.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No chronological events recorded for {activeCase.id} yet.
              </div>
            ) : (
              caseTimeline.map((tl) => (
                <div
                  key={tl.id}
                  className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-forensic-cyan tabular-nums">
                        {formatTs(tl.originalEventTime)}
                      </span>
                      <StatusBadge status={tl.verified ? 'Verified' : 'Pending Review'} />
                    </div>
                    <div className="text-xs font-bold mt-1">{tl.title}</div>
                    <div className="text-xs text-slate-500 dark:text-on-surface-variant">
                      {tl.description}
                    </div>
                  </div>
                  {tl.evidenceId && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate('evidence-analysis', {
                          caseId: activeCase.id,
                          evidenceId: tl.evidenceId,
                        })
                      }
                      className="px-2.5 py-1 rounded border border-electric-blue/40 text-electric-blue text-xs font-semibold shrink-0"
                    >
                      Open {tl.evidenceId}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {caseWorkspaceTab === 'Analysis' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Grounded Investigator Query Assistant */}
          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[18px] text-ai-violet">
                    psychology
                  </span>
                  Grounded Investigator Query Assistant
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-outline mt-0.5">
                  Answers strictly cite stored case evidence, transcripts, and observations.
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-800 dark:text-amber-200">
              Data-Transmission Notice: Submitting a query sends selected case text metadata to the server-side Groq LLM via Flask. Unverified AI observations remain advisory only.
            </div>

            <form onSubmit={handleInvestigatorQuery} className="space-y-3">
              <textarea
                rows={3}
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Ask a grounded question, e.g.: Which exhibits mention a sedan and what are their recorded UTC timestamps?"
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              />
              <button
                type="submit"
                disabled={queryLoading}
                className="px-4 py-2 rounded-lg bg-ai-violet hover:bg-violet-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                {queryLoading ? 'Querying Case Records...' : 'Run Grounded Query'}
              </button>
            </form>

            {queryError && (
              <div className="p-3 rounded-lg bg-status-critical/15 border border-status-critical/40 text-xs text-red-700 dark:text-red-300">
                {queryError}
              </div>
            )}

            {queryResult && (
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant space-y-2.5 text-xs">
                <div className="font-semibold text-slate-900 dark:text-white">
                  {queryResult.answer}
                </div>
                {queryResult.citedIds.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">Cited Records:</span>
                    {queryResult.citedIds.map((cid) => (
                      <button
                        key={cid}
                        type="button"
                        onClick={() => handleCitedClick(cid)}
                        className="px-2 py-0.5 rounded bg-electric-blue/15 hover:bg-electric-blue hover:text-white font-mono text-[11px] text-electric-blue dark:text-primary transition-colors"
                      >
                        {cid}
                      </button>
                    ))}
                  </div>
                )}
                {queryResult.caveats.length > 0 && (
                  <ul className="list-disc pl-4 text-[11px] text-slate-500 dark:text-on-surface-variant space-y-0.5">
                    {queryResult.caveats.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Case Observations Summary */}
          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-3">
            <h2 className="text-sm font-bold">Case AI Observations ({caseObs.length})</h2>
            <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
              {caseObs.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No AI observations generated for {activeCase.id} yet.
                </div>
              ) : (
                caseObs.map((o) => (
                  <div
                    key={o.id}
                    onClick={() =>
                      navigate('evidence-analysis', {
                        caseId: activeCase.id,
                        evidenceId: o.evidenceId,
                      })
                    }
                    className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant/50 cursor-pointer hover:border-electric-blue"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{o.label}</span>
                      <StatusBadge status={o.status} />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-on-surface-variant mt-1">
                      {o.description}
                    </p>
                    <div className="text-[10px] font-mono text-slate-400 mt-1">
                      {o.evidenceId} · Confidence {Math.round(o.confidence * 100)}%
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {caseWorkspaceTab === 'Tasks' && (
        <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">Case Investigative Tasks ({caseTasks.length})</h2>
            <button
              type="button"
              onClick={() => navigate('tasks', { caseId: activeCase.id, filterCaseId: activeCase.id })}
              className="text-xs font-semibold text-electric-blue hover:underline"
            >
              Open Full Task Board
            </button>
          </div>
          <div className="space-y-2">
            {caseTasks.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                No investigative tasks assigned to {activeCase.id}.
              </div>
            ) : (
              caseTasks.map((t) => (
                <div
                  key={t.id}
                  className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant/50 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-bold">
                      <span className="font-mono text-electric-blue mr-2">{t.id}</span>
                      {t.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-outline mt-0.5">
                      Due {t.dueDate} · Assignee:{' '}
                      {users.find((u) => u.id === t.assigneeId)?.name || t.assigneeId}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <PriorityBadge priority={t.priority} />
                    <select
                      value={t.status}
                      onChange={(e) =>
                        void updateTaskStatus(t.id, e.target.value as 'Pending' | 'In Progress' | 'Completed')
                      }
                      className="px-2 py-1 rounded bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant text-xs font-semibold"
                    >
                      <option value="Pending">Pending</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Completed">Completed</option>
                    </select>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {caseWorkspaceTab === 'Reports' && (
        <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">Case Reports ({caseReports.length})</h2>
            <button
              type="button"
              onClick={() => navigate('reports', { caseId: activeCase.id, mode: 'editor' })}
              className="px-3 py-1.5 rounded-lg bg-electric-blue text-white text-xs font-semibold"
            >
              Open Report Editor
            </button>
          </div>
          <div className="space-y-2">
            {caseReports.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                No reports drafted for {activeCase.id} yet.
              </div>
            ) : (
              caseReports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => navigate('reports', { caseId: activeCase.id, reportId: r.id })}
                  className="w-full text-left p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant/50 hover:border-electric-blue flex items-center justify-between gap-3 transition-colors"
                >
                  <div>
                    <div className="text-xs font-bold">
                      <span className="font-mono text-electric-blue mr-2">{r.id}</span>
                      {r.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-outline">
                      {r.reportType} · Version {r.version}
                    </div>
                  </div>
                  <StatusBadge status={r.status} />
                </button>
              ))
            )}
          </div>
        </div>
      )}

      <UploadEvidenceModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        defaultCaseId={activeCase.id}
      />
    </div>
  );
};
