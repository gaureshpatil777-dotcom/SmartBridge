export type UserRole =
  | 'Administrator'
  | 'Primary Lead Investigator'
  | 'Investigator'
  | 'Forensic Analyst';

export type ScreenId =
  | 'dashboard'
  | 'cases'
  | 'case-workspace'
  | 'evidence'
  | 'evidence-analysis'
  | 'timeline'
  | 'tasks'
  | 'reports'
  | 'users'
  | 'settings';

export type CaseStatus = 'Active' | 'Under Review' | 'Archived' | 'Closed';
export type CasePriority = 'Critical' | 'High' | 'Medium' | 'Low';
export type EvidenceModality = 'CCTV Video' | 'Image' | 'Audio' | 'Document' | 'Device Log';
export type EvidenceStatus = 'Analyzed' | 'Processing' | 'Pending Analysis' | 'Flagged';
export type ObservationStatus = 'Pending Review' | 'Verified' | 'Rejected';
export type TaskStatus = 'Pending' | 'In Progress' | 'Completed';
export type ReportStatus = 'Draft' | 'In Review' | 'Approved' | 'Finalized' | 'Revision Requested';

export interface PermissionSet {
  createCases: boolean;
  uploadEvidence: boolean;
  verifyObservations: boolean;
  finalizeReports: boolean;
  manageUsers: boolean;
  configureSystem: boolean;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  badgeNumber: string;
  department: string;
  role: UserRole;
  status: 'Active' | 'Inactive';
  avatarUrl?: string;
  assignedCaseIds: string[];
  lastLogin: string;
  permissions: PermissionSet;
}

export interface ApprovalRequest {
  id: string;
  name: string;
  email: string;
  department: string;
  requestedRole: UserRole;
  submittedAt: string;
  justification: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  decisionReason?: string;
  decidedBy?: string;
  decidedAt?: string;
}

export interface ForensicCase {
  id: string;
  title: string;
  category: string;
  status: CaseStatus;
  priority: CasePriority;
  description: string;
  location: string;
  incidentDate: string;
  leadInvestigatorId: string;
  teamMemberIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface EvidenceItem {
  id: string;
  caseId: string;
  fileName: string;
  modality: EvidenceModality;
  mimeType: string;
  fileSizeBytes: number;
  sha256: string;
  readOnlyLocked: boolean;
  status: EvidenceStatus;
  sourceDevice: string;
  capturedAt: string;
  uploadedAt: string;
  uploadedById: string;
  durationSeconds?: number;
  previewUrl?: string;
  textContent?: string;
  transcript?: string;
  aiSummary?: string;
  tags: string[];
}

export interface BoundingBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface AIObservation {
  id: string;
  caseId: string;
  evidenceId: string;
  label: string;
  category: string;
  confidence: number;
  description: string;
  modelEngine: string;
  timestampOffsetSeconds: number;
  bbox?: BoundingBox;
  status: ObservationStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  createdAt: string;
}

export type TimelineCategory =
  | 'Video'
  | 'Image'
  | 'Audio'
  | 'Document'
  | 'AI Observation'
  | 'Verified Finding'
  | 'Investigator Note';

export interface TimelineEvent {
  id: string;
  caseId: string;
  title: string;
  description: string;
  category: TimelineCategory;
  originalEventTime: string;
  systemRecordedTime: string;
  exactMediaTimestamp?: string;
  evidenceId?: string;
  observationId?: string;
  actorName: string;
  verified: boolean;
  spatialZone?: string;
}

export interface ForensicTask {
  id: string;
  caseId: string;
  title: string;
  description: string;
  assigneeId: string;
  priority: CasePriority;
  status: TaskStatus;
  dueDate: string;
  linkedEvidenceIds: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  history: Array<{
    timestamp: string;
    actor: string;
    note: string;
  }>;
}

export interface ReportSection {
  id: string;
  title: string;
  content: string;
  sourceType: 'Verified Finding' | 'AI-Generated Content' | 'Investigator Narrative';
  linkedIds: string[];
}

export interface ReportVersion {
  version: number;
  savedAt: string;
  savedBy: string;
  summary: string;
  status: ReportStatus;
}

export interface ForensicReport {
  id: string;
  caseId: string;
  title: string;
  reportType: 'Forensic Summary' | 'Court Evidentiary Package' | 'Chain-of-Custody Audit' | 'Preliminary Brief';
  status: ReportStatus;
  version: number;
  authorId: string;
  reviewerId?: string;
  createdAt: string;
  updatedAt: string;
  evidenceIds: string[];
  observationIds: string[];
  sections: ReportSection[];
  versions: ReportVersion[];
  reviewNotes: Array<{
    timestamp: string;
    reviewer: string;
    action: string;
    comment: string;
  }>;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetId: string;
  targetType: 'Case' | 'Evidence' | 'Observation' | 'Report' | 'Task' | 'User' | 'System';
  details: string;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  severity: 'info' | 'warning' | 'critical';
  targetScreen?: ScreenId;
  targetCaseId?: string;
  targetEvidenceId?: string;
}

export interface SystemSettings {
  platformName: string;
  agencyIdentifier: string;
  timezone: string;
  dateFormat: 'ISO-8601' | 'US-MM/DD/YYYY' | 'EU-DD/MM/YYYY';
  sessionTimeoutMinutes: number;
  mfaRequired: boolean;
  passwordPolicyLevel: 'Standard' | 'CJIS-Strict';
  defaultAiConfidenceThreshold: number;
  enableVisualOverlaysByDefault: boolean;
  autoTranscribeAudio: boolean;
  requirePrivacyDisclosureBeforeAi: boolean;
  wormVaultEnforcement: boolean;
  requireSha256OnIngest: boolean;
  maxUploadSizeMb: number;
  notifyOnFlaggedEvidence: boolean;
  notifyOnPendingReportReview: boolean;
  notifyOnAdminApprovalQueue: boolean;
  webhookEndpointUrl: string;
  auditRetentionDays: number;
  allowJsonArchiveExport: boolean;
}
