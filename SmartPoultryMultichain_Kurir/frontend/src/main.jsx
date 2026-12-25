import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes, Navigate } from 'react-router-dom'
import './index.css'
import './styles/toast.css'
import { Toaster } from 'react-hot-toast'
import { AuthProvider, useAuth } from './context/AuthContext'
import Login from './pages/Login.jsx'
import Register from './pages/Register.jsx'
import DashboardLayout from './pages/DashboardLayout.jsx'
import DashboardHome from './pages/DashboardHome.jsx'
import DashboardKurir from './pages/DashboardKurir.jsx'
import DashboardPengiriman from './pages/DashboardPengiriman.jsx'
import DashboardBlockchain from './pages/DashboardBlockchain.jsx'
import DashboardSettings from './pages/DashboardSettings.jsx'
import AdminLayout from './pages/AdminLayout.jsx'
import AdminPanelUser from './pages/AdminPanelUser.jsx'
import AdminPanelBlockchain from './pages/AdminPanelBlockchain.jsx'

function ProtectedRoute({ children }) {
    const { isAuthenticated, loading } = useAuth()
    if (loading) return null
    if (!isAuthenticated) return <Navigate to="/login" replace />
    return children
}

function AdminRoute({ children }) {
    const { isAuthenticated, user, loading } = useAuth()
    if (loading) return null
    if (!isAuthenticated) return <Navigate to="/login" replace />
    if (user?.role !== 'admin') return <Navigate to="/dashboard" replace />
    return children
}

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
                    <Route path="/" element={<Navigate to="/login" replace />} />
                    <Route path="/login" element={<Login />} />
                    <Route path="/register" element={<Register />} />

                    {/* User Dashboard Routes */}
                    <Route path="/dashboard" element={<ProtectedRoute><DashboardLayout /></ProtectedRoute>}>
                        <Route index element={<DashboardHome />} />
                        <Route path="kurir" element={<DashboardKurir />} />
                        <Route path="pengiriman" element={<DashboardPengiriman />} />
                        <Route path="blockchain" element={<DashboardBlockchain />} />
                        <Route path="settings" element={<DashboardSettings />} />
                    </Route>

                    {/* Admin Dashboard Routes */}
                    <Route path="/admin" element={<AdminRoute><AdminLayout /></AdminRoute>}>
                        <Route index element={<AdminPanelUser />} />
                        <Route path="blockchain" element={<AdminPanelBlockchain />} />
                        <Route path="settings" element={<DashboardSettings />} />
                    </Route>

                    {/* Catch-all: redirect unknown routes to login */}
                    <Route path="*" element={<Navigate to="/login" replace />} />
                </Routes>
            </AuthProvider>
        </BrowserRouter>
    </StrictMode>,
)
