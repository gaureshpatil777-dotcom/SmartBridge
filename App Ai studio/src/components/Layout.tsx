import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { ScreenId, UserRole } from '../types/forensic';
import { RoleBadge, ToastStack, UserAvatar } from './ForensicBadges';

interface NavItem {
  id: ScreenId;
  label: string;
  icon: string;
  adminOnly?: boolean;
  badge?: string;
}

const ROLES: UserRole[] = [
  'Administrator',
  'Primary Lead Investigator',
  'Investigator',
  'Forensic Analyst',
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activeScreen,
    navigate,
    sidebarCollapsed,
    setSidebarCollapsed,
    theme,
    toggleTheme,
    activeRole,
    switchRole,
    currentUser,
    globalSearch,
    setGlobalSearch,
    cases,
    evidence,
    observations,
    reports,
    tasks,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    approvals,
    settings,
    formatTs,
  } = useApp();

  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const notifMenuRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (notifMenuRef.current && !notifMenuRef.current.contains(e.target as Node)) {
        setShowNotifMenu(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setShowProfileMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNotifMenu(false);
        setShowProfileMenu(false);
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const pendingApprovalCount = approvals.filter((a) => a.status === 'Pending').length;
  const unreadCount = notifications.filter((n) => !n.read).length;

  const coreNav: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
    { id: 'cases', label: 'Case Management', icon: 'folder_managed' },
    { id: 'case-workspace', label: 'Case Workspace', icon: 'work' },
    { id: 'evidence', label: 'Evidence Library', icon: 'perm_media' },
    { id: 'evidence-analysis', label: 'AI Analysis Studio', icon: 'biotech' },
    { id: 'timeline', label: 'Timeline', icon: 'timeline' },
    { id: 'tasks', label: 'Tasks', icon: 'task_alt', badge: 'Future' },
    { id: 'reports', label: 'Reports', icon: 'summarize' },
  ];

  const adminNav: NavItem[] = [
    {
      id: 'users',
      label: 'User Management',
      icon: 'manage_accounts',
      adminOnly: true,
      badge: pendingApprovalCount > 0 ? String(pendingApprovalCount) : undefined,
    },
    { id: 'settings', label: 'System Settings', icon: 'tune', adminOnly: true },
  ];

  const searchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) {
      return {
        matchedCases: [],
        matchedEvidence: [],
        matchedObservations: [],
        matchedReports: [],
        matchedTasks: [],
      };
    }
    return {
      matchedCases: cases
        .filter((c) => c.id.toLowerCase().includes(q) || c.title.toLowerCase().includes(q))
        .slice(0, 3),
      matchedEvidence: evidence
        .filter(
          (e) =>
            e.id.toLowerCase().includes(q) ||
            e.fileName.toLowerCase().includes(q) ||
            e.sha256.toLowerCase().includes(q),
        )
        .slice(0, 4),
      matchedObservations: observations
        .filter((o) => o.id.toLowerCase().includes(q) || o.label.toLowerCase().includes(q))
        .slice(0, 3),
      matchedReports: reports
        .filter((r) => r.id.toLowerCase().includes(q) || r.title.toLowerCase().includes(q))
        .slice(0, 2),
      matchedTasks: tasks
        .filter((t) => t.id.toLowerCase().includes(q) || t.title.toLowerCase().includes(q))
        .slice(0, 3),
    };
  }, [globalSearch, cases, evidence, observations, reports, tasks]);

  const hasSearchHits =
    searchResults.matchedCases.length > 0 ||
    searchResults.matchedEvidence.length > 0 ||
    searchResults.matchedObservations.length > 0 ||
    searchResults.matchedReports.length > 0 ||
    searchResults.matchedTasks.length > 0;

  return (
    <div className="min-h-screen flex forensic-canvas text-slate-900 dark:text-on-surface transition-colors">
      {/* Persistent Left Navigation Sidebar */}
      <aside
        className={`no-print sticky top-0 h-screen shrink-0 bg-white/95 dark:bg-surface-container-low/95 border-r border-slate-200 dark:border-outline-variant/40 flex flex-col transition-all duration-200 z-30 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-64'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-outline-variant/40">
          <button
            type="button"
            onClick={() => navigate('dashboard')}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <div className="w-8 h-8 rounded-lg bg-electric-blue flex items-center justify-center text-white shadow-sm shrink-0">
              <span className="material-symbols-outlined text-[20px]">shield_lock</span>
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate">
                  {settings.platformName || 'CrimeVision'}
                </div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-forensic-cyan truncate">
                  {settings.agencyIdentifier}
                </div>
              </div>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-surface-container-high transition-colors"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <span className="material-symbols-outlined text-[18px]">
              {sidebarCollapsed ? 'dock_to_left' : 'dock_to_right'}
            </span>
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto py-4 px-2.5 space-y-6">
          <div>
            {!sidebarCollapsed && (
              <div className="px-2.5 mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-outline">
                Investigation Suite
              </div>
            )}
            <div className="space-y-1">
              {coreNav.map((item) => {
                const active = activeScreen === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors border-l-2 ${
                      active
                        ? 'bg-electric-blue/10 dark:bg-electric-blue/15 text-electric-blue dark:text-white border-l-electric-blue'
                        : 'border-l-transparent text-slate-600 dark:text-on-surface-variant hover:bg-slate-100 dark:hover:bg-surface-container-high hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`material-symbols-outlined text-[19px] shrink-0 ${
                          active ? 'text-electric-blue dark:text-forensic-cyan' : ''
                        }`}
                      >
                        {item.icon}
                      </span>
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!sidebarCollapsed && item.badge && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-surface-container-highest text-slate-600 dark:text-outline font-medium whitespace-nowrap shrink-0">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {activeRole === 'Administrator' && (
            <div>
              {!sidebarCollapsed && (
                <div className="px-2.5 mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-outline">
                  Administration
                </div>
              )}
              <div className="space-y-1">
                {adminNav.map((item) => {
                  const active = activeScreen === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.id)}
                      title={sidebarCollapsed ? item.label : undefined}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors border-l-2 ${
                        active
                          ? 'bg-ai-violet/10 dark:bg-ai-violet/20 text-ai-violet dark:text-white border-l-ai-violet'
                          : 'border-l-transparent text-slate-600 dark:text-on-surface-variant hover:bg-slate-100 dark:hover:bg-surface-container-high hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="material-symbols-outlined text-[19px] shrink-0">{item.icon}</span>
                        {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                      </span>
                      {!sidebarCollapsed && item.badge && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-status-pending/20 text-amber-700 dark:text-amber-300 font-bold tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </nav>

        {/* Bottom Active Role Indicator */}
        <div className="p-3 border-t border-slate-200 dark:border-outline-variant/40">
          {!sidebarCollapsed ? (
            <div className="rounded-lg bg-slate-100 dark:bg-surface-container p-2.5 border border-slate-200 dark:border-outline-variant/40">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-outline mb-1">
                Active Clearance
              </div>
              <RoleBadge role={activeRole} />
            </div>
          ) : (
            <div className="flex justify-center" title={activeRole}>
              <span className="material-symbols-outlined text-[20px] text-electric-blue dark:text-forensic-cyan">
                verified_user
              </span>
            </div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Utility Navigation Bar */}
        <header className="no-print sticky top-0 h-16 z-20 bg-white/85 dark:bg-surface-container-low/85 backdrop-blur-md border-b border-slate-200 dark:border-outline-variant/40 px-4 lg:px-6 flex items-center justify-between gap-4">
          {/* Global Search */}
          <div className="relative flex-1 max-w-md">
            <span className="material-symbols-outlined text-[18px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              placeholder="Search cases, exhibit IDs, SHA-256 hashes, observations, tasks..."
              className="w-full pl-9 pr-4 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 text-xs text-slate-900 dark:text-on-surface placeholder:text-slate-400 focus:outline-none focus:border-electric-blue"
            />
            {searchFocused && globalSearch.trim().length > 0 && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="absolute left-0 right-0 mt-1.5 rounded-xl bg-white dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant shadow-2xl p-2 z-50 space-y-2 max-h-96 overflow-y-auto"
              >
                {!hasSearchHits ? (
                  <p className="text-xs text-slate-500 dark:text-on-surface-variant p-2">
                    No matching records for &ldquo;{globalSearch}&rdquo;.
                  </p>
                ) : (
                  <>
                    {searchResults.matchedCases.length > 0 && (
                      <div>
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase text-slate-400">
                          Cases
                        </div>
                        {searchResults.matchedCases.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setGlobalSearch('');
                              setSearchFocused(false);
                              navigate('case-workspace', { caseId: c.id, subTab: 'Overview' });
                            }}
                            className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-surface-container text-xs flex items-center justify-between gap-2"
                          >
                            <span className="font-medium truncate">{c.title}</span>
                            <span className="font-mono text-[11px] text-electric-blue shrink-0">{c.id}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.matchedEvidence.length > 0 && (
                      <div>
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase text-slate-400">
                          Evidence Exhibits
                        </div>
                        {searchResults.matchedEvidence.map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => {
                              setGlobalSearch('');
                              setSearchFocused(false);
                              navigate('evidence-analysis', { caseId: ev.caseId, evidenceId: ev.id });
                            }}
                            className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-surface-container text-xs flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{ev.fileName}</span>
                            <span className="font-mono text-[11px] text-forensic-cyan shrink-0">{ev.id}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.matchedObservations.length > 0 && (
                      <div>
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase text-slate-400">
                          AI Observations
                        </div>
                        {searchResults.matchedObservations.map((obs) => (
                          <button
                            key={obs.id}
                            type="button"
                            onClick={() => {
                              setGlobalSearch('');
                              setSearchFocused(false);
                              navigate('evidence-analysis', {
                                caseId: obs.caseId,
                                evidenceId: obs.evidenceId,
                              });
                            }}
                            className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-surface-container text-xs flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{obs.label}</span>
                            <span className="font-mono text-[11px] text-ai-violet shrink-0">{obs.id}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.matchedReports.length > 0 && (
                      <div>
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase text-slate-400">
                          Reports
                        </div>
                        {searchResults.matchedReports.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => {
                              setGlobalSearch('');
                              setSearchFocused(false);
                              navigate('reports', { caseId: r.caseId, reportId: r.id });
                            }}
                            className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-surface-container text-xs flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{r.title}</span>
                            <span className="font-mono text-[11px] text-emerald-400 shrink-0">{r.id}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.matchedTasks.length > 0 && (
                      <div>
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase text-slate-400">
                          Tasks
                        </div>
                        {searchResults.matchedTasks.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setGlobalSearch('');
                              setSearchFocused(false);
                              navigate('tasks', { caseId: t.caseId, filterCaseId: t.caseId });
                            }}
                            className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-surface-container text-xs flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{t.title}</span>
                            <span className="font-mono text-[11px] text-slate-400 shrink-0">{t.id}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Right Action Cluster */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Role Switcher Dropdown */}
            <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60">
              <span className="text-[11px] text-slate-500 dark:text-outline whitespace-nowrap">Role:</span>
              <select
                value={activeRole}
                onChange={(e) => switchRole(e.target.value as UserRole)}
                aria-label="Switch active forensic role"
                className="bg-transparent text-xs font-semibold text-slate-800 dark:text-on-surface focus:outline-none cursor-pointer"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r} className="bg-white dark:bg-surface-container">
                    {r}
                  </option>
                ))}
              </select>
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg text-slate-600 dark:text-on-surface-variant hover:bg-slate-100 dark:hover:bg-surface-container-high border border-transparent hover:border-slate-200 dark:hover:border-outline-variant/50 transition-colors"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              aria-label="Toggle theme"
            >
              <span className="material-symbols-outlined text-[20px]">
                {theme === 'dark' ? 'light_mode' : 'dark_mode'}
              </span>
            </button>

            {/* Notifications Popover */}
            <div ref={notifMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowNotifMenu((v) => !v);
                  setShowProfileMenu(false);
                }}
                className="relative p-2 rounded-lg text-slate-600 dark:text-on-surface-variant hover:bg-slate-100 dark:hover:bg-surface-container-high border border-transparent hover:border-slate-200 dark:hover:border-outline-variant/50 transition-colors"
                aria-label="Open notifications"
              >
                <span className="material-symbols-outlined text-[20px]">notifications</span>
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-status-critical text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
              {showNotifMenu && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant shadow-2xl overflow-hidden z-50">
                  <div className="px-4 py-2.5 border-b border-slate-200 dark:border-outline-variant/60 flex items-center justify-between">
                    <span className="text-xs font-bold">Alerts & Queues</span>
                    <button
                      type="button"
                      onClick={() => void markAllNotificationsRead()}
                      className="text-[11px] font-medium text-electric-blue hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-outline-variant/30">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          void markNotificationRead(n.id);
                          setShowNotifMenu(false);
                          if (n.targetScreen) {
                            navigate(n.targetScreen, {
                              caseId: n.targetCaseId,
                              evidenceId: n.targetEvidenceId,
                            });
                          }
                        }}
                        className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-surface-container-high transition-colors ${
                          !n.read ? 'bg-electric-blue/5 dark:bg-electric-blue/10' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold truncate">{n.title}</span>
                          {!n.read && <span className="w-2 h-2 rounded-full bg-electric-blue shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-on-surface-variant mt-0.5">
                          {n.message}
                        </p>
                        <p className="text-[10px] font-mono text-slate-400 mt-1 tabular-nums">
                          {formatTs(n.timestamp)}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Popover */}
            <div ref={profileMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowProfileMenu((v) => !v);
                  setShowNotifMenu(false);
                }}
                className="flex items-center gap-2.5 pl-1.5 pr-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-surface-container-high transition-colors"
              >
                <UserAvatar name={currentUser.name} avatarUrl={currentUser.avatarUrl} size="sm" />
                <div className="hidden sm:block text-left">
                  <div className="text-xs font-semibold leading-tight">{currentUser.name}</div>
                  <div className="text-[10px] text-slate-500 dark:text-outline leading-tight">
                    {currentUser.badgeNumber}
                  </div>
                </div>
                <span className="material-symbols-outlined text-[16px] text-slate-400">expand_more</span>
              </button>
              {showProfileMenu && (
                <div className="absolute right-0 mt-2 w-64 rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant shadow-2xl p-3 z-50 space-y-3">
                  <div className="pb-2 border-b border-slate-200 dark:border-outline-variant/60">
                    <div className="text-xs font-bold">{currentUser.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-on-surface-variant">
                      {currentUser.email}
                    </div>
                    <div className="mt-1.5">
                      <RoleBadge role={activeRole} />
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Switch Active Role
                    </div>
                    <div className="space-y-1">
                      {ROLES.map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            switchRole(r);
                            setShowProfileMenu(false);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between ${
                            activeRole === r
                              ? 'bg-electric-blue/15 text-electric-blue dark:text-white font-semibold'
                              : 'hover:bg-slate-100 dark:hover:bg-surface-container-high text-slate-600 dark:text-on-surface-variant'
                          }`}
                        >
                          <span>{r}</span>
                          {activeRole === r && (
                            <span className="material-symbols-outlined text-[15px]">check</span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>

      <ToastStack />
    </div>
  );
};
