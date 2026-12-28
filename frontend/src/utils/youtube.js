export function getYoutubeId(url) {
  if (!url) return null
  const match = url.match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/)([A-Za-z0-9_-]{11})/)
  return match ? match[1] : null
}