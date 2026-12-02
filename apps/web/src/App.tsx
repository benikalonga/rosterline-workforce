import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout, type NavItem } from './components/Layout';
import { LeavePage } from './pages/LeavePage';
import { MyShifts } from './pages/MyShifts';
import { Settings } from './pages/Settings';
import { Swaps } from './pages/Swaps';
import { SyncIssues } from './pages/SyncIssues';
import { WeekBoard } from './pages/WeekBoard';

const NAV: NavItem[] = [
  { to: '/', label: 'Week board' },
  { to: '/me', label: 'My shifts' },
  { to: '/swaps', label: 'Swaps' },
  { to: '/leave', label: 'Leave' },
  { to: '/sync', label: 'Sync' },
  { to: '/settings', label: 'Settings' },
];

export function App() {
  return (
    <Layout title="Rosterline" nav={NAV}>
      <Routes>
        <Route path="/" element={<WeekBoard />} />
        <Route path="/me" element={<MyShifts />} />
        <Route path="/swaps" element={<Swaps />} />
        <Route path="/leave" element={<LeavePage />} />
        <Route path="/sync" element={<SyncIssues />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
