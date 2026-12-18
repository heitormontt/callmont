const assert = require('node:assert/strict');

const phases = [
  { colors: [0, 1, 2, 3], frequency: 520, comparison: 680 },
  { colors: [3, 2, 1, 0], frequency: 680, comparison: 520 },
];

async function openMonitorProbe(app) {
  return app.evaluate(async ({ BrowserWindow, desktopCapturer, screen }) => {
    const primary = screen.getPrimaryDisplay();
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
    const source = sources.find(({ display_id }) => display_id === String(primary.id)) ||
      (sources.length === 1 ? sources[0] : undefined);
    if (!source) throw new Error('Não foi possível identificar o monitor principal.');
    const { x, y, width, height } = primary.bounds;
    const probe = new BrowserWindow({
      x: x + 24, y: y + 48, width: Math.min(480, Math.floor(width / 2)), height: Math.min(220, Math.floor(height / 3)),
      frame: false, show: false, focusable: false, skipTaskbar: true,
      webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    probe.setAlwaysOnTop(true, 'screen-saver');
    probe.setIgnoreMouseEvents(true);
    globalThis.telemontMonitorProbe = probe;
    const html = '<!doctype html><title>Callmont · Teste de monitor</title><style>html,body{margin:0;width:100%;height:100%}body{display:flex}i{flex:1}</style><i></i><i></i><i></i><i></i>';
    await probe.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    probe.showInactive();
    await probe.webContents.executeJavaScript(`(async () => {
      const ctx = new AudioContext();
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.012;
      tone.frequency.value = 520;
      tone.connect(gain).connect(ctx.destination);
      tone.start();
      globalThis.setProbe = (order, frequency) => {
        const palette = ['#ed1438','#12ee39','#164af4','#f3db16'];
        document.querySelectorAll('i').forEach((bar, i) => bar.style.backgroundColor = palette[order[i]]);
        tone.frequency.value = frequency;
      };
      setProbe([0,1,2,3], 520);
      await ctx.resume();
    })()`, true);
    return { id: source.id, name: source.name, width, height };
  });
}

async function closeMonitorProbe(app) {
  await app.evaluate(() => globalThis.telemontMonitorProbe?.destroy()).catch(() => {});
}

async function prepareReceiver(guest) {
  await guest.waitForFunction(() => document.querySelector('#screen-video').videoWidth > 0 &&
    [...audioElements.values()].some(({ source, media }) => source === 'screen_share_audio' && !media.paused && media.volume > 0),
  undefined, { timeout: 25_000, polling: 100 });
  await guest.evaluate(async () => {
    const { media, track } = [...audioElements.values()].find(({ source }) => source === 'screen_share_audio');
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0.25;
    const trackAnalyser = ctx.createAnalyser();
    trackAnalyser.fftSize = analyser.fftSize;
    trackAnalyser.smoothingTimeConstant = analyser.smoothingTimeConstant;
    const silent = ctx.createGain();
    // Two viewers share the physical speakers in this test. Analyze their actual player
    // output while keeping it out of the host's Windows loopback.
    silent.gain.value = 0;
    ctx.createMediaElementSource(media).connect(analyser).connect(silent).connect(ctx.destination);
    ctx.createMediaStreamSource(new MediaStream([track.mediaStreamTrack])).connect(trackAnalyser).connect(silent);
    await ctx.resume();
    const canvas = Object.assign(document.createElement('canvas'), { width: 384, height: 216 });
    const pixels = canvas.getContext('2d', { willReadFrequently: true });
    const spectrum = new Float32Array(analyser.frequencyBinCount);
    const block = (r, g, b) => {
      if (r > 180 && g < 90 && b < 115) return 0;
      if (g > 180 && r < 90 && b < 115) return 1;
      if (b > 180 && r < 95 && g < 140) return 2;
      if (r > 180 && g > 165 && b < 100) return 3;
      return -1;
    };
    function matches(order) {
      const video = document.querySelector('#screen-video');
      if (!video.videoWidth) return false;
      const { width, height } = canvas;
      pixels.drawImage(video, 0, 0, width, height);
      const { data } = pixels.getImageData(0, 0, width, height);
      for (let y = 1; y < height; y += 3) {
        const runs = [];
        let last = -1;
        for (let x = 0; x < width; x++) {
          const offset = (y * width + x) * 4;
          const color = block(data[offset], data[offset + 1], data[offset + 2]);
          if (color !== last || x === 0) runs.push({ color, start: x, length: 1 });
          else runs.at(-1).length++;
          last = color;
        }
        const bands = runs.filter(({ color, length }) => color >= 0 && length >= 5);
        if (bands.some((_, i) => {
          const four = bands.slice(i, i + 4);
          return four.length === 4 && four.every((band, j) => band.color === order[j] &&
            (!j || band.start - (four[j - 1].start + four[j - 1].length) <= 4)) &&
            Math.max(...four.map(({ length }) => length)) <= 1.5 * Math.min(...four.map(({ length }) => length));
        })) return true;
      }
      return false;
    }
    function measure(node, frequency, comparison) {
      node.getFloatFrequencyData(spectrum);
      function peak(hz) {
        const bin = Math.round(hz * node.fftSize / ctx.sampleRate);
        return Math.max(...spectrum.slice(bin - 2, bin + 3));
      }
      const db = peak(frequency);
      const difference = db - peak(comparison);
      return { db: Number.isFinite(db) ? db : null, difference: Number.isFinite(difference) ? difference : null,
        detected: db > -82 && difference > 10 };
    }
    globalThis.checkTeleMontProbe = ({ colors, frequency, comparison }) => {
      const player = measure(analyser, frequency, comparison);
      const input = measure(trackAnalyser, frequency, comparison);
      return { frequency, player, input, image: matches(colors) };
    };
  });
}

async function verifyMonitorProbe(app, guests) {
  await Promise.all(guests.map(prepareReceiver));
  for (const phase of phases) {
    await app.evaluate((_, { colors, frequency }) =>
      globalThis.telemontMonitorProbe.webContents.executeJavaScript(`setProbe(${JSON.stringify(colors)}, ${frequency})`), phase);
    const checks = await Promise.all(guests.map(async (guest) => {
      let handle;
      try {
        handle = await guest.waitForFunction((value) => {
          const result = globalThis.checkTeleMontProbe(value);
          return result.image && (result.player.detected || result.input.detected) && result;
        }, phase, { timeout: 16_000, polling: 125 });
      } catch (error) {
        console.error('Leituras do convidado:', JSON.stringify(await guest.evaluate(
          (value) => globalThis.checkTeleMontProbe(value), phase,
        )));
        throw error;
      }
      const signal = await handle.jsonValue();
      await handle.dispose();
      const stream = await guest.evaluate(async () => {
        const video = document.querySelector('#screen-video');
        const audio = [...audioElements.values()].find(({ source }) => source === 'screen_share_audio');
        const report = await audio.track.getRTCStatsReport();
        const inbound = [...report.values()].find((stat) => stat.type === 'inbound-rtp' && stat.kind === 'audio');
        return { guest: room.localParticipant.name, width: video.videoWidth, height: video.videoHeight, audioPackets: inbound?.packetsReceived };
      });
      assert(stream.audioPackets > 0);
      return { ...stream, ...signal };
    }));
    console.log('Padrão do monitor e tom reproduzidos:', JSON.stringify(checks));
  }
}

module.exports = { openMonitorProbe, closeMonitorProbe, verifyMonitorProbe };
