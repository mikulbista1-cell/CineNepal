export const prices = {
  '2D': { standard: 400, gold: 500 },
  '3D': { standard: 450, gold: 550 },
}

export const standardRows = ['A', 'B', 'C']
export const goldRows = ['D', 'E']

export function getSeatType(seat) {
  return goldRows.includes(seat[0]) ? 'gold' : 'standard'
}

export function getSeatPrice(movie, seat) {
  const format = movie.is3D ? '3D' : '2D'
  return prices[format][getSeatType(seat)]
}