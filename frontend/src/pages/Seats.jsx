import { useEffect, useState } from 'react'
import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom'
import { prices, getSeatType, getSeatPrice } from '../data/prices.js'
import { formatDateLabel } from '../utils/dates.js'
import { apiFetch } from '../utils/api.js'

const rows = ['A', 'B', 'C', 'D', 'E']
const numbers = [1, 2, 3, 4, 5, 6, 7, 8]

function Seats() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const time = searchParams.get('time')
  const date = searchParams.get('date')
  const navigate = useNavigate()

  const [movie, setMovie] = useState(null)
  const [bookedSeats, setBookedSeats] = useState([])
  const [selected, setSelected] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let ignore = false

    async function loadData() {
      setLoading(true)
      setError('')
      try {
        const moviePromise = apiFetch(`/api/movies/${id}`)
        const seatsPromise =
          date && time
            ? apiFetch(
                `/api/seats?${new URLSearchParams({
                  movieId: id,
                  showDate: date,
                  time,
                }).toString()}`
              )
            : Promise.resolve(null)

        const [movieRes, seatsRes] = await Promise.all([moviePromise, seatsPromise])
        if (!movieRes.ok) throw new Error('Movie not found')
        const movieData = await movieRes.json()

        if (!seatsRes) throw new Error('Please choose a date and showtime first')
        const seatsData = await seatsRes.json()
        if (!seatsRes.ok) throw new Error(seatsData.error || 'Could not load the seats')
        const taken = seatsData.takenSeats || []

        if (!ignore) {
          setMovie(movieData)
          setBookedSeats(taken)
        }
      } catch (err) {
        if (!ignore) setError(err.message)
      } finally {
        if (!ignore) setLoading(false)
      }
    }

    loadData()
    return () => {
      ignore = true
    }
  }, [id, date, time])

  if (loading) {
    return <div className="container mt-4 text-muted">Loading seats...</div>
  }

  if (error || !movie) {
    return (
      <div className="container mt-4">
        <h3>{error || 'Movie not found'}</h3>
        <Link to="/">Back to movies</Link>
      </div>
    )
  }

  const format = movie.is3D ? '3D' : '2D'

  function toggleSeat(seat) {
    if (selected.includes(seat)) {
      setSelected(selected.filter((s) => s !== seat))
    } else {
      setSelected([...selected, seat])
    }
  }

  function seatClass(seat) {
    if (bookedSeats.includes(seat)) return 'btn btn-secondary'
    if (selected.includes(seat)) return 'btn btn-danger'
    if (getSeatType(seat) === 'gold') return 'btn btn-outline-warning text-dark'
    return 'btn btn-outline-dark'
  }

  const total = selected.reduce((sum, seat) => sum + getSeatPrice(movie, seat), 0)
  const goldCount = selected.filter((s) => getSeatType(s) === 'gold').length
  const standardCount = selected.length - goldCount

  function goToCheckout() {
    navigate('/checkout', {
      state: { movieId: movie.id, title: movie.title, date, time, seats: selected, total },
    })
  }

  return (
    <div className="container mt-4">
      <Link to={`/movie/${movie.id}`} className="text-decoration-none">
        ← Back to movie
      </Link>
      <h3 className="mt-3">
        {movie.title}{' '}
        {movie.is3D && <span className="badge text-bg-dark fs-6">3D</span>}
      </h3>
      <p className="text-muted">
        Showtime: {date ? formatDateLabel(date) + ', ' : ''}{time}
      </p>

      <p className="text-center text-muted small mb-2">BACK OF THE HALL</p>

      <div className="mx-auto" style={{ maxWidth: '520px' }}>
        {rows.slice().reverse().map((row) => (
          <div className="d-flex justify-content-center align-items-center gap-1 gap-md-2 mb-2" key={row}>
            <span className="fw-bold" style={{ width: '20px' }}>{row}</span>
            {numbers.map((number) => {
              const seat = row + number
              const booked = bookedSeats.includes(seat)
              return (
                <button
                  key={seat}
                  className={seatClass(seat)}
                  style={{ flex: '1 1 0', maxWidth: '48px', padding: '6px 0' }}
                  disabled={booked}
                  title={booked ? 'Already booked or held' : seat}
                  onClick={() => toggleSeat(seat)}
                >
                  {booked ? '✕' : number}
                </button>
              )
            })}
          </div>
        ))}
      </div>

      <div
        className="bg-dark text-white text-center py-2 mt-3 mx-auto"
        style={{ maxWidth: '520px', borderRadius: '0 0 60px 60px' }}
      >
        SCREEN (FRONT)
      </div>
      <p className="text-center text-muted small mt-2">Row A is closest to the screen.</p>

      <div className="d-flex flex-wrap justify-content-center gap-3 mt-3 small">
        <span>
          <span className="badge text-bg-light border">&nbsp;</span> Standard Rs. {prices[format].standard}
        </span>
        <span>
          <span className="badge border border-warning">&nbsp;</span> Gold Rs. {prices[format].gold}
        </span>
        <span><span className="badge text-bg-danger">&nbsp;</span> Selected</span>
        <span><span className="badge text-bg-secondary">✕</span> Booked</span>
      </div>

      <div className="card mt-4 p-3">
        <p className="mb-1">
          Seats: {selected.length > 0 ? selected.join(', ') : 'none selected'}
        </p>
        {selected.length > 0 && (
          <p className="mb-1 text-muted small">
            Standard x {standardCount} · Gold x {goldCount}
          </p>
        )}
        <p className="fw-bold text-danger fs-5 mb-2">Total: Rs. {total}</p>
        <button
          className="btn btn-danger"
          disabled={selected.length === 0}
          onClick={goToCheckout}
        >
          Continue to Payment
        </button>
      </div>
    </div>
  )
}

export default Seats
