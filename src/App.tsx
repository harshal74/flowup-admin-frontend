import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RestaurantProvider } from './context/RestaurantContext';
import { NotificationProvider } from './context/NotificationContext';
import { Toaster } from 'react-hot-toast';
import { Layout } from './components/layout/Layout';
import { LoginPage } from './components/layout/LoginPage';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { DashboardPage } from './pages/DashboardPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { MenuPage } from './pages/MenuPage';
import { OrdersPage } from './pages/OrdersPage';
import { CustomersPage } from './pages/CustomersPage';
import { SettingsPage } from './pages/SettingsPage';
import BillingPage from './pages/BillingPage';
import TablesPage from './pages/TablesPage';
import StaffOrderPage from './pages/StaffOrderPage';
import StaffPage from './pages/StaffPage';
import QRCodesPage from './pages/QRCodesPage';
import ProfilePage from './pages/ProfilePage';
import DeliveryEnquiriesPage from './pages/DeliveryEnquiriesPage';
import { InventoryPage } from './pages/InventoryPage';
import LoyaltyPage from './pages/LoyaltyPage';
import { FinancialsPage } from './pages/FinancialsPage';
import BillHistoryPage from './pages/BillHistoryPage';
import FeedbackPage from './pages/FeedbackPage';
import { SupportPage } from './pages/SupportPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { WastagePage } from './pages/WastagePage';
import { ExpensesPage } from './pages/ExpensesPage';
import { ReportsPage } from './pages/ReportsPage';
import { CostReviewPage } from './pages/CostReviewPage';
import { CancellationsPage } from './pages/CancellationsPage';

function AppRoutes() {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-secondary-50 dark:bg-secondary-900">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent" />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
      <Route element={
        <ProtectedRoute>
          <RestaurantProvider>
            <NotificationProvider>
              <Layout />
            </NotificationProvider>
          </RestaurantProvider>
        </ProtectedRoute>
      }>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/categories" element={<CategoriesPage />} />
        <Route path="/menu" element={<MenuPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/financials" element={<FinancialsPage />} />
        <Route path="/suppliers" element={<SuppliersPage />} />
        <Route path="/purchases" element={<PurchasesPage />} />
        <Route path="/wastage" element={<WastagePage />} />
        <Route path="/expenses" element={<ExpensesPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/cost-review" element={<CostReviewPage />} />
        <Route path="/cancellations" element={<CancellationsPage />} />
        <Route path="/customers" element={<CustomersPage />} />
        <Route path="/billing"    element={<BillingPage />} />
        <Route path="/bill-history" element={<BillHistoryPage />} />
        <Route path="/reviews"      element={<FeedbackPage />} />
        <Route path="/loyalty"      element={<LoyaltyPage />} />
        <Route path="/tables"       element={<TablesPage />} />
        <Route path="/tables/:tableNumber/order" element={<StaffOrderPage />} />
        <Route path="/staff"      element={<StaffPage />} />
        <Route path="/qr-codes"   element={<QRCodesPage />} />
        <Route path="/settings"   element={<SettingsPage />} />
        <Route path="/profile"    element={<ProfilePage />} />
        <Route path="/delivery-enquiries" element={<DeliveryEnquiriesPage />} />
        <Route path="/support"            element={<SupportPage />} />
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <AppRoutes />
          <Toaster position="top-right" toastOptions={{
            duration: 3000,
            style: { background: '#fff', color: '#111', borderRadius: '12px', padding: '16px', boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1)' },
            success: { iconTheme: { primary: '#10B981', secondary: '#fff' } },
            error: { iconTheme: { primary: '#EF4444', secondary: '#fff' } },
          }} />
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}

export default App;
