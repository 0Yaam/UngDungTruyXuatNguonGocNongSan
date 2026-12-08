import React, { useCallback, useEffect, useState } from 'react';
import {
  adminApi,
  AdminUser,
  AuditLogItem,
  DashboardStats,
  PaginatedAuditLogs,
  PaginatedUsers,
  SystemHealth,
} from '../../core/api/admin.api';
import { useAuth } from '../../core/hooks/useAuth';
import useModalA11y from '../../components/ui/useModalA11y';
import './AdminPage.css';

const UsersIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" width="22" height="22" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.109A11.978 11.978 0 0 1 12 20.25a11.98 11.98 0 0 1-3-.112v-.109m0-1.018a9.38 9.38 0 0 1-2.625.372 9.337 9.337 0 0 1-4.121-.952 4.125 4.125 0 0 1 7.533-2.493M9 19.128v-.003c0-1.113.285-2.16.786-3.07M12 15.75a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-7-5.25a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm14 0a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z" />
  </svg>
);

const CubeIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" width="22" height="22" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d="m21 7.5-9-5.25L3 7.5m18 0-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9" />
  </svg>
);

const DocumentTextIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" width="22" height="22" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
  </svg>
);

const ClockIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" width="22" height="22" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
  </svg>
);

const roleLabels: Record<AdminUser['role'], string> = {
  admin: 'Quản trị viên',
  manager: 'Quản lý',
  farmer: 'Nông hộ',
  consumer: 'Người tiêu dùng',
};

const actionLabels: Record<string, string> = {
  CREATE: 'Tạo mới',
  UPDATE: 'Cập nhật',
  DELETE: 'Xóa',
  RETRY: 'Đồng bộ lại',
  LOGIN: 'Đăng nhập',
  LOGOUT: 'Đăng xuất',
  REGISTER: 'Đăng ký',
};

const entityLabels: Record<string, string> = {
  Product: 'Lô nông sản',
  TraceEvent: 'Nhật ký truy xuất',
  User: 'Người dùng',
  FarmingArea: 'Vùng trồng',
  Certification: 'Chứng nhận',
  Camera: 'Camera giám sát',
  QualityInspection: 'Kiểm nghiệm',
  DiseaseDetection: 'Nhận diện bệnh',
  SupplyChainOrganization: 'Tổ chức chuỗi',
  SupplyChainRecord: 'Nghiệp vụ chuỗi',
  InventoryTransaction: 'Tồn kho',
};

const formatDateTime = (value?: string) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

type AdminTab = 'users' | 'audit' | 'health';

const AdminPage: React.FC = () => {
  const { user: currentUser } = useAuth();
  const currentUserId = currentUser?._id || currentUser?.userId || '';
  const [activeTab, setActiveTab] = useState<AdminTab>('users');

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [users, setUsers] = useState<PaginatedUsers | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<AdminUser | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [auditData, setAuditData] = useState<PaginatedAuditLogs | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditPage, setAuditPage] = useState(1);
  const [auditEntity, setAuditEntity] = useState('');
  const [auditAction, setAuditAction] = useState('');

  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [checkingCerts, setCheckingCerts] = useState(false);

  useModalA11y(Boolean(confirmDeleteUser), () => !deleting && setConfirmDeleteUser(null), '.admin-modal');

  const fetchData = useCallback(async () => {
    try {
      setRefreshing(true);
      setLoadError('');
      setError('');
      const [statsRes, usersRes] = await Promise.all([
        adminApi.getDashboard(),
        adminApi.getUsers({
          page,
          limit: 10,
          role: roleFilter || undefined,
          search: searchQuery.trim() || undefined,
        }),
      ]);
      setStats(statsRes.data.stats);
      setUsers(usersRes.data);
    } catch {
      setLoadError('Không tải được dữ liệu quản trị. Vui lòng thử lại.');
    } finally {
      setInitialLoading(false);
      setRefreshing(false);
    }
  }, [page, roleFilter, searchQuery]);

  const fetchAuditLogs = useCallback(async () => {
    try {
      setAuditLoading(true);
      setError('');
      const res = await adminApi.getAuditLogs({
        page: auditPage,
        limit: 15,
        entity: auditEntity || undefined,
        action: auditAction || undefined,
      });
      setAuditData(res.data);
    } catch (err: any) {
      setError(err?.message || 'Không tải được nhật ký hoạt động hệ thống.');
    } finally {
      setAuditLoading(false);
    }
  }, [auditAction, auditEntity, auditPage]);

  const fetchHealth = useCallback(async () => {
    try {
      setHealthLoading(true);
      setError('');
      const res = await adminApi.getHealth();
      setHealth(res.data);
    } catch (err: any) {
      const payload = err?.response?.data;
      if (payload && payload.database && payload.blockchain) {
        setHealth(payload as SystemHealth);
      } else {
        setError(err?.message || 'Không thể kiểm tra trạng thái hệ thống.');
      }
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (activeTab === 'audit') {
      void fetchAuditLogs();
    } else if (activeTab === 'health') {
      void fetchHealth();
    }
  }, [activeTab, fetchAuditLogs, fetchHealth]);

  const submitSearch = () => {
    const next = searchInput.trim();
    if (page !== 1) setPage(1);
    if (next === searchQuery) {
      void fetchData();
    } else {
      setSearchQuery(next);
    }
  };

  const handleToggleStatus = async (user: AdminUser) => {
    if (user._id === currentUserId) return;
    try {
      setError('');
      setSuccess('');
      await adminApi.toggleUserStatus(user._id, !user.isActive);
      setSuccess(
        !user.isActive
          ? `Đã mở khóa tài khoản ${user.first_name} ${user.last_name}.`
          : `Đã khóa tài khoản ${user.first_name} ${user.last_name}.`
      );
      await fetchData();
    } catch (err: any) {
      setError(err.message || 'Không thể cập nhật trạng thái tài khoản.');
    }
  };

  const handleChangeRole = async (user: AdminUser, newRole: AdminUser['role']) => {
    if (user._id === currentUserId) return;
    try {
      setError('');
      setSuccess('');
      await adminApi.updateUserRole(user._id, newRole);
      setSuccess(`Đã đổi vai trò của ${user.first_name} ${user.last_name} sang ${roleLabels[newRole]}.`);
      await fetchData();
    } catch (err: any) {
      setError(err.message || 'Không thể cập nhật vai trò người dùng.');
    }
  };

  const confirmDelete = async () => {
    if (!confirmDeleteUser || confirmDeleteUser._id === currentUserId) return;
    try {
      setDeleting(true);
      setError('');
      setSuccess('');
      await adminApi.deleteUser(confirmDeleteUser._id);
      setSuccess(`Đã xóa tài khoản ${confirmDeleteUser.first_name} ${confirmDeleteUser.last_name}.`);
      setConfirmDeleteUser(null);
      await fetchData();
    } catch (err: any) {
      setError(err.message || 'Không thể xóa người dùng.');
      setConfirmDeleteUser(null);
    } finally {
      setDeleting(false);
    }
  };

  const runExpiryCheck = async () => {
    try {
      setCheckingCerts(true);
      setError('');
      setSuccess('');
      const { data } = await adminApi.checkExpiringCertifications();
      const expiredText = data.expiredUpdated ? `Đã cập nhật ${data.expiredUpdated} chứng nhận quá hạn, ` : '';
      setSuccess(`${expiredText}đã rà soát ${data.checked ?? 0} chứng nhận sắp hết hạn và gửi ${data.notified ?? 0} thông báo.`);
    } catch (err: any) {
      setError(err.message || 'Không thể chạy kiểm tra chứng nhận sắp hết hạn.');
    } finally {
      setCheckingCerts(false);
    }
  };

  if (initialLoading) {
    return (
      <div className="admin-state" role="status">
        Đang tải dữ liệu quản trị...
      </div>
    );
  }

  if (loadError && !users) {
    return (
      <div className="admin-state is-error" role="alert">
        <p>{loadError}</p>
        <button type="button" onClick={() => void fetchData()}>Thử lại</button>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <header className="admin-header">
        <div>
          <span className="admin-eyebrow">TRUNG TÂM ĐIỀU HÀNH</span>
          <h1>Quản trị hệ thống</h1>
          <p>Phân quyền tài khoản, giám sát nhật ký thay đổi và theo dõi tình trạng kết nối hệ thống.</p>
        </div>
      </header>

      {(error || loadError) && (
        <div className="admin-notice is-error" role="alert">
          <span>{error || loadError}</span>
          <button type="button" aria-label="Đóng thông báo lỗi" onClick={() => { setError(''); setLoadError(''); }}>×</button>
        </div>
      )}
      {success && (
        <div className="admin-notice is-success" role="status">
          <span>{success}</span>
          <button type="button" aria-label="Đóng thông báo" onClick={() => setSuccess('')}>×</button>
        </div>
      )}

      {stats && (
        <section className="admin-stats" aria-label="Thống kê tổng quan">
          <article className="admin-stat-card">
            <div><span>Người dùng</span><strong>{stats.users.total}</strong></div>
            <i className="is-green"><UsersIcon /></i>
          </article>
          <article className="admin-stat-card">
            <div><span>Lô nông sản</span><strong>{stats.products.total}</strong></div>
            <i className="is-blue"><CubeIcon /></i>
          </article>
          <article className="admin-stat-card">
            <div><span>Sự kiện truy xuất</span><strong>{stats.traceEvents.total}</strong></div>
            <i className="is-purple"><DocumentTextIcon /></i>
          </article>
          <article className="admin-stat-card">
            <div><span>Sự kiện 7 ngày</span><strong>{stats.traceEvents.thisWeek}</strong></div>
            <i className="is-emerald"><ClockIcon /></i>
          </article>
        </section>
      )}

      <section className="admin-panel">
        <div className="admin-tabs" role="tablist" aria-label="Phân mục quản trị">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'users'}
            className={activeTab === 'users' ? 'is-active' : ''}
            onClick={() => setActiveTab('users')}
          >
            Người dùng ({stats?.users.total ?? users?.total ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'audit'}
            className={activeTab === 'audit' ? 'is-active' : ''}
            onClick={() => setActiveTab('audit')}
          >
            Nhật ký hệ thống
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'health'}
            className={activeTab === 'health' ? 'is-active' : ''}
            onClick={() => setActiveTab('health')}
          >
            Tình trạng hệ thống
          </button>
        </div>

        {activeTab === 'users' && (
          <div className="admin-tab-body">
            <div className="admin-panel-toolbar">
              <div>
                <span className="admin-eyebrow">QUẢN TRỊ TRUY CẬP</span>
                <h2>Quản lý người dùng</h2>
              </div>
              <div className="admin-toolbar-filters">
                <div className="admin-search-group">
                  <input
                    type="search"
                    aria-label="Tìm kiếm người dùng"
                    placeholder="Tìm tên, email..."
                    value={searchInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSearchInput(val);
                      if (!val.trim() && searchQuery) {
                        setPage(1);
                        setSearchQuery('');
                      }
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && submitSearch()}
                  />
                  <button type="button" className="admin-btn-primary" onClick={submitSearch} disabled={refreshing}>
                    Tìm
                  </button>
                </div>
                <select
                  aria-label="Lọc theo vai trò"
                  value={roleFilter}
                  onChange={(e) => {
                    setRoleFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Tất cả vai trò</option>
                  <option value="admin">{roleLabels.admin}</option>
                  <option value="manager">{roleLabels.manager}</option>
                  <option value="farmer">{roleLabels.farmer}</option>
                  <option value="consumer">{roleLabels.consumer}</option>
                </select>
              </div>
            </div>

            {users && users.users.length > 0 ? (
              <>
                <div className={`admin-table-wrap ${refreshing ? 'is-dimmed' : ''}`}>
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Tên người dùng</th>
                        <th>Email</th>
                        <th>Vai trò / Quyền</th>
                        <th>Trạng thái</th>
                        <th className="is-center">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.users.map((user) => {
                        const isSelf = user._id === currentUserId;
                        return (
                          <tr key={user._id}>
                            <td className="admin-user-name">
                              <span>{user.first_name} {user.last_name}</span>
                              {isSelf && <em className="admin-self-pill">Bạn</em>}
                            </td>
                            <td className="admin-user-email">{user.email}</td>
                            <td>
                              <select
                                className={`admin-role-select role-${user.role}`}
                                aria-label={`Vai trò của ${user.first_name} ${user.last_name}`}
                                value={user.role}
                                disabled={isSelf}
                                title={isSelf ? 'Không thể tự đổi vai trò tài khoản đang đăng nhập' : undefined}
                                onChange={(e) => void handleChangeRole(user, e.target.value as AdminUser['role'])}
                              >
                                <option value="admin">{roleLabels.admin}</option>
                                <option value="manager">{roleLabels.manager}</option>
                                <option value="farmer">{roleLabels.farmer}</option>
                                <option value="consumer">{roleLabels.consumer}</option>
                              </select>
                            </td>
                            <td>
                              <span className={`admin-status-pill ${user.isActive ? 'is-active' : 'is-locked'}`}>
                                {user.isActive ? 'Hoạt động' : 'Bị khóa'}
                              </span>
                            </td>
                            <td className="is-center">
                              {isSelf ? (
                                <span className="admin-muted">Tài khoản hiện tại</span>
                              ) : (
                                <div className="admin-row-actions">
                                  <button
                                    type="button"
                                    className={user.isActive ? 'is-warn' : 'is-unlock'}
                                    onClick={() => void handleToggleStatus(user)}
                                  >
                                    {user.isActive ? 'Khóa' : 'Mở khóa'}
                                  </button>
                                  <button
                                    type="button"
                                    className="is-danger"
                                    onClick={() => setConfirmDeleteUser(user)}
                                  >
                                    Xóa
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="admin-mobile-users">
                  {users.users.map((user) => {
                    const isSelf = user._id === currentUserId;
                    return (
                      <article className="admin-mobile-user" key={user._id}>
                        <div className="admin-mobile-user__head">
                          <div>
                            <strong>
                              {user.first_name} {user.last_name}
                              {isSelf && <em className="admin-self-pill">Bạn</em>}
                            </strong>
                            <small>{user.email}</small>
                          </div>
                          <span className={`admin-status-pill ${user.isActive ? 'is-active' : 'is-locked'}`}>
                            {user.isActive ? 'Hoạt động' : 'Bị khóa'}
                          </span>
                        </div>
                        <div className="admin-mobile-user__controls">
                          <label>
                            Vai trò
                            <select
                              className={`admin-role-select role-${user.role}`}
                              aria-label={`Vai trò của ${user.first_name} ${user.last_name}`}
                              value={user.role}
                              disabled={isSelf}
                              onChange={(e) => void handleChangeRole(user, e.target.value as AdminUser['role'])}
                            >
                              <option value="admin">{roleLabels.admin}</option>
                              <option value="manager">{roleLabels.manager}</option>
                              <option value="farmer">{roleLabels.farmer}</option>
                              <option value="consumer">{roleLabels.consumer}</option>
                            </select>
                          </label>
                          {!isSelf && (
                            <div className="admin-row-actions">
                              <button
                                type="button"
                                className={user.isActive ? 'is-warn' : 'is-unlock'}
                                onClick={() => void handleToggleStatus(user)}
                              >
                                {user.isActive ? 'Khóa tài khoản' : 'Mở khóa'}
                              </button>
                              <button
                                type="button"
                                className="is-danger"
                                onClick={() => setConfirmDeleteUser(user)}
                              >
                                Xóa
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>

                <div className="admin-pagination">
                  <span>Hiển thị {users.users.length} / {users.total} người dùng</span>
                  <div>
                    <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
                      Trước
                    </button>
                    <span>Trang {page} / {Math.max(1, users.totalPages)}</span>
                    <button type="button" onClick={() => setPage((p) => p + 1)} disabled={page >= users.totalPages}>
                      Sau
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="admin-empty">Không có người dùng nào khớp với bộ lọc.</div>
            )}
          </div>
        )}

        {activeTab === 'audit' && (
          <div className="admin-tab-body">
            <div className="admin-panel-toolbar">
              <div>
                <span className="admin-eyebrow">TRUY VẾT THAO TÁC</span>
                <h2>Nhật ký hoạt động hệ thống</h2>
              </div>
              <div className="admin-toolbar-filters">
                <select
                  aria-label="Lọc theo đối tượng"
                  value={auditEntity}
                  onChange={(e) => { setAuditEntity(e.target.value); setAuditPage(1); }}
                >
                  <option value="">Tất cả đối tượng</option>
                  {Object.entries(entityLabels).map(([key, label]) => (
                    <option key={key} value={key}>{label}</option>
                  ))}
                </select>
                <select
                  aria-label="Lọc theo hành động"
                  value={auditAction}
                  onChange={(e) => { setAuditAction(e.target.value); setAuditPage(1); }}
                >
                  <option value="">Tất cả hành động</option>
                  {Object.entries(actionLabels).map(([key, label]) => (
                    <option key={key} value={key}>{label}</option>
                  ))}
                </select>
                <button type="button" className="admin-btn-secondary" onClick={() => void fetchAuditLogs()} disabled={auditLoading}>
                  {auditLoading ? 'Đang tải...' : 'Làm mới'}
                </button>
              </div>
            </div>

            {auditLoading && !auditData ? (
              <div className="admin-empty">Đang tải nhật ký hệ thống...</div>
            ) : !auditData || auditData.logs.length === 0 ? (
              <div className="admin-empty">Chưa có bản ghi nhật ký nào khớp bộ lọc.</div>
            ) : (
              <>
                <div className="admin-audit-list">
                  {auditData.logs.map((log: AuditLogItem) => {
                    const actorName = log.actor
                      ? `${log.actor.first_name || ''} ${log.actor.last_name || ''}`.trim()
                      : '';
                    return (
                      <article className="admin-audit-item" key={log._id}>
                        <div className="admin-audit-item__badges">
                          <span className={`admin-audit-action action-${log.action.toLowerCase()}`}>
                            {actionLabels[log.action] || log.action}
                          </span>
                          <span className="admin-audit-entity">
                            {entityLabels[log.entity] || log.entity}
                          </span>
                        </div>
                        <div className="admin-audit-item__main">
                          <strong>{actorName || log.actorEmail}</strong>
                          <span>
                            {log.actorEmail}
                            {log.entityId ? ` · ID: ${log.entityId.slice(-8)}` : ''}
                            {log.ipAddress ? ` · IP: ${log.ipAddress}` : ''}
                          </span>
                        </div>
                        <time>{formatDateTime(log.timestamp)}</time>
                      </article>
                    );
                  })}
                </div>
                <div className="admin-pagination">
                  <span>Hiển thị {auditData.logs.length} / {auditData.pagination.total} bản ghi</span>
                  <div>
                    <button type="button" onClick={() => setAuditPage((p) => Math.max(1, p - 1))} disabled={auditPage <= 1}>
                      Trước
                    </button>
                    <span>Trang {auditPage} / {Math.max(1, auditData.pagination.pages)}</span>
                    <button
                      type="button"
                      onClick={() => setAuditPage((p) => p + 1)}
                      disabled={auditPage >= auditData.pagination.pages}
                    >
                      Sau
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'health' && (
          <div className="admin-tab-body">
            <div className="admin-panel-toolbar">
              <div>
                <span className="admin-eyebrow">GIÁM SÁT HẠ TẦNG</span>
                <h2>Tình trạng kết nối & tác vụ định kỳ</h2>
              </div>
              <div className="admin-toolbar-filters">
                <button type="button" className="admin-btn-secondary" onClick={() => void fetchHealth()} disabled={healthLoading}>
                  {healthLoading ? 'Đang kiểm tra...' : 'Kiểm tra lại'}
                </button>
                <button type="button" className="admin-btn-primary" onClick={() => void runExpiryCheck()} disabled={checkingCerts}>
                  {checkingCerts ? 'Đang rà soát...' : 'Rà soát chứng nhận sắp hết hạn'}
                </button>
              </div>
            </div>

            {healthLoading && !health ? (
              <div className="admin-empty">Đang kiểm tra kết nối dịch vụ...</div>
            ) : !health ? (
              <div className="admin-empty">Chưa có dữ liệu tình trạng hệ thống.</div>
            ) : (
              <div className="admin-health-grid">
                <article className={`admin-health-card is-${health.status}`}>
                  <span>Trạng thái tổng thể</span>
                  <strong>
                    {health.status === 'healthy'
                      ? 'Hoạt động ổn định'
                      : health.status === 'degraded'
                        ? 'Hoạt động một phần'
                        : 'Đang gặp sự cố'}
                  </strong>
                  <small>Cập nhật lúc {formatDateTime(health.timestamp)}</small>
                </article>
                <article className={`admin-health-card ${health.database.status === 'connected' ? 'is-healthy' : 'is-unhealthy'}`}>
                  <span>Cơ sở dữ liệu MongoDB</span>
                  <strong>{health.database.status === 'connected' ? 'Đã kết nối' : 'Mất kết nối'}</strong>
                  <small>Database: {health.database.name || 'agritrace'}</small>
                </article>
                <article className={`admin-health-card ${health.blockchain.status === 'connected' ? 'is-healthy' : 'is-degraded'}`}>
                  <span>Mạng Blockchain</span>
                  <strong>
                    {health.blockchain.status === 'connected'
                      ? 'Đã kết nối'
                      : health.blockchain.status === 'error'
                        ? 'Lỗi kết nối'
                        : 'Chưa kết nối'}
                  </strong>
                  <small>
                    {health.blockchain.status === 'connected'
                      ? `Mạng: ${health.blockchain.network && health.blockchain.network !== 'unknown' ? health.blockchain.network : 'Local Hardhat (RPC)'} · Block #${health.blockchain.blockNumber ?? 0}`
                      : health.blockchain.error || 'Chưa đồng bộ node RPC'}
                  </small>
                </article>
              </div>
            )}
          </div>
        )}
      </section>

      {confirmDeleteUser && (
        <div
          className="admin-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => e.target === e.currentTarget && !deleting && setConfirmDeleteUser(null)}
        >
          <section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="admin-del-title">
            <div className="admin-modal__head">
              <div>
                <span className="admin-eyebrow">XÁC NHẬN XÓA TÀI KHOẢN</span>
                <h2 id="admin-del-title">Xóa người dùng?</h2>
              </div>
              <button type="button" aria-label="Đóng" disabled={deleting} onClick={() => setConfirmDeleteUser(null)}>×</button>
            </div>
            <p className="admin-modal__body">
              Bạn có chắc muốn xóa tài khoản <strong>{confirmDeleteUser.first_name} {confirmDeleteUser.last_name}</strong> ({confirmDeleteUser.email})?
              Nếu người dùng đã tạo lô nông sản hoặc vùng trồng, hệ thống sẽ từ chối xóa để bảo toàn dữ liệu truy xuất — bạn nên dùng chức năng Khóa thay thế.
            </p>
            <div className="admin-modal__actions">
              <button type="button" className="admin-btn-secondary" disabled={deleting} onClick={() => setConfirmDeleteUser(null)}>Hủy</button>
              <button type="button" className="admin-btn-danger" disabled={deleting} onClick={() => void confirmDelete()}>
                {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export default AdminPage;
