const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

const scene = `<meta charset="utf-8">
  <style>
    html, body { margin: 0; background: #0b1b26; overflow: hidden }
    .tiles { position: absolute; top: 32vh; left: 10vw; width: 32vw; height: 34vh;
      background: repeating-conic-gradient(#369 0 25%, #537 0 50%) 0 0 / 96px 96px;
      animation: slide 2s linear infinite alternate }
    .marker { position: absolute; top: 85vh; left: 10vw; width: 110px; height: 16px;
      background: #6ef0f6; animation: slide 1s linear infinite alternate }
    @keyframes slide { to { transform: translate3d(32vw, 0, 0) } }
  </style><div class="tiles"></div><div class="marker"></div>`;

async function synthetic(page) {
  const install = () => {
    // This fixture produces continuous motion at a known source size without capturing a desktop.
    navigator.mediaDevices.getDisplayMedia = async () => {
      const width = 1920;
      const height = 1080;
      const area = width * height;
      const backdrop = new Uint8Array(area * 1.5);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) backdrop[y * width + x] = 26 + ((x >> 7) ^ (y >> 6)) * 5;
      }
      backdrop.fill(118, area, area + area / 4);
      backdrop.fill(143, area + area / 4);
      const palette = Array.from({ length: 16 }, (_, phase) => {
        const i420 = backdrop.slice();
        const move = (phase < 8 ? phase : 15 - phase) * 12;
        for (let y = 365; y < 700; y++) {
          const shift = 580 + (y >> 6) * 22 + move;
          for (let x = 0; x < 560; x += 32) {
            const stripe = (((x >> 5) * 9) ^ ((y >> 4) * 11)) & 63;
            i420.fill(69 + stripe * 2, y * width + shift + x, y * width + shift + x + 32);
          }
        }
        i420.fill(204, 42 * width + 20 + phase * 6, 42 * width + 50 + phase * 6);
        return new VideoFrame(i420, { format: 'I420', codedWidth: width, codedHeight: height, timestamp: 0 });
      });
      const video = new MediaStreamTrackGenerator({ kind: 'video' });
      const writer = video.writable.getWriter();
      const start = performance.now();
      let last = -1;
      const feeder = setInterval(() => {
        const index = Math.floor((performance.now() - start) * .06);
        if (index === last || writer.desiredSize <= 0) return;
        last = index;
        const frame = new VideoFrame(palette[index % palette.length], { timestamp: Math.round(index * 1e6 / 60) });
        void writer.write(frame).catch(() => {}).finally(() => frame.close());
      }, 4);
      const stop = video.stop.bind(video);
      video.stop = () => {
        clearInterval(feeder);
        for (const frame of palette) frame.close();
        void writer.abort().catch(() => {});
        stop();
      };
      return new MediaStream([video]);
    };
  };
  await page.evaluate(install);
}

async function nativeProbe({ app }) {
  return app.evaluate(async ({ BrowserWindow, screen }, scene) => {
    const bounds = screen.getPrimaryDisplay().bounds;
    const probe = new BrowserWindow({
      ...bounds, title: 'Callmont — fonte de teste 1080p', frame: false, focusable: false,
      skipTaskbar: true, show: false, webPreferences: { backgroundThrottling: false },
    });
    globalThis.callmontQualityProbe = probe;
    probe.setAlwaysOnTop(true, 'screen-saver');
    probe.setIgnoreMouseEvents(true);
    await probe.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<title>Callmont — fonte de teste 1080p</title>' + scene));
    probe.showInactive();
    probe.setFullScreen(true);
    return probe.getTitle();
  }, scene);
}

async function snapshot(page, sending) {
  return page.evaluate(async (outbound) => {
    const track = outbound ? room.localParticipant.getTrackPublication('screen_share')?.track : stageTrack;
    if (!track) throw new Error('Transmissão indisponível para medir.');
    const report = await track.getRTCStatsReport();
    const rows = [...(report?.values() || [])];
    const capture = rows.find((row) => row.type === 'media-source' && row.kind === 'video');
    const video = rows.filter((row) => row.type === (outbound ? 'outbound-rtp' : 'inbound-rtp') &&
      row.kind === 'video' && row.frameHeight).map((row) => ({
      id: row.id, rid: row.rid || null, width: row.frameWidth, height: row.frameHeight,
      codec: report.get(row.codecId)?.mimeType, bytes: outbound ? row.bytesSent : row.bytesReceived,
      frames: outbound ? row.framesEncoded : row.framesDecoded, timestamp: row.timestamp,
      limitation: row.qualityLimitationReason, dropped: row.framesDropped,
      implementation: outbound ? row.encoderImplementation : row.decoderImplementation,
    }));
    const peer = room.remoteParticipants.values().next().value;
    const mic = outbound ? null : await peer?.getTrackPublication('microphone')?.track?.getRTCStatsReport();
    const audio = [...(mic?.values() || [])].find((row) => row.type === 'inbound-rtp' && row.kind === 'audio');
    const transport = rows.find((row) => row.type === 'transport');
    const pair = report?.get(transport?.selectedCandidatePairId);
    const settings = track.mediaStreamTrack.getSettings();
    const playback = outbound ? null : document.getElementById('screen-video').getVideoPlaybackQuality();
    return {
      capture: outbound && capture ? { width: capture.width || settings.width, height: capture.height || settings.height,
        frames: capture.frames, reportedFps: capture.framesPerSecond, timestamp: capture.timestamp } : null,
      requested: outbound ? null : peer?.getTrackPublication('screen_share')?.videoQuality,
      audioPackets: audio?.packetsReceived,
      presented: playback && { value: playback.totalVideoFrames - playback.droppedVideoFrames,
        timestamp: playback.creationTime },
      video, availableMbps: pair?.availableOutgoingBitrate / 1e6,
    };
  }, sending);
}

function diff(previous, current, scale = 1) {
  const seconds = (current.timestamp - previous.timestamp) / 1000;
  return seconds > 0 ? Math.round((current.value - previous.value) * scale / seconds * 10) / 10 : null;
}

function layered(previous, current) {
  return current.video.flatMap((row) => {
    const prior = previous.video.find((it) => it.id === row.id);
    if (!prior || row.frames <= prior.frames) return [];
    const rate = (key, factor) => diff(
      { timestamp: prior.timestamp, value: prior[key] },
      { timestamp: row.timestamp, value: row[key] }, factor);
    return [{ width: row.width, height: row.height, rid: row.rid, codec: row.codec,
      fps: rate('frames', 1), mbps: rate('bytes', 8 / 1e6), limitation: row.limitation,
      dropped: row.dropped === undefined ? undefined : row.dropped - prior.dropped, implementation: row.implementation }];
  }).sort((a, b) => b.height - a.height);
}

async function measurements(sender, receiver, label, duration = 4500) {
  const [beforeA, beforeB] = await Promise.all([snapshot(sender, true), snapshot(receiver, false)]);
  await delay(duration);
  const [afterA, afterB] = await Promise.all([snapshot(sender, true), snapshot(receiver, false)]);
  const sent = layered(beforeA, afterA);
  const received = layered(beforeB, afterB);
  const top = received[0];
  const match = sent.find((entry) => top &&
    Math.abs(entry.width - top.width) <= 2 && Math.abs(entry.height - top.height) <= 2);
  const current = afterA.capture;
  const before = beforeA.capture;
  const captured = current ? {
    width: current.width, height: current.height,
    fps: before && Number.isFinite(current.frames) && Number.isFinite(before.frames)
      ? diff({ timestamp: before.timestamp, value: before.frames }, { timestamp: current.timestamp, value: current.frames })
      : current.reportedFps,
  } : null;
  const record = { label, captured, sent, received, receivedLayer: match?.rid ?? null,
    requestedQuality: afterB.requested, availableMbps: afterA.availableMbps,
    presentedFps: beforeB.presented && afterB.presented ? diff(beforeB.presented, afterB.presented) : null,
    audioPackets: Number.isFinite(beforeB.audioPackets) ? afterB.audioPackets - beforeB.audioPackets : null };
  console.log('METRICA ' + JSON.stringify(record));
  return record;
}

async function shareQuality({ sender, receiver, mode }) {
  const a = sender.page;
  const b = receiver.page;
  const recorded = [];
  const real = mode === 'windows';
  const baseline = mode === 'baseline';
  const controlled = Number(process.env.CALLMONT_QA_SHARE_CAPACITY || 0);
  const fpsFloor = Number(process.env.CALLMONT_QA_MIN_FPS || 0);
  const setCapacity = (bps) => b.evaluate((value) => room.simulateScenario('subscriber-bandwidth', value), bps);
  try {
    const windowTitle = real ? await nativeProbe(sender) : null;
    if (!real) await synthetic(a);
    await a.locator('#share-screen').evaluate((button) => button.click());
    if (real) {
      await a.getByRole('button', { name: windowTitle, exact: true }).click();
    } else {
      await a.locator('.source[data-screen="true"]').first().click();
      await a.locator('#share-audio').uncheck();
    }
    await a.locator('#start-capture').click({ timeout: 30000, noWaitAfter: true });
    await a.locator('#capture').waitFor({ state: 'hidden', timeout: 20000 });
    await b.waitForFunction(() => document.getElementById('screen-video').videoWidth > 0, null, { timeout: 20000 });
    if (controlled) {
      console.log('Capacidade de recepção configurada no LiveKit de teste:', controlled);
      await setCapacity(controlled);
    }
    const native = await receiver.app.browserWindow(b);
    if (real) {
      await sender.app.evaluate(() => globalThis.callmontQualityProbe?.setAlwaysOnTop(false));
      await native.evaluate((win) => { win.moveTop(); win.focus(); });
    }
    if (process.env.CALLMONT_QA_FULLSCREEN !== '1') {
      await delay(18000);
      recorded.push(await measurements(a, b, mode + '/embutida'));
      const size = await native.evaluate((win) => {
        win.unmaximize();
        win.setSize(760, 570);
        return win.getContentSize();
      });
      await b.waitForFunction(([width, height]) => Math.abs(innerWidth - width) <= 3 && Math.abs(innerHeight - height) <= 3, size);
      await delay(4000);
      recorded.push(await measurements(a, b, mode + '/janela-minima'));
    }
    await b.locator('#expand').click();
    await b.waitForFunction(() => document.fullscreenElement?.id === 'stage');
    if (!baseline) await b.locator('#screen-details').getByText(/fps na tela/).waitFor();
    await delay(real ? 12000 : 4000);
    const fullscreen = await measurements(a, b, mode + '/tela-cheia', real ? 10000 : undefined);
    recorded.push(fullscreen);
    await b.locator('#expand').click();
    await b.waitForFunction(() => !document.fullscreenElement);
    if (!real && !baseline) {
      // LiveKit's test-only scenario caps the SFU allocator for this subscriber, not the browser's HTTP traffic.
      await setCapacity(650_000);
      await delay(9000);
      recorded.push(await measurements(a, b, mode + '/banda-limitada'));
      await setCapacity(controlled);
      await delay(12000);
      recorded.push(await measurements(a, b, mode + '/recuperacao'));
    }
    await a.locator('#share-screen').click();
    await b.locator('#screen-video').waitFor({ state: 'hidden' });
    assert(recorded.every((record) => record.captured && record.received.length), 'Todas as janelas de medição devem conter vídeo real decodificado.');
    if (fpsFloor) {
      const decoded = fullscreen.received[0];
      assert(decoded.width === 1920 && decoded.height === 1080 &&
        decoded.fps >= fpsFloor && fullscreen.presentedFps >= fpsFloor,
      `A tela cheia precisa sustentar 1920 × 1080 e pelo menos ${fpsFloor} FPS decodificados e exibidos.`);
    }
    return recorded;
  } finally {
    if (real) await sender.app.evaluate(() => globalThis.callmontQualityProbe?.destroy()).catch(() => {});
  }
}

module.exports = { shareQuality };
