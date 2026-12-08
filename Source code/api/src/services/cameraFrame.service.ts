import { spawn } from 'child_process';
import env from '../config/env';
import { ICamera } from '../models/Camera';
import { BadRequestError } from '../utils/errors';
import { redactUrlCredentials } from '../utils/urlValidation';
import { assertSafeCameraTarget } from './camera.service';

const withCredentials = (value: string, username?: string, password?: string) => {
  if (!username) return value;
  try {
    const url = new URL(value);
    url.username = username;
    url.password = password || '';
    return url.toString();
  } catch {
    return value;
  }
};

export const resolveCameraFrameInputs = (camera: ICamera) => {
  const isMediaMtx = !camera.source_type || camera.source_type === 'mediamtx';
  const inputs = [
    camera.source_url ? withCredentials(camera.source_url, camera.username, camera.password) : '',
    isMediaMtx && camera.stream_path
      ? `${env.MEDIA_INTERNAL_RTSP_BASE.replace(/\/$/, '')}/${camera.stream_path}`
      : '',
    camera.playback_url && !camera.playback_url.toLowerCase().startsWith('phone://')
      ? camera.playback_url
      : '',
  ].filter(Boolean);

  return [...new Set(inputs)];
};

export const resolveCameraFrameInput = (camera: ICamera) => {
  const input = resolveCameraFrameInputs(camera)[0];
  if (!input) {
    throw new BadRequestError(
      'Camera chưa có URL nguồn, stream path hoặc playback URL để lấy frame.',
      'CAMERA_FRAME_SOURCE_REQUIRED'
    );
  }
  return input;
};

const isTrustedInternalRtspInput = (input: string, camera: ICamera): boolean => {
  const isMediaMtx = !camera.source_type || camera.source_type === 'mediamtx';
  if (!isMediaMtx || !camera.stream_path) return false;
  const expected = `${env.MEDIA_INTERNAL_RTSP_BASE.replace(/\/$/, '')}/${camera.stream_path}`;
  return input === expected;
};

const captureInput = (input: string): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    if (!input || input.startsWith('-')) {
      reject(new BadRequestError('URL camera không hợp lệ', 'INVALID_CAMERA_URL'));
      return;
    }
    const lower = input.toLowerCase();
    const isRtsp = lower.startsWith('rtsp:') || lower.startsWith('rtsps:');
    const isHttp = lower.startsWith('http:') || lower.startsWith('https:');
    const protocolArgs = isRtsp
      ? ['-protocol_whitelist', 'rtsp,rtsps,rtp,tcp,udp,tls,crypto', '-rtsp_transport', 'tcp']
      : isHttp
        ? ['-protocol_whitelist', 'http,https,tcp,tls,crypto,hls', '-max_redirects', '0']
        : [];
    const ffmpeg = spawn(env.FFMPEG_PATH, [
      '-hide_banner',
      '-loglevel', 'error',
      ...protocolArgs,
      '-i', input,
      '-frames:v', '1',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      'pipe:1',
    ]);
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = '';
    let settled = false;

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback();
    };
    const timer = setTimeout(() => {
      ffmpeg.kill('SIGKILL');
      finish(() => reject(new BadRequestError('Hết thời gian chờ lấy frame từ camera.', 'CAMERA_FRAME_TIMEOUT')));
    }, env.CAMERA_FRAME_TIMEOUT_MS);

    ffmpeg.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > env.CAMERA_MAX_FRAME_BYTES) {
        ffmpeg.kill('SIGKILL');
        return;
      }
      chunks.push(chunk);
    });
    ffmpeg.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    ffmpeg.on('error', (error) => {
      finish(() => reject(new BadRequestError(`Không chạy được FFmpeg: ${error.message}`, 'FFMPEG_UNAVAILABLE')));
    });
    ffmpeg.on('close', (code) => {
      finish(() => {
        if (size > env.CAMERA_MAX_FRAME_BYTES) {
          reject(new BadRequestError('Frame camera vượt quá giới hạn dung lượng.', 'CAMERA_FRAME_TOO_LARGE'));
          return;
        }
        const frame = Buffer.concat(chunks);
        if (code !== 0 || !frame.length) {
          const detail = redactUrlCredentials(stderr.trim()).slice(0, 240);
          reject(new BadRequestError(
            `Không thể lấy frame từ camera${detail ? `: ${detail}` : '.'}`,
            'CAMERA_FRAME_CAPTURE_FAILED'
          ));
          return;
        }
        resolve(frame);
      });
    });
  });

export const captureFrameWithFfmpeg = async (camera: ICamera): Promise<Buffer> => {
  const inputs = resolveCameraFrameInputs(camera);
  if (!inputs.length) return captureInput(resolveCameraFrameInput(camera));

  let lastError: unknown;
  for (const input of inputs) {
    try {
      if (!isTrustedInternalRtspInput(input, camera)) {
        await assertSafeCameraTarget(input, ['rtsp:', 'rtsps:', 'http:', 'https:'], 'URL camera');
      }
      return await captureInput(input);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
};
