import { prices, standardRows, goldRows } from '../data/prices.js'
import { CANCEL_HOURS } from '../utils/cancel.js'

const formats = [
  { key: '2D', name: '2D Movies' },
  { key: '3D', name: '3D Movies' },
]

function Prices() {
  return (
    <div className="container mt-4" style={{ maxWidth: '720px' }}>
      <h2 className="mb-3">Ticket Prices</h2>

      <div className="table-responsive">
        <table className="table table-bordered text-center align-middle bg-white shadow-sm">
          <thead className="table-dark">
            <tr>
              <th>Movie type</th>
              <th>Standard</th>
              <th>Gold</th>
            </tr>
          </thead>
          <tbody>
            {formats.map((f) => (
              <tr key={f.key}>
                <td className="fw-bold">{f.name}</td>
                <td>Rs. {prices[f.key].standard}</td>
                <td>Rs. {prices[f.key].gold}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="row g-3 mt-1">
        <div className="col-md-6">
          <div className="card shadow-sm p-3 h-100">
            <h5>Standard seats</h5>
            <p className="mb-0 text-muted">Rows {standardRows.join(', ')}</p>
          </div>
        </div>
        <div className="col-md-6">
          <div className="card shadow-sm p-3 h-100">
            <h5>Gold seats</h5>
            <p className="mb-0 text-muted">Rows {goldRows.join(', ')}</p>
          </div>
        </div>
      </div>

      <ul className="text-muted small mt-4">
        <li>Prices are per seat.</li>
        <li>You can cancel a ticket up to {CANCEL_HOURS} hours before the show.</li>
        <li>Pay securely with eSewa or Khalti.</li>
      </ul>
    </div>
  )
}

export default Prices