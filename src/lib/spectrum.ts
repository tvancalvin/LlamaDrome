/**
 * Spectrum analyzer helpers.
 *
 * Bars are spaced by octaves instead of FFT bin number: each bar covers the
 * same musical interval. The DC bin is never used, and every bar owns at
 * least one bin even when the lowest bands are narrower than one FFT bin.
 */

export const SPECTRUM_BAR_COUNT = 24;
export const SPECTRUM_FFT_SIZE = 4096;
export const SPECTRUM_MIN_FREQUENCY = 40;
export const SPECTRUM_MAX_FREQUENCY = 16000;
export const SPECTRUM_MIN_DB = -72;
export const SPECTRUM_MAX_DB = -18;

const LEVEL_CURVE = 1.1;

export interface SpectrumBand {
  lowHz: number;
  highHz: number;
  /** First FFT bin in the band. Never the DC bin (0). */
  startBin: number;
  /** Exclusive end bin. */
  endBin: number;
}

export function buildSpectrumBands(
  sampleRate: number,
  fftSize: number,
  barCount = SPECTRUM_BAR_COUNT,
): SpectrumBand[] {
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000;
  const safeFft = Number.isFinite(fftSize) && fftSize >= 32 ? Math.floor(fftSize) : SPECTRUM_FFT_SIZE;
  const binCount = safeFft / 2;
  const binHz = safeRate / safeFft;
  const highLimit = Math.min(SPECTRUM_MAX_FREQUENCY, (safeRate / 2) * 0.98);
  const lowLimit = SPECTRUM_MIN_FREQUENCY;
  const ratio = Math.pow(highLimit / lowLimit, 1 / barCount);
  const bands: SpectrumBand[] = [];

  for (let i = 0; i < barCount; i += 1) {
    const lowHz = i === 0 ? lowLimit : lowLimit * Math.pow(ratio, i);
    const highHz = i === barCount - 1 ? highLimit : lowLimit * Math.pow(ratio, i + 1);
    let startBin = Math.max(1, Math.ceil(lowHz / binHz));
    let endBin = Math.min(binCount, Math.ceil(highHz / binHz));
    if (endBin <= startBin) {
      const centerBin = Math.min(
        binCount - 1,
        Math.max(1, Math.round(Math.sqrt(lowHz * highHz) / binHz)),
      );
      startBin = centerBin;
      endBin = centerBin + 1;
    }
    bands.push({ lowHz, highHz, startBin, endBin });
  }

  return bands;
}

/** Turn a decibel level into a 0..1 bar height. */
export function dbToLevel(db: number): number {
  if (!Number.isFinite(db)) return 0;
  const normalized = (db - SPECTRUM_MIN_DB) / (SPECTRUM_MAX_DB - SPECTRUM_MIN_DB);
  if (normalized <= 0) return 0;
  if (normalized >= 1) return 1;
  return Math.pow(normalized, LEVEL_CURVE);
}

/**
 * Read one band from floating-point FFT data (decibels per bin).
 * Bin powers are added, so the bar shows the energy in its octave band.
 * A tone has the same height in every band, and a wide band does not let one
 * stray bin dominate the whole bar.
 */
export function bandLevelFromFrequencyDb(data: ArrayLike<number>, band: SpectrumBand): number {
  let power = 0;
  for (let bin = band.startBin; bin < band.endBin; bin += 1) {
    const db = data[bin];
    if (Number.isFinite(db)) power += Math.pow(10, db / 10);
  }
  if (power <= 0) return 0;
  return dbToLevel(10 * Math.log10(power));
}
