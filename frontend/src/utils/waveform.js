export function getPeaks(buffer, buckets = 6000) {
  const size = Math.floor(buffer.length / buckets);
  // [lowest, highest, average loudness] per bucket
  const peaks = Array.from({ length: buckets }, () => [0, 0, 0]);

  // check every channel to capture hard-panned audio
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const samples = buffer.getChannelData(c);
    for (let b = 0; b < buckets; b++) {
      const peak = peaks[b];
      for (let i = b * size; i < (b + 1) * size; i++) {
        if (samples[i] < peak[0]) peak[0] = samples[i];
        if (samples[i] > peak[1]) peak[1] = samples[i];
        peak[2] += samples[i] * samples[i]; // add up squares for the average below
      }
    }
  }

  // average loudness (RMS): square root of the average square, across all channels
  for (const peak of peaks) {
    peak[2] = Math.sqrt(peak[2] / (size * buffer.numberOfChannels));
  }
  return peaks;
}
