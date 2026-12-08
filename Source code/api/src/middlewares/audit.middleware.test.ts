import test from 'node:test';
import assert from 'node:assert/strict';
import { redactUrlCredentials, sanitizeAuditPayload } from './audit.middleware';

test('redactUrlCredentials masks embedded credentials in stream and HTTP URLs', () => {
  assert.equal(
    redactUrlCredentials('rtsp://admin:superSecret123@192.168.1.50:554/stream1'),
    'rtsp://[REDACTED]@192.168.1.50:554/stream1'
  );
  assert.equal(
    redactUrlCredentials('https://user:pass@example.com/hls/live.m3u8'),
    'https://[REDACTED]@example.com/hls/live.m3u8'
  );
  assert.equal(
    redactUrlCredentials('https://example.com/uploads/cert.pdf'),
    'https://example.com/uploads/cert.pdf'
  );
  assert.equal(
    redactUrlCredentials('/uploads/sample.jpg'),
    '/uploads/sample.jpg'
  );
});

test('sanitizeAuditPayload redacts sensitive keys and nested URL credentials', () => {
  const sanitized = sanitizeAuditPayload({
    name: 'Camera Vườn Xoài',
    username: 'cam_admin',
    password: 'PlaintextPassword!',
    oldPassword: 'old',
    newPassword: 'new',
    token: 'jwt-secret-token',
    ingest_key: 'ingest-123',
    ingest_key_hash: 'hash-456',
    resetPasswordToken: 'reset-789',
    source_url: 'rtsp://farmer:pass123@10.0.0.5:554/ch1',
    nested: {
      password: 'nested-password',
      cameras: [
        {
          name: 'Cam 1',
          stream_url: 'http://cam:secret@10.0.0.6/mjpeg',
          username: 'cam-user',
        },
      ],
    },
  });

  assert.ok(sanitized);
  assert.equal(sanitized.name, 'Camera Vườn Xoài');
  assert.equal(sanitized.username, '[REDACTED]');
  assert.equal(sanitized.password, '[REDACTED]');
  assert.equal(sanitized.oldPassword, '[REDACTED]');
  assert.equal(sanitized.newPassword, '[REDACTED]');
  assert.equal(sanitized.token, '[REDACTED]');
  assert.equal(sanitized.ingest_key, '[REDACTED]');
  assert.equal(sanitized.ingest_key_hash, '[REDACTED]');
  assert.equal(sanitized.resetPasswordToken, '[REDACTED]');
  assert.equal(sanitized.source_url, 'rtsp://[REDACTED]@10.0.0.5:554/ch1');

  const nested = sanitized.nested as Record<string, unknown>;
  assert.equal(nested.password, '[REDACTED]');
  const cameras = nested.cameras as Array<Record<string, unknown>>;
  assert.equal(cameras[0].name, 'Cam 1');
  assert.equal(cameras[0].stream_url, 'http://[REDACTED]@10.0.0.6/mjpeg');
  assert.equal(cameras[0].username, '[REDACTED]');
});

test('sanitizeAuditPayload returns undefined for non-object inputs', () => {
  assert.equal(sanitizeAuditPayload(null), undefined);
  assert.equal(sanitizeAuditPayload(undefined), undefined);
  assert.equal(sanitizeAuditPayload(['a', 'b']), undefined);
  assert.equal(sanitizeAuditPayload('raw-string'), undefined);
});
