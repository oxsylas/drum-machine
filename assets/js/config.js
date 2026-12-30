export const tracks = [
  { id: "kick", name: "Kick", kind: "Bass drum", icon: "K", color: "#d3f36b", pattern: [0, 4, 8, 12], volume: 80, muted: false, solo: false, pan: 0, keyboard: "KeyA", midi: 36 },
  { id: "snare", name: "Snare", kind: "Acoustic", icon: "S", color: "#f39b67", pattern: [4, 12], volume: 80, muted: false, solo: false, pan: 0, keyboard: "KeyS", midi: 38 },
  { id: "hat", name: "Hi-hat", kind: "Closed", icon: "H", color: "#76c9ca", pattern: [0, 2, 4, 6, 8, 10, 12, 14], volume: 80, muted: false, solo: false, pan: 0, keyboard: "KeyD", midi: 42 },
  { id: "clap", name: "Clap", kind: "Layer", icon: "C", color: "#bd9af6", pattern: [], volume: 80, muted: false, solo: false, pan: 0, keyboard: "KeyF", midi: 39 }
];

export const stepCounts = [8, 16, 32];
export const timeSignatures = {
  "4/4": { numerator: 4, denominator: 4, group: 1 },
  "3/4": { numerator: 3, denominator: 4, group: 1 },
  "6/8": { numerator: 6, denominator: 8, group: 3 }
};
export const presets = {
  classic: { kick: [0, 4, 8, 12], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], clap: [] },
  "four-on-the-floor": { kick: [0, 4, 8, 12], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], clap: [4, 12] },
  breakbeat: { kick: [0, 3, 7, 10, 14], snare: [4, 12], hat: [0, 2, 3, 6, 8, 10, 11, 14], clap: [12] },
  "half-time": { kick: [0, 10], snare: [8], hat: [0, 2, 4, 6, 8, 10, 12, 14], clap: [8] },
  empty: { kick: [], snare: [], hat: [], clap: [] }
};
export const sectionIds = ["A", "B", "C", "D"];

export const emptyPatterns = () => Object.fromEntries(tracks.map(track => [track.id, []]));

export function createInitialClips() {
  const initialPatterns = Object.fromEntries(tracks.map(track => [track.id, [...track.pattern]]));
  return sectionIds.map((id, index) => ({
    id,
    bpm: 110,
    patterns: index === 0 ? initialPatterns : emptyPatterns()
  }));
}

export const effectState = {
  reverbMix: 12,
  reverbDecay: 40,
  delayTime: 240,
  delayMix: 10,
  delayFeedback: 28,
  compressThreshold: -18,
  compressRatio: 4,
  distortionDrive: 18,
  distortionMix: 0,
  eqLow: 0,
  eqMid: 0,
  eqHigh: 0,
  masterVolume: 85,
  limiterThreshold: -1
};

export const effectRanges = {
  reverbMix: [0, 100],
  reverbDecay: [0, 100],
  delayTime: [50, 800],
  delayMix: [0, 100],
  delayFeedback: [0, 85],
  compressThreshold: [-60, 0],
  compressRatio: [1, 20],
  distortionDrive: [0, 100],
  distortionMix: [0, 100],
  eqLow: [-12, 12],
  eqMid: [-12, 12],
  eqHigh: [-12, 12],
  masterVolume: [0, 100],
  limiterThreshold: [-12, 0]
};
