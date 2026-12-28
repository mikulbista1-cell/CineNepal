import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Modal from './Modal.jsx'
import TrailerModal from './TrailerModal.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { formatDuration } from '../utils/formatDuration.js'
import { formatShortDate } from '../utils/dates.js'
import { getYoutubeId } from '../utils/youtube.js'

function MovieCard({
  id, title, duration, is3D, poster, description, trailer,
  coming, preBook, releaseDate, date,
}) {
  const [showTrailer, setShowTrailer] = useState(false)
  const [showInfo, setShowInfo] = useState(false)
  const navigate = useNavigate()
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const trailerId = getYoutubeId(trailer)
  const detailsUrl = `/movie/${id}?date=${date}`
  const canBook = !coming && !isAdmin

  function openInfo(e) {
    e.stopPropagation()
    setShowInfo(true)
  }

  function openTrailer(e) {
    e.stopPropagation()
    setShowTrailer(true)
  }

  return (
    <div className="card h-100 shadow-sm movie-card">
      <div className="poster-box rounded-top" onClick={() => navigate(detailsUrl)}>
        <img src={poster} className="card-img-top" alt={title} loading="lazy" decoding="async" />

        <div className="poster-overlay">
          <button className="btn btn-light btn-sm" onClick={openInfo}>
            Description
          </button>
          {trailerId && (
            <button className="btn btn-danger btn-sm" onClick={openTrailer}>
              ▶ Watch Trailer
            </button>
          )}
        </div>

        {(coming || preBook) && (
          <span
            className={
              coming
                ? 'badge text-bg-warning position-absolute top-0 start-0 m-2'
                : 'badge text-bg-info position-absolute top-0 start-0 m-2'
            }
            style={{ zIndex: 2 }}
          >
            Releases {formatShortDate(releaseDate)}
          </span>
        )}

        {is3D && (
          <span
            className="badge text-bg-dark position-absolute top-0 end-0 m-2"
            style={{ zIndex: 2 }}
          >
            3D
          </span>
        )}
      </div>

      <div className="card-body d-flex flex-column">
        <h5 className="card-title">{title}</h5>
        <p className="card-text text-muted">{formatDuration(duration)}</p>

        <div className="mt-auto">
          <div className="d-grid gap-1 mb-2 d-md-none">
            <button className="btn btn-outline-secondary btn-sm" onClick={openInfo}>
              Description
            </button>
            {trailerId && (
              <button className="btn btn-outline-danger btn-sm" onClick={openTrailer}>
                ▶ Watch Trailer
              </button>
            )}
          </div>

          {canBook ? (
            <Link to={detailsUrl} className="btn btn-danger w-100">
              {preBook ? 'Pre-book Now' : 'Book Now'}
            </Link>
          ) : (
            
            <Link to={detailsUrl} className="btn btn-outline-dark w-100">
              View Details
            </Link>
          )}
        </div>
      </div>

      {showTrailer && (
        <TrailerModal
          title={`${title} - Trailer`}
          videoId={trailerId}
          onClose={() => setShowTrailer(false)}
        />
      )}

      {showInfo && (
        <Modal title={title} onClose={() => setShowInfo(false)}>
          <div className="row">
            <div className="col-md-4 mb-3 mb-md-0">
              <img src={poster} alt={title} className="img-fluid rounded" loading="lazy" decoding="async" />
            </div>
            <div className="col-md-8">
              <p className="text-muted">{formatDuration(duration)}</p>
              <p>{description}</p>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

export default MovieCard