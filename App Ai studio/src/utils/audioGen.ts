// Generates a valid in-memory WAV audio file URL for forensic dispatch audio playback
// so <audio> playback, scrubbing, and waveform sync work cleanly without external audio URLs.
export function createForensicAudioWavUrl(durationSeconds = 24): string {
  const sampleRate = 8000;
  const numSamples = sampleRate * durationSeconds;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    // Radio squelch bursts at 2.1s, 7.4s, 14.2s, 19.8s + subtle dispatcher cadence
    const inBurst1 = t > 1.8 && t < 5.6;
    const inBurst2 = t > 7.2 && t < 11.8;
    const inBurst3 = t > 14.0 && t < 18.2;
    const inBurst4 = t > 19.5 && t < 22.4;

    if (inBurst1 || inBurst2 || inBurst3 || inBurst4) {
      const carrier = Math.sin(2 * Math.PI * 420 * t) * 0.14;
      const toneMod = Math.sin(2 * Math.PI * 185 * t) * 0.12 * Math.sin(2 * Math.PI * 6 * t);
      const staticNoise = (Math.sin(i * 12.9898) * 43758.5453 % 1) * 0.05;
      sample = carrier + toneMod + staticNoise;
    } else if (Math.abs(t - 1.75) < 0.08 || Math.abs(t - 13.9) < 0.08) {
      // Radio beep marker
      sample = Math.sin(2 * Math.PI * 1040 * t) * 0.28;
    } else {
      sample = Math.sin(2 * Math.PI * 60 * t) * 0.012;
    }

    const pcm = Math.max(-1, Math.min(1, sample)) * 32767;
    view.setInt16(44 + i * 2, pcm, true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}
