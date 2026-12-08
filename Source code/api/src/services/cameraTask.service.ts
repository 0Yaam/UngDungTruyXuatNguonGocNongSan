import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import Camera from '../models/Camera';
import CameraTaskRun from '../models/CameraTaskRun';
import env from '../config/env';
import { UPLOAD_DIR, UPLOAD_PATH } from '../config/upload';
import { BadRequestError } from '../utils/errors';
import { redactUrlCredentials, validateSafeDocumentUrl } from '../utils/urlValidation';
import { captureFrameWithFfmpeg } from './cameraFrame.service';
import { assertSafeCameraHttpTarget, getCamera } from './camera.service';
import { getCameraTask, listRegisteredCameraTasks } from './cameraTasks';
import { createNotification } from './notification.service';
import { getLatestPhoneCameraFrame } from './phoneCameraStream.service';

export const listCameraTasks = () => listRegisteredCameraTasks();

const readResponseBufferWithLimit = async (
  response: Response,
  maxBytes: number,
  controller: AbortController
): Promise<Buffer> => {
  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('Frame vượt quá giới hạn dung lượng');
  }
  if (!response.body) {
    throw new Error('Frame không hợp lệ');
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || !value.byteLength) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        controller.abort();
        throw new Error('Frame vượt quá giới hạn dung lượng');
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    reader.releaseLock();
  }

  if (!totalBytes) {
    throw new Error('Frame không hợp lệ');
  }
  return Buffer.concat(chunks, totalBytes);
};

const isPathInsideRoot = (targetPath: string, rootPrefix: string): boolean => {
  if (process.platform === 'win32') {
    return targetPath.toLowerCase().startsWith(rootPrefix.toLowerCase());
  }
  return targetPath.startsWith(rootPrefix);
};

const isPathEqualOrInsideRoot = (
  targetPath: string,
  uploadRoot: string,
  rootPrefix: string
): boolean => {
  if (process.platform === 'win32') {
    const lower = targetPath.toLowerCase();
    return lower === uploadRoot.toLowerCase() || lower.startsWith(rootPrefix.toLowerCase());
  }
  return targetPath === uploadRoot || targetPath.startsWith(rootPrefix);
};

const MAX_SYMLINK_HOPS = 40;

const assertNoEscapingSymlink = async (
  uploadRoot: string,
  rootPrefix: string,
  relativeSegments: string[]
) => {
  let current = uploadRoot;
  const queue = [...relativeSegments];
  let hops = 0;

  while (queue.length > 0) {
    const segment = queue.shift()!;
    const next = path.resolve(current, segment);
    if (!isPathEqualOrInsideRoot(next, uploadRoot, rootPrefix)) {
      throw new BadRequestError('URL snapshot không hợp lệ', 'INVALID_CAMERA_URL');
    }

    let entryStat: Awaited<ReturnType<typeof fs.lstat>>;
    try {
      entryStat = await fs.lstat(next);
    } catch (err: any) {
      if (err?.code === 'ELOOP') {
        throw new BadRequestError('URL snapshot không hợp lệ', 'INVALID_CAMERA_URL');
      }
      return;
    }

    if (!entryStat.isSymbolicLink()) {
      current = next;
      continue;
    }

    hops += 1;
    if (hops > MAX_SYMLINK_HOPS) {
      throw new BadRequestError('URL snapshot không hợp lệ', 'INVALID_CAMERA_URL');
    }

    let linkTarget: string;
    try {
      linkTarget = await fs.readlink(next);
    } catch {
      return;
    }

    const resolved = path.resolve(path.dirname(next), linkTarget);
    const allowedTarget =
      queue.length === 0
        ? isPathInsideRoot(resolved, rootPrefix)
        : isPathEqualOrInsideRoot(resolved, uploadRoot, rootPrefix);
    if (!allowedTarget) {
      throw new BadRequestError('URL snapshot không hợp lệ', 'INVALID_CAMERA_URL');
    }

    const relFromRoot = path.relative(uploadRoot, resolved);
    const expandedSegments = relFromRoot
      .split(path.sep)
      .filter((part) => Boolean(part) && part !== '.');
    queue.unshift(...expandedSegments);
    current = uploadRoot;
  }
};

const readLocalUploadSnapshot = async (
  snapshotUrl: string,
  maxBytes: number,
  fallbackName: string
) => {
  let safePath: string | undefined;
  try {
    safePath = validateSafeDocumentUrl(snapshotUrl, 'URL snapshot không hợp lệ');
  } catch {
    throw new BadRequestError('URL snapshot không hợp lệ', 'INVALID_CAMERA_URL');
  }
  if (!safePath || !safePath.startsWith('/uploads/')) {
    throw new BadRequestError('URL snapshot không hợp lệ', 'INVALID_CAMERA_URL');
  }

  let uploadRoot: string;
  try {
    uploadRoot = await fs.realpath(UPLOAD_DIR);
  } catch {
    throw new BadRequestError('Không thể lấy snapshot: Không tìm thấy ảnh cục bộ', 'CAMERA_SNAPSHOT_FAILED');
  }

  const relativeSegments = safePath
    .slice('/uploads/'.length)
    .split('/')
    .map((segment) => decodeURIComponent(segment));
  const candidate = path.resolve(uploadRoot, ...relativeSegments);
  const rootPrefix = uploadRoot.endsWith(path.sep) ? uploadRoot : `${uploadRoot}${path.sep}`;
  if (!isPathInsideRoot(candidate, rootPrefix)) {
    throw new BadRequestError('URL snapshot không hợp lệ', 'INVALID_CAMERA_URL');
  }

  let realTarget: string;
  try {
    realTarget = await fs.realpath(candidate);
  } catch (error: any) {
    if (error?.code === 'ELOOP') {
      throw new BadRequestError('URL snapshot không hợp lệ', 'INVALID_CAMERA_URL');
    }
    await assertNoEscapingSymlink(uploadRoot, rootPrefix, relativeSegments);
    throw new BadRequestError('Không thể lấy snapshot: Không tìm thấy ảnh cục bộ', 'CAMERA_SNAPSHOT_FAILED');
  }
  if (!isPathInsideRoot(realTarget, rootPrefix)) {
    throw new BadRequestError('URL snapshot không hợp lệ', 'INVALID_CAMERA_URL');
  }

  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(realTarget);
  } catch {
    throw new BadRequestError('Không thể lấy snapshot: Không tìm thấy ảnh cục bộ', 'CAMERA_SNAPSHOT_FAILED');
  }
  if (!stat.isFile() || stat.size <= 0) {
    throw new BadRequestError('Không thể lấy snapshot: Frame không hợp lệ', 'CAMERA_SNAPSHOT_FAILED');
  }
  if (stat.size > maxBytes) {
    throw new BadRequestError(
      'Không thể lấy snapshot: Frame vượt quá giới hạn dung lượng',
      'CAMERA_SNAPSHOT_FAILED'
    );
  }

  const buffer = await fs.readFile(realTarget);
  return {
    buffer,
    originalname: path.basename(realTarget) || fallbackName,
  };
};

export const fetchSnapshot = async (camera: any, maxBytes = env.CAMERA_MAX_FRAME_BYTES) => {
  if (camera.source_type === 'phone') {
    const frame = getLatestPhoneCameraFrame(camera.code);
    if (!frame) throw new BadRequestError('Camera điện thoại chưa gửi frame.', 'CAMERA_FRAME_UNAVAILABLE');
    return { buffer: frame, originalname: `${camera.code}.jpg` };
  }
  if (!camera.snapshot_url) {
    return { buffer: await captureFrameWithFfmpeg(camera), originalname: `${camera.code}.jpg` };
  }
  if (typeof camera.snapshot_url === 'string' && camera.snapshot_url.trim().startsWith('/uploads/')) {
    return readLocalUploadSnapshot(camera.snapshot_url.trim(), maxBytes, `${camera.code}.jpg`);
  }

  const baseHeaders: Record<string, string> = {};
  if (camera.username) {
    baseHeaders.authorization = `Basic ${Buffer.from(`${camera.username}:${camera.password || ''}`).toString('base64')}`;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.CAMERA_FRAME_TIMEOUT_MS);
  try {
    let currentUrl = (await assertSafeCameraHttpTarget(camera.snapshot_url, 'URL snapshot')).toString();
    const initialOrigin = new URL(currentUrl).origin;
    let stayOnInitialOrigin = true;
    let response: Response | undefined;
    for (let hop = 0; hop <= 3; hop += 1) {
      const headers = stayOnInitialOrigin ? baseHeaders : {};
      response = await fetch(currentUrl, {
        headers,
        signal: controller.signal,
        redirect: 'manual',
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel().catch(() => undefined);
        const location = response.headers.get('location');
        if (!location || hop === 3) {
          throw new Error(`Chuyển hướng không hợp lệ (HTTP ${response.status})`);
        }
        const resolved = new URL(location, currentUrl).toString();
        const safeNext = await assertSafeCameraHttpTarget(resolved, 'URL snapshot chuyển hướng');
        currentUrl = safeNext.toString();
        if (safeNext.origin !== initialOrigin) {
          stayOnInitialOrigin = false;
        }
        continue;
      }
      break;
    }
    if (!response || !response.ok) {
      await response?.body?.cancel().catch(() => undefined);
      throw new Error(`HTTP ${response?.status ?? 'unknown'}`);
    }
    const buffer = await readResponseBufferWithLimit(response, maxBytes, controller);
    return { buffer, originalname: `${camera.code}.jpg` };
  } catch (error: any) {
    if (error instanceof BadRequestError) {
      throw new BadRequestError(
        redactUrlCredentials(error.message),
        error.code,
        error.details
      );
    }
    const safeMsg = redactUrlCredentials(String(error?.message || 'Lỗi không xác định'));
    throw new BadRequestError(`Không thể lấy snapshot: ${safeMsg}`, 'CAMERA_SNAPSHOT_FAILED');
  } finally {
    clearTimeout(timeout);
  }
};

const ALLOWED_CAMERA_FRAME_FORMATS = new Set(['jpeg', 'png', 'webp']);
const MAX_CAMERA_FRAME_PIXELS = 40_000_000;

export const validateCameraFrame = async (buffer: Buffer): Promise<Buffer> => {
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new BadRequestError('Ảnh đầu vào không hợp lệ hoặc bị hỏng', 'INVALID_CAMERA_FRAME');
  }
  try {
    const metadata = await sharp(buffer, {
      failOn: 'error',
      limitInputPixels: MAX_CAMERA_FRAME_PIXELS,
    }).metadata();
    if (
      !metadata.width ||
      !metadata.height ||
      !ALLOWED_CAMERA_FRAME_FORMATS.has(metadata.format || '')
    ) {
      throw new Error('Unsupported camera frame format');
    }
    return await sharp(buffer, {
      failOn: 'error',
      limitInputPixels: MAX_CAMERA_FRAME_PIXELS,
    })
      .rotate()
      .jpeg({ quality: 90 })
      .toBuffer();
  } catch {
    throw new BadRequestError('Ảnh đầu vào không hợp lệ hoặc bị hỏng', 'INVALID_CAMERA_FRAME');
  }
};

const persistFrame = async (buffer: Buffer) => {
  const normalizedBuffer = await validateCameraFrame(buffer);
  const directory = path.join(UPLOAD_DIR, 'camera-tasks');
  await fs.mkdir(directory, { recursive: true });
  const filename = `${Date.now()}-${randomUUID()}.jpg`;
  const absolutePath = path.join(directory, filename);
  await fs.writeFile(absolutePath, normalizedBuffer);
  return {
    absolutePath,
    frameUrl: `/${UPLOAD_PATH}/camera-tasks/${filename}`,
    filename,
    buffer: normalizedBuffer,
  };
};

export const runCameraTask = async (
  cameraId: string,
  taskKey: string,
  userId: string,
  role: string,
  uploadedFile?: Express.Multer.File
) => {
  const task = getCameraTask(taskKey);
  const camera = await getCamera(cameraId, userId, role, true);
  const run = await CameraTaskRun.create({ camera: camera._id, task_key: task.key, status: 'processing', requested_by: userId });

  let persistedFramePath: string | undefined;
  try {
    const sourceFrame = uploadedFile || await fetchSnapshot(camera);
    const frame = await persistFrame(sourceFrame.buffer);
    persistedFramePath = frame.absolutePath;
    const output = await task.handler({
      camera,
      frame,
      requestedBy: userId,
    });
    run.status = 'completed';
    run.frame_url = frame.frameUrl;
    run.confidence = output.confidence;
    run.result = output.result;
    run.completed_at = new Date();
    await run.save();
    await Camera.updateOne({ _id: camera._id }, { $set: { last_seen: new Date(), last_error: '' } });

    if (output.alert) {
      await createNotification({
        recipient: camera.owner.toString(),
        title: output.alert.title,
        message: output.alert.message,
        type: output.alert.type,
        category: 'camera',
        relatedEntity: { type: 'camera', id: camera._id.toString() },
      });
    }
    return run;
  } catch (error: any) {
    if (persistedFramePath) {
      await fs.unlink(persistedFramePath).catch(() => undefined);
    }
    run.status = 'failed';
    run.error = redactUrlCredentials(String(error?.message || 'Không thể xử lý nhiệm vụ camera')).slice(0, 900);
    run.completed_at = new Date();
    await run.save();
    await Camera.updateOne({ _id: camera._id }, { $set: { last_error: run.error.slice(0, 500) } });
    throw error;
  }
};

export const previewCameraTask = async (
  cameraId: string,
  taskKey: string,
  userId: string,
  role: string,
  uploadedFile?: Express.Multer.File
) => {
  const camera = await getCamera(cameraId, userId, role, true);
  const task = getCameraTask(taskKey);
  const sourceFrame = uploadedFile
    ? { buffer: uploadedFile.buffer, originalname: uploadedFile.originalname }
    : await fetchSnapshot(camera);
  const validatedBuffer = await validateCameraFrame(sourceFrame.buffer);
  const output = await task.handler({
    camera,
    frame: {
      buffer: validatedBuffer,
      frameUrl: '',
      filename: sourceFrame.originalname || `${camera.code}.jpg`,
    },
    requestedBy: userId,
  });
  await Camera.updateOne({ _id: camera._id }, { $set: { last_seen: new Date(), last_error: '' } });
  return { status: 'completed' as const, confidence: output.confidence, result: output.result };
};

export const listCameraTaskRuns = async (cameraId: string, userId: string, role: string, taskKey?: string) => {
  await getCamera(cameraId, userId, role);
  const filter: Record<string, unknown> = { camera: cameraId };
  if (taskKey) filter.task_key = taskKey;
  return CameraTaskRun.find(filter).sort({ createdAt: -1 }).limit(100);
};
