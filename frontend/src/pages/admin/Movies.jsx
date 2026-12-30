import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { formatDuration } from '../../utils/formatDuration.js'
import { formatShortDate } from '../../utils/dates.js'
import { getYoutubeId } from '../../utils/youtube.js'
import { apiFetch } from '../../utils/api.js'

function Movies() {
  const { token } = useAuth()
  const [list, setList] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [editingId, setEditingId] = useState(null)
  const [title, setTitle] = useState('')
  const [hours, setHours] = useState('')
  const [minutes, setMinutes] = useState('')
  const [is3D, setIs3D] = useState(false)
  const [releaseDate, setReleaseDate] = useState('')
  const [trailer, setTrailer] = useState('')
  const [description, setDescription] = useState('')
  const [poster, setPoster] = useState('')
  const [banner, setBanner] = useState('')

  function getAuthToken() {
    return token || localStorage.getItem('token')
  }

  async function loadMovies() {
    setError('')
    try {
      const res = await apiFetch('/api/movies')
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to load movies')
      const normalized = (Array.isArray(data) ? data : []).map((m) => ({
        ...m,
        trailer: m.trailerUrl ?? m.trailer ?? null,
      }))
      setList(normalized)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadMovies()
  }, [])

  function clearForm() {
    setEditingId(null)
    setTitle('')
    setHours('')
    setMinutes('')
    setIs3D(false)
    setReleaseDate('')
    setTrailer('')
    setDescription('')
    setPoster('')
    setBanner('')
  }

  async function handleSubmit(e) {
    e.preventDefault()

    const totalMinutes = Number(hours) * 60 + Number(minutes)
    if (totalMinutes <= 0) {
      window.alert('Please enter the movie length (hours and/or minutes).')
      return
    }
    if (trailer.trim() && !getYoutubeId(trailer.trim())) {
      window.alert("The trailer link doesn't look like a YouTube link.")
      return
    }

    if (banner.trim() && !/^https?:\/\//i.test(banner.trim())) {
      window.alert('The banner image link must start with http:// or https://')
      return
    }

    const details = {
      title: title.trim(),
      duration: totalMinutes,
      is3D,
      releaseDate: releaseDate || null,
      trailerUrl: trailer.trim() || null,
      bannerUrl: banner.trim() || null,
      description: description.trim(),
      poster:
        poster.trim() ||
        'https://placehold.co/300x420/333333/ffffff?text=' + encodeURIComponent(title.trim()),
    }

    setSaving(true)
    setError('')
    try {
      const url =
        editingId !== null
          ? `/api/movies/${editingId}`
          : '/api/movies'
      const method = editingId !== null ? 'PUT' : 'POST'

      const res = await apiFetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: JSON.stringify(details),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to save movie')

      await loadMovies()
      clearForm()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  function handleEdit(movie) {
    setEditingId(movie.id)
    setTitle(movie.title)
    setHours(String(Math.floor(movie.duration / 60)))
    setMinutes(String(movie.duration % 60))
    setIs3D(Boolean(movie.is3D))
    setReleaseDate(movie.releaseDate || '')
    setTrailer(movie.trailer || '')
    setDescription(movie.description || '')
    setPoster(movie.poster || '')
    setBanner(movie.bannerUrl || '')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleDelete(id) {
    if (!window.confirm('Delete this movie?')) return
    setError('')
    try {
      const res = await apiFetch(`/api/movies/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${getAuthToken()}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to delete movie')
      if (editingId === id) clearForm()
      await loadMovies()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleTrailer(movie) {
    const link = window.prompt(
      'Paste the YouTube trailer link (leave empty to remove it):',
      movie.trailer || ''
    )
    if (link === null) return
    const trimmed = link.trim()
    if (trimmed !== '' && !getYoutubeId(trimmed)) {
      window.alert("That doesn't look like a YouTube link.")
      return
    }

    setError('')
    try {
      const res = await apiFetch(`/api/movies/${movie.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: JSON.stringify({ trailerUrl: trimmed || null }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to update trailer')
      await loadMovies()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div>
      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card shadow-sm p-3 mb-4">
        <h5 className="mb-3">{editingId !== null ? 'Edit movie' : 'Add a new movie'}</h5>
        <form onSubmit={handleSubmit}>
          <div className="row g-2">
            <div className="col-md-5">
              <input
                className="form-control"
                placeholder="Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div className="col-6 col-md-2">
              <input
                className="form-control"
                type="number"
                min="0"
                placeholder="Hours"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            </div>
            <div className="col-6 col-md-2">
              <input
                className="form-control"
                type="number"
                min="0"
                max="59"
                placeholder="Minutes"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </div>
            <div className="col-md-3 d-flex align-items-center">
              <div className="form-check">
                <input
                  className="form-check-input"
                  type="checkbox"
                  id="is3d"
                  checked={is3D}
                  onChange={(e) => setIs3D(e.target.checked)}
                />
                <label className="form-check-label" htmlFor="is3d">
                  3D movie
                </label>
              </div>
            </div>
            <div className="col-12 col-md-5">
              <label className="form-label small mb-1">
                Release date (leave empty if already showing)
              </label>
              <input
                className="form-control"
                type="date"
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-7">
              <label className="form-label small mb-1">Poster image link (optional)</label>
              <input
                className="form-control"
                placeholder="https://..."
                value={poster}
                onChange={(e) => setPoster(e.target.value)}
              />
            </div>
            <div className="col-12">
              <label className="form-label small mb-1">YouTube trailer link (optional)</label>
              <input
                className="form-control"
                placeholder="https://www.youtube.com/watch?v=..."
                value={trailer}
                onChange={(e) => setTrailer(e.target.value)}
              />
            </div>
            <div className="col-12">
              <label className="form-label small mb-1" htmlFor="banner">
                Banner image link (optional)
              </label>
              <input
                className="form-control"
                id="banner"
                placeholder="https://..."
                value={banner}
                onChange={(e) => setBanner(e.target.value)}
              />
              <div className="form-text">
                Shown at the top of the home page. Use a wide picture, about 1920 x 1080. Leave
                empty to use the trailer's picture.
              </div>
            </div>
            <div className="col-12">
              <input
                className="form-control"
                placeholder="Description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="d-flex gap-2 mt-3">
            <button className="btn btn-danger" type="submit" disabled={saving}>
              {saving ? 'Saving...' : editingId !== null ? 'Save changes' : 'Add movie'}
            </button>
            {editingId !== null && (
              <button className="btn btn-outline-secondary" type="button" onClick={clearForm}>
                Cancel edit
              </button>
            )}
          </div>
        </form>
      </div>

      {loading ? (
        <p className="text-muted">Loading movies...</p>
      ) : (
        <div className="table-responsive">
          <table className="table table-striped align-middle">
            <thead className="table-dark">
              <tr>
                <th>ID</th>
                <th>Title</th>
                <th>Length</th>
                <th>Type</th>
                <th>Release</th>
                <th>Trailer</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {list.map((m) => (
                <tr key={m.id}>
                  <td>{m.id}</td>
                  <td>{m.title}</td>
                  <td>{formatDuration(m.duration)}</td>
                  <td>{m.is3D ? '3D' : '2D'}</td>
                  <td>{m.releaseDate ? formatShortDate(m.releaseDate) : 'Showing'}</td>
                  <td>
                    {m.trailer ? (
                      <span className="badge text-bg-success me-2">Added</span>
                    ) : (
                      <span className="badge text-bg-secondary me-2">None</span>
                    )}
                    <button
                      className="btn btn-outline-primary btn-sm"
                      onClick={() => handleTrailer(m)}
                    >
                      {m.trailer ? 'Change' : 'Add'}
                    </button>
                  </td>
                  <td className="text-end text-nowrap">
                    <button
                      className="btn btn-outline-secondary btn-sm me-1"
                      onClick={() => handleEdit(m)}
                    >
                      Edit
                    </button>
                    <button
                      className="btn btn-outline-danger btn-sm"
                      onClick={() => handleDelete(m.id)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default Movies
