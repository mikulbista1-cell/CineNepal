import { Link } from 'react-router-dom'

function NotFound() {
  return (
    <div className="container mt-5 text-center">
      <h3>Page not found</h3>
      <p className="text-muted">The page you are looking for does not exist.</p>
      <Link to="/" className="btn btn-danger">Back to movies</Link>
    </div>
  )
}

export default NotFound
