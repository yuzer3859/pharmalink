import { Routes, Route, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import Layout from './components/Layout'
import Home from './pages/Home'
import Medicines from './pages/Medicines'
import SearchPage from './pages/Search'
import Prescriptions from './pages/Prescriptions'
import MedicineDetail from './pages/MedicineDetail'
import Doctors from './pages/Doctors'
import Diagnostics from './pages/Diagnostics'
import Care from './pages/Care'
import ProviderDetail from './pages/ProviderDetail'
import DoctorDetail from './pages/DoctorDetail'
import Appointments from './pages/Appointments'
import LabBook from './pages/LabBook'
import LabTests from './pages/LabTests'
import LabTestDetail from './pages/LabTestDetail'
import Consultation from './pages/Consultation'
import HealthRecords from './pages/HealthRecords'
import Orders from './pages/Orders'
import OrderDetail from './pages/OrderDetail'
import Checkout from './pages/Checkout'
import RxRequests, { RxRequestDetail, SendRxRequest } from './pages/RxRequests'
import DesignSystem from './pages/DesignSystem'
import Register from './pages/auth/Register'
import VerifyEmail from './pages/auth/VerifyEmail'
import Login from './pages/auth/Login'
import ForgotPassword from './pages/auth/ForgotPassword'
import ResetPassword from './pages/auth/ResetPassword'
import Account from './pages/auth/Account'
import { RequireCustomer } from './auth/AuthContext'
import { useLanguage } from './auth/strings'

function Page({ children }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  )
}

export default function App() {
  const location = useLocation()
  // Work 143: the pages draw again (without losing their state) when the language changes.
  useLanguage()
  return (
    <Layout>
      <AnimatePresence mode="wait">
        <Routes location={location} key={location.pathname}>
          <Route path="/" element={<Page><Home /></Page>} />
          <Route path="/search" element={<Page><SearchPage /></Page>} />
          <Route path="/medicines" element={<Page><Medicines /></Page>} />
          <Route path="/medicines/:id" element={<Page><MedicineDetail /></Page>} />
          <Route path="/doctors" element={<Page><Doctors /></Page>} />
          <Route path="/doctors/:id" element={<Page><DoctorDetail /></Page>} />
          <Route path="/appointments" element={<Page><RequireCustomer><Appointments /></RequireCustomer></Page>} />
          <Route path="/diagnostics" element={<Page><Diagnostics /></Page>} />
          <Route path="/care" element={<Page><Care /></Page>} />
          <Route path="/care/:id" element={<Page><ProviderDetail /></Page>} />
          <Route path="/care/:id/book" element={<Page><LabBook /></Page>} />
          <Route path="/lab-tests" element={<Page><RequireCustomer><LabTests /></RequireCustomer></Page>} />
          <Route path="/lab-tests/:id" element={<Page><RequireCustomer><LabTestDetail /></RequireCustomer></Page>} />
          <Route path="/consultations/:appointmentId" element={<Page><RequireCustomer><Consultation /></RequireCustomer></Page>} />
          <Route path="/records" element={<Page><RequireCustomer><HealthRecords /></RequireCustomer></Page>} />
          <Route path="/orders" element={<Page><RequireCustomer><Orders /></RequireCustomer></Page>} />
          <Route path="/orders/:id" element={<Page><RequireCustomer><OrderDetail /></RequireCustomer></Page>} />
          {/* Work 102: the old tracking prototype's address now opens the real orders. */}
          <Route path="/tracking" element={<Page><RequireCustomer><Orders /></RequireCustomer></Page>} />
          <Route path="/checkout" element={<Page><RequireCustomer><Checkout /></RequireCustomer></Page>} />
          <Route path="/prescriptions" element={<Page><RequireCustomer><Prescriptions /></RequireCustomer></Page>} />
          {/* Work 138: prescription requests offered to nearby pharmacies. */}
          <Route path="/requests" element={<Page><RequireCustomer><RxRequests /></RequireCustomer></Page>} />
          <Route path="/requests/new" element={<Page><RequireCustomer><SendRxRequest /></RequireCustomer></Page>} />
          <Route path="/requests/:id" element={<Page><RequireCustomer><RxRequestDetail /></RequireCustomer></Page>} />
          <Route path="/design-system" element={<Page><DesignSystem /></Page>} />
          <Route path="/register" element={<Page><Register /></Page>} />
          <Route path="/verify-email" element={<Page><VerifyEmail /></Page>} />
          <Route path="/login" element={<Page><Login /></Page>} />
          <Route path="/forgot-password" element={<Page><ForgotPassword /></Page>} />
          <Route path="/reset-password" element={<Page><ResetPassword /></Page>} />
          <Route path="/account" element={<Page><RequireCustomer><Account /></RequireCustomer></Page>} />
        </Routes>
      </AnimatePresence>
    </Layout>
  )
}
