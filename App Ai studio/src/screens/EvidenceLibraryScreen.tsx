import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { ModalityIcon, StatusBadge } from '../components/ForensicBadges';
import { UploadEvidenceModal } from '../components/UploadEvidenceModal';
import { formatBytes } from '../utils/crypto';

export const EvidenceLibraryScreen: React.FC = () => {
  const { evidence, cases, users, selectedCaseId, setSelectedCaseId, currentUser, navigate } = useApp();

  const [scope, setScope] = useState<'global' | 'case'>('global');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [search, setSearch] = useState('');
  const [modalityFilter, setModalityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [sourceFilter, setSourceFilter] = useState('All');
  const [uploaderFilter, setUploaderFilter] = useState('All');
  const [uploadOpen, setUploadOpen] = useState(false);

  const resetFilters = () => {
    setSearch('');
    setModalityFilter('All');
    setStatusFilter('All');
    setSourceFilter('All');
    setUploaderFilter('All');
  };

  const uniqueSources = useMemo(
    () => Array.from(new Set(evidence.map((e) => e.sourceDevice))),
    [evidence],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return evidence.filter((ev) => {
      if (scope === 'case' && ev.caseId !== selectedCaseId) return false;
      if (modalityFilter !== 'All' && ev.modality !== modalityFilter) return false;
      if (statusFilter !== 'All' && ev.status !== statusFilter) return false;
      if (sourceFilter !== 'All' && ev.sourceDevice !== sourceFilter) return false;
      if (uploaderFilter !== 'All' && ev.uploadedById !== uploaderFilter) return false;
      if (
        q &&
        !ev.id.toLowerCase().includes(q) &&
        !ev.fileName.toLowerCase().includes(q) &&
        !ev.sha256.toLowerCase().includes(q) &&
        !ev.caseId.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [evidence, scope, selectedCaseId, modalityFilter, statusFilter, sourceFilter, uploaderFilter, search]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Evidence Library (WORM Vault)</h1>
          <p className="text-xs text-slate-500 dark:text-on-surface-variant mt-0.5">
            Cryptographically hashed, read-only multimodal exhibits across active investigations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-surface-container p-0.5 border border-slate-200 dark:border-outline-variant">
            <button
              type="button"
              onClick={() => setScope('global')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                scope === 'global' ? 'bg-electric-blue text-white' : 'text-slate-600 dark:text-on-surface-variant'
              }`}
            >
              Global Vault
            </button>
            <button
              type="button"
              onClick={() => setScope('case')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                scope === 'case' ? 'bg-electric-blue text-white' : 'text-slate-600 dark:text-on-surface-variant'
              }`}
            >
              Case: {selectedCaseId}
            </button>
          </div>
          {scope === 'case' && (
            <select
              value={selectedCaseId}
              onChange={(e) => setSelectedCaseId(e.target.value)}
              aria-label="Select case scope"
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant text-xs font-mono"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id}
                </option>
              ))}
            </select>
          )}
          {currentUser.permissions.uploadEvidence && (
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="px-3.5 py-2 rounded-lg bg-electric-blue hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]">upload_file</span>
              Ingest Exhibit
            </button>
          )}
        </div>
      </div>

      {/* Filters + Table/Grid Switch */}
      <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative min-w-[210px] flex-1 max-w-xs">
            <span className="material-symbols-outlined text-[17px] text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, filename, SHA-256..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
            />
          </div>

          <select
            value={modalityFilter}
            onChange={(e) => setModalityFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
          >
            <option value="All">All Modalities</option>
            <option value="CCTV Video">CCTV Video</option>
            <option value="Image">Image</option>
            <option value="Audio">Audio</option>
            <option value="Document">Document</option>
            <option value="Device Log">Device Log</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
          >
            <option value="All">All Statuses</option>
            <option value="Analyzed">Analyzed</option>
            <option value="Pending Analysis">Pending Analysis</option>
            <option value="Flagged">Flagged</option>
            <option value="Processing">Processing</option>
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs max-w-[180px]"
          >
            <option value="All">All Sources</option>
            {uniqueSources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={uploaderFilter}
            onChange={(e) => setUploaderFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
          >
            <option value="All">All Uploaders</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>

        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-surface-container-high p-0.5 border border-slate-200 dark:border-outline-variant">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`p-1.5 rounded-md ${
              viewMode === 'table' ? 'bg-electric-blue text-white' : 'text-slate-500'
            }`}
            title="Table View"
          >
            <span className="material-symbols-outlined text-[18px]">table_rows</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`p-1.5 rounded-md ${
              viewMode === 'grid' ? 'bg-electric-blue text-white' : 'text-slate-500'
            }`}
            title="Grid View"
          >
            <span className="material-symbols-outlined text-[18px]">grid_view</span>
          </button>
        </div>
      </div>

      {/* Table View */}
      {viewMode === 'table' ? (
        <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-surface-container-low text-[11px] uppercase tracking-wider text-slate-500 dark:text-outline">
                <tr>
                  <th className="px-4 py-3">Exhibit</th>
                  <th className="px-4 py-3">Case</th>
                  <th className="px-4 py-3">Modality &amp; Source</th>
                  <th className="px-4 py-3">SHA-256 Integrity</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Size</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-outline-variant/30">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500 space-y-2">
                      <div>No exhibits match the active filters.</div>
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="px-3 py-1 rounded-lg bg-electric-blue/15 text-electric-blue text-xs font-semibold hover:bg-electric-blue hover:text-white"
                      >
                        Reset Filters
                      </button>
                    </td>
                  </tr>
                ) : (
                  filtered.map((ev) => {
                    const parentCase = cases.find((c) => c.id === ev.caseId);
                    return (
                      <tr
                        key={ev.id}
                        className="hover:bg-slate-50 dark:hover:bg-surface-container-high transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-surface-container-high flex items-center justify-center text-forensic-cyan shrink-0">
                              <ModalityIcon modality={ev.modality} />
                            </div>
                            <div>
                              <div className="font-semibold">{ev.fileName}</div>
                              <div className="font-mono text-[11px] text-slate-400">{ev.id}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono font-semibold text-electric-blue">{ev.caseId}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[160px]">
                            {parentCase?.title}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium">{ev.modality}</div>
                          <div className="text-[11px] text-slate-500 dark:text-outline">
                            {ev.sourceDevice}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                            <span className="material-symbols-outlined text-[14px]">
                              {ev.readOnlyLocked ? 'lock' : 'lock_open'}
                            </span>
                            <span>{ev.sha256.slice(0, 16)}...</span>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={ev.status} />
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatBytes(ev.fileSizeBytes)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              navigate('evidence-analysis', { caseId: ev.caseId, evidenceId: ev.id })
                            }
                            className="px-3 py-1.5 rounded-lg bg-electric-blue text-white font-semibold hover:bg-blue-700 whitespace-nowrap"
                          >
                            View &amp; Analyze
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Grid View */
        filtered.length === 0 ? (
          <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-10 text-center text-xs text-slate-500 space-y-2">
            <div>No exhibits match the active filters.</div>
            <button
              type="button"
              onClick={resetFilters}
              className="px-3 py-1.5 rounded-lg bg-electric-blue/15 text-electric-blue font-semibold hover:bg-electric-blue hover:text-white"
            >
              Reset Filters
            </button>
          </div>
        ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((ev) => (
            <div
              key={ev.id}
              className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden flex flex-col"
            >
              <div className="h-40 bg-slate-900 relative overflow-hidden flex items-center justify-center">
                {ev.previewUrl && ev.mimeType.startsWith('image/') ? (
                  <img
                    src={ev.previewUrl}
                    alt={ev.fileName}
                    className="w-full h-full object-cover"
                  />
                ) : ev.previewUrl && ev.mimeType.startsWith('video/') ? (
                  <video
                    src={ev.previewUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-forensic-cyan">
                    <ModalityIcon modality={ev.modality} className="text-[36px]" />
                    <span className="font-mono text-[11px] uppercase">{ev.modality}</span>
                  </div>
                )}
                <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 font-mono text-[11px] text-white">
                  {ev.id}
                </div>
                <div className="absolute top-2 right-2">
                  <StatusBadge status={ev.status} />
                </div>
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-xs font-bold truncate">{ev.fileName}</div>
                  <div className="text-[11px] text-slate-500 dark:text-outline mt-0.5 truncate">
                    {ev.caseId} · {ev.sourceDevice}
                  </div>
                  <div className="mt-2 font-mono text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                    <span className="material-symbols-outlined text-[13px]">verified</span>
                    WORM {ev.sha256.slice(0, 14)}...
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    navigate('evidence-analysis', { caseId: ev.caseId, evidenceId: ev.id })
                  }
                  className="w-full py-2 rounded-lg bg-electric-blue text-white text-xs font-semibold hover:bg-blue-700"
                >
                  View &amp; Analyze
                </button>
              </div>
            </div>
          ))}
        </div>
        )
      )}

      <UploadEvidenceModal open={uploadOpen} onClose={() => setUploadOpen(false)} />
    </div>
  );
};
