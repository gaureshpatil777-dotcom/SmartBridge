import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { TimelineCategory, TimelineEvent } from '../types/forensic';
import { Modal, StatusBadge } from '../components/ForensicBadges';
import { Incident3DView } from '../components/Incident3DView';
import { downloadTextFile, escapeCsvField, parseUtcDateTimeLocal } from '../utils/crypto';

const CATEGORIES: Array<'All' | TimelineCategory> = [
  'All',
  'Video',
  'Image',
  'Audio',
  'Document',
  'AI Observation',
  'Verified Finding',
  'Investigator Note',
];

export const TimelineScreen: React.FC = () => {
  const {
    cases,
    evidence,
    timeline,
    selectedCaseId,
    setSelectedCaseId,
    addTimelineNote,
    navigate,
    formatTs,
  } = useApp();

  const [viewMode, setViewMode] = useState<'stream' | '3d'>('stream');
  const [categoryFilter, setCategoryFilter] = useState<'All' | TimelineCategory>('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);

  // Add Note Form
  const [noteTitle, setNoteTitle] = useState('');
  const [noteDesc, setNoteDesc] = useState('');
  const [noteTime, setNoteTime] = useState(() => new Date().toISOString().slice(0, 16));
  const [noteMediaTs, setNoteMediaTs] = useState('');
  const [noteEvidenceId, setNoteEvidenceId] = useState('');
  const [noteZone, setNoteZone] = useState('');

  const caseEvents = useMemo(() => {
    return timeline
      .filter((t) => t.caseId === selectedCaseId)
      .sort((a, b) => a.originalEventTime.localeCompare(b.originalEventTime));
  }, [timeline, selectedCaseId]);

  const filteredEvents = useMemo(() => {
    return caseEvents.filter((ev) => {
      if (categoryFilter !== 'All' && ev.category !== categoryFilter) return false;
      const day = ev.originalEventTime.slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      return true;
    });
  }, [caseEvents, categoryFilter, dateFrom, dateTo]);

  const selectedEvent: TimelineEvent | undefined =
    filteredEvents.find((e) => e.id === selectedEventId) || filteredEvents[0];

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: caseEvents.length };
    for (const ev of caseEvents) {
      counts[ev.category] = (counts[ev.category] || 0) + 1;
    }
    return counts;
  }, [caseEvents]);

  const handleExportCsv = () => {
    const headers = [
      'ID',
      'CaseID',
      'Category',
      'Title',
      'OriginalEventTime',
      'SystemRecordedTime',
      'ExactMediaTimestamp',
      'EvidenceID',
      'Actor',
      'Verified',
    ];
    const rows = filteredEvents.map((e) =>
      [
        escapeCsvField(e.id),
        escapeCsvField(e.caseId),
        escapeCsvField(e.category),
        escapeCsvField(e.title),
        escapeCsvField(e.originalEventTime),
        escapeCsvField(e.systemRecordedTime),
        escapeCsvField(e.exactMediaTimestamp || ''),
        escapeCsvField(e.evidenceId || ''),
        escapeCsvField(e.actorName),
        escapeCsvField(e.verified),
      ].join(','),
    );
    downloadTextFile(
      `${selectedCaseId}_timeline.csv`,
      [headers.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8',
    );
  };

  const openAddNoteModal = () => {
    setNoteTime(new Date().toISOString().slice(0, 16));
    setNoteOpen(true);
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteDesc.trim()) return;
    await addTimelineNote({
      caseId: selectedCaseId,
      title: noteTitle.trim(),
      description: noteDesc.trim(),
      category: 'Investigator Note',
      originalEventTime: parseUtcDateTimeLocal(noteTime),
      exactMediaTimestamp: noteMediaTs.trim() || undefined,
      evidenceId: noteEvidenceId || undefined,
      spatialZone: noteZone.trim() || undefined,
    });
    setNoteOpen(false);
    setNoteTitle('');
    setNoteDesc('');
    setNoteMediaTs('');
    setNoteEvidenceId('');
    setNoteZone('');
  };

  const caseEvidence = evidence.filter((e) => e.caseId === selectedCaseId);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Investigation Timeline</h1>
          <p className="text-xs text-slate-500 dark:text-on-surface-variant mt-0.5">
            Multi-source chronological reconstruction with strict time-provenance separation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedCaseId}
            onChange={(e) => {
              setSelectedCaseId(e.target.value);
              setSelectedEventId(null);
            }}
            className="px-3 py-2 rounded-lg bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant text-xs font-mono font-semibold"
          >
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id} — {c.title.slice(0, 34)}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-surface-container p-0.5 border border-slate-200 dark:border-outline-variant">
            <button
              type="button"
              onClick={() => setViewMode('stream')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                viewMode === 'stream'
                  ? 'bg-electric-blue text-white'
                  : 'text-slate-600 dark:text-on-surface-variant'
              }`}
            >
              Timeline
            </button>
            <button
              type="button"
              onClick={() => setViewMode('3d')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 ${
                viewMode === '3d'
                  ? 'bg-electric-blue text-white'
                  : 'text-slate-600 dark:text-on-surface-variant'
              }`}
            >
              <span className="material-symbols-outlined text-[15px]">deployed_code</span>
              3D Spatial
            </button>
          </div>

          <button
            type="button"
            onClick={openAddNoteModal}
            className="px-3 py-2 rounded-lg bg-electric-blue text-white text-xs font-semibold hover:bg-blue-700 flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[16px]">note_add</span>
            Add Note
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-2 rounded-lg bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant text-xs font-semibold hover:bg-slate-50 dark:hover:bg-surface-container-high"
          >
            Export CSV
          </button>
        </div>
      </div>

      {/* Explicit Forensic Causality Disclaimer */}
      <div className="rounded-lg bg-amber-500/10 border border-amber-500/35 px-4 py-2.5 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
        <span className="material-symbols-outlined text-[18px] shrink-0">info</span>
        <span>
          <strong>Forensic Integrity Notice:</strong> Chronological proximity does not imply causal relationship. All timestamps preserve original capture time independently from system ingestion time.
        </span>
      </div>

      {/* Category Filter Pills & Date Range */}
      <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                categoryFilter === cat
                  ? 'bg-electric-blue text-white border-electric-blue'
                  : 'bg-slate-50 dark:bg-surface-container-high border-slate-200 dark:border-outline-variant text-slate-600 dark:text-on-surface-variant'
              }`}
            >
              {cat} ({categoryCounts[cat] || 0})
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Filter from date"
            className="px-2 py-1 rounded bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs font-mono"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Filter to date"
            className="px-2 py-1 rounded bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs font-mono"
          />
          {(dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
              }}
              className="px-2 py-1 rounded bg-slate-200 dark:bg-surface-container-highest text-[11px] font-semibold hover:text-electric-blue"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Timeline / 3D Canvas + Event Details Provenance Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8">
          {viewMode === '3d' ? (
            <Incident3DView
              events={filteredEvents}
              selectedEventId={selectedEvent?.id || null}
              onSelectEvent={(ev) => setSelectedEventId(ev.id)}
            />
          ) : (
            <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-4">
              {filteredEvents.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  No timeline events match the active case and filters.
                </div>
              ) : (
                <div className="relative pl-6 border-l-2 border-slate-200 dark:border-outline-variant/60 space-y-4">
                  {filteredEvents.map((ev) => {
                    const isSelected = selectedEvent?.id === ev.id;
                    return (
                      <div
                        key={ev.id}
                        onClick={() => setSelectedEventId(ev.id)}
                        className={`relative p-4 rounded-xl border cursor-pointer transition-all ${
                          isSelected
                            ? 'bg-electric-blue/5 dark:bg-electric-blue/12 border-electric-blue shadow-sm'
                            : 'bg-slate-50 dark:bg-surface-container-high/60 border-slate-200 dark:border-outline-variant/50 hover:border-electric-blue/60'
                        }`}
                      >
                        <span
                          className={`absolute -left-[31px] top-5 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-surface-container ${
                            ev.verified ? 'bg-status-verified' : 'bg-status-pending'
                          }`}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-bold text-forensic-cyan tabular-nums">
                              {formatTs(ev.originalEventTime)}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-surface-container-highest text-[10px] font-semibold">
                              {ev.category}
                            </span>
                          </div>
                          <StatusBadge status={ev.verified ? 'Verified' : 'Pending Review'} />
                        </div>
                        <h3 className="text-sm font-bold mt-1.5">{ev.title}</h3>
                        <p className="text-xs text-slate-600 dark:text-on-surface-variant mt-1">
                          {ev.description}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-400">
                          {ev.evidenceId && <span>Exhibit: {ev.evidenceId}</span>}
                          {ev.exactMediaTimestamp && <span>Media TC: {ev.exactMediaTimestamp}</span>}
                          {ev.spatialZone && <span>Zone: {ev.spatialZone}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Side: Event Details & Time Provenance Inspector */}
        <div className="xl:col-span-4 rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-4 sticky top-20">
          <h2 className="text-sm font-bold flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[18px] text-forensic-cyan">
              schedule
            </span>
            Event Provenance Inspector
          </h2>
          {!selectedEvent ? (
            <p className="text-xs text-slate-500">Select any event to inspect its time provenance.</p>
          ) : (
            <div className="space-y-4 text-xs">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-electric-blue">{selectedEvent.id}</span>
                  <StatusBadge status={selectedEvent.verified ? 'Verified' : 'Pending Review'} />
                </div>
                <div className="text-sm font-bold mt-1">{selectedEvent.title}</div>
                <p className="text-slate-600 dark:text-on-surface-variant mt-1">
                  {selectedEvent.description}
                </p>
              </div>

              <div className="rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant/50 p-3 space-y-2.5">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Original Event Time (Capture / Sensor)
                  </div>
                  <div className="font-mono font-semibold text-forensic-cyan tabular-nums">
                    {formatTs(selectedEvent.originalEventTime)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    System-Recorded Time (Vault Ingest)
                  </div>
                  <div className="font-mono font-semibold tabular-nums">
                    {formatTs(selectedEvent.systemRecordedTime)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Exact Media Timestamp
                  </div>
                  <div className="font-mono font-semibold tabular-nums">
                    {selectedEvent.exactMediaTimestamp || 'N/A (Log / Note Event)'}
                  </div>
                </div>
              </div>

              <div className="space-y-1 text-[11px] text-slate-500 dark:text-on-surface-variant">
                <div>
                  <span className="font-semibold">Recorded By:</span> {selectedEvent.actorName}
                </div>
                {selectedEvent.spatialZone && (
                  <div>
                    <span className="font-semibold">Location Zone:</span> {selectedEvent.spatialZone}
                  </div>
                )}
              </div>

              {selectedEvent.evidenceId && (
                <button
                  type="button"
                  onClick={() =>
                    navigate('evidence-analysis', {
                      caseId: selectedEvent.caseId,
                      evidenceId: selectedEvent.evidenceId,
                    })
                  }
                  className="w-full py-2 rounded-lg bg-electric-blue hover:bg-blue-700 text-white font-semibold flex items-center justify-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[17px]">open_in_new</span>
                  Jump to Media ({selectedEvent.evidenceId})
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Add Timeline Note Modal */}
      <Modal
        open={noteOpen}
        onClose={() => setNoteOpen(false)}
        title="Add Investigator Timeline Note"
        subtitle={`Logged under case ${selectedCaseId} with immutable timestamp provenance.`}
      >
        <form onSubmit={handleAddNote} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold mb-1">Event / Note Title</label>
            <input
              type="text"
              required
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="e.g., Witness statement corroborates alley vehicle departure"
              className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Original Event Time (UTC)</label>
              <input
                type="datetime-local"
                required
                value={noteTime}
                onChange={(e) => setNoteTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Linked Exhibit (Optional)</label>
              <select
                value={noteEvidenceId}
                onChange={(e) => setNoteEvidenceId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              >
                <option value="">None</option>
                {caseEvidence.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.id} — {ev.fileName}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Media Timestamp (Optional)</label>
              <input
                type="text"
                value={noteMediaTs}
                onChange={(e) => setNoteMediaTs(e.target.value)}
                placeholder="e.g., 00:14.20"
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Spatial Zone (Optional)</label>
              <input
                type="text"
                value={noteZone}
                onChange={(e) => setNoteZone(e.target.value)}
                placeholder="e.g., Rear Service Alley"
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Detailed Forensic Note</label>
            <textarea
              rows={3}
              required
              value={noteDesc}
              onChange={(e) => setNoteDesc(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNoteOpen(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-outline-variant text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-electric-blue text-white text-xs font-semibold hover:bg-blue-700"
            >
              Commit Timeline Entry
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
