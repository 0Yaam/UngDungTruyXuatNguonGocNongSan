import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { UPLOAD_DIR } from '../config/upload';
import { fetchSnapshot, validateCameraFrame } from './cameraTask.service';

const startHttpServer = async (handler: http.RequestListener) => {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  return { server, port, url: `http://127.0.0.1:${port}`, close };
};

test('fetchSnapshot blocks 302 redirects to forbidden internal and metadata hosts', async () => {
  const forbiddenTargets = [
    'http://169.254.169.254/latest/meta-data/',
    '//169.254.169.254/latest/meta-data/',
    'http://api:5000/api/v1/admin/users',
    'http://agritrace-api-1:5000/',
    '//agritrace-mediamtx-1:9997/v3/config/paths/list',
    'http://127.0.0.1:5000/',
    'http://web/',
    'http://metadata.goog/computeMetadata/v1/',
    'http://[::ffff:169.254.169.254]/latest/meta-data/',
    'http://[::ffff:0:169.254.169.254]/latest/meta-data/',
    'http://[fe80::1]/secret',
    'http://[::]:5000/',
    'http://0.0.0.0:5000/',
    'http://mediamtx:9997/v3/config/paths/list',
  ];

  let nextLocation = forbiddenTargets[0];
  const mock = await startHttpServer((_req, res) => {
    res.writeHead(302, { Location: nextLocation });
    res.end();
  });

  try {
    for (const target of forbiddenTargets) {
      nextLocation = target;
      await assert.rejects(
        () =>
          fetchSnapshot({
            code: 'CAM-SSRF',
            source_type: 'mjpeg',
            snapshot_url: `${mock.url}/redirect`,
          }),
        (error: any) => error?.statusCode === 400 && error?.code === 'FORBIDDEN_CAMERA_HOST',
        `Expected FORBIDDEN_CAMERA_HOST when redirected to ${target}`
      );
    }
  } finally {
    await mock.close();
  }
});

test('fetchSnapshot strips Authorization Basic header on cross-origin 302 redirect but keeps it on same-origin redirect', async () => {
  const validJpeg = await sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 20, g: 140, b: 20 } },
  })
    .jpeg()
    .toBuffer();

  const receivedTargetAuth: Array<string | undefined> = [];
  const targetServer = await startHttpServer((req, res) => {
    receivedTargetAuth.push(req.headers.authorization);
    res.writeHead(200, { 'Content-Type': 'image/jpeg' });
    res.end(validJpeg);
  });

  const receivedOriginAuth: Array<string | undefined> = [];
  const originServer = await startHttpServer((req, res) => {
    receivedOriginAuth.push(req.headers.authorization);
    if (req.url === '/cross-origin') {
      res.writeHead(302, { Location: `${targetServer.url}/snap.jpg` });
      res.end();
      return;
    }
    if (req.url === '/same-origin') {
      res.writeHead(302, { Location: '/final.jpg' });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'image/jpeg' });
    res.end(validJpeg);
  });

  try {
    // 1. Cross-origin 302 redirect (different port => different origin) MUST strip Authorization
    const cross = await fetchSnapshot({
      code: 'CAM-AUTH',
      source_type: 'mjpeg',
      snapshot_url: `${originServer.url}/cross-origin`,
      username: 'camuser',
      password: 'secret-password',
    });
    assert.ok(cross.buffer.length > 0);
    assert.equal(receivedOriginAuth.length, 1);
    assert.ok(receivedOriginAuth[0]?.startsWith('Basic '));
    assert.equal(receivedTargetAuth.length, 1);
    assert.equal(receivedTargetAuth[0], undefined);

    // 2. Same-origin 302 redirect preserves Authorization
    receivedOriginAuth.length = 0;
    const same = await fetchSnapshot({
      code: 'CAM-AUTH',
      source_type: 'mjpeg',
      snapshot_url: `${originServer.url}/same-origin`,
      username: 'camuser',
      password: 'secret-password',
    });
    assert.ok(same.buffer.length > 0);
    assert.equal(receivedOriginAuth.length, 2);
    assert.ok(receivedOriginAuth[0]?.startsWith('Basic '));
    assert.ok(receivedOriginAuth[1]?.startsWith('Basic '));
  } finally {
    await originServer.close();
    await targetServer.close();
  }
});

test('fetchSnapshot rejects oversized chunked responses without Content-Length and aborts stream early', async () => {
  const maxBytes = 64 * 1024; // 64 KB limit for fast, deterministic streaming test
  const chunk = Buffer.alloc(16 * 1024, 0x41); // 16 KB chunks
  let chunksWritten = 0;
  let streamAborted = false;

  const mock = await startHttpServer((_req, res) => {
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Transfer-Encoding': 'chunked',
    });
    const timer = setInterval(() => {
      if (res.destroyed || res.writableEnded) {
        clearInterval(timer);
        return;
      }
      chunksWritten += 1;
      res.write(chunk);
      if (chunksWritten >= 100) {
        clearInterval(timer);
        res.end();
      }
    }, 5);
    res.on('close', () => {
      streamAborted = true;
      clearInterval(timer);
    });
  });

  try {
    await assert.rejects(
      () =>
        fetchSnapshot(
          {
            code: 'CAM-CHUNKED',
            source_type: 'mjpeg',
            snapshot_url: `${mock.url}/stream`,
          },
          maxBytes
        ),
      (error: any) =>
        error?.statusCode === 400 &&
        error?.code === 'CAMERA_SNAPSHOT_FAILED' &&
        /vượt quá giới hạn dung lượng/.test(error?.message || '')
    );
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(streamAborted, true);
    // Must abort well before all 100 chunks (1.6 MB) are written
    assert.ok(chunksWritten < 40, `Expected early abort, but server wrote ${chunksWritten} chunks`);
  } finally {
    await mock.close();
  }
});

test('validateCameraFrame rejects corrupt or empty buffers with HTTP 400 INVALID_CAMERA_FRAME and accepts valid images', async () => {
  await assert.rejects(
    () => validateCameraFrame(Buffer.from('not-an-image')),
    (error: any) => error?.statusCode === 400 && error?.code === 'INVALID_CAMERA_FRAME'
  );

  await assert.rejects(
    () => validateCameraFrame(Buffer.alloc(0)),
    (error: any) => error?.statusCode === 400 && error?.code === 'INVALID_CAMERA_FRAME'
  );

  // Truncated JPEG header with invalid payload
  await assert.rejects(
    () => validateCameraFrame(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])),
    (error: any) => error?.statusCode === 400 && error?.code === 'INVALID_CAMERA_FRAME'
  );

  // SVG must be rejected (only raster JPEG/PNG/WebP allowed)
  await assert.rejects(
    () =>
      validateCameraFrame(
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="red"/></svg>')
      ),
    (error: any) => error?.statusCode === 400 && error?.code === 'INVALID_CAMERA_FRAME'
  );

  const validPng = await sharp({
    create: { width: 24, height: 24, channels: 3, background: { r: 30, g: 150, b: 40 } },
  })
    .png()
    .toBuffer();
  const normalized = await validateCameraFrame(validPng);
  assert.ok(normalized.length > 0);
  const meta = await sharp(normalized).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.equal(meta.width, 24);
  assert.equal(meta.height, 24);
});

test('fetchSnapshot never re-attaches Authorization after a cross-origin bounce and rejects >3 redirect hops', async () => {
  const validJpeg = await sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 10, g: 130, b: 20 } },
  })
    .jpeg()
    .toBuffer();

  const receivedOriginHeaders: Array<{ url?: string; auth?: string }> = [];
  let bounceTargetUrl = '';
  const bounceServer = await startHttpServer((_req, res) => {
    res.writeHead(302, { Location: bounceTargetUrl });
    res.end();
  });

  const originServer = await startHttpServer((req, res) => {
    receivedOriginHeaders.push({ url: req.url, auth: req.headers.authorization });
    if (req.url === '/bounce-start') {
      res.writeHead(302, { Location: `${bounceServer.url}/bounce` });
      res.end();
      return;
    }
    if (req.url?.startsWith('/hop/')) {
      const hop = Number(req.url.split('/')[2] || 0);
      res.writeHead(302, { Location: `/hop/${hop + 1}` });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'image/jpeg' });
    res.end(validJpeg);
  });
  bounceTargetUrl = `${originServer.url}/final.jpg`;

  try {
    const res = await fetchSnapshot({
      code: 'CAM-BOUNCE',
      source_type: 'mjpeg',
      snapshot_url: `${originServer.url}/bounce-start`,
      username: 'camuser',
      password: 'secret-password',
    });
    assert.ok(res.buffer.length > 0);
    assert.equal(receivedOriginHeaders.length, 2);
    assert.ok(receivedOriginHeaders[0].auth?.startsWith('Basic '));
    assert.equal(receivedOriginHeaders[1].url, '/final.jpg');
    assert.equal(receivedOriginHeaders[1].auth, undefined);

    await assert.rejects(
      () =>
        fetchSnapshot({
          code: 'CAM-HOPS',
          source_type: 'mjpeg',
          snapshot_url: `${originServer.url}/hop/0`,
        }),
      (error: any) =>
        error?.statusCode === 400 &&
        error?.code === 'CAMERA_SNAPSHOT_FAILED' &&
        /Chuyển hướng không hợp lệ/.test(error?.message || '')
    );
  } finally {
    await originServer.close();
    await bounceServer.close();
  }
});

test('fetchSnapshot reads safe local /uploads snapshots and blocks traversal, symlinks, missing, and oversized files', async () => {
  const validJpeg = await sharp({
    create: { width: 20, height: 20, channels: 3, background: { r: 25, g: 145, b: 35 } },
  })
    .jpeg()
    .toBuffer();

  const tempDirName = `camera-task-local-test-${process.pid}-${Date.now()}`;
  const tempDir = path.join(UPLOAD_DIR, tempDirName);
  const sampleFile = path.join(tempDir, 'leaf.jpg');
  const symlinkFile = path.join(tempDir, 'escape-link.jpg');
  const danglingSymlinkFile = path.join(tempDir, 'dangling-escape-link.jpg');
  const dirSymlink = path.join(tempDir, 'escape-dir');
  const danglingDirSymlink = path.join(tempDir, 'dangling-escape-dir');
  const indirectEscapeSymlink = path.join(tempDir, 'indirect-escape-link.jpg');
  const indirectDanglingDirSymlink = path.join(tempDir, 'indirect-dangling-dir-link.jpg');
  const loopLinkA = path.join(tempDir, 'loop-a.jpg');
  const loopLinkB = path.join(tempDir, 'loop-b.jpg');
  const insideDanglingSymlink = path.join(tempDir, 'inside-dangling.jpg');
  const outsideTarget = path.join(os.tmpdir(), `agritrace-camera-escape-${process.pid}-${Date.now()}.txt`);
  const danglingOutsideTarget = path.join(
    os.tmpdir(),
    `agritrace-camera-dangling-${process.pid}-${Date.now()}.txt`
  );
  const danglingOutsideDir = path.join(
    os.tmpdir(),
    `agritrace-camera-dangling-dir-${process.pid}-${Date.now()}`
  );
  await fs.mkdir(tempDir, { recursive: true });
  await fs.writeFile(sampleFile, validJpeg);
  await fs.writeFile(outsideTarget, 'outside-secret');

  try {
    const ok = await fetchSnapshot({
      code: 'CAM-LOCAL-OK',
      source_type: 'mjpeg',
      snapshot_url: `/uploads/${tempDirName}/leaf.jpg`,
    });
    assert.equal(ok.originalname, 'leaf.jpg');
    assert.deepEqual(ok.buffer, validJpeg);

    // Oversized local file rejected with CAMERA_SNAPSHOT_FAILED
    await assert.rejects(
      () =>
        fetchSnapshot(
          {
            code: 'CAM-LOCAL-BIG',
            source_type: 'mjpeg',
            snapshot_url: `/uploads/${tempDirName}/leaf.jpg`,
          },
          Math.max(1, validJpeg.length - 10)
        ),
      (error: any) =>
        error?.statusCode === 400 &&
        error?.code === 'CAMERA_SNAPSHOT_FAILED' &&
        /vượt quá giới hạn dung lượng/.test(error?.message || '')
    );

    // Missing local file rejected cleanly
    await assert.rejects(
      () =>
        fetchSnapshot({
          code: 'CAM-LOCAL-MISSING',
          source_type: 'mjpeg',
          snapshot_url: `/uploads/${tempDirName}/does-not-exist.jpg`,
        }),
      (error: any) => error?.statusCode === 400 && error?.code === 'CAMERA_SNAPSHOT_FAILED'
    );

    // Path traversal / smuggling rejected with 400
    for (const badPath of [
      '/uploads/../package.json',
      '/uploads/%2e%2e/package.json',
      `/uploads/${tempDirName}/leaf.jpg?foo=1`,
      `/uploads/${tempDirName}/..%2fleaf.jpg`,
    ]) {
      await assert.rejects(
        () =>
          fetchSnapshot({
            code: 'CAM-LOCAL-BAD',
            source_type: 'mjpeg',
            snapshot_url: badPath,
          }),
        (error: any) => error?.statusCode === 400 && error?.code === 'INVALID_CAMERA_URL',
        `Expected HTTP 400 INVALID_CAMERA_URL for bad local snapshot path ${badPath}`
      );
    }

    // Symlinks escaping UPLOAD_DIR (direct, dangling, indirect chained, directory escape, and loops) must be rejected
    let symlinkCreated = false;
    try {
      await fs.symlink(outsideTarget, symlinkFile);
      await fs.symlink(danglingOutsideTarget, danglingSymlinkFile);
      await fs.symlink(os.tmpdir(), dirSymlink, 'dir');
      await fs.symlink(danglingOutsideDir, danglingDirSymlink, 'dir');
      await fs.symlink('escape-dir/no-such-subdir/secret.jpg', indirectEscapeSymlink);
      await fs.symlink('dangling-escape-dir/secret.jpg', indirectDanglingDirSymlink);
      await fs.symlink('loop-b.jpg', loopLinkA);
      await fs.symlink('loop-a.jpg', loopLinkB);
      await fs.symlink('missing-inside.jpg', insideDanglingSymlink);
      symlinkCreated = true;
    } catch (err: any) {
      if (process.platform !== 'win32' || (err?.code !== 'EPERM' && err?.code !== 'EACCES')) {
        throw err;
      }
      // Skip symlink sub-check on Windows filesystems where unprivileged symlink creation is disallowed
    }
    if (symlinkCreated) {
      for (const escapeUrl of [
        `/uploads/${tempDirName}/escape-link.jpg`,
        `/uploads/${tempDirName}/dangling-escape-link.jpg`,
        `/uploads/${tempDirName}/escape-dir/${path.basename(outsideTarget)}`,
        `/uploads/${tempDirName}/escape-dir/does-not-exist.jpg`,
        `/uploads/${tempDirName}/escape-dir/no-such-subdir/secret.jpg`,
        `/uploads/${tempDirName}/dangling-escape-dir/secret.jpg`,
        `/uploads/${tempDirName}/indirect-escape-link.jpg`,
        `/uploads/${tempDirName}/indirect-dangling-dir-link.jpg`,
        `/uploads/${tempDirName}/loop-a.jpg`,
      ]) {
        await assert.rejects(
          () =>
            fetchSnapshot({
              code: 'CAM-LOCAL-SYMLINK',
              source_type: 'mjpeg',
              snapshot_url: escapeUrl,
            }),
          (error: any) => error?.statusCode === 400 && error?.code === 'INVALID_CAMERA_URL',
          `Expected HTTP 400 INVALID_CAMERA_URL for escaping symlink ${escapeUrl}`
        );
      }

      // A dangling symlink that stays strictly inside UPLOAD_DIR is missing (not an escape)
      await assert.rejects(
        () =>
          fetchSnapshot({
            code: 'CAM-LOCAL-DANGLING-INSIDE',
            source_type: 'mjpeg',
            snapshot_url: `/uploads/${tempDirName}/inside-dangling.jpg`,
          }),
        (error: any) => error?.statusCode === 400 && error?.code === 'CAMERA_SNAPSHOT_FAILED'
      );
    }

    // Internal HTTP loopback URL must still be rejected as FORBIDDEN_CAMERA_HOST
    await assert.rejects(
      () =>
        fetchSnapshot({
          code: 'CAM-LOOPBACK-HTTP',
          source_type: 'mjpeg',
          snapshot_url: `http://127.0.0.1:5000/uploads/${tempDirName}/leaf.jpg`,
        }),
      (error: any) => error?.statusCode === 400 && error?.code === 'FORBIDDEN_CAMERA_HOST'
    );
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    await fs.rm(outsideTarget, { force: true }).catch(() => undefined);
  }
});
