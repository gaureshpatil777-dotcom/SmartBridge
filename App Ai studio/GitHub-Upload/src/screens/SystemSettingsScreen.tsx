import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { SystemSettings } from '../types/forensic';
import { estimateStorageUsage, ForensicDbSnapshot, validateSnapshot } from '../db/forensicDb';
import { downloadTextFile, formatBytes } from '../utils/crypto';
import { Modal } from '../components/ForensicBadges';

const SECTIONS = [
  { id: 'overview', label: 'Overview', icon: 'tune' },
  { id: 'general', label: '1. General Settings', icon: 'settings' },
  { id: 'security', label: '2. Security & Access', icon: 'security' },
  { id: 'ai', label: '3. AI & Analysis Config', icon: 'biotech' },
  { id: 'storage', label: '4. Evidence & Storage', icon: 'hard_drive' },
  { id: 'notifications', label: '5. Notifications', icon: 'notifications_active' },
  { id: 'integrations', label: '6. Server & AI Diagnostics', icon: 'hub' },
  { id: 'audit', label: '7. Audit & Data Governance', icon: 'policy' },
  { id: 'health', label: '8. System Health', icon: 'monitor_heart' },
] as const;

type SectionId = (typeof SECTIONS)[number]['id'];

export const SystemSettingsScreen: React.FC = () => {
  const {
    settings,
    updateSettings,
    auditLogs,
    exportSnapshot,
    restoreSnapshot,
    resetAllSeedData,
    formatTs,
    pushToast,
  } = useApp();

  const [section, setSection] = useState<SectionId>('overview');
  const [draft, setDraft] = useState<SystemSettings>(settings);
  const [storageInfo, setStorageInfo] = useState({ usedBytes: 0, quotaBytes: 0 });
  const [healthResult, setHealthResult] = useState<{
    status: string;
    uptimeSeconds: number;
    memoryMb: number;
    pythonVersion?: string;
    framework?: string;
    containerResources?: {
      memoryLimitMb: number | null;
      lowMemoryMode: boolean;
      sequentialModels: boolean;
      activeAnalysisJobs: number;
    };
    aiService: { configured: boolean; provider?: string; model: string };
    pipelines?: {
      groq?: { available: boolean; configured: boolean; model: string };
      opencv?: { available: boolean };
      pytorch?: { available: boolean; device?: string; numThreads?: number };
      rtdetr?: { available: boolean; loaded: boolean; modelId: string };
      blip?: { available: boolean; loaded: boolean; enabled?: boolean; modelId: string };
      whisper?: { available: boolean; loaded: boolean; modelSize: string; ffmpegAvailable?: boolean };
    };
  } | null>(null);
  const [testingHealth, setTestingHealth] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'reset' | 'restore' | null>(null);
  const [pendingSnapshot, setPendingSnapshot] = useState<ForensicDbSnapshot | null>(null);
  const [pendingFileName, setPendingFileName] = useState('');

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    void estimateStorageUsage().then(setStorageInfo);
  }, []);

  const hasChanges = JSON.stringify(draft) !== JSON.stringify(settings);

  const checkHealth = async () => {
    setTestingHealth(true);
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      setHealthResult(data);
      pushToast({
        title: 'Backend Diagnostics Completed',
        description: data.aiService?.configured
          ? `Flask API healthy · Groq configured (${data.aiService.model})`
          : 'Flask API healthy · GROQ_API_KEY not configured on backend',
        variant: data.aiService?.configured ? 'success' : 'warning',
      });
    } catch {
      pushToast({
        title: 'Health Check Failed',
        description: 'Could not reach /api/health endpoint.',
        variant: 'error',
      });
    } finally {
      setTestingHealth(false);
    }
  };

  useEffect(() => {
    void fetch('/api/health')
      .then((r) => r.json())
      .then((data) => setHealthResult(data))
      .catch(() => {});
  }, []);

  const handleBackupDownload = () => {
    if (!draft.allowJsonArchiveExport) {
      pushToast({
        title: 'JSON Archive Export Disabled',
        description: 'Enable JSON archive export in Audit & Data Governance to download backups.',
        variant: 'warning',
      });
      return;
    }
    const snap = exportSnapshot();
    downloadTextFile(
      `crimevision_backup_${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(snap, null, 2),
      'application/json',
    );
    pushToast({ title: 'Forensic Archive Exported', variant: 'success' });
  };

  const handleRestoreUpload = async (file: File | null, inputEl?: HTMLInputElement) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!validateSnapshot(parsed)) {
        pushToast({
          title: 'Invalid Backup Schema',
          description: 'The selected JSON file is not a valid CrimeVision archive.',
          variant: 'error',
        });
        return;
      }
      setPendingSnapshot(parsed);
      setPendingFileName(file.name);
      setConfirmAction('restore');
    } catch {
      pushToast({ title: 'Invalid backup JSON file', variant: 'error' });
    } finally {
      if (inputEl) inputEl.value = '';
    }
  };

  const executeConfirmedAction = async () => {
    if (confirmAction === 'reset') {
      await resetAllSeedData();
      void estimateStorageUsage().then(setStorageInfo);
    } else if (confirmAction === 'restore' && pendingSnapshot) {
      await restoreSnapshot(pendingSnapshot);
      void estimateStorageUsage().then(setStorageInfo);
    }
    setConfirmAction(null);
    setPendingSnapshot(null);
    setPendingFileName('');
  };

  return (
    <div className="space-y-5 pb-16">
      <div>
        <h1 className="text-xl font-bold tracking-tight">System Settings &amp; Governance</h1>
        <p className="text-xs text-slate-500 dark:text-on-surface-variant mt-0.5">
          Platform security policies, WORM custody enforcement, IndexedDB archive controls, and live server diagnostics.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Vertical Section Nav */}
        <aside className="lg:col-span-3 rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-2 space-y-1">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-left transition-colors ${
                section === s.id
                  ? 'bg-electric-blue text-white'
                  : 'text-slate-600 dark:text-on-surface-variant hover:bg-slate-100 dark:hover:bg-surface-container-high'
              }`}
            >
              <span className="material-symbols-outlined text-[17px]">{s.icon}</span>
              <span className="truncate">{s.label}</span>
            </button>
          ))}
        </aside>

        {/* Active Section Body */}
        <div className="lg:col-span-9 rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-5 text-xs">
          {section === 'overview' && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold">Configuration Overview</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant/50">
                  <div className="text-[11px] text-slate-400">WORM Vault Policy</div>
                  <div className="text-sm font-bold mt-1">
                    {draft.wormVaultEnforcement ? 'Enforced (Read-Only)' : 'Disabled'}
                  </div>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant/50">
                  <div className="text-[11px] text-slate-400">IndexedDB Footprint</div>
                  <div className="text-sm font-bold font-mono tabular-nums mt-1">
                    {formatBytes(storageInfo.usedBytes)}
                  </div>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant/50">
                  <div className="text-[11px] text-slate-400">Groq LLM &amp; Flask Backend</div>
                  <div className="text-sm font-bold mt-1">
                    {healthResult?.aiService?.configured ? 'Configured' : 'Awaiting GROQ_API_KEY'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === 'general' && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold">1. General Platform Settings</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold mb-1">Platform Display Name</label>
                  <input
                    type="text"
                    value={draft.platformName}
                    onChange={(e) => setDraft({ ...draft, platformName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Agency Identifier</label>
                  <input
                    type="text"
                    value={draft.agencyIdentifier}
                    onChange={(e) => setDraft({ ...draft, agencyIdentifier: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Canonical Timezone</label>
                  <input
                    type="text"
                    value={draft.timezone}
                    onChange={(e) => setDraft({ ...draft, timezone: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Date Format</label>
                  <select
                    value={draft.dateFormat}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        dateFormat: e.target.value as SystemSettings['dateFormat'],
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant"
                  >
                    <option value="ISO-8601">ISO-8601 (YYYY-MM-DD UTC)</option>
                    <option value="US-MM/DD/YYYY">US (MM/DD/YYYY)</option>
                    <option value="EU-DD/MM/YYYY">EU (DD/MM/YYYY)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {section === 'security' && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold">2. Security &amp; Access Controls</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold mb-1">Session Timeout (Minutes)</label>
                  <input
                    type="number"
                    min={5}
                    max={480}
                    value={draft.sessionTimeoutMinutes}
                    onChange={(e) =>
                      setDraft({ ...draft, sessionTimeoutMinutes: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Password Policy</label>
                  <select
                    value={draft.passwordPolicyLevel}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        passwordPolicyLevel: e.target.value as 'Standard' | 'CJIS-Strict',
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant"
                  >
                    <option value="CJIS-Strict">CJIS-Strict (14+ chars, MFA)</option>
                    <option value="Standard">Standard Enterprise</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.mfaRequired}
                  onChange={(e) => setDraft({ ...draft, mfaRequired: e.target.checked })}
                />
                <span>Require Multi-Factor Authentication for all Investigators &amp; Analysts</span>
              </label>
            </div>
          )}

          {section === 'ai' && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold">3. AI &amp; Multimodal Analysis Configuration</h2>
              <div>
                <label className="block font-semibold mb-1">
                  Minimum Confidence Display Threshold ({Math.round(draft.defaultAiConfidenceThreshold * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.2}
                  max={0.95}
                  step={0.05}
                  value={draft.defaultAiConfidenceThreshold}
                  onChange={(e) =>
                    setDraft({ ...draft, defaultAiConfidenceThreshold: Number(e.target.value) })
                  }
                  className="w-full max-w-sm accent-ai-violet"
                />
              </div>
              <div className="space-y-2">
                <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.enableVisualOverlaysByDefault}
                    onChange={(e) =>
                      setDraft({ ...draft, enableVisualOverlaysByDefault: e.target.checked })
                    }
                  />
                  <span>Enable bounding-box detection overlays by default in Analysis Studio</span>
                </label>
                <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.autoTranscribeAudio}
                    onChange={(e) =>
                      setDraft({ ...draft, autoTranscribeAudio: e.target.checked })
                    }
                  />
                  <span>Automatically generate verbatim transcripts for audio exhibits</span>
                </label>
                <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.requirePrivacyDisclosureBeforeAi}
                    onChange={(e) =>
                      setDraft({ ...draft, requirePrivacyDisclosureBeforeAi: e.target.checked })
                    }
                  />
                  <span>Display external AI data-transmission notice before multimodal queries</span>
                </label>
              </div>
            </div>
          )}

          {section === 'storage' && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold">4. Evidence Vault &amp; Local Persistence</h2>
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Browser IndexedDB Usage</span>
                  <span className="font-mono tabular-nums">
                    {formatBytes(storageInfo.usedBytes)} / {formatBytes(storageInfo.quotaBytes)}
                  </span>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Maximum Exhibit Upload Size (MB)</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={draft.maxUploadSizeMb}
                  onChange={(e) =>
                    setDraft({ ...draft, maxUploadSizeMb: Number(e.target.value) })
                  }
                  className="w-40 px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant font-mono"
                />
              </div>
              <div className="space-y-2">
                <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.wormVaultEnforcement}
                    onChange={(e) => setDraft({ ...draft, wormVaultEnforcement: e.target.checked })}
                  />
                  <span>Enforce Read-Only WORM Vault lock on evidence ingestion</span>
                </label>
                <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.requireSha256OnIngest}
                    onChange={(e) =>
                      setDraft({ ...draft, requireSha256OnIngest: e.target.checked })
                    }
                  />
                  <span>Compute mandatory SHA-256 cryptographic digest on upload</span>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleBackupDownload}
                  className="px-3.5 py-2 rounded-lg bg-electric-blue text-white font-semibold"
                >
                  Export Full JSON Backup
                </button>
                <label className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-outline-variant font-semibold cursor-pointer">
                  Restore JSON Backup
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => void handleRestoreUpload(e.target.files?.[0] || null, e.target)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setConfirmAction('reset')}
                  className="px-3.5 py-2 rounded-lg bg-status-critical/15 text-red-700 dark:text-red-300 font-semibold"
                >
                  Reset Demonstration Dataset
                </button>
              </div>
            </div>
          )}

          {section === 'notifications' && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold">5. Alerting &amp; Notifications</h2>
              <div className="space-y-2">
                <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.notifyOnFlaggedEvidence}
                    onChange={(e) =>
                      setDraft({ ...draft, notifyOnFlaggedEvidence: e.target.checked })
                    }
                  />
                  <span>Notify investigators on flagged exhibits</span>
                </label>
                <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.notifyOnPendingReportReview}
                    onChange={(e) =>
                      setDraft({ ...draft, notifyOnPendingReportReview: e.target.checked })
                    }
                  />
                  <span>Notify lead supervisors when reports enter review queue</span>
                </label>
                <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.notifyOnAdminApprovalQueue}
                    onChange={(e) =>
                      setDraft({ ...draft, notifyOnAdminApprovalQueue: e.target.checked })
                    }
                  />
                  <span>Notify administrators on pending user access requests</span>
                </label>
              </div>
              <div>
                <label className="block font-semibold mb-1">External Alert Webhook Endpoint (Optional)</label>
                <input
                  type="url"
                  value={draft.webhookEndpointUrl}
                  onChange={(e) => setDraft({ ...draft, webhookEndpointUrl: e.target.value })}
                  placeholder="https://dispatch-siem.agency.gov/hooks/crimevision"
                  className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant font-mono"
                />
              </div>
            </div>
          )}

          {section === 'integrations' && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold">6. Server &amp; AI Service Diagnostics</h2>
              <p className="text-slate-600 dark:text-on-surface-variant">
                API keys are managed exclusively via backend environment secrets (`GROQ_API_KEY` on Python/Flask) and are never exposed in the browser UI.
              </p>
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Python/Flask Multimodal Pipeline &amp; Groq LLM</span>
                  <span
                    className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                      healthResult?.aiService?.configured
                        ? 'bg-status-verified/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-status-pending/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {healthResult?.aiService?.configured ? 'Groq Configured' : 'Unconfigured GROQ_API_KEY'}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-400">
                  Target Groq Model: {healthResult?.aiService?.model || 'openai/gpt-oss-120b'}
                  {healthResult?.containerResources?.memoryLimitMb
                    ? ` · Container RAM: ${healthResult.containerResources.memoryLimitMb} MB (${
                        healthResult.containerResources.lowMemoryMode ? 'Sequential Low-Memory Mode' : 'Standard'
                      })`
                    : ''}
                </div>
                {healthResult?.pipelines && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
                    <div className="p-2 rounded bg-white dark:bg-surface-container border border-slate-200/70 dark:border-outline-variant/40">
                      <span className="text-slate-400">OpenCV: </span>
                      <span className="font-semibold">
                        {healthResult.pipelines.opencv?.available ? 'Ready' : 'Missing'}
                      </span>
                    </div>
                    <div className="p-2 rounded bg-white dark:bg-surface-container border border-slate-200/70 dark:border-outline-variant/40">
                      <span className="text-slate-400">PyTorch: </span>
                      <span className="font-semibold">
                        {healthResult.pipelines.pytorch?.available
                          ? `Ready (${healthResult.pipelines.pytorch.device || 'cpu'})`
                          : 'Missing'}
                      </span>
                    </div>
                    <div className="p-2 rounded bg-white dark:bg-surface-container border border-slate-200/70 dark:border-outline-variant/40">
                      <span className="text-slate-400">RT-DETR: </span>
                      <span className="font-semibold">
                        {healthResult.pipelines.rtdetr?.available ? 'Ready' : 'Missing'}
                      </span>
                    </div>
                    <div className="p-2 rounded bg-white dark:bg-surface-container border border-slate-200/70 dark:border-outline-variant/40">
                      <span className="text-slate-400">BLIP: </span>
                      <span className="font-semibold">
                        {healthResult.pipelines.blip?.available
                          ? healthResult.pipelines.blip.enabled === false
                            ? 'Guarded (512 MB RAM)'
                            : 'Ready'
                          : 'Missing'}
                      </span>
                    </div>
                    <div className="p-2 rounded bg-white dark:bg-surface-container border border-slate-200/70 dark:border-outline-variant/40">
                      <span className="text-slate-400">Whisper: </span>
                      <span className="font-semibold">
                        {healthResult.pipelines.whisper?.available
                          ? `Ready (${healthResult.pipelines.whisper.modelSize})`
                          : 'Missing'}
                      </span>
                    </div>
                    <div className="p-2 rounded bg-white dark:bg-surface-container border border-slate-200/70 dark:border-outline-variant/40">
                      <span className="text-slate-400">Groq SDK: </span>
                      <span className="font-semibold">
                        {healthResult.pipelines.groq?.available ? 'Installed' : 'Missing'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => void checkHealth()}
                disabled={testingHealth}
                className="px-4 py-2 rounded-lg bg-electric-blue text-white font-semibold"
              >
                {testingHealth ? 'Checking...' : 'Run Live Endpoint Check'}
              </button>
            </div>
          )}

          {section === 'audit' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-bold">7. Audit &amp; Data Governance ({auditLogs.length} entries)</h2>
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-slate-400">Retention (days):</label>
                  <input
                    type="number"
                    min={30}
                    max={3650}
                    value={draft.auditRetentionDays}
                    onChange={(e) =>
                      setDraft({ ...draft, auditRetentionDays: Number(e.target.value) })
                    }
                    className="w-24 px-2.5 py-1 rounded bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant font-mono text-[11px]"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.allowJsonArchiveExport}
                  onChange={(e) =>
                    setDraft({ ...draft, allowJsonArchiveExport: e.target.checked })
                  }
                />
                <span>Allow full forensic archive JSON export from local vault</span>
              </label>
              <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-outline-variant/30 border border-slate-200 dark:border-outline-variant/50 rounded-lg">
                {auditLogs.map((log) => (
                  <div key={log.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold">
                        {log.action} <span className="font-mono text-electric-blue">({log.targetId})</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-on-surface-variant">
                        {log.details}
                      </div>
                    </div>
                    <div className="text-right font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                      <div>{log.actorName}</div>
                      <div>{formatTs(log.timestamp)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'health' && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold">8. System Health Telemetry</h2>
              {healthResult ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high">
                    <div className="text-[11px] text-slate-400">Flask API</div>
                    <div className="font-bold text-status-verified mt-1 uppercase">
                      {healthResult.status}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high">
                    <div className="text-[11px] text-slate-400">Process Uptime</div>
                    <div className="font-mono font-bold tabular-nums mt-1">
                      {healthResult.uptimeSeconds}s
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high">
                    <div className="text-[11px] text-slate-400">RSS Memory</div>
                    <div className="font-mono font-bold tabular-nums mt-1">
                      {healthResult.memoryMb} MB
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-surface-container-high">
                    <div className="text-[11px] text-slate-400">Python Runtime</div>
                    <div className="font-mono font-bold mt-1">
                      {healthResult.pythonVersion || 'Python 3'}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-slate-500">Fetching live server health...</p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Sticky Save / Cancel Bar */}
      {hasChanges && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-5 py-3 rounded-xl bg-slate-900 text-white border border-electric-blue/50 shadow-2xl flex flex-wrap items-center gap-4 text-xs max-w-[92vw]">
          <span>You have unsaved configuration changes.</span>
          <button
            type="button"
            onClick={() => setDraft(settings)}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 font-semibold"
          >
            Discard
          </button>
          <button
            type="button"
            onClick={() => void updateSettings(draft)}
            className="px-4 py-1.5 rounded-lg bg-electric-blue hover:bg-blue-600 font-semibold"
          >
            Save Configuration
          </button>
        </div>
      )}

      {/* Confirmation Modal for Destructive Operations */}
      <Modal
        open={Boolean(confirmAction)}
        onClose={() => {
          setConfirmAction(null);
          setPendingSnapshot(null);
          setPendingFileName('');
        }}
        title={
          confirmAction === 'reset'
            ? 'Confirm Demonstration Dataset Reset'
            : 'Confirm Forensic Archive Restore'
        }
        subtitle="Destructive local IndexedDB operation — existing records will be overwritten."
      >
        <div className="space-y-4 text-xs">
          <div className="p-3 rounded-lg bg-status-critical/15 border border-status-critical/40 text-red-700 dark:text-red-300">
            {confirmAction === 'reset'
              ? 'Resetting restores all 11 IndexedDB stores to the initial seed dataset. Any custom cases, uploaded exhibits, AI observations, reports, and audit logs will be permanently replaced.'
              : `Restoring from "${pendingFileName}" will replace all current cases, exhibits, observations, timeline entries, reports, and settings in IndexedDB.`}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmAction(null);
                setPendingSnapshot(null);
                setPendingFileName('');
              }}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-outline-variant font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void executeConfirmedAction()}
              className="px-4 py-2 rounded-lg bg-status-critical text-white font-semibold hover:bg-red-700"
            >
              {confirmAction === 'reset' ? 'Confirm Reset' : 'Confirm Restore'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
