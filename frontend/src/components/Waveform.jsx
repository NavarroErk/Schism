import { useEffect, useRef } from "react";

// draws one stem's peaks. Redraws only when the peaks or the size change
export default function Waveform({ peaks }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;

    function draw() {
      // real screen pixels, so it stays sharp on phones
      const width = canvas.clientWidth * window.devicePixelRatio;
      const height = canvas.clientHeight * window.devicePixelRatio;
      canvas.width = width; // setting the size also clears the canvas
      canvas.height = height;

      const ctx = canvas.getContext("2d");
      const middle = height / 2;
      const barWidth = width / peaks.length;

      // one bar per bucket, from min up to max
      function drawBars(color, getRange) {
        ctx.fillStyle = color;
        peaks.forEach((peak, i) => {
          const [min, max] = getRange(peak);
          const top = middle - max * middle;
          const barHeight = Math.max((max - min) * middle, 1);
          // whole pixels only, or the edges blend with the background and leave stripes
          ctx.fillRect(Math.floor(i * barWidth), top, Math.ceil(barWidth), barHeight);
        });
      }

      drawBars("#8a4a10", ([min, max]) => [min, max]); // peaks, dim orange
      drawBars("#ff8a1f", ([, , rms]) => [-rms, rms]); // average loudness on top, --accent orange
    }

    // runs once right away to cover the first draw
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [peaks]);

  return <canvas ref={canvasRef} className="stem-waveform" />;
}
