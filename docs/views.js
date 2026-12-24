// What each chart shows. Grid steps are [minor, major]. Used as the `view` of a TimeChart.

// Movement can saturate the sensor near 20 mV; such artifacts run off the chart instead of flattening the ECG.
const MAX_MV = 3;

export const ECG_VIEW = {
  span: width => Math.min(6, Math.max(3, width / 130)),
  minSpan: 0.5,
  maxSpan: 600,
  maxGap: 0.05,
  // Frames hold about 0.56 s of samples, so drawing this far behind the newest one keeps scrolling smooth.
  delay: 0.8,
  timeGrid: [[0.04, 0.2], [0.2, 1], [1, 5], [5, 30], [30, 120]],
  valueGrid: [0.1, 0.5],
  unit: 'mV',
  digits: 1,
  initialRange: [-0.5, 1.5],
  settled: 0.002,
  range: (min, max) => [
    Math.max(-MAX_MV, Math.min(-0.5, Math.floor((min - 0.1) * 2) / 2)),
    Math.min(MAX_MV, Math.max(1, Math.ceil((max + 0.1) * 2) / 2)),
  ],
};

export const BPM_VIEW = {
  span: () => 120,
  minSpan: 20,
  maxSpan: 12 * 3600,
  maxGap: 5,
  delay: 0,
  timeGrid: [[1, 5], [5, 30], [10, 60], [60, 300], [300, 1800], [600, 3600], [3600, 14400]],
  valueGrid: [5, 10],
  unit: 'bpm',
  digits: 0,
  initialRange: [50, 110],
  settled: 0.05,
  range: (min, max) => {
    const low = Math.floor((min - 5) / 10) * 10;
    return [low, Math.max(low + 40, Math.ceil((max + 5) / 10) * 10)];
  },
};
