import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'

function Footer() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'

  return (
    <footer className="bg-dark text-white-50 pt-4 pb-3">
      <div className="container">
        <div className="row g-4 text-center text-md-start">
          <div className="col-12 col-md-4">
            <h5 className="text-danger fw-bold">CineNepal</h5>
            <p className="small mb-0">
              Book your favourite movies online, choose your seats and pay easily.
            </p>
          </div>

          <div className="col-12 col-md-4">
            <h6 className="text-white">Quick links</h6>
            <ul className="list-unstyled small mb-0">
              <li>
                <Link className="text-white-50 text-decoration-none" to="/">Movies</Link>
              </li>
              <li>
                <Link className="text-white-50 text-decoration-none" to="/prices">
                  Ticket Prices
                </Link>
              </li>
              {!isAdmin && (
                <li>
                  <Link className="text-white-50 text-decoration-none" to="/my-bookings">
                    My Bookings
                  </Link>
                </li>
              )}
              <li>
                <Link className="text-white-50 text-decoration-none" to="/contact">
                  Contact Us
                </Link>
              </li>
            </ul>
          </div>

          <div className="col-12 col-md-4">
            <h6 className="text-white">Payment</h6>
            <p className="small mb-0">
              Payment available with{' '}
              <span className="fw-bold" style={{ color: '#60bb46' }}>eSewa</span> and{' '}
              <span className="fw-bold" style={{ color: '#a77ddb' }}>Khalti</span>
            </p>
          </div>
        </div>

        <hr className="border-secondary" />
        <p className="text-center small mb-0">© 2026 CineNepal. All rights reserved.</p>
      </div>
    </footer>
  )
}

export default Footer