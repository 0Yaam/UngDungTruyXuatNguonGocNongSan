import Product from '../models/Product';
import TraceEvent from '../models/TraceEvent';
import { Types } from 'mongoose';

export interface PaginationOptions {
  page: number;
  limit: number;
}

export interface ProductSearchFilters {
  q?: string;
  category?: string;
  type?: 'Plant' | 'Animal';
  status?: 'draft' | 'active' | 'completed' | 'recalled';
  origin?: string;
  farming_area?: string;
  created_by?: string;
  createdFrom?: Date;
  createdTo?: Date;
}

export interface ProductSortOptions {
  sortBy?: string;
  order?: 'asc' | 'desc';
}

export interface EventSearchFilters {
  productId?: string;
  eventType?: string;
  onChainStatus?: 'pending' | 'confirmed' | 'failed' | 'skipped';
  from?: Date;
  to?: Date;
  recorded_by?: string;
}

export interface PaginatedResult<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isHexObjectId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-fA-F0-9]{24}$/.test(value.trim()) && Types.ObjectId.isValid(value.trim());

const ALLOWED_PRODUCT_SORT_FIELDS = new Set([
  'createdAt',
  'updatedAt',
  'name',
  'category',
  'status',
  'current_quantity',
]);

const buildProductQuery = (filters: ProductSearchFilters) => {
  const query: Record<string, unknown> = { isDeleted: { $ne: true } };

  if (typeof filters.q === 'string' && filters.q.trim()) {
    const escaped = escapeRegex(filters.q.trim());
    const regex = new RegExp(escaped, 'i');
    query.$or = [
      { name: regex },
      { batch_code: regex },
      { category: regex },
      { origin: regex },
      { description: regex },
    ];
  }

  if (typeof filters.category === 'string' && filters.category.trim()) {
    query.category = { $regex: escapeRegex(filters.category.trim()), $options: 'i' };
  }

  if (typeof filters.type === 'string' && ['Plant', 'Animal'].includes(filters.type)) {
    query.type = filters.type;
  }

  if (
    typeof filters.status === 'string' &&
    ['active', 'completed', 'recalled'].includes(filters.status)
  ) {
    query.status = filters.status;
  } else {
    query.status = { $ne: 'draft' };
  }

  if (typeof filters.origin === 'string' && filters.origin.trim()) {
    query.origin = { $regex: escapeRegex(filters.origin.trim()), $options: 'i' };
  }

  if (isHexObjectId(filters.farming_area)) {
    query.farming_area = new Types.ObjectId(filters.farming_area.trim());
  }

  if (isHexObjectId(filters.created_by)) {
    query.created_by = new Types.ObjectId(filters.created_by.trim());
  }

  if (filters.createdFrom || filters.createdTo) {
    query.createdAt = {};
    if (filters.createdFrom) {
      (query.createdAt as Record<string, Date>).$gte = filters.createdFrom;
    }
    if (filters.createdTo) {
      (query.createdAt as Record<string, Date>).$lte = filters.createdTo;
    }
  }

  return query;
};

export const searchProducts = async (
  filters: ProductSearchFilters,
  pagination: PaginationOptions,
  sort: ProductSortOptions = {}
): Promise<PaginatedResult<typeof Product.prototype>> => {
  const { page, limit } = pagination;
  const skip = (page - 1) * limit;

  const query = buildProductQuery(filters);

  const sortOptions: Record<string, 1 | -1> = {};
  if (sort.sortBy && ALLOWED_PRODUCT_SORT_FIELDS.has(sort.sortBy)) {
    sortOptions[sort.sortBy] = sort.order === 'asc' ? 1 : -1;
  } else {
    sortOptions.createdAt = -1;
  }

  const [data, total] = await Promise.all([
    Product.find(query)
      .populate('created_by', 'first_name last_name')
      .populate('farming_area', 'name address')
      .sort(sortOptions)
      .skip(skip)
      .limit(limit)
      .lean(),
    Product.countDocuments(query),
  ]);

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const searchWithFilters = async (
  filters: ProductSearchFilters,
  pagination: PaginationOptions = { page: 1, limit: 10 }
): Promise<PaginatedResult<typeof Product.prototype>> => {
  return searchProducts(filters, pagination);
};

const PUBLIC_PRODUCT_MATCH = { isDeleted: { $ne: true }, status: { $ne: 'draft' } };

export const getProductStats = async () => {
  const [statusStats, categoryStats, typeStats, totalCount, monthlyStats] =
    await Promise.all([
      Product.aggregate([
        { $match: PUBLIC_PRODUCT_MATCH },
        { $group: { _id: '$status', count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Product.aggregate([
        { $match: PUBLIC_PRODUCT_MATCH },
        { $group: { _id: '$category', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]),
      Product.aggregate([
        { $match: PUBLIC_PRODUCT_MATCH },
        { $group: { _id: '$type', count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Product.countDocuments(PUBLIC_PRODUCT_MATCH),
      Product.aggregate([
        { $match: PUBLIC_PRODUCT_MATCH },
        {
          $group: {
            _id: {
              year: { $year: '$createdAt' },
              month: { $month: '$createdAt' },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { '_id.year': -1, '_id.month': -1 } },
        { $limit: 12 },
      ]),
    ]);

  const byStatus = statusStats.reduce(
    (acc, item) => {
      acc[item._id] = item.count;
      return acc;
    },
    {} as Record<string, number>
  );

  const byCategory = categoryStats.map((item) => ({
    category: item._id,
    count: item.count,
  }));

  const byType = typeStats.reduce(
    (acc, item) => {
      acc[item._id] = item.count;
      return acc;
    },
    {} as Record<string, number>
  );

  const monthly = monthlyStats.map((item) => ({
    year: item._id.year,
    month: item._id.month,
    count: item.count,
  }));

  return {
    total: totalCount,
    byStatus,
    byCategory,
    byType,
    monthly,
  };
};

export const searchEvents = async (
  filters: EventSearchFilters,
  pagination: PaginationOptions
): Promise<PaginatedResult<typeof TraceEvent.prototype>> => {
  const { page, limit } = pagination;
  const skip = (page - 1) * limit;

  const publicProductIds = await Product.find(PUBLIC_PRODUCT_MATCH).distinct('_id');
  const query: Record<string, unknown> = { product: { $in: publicProductIds } };

  if (isHexObjectId(filters.productId)) {
    const requestedId = new Types.ObjectId(filters.productId.trim());
    const allowed = publicProductIds.some((id) => id.toString() === requestedId.toString());
    if (!allowed) {
      return {
        data: [],
        pagination: { page, limit, total: 0, totalPages: 0 },
      };
    }
    query.product = requestedId;
  }

  if (typeof filters.eventType === 'string' && filters.eventType.trim()) {
    query.eventType = filters.eventType.trim();
  }

  if (
    typeof filters.onChainStatus === 'string' &&
    ['pending', 'confirmed', 'failed', 'skipped'].includes(filters.onChainStatus)
  ) {
    query.onChainStatus = filters.onChainStatus;
  }

  if (isHexObjectId(filters.recorded_by)) {
    query.recorded_by = new Types.ObjectId(filters.recorded_by.trim());
  }

  if (filters.from || filters.to) {
    query.createdAt = {};
    if (filters.from) {
      (query.createdAt as Record<string, Date>).$gte = filters.from;
    }
    if (filters.to) {
      (query.createdAt as Record<string, Date>).$lte = filters.to;
    }
  }

  const [data, total] = await Promise.all([
    TraceEvent.find(query)
      .populate('product', 'name category')
      .populate('recorded_by', 'first_name last_name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    TraceEvent.countDocuments(query),
  ]);

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getEventStats = async () => {
  const publicProductIds = await Product.find(PUBLIC_PRODUCT_MATCH).distinct('_id');
  const eventMatch = { product: { $in: publicProductIds } };

  const [eventTypeStats, onChainStatusStats, totalCount, dailyStats] =
    await Promise.all([
      TraceEvent.aggregate([
        { $match: eventMatch },
        { $group: { _id: '$eventType', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      TraceEvent.aggregate([
        { $match: eventMatch },
        { $group: { _id: '$onChainStatus', count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      TraceEvent.countDocuments(eventMatch),
      TraceEvent.aggregate([
        { $match: eventMatch },
        {
          $group: {
            _id: {
              year: { $year: '$createdAt' },
              month: { $month: '$createdAt' },
              day: { $dayOfMonth: '$createdAt' },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { '_id.year': -1, '_id.month': -1, '_id.day': -1 } },
        { $limit: 30 },
      ]),
    ]);

  return {
    total: totalCount,
    byEventType: eventTypeStats.reduce(
      (acc, item) => {
        acc[item._id] = item.count;
        return acc;
      },
      {} as Record<string, number>
    ),
    byOnChainStatus: onChainStatusStats.reduce(
      (acc, item) => {
        acc[item._id] = item.count;
        return acc;
      },
      {} as Record<string, number>
    ),
    daily: dailyStats.map((item) => ({
      date: `${item._id.year}-${String(item._id.month).padStart(2, '0')}-${String(item._id.day).padStart(2, '0')}`,
      count: item.count,
    })),
  };
};
