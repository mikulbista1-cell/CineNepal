export function getYoutubeId(url) {
  if (!url) return null
  const match = url.match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/)([A-Za-z0-9_-]{11})/)
  return match ? match[1] : null
}

// Widescreen 1280x720 image of the trailer, or null without a YouTube link
export function getYoutubeBanner(url) {
  const id = getYoutubeId(url)
  return id ? `https://i.ytimg.com/vi/${id}/maxresdefault.jpg` : null
}
