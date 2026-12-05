import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Header } from './components/Header';
import { BookingPage } from './pages/BookingPage';
import { ScannerPage } from './pages/ScannerPage';

export function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-warmwhite text-charcoal">
        <Header />
        <Routes>
          <Route path="/" element={<Navigate to="/booking" replace />} />
          <Route path="/booking" element={<BookingPage />} />
          <Route path="/scanner" element={<ScannerPage />} />
          <Route path="*" element={<Navigate to="/booking" replace />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}

export default App;
