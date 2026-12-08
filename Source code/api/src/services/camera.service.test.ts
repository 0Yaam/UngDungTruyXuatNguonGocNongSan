import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafeCameraHttpTarget,
  assertSafeCameraHttpUrl,
  toCameraResponse,
} from './camera.service';

test('camera status follows enabled, override and heartbeat rules', () => {
  assert.equal(toCameraResponse({ is_enabled: false, status_override: 'auto' }).status, 'offline');
  assert.equal(toCameraResponse({ is_enabled: true, status_override: 'maintenance' }).status, 'maintenance');
  assert.equal(
    toCameraResponse({ is_enabled: true, status_override: 'auto', last_seen: new Date() }).status,
    'online'
  );
});

test('camera response never leaks ingest credentials', () => {
  const response = toCameraResponse({
    is_enabled: true,
    status_override: 'auto',
    ingest_key_hash: 'secret',
    source_url: 'rtsp://secret',
    username: 'user',
    password: 'pass',
  });
  assert.equal(response.ingest_key_hash, undefined);
  assert.equal(response.source_url, undefined);
  assert.equal(response.password, undefined);
});

test('camera response attaches MediaMTX stream_urls only for mediamtx cameras', () => {
  const mediamtx = toCameraResponse({
    is_enabled: true,
    status_override: 'auto',
    source_type: 'mediamtx',
    stream_path: 'greenhouse-1',
    playback_url: 'http://localhost:8889/greenhouse-1',
  });
  assert.ok(mediamtx.stream_urls?.webrtc?.endsWith('/greenhouse-1'));
  assert.ok(mediamtx.stream_urls?.hls?.endsWith('/greenhouse-1/index.m3u8'));

  for (const sourceType of ['mjpeg', 'hls', 'webrtc', 'phone'] as const) {
    const nonMediaMtx = toCameraResponse({
      is_enabled: true,
      status_override: 'auto',
      source_type: sourceType,
      stream_path: 'cam-1234',
      playback_url: sourceType === 'phone' ? 'phone://CAM-1234' : 'https://example.com/stream.mjpg',
    });
    assert.equal(nonMediaMtx.stream_urls, undefined);
  }
});

test('assertSafeCameraHttpUrl blocks Docker internal services, link-local, metadata, and IPv6/IPv4-mapped SSRF hosts', () => {
  const blockedUrls = [
    'http://api:5000/api/v1/admin/users',
    'http://web/',
    'http://mongo:27017/',
    'http://blockchain:8545/',
    'http://agritrace-api-1:5000/',
    'http://agritrace-web-1/',
    'http://agritrace-mongo-1:27017/',
    'http://agritrace-blockchain-1:8545/',
    'http://agritrace-mediamtx-1:9997/v3/config/paths/list',
    'http://mediamtx:9997/v3/config/paths/list',
    'http://mediamtx.:9997/v3/config/paths/list',
    'http://127.0.0.1:5000/',
    'http://localhost:5000/',
    'http://[::1]:5000/',
    'http://[::ffff:127.0.0.1]:5000/',
    'http://127.0.0.1:9997/v3/config/paths/list',
    'http://localhost:9997/v3/config/paths/list',
    'http://host.docker.internal:5000/',
    'http://gateway.docker.internal/',
    'http://169.254.169.254/latest/meta-data/',
    'http://169.254.0.1/status',
    'http://169.254.255.254/status',
    'http://0.0.0.0:5000/',
    'http://0.1.2.3/',
    'http://metadata.goog/computeMetadata/v1/',
    'http://sub.metadata.goog/computeMetadata/v1/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://metadata.internal/computeMetadata/v1/',
    'http://metadata.goog./',
    'http://[::]:5000/',
    'http://[0:0:0:0:0:0:0:0]/',
    'http://[::ffff:169.254.169.254]/latest/meta-data/',
    'http://[::ffff:0:169.254.169.254]/latest/meta-data/',
    'http://[::ffff:169.254.1.2]/',
    'http://[::ffff:0.0.0.0]/',
    'http://[64:ff9b::169.254.169.254]/',
    'http://[64:ff9b:1::169.254.169.254]/',
    'http://[fe80::1]/',
    'http://[febf::abcd]/',
    'http://[fd00:ec2::254]/latest/meta-data/',
  ];

  for (const url of blockedUrls) {
    assert.throws(
      () => assertSafeCameraHttpUrl(url, 'URL snapshot'),
      (error: any) => error?.code === 'FORBIDDEN_CAMERA_HOST',
      `Expected FORBIDDEN_CAMERA_HOST for ${url}`
    );
  }

  for (const allowed of [
    'https://example.com/snapshot.jpg',
    'http://127.0.0.1:8080/snapshot.jpg',
    'http://localhost:8889/cam-1',
    'http://[::1]:8889/cam-1',
    'http://mediamtx:8888/cam-1/index.m3u8',
  ]) {
    assert.ok(assertSafeCameraHttpUrl(allowed, 'URL snapshot'));
  }
});

test('assertSafeCameraHttpTarget validates resolved IP targets cleanly', async () => {
  await assert.rejects(
    () => assertSafeCameraHttpTarget('http://127.0.0.1:5000/', 'URL snapshot'),
    (error: any) => error?.code === 'FORBIDDEN_CAMERA_HOST'
  );
  await assert.rejects(
    () => assertSafeCameraHttpTarget('http://agritrace-mediamtx-1:9997/v3/config/paths/list', 'URL snapshot'),
    (error: any) => error?.code === 'FORBIDDEN_CAMERA_HOST'
  );
  const ok = await assertSafeCameraHttpTarget('http://127.0.0.1:8080/snapshot.jpg', 'URL snapshot');
  assert.equal(ok.hostname, '127.0.0.1');
});
