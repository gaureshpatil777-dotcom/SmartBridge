import React, { useEffect } from 'react';
import {
  CasePriority,
  CaseStatus,
  EvidenceModality,
  EvidenceStatus,
  ObservationStatus,
  ReportStatus,
  TaskStatus,
  UserRole,
} from '../types/forensic';
import { getInitials } from '../utils/crypto';
import { useApp } from '../context/AppContext';

export const StatusBadge: React.FC<{
  status: CaseStatus | EvidenceStatus | ObservationStatus | TaskStatus | ReportStatus | string;
}> = ({ status }) => {
  const styles: Record<string, string> = {
    Active: 'bg-status-verified/15 text-emerald-700 dark:text-emerald-300 border-status-verified/30',
    Verified: 'bg-status-verified/15 text-emerald-700 dark:text-emerald-300 border-status-verified/30',
    Approved: 'bg-status-verified/15 text-emerald-700 dark:text-emerald-300 border-status-verified/30',
    Completed: 'bg-status-verified/15 text-emerald-700 dark:text-emerald-300 border-status-verified/30',
    Analyzed: 'bg-forensic-cyan/15 text-cyan-700 dark:text-cyan-300 border-forensic-cyan/30',
    Finalized: 'bg-electric-blue/15 text-blue-700 dark:text-blue-300 border-electric-blue/30',
    'Under Review': 'bg-status-pending/15 text-amber-700 dark:text-amber-300 border-status-pending/30',
    'In Review': 'bg-status-pending/15 text-amber-700 dark:text-amber-300 border-status-pending/30',
    'Pending Review': 'bg-status-pending/15 text-amber-700 dark:text-amber-300 border-status-pending/30',
    'Pending Analysis': 'bg-status-pending/15 text-amber-700 dark:text-amber-300 border-status-pending/30',
    Pending: 'bg-status-pending/15 text-amber-700 dark:text-amber-300 border-status-pending/30',
    'In Progress': 'bg-electric-blue/15 text-blue-700 dark:text-blue-300 border-electric-blue/30',
    Processing: 'bg-ai-violet/15 text-violet-700 dark:text-violet-300 border-ai-violet/30',
    Draft: 'bg-slate-200 dark:bg-surface-container-highest text-slate-700 dark:text-on-surface-variant border-slate-300 dark:border-outline-variant',
    Flagged: 'bg-status-critical/15 text-red-700 dark:text-red-300 border-status-critical/30',
    Rejected: 'bg-status-critical/15 text-red-700 dark:text-red-300 border-status-critical/30',
    'Revision Requested': 'bg-status-critical/15 text-red-700 dark:text-red-300 border-status-critical/30',
    Archived: 'bg-slate-200 dark:bg-surface-container-highest text-slate-600 dark:text-outline border-slate-300 dark:border-outline-variant',
    Closed: 'bg-slate-200 dark:bg-surface-container-highest text-slate-600 dark:text-outline border-slate-300 dark:border-outline-variant',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap shrink-0 ${
        styles[status] ||
        'bg-slate-200 dark:bg-surface-container-highest text-slate-700 dark:text-on-surface-variant border-slate-300 dark:border-outline-variant'
      }`}
    >
      {status}
    </span>
  );
};

export const PriorityBadge: React.FC<{ priority: CasePriority }> = ({ priority }) => {
  const map: Record<CasePriority, string> = {
    Critical: 'bg-status-critical/15 text-red-700 dark:text-red-300 border-status-critical/30',
    High: 'bg-status-pending/15 text-amber-700 dark:text-amber-300 border-status-pending/30',
    Medium: 'bg-electric-blue/15 text-blue-700 dark:text-blue-300 border-electric-blue/30',
    Low: 'bg-slate-200 dark:bg-surface-container-highest text-slate-600 dark:text-outline border-slate-300 dark:border-outline-variant',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap shrink-0 ${map[priority]}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          priority === 'Critical'
            ? 'bg-status-critical'
            : priority === 'High'
            ? 'bg-status-pending'
            : priority === 'Medium'
            ? 'bg-electric-blue'
            : 'bg-slate-400'
        }`}
      />
      {priority}
    </span>
  );
};

export const ModalityIcon: React.FC<{ modality: EvidenceModality; className?: string }> = ({
  modality,
  className = 'text-[18px]',
}) => {
  const icon =
    modality === 'CCTV Video'
      ? 'videocam'
      : modality === 'Image'
      ? 'image'
      : modality === 'Audio'
      ? 'graphic_eq'
      : modality === 'Device Log'
      ? 'terminal'
      : 'description';
  return <span className={`material-symbols-outlined ${className}`}>{icon}</span>;
};

export const RoleBadge: React.FC<{ role: UserRole }> = ({ role }) => {
  const map: Record<UserRole, string> = {
    Administrator: 'bg-ai-violet/15 text-violet-700 dark:text-violet-300 border-ai-violet/30',
    'Primary Lead Investigator': 'bg-electric-blue/15 text-blue-700 dark:text-blue-300 border-electric-blue/30',
    Investigator: 'bg-forensic-cyan/15 text-cyan-700 dark:text-cyan-300 border-forensic-cyan/30',
    'Forensic Analyst': 'bg-status-verified/15 text-emerald-700 dark:text-emerald-300 border-status-verified/30',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border whitespace-nowrap shrink-0 ${map[role]}`}>
      {role}
    </span>
  );
};

export const UserAvatar: React.FC<{
  name: string;
  avatarUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}> = ({ name, avatarUrl, size = 'md' }) => {
  const dims =
    size === 'sm' ? 'w-7 h-7 text-[11px]' : size === 'lg' ? 'w-11 h-11 text-sm' : 'w-8 h-8 text-xs';

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        referrerPolicy="no-referrer"
        className={`${dims} rounded-full object-cover border border-slate-300 dark:border-outline-variant shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${dims} rounded-full bg-electric-blue/20 text-electric-blue dark:text-primary border border-electric-blue/30 font-bold flex items-center justify-center shrink-0`}
    >
      {getInitials(name)}
    </div>
  );
};

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidth = 'max-w-xl', children }) => {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full ${maxWidth} rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant shadow-2xl overflow-hidden flex flex-col max-h-[90vh]`}
      >
        <div className="flex items-start justify-between px-5 py-4 border-b border-slate-200 dark:border-outline-variant/60">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-on-surface">{title}</h3>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-on-surface-variant mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-surface-container-high transition-colors"
            aria-label="Close modal"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

export const ToastStack: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {toasts.map((toast) => {
        const accent =
          toast.variant === 'success'
            ? 'border-l-4 border-l-status-verified'
            : toast.variant === 'warning'
            ? 'border-l-4 border-l-status-pending'
            : toast.variant === 'error'
            ? 'border-l-4 border-l-status-critical'
            : 'border-l-4 border-l-electric-blue';
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto rounded-lg bg-white dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant shadow-xl px-4 py-3 flex items-start justify-between gap-3 ${accent}`}
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-on-surface">{toast.title}</p>
              {toast.description && (
                <p className="text-[11px] text-slate-500 dark:text-on-surface-variant mt-0.5">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0"
              aria-label="Dismiss notification"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          </div>
        );
      })}
    </div>
  );
};
