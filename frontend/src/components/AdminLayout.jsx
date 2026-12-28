import { NavLink, Outlet } from 'react-router-dom'

function AdminLayout() {
  function linkClass({ isActive }) {
    return isActive ? 'nav-link active bg-danger' : 'nav-link text-dark'
  }

  return (
    <div className="container mt-4">
      <h3 className="mb-3">Admin Panel</h3>
      <ul className="nav nav-pills mb-4">
        <li className="nav-item">
          <NavLink end to="/admin" className={linkClass}>Dashboard</NavLink>
        </li>
        <li className="nav-item">
          <NavLink to="/admin/movies" className={linkClass}>Movies</NavLink>
        </li>
        <li className="nav-item">
          <NavLink to="/admin/bookings" className={linkClass}>Bookings</NavLink>
        </li>
        <li className="nav-item">
          <NavLink to="/admin/messages" className={linkClass}>Messages</NavLink>
        </li>
      </ul>
      <Outlet />
    </div>
  )
}

export default AdminLayout