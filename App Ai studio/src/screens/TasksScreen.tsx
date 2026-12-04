import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { CasePriority, ForensicTask, TaskStatus } from '../types/forensic';
import { Modal, PriorityBadge, StatusBadge, UserAvatar } from '../components/ForensicBadges';

export const TasksScreen: React.FC = () => {
  const {
    tasks,
    cases,
    evidence,
    users,
    selectedCaseId,
    navIntent,
    clearNavIntent,
    createTask,
    updateTaskStatus,
    navigate,
    formatTs,
  } = useApp();

  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('kanban');
  const [search, setSearch] = useState('');
  const [caseFilter, setCaseFilter] = useState('All');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [assigneeFilter, setAssigneeFilter] = useState('All');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(tasks[0]?.id || null);

  // Create Task Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [tCaseId, setTCaseId] = useState(selectedCaseId || cases[0]?.id || 'CV-2025-0842');
  const [tTitle, setTTitle] = useState('');
  const [tDesc, setTDesc] = useState('');
  const [tAssigneeId, setTAssigneeId] = useState(
    users.find((u) => u.status === 'Active')?.id || 'USR-1051',
  );
  const [tPriority, setTPriority] = useState<CasePriority>('High');
  const [tDueDate, setTDueDate] = useState('2025-10-28');
  const [tEvidenceIds, setTEvidenceIds] = useState<string[]>([]);
  const [statusNote, setStatusNote] = useState('');

  useEffect(() => {
    if (navIntent?.screen === 'tasks' && navIntent.filterCaseId) {
      setCaseFilter(navIntent.filterCaseId);
      clearNavIntent();
    }
  }, [navIntent, clearNavIntent]);

  const activeUsers = useMemo(() => users.filter((u) => u.status === 'Active'), [users]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (caseFilter !== 'All' && t.caseId !== caseFilter) return false;
      if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
      if (assigneeFilter !== 'All' && t.assigneeId !== assigneeFilter) return false;
      if (q && !t.id.toLowerCase().includes(q) && !t.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tasks, search, caseFilter, priorityFilter, assigneeFilter]);

  const selectedTask: ForensicTask | undefined =
    filtered.find((t) => t.id === selectedTaskId) || filtered[0];

  const openCreateModal = () => {
    const defaultCase = caseFilter !== 'All' ? caseFilter : selectedCaseId || cases[0]?.id || '';
    setTCaseId(defaultCase);
    setTEvidenceIds([]);
    setTTitle('');
    setTDesc('');
    setTAssigneeId(activeUsers[0]?.id || users[0]?.id || '');
    setCreateOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tTitle.trim()) return;
    const created = await createTask({
      caseId: tCaseId,
      title: tTitle.trim(),
      description: tDesc.trim(),
      assigneeId: tAssigneeId,
      priority: tPriority,
      dueDate: tDueDate,
      linkedEvidenceIds: tEvidenceIds,
    });
    setCreateOpen(false);
    setTTitle('');
    setTDesc('');
    setTEvidenceIds([]);
    setSelectedTaskId(created.id);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight">Tasks &amp; Assignments</h1>
            <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-surface-container-highest text-[10px] font-semibold uppercase tracking-wider text-slate-600 dark:text-outline">
              Future-Phase Module
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-on-surface-variant mt-0.5">
            Coordinate forensic lab queues, AFIS comparisons, and evidence verification tasks.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-surface-container p-0.5 border border-slate-200 dark:border-outline-variant">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                viewMode === 'kanban'
                  ? 'bg-electric-blue text-white'
                  : 'text-slate-600 dark:text-on-surface-variant'
              }`}
            >
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                viewMode === 'table'
                  ? 'bg-electric-blue text-white'
                  : 'text-slate-600 dark:text-on-surface-variant'
              }`}
            >
              Table
            </button>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-3.5 py-2 rounded-lg bg-electric-blue hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[16px]">add_task</span>
            Create Task
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-3.5 flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search tasks..."
          className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs min-w-[200px]"
        />
        <select
          value={caseFilter}
          onChange={(e) => setCaseFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
        >
          <option value="All">All Cases</option>
          {cases.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id}
            </option>
          ))}
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
        >
          <option value="All">All Priorities</option>
          <option value="Critical">Critical</option>
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </select>
        <select
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
        >
          <option value="All">All Assignees</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </div>

      {/* Main Split: Kanban/Table + Task Details Drawer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8">
          {viewMode === 'kanban' ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(['Pending', 'In Progress', 'Completed'] as TaskStatus[]).map((col) => {
                const colTasks = filtered.filter((t) => t.status === col);
                return (
                  <div
                    key={col}
                    className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-3 space-y-3"
                  >
                    <div className="flex items-center justify-between px-1">
                      <span className="text-xs font-bold">{col}</span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-surface-container-high text-[11px] font-mono tabular-nums">
                        {colTasks.length}
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {colTasks.map((t) => {
                        const assignee = users.find((u) => u.id === t.assigneeId);
                        const active = selectedTask?.id === t.id;
                        return (
                          <div
                            key={t.id}
                            onClick={() => setSelectedTaskId(t.id)}
                            className={`p-3 rounded-lg border cursor-pointer transition-colors space-y-2 ${
                              active
                                ? 'bg-electric-blue/10 border-electric-blue'
                                : 'bg-slate-50 dark:bg-surface-container-high border-slate-200 dark:border-outline-variant/50 hover:border-electric-blue/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[10px] font-bold text-electric-blue">
                                {t.id} · {t.caseId}
                              </span>
                              <PriorityBadge priority={t.priority} />
                            </div>
                            <div className="text-xs font-bold leading-snug">{t.title}</div>
                            <div className="flex items-center justify-between pt-1">
                              {assignee && (
                                <div className="flex items-center gap-1.5">
                                  <UserAvatar
                                    name={assignee.name}
                                    avatarUrl={assignee.avatarUrl}
                                    size="sm"
                                  />
                                  <span className="text-[11px] text-slate-500 dark:text-outline truncate max-w-[100px]">
                                    {assignee.name}
                                  </span>
                                </div>
                              )}
                              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                Due {t.dueDate}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-surface-container-low text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Task</th>
                      <th className="px-4 py-2.5">Case</th>
                      <th className="px-4 py-2.5">Assignee</th>
                      <th className="px-4 py-2.5">Priority</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-outline-variant/30">
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                          No investigative tasks match the active filters.
                        </td>
                      </tr>
                    ) : (
                      filtered.map((t) => {
                        const assignee = users.find((u) => u.id === t.assigneeId);
                        return (
                          <tr
                            key={t.id}
                            onClick={() => setSelectedTaskId(t.id)}
                            className={`cursor-pointer ${
                              selectedTask?.id === t.id
                                ? 'bg-electric-blue/10'
                                : 'hover:bg-slate-50 dark:hover:bg-surface-container-high'
                            }`}
                          >
                            <td className="px-4 py-3">
                              <div className="font-bold">{t.title}</div>
                              <div className="font-mono text-[11px] text-electric-blue">{t.id}</div>
                            </td>
                            <td className="px-4 py-3 font-mono">{t.caseId}</td>
                            <td className="px-4 py-3">{assignee?.name || t.assigneeId}</td>
                            <td className="px-4 py-3">
                              <PriorityBadge priority={t.priority} />
                            </td>
                            <td className="px-4 py-3">
                              <StatusBadge status={t.status} />
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">{t.dueDate}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Right Task Details Panel */}
        <div className="xl:col-span-4 rounded-xl bg-white dark:bg-surface-container border border-slate-200 dark:border-outline-variant/60 p-5 space-y-4 sticky top-20">
          {!selectedTask ? (
            <p className="text-xs text-slate-500">Select a task to view details.</p>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-electric-blue">{selectedTask.id}</span>
                  <button
                    type="button"
                    onClick={() =>
                      navigate('case-workspace', { caseId: selectedTask.caseId, subTab: 'Tasks' })
                    }
                    className="font-mono text-[11px] text-forensic-cyan hover:underline"
                  >
                    {selectedTask.caseId}
                  </button>
                </div>
                <PriorityBadge priority={selectedTask.priority} />
              </div>
              <div>
                <h2 className="text-sm font-bold">{selectedTask.title}</h2>
                <p className="text-slate-600 dark:text-on-surface-variant mt-1">
                  {selectedTask.description}
                </p>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-outline-variant/40">
                <label className="block text-[11px] font-semibold">Update Task Status</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['Pending', 'In Progress', 'Completed'] as TaskStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        void updateTaskStatus(selectedTask.id, st, statusNote);
                        setStatusNote('');
                      }}
                      className={`py-1.5 rounded-lg text-[11px] font-semibold border ${
                        selectedTask.status === st
                          ? 'bg-electric-blue text-white border-electric-blue'
                          : 'bg-slate-50 dark:bg-surface-container-high border-slate-200 dark:border-outline-variant'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  placeholder="Optional activity note on status change..."
                  className="w-full px-2.5 py-1.5 rounded bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-[11px]"
                />
              </div>

              {selectedTask.linkedEvidenceIds.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold">Linked Exhibits</div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedTask.linkedEvidenceIds.map((evId) => (
                      <button
                        key={evId}
                        type="button"
                        onClick={() =>
                          navigate('evidence-analysis', {
                            caseId: selectedTask.caseId,
                            evidenceId: evId,
                          })
                        }
                        className="px-2.5 py-1 rounded bg-forensic-cyan/15 text-cyan-700 dark:text-cyan-300 font-mono text-[11px] hover:bg-forensic-cyan/25"
                      >
                        {evId}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-outline-variant/40">
                <div className="text-[11px] font-semibold">Activity Log</div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {selectedTask.history.map((h, i) => (
                    <div key={i} className="text-[11px] border-l-2 border-electric-blue/50 pl-2.5">
                      <div className="font-semibold">{h.actor}</div>
                      <div className="text-slate-600 dark:text-on-surface-variant">{h.note}</div>
                      <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {formatTs(h.timestamp)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Create Task Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Investigative Task"
      >
        <form onSubmit={handleCreate} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold mb-1">Task Title</label>
            <input
              type="text"
              required
              value={tTitle}
              onChange={(e) => setTTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Case</label>
              <select
                value={tCaseId}
                onChange={(e) => {
                  setTCaseId(e.target.value);
                  setTEvidenceIds([]);
                }}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.id}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Assignee</label>
              <select
                value={tAssigneeId}
                onChange={(e) => setTAssigneeId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              >
                {activeUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Priority</label>
              <select
                value={tPriority}
                onChange={(e) => setTPriority(e.target.value as CasePriority)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
              >
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Due Date</label>
              <input
                type="date"
                value={tDueDate}
                onChange={(e) => setTDueDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Link Evidence Exhibits</label>
            <div className="flex flex-wrap gap-2">
              {evidence
                .filter((e) => e.caseId === tCaseId)
                .map((ev) => (
                  <label
                    key={ev.id}
                    className="flex items-center gap-1.5 px-2 py-1 rounded bg-slate-100 dark:bg-surface-container-high text-[11px] font-mono cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={tEvidenceIds.includes(ev.id)}
                      onChange={(e) =>
                        setTEvidenceIds((prev) =>
                          e.target.checked
                            ? [...prev, ev.id]
                            : prev.filter((x) => x !== ev.id),
                        )
                      }
                    />
                    {ev.id}
                  </label>
                ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Instructions</label>
            <textarea
              rows={3}
              value={tDesc}
              onChange={(e) => setTDesc(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-surface-container-high border border-slate-200 dark:border-outline-variant text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-outline-variant text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-electric-blue text-white text-xs font-semibold hover:bg-blue-700"
            >
              Create Task
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
