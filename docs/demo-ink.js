const inkColors = { black: '#151515', gray: '#777', white: '#fafafa' };

export function mountInk(canvas, onDraw) {
  const context = canvas.getContext('2d');
  let displayed;
  let drawing;

  function render() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const scale = window.devicePixelRatio || 1;
    const pixelsWide = Math.round(width * scale);
    const pixelsHigh = Math.round(height * scale);
    if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
    if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    context.clearRect(0, 0, width, height);

    const mark = drawing ?? displayed;
    if (!mark) return;
    const [fromX, fromY] = [mark.from.x * width, mark.from.y * height];
    const [toX, toY] = [mark.to.x * width, mark.to.y * height];

    context.beginPath();
    if (mark.kind === 'circle') {
      context.ellipse(
        (fromX + toX) / 2, (fromY + toY) / 2,
        Math.max(2, Math.abs(toX - fromX) / 2), Math.max(2, Math.abs(toY - fromY) / 2),
        0, 0, 2 * Math.PI,
      );
    } else {
      const angle = Math.atan2(toY - fromY, toX - fromX);
      const head = Math.min(16, Math.hypot(toX - fromX, toY - fromY) * 0.4);
      context.moveTo(fromX, fromY);
      context.lineTo(toX, toY);
      context.lineTo(toX - head * Math.cos(angle - 0.55), toY - head * Math.sin(angle - 0.55));
      context.moveTo(toX, toY);
      context.lineTo(toX - head * Math.cos(angle + 0.55), toY - head * Math.sin(angle + 0.55));
    }
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.lineWidth = 6;
    context.strokeStyle = mark.color === 'white' ? '#151515' : '#fafafa';
    context.stroke();
    context.lineWidth = 3.5;
    context.strokeStyle = inkColors[mark.color];
    context.stroke();
  }

  function point(event) {
    const bounds = canvas.getBoundingClientRect();
    const clamp = (value) => Math.max(0, Math.min(1, value));
    return {
      x: clamp((event.clientX - bounds.left) / bounds.width),
      y: clamp((event.clientY - bounds.top) / bounds.height),
    };
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    const from = point(event);
    drawing = { kind: canvas.dataset.tool, color: canvas.dataset.color, from, to: from };
    canvas.setPointerCapture(event.pointerId);
    render();
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!drawing || !canvas.hasPointerCapture(event.pointerId)) return;
    drawing.to = point(event);
    render();
  });

  canvas.addEventListener('pointerup', (event) => {
    if (!drawing || !canvas.hasPointerCapture(event.pointerId)) return;
    const mark = { ...drawing, to: point(event) };
    drawing = undefined;
    const distance = Math.hypot(
      (mark.to.x - mark.from.x) * canvas.clientWidth,
      (mark.to.y - mark.from.y) * canvas.clientHeight,
    );
    if (distance >= 10) onDraw(mark);
    else render();
  });

  canvas.addEventListener('lostpointercapture', () => {
    drawing = undefined;
    render();
  });

  new ResizeObserver(render).observe(canvas);
  return (mark, tool, color) => {
    if (!tool || drawing?.kind !== tool) drawing = undefined;
    displayed = mark;
    canvas.dataset.tool = tool ?? '';
    canvas.dataset.color = color;
    canvas.hidden = !(mark || tool);
    render();
  };
}
