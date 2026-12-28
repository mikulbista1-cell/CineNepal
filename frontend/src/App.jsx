import { lazy, Suspense } from 'react'
import { Routes, Route } from 'react-router-dom'
import Navbar from './components/Navbar.jsx'
import Footer from './components/Footer.jsx'
import ProtectedRoute from './components/ProtectedRoute.jsx'
import AdminRoute from './components/AdminRoute.jsx'
import Home from './pages/Home.jsx'

const MovieDetails = lazy(() => import('./pages/MovieDetails.jsx'))
const Seats = lazy(() => import('./pages/Seats.jsx'))
const Login = lazy(() => import('./pages/Login.jsx'))
const Register = lazy(() => import('./pages/Register.jsx'))
const NotFound = lazy(() => import('./pages/NotFound.jsx'))
const Checkout = lazy(() => import('./pages/Checkout.jsx'))
const Success = lazy(() => import('./pages/Success.jsx'))
const PaymentFailed = lazy(() => import('./pages/PaymentFailed.jsx'))
const MyBookings = lazy(() => import('./pages/MyBookings.jsx'))
const Contact = lazy(() => import('./pages/Contact.jsx'))
const Prices = lazy(() => import('./pages/Prices.jsx'))
const AdminLayout = lazy(() => import('./components/AdminLayout.jsx'))
const Dashboard = lazy(() => import('./pages/admin/Dashboard.jsx'))
const Bookings = lazy(() => import('./pages/admin/Bookings.jsx'))
const Movies = lazy(() => import('./pages/admin/Movies.jsx'))
const Messages = lazy(() => import('./pages/admin/Messages.jsx'))

function App() {
  return (
    <div className="d-flex flex-column min-vh-100">
      <Navbar />
      <main className="flex-grow-1 pb-5">
        <Suspense fallback={<div className="container mt-4 text-muted">Loading...</div>}>
          <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/prices" element={<Prices />} />
          <Route path="/movie/:id" element={<MovieDetails />} />
          <Route
            path="/seats/:id"
            element={
              <ProtectedRoute>
                <Seats />
              </ProtectedRoute>
            }
          />
          <Route
            path="/checkout"
            element={
              <ProtectedRoute>
                <Checkout />
              </ProtectedRoute>
            }
          />
          <Route
            path="/success"
            element={
              <ProtectedRoute>
                <Success />
              </ProtectedRoute>
            }
          />
          <Route
            path="/payment-failed"
            element={
              <ProtectedRoute>
                <PaymentFailed />
              </ProtectedRoute>
            }
          />
          <Route
            path="/my-bookings"
            element={
              <ProtectedRoute>
                <MyBookings />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminLayout />
              </AdminRoute>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="bookings" element={<Bookings />} />
            <Route path="movies" element={<Movies />} />
            <Route path="messages" element={<Messages />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </main>
      <Footer />
    </div>
  )
}

export default App
