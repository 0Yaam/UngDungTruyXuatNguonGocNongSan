import { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import * as auditLogService from '../services/auditLog.service';
import { AuditAction, AuditEntity } from '../models/AuditLog';
import { BadRequestError } from '../utils/errors';

const parsePage = (value: unknown) => Math.max(1, parseInt(String(value || '1'), 10) || 1);
const parseLimit = (value: unknown) =>
  Math.min(100, Math.max(1, parseInt(String(value || '20'), 10) || 20));
const parseOptionalDate = (value: unknown): Date | undefined => {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestError(`Ngày lọc không hợp lệ: ${value}`);
  }
  return parsed;
};

export const getLogs = async (req: Request, res: Response) => {
  const {
    action,
    entity,
    entityId,
    actor,
    startDate,
    endDate,
    page = '1',
    limit = '20',
  } = req.query;

  const filters: auditLogService.AuditLogFilters = {
    page: parsePage(page),
    limit: parseLimit(limit),
  };

  if (typeof action === 'string' && action) filters.action = action as AuditAction;
  if (typeof entity === 'string' && entity) filters.entity = entity as AuditEntity;
  if (typeof entityId === 'string' && entityId) filters.entityId = entityId;
  if (typeof actor === 'string' && actor) filters.actor = actor;
  const parsedStart = parseOptionalDate(startDate);
  const parsedEnd = parseOptionalDate(endDate);
  if (parsedStart) filters.startDate = parsedStart;
  if (parsedEnd) filters.endDate = parsedEnd;

  const result = await auditLogService.getLogs(filters);
  res.status(StatusCodes.OK).json(result);
};

export const getLogsByEntity = async (req: Request, res: Response) => {
  const { entity, entityId } = req.params;
  const { page = '1', limit = '20' } = req.query;

  const validEntities: AuditEntity[] = [
    'Product',
    'TraceEvent',
    'User',
    'FarmingArea',
    'Certification',
    'Camera',
    'QualityInspection',
    'DiseaseDetection',
    'SupplyChainOrganization',
    'SupplyChainRecord',
    'InventoryTransaction',
  ];
  if (!validEntities.includes(entity as AuditEntity)) {
    throw new BadRequestError(`Đối tượng không hợp lệ: ${entity}`);
  }

  const result = await auditLogService.getLogsByEntity(
    entity as AuditEntity,
    entityId,
    parsePage(page),
    parseLimit(limit)
  );

  res.status(StatusCodes.OK).json(result);
};

export const getLogsByUser = async (req: Request, res: Response) => {
  const { userId } = req.params;
  const { page = '1', limit = '20' } = req.query;

  const result = await auditLogService.getLogsByActor(
    userId,
    parsePage(page),
    parseLimit(limit)
  );

  res.status(StatusCodes.OK).json(result);
};
