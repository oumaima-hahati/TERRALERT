export const BUILDINGS = (() => {
  const rows = [54, 56.8, 59.6, 62.4]
  const cols = [28, 31.5, 35, 38.5, 42, 45.5, 49, 52.5]

  const result = []
  let id = 1

  rows.forEach((row, r) => {
    cols.forEach((col, c) => {
      const width = 16 + ((r + c) % 3) * 3
      const depth = 14 + ((r * 2 + c) % 3) * 2
      const height = 12 + ((r + c) % 4) * 3
      const roofHeight = 2 + ((r + c) % 2) * 1.2

      // Demo-only exposure band:
      // 0 = farther / safer, 1 = medium, 2 = closer / more exposed
      let riskBand = 0
      if (r === 1 || r === 2) riskBand = 1
      if (r === 3) riskBand = 2

      result.push({
        id: `b${String(id).padStart(2, '0')}`,
        row,
        col,
        width,
        depth,
        height,
        roofHeight,
        riskBand,
      })
      id += 1
    })
  })

  return result
})()
