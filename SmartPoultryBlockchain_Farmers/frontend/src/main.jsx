import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import './styles/toast.css'
import { Toaster } from 'react-hot-toast'
import { AuthProvider } from './context/AuthContext'
import { ProtectedRoute, AdminRoute } from './components/RouteGuards.jsx'
import App from './App.jsx'
import Login from './pages/Login.jsx'
import Register from './pages/Register.jsx'
import DashboardLayout from './pages/DashboardLayout.jsx'
import DashboardHome from './pages/DashboardHome.jsx'
import DashboardSupplier from './pages/DashboardSupplier.jsx'
import DashboardOrder from './pages/DashboardOrder.jsx'
import DashboardNotaPenerimaan from './pages/DashboardNotaPenerimaan.jsx'
import DashboardWarehouse from './pages/DashboardWarehouse.jsx'
import DashboardPerlengkapan from './pages/DashboardPerlengkapan.jsx'
import DashboardDoc from './pages/DashboardDoc.jsx'
import DashboardKandang from './pages/DashboardKandang.jsx'
import DashboardPanenPengiriman from './pages/DashboardPanenPengiriman.jsx'
import DashboardStaff from './pages/DashboardStaff.jsx'
import DashboardBlockchain from './pages/DashboardBlockchain.jsx'
import DashboardSettings from './pages/DashboardSettings.jsx'
import AdminLayout from './pages/AdminLayout.jsx'
import AdminPanelUser from './pages/AdminPanelUser.jsx'
import AdminPanelBlockchain from './pages/AdminPanelBlockchain.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Toaster
      position="top-right"
      gutter={10}
      containerStyle={{
        top: 20,
        right: 20,
      }}
      toastOptions={{
        duration: 4000,
        style: {
          background: '#ffffff',
          borderRadius: '10px',
          padding: '12px 16px',
          boxShadow: '0 4px 14px rgba(15, 23, 42, 0.08)',
          border: '1px solid #e2e8f0',
          fontSize: '0.9rem',
          fontWeight: 500,
          color: '#0f172a',
          maxWidth: '400px',
        },
        success: {
          duration: 3000,
          iconTheme: {
            primary: '#15803d',
            secondary: '#ffffff',
          },
          style: {
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            color: '#14532d',
          },
        },
        error: {
          duration: 5000,
          iconTheme: {
            primary: '#b91c1c',
            secondary: '#ffffff',
          },
          style: {
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#7f1d1d',
          },
        },
        loading: {
          iconTheme: {
            primary: '#1e293b',
            secondary: '#e2e8f0',
          },
        },
      }}
    />
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<App />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />

          {/* User Dashboard Routes */}
          <Route path="/dashboard" element={<ProtectedRoute><DashboardLayout /></ProtectedRoute>}>
            <Route index element={<DashboardHome />} />
            <Route path="supplier" element={<DashboardSupplier />} />
            <Route path="order" element={<DashboardOrder />} />
            <Route path="nota-penerimaan" element={<DashboardNotaPenerimaan />} />
            <Route path="warehouse" element={<DashboardWarehouse />} />
            <Route path="warehouse/:warehouseId/perlengkapan" element={<DashboardPerlengkapan />} />
            <Route path="perlengkapan" element={<DashboardPerlengkapan />} />
            <Route path="doc" element={<DashboardDoc />} />
            <Route path="kandang" element={<DashboardKandang />} />
            <Route path="panen" element={<DashboardPanenPengiriman />} />
            <Route path="staff" element={<DashboardStaff />} />
            <Route path="blockchain" element={<DashboardBlockchain />} />
            <Route path="settings" element={<DashboardSettings />} />
          </Route>

          {/* Admin Dashboard Routes */}
          <Route path="/admin" element={<AdminRoute><AdminLayout /></AdminRoute>}>
            <Route index element={<AdminPanelUser />} />
            <Route path="blockchain" element={<AdminPanelBlockchain />} />
            <Route path="settings" element={<DashboardSettings />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)
