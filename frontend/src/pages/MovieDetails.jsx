import { useEffect, useState } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import TrailerModal from '../components/TrailerModal.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { formatDuration } from '../utils/formatDuration.js'
import {
  getNextDays, getDaysFrom, getMovieStage, isFutureShow, formatDateLabel,
} from '../utils/dates.js'
import { getYoutubeId } from '../utils/youtube.js'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'
const showtimes = ['10:00 AM', '1:30 PM', '5:00 PM', '8:30 PM']

function MovieDetails() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const { user } = useAuth()

  const [movie, setMovie] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showTrailer, setShowTrailer] = useState(false)
  const [selectedDate, setSelectedDate] = useState('')

  const wanted = searchParams.get('date')

  useEffect(() => {
    let ignore = false

    async function loadMovie() {
      setLoading(true)
      setError('')
      try {
        const res = await fetch(`${API_URL}/api/movies/${id}`)
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Movie not found')

        const normalized = {
          ...data,
          trailer: data.trailerUrl ?? data.trailer ?? null,
        }

        const stage = getMovieStage(normalized.releaseDate)
        const days =
          stage === 'prebook' && normalized.releaseDate
            ? getDaysFrom(normalized.releaseDate, 4)
            : getNextDays(4)
        const firstOpen = days.find(
          (d) => !normalized.releaseDate || normalized.releaseDate <= d.key
        )
        const defaultDate = days.some((d) => d.key === wanted)
          ? wanted
          : firstOpen
            ? firstOpen.key
            : days[0].key

        if (!ignore) {
          setMovie(normalized)
          setSelectedDate(defaultDate)
        }
      } catch (err) {
        if (!ignore) setError(err.message)
      } finally {
        if (!ignore) setLoading(false)
      }
    }

    loadMovie()
    return () => {
      ignore = true
    }
  }, [id, wanted])

  if (loading) {
    return <div className="container mt-4 text-muted">Loading movie details...</div>
  }

  if (error || !movie) {
    return (
      <div className="container mt-4">
        <h3>{error || 'Movie not found'}</h3>
        <Link to="/">Back to movies</Link>
      </div>
    )
  }

  const stage = getMovieStage(movie.releaseDate)
  const days =
    stage === 'prebook' && movie.releaseDate
      ? getDaysFrom(movie.releaseDate, 4)
      : getNextDays(4)
  const trailerId = getYoutubeId(movie.trailer)
  const isAdmin = user?.role === 'admin'
  const isReleased = (dateKey) => !movie.releaseDate || movie.releaseDate <= dateKey
  const availableTimes = showtimes.filter((t) => isFutureShow(selectedDate, t))

  return (
    <div className="container mt-4">
      <Link to="/" className="text-decoration-none">← Back to movies</Link>
      <div className="row mt-3">
        <div className="col-md-4 mb-3">
          <img src={movie.poster} alt={movie.title} className="img-fluid rounded shadow" fetchPriority="high" decoding="async" />
        </div>
        <div className="col-md-8">
          <h2>
            {movie.title}
            {movie.is3D && <span className="badge text-bg-dark ms-2 fs-6">3D</span>}
          </h2>
          <p className="text-muted">{formatDuration(movie.duration)}</p>
          <p>{movie.description}</p>

          {trailerId && (
            <button className="btn btn-outline-danger mb-3" onClick={() => setShowTrailer(true)}>
              ▶ Watch Trailer
            </button>
          )}

          {stage === 'upcoming' ? (
            <div>
              <span className="badge text-bg-warning fs-6">
                Coming soon: releases {formatDateLabel(movie.releaseDate)}
              </span>
            </div>
          ) : isAdmin ? (
            <div className="alert alert-secondary">
              Admins can't book tickets. Log in as a normal user to book.
            </div>
          ) : (
            <>
              {stage === 'prebook' && (
                <div className="mb-2">
                  <span className="badge text-bg-info fs-6">
                    Pre-booking open: releases {formatDateLabel(movie.releaseDate)}
                  </span>
                </div>
              )}

              <p className="text-muted small">
                Standard: rows A to C. Gold: rows D to E. Prices are per seat.
              </p>

              <h5 className="mt-4">Select date</h5>
              <div className="d-flex flex-wrap gap-2">
                {days.map((day) => (
                  <button
                    key={day.key}
                    className={
                      selectedDate === day.key ? 'btn btn-danger' : 'btn btn-outline-danger'
                    }
                    disabled={!isReleased(day.key)}
                    onClick={() => setSelectedDate(day.key)}
                  >
                    {day.label}
                  </button>
                ))}
              </div>

              <h5 className="mt-4">Showtimes</h5>
              {!isReleased(selectedDate) ? (
                <p className="text-muted">
                  This movie releases on {formatDateLabel(movie.releaseDate)}. Please pick a later date.
                </p>
              ) : availableTimes.length === 0 ? (
                <p className="text-muted">No more shows on this day. Please pick another date.</p>
              ) : (
                <div className="d-flex flex-wrap gap-2">
                  {availableTimes.map((time) => (
                    <Link
                      key={time}
                      to={`/seats/${movie.id}?date=${selectedDate}&time=${encodeURIComponent(time)}`}
                      className="btn btn-outline-dark"
                    >
                      {time}
                    </Link>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {showTrailer && (
        <TrailerModal
          title={`${movie.title} - Trailer`}
          videoId={trailerId}
          onClose={() => setShowTrailer(false)}
        />
      )}
    </div>
  )
}

export default MovieDetails