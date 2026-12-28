import { createPortal } from 'react-dom'

function TrailerModal({ title, videoId, onClose }) {
  return createPortal(
    <div
      className="modal d-block"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.85)' }}
      onClick={onClose}
    >
      <div
        className="modal-dialog modal-dialog-centered modal-xl modal-fullscreen-sm-down"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-content bg-black text-white">
          <div className="modal-header border-0">
            <h6 className="modal-title">{title}</h6>
            <button className="btn-close btn-close-white" onClick={onClose}></button>
          </div>
          <div className="modal-body p-0 d-flex align-items-center">
            <div className="ratio ratio-16x9 w-100">
              <iframe
                src={`https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0`}
                title={title}
                allow="autoplay; encrypted-media; fullscreen"
                allowFullScreen
              ></iframe>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

export default TrailerModal