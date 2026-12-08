import { Request, Response, NextFunction } from 'express';
import { verifyJWT } from '../utils/jwt';
import { UnauthenticatedError, UnauthorizedError } from '../utils/errors';
import User from '../models/User';

export const authenticate = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new UnauthenticatedError('Token không hợp lệ');
  }

  const token = authHeader.split(' ')[1];
  try {
    const payload = verifyJWT(token);

    const user = await User.findById(payload.userId).select(
      'email first_name last_name role isActive'
    );
    if (!user) {
      throw new UnauthenticatedError('Tài khoản không tồn tại hoặc đã bị xóa');
    }
    if (user.isActive === false) {
      throw new UnauthenticatedError('Tài khoản đã bị khóa');
    }

    req.user = {
      userId: user._id.toString(),
      email: user.email,
      name: `${user.first_name} ${user.last_name}`.trim(),
      role: user.role,
    };
    next();
  } catch (err) {
    if (err instanceof UnauthenticatedError) {
      throw err;
    }
    throw new UnauthenticatedError('Token hết hạn hoặc không hợp lệ');
  }
};

export const optionalAuthenticate = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }

  const token = authHeader.split(' ')[1];
  try {
    const payload = verifyJWT(token);
    const user = await User.findById(payload.userId).select(
      'email first_name last_name role isActive'
    );
    if (user && user.isActive !== false) {
      req.user = {
        userId: user._id.toString(),
        email: user.email,
        name: `${user.first_name} ${user.last_name}`.trim(),
        role: user.role,
      };
    }
  } catch {
    // Public routes continue unauthenticated when optional token is expired/invalid.
  }
  next();
};

export const authorize = (...roles: string[]) => {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      throw new UnauthorizedError('Bạn không có quyền truy cập');
    }
    next();
  };
};
