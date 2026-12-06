import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Header } from './components/Header';
import { authService } from './services/authService';
import { BookingPage } from './pages/BookingPage';
import { CheckInOverviewPage } from './pages/CheckInOverviewPage';
import { DashboardPage } from './pages/DashboardPage';
import { EventsPage } from './pages/EventsPage';
import { LeadsPage } from './pages/LeadsPage';
import { ReportsPage } from './pages/ReportsPage';
import { ScannerPage } from './pages/ScannerPage';
import { StaffManagementPage } from './pages/StaffManagementPage';

export function App() {
  useEffect(() => {
    void authService.resolveSessionActor();
  }, []);

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-warmwhite text-charcoal">
        <Header />
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/booking" element={<BookingPage />} />
          <Route path="/bookings" element={<BookingPage />} />
          <Route path="/leads" element={<LeadsPage />} />
          <Route path="/scanner" element={<ScannerPage />} />
          <Route path="/check-in" element={<CheckInOverviewPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/staff" element={<StaffManagementPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}

export default App;
