import { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import * as authService from '../services/auth.service';
import { UnauthorizedError } from '../utils/errors';

export const getAllUsers = async (_req: Request, res: Response) => {
  const users = await authService.getAllUsers();
  res.status(StatusCodes.OK).json({ users, count: users.length });
};

export const getUser = async (req: Request, res: Response) => {
  if (req.user!.role !== 'admin' && req.params.id !== req.user!.userId) {
    throw new UnauthorizedError('Bạn không có quyền xem thông tin người dùng này');
  }
  const user = await authService.getUserById(req.params.id);
  res.status(StatusCodes.OK).json({ user });
};

export const updateUser = async (req: Request, res: Response) => {
  const user = await authService.updateUser(req.user!.userId, req.body);
  res.status(StatusCodes.OK).json({ user });
};
