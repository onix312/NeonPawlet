export function createAudioService() {
  let audioCtx = null;

  function unlock() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      return;
    }

    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function play(type = "move") {
    if (!audioCtx) return;

    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.type = "sine";

    if (type === "click") {
      osc.frequency.setValueAtTime(900, t);
      osc.frequency.exponentialRampToValueAtTime(320, t + 0.05);
      gain.gain.setValueAtTime(0.10, t);
      gain.gain.exponentialRampToValueAtTime(0.01, t + 0.05);
      osc.start(t);
      osc.stop(t + 0.05);
      return;
    }

    if (type === "roll") {
      osc.type = "square";
      osc.frequency.setValueAtTime(220, t);
      osc.frequency.linearRampToValueAtTime(920, t + 0.28);
      gain.gain.setValueAtTime(0.06, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.28);
      osc.start(t);
      osc.stop(t + 0.28);
      return;
    }

    if (type === "success") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(440, t);
      osc.frequency.setValueAtTime(554, t + 0.10);
      osc.frequency.setValueAtTime(659, t + 0.20);
      gain.gain.setValueAtTime(0.10, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.52);
      osc.start(t);
      osc.stop(t + 0.52);
      return;
    }

    if (type === "event") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(660, t);
      osc.frequency.exponentialRampToValueAtTime(990, t + 0.08);
      gain.gain.setValueAtTime(0.06, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.start(t);
      osc.stop(t + 0.12);
      return;
    }

    if (type === "shop") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, t);
      osc.frequency.setValueAtTime(780, t + 0.08);
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.22);
      osc.start(t);
      osc.stop(t + 0.22);
      return;
    }

    if (type === "trap") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.linearRampToValueAtTime(90, t + 0.38);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.38);
      osc.start(t);
      osc.stop(t + 0.38);
      return;
    }

    if (type === "boss") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(84, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.95);
      osc.start(t);
      osc.stop(t + 0.95);
      return;
    }

    osc.frequency.setValueAtTime(420, t);
    gain.gain.setValueAtTime(0.05, t);
    gain.gain.linearRampToValueAtTime(0, t + 0.10);
    osc.start(t);
    osc.stop(t + 0.10);
  }

  return {
    unlock,
    play
  };
}