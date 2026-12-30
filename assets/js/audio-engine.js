export function createAudioEngine({ tracks, effectState, getCustomSampleBuffer }) {
  let audio;
  let masterGain;
  let recorderDestination;
  const effectNodes = new WeakMap();
  const trackAudioOutputs = new WeakMap();

  function getAudio() {
    if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    if (!masterGain) {
      masterGain = audio.createGain();
      masterGain.gain.value = effectState.masterVolume / 100;
      masterGain.connect(audio.destination);
      if (typeof audio.createMediaStreamDestination === "function") {
        recorderDestination = audio.createMediaStreamDestination();
        masterGain.connect(recorderDestination);
      }
    }
    ensureEffectChain(audio);
    return audio;
  }

  function makeImpulse(context, seconds) {
    const length = Math.ceil(context.sampleRate * seconds);
    const impulse = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2);
        data[i] = (Math.random() * 2 - 1) * decay;
      }
    }
    return impulse;
  }

  function makeDistortionCurve(amount) {
    const samples = 44100;
    const curve = new Float32Array(samples);
    const drive = 1 + amount * 19;
    for (let i = 0; i < samples; i++) {
      const x = i * 2 / samples - 1;
      curve[i] = Math.tanh(drive * x);
    }
    return curve;
  }

  function ensureEffectChain(context) {
    let chain = effectNodes.get(context);
    if (chain) return chain;

    const input = context.createGain();
    const compressor = context.createDynamicsCompressor();
    const driveWet = context.createGain();
    const driveDry = context.createGain();
    const shaper = context.createWaveShaper();
    const shaperOutput = context.createGain();
    const low = context.createBiquadFilter();
    const mid = context.createBiquadFilter();
    const high = context.createBiquadFilter();
    const limiter = context.createDynamicsCompressor();
    const convolver = context.createConvolver();
    const reverbWet = context.createGain();
    const delay = context.createDelay(2);
    const delayWet = context.createGain();
    const delayFeedback = context.createGain();
    const output = context.createGain();

    compressor.threshold.value = effectState.compressThreshold;
    compressor.knee.value = 12;
    compressor.ratio.value = effectState.compressRatio;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.25;

    shaper.oversample = "2x";
    shaper.curve = makeDistortionCurve(effectState.distortionDrive / 100);

    low.type = "lowshelf";
    low.frequency.value = 220;
    low.gain.value = effectState.eqLow;
    mid.type = "peaking";
    mid.frequency.value = 1000;
    mid.Q.value = 0.9;
    mid.gain.value = effectState.eqMid;
    high.type = "highshelf";
    high.frequency.value = 6000;
    high.gain.value = effectState.eqHigh;

    limiter.threshold.value = effectState.limiterThreshold;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.08;

    convolver.buffer = makeImpulse(context, 0.7 + effectState.reverbDecay / 100 * 2.3);
    reverbWet.gain.value = effectState.reverbMix / 100;
    input.connect(convolver).connect(reverbWet).connect(compressor);

    delay.delayTime.value = effectState.delayTime / 1000;
    delayWet.gain.value = effectState.delayMix / 100;
    delayFeedback.gain.value = effectState.delayFeedback / 100;
    input.connect(delay);
    delay.connect(delayFeedback).connect(delay);
    delay.connect(delayWet).connect(compressor);

    driveDry.gain.value = 1 - effectState.distortionMix / 100;
    driveWet.gain.value = effectState.distortionMix / 100;
    shaperOutput.gain.value = 1;
    input.connect(compressor);

    compressor.connect(driveDry).connect(low);
    compressor.connect(shaper).connect(driveWet).connect(low);
    low.connect(mid).connect(high).connect(limiter).connect(output);
    output.gain.value = context === audio && masterGain ? 1 : effectState.masterVolume / 100;

    if (context === audio && masterGain) {
      output.connect(masterGain);
    } else {
      output.connect(context.destination);
    }

    chain = {
      input, compressor, shaper, reverbWet, convolver, delay, delayWet, delayFeedback,
      low, mid, high, limiter, driveDry, driveWet, output,
      reverbDecay: effectState.reverbDecay
    };
    effectNodes.set(context, chain);
    updateEffectNodes(context);
    return chain;
  }

  function trackIsAudible(track) {
    const hasSolo = tracks.some(item => item.solo);
    return !track.muted && (!hasSolo || track.solo);
  }

  function getTrackOutput(context, trackId) {
    let outputs = trackAudioOutputs.get(context);
    if (!outputs) {
      outputs = new Map();
      trackAudioOutputs.set(context, outputs);
    }
    let output = outputs.get(trackId);
    if (!output) {
      const track = tracks.find(item => item.id === trackId);
      const gain = context.createGain();
      const panner = typeof context.createStereoPanner === "function" ? context.createStereoPanner() : null;
      const destination = ensureEffectChain(context).input;
      gain.gain.value = trackIsAudible(track) ? track.volume / 100 : 0;
      if (panner) {
        panner.pan.value = track.pan / 100;
        gain.connect(panner).connect(destination);
      } else {
        gain.connect(destination);
      }
      output = { gain, panner };
      outputs.set(trackId, output);
    }
    return output.gain;
  }

  function updateTrackAudioOutputs() {
    if (!audio) return;
    const outputs = trackAudioOutputs.get(audio);
    if (!outputs) return;
    tracks.forEach(track => {
      const output = outputs.get(track.id);
      if (!output) return;
      output.gain.gain.setTargetAtTime(trackIsAudible(track) ? track.volume / 100 : 0, audio.currentTime, 0.01);
      if (output.panner) output.panner.pan.setTargetAtTime(track.pan / 100, audio.currentTime, 0.01);
    });
  }

  function updateEffectNodes(context = audio) {
    if (!context) return;
    const chain = effectNodes.get(context);
    if (!chain) return;
    const now = context.currentTime;
    const setTarget = (param, value) => param.setTargetAtTime(value, now, 0.01);
    chain.compressor.threshold.setTargetAtTime(effectState.compressThreshold, now, 0.01);
    chain.compressor.ratio.setTargetAtTime(effectState.compressRatio, now, 0.01);
    chain.reverbWet.gain.setTargetAtTime(effectState.reverbMix / 100, now, 0.01);
    if (chain.reverbDecay !== effectState.reverbDecay) {
      chain.convolver.buffer = makeImpulse(context, 0.7 + effectState.reverbDecay / 100 * 2.3);
      chain.reverbDecay = effectState.reverbDecay;
    }
    chain.delay.delayTime.setTargetAtTime(effectState.delayTime / 1000, now, 0.01);
    chain.delayWet.gain.setTargetAtTime(effectState.delayMix / 100, now, 0.01);
    chain.delayFeedback.gain.setTargetAtTime(effectState.delayFeedback / 100, now, 0.01);
    chain.low.gain.setTargetAtTime(effectState.eqLow, now, 0.01);
    chain.mid.gain.setTargetAtTime(effectState.eqMid, now, 0.01);
    chain.high.gain.setTargetAtTime(effectState.eqHigh, now, 0.01);
    chain.limiter.threshold.setTargetAtTime(effectState.limiterThreshold, now, 0.01);
    chain.driveDry.gain.setTargetAtTime(1 - effectState.distortionMix / 100, now, 0.01);
    chain.driveWet.gain.setTargetAtTime(effectState.distortionMix / 100, now, 0.01);
    chain.shaper.curve = makeDistortionCurve(effectState.distortionDrive / 100);
    if (context === audio && masterGain) {
      masterGain.gain.setTargetAtTime(effectState.masterVolume / 100, now, 0.01);
    } else {
      chain.output.gain.setTargetAtTime(effectState.masterVolume / 100, now, 0.01);
    }
  }

  function noiseBuffer(context) {
    const buffer = context.createBuffer(1, context.sampleRate * 0.3, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function playKick(context, time, velocity = 1) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(150, time);
    oscillator.frequency.exponentialRampToValueAtTime(42, time + 0.13);
    gain.gain.setValueAtTime(0.9 * velocity, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.32);
    oscillator.connect(gain).connect(getTrackOutput(context, "kick"));
    oscillator.start(time);
    oscillator.stop(time + 0.33);
  }

  function playSnare(context, time, velocity = 1) {
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const noiseGain = context.createGain();
    source.buffer = noiseBuffer(context);
    filter.type = "highpass";
    filter.frequency.value = 1200;
    noiseGain.gain.setValueAtTime(0.55 * velocity, time);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
    source.connect(filter).connect(noiseGain).connect(getTrackOutput(context, "snare"));
    source.start(time);
    source.stop(time + 0.2);
    const tone = context.createOscillator();
    const toneGain = context.createGain();
    tone.type = "triangle";
    tone.frequency.value = 180;
    toneGain.gain.setValueAtTime(0.28 * velocity, time);
    toneGain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);
    tone.connect(toneGain).connect(getTrackOutput(context, "snare"));
    tone.start(time);
    tone.stop(time + 0.11);
  }

  function playHat(context, time, velocity = 1) {
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = noiseBuffer(context);
    filter.type = "highpass";
    filter.frequency.value = 7500;
    gain.gain.setValueAtTime(0.23 * velocity, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.055);
    source.connect(filter).connect(gain).connect(getTrackOutput(context, "hat"));
    source.start(time);
    source.stop(time + 0.06);
  }

  function playClap(context, time, velocity = 1) {
    for (let burst = 0; burst < 3; burst++) {
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      const burstTime = time + burst * 0.018;
      source.buffer = noiseBuffer(context);
      filter.type = "bandpass";
      filter.frequency.value = 1700;
      filter.Q.value = 0.7;
      gain.gain.setValueAtTime(0.32 * velocity, burstTime);
      gain.gain.exponentialRampToValueAtTime(0.001, burstTime + 0.12);
      source.connect(filter).connect(gain).connect(getTrackOutput(context, "clap"));
      source.start(burstTime);
      source.stop(burstTime + 0.13);
    }
  }

  const synthesizedSounds = { kick: playKick, snare: playSnare, hat: playHat, clap: playClap };

  function playTrack(context, trackId, time, velocity = 1) {
    const buffer = getCustomSampleBuffer(context, trackId);
    if (!buffer) {
      synthesizedSounds[trackId](context, time, velocity);
      return;
    }
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    gain.gain.value = velocity;
    source.connect(gain).connect(getTrackOutput(context, trackId));
    source.start(time);
  }

  return {
    getAudio,
    getAudioContext: () => audio,
    getRecorderDestination: () => recorderDestination,
    playTrack,
    updateEffectNodes,
    updateTrackAudioOutputs
  };
}
