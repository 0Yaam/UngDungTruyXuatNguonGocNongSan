import { Request, Response, NextFunction } from 'express';
import { StatusCodes } from 'http-status-codes';
import multer from 'multer';
import { AppError } from '../utils/errors';

const errorHandler = (
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      msg: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(err.details ? { details: err.details } : {}),
    });
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res
        .status(StatusCodes.BAD_REQUEST)
        .json({ msg: 'Dung lượng tệp vượt quá giới hạn cho phép' });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res
        .status(StatusCodes.BAD_REQUEST)
        .json({ msg: 'Số lượng tệp tải lên vượt quá giới hạn cho phép' });
    }
    return res
      .status(StatusCodes.BAD_REQUEST)
      .json({ msg: 'Lỗi tải tệp lên, vui lòng kiểm tra lại định dạng và dung lượng' });
  }

  if (err instanceof SyntaxError && (err as any).status === 400 && 'body' in err) {
    return res
      .status(StatusCodes.BAD_REQUEST)
      .json({ msg: 'Dữ liệu JSON gửi lên không hợp lệ' });
  }

  if (err.name === 'ValidationError') {
    return res.status(StatusCodes.BAD_REQUEST).json({ msg: err.message });
  }

  if (err.name === 'CastError') {
    return res.status(StatusCodes.BAD_REQUEST).json({ msg: 'ID không hợp lệ' });
  }

  if ((err as any).code === 11000) {
    return res
      .status(StatusCodes.BAD_REQUEST)
      .json({ msg: 'Giá trị đã tồn tại' });
  }

  console.error('Unhandled error:', err);
  return res
    .status(StatusCodes.INTERNAL_SERVER_ERROR)
    .json({ msg: 'Lỗi máy chủ, vui lòng thử lại sau' });
};

export default errorHandler;
