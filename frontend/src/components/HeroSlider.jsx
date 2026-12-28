import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { dateAfter, formatShortDate, getMovieStage } from '../utils/dates.js'

const stageOrder = { showing: 0, prebook: 1, upcoming: 2 }

function getLabel(movie) {
  const stage = getMovieStage(movie.releaseDate)
  if (stage === 'upcoming') return { text: 'Coming Soon', color: 'text-bg-warning' }
  if (stage === 'prebook') return { text: 'Next Release', color: 'text-bg-info' }
  if (movie.releaseDate && movie.releaseDate > dateAfter(0)) {
    return { text: `Releases ${formatShortDate(movie.releaseDate)}`, color: 'text-bg-info' }
  }
  return { text: 'Now Showing', color: 'text-bg-danger' }
}

function HeroSlider({ movies }) {
  const { user } = useAuth()
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)

  const slides = useMemo(
    () =>
      movies
        .slice()
        .sort((a, b) => stageOrder[getMovieStage(a.releaseDate)] - stageOrder[getMovieStage(b.releaseDate)])
        .slice(0, 6),
    [movies]
  )

  useEffect(() => {
    if (paused || slides.length < 2) return
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % slides.length)
    }, 4000)
    return () => clearInterval(timer)
  }, [paused, slides.length])

  // Preload the next slide image for smooth transitions
  useEffect(() => {
    if (slides.length < 2) return
    const nextSlide = slides[(index + 1) % slides.length]
    const img = new Image()
    img.src = nextSlide.poster
  }, [index, slides])

  if (slides.length === 0) return null

  const activeIndex = index % slides.length
  const current = slides[activeIndex]
  const label = getLabel(current)
  const stage = getMovieStage(current.releaseDate)
  const isAdmin = user?.role === 'admin'

  let buttonText = 'Book Now'
  if (stage === 'upcoming' || isAdmin) buttonText = 'View Details'
  else if (stage === 'prebook') buttonText = 'Pre-book Now'

  function prev() {
    setIndex((activeIndex - 1 + slides.length) % slides.length)
  }

  function next() {
    setIndex((activeIndex + 1) % slides.length)
  }

  return (
    <div
      className="hero-slider position-relative rounded-3 overflow-hidden mb-4 bg-dark"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div key={current.id} className="slide-fade position-absolute top-0 start-0 w-100 h-100">
        <img
          src={current.poster}
          alt={current.title}
          className="w-100 h-100"
          style={{ objectFit: 'cover' }}
          fetchPriority="high"
          decoding="async"
        />
        <div className="hero-gradient"></div>

        <div className="position-absolute bottom-0 start-0 end-0 p-3 p-md-4 d-flex justify-content-between align-items-end gap-2">
          <div className="d-flex flex-wrap align-items-center gap-2">
            <h2 className="text-white fw-bold mb-0 fs-3">{current.title}</h2>
            <span className={`badge ${label.color}`}>{label.text}</span>
          </div>
          <Link to={`/movie/${current.id}`} className="btn btn-danger flex-shrink-0">
            {buttonText}
          </Link>
        </div>
      </div>

      {slides.length > 1 && (
        <>
          <button
            className="btn btn-dark btn-sm position-absolute top-50 start-0 translate-middle-y ms-2 opacity-75"
            onClick={prev}
          >
            ‹
          </button>
          <button
            className="btn btn-dark btn-sm position-absolute top-50 end-0 translate-middle-y me-2 opacity-75"
            onClick={next}
          >
            ›
          </button>
        </>
      )}
    </div>
  )
}

export default HeroSlider