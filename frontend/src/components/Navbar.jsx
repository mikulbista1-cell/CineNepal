import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'

function Navbar() {
  const { user, logout } = useAuth()
  const isAdmin = user?.role === 'admin'

  return (
    <nav className="navbar navbar-dark bg-dark">
      <div className="container">
        <Link className="navbar-brand py-0" to="/">
          <img src="/logo-navbar.png" alt="CineNepal" width="108" height="44" />
        </Link>
        <div className="d-flex flex-wrap align-items-center gap-3">
          <Link className="text-white text-decoration-none" to="/">Movies</Link>
          <Link className="text-white text-decoration-none" to="/prices">Ticket Prices</Link>
          <Link className="text-white text-decoration-none" to="/contact">Contact Us</Link>
          {user ? (
            <>
              {!isAdmin && (
                <Link className="text-white text-decoration-none" to="/my-bookings">
                  My Bookings
                </Link>
              )}
              {isAdmin && (
                <Link className="text-warning text-decoration-none" to="/admin">
                  Admin
                </Link>
              )}
              <span className="text-white d-none d-md-inline">Hi, {user.name}</span>
              <button className="btn btn-outline-light btn-sm" onClick={logout}>
                Logout
              </button>
            </>
          ) : (
            <Link className="btn btn-danger" to="/login">Login</Link>
          )}
        </div>
      </div>
    </nav>
  )
}

export default Navbar