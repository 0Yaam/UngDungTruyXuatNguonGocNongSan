import { Router } from 'express';
import {
  getDashboardStats,
  getUsers,
  updateUserRole,
  toggleUserStatus,
  deleteUser,
  getSystemHealth,
} from '../controllers/admin.controller';
import { authenticate, authorize } from '../middlewares/auth.middleware';
import { auditDelete, auditUpdate } from '../middlewares/audit.middleware';

const router = Router();

// All routes require authentication and admin role
router.use(authenticate);
router.use(authorize('admin'));

router.get('/dashboard', getDashboardStats);
router.get('/users', getUsers);
router.patch('/users/:id/role', auditUpdate('User'), updateUserRole);
router.patch('/users/:id/status', auditUpdate('User'), toggleUserStatus);
router.delete('/users/:id', auditDelete('User'), deleteUser);
router.get('/health', getSystemHealth);

export default router;
