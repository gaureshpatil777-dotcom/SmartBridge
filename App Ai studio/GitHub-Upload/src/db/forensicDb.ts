import {
  AIObservation,
  AppNotification,
  ApprovalRequest,
  AuditLogEntry,
  EvidenceItem,
  ForensicCase,
  ForensicReport,
  ForensicTask,
  SystemSettings,
  TimelineEvent,
  UserAccount,
} from '../types/forensic';
import {
  SEED_APPROVALS,
  SEED_AUDIT_LOGS,
  SEED_CASES,
  SEED_EVIDENCE,
  SEED_NOTIFICATIONS,
  SEED_OBSERVATIONS,
  SEED_REPORTS,
  SEED_SETTINGS,
  SEED_TASKS,
  SEED_TIMELINE,
  SEED_USERS,
} from '../data/seedData';

const DB_NAME = 'crimevision_forensic_db';
const DB_VERSION = 1;

export type StoreName =
  | 'cases'
  | 'evidence'
  | 'observations'
  | 'timeline'
  | 'tasks'
  | 'reports'
  | 'users'
  | 'approvals'
  | 'auditLogs'
  | 'notifications'
  | 'settings';

export interface ForensicDbSnapshot {
  exportedAt: string;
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
}

const STORE_NAMES: StoreName[] = [
  'cases',
  'evidence',
  'observations',
  'timeline',
  'tasks',
  'reports',
  'users',
  'approvals',
  'auditLogs',
  'notifications',
  'settings',
];

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      for (const storeName of STORE_NAMES) {
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, { keyPath: 'id' });
        }
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

async function getAllFromStore<T>(db: IDBDatabase, storeName: StoreName): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

export async function putRecord<T extends { id: string }>(storeName: StoreName, record: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function putManyRecords<T extends { id: string }>(
  storeName: StoreName,
  records: T[],
): Promise<void> {
  if (records.length === 0) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const rec of records) {
      store.put(rec);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export function validateSnapshot(data: unknown): data is ForensicDbSnapshot {
  if (!data || typeof data !== 'object') return false;
  const obj = data as Record<string, unknown>;
  const requiredArrays = [
    'cases',
    'evidence',
    'observations',
    'timeline',
    'tasks',
    'reports',
    'users',
    'approvals',
    'auditLogs',
    'notifications',
  ];
  for (const key of requiredArrays) {
    if (!Array.isArray(obj[key])) {
      return false;
    }
  }
  if (!obj.settings || typeof obj.settings !== 'object' || Array.isArray(obj.settings)) {
    return false;
  }
  return true;
}

export async function replaceAllInStore<T extends { id: string }>(
  storeName: StoreName,
  records: T[],
): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.clear();
    for (const rec of records) {
      store.put(rec);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function seedIfEmptyAndLoadAll(): Promise<ForensicDbSnapshot> {
  const db = await openDb();
  try {
    const existingCases = await getAllFromStore<ForensicCase>(db, 'cases');
    if (existingCases.length === 0) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAMES, 'readwrite');
        SEED_CASES.forEach((item) => tx.objectStore('cases').put(item));
        SEED_EVIDENCE.forEach((item) => tx.objectStore('evidence').put(item));
        SEED_OBSERVATIONS.forEach((item) => tx.objectStore('observations').put(item));
        SEED_TIMELINE.forEach((item) => tx.objectStore('timeline').put(item));
        SEED_TASKS.forEach((item) => tx.objectStore('tasks').put(item));
        SEED_REPORTS.forEach((item) => tx.objectStore('reports').put(item));
        SEED_USERS.forEach((item) => tx.objectStore('users').put(item));
        SEED_APPROVALS.forEach((item) => tx.objectStore('approvals').put(item));
        SEED_AUDIT_LOGS.forEach((item) => tx.objectStore('auditLogs').put(item));
        SEED_NOTIFICATIONS.forEach((item) => tx.objectStore('notifications').put(item));
        tx.objectStore('settings').put({ id: 'system', ...SEED_SETTINGS });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }

    const [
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
      settingsRows,
    ] = await Promise.all([
      getAllFromStore<ForensicCase>(db, 'cases'),
      getAllFromStore<EvidenceItem>(db, 'evidence'),
      getAllFromStore<AIObservation>(db, 'observations'),
      getAllFromStore<TimelineEvent>(db, 'timeline'),
      getAllFromStore<ForensicTask>(db, 'tasks'),
      getAllFromStore<ForensicReport>(db, 'reports'),
      getAllFromStore<UserAccount>(db, 'users'),
      getAllFromStore<ApprovalRequest>(db, 'approvals'),
      getAllFromStore<AuditLogEntry>(db, 'auditLogs'),
      getAllFromStore<AppNotification>(db, 'notifications'),
      getAllFromStore<SystemSettings & { id: string }>(db, 'settings'),
    ]);

    const settingsRow = settingsRows[0];
    const settings: SystemSettings = settingsRow
      ? {
          platformName: settingsRow.platformName ?? SEED_SETTINGS.platformName,
          agencyIdentifier: settingsRow.agencyIdentifier ?? SEED_SETTINGS.agencyIdentifier,
          timezone: settingsRow.timezone ?? SEED_SETTINGS.timezone,
          dateFormat: settingsRow.dateFormat ?? SEED_SETTINGS.dateFormat,
          sessionTimeoutMinutes:
            settingsRow.sessionTimeoutMinutes ?? SEED_SETTINGS.sessionTimeoutMinutes,
          mfaRequired: settingsRow.mfaRequired ?? SEED_SETTINGS.mfaRequired,
          passwordPolicyLevel:
            settingsRow.passwordPolicyLevel ?? SEED_SETTINGS.passwordPolicyLevel,
          defaultAiConfidenceThreshold:
            settingsRow.defaultAiConfidenceThreshold ?? SEED_SETTINGS.defaultAiConfidenceThreshold,
          enableVisualOverlaysByDefault:
            settingsRow.enableVisualOverlaysByDefault ??
            SEED_SETTINGS.enableVisualOverlaysByDefault,
          autoTranscribeAudio:
            settingsRow.autoTranscribeAudio ?? SEED_SETTINGS.autoTranscribeAudio,
          requirePrivacyDisclosureBeforeAi:
            settingsRow.requirePrivacyDisclosureBeforeAi ??
            SEED_SETTINGS.requirePrivacyDisclosureBeforeAi,
          wormVaultEnforcement:
            settingsRow.wormVaultEnforcement ?? SEED_SETTINGS.wormVaultEnforcement,
          requireSha256OnIngest:
            settingsRow.requireSha256OnIngest ?? SEED_SETTINGS.requireSha256OnIngest,
          maxUploadSizeMb: settingsRow.maxUploadSizeMb ?? SEED_SETTINGS.maxUploadSizeMb,
          notifyOnFlaggedEvidence:
            settingsRow.notifyOnFlaggedEvidence ?? SEED_SETTINGS.notifyOnFlaggedEvidence,
          notifyOnPendingReportReview:
            settingsRow.notifyOnPendingReportReview ?? SEED_SETTINGS.notifyOnPendingReportReview,
          notifyOnAdminApprovalQueue:
            settingsRow.notifyOnAdminApprovalQueue ?? SEED_SETTINGS.notifyOnAdminApprovalQueue,
          webhookEndpointUrl:
            settingsRow.webhookEndpointUrl ?? SEED_SETTINGS.webhookEndpointUrl,
          auditRetentionDays: settingsRow.auditRetentionDays ?? SEED_SETTINGS.auditRetentionDays,
          allowJsonArchiveExport:
            settingsRow.allowJsonArchiveExport ?? SEED_SETTINGS.allowJsonArchiveExport,
        }
      : SEED_SETTINGS;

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
      auditLogs: auditLogs.sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
      notifications,
      settings,
    };
  } finally {
    db.close();
  }
}

export async function importSnapshot(snapshot: ForensicDbSnapshot): Promise<void> {
  await Promise.all([
    replaceAllInStore('cases', snapshot.cases || []),
    replaceAllInStore('evidence', snapshot.evidence || []),
    replaceAllInStore('observations', snapshot.observations || []),
    replaceAllInStore('timeline', snapshot.timeline || []),
    replaceAllInStore('tasks', snapshot.tasks || []),
    replaceAllInStore('reports', snapshot.reports || []),
    replaceAllInStore('users', snapshot.users || []),
    replaceAllInStore('approvals', snapshot.approvals || []),
    replaceAllInStore('auditLogs', snapshot.auditLogs || []),
    replaceAllInStore('notifications', snapshot.notifications || []),
    putRecord('settings', { id: 'system', ...(snapshot.settings || SEED_SETTINGS) }),
  ]);
}

export async function resetDatabaseToSeed(): Promise<ForensicDbSnapshot> {
  await importSnapshot({
    exportedAt: new Date().toISOString(),
    cases: SEED_CASES,
    evidence: SEED_EVIDENCE,
    observations: SEED_OBSERVATIONS,
    timeline: SEED_TIMELINE,
    tasks: SEED_TASKS,
    reports: SEED_REPORTS,
    users: SEED_USERS,
    approvals: SEED_APPROVALS,
    auditLogs: SEED_AUDIT_LOGS,
    notifications: SEED_NOTIFICATIONS,
    settings: SEED_SETTINGS,
  });
  return seedIfEmptyAndLoadAll();
}

export async function estimateStorageUsage(): Promise<{ usedBytes: number; quotaBytes: number }> {
  if (navigator.storage && navigator.storage.estimate) {
    const est = await navigator.storage.estimate();
    return {
      usedBytes: est.usage || 0,
      quotaBytes: est.quota || 0,
    };
  }
  return { usedBytes: 0, quotaBytes: 0 };
}
