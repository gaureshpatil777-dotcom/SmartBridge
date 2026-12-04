import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { EvidenceModality } from '../types/forensic';
import { Modal } from './ForensicBadges';
import { formatBytes, inferMimeType, parseUtcDateTimeLocal } from '../utils/crypto';

export const UploadEvidenceModal: React.FC<{
  open: boolean;
  onClose: () => void;
  defaultCaseId?: string;
}> = ({ open, onClose, defaultCaseId }) => {
  const { cases, selectedCaseId, currentUser, uploadEvidence, navigate, settings } = useApp();
  const [caseId, setCaseId] = useState(defaultCaseId || selectedCaseId);
  const [modality, setModality] = useState<EvidenceModality>('Image');
  const [sourceDevice, setSourceDevice] = useState('Forensic Field Unit Intake');
  const [capturedAt, setCapturedAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [tagsInput, setTagsInput] = useState('WORM, Ingested');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setCaseId(defaultCaseId || selectedCaseId || cases[0]?.id || '');
      setCapturedAt(new Date().toISOString().slice(0, 16));
      setError('');
      setFile(null);
    }
    wasOpenRef.current = open;
  }, [open, defaultCaseId, selectedCaseId, cases]);

  const handleFileChange = (selected: File | null) => {
    setError('');
    setFile(selected);
    if (!selected) return;
    const mime = inferMimeType(selected.name, selected.type);
    if (mime.startsWith('video/')) setModality('CCTV Video');
    else if (mime.startsWith('audio/')) setModality('Audio');
    else if (mime.startsWith('image/')) setModality('Image');
    else if (selected.name.toLowerCase().endsWith('.log') || selected.name.toLowerCase().endsWith('.csv'))
      setModality('Device Log');
    else setModality('Document');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser.permissions.uploadEvidence) {
      setError('Your current role does not have permission to ingest evidence exhibits.');
      return;
    }
    if (!caseId) {
      setError('Create or select an investigation case before ingesting evidence.');
      return;
    }
    if (!file) {
      setError('Select a file to compute its cryptographic SHA-256 hash and lock into the vault.');
      return;
    }
    if (file.size > settings.maxUploadSizeMb * 1024 * 1024) {
      setError(`File exceeds configured maximum upload limit (${settings.maxUploadSizeMb} MB).`);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const created = await uploadEvidence({
        caseId,
        file,
        modality,
        sourceDevice,
        capturedAt: parseUtcDateTimeLocal(capturedAt),
        tags: tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      onClose();
      setFile(null);
      navigate('evidence-analysis', { caseId: created.caseId, evidenceId: created.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evidence upload failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ingest Forensic Evidence Exhibit"
      subtitle="SHA-256 cryptographic digest is computed client-side prior to read-only WORM storage."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-lg bg-electric-blue/10 border border-electric-blue/30 p-3 flex items-start gap-2.5 text-xs">
          <span className="material-symbols-outlined text-[18px] text-electric-blue shrink-0">lock</span>
          <span className="text-slate-700 dark:text-on-surface-variant">
            Chain-of-custody policy active: Exhibits are locked read-only upon ingestion and recorded in the immutable audit ledger.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Target Investigation Case</label>
            <select
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id} — {c.title.slice(0, 32)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Evidence Modality</label>
            <select
              value={modality}
              onChange={(e) => setModality(e.target.value as EvidenceModality)}
              className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
            >
              <option value="Image">Image</option>
              <option value="CCTV Video">CCTV Video</option>
              <option value="Audio">Audio</option>
              <option value="Document">Document</option>
              <option value="Device Log">Device Log</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Select Media or Log File</label>
          <input
            type="file"
            accept="image/*,video/*,audio/*,.txt,.csv,.json,.log,.pdf"
            onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
            className="w-full text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-electric-blue file:text-white file:font-semibold hover:file:bg-blue-700 cursor-pointer border border-dashed border-slate-300 dark:border-outline-variant rounded-lg p-2"
          />
          {file && (
            <p className="text-[11px] font-mono text-forensic-cyan mt-1">
              Selected: {file.name} ({formatBytes(file.size)})
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Source Device / Sensor</label>
            <input
              type="text"
              value={sourceDevice}
              onChange={(e) => setSourceDevice(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Original Capture Time (UTC)</label>
            <input
              type="datetime-local"
              value={capturedAt}
              onChange={(e) => setCapturedAt(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs font-mono"
              required
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Evidence Tags (comma-separated)</label>
          <input
            type="text"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
          />
        </div>

        {error && (
          <div className="p-2.5 rounded-lg bg-status-critical/15 border border-status-critical/40 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-outline-variant/50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-outline-variant hover:bg-slate-100 dark:hover:bg-surface-container-high"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-electric-blue text-white hover:bg-blue-700 disabled:opacity-60 flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]">verified</span>
            {submitting ? 'Computing SHA-256...' : 'Hash & Lock Exhibit'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
