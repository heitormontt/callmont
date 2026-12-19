const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

const scene = '<style>html,body{margin:0;background:#0b1b26;overflow:hidden}canvas{width:100vw;height:100vh}</style><canvas id="source" width="1920" height="1080"></canvas>';

function animateCanvas(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const texture = new OffscreenCanvas(560, 336);
  const pattern = texture.getContext('2d', { alpha: false });
  pattern.fillStyle = '#123442';
  pattern.fillRect(0, 0, texture.width, texture.height);
  for (let y = 0; y < texture.height; y += 32) {
    for (let x = 0; x < texture.width; x += 32) {
      const hue = (x * 11 + y * 3) % 360;
      const light = 22 + ((x ^ y) & 95) / 3;
      pattern.fillStyle = 'hsl(' + hue + ' 61% ' + light + '%)';
      pattern.fillRect(x, y, 30, 30);
    }
  }
  let tick = 0;
  let then = -Infinity;
  function frame(now) {
    requestAnimationFrame(frame);
    if (now - then < 12) return;
    then = now;
    tick++;
    ctx.fillStyle = '#0b1b26';
    ctx.fillRect(0, 0, 1920, 1080);
    const offset = 580 + Math.round(130 * (1 + Math.sin(tick / 46)));
    ctx.drawImage(texture, offset, 360);
    ctx.fillStyle = '#6ef0f6';
    ctx.fillRect(120, 940, 45 + 7 * (tick % 160), 13);
  }
  requestAnimationFrame(frame);
}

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
  return app.evaluate(async ({ BrowserWindow, screen }, { scene, animate }) => {
    const bounds = screen.getPrimaryDisplay().bounds;
    const probe = new BrowserWindow({
      ...bounds, title: 'Callmont — fonte de teste 1080p', frame: false, focusable: false,
      skipTaskbar: true, show: false, webPreferences: { backgroundThrottling: false },
    });
    globalThis.callmontQualityProbe = probe;
    probe.setAlwaysOnTop(true, 'screen-saver');
    probe.setIgnoreMouseEvents(true);
    await probe.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<title>Callmont — fonte de teste 1080p</title>' + scene));
    await probe.webContents.executeJavaScript('(' + animate + ')(document.querySelector("#source")); void 0');
    probe.showInactive();
    return probe.getTitle();
  }, { scene, animate: animateCanvas.toString() });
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
    return {
      capture: outbound && capture ? { width: capture.width || settings.width, height: capture.height || settings.height,
        frames: capture.frames, reportedFps: capture.framesPerSecond, timestamp: capture.timestamp } : null,
      requested: outbound ? null : peer?.getTrackPublication('screen_share')?.videoQuality,
      audioPackets: audio?.packetsReceived,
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
  const setCapacity = (bps) => b.evaluate((value) => room.simulateScenario('subscriber-bandwidth', value), bps);
  let windowTitle;
  try {
    if (real) windowTitle = await nativeProbe(sender);
    else await synthetic(a);
    await a.locator('#share-screen').click();
    if (real) await a.getByRole('button', { name: windowTitle, exact: true }).click();
    else {
      await a.locator('.source[data-screen="true"]').first().click();
      await a.locator('#share-audio').uncheck();
    }
    await a.locator('#start-capture').click();
    await a.locator('#capture').waitFor({ state: 'hidden', timeout: 20000 });
    await b.waitForFunction(() => document.getElementById('screen-video').videoWidth > 0, null, { timeout: 20000 });
    if (controlled) {
      console.log('Capacidade de recepção configurada no LiveKit de teste:', controlled);
      await setCapacity(controlled);
    }
    if (real) await sender.app.evaluate(() => globalThis.callmontQualityProbe?.showInactive());
    await delay(18000);
    recorded.push(await measurements(a, b, mode + '/embutida'));
    const native = await receiver.app.browserWindow(b);
    const size = await native.evaluate((win) => { win.setSize(760, 570); return win.getContentSize(); });
    await b.waitForFunction(([width, height]) => Math.abs(innerWidth - width) <= 3 && Math.abs(innerHeight - height) <= 3, size);
    await delay(4000);
    recorded.push(await measurements(a, b, mode + '/janela-minima'));
    await b.locator('#expand').click();
    await b.waitForFunction(() => document.fullscreenElement?.id === 'stage');
    await delay(4000);
    recorded.push(await measurements(a, b, mode + '/tela-cheia'));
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
    return recorded;
  } finally {
    if (real) await sender.app.evaluate(() => globalThis.callmontQualityProbe?.destroy()).catch(() => {});
  }
}

module.exports = { shareQuality };
