import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Header } from './components/Header';
import { BookingPage } from './pages/BookingPage';
import { CheckInOverviewPage } from './pages/CheckInOverviewPage';
import { DashboardPage } from './pages/DashboardPage';
import { EventsPage } from './pages/EventsPage';
import { ReportsPage } from './pages/ReportsPage';
import { ScannerPage } from './pages/ScannerPage';
import { StaffManagementPage } from './pages/StaffManagementPage';

export function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-warmwhite text-charcoal">
        <Header />
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/booking" element={<BookingPage />} />
          <Route path="/bookings" element={<BookingPage />} />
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
