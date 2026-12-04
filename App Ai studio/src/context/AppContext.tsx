import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AIObservation,
  AppNotification,
  ApprovalRequest,
  AuditLogEntry,
  BoundingBox,
  CasePriority,
  CaseStatus,
  EvidenceItem,
  EvidenceModality,
  ForensicCase,
  ForensicReport,
  ForensicTask,
  PermissionSet,
  ReportSection,
  ReportStatus,
  ScreenId,
  SystemSettings,
  TaskStatus,
  TimelineCategory,
  TimelineEvent,
  UserAccount,
  UserRole,
} from '../types/forensic';
import {
  ForensicDbSnapshot,
  importSnapshot,
  putManyRecords,
  putRecord,
  resetDatabaseToSeed,
  seedIfEmptyAndLoadAll,
  validateSnapshot,
} from '../db/forensicDb';
import { SEED_SETTINGS } from '../data/seedData';
import {
  computeBufferSha256,
  computeTextSha256,
  formatTimecode,
  formatUtcTimestamp,
  generateId,
  inferMimeType,
} from '../utils/crypto';

export function getDefaultPermissionsForRole(role: UserRole): PermissionSet {
  return {
    createCases: role !== 'Forensic Analyst',
    uploadEvidence: true,
    verifyObservations: true,
    finalizeReports: role === 'Administrator' || role === 'Primary Lead Investigator',
    manageUsers: role === 'Administrator',
    configureSystem: role === 'Administrator',
  };
}

export interface NavIntent {
  screen: ScreenId;
  caseId?: string;
  mode?: string;
  reportId?: string;
  filterCaseId?: string;
  nonce: number;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'info' | 'success' | 'warning' | 'error';
}

interface AppContextValue {
  ready: boolean;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (val: boolean) => void;
  activeScreen: ScreenId;
  navIntent: NavIntent | null;
  clearNavIntent: () => void;
  navigate: (
    screen: ScreenId,
    opts?: {
      caseId?: string;
      evidenceId?: string;
      subTab?: string;
      mode?: string;
      reportId?: string;
      filterCaseId?: string;
    },
  ) => void;
  formatTs: (iso: string) => string;
  caseWorkspaceTab: string;
  setCaseWorkspaceTab: (tab: string) => void;
  selectedCaseId: string;
  setSelectedCaseId: (id: string) => void;
  selectedEvidenceId: string;
  setSelectedEvidenceId: (id: string) => void;
  activeRole: UserRole;
  switchRole: (role: UserRole) => void;
  currentUser: UserAccount;
  globalSearch: string;
  setGlobalSearch: (q: string) => void;

  cases: ForensicCase[];
  evidence: EvidenceItem[];
  observations: AIObservation[];
  timeline: TimelineEvent[];
  tasks: ForensicTask[];
  reports: ForensicReport[];
  users: UserAccount[];
  approvals: ApprovalRequest[];
  auditLogs: AuditLogEntry[];
  notifications: AppNotification[];
  settings: SystemSettings;

  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;

  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;

  createCase: (payload: {
    id?: string;
    title: string;
    category: string;
    priority: CasePriority;
    status: CaseStatus;
    description: string;
    location: string;
    incidentDate: string;
    leadInvestigatorId: string;
    teamMemberIds: string[];
  }) => Promise<ForensicCase>;
  updateCaseStatus: (caseId: string, status: CaseStatus) => Promise<void>;

  uploadEvidence: (payload: {
    caseId: string;
    file: File;
    modality: EvidenceModality;
    sourceDevice: string;
    capturedAt: string;
    tags: string[];
  }) => Promise<EvidenceItem>;
  analysisStage: string;
  runAiAnalysisOnEvidence: (evidenceId: string, promptFocus?: string) => Promise<void>;

  verifyObservation: (observationId: string) => Promise<void>;
  rejectObservation: (observationId: string, reason: string) => Promise<void>;

  addTimelineNote: (payload: {
    caseId: string;
    title: string;
    description: string;
    category: TimelineCategory;
    originalEventTime: string;
    exactMediaTimestamp?: string;
    evidenceId?: string;
    spatialZone?: string;
  }) => Promise<void>;

  createTask: (payload: {
    caseId: string;
    title: string;
    description: string;
    assigneeId: string;
    priority: CasePriority;
    dueDate: string;
    linkedEvidenceIds: string[];
  }) => Promise<ForensicTask>;
  updateTaskStatus: (taskId: string, status: TaskStatus, note?: string) => Promise<void>;

  createOrSaveReport: (payload: {
    id?: string;
    caseId: string;
    title: string;
    reportType: ForensicReport['reportType'];
    status: ReportStatus;
    evidenceIds: string[];
    observationIds: string[];
    sections: ReportSection[];
    summaryNote: string;
  }) => Promise<ForensicReport>;
  reviewReport: (reportId: string, decision: 'Approved' | 'Finalized' | 'Revision Requested', comment: string) => Promise<void>;

  provisionUser: (payload: {
    name: string;
    email: string;
    badgeNumber: string;
    department: string;
    role: UserRole;
    assignedCaseIds: string[];
  }) => Promise<UserAccount>;
  updateUserAccount: (user: UserAccount) => Promise<void>;
  decideApprovalRequest: (requestId: string, decision: 'Approved' | 'Rejected', reason?: string) => Promise<void>;

  updateSettings: (next: SystemSettings) => Promise<void>;
  exportSnapshot: () => ForensicDbSnapshot;
  restoreSnapshot: (snapshot: ForensicDbSnapshot) => Promise<void>;
  resetAllSeedData: () => Promise<void>;
}

function probeMediaDuration(file: File, mimeType: string): Promise<number | undefined> {
  if (!mimeType.startsWith('video/') && !mimeType.startsWith('audio/')) {
    return Promise.resolve(undefined);
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement(mimeType.startsWith('video/') ? 'video' : 'audio');
    const finish = (dur?: number) => {
      URL.revokeObjectURL(url);
      resolve(dur && Number.isFinite(dur) && dur > 0 ? Math.round(dur * 10) / 10 : undefined);
    };
    el.preload = 'metadata';
    el.onloadedmetadata = () => finish(el.duration);
    el.onerror = () => finish(undefined);
    el.src = url;
  });
}

function normalizeBbox(raw?: number[]): BoundingBox | undefined {
  if (!Array.isArray(raw) || raw.length !== 4) return undefined;
  const nums = raw.map(Number);
  if (nums.some((n) => !Number.isFinite(n))) return undefined;
  const scale = Math.max(...nums) <= 1 ? 1000 : 1;
  const ymin = Math.max(0, Math.min(1000, nums[0] * scale));
  const xmin = Math.max(0, Math.min(1000, nums[1] * scale));
  const ymax = Math.max(0, Math.min(1000, nums[2] * scale));
  const xmax = Math.max(0, Math.min(1000, nums[3] * scale));
  if (ymax <= ymin || xmax <= xmin) return undefined;
  return { ymin, xmin, ymax, xmax };
}

function offsetIsoTimestamp(baseIso: string, offsetSeconds: number): string {
  const baseMs = Date.parse(baseIso);
  if (Number.isNaN(baseMs)) return baseIso;
  return new Date(baseMs + Math.max(0, offsetSeconds) * 1000).toISOString();
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('cv_theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('cv_sidebar_collapsed') === 'true';
  });
  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard');
  const [navIntent, setNavIntent] = useState<NavIntent | null>(null);
  const [caseWorkspaceTab, setCaseWorkspaceTab] = useState<string>('Overview');
  const [selectedCaseId, setSelectedCaseId] = useState<string>('CV-2025-0842');
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string>('EV-9041');
  const [activeRole, setActiveRole] = useState<UserRole>(() => {
    const saved = localStorage.getItem('cv_active_role') as UserRole | null;
    if (
      saved === 'Administrator' ||
      saved === 'Primary Lead Investigator' ||
      saved === 'Investigator' ||
      saved === 'Forensic Analyst'
    ) {
      return saved;
    }
    return 'Administrator';
  });
  const [globalSearch, setGlobalSearch] = useState('');

  const [cases, setCases] = useState<ForensicCase[]>([]);
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [observations, setObservations] = useState<AIObservation[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [tasks, setTasks] = useState<ForensicTask[]>([]);
  const [reports, setReports] = useState<ForensicReport[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [settings, setSettings] = useState<SystemSettings>(SEED_SETTINGS);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [analysisStage, setAnalysisStage] = useState<string>('');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('cv_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('cv_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  useEffect(() => {
    localStorage.setItem('cv_active_role', activeRole);
  }, [activeRole]);

  useEffect(() => {
    let mounted = true;
    seedIfEmptyAndLoadAll()
      .then((snap) => {
        if (!mounted) return;
        setCases(snap.cases);
        setEvidence(snap.evidence);
        setObservations(snap.observations);
        setTimeline(snap.timeline);
        setTasks(snap.tasks);
        setReports(snap.reports);
        setUsers(snap.users);
        setApprovals(snap.approvals);
        setAuditLogs(snap.auditLogs);
        setNotifications(snap.notifications);
        setSettings(snap.settings);
        setReady(true);
      })
      .catch((err) => {
        console.error('Failed to hydrate IndexedDB:', err);
        setReady(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const currentUser = useMemo<UserAccount>(() => {
    const match = users.find((u) => u.role === activeRole && u.status === 'Active');
    if (match) return match;
    return {
      id: `VIRTUAL-${activeRole.replace(/\s+/g, '-').toUpperCase()}`,
      name: `Demo ${activeRole}`,
      email: `${activeRole.toLowerCase().replace(/\s+/g, '.')}@crimevision.gov`,
      badgeNumber: 'CV-DEMO',
      department: 'CrimeVision Operations',
      role: activeRole,
      status: 'Active',
      assignedCaseIds: cases.map((c) => c.id),
      lastLogin: new Date().toISOString(),
      permissions: getDefaultPermissionsForRole(activeRole),
    };
  }, [users, activeRole, cases]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { ...toast, id }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 4500);
    },
    [dismissToast],
  );

  const appendAudit = useCallback(
    async (
      action: string,
      targetType: AuditLogEntry['targetType'],
      targetId: string,
      details: string,
    ) => {
      const entry: AuditLogEntry = {
        id: generateId('AUD'),
        timestamp: new Date().toISOString(),
        actorName: currentUser.name,
        actorRole: activeRole,
        action,
        targetId,
        targetType,
        details,
      };
      setAuditLogs((prev) => [entry, ...prev]);
      await putRecord('auditLogs', entry);
    },
    [currentUser.name, activeRole],
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const clearNavIntent = useCallback(() => {
    setNavIntent(null);
  }, []);

  const formatTs = useCallback(
    (iso: string) => formatUtcTimestamp(iso, settings.dateFormat),
    [settings.dateFormat],
  );

  const switchRole = useCallback(
    (role: UserRole) => {
      setActiveRole(role);
      if (role !== 'Administrator' && (activeScreen === 'users' || activeScreen === 'settings')) {
        setActiveScreen('dashboard');
      }
      pushToast({
        title: `Switched Active Role to ${role}`,
        description: 'Permissions and role-gated actions updated.',
        variant: 'info',
      });
    },
    [activeScreen, pushToast],
  );

  const navigate = useCallback<AppContextValue['navigate']>(
    (screen, opts) => {
      if ((screen === 'users' || screen === 'settings') && activeRole !== 'Administrator') {
        pushToast({
          title: 'Administrator Access Required',
          description: 'Switch active role to Administrator in the top bar to open administrative modules.',
          variant: 'warning',
        });
        return;
      }
      if (opts?.caseId) setSelectedCaseId(opts.caseId);
      if (opts?.evidenceId) setSelectedEvidenceId(opts.evidenceId);
      if (opts?.subTab) setCaseWorkspaceTab(opts.subTab);
      if (opts?.mode || opts?.reportId || opts?.filterCaseId) {
        setNavIntent({
          screen,
          caseId: opts.caseId,
          mode: opts.mode,
          reportId: opts.reportId,
          filterCaseId: opts.filterCaseId,
          nonce: Date.now() + Math.random(),
        });
      } else {
        setNavIntent(null);
      }
      setActiveScreen(screen);
    },
    [activeRole, pushToast],
  );

  const markNotificationRead = useCallback(
    async (id: string) => {
      const target = notifications.find((n) => n.id === id);
      if (!target || target.read) return;
      const updated = { ...target, read: true };
      setNotifications((prev) => prev.map((n) => (n.id === id ? updated : n)));
      await putRecord('notifications', updated);
    },
    [notifications],
  );

  const markAllNotificationsRead = useCallback(async () => {
    const unread = notifications.filter((n) => !n.read).map((n) => ({ ...n, read: true }));
    if (unread.length === 0) return;
    setNotifications((prev) => prev.map((n) => (n.read ? n : { ...n, read: true })));
    await putManyRecords('notifications', unread);
  }, [notifications]);

  const createCase = useCallback<AppContextValue['createCase']>(
    async (payload) => {
      if (!currentUser.permissions.createCases) {
        throw new Error('Your current role does not have permission to create cases.');
      }
      const now = new Date().toISOString();
      const id = payload.id?.trim() || generateId('CV-2025', cases.map((c) => c.id));
      if (cases.some((c) => c.id.toLowerCase() === id.toLowerCase())) {
        throw new Error(`Case ID ${id} already exists. Please use a unique case identifier.`);
      }
      const teamMemberIds = Array.from(new Set([payload.leadInvestigatorId, ...payload.teamMemberIds]));
      const newCase: ForensicCase = {
        id,
        title: payload.title,
        category: payload.category,
        status: payload.status,
        priority: payload.priority,
        description: payload.description,
        location: payload.location,
        incidentDate: payload.incidentDate,
        leadInvestigatorId: payload.leadInvestigatorId,
        teamMemberIds,
        createdAt: now,
        updatedAt: now,
      };
      setCases((prev) => [newCase, ...prev]);
      await putRecord('cases', newCase);

      const updatedUsers = users
        .filter((u) => teamMemberIds.includes(u.id) && !u.assignedCaseIds.includes(newCase.id))
        .map((u) => ({ ...u, assignedCaseIds: [...u.assignedCaseIds, newCase.id] }));
      if (updatedUsers.length > 0) {
        setUsers((prev) =>
          prev.map((u) => updatedUsers.find((uu) => uu.id === u.id) || u),
        );
        await putManyRecords('users', updatedUsers);
      }

      await appendAudit('Created Case', 'Case', newCase.id, `Initialized investigation "${newCase.title}".`);
      pushToast({
        title: `Case ${newCase.id} Created`,
        description: newCase.title,
        variant: 'success',
      });
      return newCase;
    },
    [cases, users, currentUser.permissions.createCases, appendAudit, pushToast],
  );

  const updateCaseStatus = useCallback<AppContextValue['updateCaseStatus']>(
    async (caseId, status) => {
      const target = cases.find((c) => c.id === caseId);
      if (!target || target.status === status) return;
      const updated: ForensicCase = { ...target, status, updatedAt: new Date().toISOString() };
      setCases((prev) => prev.map((c) => (c.id === caseId ? updated : c)));
      await putRecord('cases', updated);
      await appendAudit('Updated Case Status', 'Case', caseId, `Changed status from ${target.status} to ${status}.`);
      pushToast({ title: `Case ${caseId} marked ${status}`, variant: 'info' });
    },
    [cases, appendAudit, pushToast],
  );

  const uploadEvidence = useCallback<AppContextValue['uploadEvidence']>(
    async ({ caseId, file, modality, sourceDevice, capturedAt, tags }) => {
      if (!currentUser.permissions.uploadEvidence) {
        throw new Error('Your current role does not have permission to upload evidence.');
      }
      if (file.size > settings.maxUploadSizeMb * 1024 * 1024) {
        throw new Error(`File exceeds configured maximum upload limit (${settings.maxUploadSizeMb} MB).`);
      }

      const resolvedMime = inferMimeType(file.name, file.type);
      const buffer = await file.arrayBuffer();
      const sha256 = await computeBufferSha256(buffer);
      const duplicate = evidence.find((e) => e.sha256 === sha256 && e.caseId === caseId);
      if (duplicate) {
        pushToast({
          title: 'Duplicate Cryptographic Hash Detected',
          description: `Matches existing exhibit ${duplicate.id} (${duplicate.fileName}).`,
          variant: 'warning',
        });
      }

      let previewUrl: string | undefined;
      let textContent: string | undefined;
      let durationSeconds: number | undefined;
      if (
        resolvedMime.startsWith('image/') ||
        resolvedMime.startsWith('video/') ||
        resolvedMime.startsWith('audio/') ||
        resolvedMime === 'application/pdf'
      ) {
        previewUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed to read evidence file.'));
          reader.readAsDataURL(file);
        });
        durationSeconds = await probeMediaDuration(file, resolvedMime);
      } else {
        textContent = await file.text();
      }

      const now = new Date().toISOString();
      const item: EvidenceItem = {
        id: generateId('EV', evidence.map((e) => e.id)),
        caseId,
        fileName: file.name,
        modality,
        mimeType: resolvedMime,
        fileSizeBytes: file.size,
        sha256,
        readOnlyLocked: settings.wormVaultEnforcement,
        status: 'Pending Analysis',
        sourceDevice: sourceDevice || 'Manual Forensic Upload',
        capturedAt: capturedAt || now,
        uploadedAt: now,
        uploadedById: currentUser.id,
        durationSeconds,
        previewUrl,
        textContent,
        tags,
      };

      setEvidence((prev) => [item, ...prev]);
      await putRecord('evidence', item);

      const tlEvent: TimelineEvent = {
        id: generateId('TL', timeline.map((t) => t.id)),
        caseId,
        title: `Ingested ${modality}: ${file.name}`,
        description: `SHA-256 ${sha256.slice(0, 16)}... computed and ${
          item.readOnlyLocked ? 'locked in WORM vault' : 'recorded in vault'
        }.`,
        category:
          modality === 'CCTV Video'
            ? 'Video'
            : modality === 'Audio'
            ? 'Audio'
            : modality === 'Image'
            ? 'Image'
            : 'Document',
        originalEventTime: item.capturedAt,
        systemRecordedTime: now,
        evidenceId: item.id,
        actorName: currentUser.name,
        verified: true,
      };
      setTimeline((prev) => [tlEvent, ...prev]);
      await putRecord('timeline', tlEvent);

      await appendAudit(
        'Ingested WORM Evidence',
        'Evidence',
        item.id,
        `Uploaded ${file.name} (${sha256.slice(0, 12)}...) to ${caseId}.`,
      );
      pushToast({
        title: `Exhibit ${item.id} Locked`,
        description: `SHA-256 verified: ${sha256.slice(0, 16)}...`,
        variant: 'success',
      });
      return item;
    },
    [evidence, timeline, settings.wormVaultEnforcement, settings.maxUploadSizeMb, currentUser, appendAudit, pushToast],
  );

  const runAiAnalysisOnEvidence = useCallback<AppContextValue['runAiAnalysisOnEvidence']>(
    async (evidenceId, promptFocus) => {
      const target = evidence.find((e) => e.id === evidenceId);
      if (!target) throw new Error('Evidence exhibit not found.');

      let base64Data: string | undefined;
      let mimeType = inferMimeType(target.fileName, target.mimeType);

      if (target.previewUrl) {
        if (target.previewUrl.startsWith('data:')) {
          base64Data = target.previewUrl;
        } else {
          const fetched = await fetch(target.previewUrl);
          if (!fetched.ok) {
            throw new Error(`Unable to load evidence asset (${fetched.status}).`);
          }
          const blob = await fetched.blob();
          mimeType = blob.type || mimeType;
          base64Data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to encode visual asset.'));
            reader.readAsDataURL(blob);
          });
        }
      }

      const textSnippet = target.textContent || target.transcript;
      if (!base64Data && !textSnippet) {
        throw new Error('This exhibit has no visual, audio, or text payload available for AI analysis.');
      }

      const updatingItem: EvidenceItem = { ...target, status: 'Processing' };
      setEvidence((prev) => prev.map((e) => (e.id === evidenceId ? updatingItem : e)));

      type AnalysisResponsePayload = {
        model?: string;
        summary?: string;
        transcript?: string;
        error?: string;
        jobId?: string;
        status?: string;
        stage?: string;
        pipelineDetails?: {
          blipStatus?: string;
        };
        observations?: Array<{
          label: string;
          category: string;
          confidence: number;
          description: string;
          timestampOffsetSeconds?: number;
          bbox?: number[];
          modelEngine?: string;
        }>;
      };

      let data: AnalysisResponsePayload;
      setAnalysisStage('Uploading exhibit to Python/Flask pipeline...');

      try {
        const submitController = new AbortController();
        const submitTimer = window.setTimeout(() => submitController.abort(), 45000);
        let res: Response;
        let textBody: string;
        try {
          res = await fetch('/api/ai/analyze-evidence?async=1', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: submitController.signal,
            body: JSON.stringify({
              async: true,
              evidenceId: target.id,
              fileName: target.fileName,
              modality: target.modality,
              mimeType,
              base64Data,
              textSnippet,
              promptFocus,
            }),
          });
          textBody = await res.text();
          base64Data = undefined;
        } finally {
          window.clearTimeout(submitTimer);
        }

        let initialData: AnalysisResponsePayload;
        try {
          initialData = JSON.parse(textBody) as AnalysisResponsePayload;
        } catch {
          throw new Error(
            res.ok
              ? 'Server returned an unexpected non-JSON response.'
              : `Analysis service error (${res.status}).`,
          );
        }

        if (res.status === 202 && initialData.jobId) {
          const jobId = initialData.jobId;
          const pollDeadline = Date.now() + 240000;
          let consecutiveFailures = 0;
          setAnalysisStage(initialData.stage || 'Queued for multimodal analysis...');

          while (true) {
            if (Date.now() > pollDeadline) {
              throw new Error(
                'Multimodal analysis timed out after 4 minutes. On CPU-only hosts, retry with a shorter clip or check Render logs.',
              );
            }

            await new Promise<void>((resolve) => window.setTimeout(resolve, 1500));

            const pollController = new AbortController();
            const pollTimer = window.setTimeout(() => pollController.abort(), 15000);
            let pollRes: Response;
            let pollText: string;
            try {
              pollRes = await fetch(`/api/ai/jobs/${encodeURIComponent(jobId)}`, {
                method: 'GET',
                signal: pollController.signal,
              });
              pollText = await pollRes.text();
            } catch (pollNetErr) {
              consecutiveFailures += 1;
              if (consecutiveFailures >= 5) {
                throw new Error(
                  pollNetErr instanceof Error && pollNetErr.name === 'AbortError'
                    ? 'Lost contact with analysis worker while polling job status.'
                    : 'Analysis worker stopped responding. Check backend memory or logs.',
                );
              }
              continue;
            } finally {
              window.clearTimeout(pollTimer);
            }

            if (pollRes.status === 404) {
              throw new Error(
                'Background analysis job expired or the backend worker restarted (possible out-of-memory limit on host).',
              );
            }

            let jobSnapshot: {
              status?: string;
              stage?: string;
              error?: string;
              elapsedMs?: number;
              result?: AnalysisResponsePayload;
            };
            try {
              jobSnapshot = JSON.parse(pollText);
            } catch {
              consecutiveFailures += 1;
              if (consecutiveFailures >= 5) {
                throw new Error(`Analysis polling failed with status (${pollRes.status}).`);
              }
              continue;
            }

            if (!pollRes.ok) {
              consecutiveFailures += 1;
              if (consecutiveFailures >= 5) {
                throw new Error(
                  jobSnapshot.error || `Analysis polling failed with status (${pollRes.status}).`,
                );
              }
              continue;
            }

            consecutiveFailures = 0;
            if (jobSnapshot.stage) {
              const sec = jobSnapshot.elapsedMs ? ` (${Math.round(jobSnapshot.elapsedMs / 1000)}s)` : '';
              setAnalysisStage(`${jobSnapshot.stage}${sec}`);
            }

            if (jobSnapshot.status === 'completed' && jobSnapshot.result) {
              data = jobSnapshot.result;
              break;
            }
            if (jobSnapshot.status === 'failed') {
              throw new Error(jobSnapshot.error || 'Multimodal analysis job failed.');
            }
          }
        } else {
          if (!res.ok) {
            throw new Error(initialData.error || `AI analysis request failed (${res.status}).`);
          }
          data = initialData;
        }
      } catch (err) {
        const reverted: EvidenceItem = { ...target, status: target.status };
        setEvidence((prev) => prev.map((e) => (e.id === evidenceId ? reverted : e)));
        if (err instanceof Error && err.name === 'AbortError') {
          throw new Error('Request timed out while uploading evidence to the backend.');
        }
        throw err instanceof Error ? err : new Error('AI analysis request failed.');
      } finally {
        setAnalysisStage('');
      }

      const now = new Date().toISOString();
      const existingObsIds = new Set(observations.map((o) => o.id));
      const newObservations: AIObservation[] = (data.observations || []).map((obs) => {
        const conf = obs.confidence > 1 ? obs.confidence / 100 : obs.confidence;
        const obsId = generateId('OBS', existingObsIds);
        existingObsIds.add(obsId);
        return {
          id: obsId,
          caseId: target.caseId,
          evidenceId: target.id,
          label: obs.label || 'AI Detection',
          category: obs.category || 'AI Detection',
          confidence: Math.max(0.05, Math.min(0.99, Number.isFinite(conf) ? conf : 0.75)),
          description: obs.description || '',
          modelEngine: obs.modelEngine || data.model || 'CrimeVision Flask AI (Groq + CV/ASR)',
          timestampOffsetSeconds: Math.max(0, Number(obs.timestampOffsetSeconds || 0)),
          bbox: normalizeBbox(obs.bbox),
          status: 'Pending Review' as const,
          createdAt: now,
        };
      });

      const existingTlIds = new Set(timeline.map((t) => t.id));
      const newAiTimelineEvents: TimelineEvent[] = newObservations.map((obs) => {
        const tlId = generateId('TL', existingTlIds);
        existingTlIds.add(tlId);
        return {
          id: tlId,
          caseId: target.caseId,
          title: `AI Observation: ${obs.label}`,
          description: `${obs.description} (Confidence ${Math.round(obs.confidence * 100)}% — Pending Investigator Review)`,
          category: 'AI Observation',
          originalEventTime: offsetIsoTimestamp(target.capturedAt, obs.timestampOffsetSeconds),
          systemRecordedTime: now,
          exactMediaTimestamp:
            obs.timestampOffsetSeconds > 0 ? formatTimecode(obs.timestampOffsetSeconds) : undefined,
          evidenceId: target.id,
          observationId: obs.id,
          actorName: obs.modelEngine,
          verified: false,
        };
      });

      const finalizedItem: EvidenceItem = {
        ...target,
        status: 'Analyzed',
        aiSummary: data.summary || target.aiSummary,
        transcript: data.transcript || target.transcript,
      };
      setEvidence((prev) => prev.map((e) => (e.id === evidenceId ? finalizedItem : e)));
      await putRecord('evidence', finalizedItem);

      if (newObservations.length > 0) {
        await putManyRecords('observations', newObservations);
        setObservations((prev) => [...newObservations, ...prev]);
      }
      if (newAiTimelineEvents.length > 0) {
        await putManyRecords('timeline', newAiTimelineEvents);
        setTimeline((prev) => [...newAiTimelineEvents, ...prev]);
      }

      await appendAudit(
        'Executed Multimodal AI Analysis',
        'Evidence',
        target.id,
        `Generated ${newObservations.length} pending AI observations via ${data.model || 'CrimeVision Flask AI (Groq + CV/ASR)'}.`,
      );
      pushToast({
        title: `Analysis Complete (${newObservations.length} Observations)`,
        description: data.pipelineDetails?.blipStatus?.startsWith('skipped_insufficient_ram')
          ? 'RT-DETR + Groq completed; BLIP captioning skipped due to 512 MB container memory limit.'
          : 'All AI findings queued as Pending Review.',
        variant: data.pipelineDetails?.blipStatus?.startsWith('skipped_insufficient_ram')
          ? 'warning'
          : 'success',
      });
    },
    [evidence, observations, timeline, appendAudit, pushToast],
  );

  const verifyObservation = useCallback<AppContextValue['verifyObservation']>(
    async (observationId) => {
      if (!currentUser.permissions.verifyObservations) {
        pushToast({
          title: 'Verification Permission Required',
          description: 'Your active profile does not allow verifying AI observations.',
          variant: 'warning',
        });
        return;
      }
      const target = observations.find((o) => o.id === observationId);
      if (!target || target.status === 'Verified') return;
      const now = new Date().toISOString();
      const updated: AIObservation = {
        ...target,
        status: 'Verified',
        verifiedBy: currentUser.name,
        verifiedAt: now,
      };
      setObservations((prev) => prev.map((o) => (o.id === observationId ? updated : o)));
      await putRecord('observations', updated);

      const srcEvidence = evidence.find((e) => e.id === target.evidenceId);
      const originalEventTime = srcEvidence
        ? offsetIsoTimestamp(srcEvidence.capturedAt, target.timestampOffsetSeconds)
        : target.createdAt;

      const tlEvent: TimelineEvent = {
        id: generateId('TL', timeline.map((t) => t.id)),
        caseId: target.caseId,
        title: `Verified Finding: ${target.label}`,
        description: target.description,
        category: 'Verified Finding',
        originalEventTime,
        systemRecordedTime: now,
        exactMediaTimestamp:
          target.timestampOffsetSeconds > 0
            ? formatTimecode(target.timestampOffsetSeconds)
            : undefined,
        evidenceId: target.evidenceId,
        observationId: target.id,
        actorName: currentUser.name,
        verified: true,
      };
      setTimeline((prev) => [tlEvent, ...prev]);
      await putRecord('timeline', tlEvent);

      await appendAudit(
        'Verified AI Observation',
        'Observation',
        observationId,
        `Promoted "${target.label}" (${Math.round(target.confidence * 100)}%) to Verified Finding.`,
      );
      pushToast({
        title: `Observation ${observationId} Verified`,
        description: 'Promoted to Verified Findings & Investigation Timeline.',
        variant: 'success',
      });
    },
    [observations, evidence, timeline, currentUser, appendAudit, pushToast],
  );

  const rejectObservation = useCallback<AppContextValue['rejectObservation']>(
    async (observationId, reason) => {
      if (!currentUser.permissions.verifyObservations) {
        pushToast({
          title: 'Verification Permission Required',
          description: 'Your active profile does not allow rejecting AI observations.',
          variant: 'warning',
        });
        return;
      }
      const trimmedReason = reason.trim();
      if (!trimmedReason) return;
      const target = observations.find((o) => o.id === observationId);
      if (!target || target.status === 'Rejected') return;
      const now = new Date().toISOString();
      const updated: AIObservation = {
        ...target,
        status: 'Rejected',
        rejectionReason: trimmedReason,
        rejectedBy: currentUser.name,
        rejectedAt: now,
      };
      setObservations((prev) => prev.map((o) => (o.id === observationId ? updated : o)));
      await putRecord('observations', updated);
      await appendAudit(
        'Rejected AI Observation',
        'Observation',
        observationId,
        `Rejected "${target.label}" — Reason: ${trimmedReason} (Original AI output preserved).`,
      );
      pushToast({
        title: `Observation ${observationId} Rejected`,
        description: 'Original AI output preserved in immutable audit history.',
        variant: 'info',
      });
    },
    [observations, currentUser, appendAudit, pushToast],
  );

  const addTimelineNote = useCallback<AppContextValue['addTimelineNote']>(
    async (payload) => {
      const now = new Date().toISOString();
      const event: TimelineEvent = {
        id: generateId('TL', timeline.map((t) => t.id)),
        caseId: payload.caseId,
        title: payload.title,
        description: payload.description,
        category: payload.category,
        originalEventTime: payload.originalEventTime || now,
        systemRecordedTime: now,
        exactMediaTimestamp: payload.exactMediaTimestamp,
        evidenceId: payload.evidenceId,
        actorName: currentUser.name,
        verified: true,
        spatialZone: payload.spatialZone,
      };
      setTimeline((prev) => [event, ...prev]);
      await putRecord('timeline', event);
      await appendAudit('Added Timeline Note', 'Case', payload.caseId, `Logged "${payload.title}" on timeline.`);
      pushToast({ title: 'Timeline Entry Added', variant: 'success' });
    },
    [timeline, currentUser.name, appendAudit, pushToast],
  );

  const createTask = useCallback<AppContextValue['createTask']>(
    async (payload) => {
      const now = new Date().toISOString();
      const task: ForensicTask = {
        id: generateId('TSK', tasks.map((t) => t.id)),
        caseId: payload.caseId,
        title: payload.title,
        description: payload.description,
        assigneeId: payload.assigneeId,
        priority: payload.priority,
        status: 'Pending',
        dueDate: payload.dueDate,
        linkedEvidenceIds: payload.linkedEvidenceIds,
        createdBy: currentUser.name,
        createdAt: now,
        updatedAt: now,
        history: [
          {
            timestamp: now,
            actor: currentUser.name,
            note: 'Task created and assigned.',
          },
        ],
      };
      setTasks((prev) => [task, ...prev]);
      await putRecord('tasks', task);
      await appendAudit('Created Investigative Task', 'Task', task.id, `${task.title} (${task.caseId}).`);
      pushToast({ title: `Task ${task.id} Created`, variant: 'success' });
      return task;
    },
    [tasks, currentUser.name, appendAudit, pushToast],
  );

  const updateTaskStatus = useCallback<AppContextValue['updateTaskStatus']>(
    async (taskId, status, note) => {
      const target = tasks.find((t) => t.id === taskId);
      if (!target) return;
      if (target.status === status && !note?.trim()) return;
      const now = new Date().toISOString();
      const updated: ForensicTask = {
        ...target,
        status,
        updatedAt: now,
        history: [
          ...target.history,
          {
            timestamp: now,
            actor: currentUser.name,
            note: note?.trim() || `Status changed from ${target.status} to ${status}.`,
          },
        ],
      };
      setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
      await putRecord('tasks', updated);
      await appendAudit('Updated Task Status', 'Task', taskId, `Moved task to ${status}.`);
      pushToast({ title: `Task ${taskId} updated to ${status}`, variant: 'info' });
    },
    [tasks, currentUser.name, appendAudit, pushToast],
  );

  const createOrSaveReport = useCallback<AppContextValue['createOrSaveReport']>(
    async (payload) => {
      if (!payload.title.trim()) {
        throw new Error('Report title is required.');
      }
      if (!payload.sections || payload.sections.length === 0) {
        throw new Error('At least one report section is required.');
      }
      const now = new Date().toISOString();
      const existing = payload.id ? reports.find((r) => r.id === payload.id) : undefined;
      if (existing && existing.status === 'Finalized') {
        throw new Error('Finalized court reports are read-only and cannot be overwritten.');
      }

      const nextVersion = existing ? existing.version + 1 : 1;
      const report: ForensicReport = {
        id: existing?.id || generateId('RPT-2025', reports.map((r) => r.id)),
        caseId: payload.caseId,
        title: payload.title.trim(),
        reportType: payload.reportType,
        status: payload.status,
        version: nextVersion,
        authorId: existing?.authorId || currentUser.id,
        reviewerId: existing?.reviewerId || 'USR-1042',
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        evidenceIds: payload.evidenceIds,
        observationIds: payload.observationIds,
        sections: payload.sections,
        versions: [
          ...(existing?.versions || []),
          {
            version: nextVersion,
            savedAt: now,
            savedBy: currentUser.name,
            summary: payload.summaryNote || `Saved version ${nextVersion}`,
            status: payload.status,
          },
        ],
        reviewNotes: existing?.reviewNotes || [],
      };

      setReports((prev) =>
        existing ? prev.map((r) => (r.id === report.id ? report : r)) : [report, ...prev],
      );
      await putRecord('reports', report);
      await appendAudit(
        existing ? 'Saved Report Revision' : 'Created Forensic Report',
        'Report',
        report.id,
        `Version ${report.version} (${report.status}) for case ${report.caseId}.`,
      );
      pushToast({
        title: `Report ${report.id} Saved (v${report.version})`,
        description: `Status: ${report.status}`,
        variant: 'success',
      });
      return report;
    },
    [reports, currentUser, appendAudit, pushToast],
  );

  const reviewReport = useCallback<AppContextValue['reviewReport']>(
    async (reportId, decision, comment) => {
      if (!currentUser.permissions.finalizeReports) {
        pushToast({
          title: 'Supervisory Finalization Permission Required',
          description: 'Your current profile cannot approve or finalize reports.',
          variant: 'warning',
        });
        return;
      }
      const target = reports.find((r) => r.id === reportId);
      if (!target || target.status === 'Finalized') return;
      const now = new Date().toISOString();
      const updated: ForensicReport = {
        ...target,
        status: decision,
        reviewerId: currentUser.id,
        updatedAt: now,
        reviewNotes: [
          ...target.reviewNotes,
          {
            timestamp: now,
            reviewer: currentUser.name,
            action: decision,
            comment,
          },
        ],
      };
      setReports((prev) => prev.map((r) => (r.id === reportId ? updated : r)));
      await putRecord('reports', updated);
      await appendAudit(
        `Report ${decision}`,
        'Report',
        reportId,
        `${decision} by ${currentUser.name}: ${comment}`,
      );
      pushToast({ title: `Report ${reportId} ${decision}`, variant: 'success' });
    },
    [reports, currentUser, appendAudit, pushToast],
  );

  const provisionUser = useCallback<AppContextValue['provisionUser']>(
    async (payload) => {
      const normalizedEmail = payload.email.trim().toLowerCase();
      if (users.some((u) => u.email.trim().toLowerCase() === normalizedEmail)) {
        throw new Error(`An account with email ${payload.email.trim()} already exists.`);
      }
      const user: UserAccount = {
        id: generateId('USR', users.map((u) => u.id)),
        name: payload.name.trim(),
        email: payload.email.trim(),
        badgeNumber: payload.badgeNumber.trim(),
        department: payload.department.trim(),
        role: payload.role,
        status: 'Active',
        assignedCaseIds: payload.assignedCaseIds,
        lastLogin: new Date().toISOString(),
        permissions: getDefaultPermissionsForRole(payload.role),
      };
      setUsers((prev) => [user, ...prev]);
      await putRecord('users', user);
      await appendAudit('Provisioned User Account', 'User', user.id, `Created ${user.role} account for ${user.name}.`);
      pushToast({ title: `User ${user.name} Provisioned`, variant: 'success' });
      return user;
    },
    [users, appendAudit, pushToast],
  );

  const updateUserAccount = useCallback<AppContextValue['updateUserAccount']>(
    async (user) => {
      const prevUser = users.find((u) => u.id === user.id);
      if (
        prevUser &&
        prevUser.role === 'Administrator' &&
        prevUser.status === 'Active' &&
        (user.status !== 'Active' || user.role !== 'Administrator')
      ) {
        const otherActiveAdmins = users.filter(
          (u) => u.id !== user.id && u.role === 'Administrator' && u.status === 'Active',
        );
        if (otherActiveAdmins.length === 0) {
          pushToast({
            title: 'Cannot Remove Last Active Administrator',
            description: 'At least one active Administrator account is required for platform governance.',
            variant: 'warning',
          });
          return;
        }
      }

      // Sync case team membership and return unfinished tasks if removed from a case
      let sanitizedUser = user;
      if (prevUser) {
        const addedCases = user.assignedCaseIds.filter((id) => !prevUser.assignedCaseIds.includes(id));
        const removedCases = prevUser.assignedCaseIds.filter((id) => !user.assignedCaseIds.includes(id));

        const updatedCases: ForensicCase[] = [];
        const blockedRemovals: string[] = [];
        const reassignedTasks: ForensicTask[] = [];
        const now = new Date().toISOString();

        for (const cId of addedCases) {
          const c = cases.find((item) => item.id === cId);
          if (c && !c.teamMemberIds.includes(user.id)) {
            updatedCases.push({ ...c, teamMemberIds: [...c.teamMemberIds, user.id], updatedAt: now });
          }
        }
        for (const cId of removedCases) {
          const c = cases.find((item) => item.id === cId);
          if (c) {
            if (c.leadInvestigatorId === user.id) {
              blockedRemovals.push(cId);
            } else {
              if (c.teamMemberIds.includes(user.id)) {
                updatedCases.push({
                  ...c,
                  teamMemberIds: c.teamMemberIds.filter((m) => m !== user.id),
                  updatedAt: now,
                });
              }
              for (const t of tasks) {
                if (t.caseId === cId && t.assigneeId === user.id && t.status !== 'Completed') {
                  reassignedTasks.push({
                    ...t,
                    assigneeId: c.leadInvestigatorId,
                    updatedAt: now,
                    history: [
                      ...t.history,
                      {
                        timestamp: now,
                        actor: currentUser.name,
                        note: `Returned to Primary Lead Investigator upon case access removal for ${user.name}.`,
                      },
                    ],
                  });
                }
              }
            }
          }
        }

        if (blockedRemovals.length > 0) {
          sanitizedUser = {
            ...user,
            assignedCaseIds: Array.from(new Set([...user.assignedCaseIds, ...blockedRemovals])),
          };
          pushToast({
            title: 'Lead Investigator Access Retained',
            description: `${user.name} is Lead Investigator on ${blockedRemovals.join(', ')}.`,
            variant: 'warning',
          });
        }

        if (updatedCases.length > 0) {
          setCases((prev) => prev.map((c) => updatedCases.find((uc) => uc.id === c.id) || c));
          await putManyRecords('cases', updatedCases);
        }
        if (reassignedTasks.length > 0) {
          setTasks((prev) => prev.map((t) => reassignedTasks.find((rt) => rt.id === t.id) || t));
          await putManyRecords('tasks', reassignedTasks);
        }
      }

      setUsers((prev) => prev.map((u) => (u.id === sanitizedUser.id ? sanitizedUser : u)));
      await putRecord('users', sanitizedUser);
      await appendAudit(
        'Updated User Permissions',
        'User',
        sanitizedUser.id,
        `Updated role/access for ${sanitizedUser.name} (${sanitizedUser.role}).`,
      );
      pushToast({ title: `Saved changes for ${sanitizedUser.name}`, variant: 'success' });
    },
    [users, cases, tasks, currentUser.name, appendAudit, pushToast],
  );

  const decideApprovalRequest = useCallback<AppContextValue['decideApprovalRequest']>(
    async (requestId, decision, reason) => {
      const req = approvals.find((a) => a.id === requestId);
      if (!req || req.status !== 'Pending') return;
      const now = new Date().toISOString();
      const updatedReq: ApprovalRequest = {
        ...req,
        status: decision,
        decisionReason: reason,
        decidedBy: currentUser.name,
        decidedAt: now,
      };

      if (decision === 'Approved') {
        try {
          await provisionUser({
            name: req.name,
            email: req.email,
            badgeNumber: `CV-${Math.floor(400 + Math.random() * 599)}`,
            department: req.department,
            role: req.requestedRole,
            assignedCaseIds: [],
          });
        } catch (err) {
          pushToast({
            title: 'Approval Provisioning Blocked',
            description: err instanceof Error ? err.message : 'Unable to provision user.',
            variant: 'warning',
          });
          return;
        }
      }

      setApprovals((prev) => prev.map((a) => (a.id === requestId ? updatedReq : a)));
      await putRecord('approvals', updatedReq);

      if (decision === 'Rejected') {
        await appendAudit(
          'Rejected Access Request',
          'User',
          requestId,
          `Rejected ${req.name} (${req.requestedRole}) — Reason: ${reason || 'N/A'}`,
        );
        pushToast({ title: `Access Request ${requestId} Rejected`, variant: 'info' });
      }
    },
    [approvals, currentUser.name, provisionUser, appendAudit, pushToast],
  );

  const updateSettings = useCallback<AppContextValue['updateSettings']>(
    async (next) => {
      const normalized: SystemSettings = {
        ...next,
        sessionTimeoutMinutes: Math.max(5, Math.min(480, Number(next.sessionTimeoutMinutes) || 30)),
        maxUploadSizeMb: Math.max(1, Math.min(100, Number(next.maxUploadSizeMb) || 25)),
        auditRetentionDays: Math.max(30, Math.min(3650, Number(next.auditRetentionDays) || 2555)),
      };
      const digest = await computeTextSha256(JSON.stringify(normalized));
      setSettings(normalized);
      await putRecord('settings', { id: 'system', ...normalized });
      await appendAudit(
        'Updated System Configuration',
        'System',
        'SETTINGS-ROOT',
        `Saved system settings snapshot (${digest.slice(0, 12)}...).`,
      );
      pushToast({ title: 'System Settings Saved', variant: 'success' });
    },
    [appendAudit, pushToast],
  );

  const exportSnapshot = useCallback<AppContextValue['exportSnapshot']>(() => {
    return {
      exportedAt: new Date().toISOString(),
      cases,
      evidence,
      observations,
      timeline,
      tasks,
      reports,
      users,
      approvals,
      auditLogs,
      notifications,
      settings,
    };
  }, [cases, evidence, observations, timeline, tasks, reports, users, approvals, auditLogs, notifications, settings]);

  const restoreSnapshot = useCallback<AppContextValue['restoreSnapshot']>(
    async (snapshot) => {
      if (!validateSnapshot(snapshot)) {
        throw new Error('Invalid CrimeVision backup archive structure.');
      }
      await importSnapshot(snapshot);
      const reloaded = await seedIfEmptyAndLoadAll();
      setCases(reloaded.cases);
      setEvidence(reloaded.evidence);
      setObservations(reloaded.observations);
      setTimeline(reloaded.timeline);
      setTasks(reloaded.tasks);
      setReports(reloaded.reports);
      setUsers(reloaded.users);
      setApprovals(reloaded.approvals);
      setAuditLogs(reloaded.auditLogs);
      setNotifications(reloaded.notifications);
      setSettings(reloaded.settings);
      if (reloaded.cases.length > 0 && !reloaded.cases.some((c) => c.id === selectedCaseId)) {
        setSelectedCaseId(reloaded.cases[0].id);
      }
      if (reloaded.evidence.length > 0 && !reloaded.evidence.some((e) => e.id === selectedEvidenceId)) {
        setSelectedEvidenceId(reloaded.evidence[0].id);
      }
      pushToast({ title: 'Forensic Archive Restored', variant: 'success' });
    },
    [selectedCaseId, selectedEvidenceId, pushToast],
  );

  const resetAllSeedData = useCallback(async () => {
    const reloaded = await resetDatabaseToSeed();
    setCases(reloaded.cases);
    setEvidence(reloaded.evidence);
    setObservations(reloaded.observations);
    setTimeline(reloaded.timeline);
    setTasks(reloaded.tasks);
    setReports(reloaded.reports);
    setUsers(reloaded.users);
    setApprovals(reloaded.approvals);
    setAuditLogs(reloaded.auditLogs);
    setNotifications(reloaded.notifications);
    setSettings(reloaded.settings);
    if (reloaded.cases[0]) setSelectedCaseId(reloaded.cases[0].id);
    if (reloaded.evidence[0]) setSelectedEvidenceId(reloaded.evidence[0].id);
    pushToast({ title: 'Demonstration Dataset Reset', variant: 'info' });
  }, [pushToast]);

  const value: AppContextValue = {
    ready,
    theme,
    toggleTheme,
    sidebarCollapsed,
    setSidebarCollapsed,
    activeScreen,
    navIntent,
    clearNavIntent,
    navigate,
    formatTs,
    caseWorkspaceTab,
    setCaseWorkspaceTab,
    selectedCaseId,
    setSelectedCaseId,
    selectedEvidenceId,
    setSelectedEvidenceId,
    activeRole,
    switchRole,
    currentUser,
    globalSearch,
    setGlobalSearch,
    cases,
    evidence,
    observations,
    timeline,
    tasks,
    reports,
    users,
    approvals,
    auditLogs,
    notifications,
    settings,
    toasts,
    pushToast,
    dismissToast,
    markNotificationRead,
    markAllNotificationsRead,
    createCase,
    updateCaseStatus,
    uploadEvidence,
    analysisStage,
    runAiAnalysisOnEvidence,
    verifyObservation,
    rejectObservation,
    addTimelineNote,
    createTask,
    updateTaskStatus,
    createOrSaveReport,
    reviewReport,
    provisionUser,
    updateUserAccount,
    decideApprovalRequest,
    updateSettings,
    exportSnapshot,
    restoreSnapshot,
    resetAllSeedData,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
