import { useEffect, useMemo, useState } from 'react'
import MovieCard from '../components/MovieCard.jsx'
import HeroSlider from '../components/HeroSlider.jsx'
import { getNextDays, getMovieStage } from '../utils/dates.js'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

function Home() {
  const days = useMemo(() => getNextDays(4), [])
  const [movies, setMovies] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedDate, setSelectedDate] = useState(days[0].key)
  const selectedLabel = days.find((d) => d.key === selectedDate).label

  useEffect(() => {
    let ignore = false

    async function loadMovies() {
      setError('')
      try {
        const res = await fetch(`${API_URL}/api/movies`)
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Failed to load movies')
        const normalized = (Array.isArray(data) ? data : []).map((m) => ({
          ...m,
          trailer: m.trailerUrl ?? m.trailer ?? null,
        }))
        if (!ignore) setMovies(normalized)
      } catch (err) {
        if (!ignore) setError(err.message)
      } finally {
        if (!ignore) setLoading(false)
      }
    }

    loadMovies()
    return () => {
      ignore = true
    }
  }, [])

  const showing = useMemo(
    () => movies.filter((m) => !m.releaseDate || m.releaseDate <= selectedDate),
    [movies, selectedDate]
  )
  const nextRelease = useMemo(
    () => movies.filter((m) => getMovieStage(m.releaseDate) === 'prebook'),
    [movies]
  )
  const upcoming = useMemo(
    () => movies.filter((m) => getMovieStage(m.releaseDate) === 'upcoming'),
    [movies]
  )

  if (loading) {
    return <div className="container mt-4 text-muted">Loading movies...</div>
  }

  if (error) {
    return (
      <div className="container mt-4">
        <div className="alert alert-danger">{error}</div>
      </div>
    )
  }

  return (
    <div className="container mt-4">
      <HeroSlider movies={movies} />

      <div className="d-flex flex-wrap gap-2 mb-4">
        {days.map((day) => (
          <button
            key={day.key}
            className={
              selectedDate === day.key ? 'btn btn-danger' : 'btn btn-outline-danger'
            }
            onClick={() => setSelectedDate(day.key)}
          >
            {day.label}
          </button>
        ))}
      </div>

      <h2 className="mb-4">Movies for {selectedLabel}</h2>
      {showing.length === 0 ? (
        <p className="text-muted">No movies on this day.</p>
      ) : (
        <div className="row g-4">
          {showing.map((movie) => (
            <div className="col-6 col-md-3" key={movie.id}>
              <MovieCard
                id={movie.id}
                title={movie.title}
                duration={movie.duration}
                is3D={movie.is3D}
                poster={movie.poster}
                description={movie.description}
                trailer={movie.trailer}
                date={selectedDate}
              />
            </div>
          ))}
        </div>
      )}

      {nextRelease.length > 0 && (
        <>
          <h2 className="mt-5 mb-1">Next Release</h2>
          <p className="text-muted mb-4">Pre-book your seats before these movies open.</p>
          <div className="row g-4">
            {nextRelease.map((movie) => (
              <div className="col-6 col-md-3" key={movie.id}>
                <MovieCard
                  id={movie.id}
                  title={movie.title}
                  duration={movie.duration}
                  is3D={movie.is3D}
                  poster={movie.poster}
                  description={movie.description}
                  trailer={movie.trailer}
                  preBook={true}
                  releaseDate={movie.releaseDate}
                  date={movie.releaseDate}
                />
              </div>
            ))}
          </div>
        </>
      )}

      {upcoming.length > 0 && (
        <>
          <h2 className="mt-5 mb-4">Upcoming Movies</h2>
          <div className="row g-4">
            {upcoming.map((movie) => (
              <div className="col-6 col-md-3" key={movie.id}>
                <MovieCard
                  id={movie.id}
                  title={movie.title}
                  duration={movie.duration}
                  is3D={movie.is3D}
                  poster={movie.poster}
                  description={movie.description}
                  trailer={movie.trailer}
                  coming={true}
                  releaseDate={movie.releaseDate}
                  date={selectedDate}
                />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default Home