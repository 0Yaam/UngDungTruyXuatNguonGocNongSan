import { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import * as publicTraceService from '../services/publicTrace.service';

export const getPublicTrace = async (req: Request, res: Response) => {
  const result = await publicTraceService.getPublicTrace(req.params.productId);
  res.status(StatusCodes.OK).json(result);
};

export const listPublicProducts = async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : 12;
  const result = await publicTraceService.listPublicProducts(q, limit);
  res.status(StatusCodes.OK).json(result);
};
