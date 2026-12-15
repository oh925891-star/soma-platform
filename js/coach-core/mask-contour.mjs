// Row boundaries retain the measured person outline without retaining image pixels.
export function maskContour(values, width, height) {
  const left = [], right = [];
  for (let y = 0; y < height; y += Math.max(1, Math.floor(height / 160))) {
    let first = -1, last = -1;
    for (let x = 0; x < width; x++) {
      if (values[y * width + x] >= .5) { if (first < 0) first = x; last = x; }
    }
    if (first >= 0) { left.push([first / width, y / height]); right.push([last / width, y / height]); }
  }
  // A short median window removes mask spikes without moving the head or feet.
  const smooth = edge => edge.map(([x, y], i) => {
    if (edge.length < 5) return [x, y];
    const neighbors = [-2, -1, 0, 1, 2].map(offset => edge[Math.max(0, Math.min(edge.length - 1, i + offset))][0]);
    return [neighbors.sort((a, b) => a - b)[2], y];
  });
  return left.length > 1 ? [[...smooth(left), ...smooth(right).reverse()]] : [];
}
