import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { ICamera } from '../models/Camera';
import {
  captureFrameWithFfmpeg,
  resolveCameraFrameInput,
  resolveCameraFrameInputs,
} from './cameraFrame.service';
import { redactUrlCredentials } from '../utils/urlValidation';

test('camera frame inputs prefer authenticated source then MediaMTX fallback', () => {
  const camera = {
    source_url: 'rtsp://10.0.0.20/live',
    username: 'farm user',
    password: 'p@ss',
    stream_path: 'greenhouse-a',
    playback_url: 'http://localhost:8889/greenhouse-a',
  } as ICamera;

  const inputs = resolveCameraFrameInputs(camera);
  assert.equal(inputs[0], 'rtsp://farm%20user:p%40ss@10.0.0.20/live');
  assert.match(inputs[1], /\/greenhouse-a$/);
  assert.equal(inputs[2], camera.playback_url);
});

test('non-mediamtx cameras do not probe MediaMTX RTSP path even when stream_path is set', () => {
  const mjpegCam = {
    source_type: 'mjpeg',
    stream_path: 'cam-abc123',
    playback_url: 'https://example.com/live.mjpg',
  } as ICamera;
  assert.deepEqual(resolveCameraFrameInputs(mjpegCam), ['https://example.com/live.mjpg']);

  const phoneCam = {
    source_type: 'phone',
    stream_path: 'cam-phone1',
    playback_url: 'PHONE://CAM-PHONE1',
  } as ICamera;
  assert.deepEqual(resolveCameraFrameInputs(phoneCam), []);
  assert.throws(
    () => resolveCameraFrameInput(phoneCam),
    (error: any) => error?.code === 'CAMERA_FRAME_SOURCE_REQUIRED'
  );
});

test('redactUrlCredentials masks userinfo even with @ in password without touching query emails', () => {
  assert.equal(
    redactUrlCredentials('rtsp://admin:p@ss!word@10.0.0.9:554/stream1: Connection refused'),
    'rtsp://[REDACTED]@10.0.0.9:554/stream1: Connection refused'
  );
  assert.equal(
    redactUrlCredentials('https://example.com?contact=farmer@agritrace.vn'),
    'https://example.com?contact=farmer@agritrace.vn'
  );
});

test('phone-only camera requires a pushed frame instead of FFmpeg capture', () => {
  assert.throws(
    () => resolveCameraFrameInput({ playback_url: 'phone://CAM-TEST' } as ICamera),
    (error: any) => error?.code === 'CAMERA_FRAME_SOURCE_REQUIRED'
  );
});

test('captureFrameWithFfmpeg re-validates camera URLs against SSRF/forbidden protocols and disables HTTP redirects', async () => {
  await assert.rejects(
    () =>
      captureFrameWithFfmpeg({
        source_type: 'mjpeg',
        playback_url: 'http://169.254.169.254/latest/meta-data/',
      } as ICamera),
    (error: any) => error?.statusCode === 400 && error?.code === 'FORBIDDEN_CAMERA_HOST'
  );

  await assert.rejects(
    () =>
      captureFrameWithFfmpeg({
        source_type: 'mjpeg',
        playback_url: 'http://agritrace-api-1:5000/',
      } as ICamera),
    (error: any) => error?.statusCode === 400 && error?.code === 'FORBIDDEN_CAMERA_HOST'
  );

  await assert.rejects(
    () =>
      captureFrameWithFfmpeg({
        source_type: 'mjpeg',
        playback_url: 'file:///etc/passwd',
      } as ICamera),
    (error: any) => error?.statusCode === 400 && error?.code === 'INVALID_CAMERA_PROTOCOL'
  );

  // HTTP 302 redirect must NOT be followed by FFmpeg (-max_redirects 0)
  let targetHitCount = 0;
  const targetServer = http.createServer((_req, res) => {
    targetHitCount += 1;
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('should-not-be-reached');
  });
  await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
  const targetPort = (targetServer.address() as AddressInfo).port;

  const redirectServer = http.createServer((_req, res) => {
    res.writeHead(302, { Location: `http://127.0.0.1:${targetPort}/secret` });
    res.end();
  });
  await new Promise<void>((resolve) => redirectServer.listen(0, '127.0.0.1', resolve));
  const redirectPort = (redirectServer.address() as AddressInfo).port;

  try {
    await assert.rejects(
      () =>
        captureFrameWithFfmpeg({
          source_type: 'mjpeg',
          playback_url: `http://127.0.0.1:${redirectPort}/redirect`,
        } as ICamera),
      (error: any) =>
        error?.statusCode === 400 &&
        ['CAMERA_FRAME_CAPTURE_FAILED', 'FFMPEG_UNAVAILABLE'].includes(error?.code)
    );
    assert.equal(targetHitCount, 0);
  } finally {
    await new Promise<void>((resolve) => redirectServer.close(() => resolve()));
    await new Promise<void>((resolve) => targetServer.close(() => resolve()));
  }
});
