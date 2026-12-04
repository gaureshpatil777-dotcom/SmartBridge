/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { DashboardScreen } from './screens/DashboardScreen';
import { CaseManagementScreen } from './screens/CaseManagementScreen';
import { CaseWorkspaceScreen } from './screens/CaseWorkspaceScreen';
import { EvidenceLibraryScreen } from './screens/EvidenceLibraryScreen';
import { EvidenceAnalysisScreen } from './screens/EvidenceAnalysisScreen';
import { TimelineScreen } from './screens/TimelineScreen';
import { TasksScreen } from './screens/TasksScreen';
import { ReportsScreen } from './screens/ReportsScreen';
import { UserManagementScreen } from './screens/UserManagementScreen';
import { SystemSettingsScreen } from './screens/SystemSettingsScreen';

const ScreenRouter: React.FC = () => {
  const { ready, activeScreen } = useApp();

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-on-surface text-xs font-mono">
        Initializing CrimeVision Encrypted Vault...
      </div>
    );
  }

  return (
    <Layout>
      {activeScreen === 'dashboard' && <DashboardScreen />}
      {activeScreen === 'cases' && <CaseManagementScreen />}
      {activeScreen === 'case-workspace' && <CaseWorkspaceScreen />}
      {activeScreen === 'evidence' && <EvidenceLibraryScreen />}
      {activeScreen === 'evidence-analysis' && <EvidenceAnalysisScreen />}
      {activeScreen === 'timeline' && <TimelineScreen />}
      {activeScreen === 'tasks' && <TasksScreen />}
      {activeScreen === 'reports' && <ReportsScreen />}
      {activeScreen === 'users' && <UserManagementScreen />}
      {activeScreen === 'settings' && <SystemSettingsScreen />}
    </Layout>
  );
};

export default function App() {
  return (
    <AppProvider>
      <ScreenRouter />
    </AppProvider>
  );
}
