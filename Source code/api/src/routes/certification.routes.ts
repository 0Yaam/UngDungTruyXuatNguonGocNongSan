import { Router } from 'express';
import {
  getAllCertifications,
  getCertification,
  getCertificationsByHolder,
  getCertificationsByFarmingArea,
  createCertification,
  updateCertification,
  deleteCertification,
  checkExpiredCertifications,
} from '../controllers/certification.controller';
import { authenticate, authorize } from '../middlewares/auth.middleware';
import { auditCreate, auditDelete, auditUpdate } from '../middlewares/audit.middleware';

const router = Router();

// Public routes
router.get('/', getAllCertifications);
router.get('/holder/:userId', getCertificationsByHolder);
router.get('/farming-area/:areaId', getCertificationsByFarmingArea);
router.get('/:id', getCertification);

// Protected routes
router.use(authenticate);
router.post(
  '/',
  authorize('admin', 'manager'),
  auditCreate('Certification', (_req, body: any) => body?.certification?._id?.toString()),
  createCertification
);
router.post(
  '/check-expired',
  authorize('admin'),
  checkExpiredCertifications
);
router.patch('/:id', authorize('admin', 'manager'), auditUpdate('Certification'), updateCertification);
router.delete('/:id', authorize('admin'), auditDelete('Certification'), deleteCertification);

export default router;
