(() => {
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const bounds = points => ({
    left: Math.min(...points.map(point => point.x)), right: Math.max(...points.map(point => point.x)),
    top: Math.min(...points.map(point => point.y)), bottom: Math.max(...points.map(point => point.y))
  });

  function classify(points) {
    const box = bounds(points);
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    const first = points[0];
    const last = points.at(-1);
    const length = points.slice(1).reduce((total, point, i) => total + distance(points[i], point), 0);
    if (width > 18 && height > 18 && length > 1.8 * Math.max(width, height)
      && distance(first, last) < Math.max(16, Math.min(width, height) * 0.42)) return { kind: 'circle', box };

    const tip = points.reduce((best, point) => distance(first, point) > distance(first, best) ? point : best, first);
    const shaft = distance(first, tip);
    const retreat = distance(tip, last);
    const side = shaft ? Math.abs((tip.x - first.x) * (last.y - tip.y) - (tip.y - first.y) * (last.x - tip.x)) / shaft : 0;
    if (shaft > 24 && retreat > 8 && retreat < shaft * 0.65 && side > 4 && length < shaft * 2.4) {
      return { kind: 'arrow', box, tip };
    }
    if (width > 18 && width > height * 3.4 && length < width * 1.4) return { kind: 'underline', box };
    if (shaft > 28 && length < shaft * 1.22) return { kind: 'arrow', box, tip };
    return { kind: 'scribble', box };
  }

  function within(point, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i], b = polygon[j];
      if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }

  function match(points, shape, pick, identify) {
    const { kind, box, tip } = shape;
    const samples = [];
    if (kind === 'arrow') return targetsAt([tip], pick, identify, true);
    if (kind === 'underline') {
      for (let offset = 6; offset <= 46; offset += 8) {
        const row = Array.from({ length: 13 }, (_, i) => ({
          x: box.left + (box.right - box.left) * i / 12, y: box.top - offset
        }));
        const matches = targetsAt(row.filter(point => {
          const element = pick(point.x, point.y);
          return Boolean(element?.textContent.trim());
        }), pick, identify);
        if (matches.length) return matches;
      }
      return [];
    }
    if (kind === 'circle') {
      for (let x = 1; x < 12; x++) for (let y = 1; y < 10; y++) {
        const point = { x: box.left + (box.right - box.left) * x / 12, y: box.top + (box.bottom - box.top) * y / 10 };
        if (within(point, points)) samples.push(point);
      }
    } else {
      for (let i = 0; i < points.length; i += Math.max(1, Math.floor(points.length / 48))) samples.push(points[i]);
    }
    return targetsAt(samples, pick, identify);
  }

  function targetsAt(points, pick, identify, allowContainer = false) {
    const matches = [];
    const seen = new Set();
    for (const point of points) {
      const element = pick(point.x, point.y, { allowContainer });
      if (!element || seen.has(element)) continue;
      seen.add(element);
      const target = identify(element);
      if (target) matches.push({ element, target });
      if (matches.length >= 12) break;
    }
    return matches;
  }

  globalThis.NiroGeometry = { classify, match };
})();
