import mongoose from 'mongoose';
import User, { IUser } from '../models/User';
import Product from '../models/Product';
import TraceEvent from '../models/TraceEvent';
import FarmingArea from '../models/FarmingArea';
import Camera from '../models/Camera';
import Certification from '../models/Certification';
import QualityInspection from '../models/QualityInspection';
import SupplyChainRecord from '../models/SupplyChainRecord';
import SupplyChainOrganization from '../models/SupplyChainOrganization';
import DiseaseDetection from '../models/DiseaseDetection';
import InventoryTransaction from '../models/InventoryTransaction';
import { getProvider } from '../config/blockchain';
import { BadRequestError, NotFoundError } from '../utils/errors';

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race<T>([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

export interface DashboardStats {
  users: {
    total: number;
    byRole: Record<string, number>;
  };
  products: {
    total: number;
    byStatus: Record<string, number>;
    byType: Record<string, number>;
  };
  traceEvents: {
    total: number;
    thisWeek: number;
    byOnChainStatus: Record<string, number>;
    byEventType: Record<string, number>;
  };
  recentActivity: {
    newUsers: number;
    newProducts: number;
    newTraceEvents: number;
  };
}

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const getDashboardStats = async (): Promise<DashboardStats> => {
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

  const [
    usersByRole,
    productsByStatus,
    productsByType,
    traceEventsByStatus,
    traceEventsByType,
    totalTraceEvents,
    traceEventsThisWeek,
    recentUsers,
    recentProducts,
  ] = await Promise.all([
    User.aggregate([
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]),
    Product.aggregate([
      { $match: { isDeleted: { $ne: true } } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Product.aggregate([
      { $match: { isDeleted: { $ne: true } } },
      { $group: { _id: '$type', count: { $sum: 1 } } },
    ]),
    TraceEvent.aggregate([
      { $group: { _id: '$onChainStatus', count: { $sum: 1 } } },
    ]),
    TraceEvent.aggregate([
      { $group: { _id: '$eventType', count: { $sum: 1 } } },
    ]),
    TraceEvent.countDocuments(),
    TraceEvent.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
    User.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
    Product.countDocuments({ isDeleted: { $ne: true }, createdAt: { $gte: sevenDaysAgo } }),
  ]);
  const recentTraceEvents = traceEventsThisWeek;

  const aggregateToRecord = (arr: { _id: string; count: number }[]): Record<string, number> => {
    return arr.reduce((acc, item) => {
      if (item._id) {
        acc[item._id] = item.count;
      }
      return acc;
    }, {} as Record<string, number>);
  };

  const userRoleMap = aggregateToRecord(usersByRole);
  const totalUsers = Object.values(userRoleMap).reduce((a, b) => a + b, 0);

  const productStatusMap = aggregateToRecord(productsByStatus);
  const productTypeMap = aggregateToRecord(productsByType);
  const totalProducts = Object.values(productStatusMap).reduce((a, b) => a + b, 0);

  return {
    users: {
      total: totalUsers,
      byRole: userRoleMap,
    },
    products: {
      total: totalProducts,
      byStatus: productStatusMap,
      byType: productTypeMap,
    },
    traceEvents: {
      total: totalTraceEvents,
      thisWeek: traceEventsThisWeek,
      byOnChainStatus: aggregateToRecord(traceEventsByStatus),
      byEventType: aggregateToRecord(traceEventsByType),
    },
    recentActivity: {
      newUsers: recentUsers,
      newProducts: recentProducts,
      newTraceEvents: recentTraceEvents,
    },
  };
};

export interface UserFilters {
  role?: string;
  isActive?: boolean;
  search?: string;
}

export interface PaginatedUsers {
  users: IUser[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export const getUsersWithPagination = async (
  page: number = 1,
  limit: number = 10,
  filters: UserFilters = {}
): Promise<PaginatedUsers> => {
  const query: Record<string, unknown> = {};

  if (typeof filters.role === 'string' && filters.role.trim()) {
    query.role = filters.role.trim();
  }

  if (typeof filters.isActive === 'boolean') {
    query.isActive = filters.isActive;
  }

  if (typeof filters.search === 'string' && filters.search.trim()) {
    const searchRegex = new RegExp(escapeRegex(filters.search.trim()), 'i');
    query.$or = [
      { first_name: searchRegex },
      { last_name: searchRegex },
      { email: searchRegex },
    ];
  }

  const skip = (page - 1) * limit;

  const [users, total] = await Promise.all([
    User.find(query)
      .select('-password')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    User.countDocuments(query),
  ]);

  return {
    users,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const updateUserRole = async (
  userId: string,
  newRole: 'admin' | 'manager' | 'farmer' | 'consumer',
  actorUserId?: string
): Promise<IUser> => {
  const validRoles = ['admin', 'manager', 'farmer', 'consumer'];
  if (!validRoles.includes(newRole)) {
    throw new BadRequestError(`Quyền không hợp lệ. Các quyền hợp lệ: ${validRoles.join(', ')}`);
  }

  if (actorUserId && actorUserId === userId && newRole !== 'admin') {
    throw new BadRequestError('Bạn không thể tự hạ quyền quản trị của chính mình');
  }

  const currentUser = await User.findById(userId);
  if (!currentUser) {
    throw new NotFoundError(`Không tìm thấy người dùng với ID: ${userId}`);
  }

  if (currentUser.role === 'admin' && newRole !== 'admin') {
    const activeAdminCount = await User.countDocuments({ role: 'admin', isActive: { $ne: false } });
    if (activeAdminCount <= 1) {
      throw new BadRequestError('Không thể hạ quyền quản trị viên hoạt động cuối cùng trong hệ thống');
    }
  }

  const user = await User.findByIdAndUpdate(
    userId,
    { role: newRole },
    { new: true, runValidators: true }
  ).select('-password');

  return user!;
};

export const toggleUserStatus = async (
  userId: string,
  isActive: boolean,
  actorUserId?: string
): Promise<IUser> => {
  if (typeof isActive !== 'boolean') {
    throw new BadRequestError('Trạng thái hoạt động phải là giá trị đúng/sai');
  }

  if (actorUserId && actorUserId === userId && !isActive) {
    throw new BadRequestError('Bạn không thể tự khóa tài khoản của chính mình');
  }

  const currentUser = await User.findById(userId);
  if (!currentUser) {
    throw new NotFoundError(`Không tìm thấy người dùng với ID: ${userId}`);
  }

  if (currentUser.role === 'admin' && !isActive) {
    const activeAdminCount = await User.countDocuments({ role: 'admin', isActive: { $ne: false } });
    if (activeAdminCount <= 1) {
      throw new BadRequestError('Không thể khóa quản trị viên hoạt động cuối cùng trong hệ thống');
    }
  }

  const user = await User.findByIdAndUpdate(
    userId,
    { isActive },
    { new: true, runValidators: true }
  ).select('-password');

  return user!;
};

export const deleteUser = async (
  userId: string,
  actorUserId?: string
): Promise<{ message: string }> => {
  if (actorUserId && actorUserId === userId) {
    throw new BadRequestError('Bạn không thể tự xóa tài khoản của chính mình');
  }

  const user = await User.findById(userId);

  if (!user) {
    throw new NotFoundError(`Không tìm thấy người dùng với ID: ${userId}`);
  }

  if (user.role === 'admin') {
    const adminCount = await User.countDocuments({ role: 'admin' });
    if (adminCount <= 1) {
      throw new BadRequestError('Không thể xóa quản trị viên cuối cùng trong hệ thống');
    }
  }

  const relatedCounts = await Promise.all([
    Product.countDocuments({ created_by: userId }),
    FarmingArea.countDocuments({ owner: userId }),
    TraceEvent.countDocuments({ recorded_by: userId }),
    Camera.countDocuments({ owner: userId }),
    Certification.countDocuments({ holder: userId }),
    QualityInspection.countDocuments({ created_by: userId }),
    SupplyChainRecord.countDocuments({ created_by: userId }),
    SupplyChainOrganization.countDocuments({ created_by: userId }),
    DiseaseDetection.countDocuments({ detected_by: userId }),
    InventoryTransaction.countDocuments({ created_by: userId }),
  ]);

  if (relatedCounts.some((count) => count > 0)) {
    throw new BadRequestError(
      'Không thể xóa tài khoản đã gắn với dữ liệu nghiệp vụ (lô nông sản, vùng trồng, nhật ký, camera, chứng nhận hoặc chuỗi cung ứng). Vui lòng dùng chức năng "Khóa" để bảo toàn lịch sử dữ liệu.'
    );
  }

  await User.findByIdAndDelete(userId);

  return { message: 'Xóa người dùng thành công' };
};

export interface SystemHealth {
  status: 'healthy' | 'degraded' | 'unhealthy';
  database: {
    status: 'connected' | 'disconnected';
    name?: string;
  };
  blockchain: {
    status: 'connected' | 'disconnected' | 'error';
    network?: string;
    blockNumber?: number;
    error?: string;
  };
  timestamp: Date;
}

export const getSystemHealth = async (): Promise<SystemHealth> => {
  const health: SystemHealth = {
    status: 'healthy',
    database: {
      status: 'disconnected',
    },
    blockchain: {
      status: 'disconnected',
    },
    timestamp: new Date(),
  };

  // Check MongoDB connection
  const dbState = mongoose.connection.readyState;
  if (dbState === 1) {
    health.database.status = 'connected';
    health.database.name = mongoose.connection.db?.databaseName;
  } else {
    health.status = 'unhealthy';
  }

  // Check blockchain connection (bounded timeout so health check never hangs)
  try {
    const provider = getProvider();
    const [network, blockNumber] = await withTimeout(
      Promise.all([provider.getNetwork(), provider.getBlockNumber()]),
      3000
    );

    health.blockchain.status = 'connected';
    health.blockchain.network =
      network.name && network.name !== 'unknown'
        ? network.name
        : `local (chainId ${network.chainId.toString()})`;
    health.blockchain.blockNumber = blockNumber;
  } catch (error) {
    health.blockchain.status = 'error';
    health.blockchain.error = error instanceof Error ? error.message : 'Unknown error';
    health.status = health.database.status === 'connected' ? 'degraded' : 'unhealthy';
  }

  return health;
};
