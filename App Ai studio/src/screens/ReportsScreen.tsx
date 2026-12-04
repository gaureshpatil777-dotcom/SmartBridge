import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { ForensicReport, ReportSection, ReportStatus } from '../types/forensic';
import { Modal, StatusBadge } from '../components/ForensicBadges';

export const ReportsScreen: React.FC = () => {
  const {
    reports,
    cases,
    evidence,
    observations,
    users,
    currentUser,
    selectedCaseId,
    navIntent,
    clearNavIntent,
    createOrSaveReport,
    reviewReport,
    formatTs,
    pushToast,
  } = useApp();

  const [mode, setMode] = useState<'directory' | 'editor'>('directory');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [statusFilter, setStatusFilter] = useState('All');
  const [selectedReportId, setSelectedReportId] = useState<string | null>(reports[0]?.id || null);

  // Review Modal
  const [reviewModal, setReviewModal] = useState<'Approved' | 'Finalized' | 'Revision Requested' | null>(null);
  const [reviewComment, setReviewComment] = useState('');

  // 4-step Report Wizard & Structured Editor State
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [wizCaseId, setWizCaseId] = useState(selectedCaseId);
  const [wizTitle, setWizTitle] = useState('');
  const [wizType, setWizType] = useState<ForensicReport['reportType']>('Forensic Summary');
  const [wizEvidenceIds, setWizEvidenceIds] = useState<string[]>([]);
  const [wizObsIds, setWizObsIds] = useState<string[]>([]);
  const [wizSections, setWizSections] = useState<ReportSection[]>([]);
  const [sectionsEdited, setSectionsEdited] = useState(false);
  const [summaryNote, setSummaryNote] = useState('');

  const buildSections = useCallback(
    (caseId: string, evIds: string[], obsIds: string[]): ReportSection[] => {
      const targetCase = cases.find((c) => c.id === caseId);
      const selectedObs = observations.filter(
        (o) => o.caseId === caseId && obsIds.includes(o.id),
      );
      const verifiedObs = selectedObs.filter((o) => o.status === 'Verified');
      const unverifiedObs = selectedObs.filter((o) => o.status !== 'Verified');
      const selectedEv = evidence.filter((e) => e.caseId === caseId && evIds.includes(e.id));

      return [
        {
          id: 'SEC-1',
          title: '1. Executive Forensic Summary',
          sourceType: 'Investigator Narrative',
          content:
            targetCase
              ? `${targetCase.title} (${targetCase.id}) — ${targetCase.description}\nIncluded WORM Exhibits: ${
                  selectedEv.map((e) => `${e.id} (${e.fileName})`).join(', ') || 'None selected'
                }.`
              : 'Summarize case scope, chain-of-custody verification, and evidentiary timeline.',
          linkedIds: evIds,
        },
        {
          id: 'SEC-2',
          title: '2. Human-Verified Findings',
          sourceType: 'Verified Finding',
          content:
            verifiedObs
              .map((o) => `[${o.id}] (${o.evidenceId}) ${o.label}: ${o.description}`)
              .join('\n') || 'No verified findings selected.',
          linkedIds: verifiedObs.map((o) => o.id),
        },
        {
          id: 'SEC-3',
          title: '3. AI-Generated Content (Requires Investigator Sign-Off)',
          sourceType: 'AI-Generated Content',
          content:
            unverifiedObs
              .map(
                (o) =>
                  `[${o.id}] (${o.evidenceId}) ${o.label} (${Math.round(o.confidence * 100)}% · ${
                    o.status
                  }): ${o.description}`,
              )
              .join('\n') || 'No unverified AI observations included.',
          linkedIds: unverifiedObs.map((o) => o.id),
        },
      ];
    },
    [cases, evidence, observations],
  );

  const initializeWizardForCase = useCallback(
    (caseId: string) => {
      const cEv = evidence.filter((e) => e.caseId === caseId).map((e) => e.id);
      const cObs = observations
        .filter((o) => o.caseId === caseId && o.status !== 'Rejected')
        .map((o) => o.id);
      setWizCaseId(caseId);
      setWizTitle(`Forensic Evidentiary Brief — ${caseId}`);
      setWizEvidenceIds(cEv);
      setWizObsIds(cObs);
      setWizSections(buildSections(caseId, cEv, cObs));
      setSectionsEdited(false);
    },
    [evidence, observations, buildSections],
  );

  const startNewReport = useCallback(
    (targetCaseId = selectedCaseId) => {
      setEditingId(undefined);
      setWizType('Forensic Summary');
      initializeWizardForCase(targetCaseId);
      setSummaryNote('Initial structured forensic draft.');
      setStep(1);
      setMode('editor');
    },
    [selectedCaseId, initializeWizardForCase],
  );

  useEffect(() => {
    if (navIntent?.screen !== 'reports') return;
    if (navIntent.mode === 'editor') {
      startNewReport(navIntent.caseId || selectedCaseId);
    } else if (navIntent.reportId) {
      setSelectedReportId(navIntent.reportId);
      setMode('directory');
    }
    clearNavIntent();
  }, [navIntent, clearNavIntent, startNewReport, selectedCaseId]);

  const filteredReports = useMemo(() => {
    return reports.filter((r) => (statusFilter === 'All' ? true : r.status === statusFilter));
  }, [reports, statusFilter]);

  const selectedReport =
    filteredReports.find((r) => r.id === selectedReportId) || filteredReports[0];

  const openReportForEdit = (rpt: ForensicReport) => {
    if (rpt.status === 'Finalized') {
      pushToast({
        title: 'Report is Finalized & Locked',
        description: 'Finalized court packages are read-only and cannot be modified.',
        variant: 'warning',
      });
      return;
    }
    setEditingId(rpt.id);
    setWizCaseId(rpt.caseId);
    setWizTitle(rpt.title);
    setWizType(rpt.reportType);
    setWizEvidenceIds([...rpt.evidenceIds]);
    setWizObsIds([...rpt.observationIds]);
    setWizSections(rpt.sections.map((s) => ({ ...s, linkedIds: [...s.linkedIds] })));
    setSectionsEdited(true);
    setSummaryNote(`Revision v${rpt.version + 1}`);
    setStep(3);
    setMode('editor');
  };

  const saveReport = async (targetStatus: ReportStatus) => {
    if (!wizTitle.trim()) {
      pushToast({ title: 'Report title is required', variant: 'warning' });
      setStep(1);
      return;
    }
    if (wizSections.length === 0) {
      pushToast({ title: 'Include at least one report section', variant: 'warning' });
      setStep(3);
      return;
    }
    try {
      const saved = await createOrSaveReport({
        id: editingId,
        caseId: wizCaseId,
        title: wizTitle.trim(),
        reportType: wizType,
        status: targetStatus,
        evidenceIds: wizEvidenceIds,
        observationIds: wizObsIds,
        sections: wizSections,
        summaryNote: summaryNote.trim() || `Saved as ${targetStatus}`,
      });
      setSelectedReportId(saved.id);
      setMode('directory');
    } catch (err) {
      pushToast({
        title: 'Unable to save report',
        description: err instanceof Error ? err.message : 'Save failed',
        variant: 'error',
      });
    }
  };

  const handleConfirmReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReport || !reviewModal) return;
    await reviewReport(selectedReport.id, reviewModal, reviewComment.trim() || reviewModal);
    setReviewModal(null);
    setReviewComment('');
  };

  const caseEv = evidence.filter((e) => e.caseId === wizCaseId);
  const caseObs = observations.filter((o) => o.caseId === wizCaseId);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Reports &amp; Evidentiary Packages</h1>
          <p className="text-xs text-slate-500 dark:text-on-surface-variant mt-0.5">
            Structured reporting separating verified forensic findings from unverified AI output.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode('directory')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border ${
              mode === 'directory'
                ? 'bg-electric-blue text-white border-electric-blue'
                : 'bg-white dark:bg-surface-container border-slate-200 dark:border-outline-variant'
            }`}
          >
            Reports Directory
          </button>
          <button
            type="button"
            onClick={() => startNewReport()}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border flex items-center gap-1.5 ${
              mode === 'editor'
                ? 'bg-electric-blue text-white border-electric-blue'
                : 'bg-white dark:bg-surface-container border-slate-200 dark:border-outline-variant hover:border-electric-blue'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">edit_document</span>
            Create Report
          </button>
        </div>
      </div>

      {mode === 'directory' ? (
        <>
          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-3.5 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap gap-1.5">
              {['All', 'Draft', 'In Review', 'Approved', 'Finalized', 'Revision Requested'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                    statusFilter === st
                      ? 'bg-electric-blue text-white border-electric-blue'
                      : 'bg-slate-50 dark:bg-surface-container-high border-slate-200 dark:border-outline-variant'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-surface-container-high p-0.5 border border-slate-200 dark:border-outline-variant">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded ${viewMode === 'table' ? 'bg-electric-blue text-white' : ''}`}
              >
                <span className="material-symbols-outlined text-[17px]">table_rows</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`p-1.5 rounded ${viewMode === 'cards' ? 'bg-electric-blue text-white' : ''}`}
              >
                <span className="material-symbols-outlined text-[17px]">view_agenda</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-7 no-print">
              {viewMode === 'table' ? (
                <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-surface-container-low text-[11px] uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Report</th>
                          <th className="px-4 py-2.5">Case</th>
                          <th className="px-4 py-2.5">Ver.</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Updated</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-outline-variant/30">
                        {filteredReports.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                              No reports match the active status filter.
                            </td>
                          </tr>
                        ) : (
                          filteredReports.map((r) => (
                            <tr
                              key={r.id}
                              onClick={() => setSelectedReportId(r.id)}
                              className={`cursor-pointer ${
                                selectedReport?.id === r.id
                                  ? 'bg-electric-blue/10'
                                  : 'hover:bg-slate-50 dark:hover:bg-surface-container-high'
                              }`}
                            >
                              <td className="px-4 py-3">
                                <div className="font-bold">{r.title}</div>
                                <div className="font-mono text-[11px] text-electric-blue">
                                  {r.id} · {r.reportType}
                                </div>
                              </td>
                              <td className="px-4 py-3 font-mono">{r.caseId}</td>
                              <td className="px-4 py-3 font-mono">v{r.version}</td>
                              <td className="px-4 py-3">
                                <StatusBadge status={r.status} />
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-[11px] text-slate-400 tabular-nums">
                                {r.updatedAt.slice(0, 10)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                filteredReports.length === 0 ? (
                  <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-8 text-center text-xs text-slate-500">
                    No reports match the active status filter.
                  </div>
                ) : (
                <div className="space-y-3">
                  {filteredReports.map((r) => (
                    <div
                      key={r.id}
                      onClick={() => setSelectedReportId(r.id)}
                      className={`p-4 rounded-xl bg-white dark:bg-surface-container border cursor-pointer ${
                        selectedReport?.id === r.id
                          ? 'border-electric-blue'
                          : 'border-slate-200 dark:border-outline-variant/60'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-electric-blue">{r.id}</span>
                        <StatusBadge status={r.status} />
                      </div>
                      <div className="text-sm font-bold mt-1">{r.title}</div>
                      <div className="text-xs text-slate-500 mt-1">
                        {r.caseId} · {r.reportType} · v{r.version}
                      </div>
                    </div>
                  ))}
                </div>
                )
              )}
            </div>

            {/* Right Report Details Panel (also printable!) */}
            <div className="xl:col-span-5 print:col-span-12 print-surface rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-4">
              {!selectedReport ? (
                <p className="text-xs text-slate-500">Select a report to inspect.</p>
              ) : (
                <div className="space-y-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-electric-blue">
                      {selectedReport.id} (v{selectedReport.version})
                    </span>
                    <StatusBadge status={selectedReport.status} />
                  </div>
                  <h2 className="text-base font-bold">{selectedReport.title}</h2>
                  <div className="text-[11px] text-slate-500 dark:text-outline">
                    Case {selectedReport.caseId} · Author:{' '}
                    {users.find((u) => u.id === selectedReport.authorId)?.name || selectedReport.authorId} · Updated{' '}
                    {formatTs(selectedReport.updatedAt)}
                  </div>

                  {/* Referenced Exhibits & SHA-256 Chain of Custody */}
                  {selectedReport.evidenceIds.length > 0 && (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant/40 space-y-1.5">
                      <div className="text-[11px] font-bold">Referenced Exhibits (SHA-256)</div>
                      <div className="space-y-1">
                        {selectedReport.evidenceIds.map((evId) => {
                          const ev = evidence.find((e) => e.id === evId);
                          return (
                            <div key={evId} className="font-mono text-[10px] flex items-center justify-between gap-2">
                              <span className="truncate">
                                {evId} {ev ? `· ${ev.fileName}` : ''}
                              </span>
                              {ev && (
                                <span className="text-emerald-600 dark:text-emerald-400 shrink-0">
                                  {ev.sha256.slice(0, 14)}...
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Sections Preview */}
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-outline-variant/40">
                    {selectedReport.sections.map((sec) => (
                      <div
                        key={sec.id}
                        className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant/40 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold">{sec.title}</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              sec.sourceType === 'Verified Finding'
                                ? 'bg-status-verified/15 text-emerald-700 dark:text-emerald-300'
                                : sec.sourceType === 'AI-Generated Content'
                                ? 'bg-status-pending/15 text-amber-700 dark:text-amber-300'
                                : 'bg-electric-blue/15 text-blue-700 dark:text-blue-300'
                            }`}
                          >
                            {sec.sourceType}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap text-slate-600 dark:text-on-surface-variant leading-relaxed">
                          {sec.content}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Version & Review History */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-outline-variant/40">
                    <div>
                      <div className="text-[11px] font-bold mb-1">Version History</div>
                      <div className="space-y-1.5">
                        {selectedReport.versions.map((v) => (
                          <div key={v.version} className="text-[11px] text-slate-500">
                            <span className="font-mono font-bold text-slate-700 dark:text-white">
                              v{v.version}
                            </span>{' '}
                            · {v.savedBy} ({v.status})
                          </div>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-bold mb-1">Review History</div>
                      <div className="space-y-1.5">
                        {selectedReport.reviewNotes.map((rn, idx) => (
                          <div key={idx} className="text-[11px] text-slate-500">
                            <span className="font-semibold text-slate-700 dark:text-white">
                              {rn.action}
                            </span>{' '}
                            by {rn.reviewer} · {formatTs(rn.timestamp)}
                            {rn.comment && <div className="italic text-[10px]">&ldquo;{rn.comment}&rdquo;</div>}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-200 dark:border-outline-variant/40 no-print">
                    {selectedReport.status !== 'Finalized' && (
                      <button
                        type="button"
                        onClick={() => openReportForEdit(selectedReport)}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant font-semibold"
                      >
                        Edit Revision
                      </button>
                    )}
                    {currentUser.permissions.finalizeReports &&
                      selectedReport.status !== 'Finalized' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setReviewModal('Finalized')}
                            className="px-3 py-1.5 rounded-lg bg-status-verified text-white font-semibold hover:bg-emerald-600"
                          >
                            Approve &amp; Finalize
                          </button>
                          <button
                            type="button"
                            onClick={() => setReviewModal('Revision Requested')}
                            className="px-3 py-1.5 rounded-lg bg-status-critical/15 text-red-700 dark:text-red-300 font-semibold"
                          >
                            Request Revision
                          </button>
                        </>
                      )}
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-3 py-1.5 rounded-lg bg-electric-blue text-white font-semibold hover:bg-blue-700 ml-auto flex items-center gap-1"
                    >
                      <span className="material-symbols-outlined text-[15px]">print</span>
                      Print / PDF
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        /* 4-Step Create Report Wizard & Structured Editor */
        <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-6 max-w-4xl mx-auto space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { n: 1, label: '1. Report Info' },
              { n: 2, label: '2. Select Exhibits' },
              { n: 3, label: '3. Structured Editor' },
              { n: 4, label: '4. Review & Submit' },
            ].map((item) => (
              <button
                key={item.n}
                type="button"
                onClick={() => setStep(item.n as 1 | 2 | 3 | 4)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold border text-left ${
                  step === item.n
                    ? 'bg-electric-blue text-white border-electric-blue'
                    : 'bg-slate-50 dark:bg-surface-container-high border-slate-200 dark:border-outline-variant'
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
                  <label className="block text-xs font-semibold mb-1">Target Case</label>
                  <select
                    value={wizCaseId}
                    disabled={Boolean(editingId)}
                    onChange={(e) => initializeWizardForCase(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs disabled:opacity-60"
                  >
                    {cases.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.id} — {c.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Report Type</label>
                  <select
                    value={wizType}
                    onChange={(e) => setWizType(e.target.value as ForensicReport['reportType'])}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                  >
                    <option value="Forensic Summary">Forensic Summary</option>
                    <option value="Court Evidentiary Package">Court Evidentiary Package</option>
                    <option value="Chain-of-Custody Audit">Chain-of-Custody Audit</option>
                    <option value="Preliminary Brief">Preliminary Brief</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Report Title</label>
                <input
                  type="text"
                  value={wizTitle}
                  onChange={(e) => setWizTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-4 py-2 rounded-lg bg-electric-blue text-white text-xs font-semibold"
                >
                  Next: Select Exhibits &amp; Findings
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 text-xs">
              <div>
                <div className="font-bold mb-2">Include Exhibits ({caseEv.length})</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {caseEv.map((ev) => (
                    <label
                      key={ev.id}
                      className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-outline-variant bg-slate-50 dark:bg-surface-container-high cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={wizEvidenceIds.includes(ev.id)}
                        onChange={(e) =>
                          setWizEvidenceIds((prev) =>
                            e.target.checked
                              ? [...prev, ev.id]
                              : prev.filter((x) => x !== ev.id),
                          )
                        }
                      />
                      <span className="font-mono font-bold text-forensic-cyan">{ev.id}</span>
                      <span className="truncate">{ev.fileName}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-bold mb-2">Include Observations ({caseObs.length})</div>
                <div className="space-y-1.5">
                  {caseObs.map((o) => (
                    <label
                      key={o.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-outline-variant bg-slate-50 dark:bg-surface-container-high cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={wizObsIds.includes(o.id)}
                          onChange={(e) =>
                            setWizObsIds((prev) =>
                              e.target.checked
                                ? [...prev, o.id]
                                : prev.filter((x) => x !== o.id),
                            )
                          }
                        />
                        <span className="font-mono font-bold">{o.id}</span>
                        <span>{o.label}</span>
                      </span>
                      <StatusBadge status={o.status} />
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-between">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-outline-variant font-semibold"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!sectionsEdited) {
                      setWizSections(buildSections(wizCaseId, wizEvidenceIds, wizObsIds));
                    }
                    setStep(3);
                  }}
                  className="px-4 py-2 rounded-lg bg-electric-blue text-white font-semibold"
                >
                  Next: Structured Editor
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setWizSections(buildSections(wizCaseId, wizEvidenceIds, wizObsIds));
                    setSectionsEdited(false);
                    pushToast({ title: 'Sections synchronized with selected exhibits & observations', variant: 'info' });
                  }}
                  className="px-3 py-1.5 rounded-lg border border-forensic-cyan/40 bg-forensic-cyan/10 text-cyan-700 dark:text-cyan-300 text-[11px] font-semibold"
                >
                  Sync Sections from Selected Exhibits
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSectionsEdited(true);
                    setWizSections((prev) => [
                      ...prev,
                      {
                        id: `SEC-${prev.length + 1}-${Date.now().toString().slice(-3)}`,
                        title: `${prev.length + 1}. Additional Investigator Narrative`,
                        sourceType: 'Investigator Narrative',
                        content: '',
                        linkedIds: [],
                      },
                    ]);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-outline-variant text-[11px] font-semibold hover:border-electric-blue"
                >
                  + Add Narrative Section
                </button>
              </div>

              {wizSections.map((sec, idx) => (
                <div
                  key={sec.id}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      value={sec.title}
                      onChange={(e) => {
                        setSectionsEdited(true);
                        setWizSections((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s)),
                        );
                      }}
                      className="font-bold text-xs bg-transparent border-b border-transparent focus:border-electric-blue focus:outline-none flex-1"
                    />
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          sec.sourceType === 'Verified Finding'
                            ? 'bg-status-verified/15 text-emerald-700 dark:text-emerald-300'
                            : sec.sourceType === 'AI-Generated Content'
                            ? 'bg-status-pending/15 text-amber-700 dark:text-amber-300'
                            : 'bg-electric-blue/15 text-blue-700 dark:text-blue-300'
                        }`}
                      >
                        {sec.sourceType}
                      </span>
                      {sec.sourceType === 'AI-Generated Content' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSectionsEdited(true);
                            setWizSections((prev) =>
                              prev.map((s, i) =>
                                i === idx ? { ...s, sourceType: 'Verified Finding' } : s,
                              ),
                            );
                          }}
                          className="px-2 py-0.5 rounded bg-status-verified text-white text-[10px] font-semibold"
                        >
                          Mark as Verified
                        </button>
                      )}
                      {wizSections.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSectionsEdited(true);
                            setWizSections((prev) => prev.filter((_, i) => i !== idx));
                          }}
                          className="text-slate-400 hover:text-status-critical text-[11px] font-semibold"
                          title="Remove section"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    rows={4}
                    value={sec.content}
                    onChange={(e) => {
                      setSectionsEdited(true);
                      setWizSections((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, content: e.target.value } : s)),
                      );
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant text-xs"
                  />
                </div>
              ))}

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
                  onClick={() => setStep(4)}
                  className="px-4 py-2 rounded-lg bg-electric-blue text-white text-xs font-semibold"
                >
                  Review &amp; Submit
                </button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant space-y-2">
                <div className="font-bold text-sm">{wizTitle}</div>
                <div className="text-slate-500">
                  Case {wizCaseId} · {wizType} · {wizEvidenceIds.length} exhibits ·{' '}
                  {wizSections.length} sections
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">Revision Summary Note</label>
                <input
                  type="text"
                  value={summaryNote}
                  onChange={(e) => setSummaryNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant"
                />
              </div>

              <div className="flex flex-wrap justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-outline-variant font-semibold"
                >
                  Back to Editor
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void saveReport('Draft')}
                    className="px-4 py-2 rounded-lg border border-electric-blue text-electric-blue font-semibold"
                  >
                    Save as Draft
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveReport('In Review')}
                    className="px-4 py-2 rounded-lg bg-electric-blue text-white font-semibold hover:bg-blue-700"
                  >
                    Submit for Supervisory Review
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Review Decision Modal */}
      <Modal
        open={Boolean(reviewModal)}
        onClose={() => setReviewModal(null)}
        title={`${reviewModal || ''} — ${selectedReport?.id || ''}`}
      >
        <form onSubmit={handleConfirmReview} className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-on-surface-variant">
            {reviewModal === 'Finalized'
              ? 'Finalizing locks this report permanently as read-only for court submission.'
              : 'Provide supervisory review feedback for the author.'}
          </p>
          <textarea
            rows={3}
            required
            value={reviewComment}
            onChange={(e) => setReviewComment(e.target.value)}
            placeholder="Supervisory review comment..."
            className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReviewModal(null)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-outline-variant text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!reviewComment.trim()}
              className="px-4 py-2 rounded-lg bg-electric-blue text-white text-xs font-semibold disabled:opacity-50"
            >
              Confirm {reviewModal}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
