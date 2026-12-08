import React, { useEffect, useMemo, useState } from 'react';
import axiosClient from '../../core/api/axiosClient';
import { authApi } from '../../core/api/auth.api';
import { useAuth } from '../../core/hooks/useAuth';
import type { User } from '../../core/types';
import './AccountPage.css';

const roleLabel: Record<User['role'], string> = {
  admin: 'Quản trị viên',
  manager: 'Quản lý',
  farmer: 'Nông hộ',
  consumer: 'Người tiêu dùng',
};

const getDisplayName = (user: User | null) => {
  if (!user) return '';
  const composed = `${user.first_name || ''} ${user.last_name || ''}`.trim();
  return user.name || composed || user.email;
};

const splitName = (name: string, fallbackLastName?: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return {
      first_name: parts[0] || 'Người dùng',
      last_name: fallbackLastName?.trim() || parts[0] || 'AgriTrace',
    };
  }
  return {
    first_name: parts.slice(0, -1).join(' '),
    last_name: parts.slice(-1).join(''),
  };
};

const normalizeUser = (user: User, fallback: User): User => {
  const composed = `${user.first_name || ''} ${user.last_name || ''}`.trim();
  return {
    ...fallback,
    ...user,
    _id: user._id || fallback._id || fallback.userId,
    userId: user.userId || user._id || fallback.userId || fallback._id,
    name: composed || user.name || fallback.name,
    role: user.role || fallback.role,
    email: user.email || fallback.email,
  };
};

const AccountPage: React.FC = () => {
  const { user, updateUser } = useAuth();
  const [displayName, setDisplayName] = useState(getDisplayName(user));
  const [phone, setPhone] = useState(user?.phone || '');
  const [address, setAddress] = useState(user?.address || '');
  const [avatar, setAvatar] = useState(user?.avatar || '');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [showAvatarUrl, setShowAvatarUrl] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    authApi
      .getProfile()
      .then(({ data }) => {
        if (!active || !data?.user || !user) return;
        const fresh = normalizeUser(data.user, user);
        setDisplayName(getDisplayName(fresh));
        setPhone(fresh.phone || '');
        setAddress(fresh.address || '');
        setAvatar(fresh.avatar || '');
        setAvatarFailed(false);
        updateUser(fresh);
      })
      .catch(() => {
        // Fallback to cached user info when offline or mocked.
      });
    return () => {
      active = false;
    };
  }, []);

  const initials = useMemo(() => {
    const words = displayName.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return 'AT';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return `${words[0].charAt(0)}${words[words.length - 1].charAt(0)}`.toUpperCase();
  }, [displayName]);

  const clearMessages = () => {
    setError('');
    setSuccess('');
  };

  const handleAvatarUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('Ảnh đại diện cần nhỏ hơn 5 MB.');
      return;
    }
    try {
      setUploadingAvatar(true);
      clearMessages();
      const formData = new FormData();
      formData.append('image', file);
      const { data } = await axiosClient.post<{ path: string }>('/upload/single', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (data?.path) {
        setAvatar(data.path);
        setAvatarFailed(false);
        setSuccess('Đã tải ảnh mới lên. Nhấn "Lưu hồ sơ" để áp dụng thay đổi.');
      }
    } catch (err: any) {
      setError(err.message || 'Không thể tải ảnh đại diện.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleProfileSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return;
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setError('Tên hiển thị không được để trống.');
      return;
    }

    try {
      setSavingProfile(true);
      clearMessages();
      const nameParts = splitName(trimmedName, user.last_name);
      const { data } = await authApi.updateProfile({
        ...nameParts,
        phone: phone.trim(),
        address: address.trim(),
        avatar: avatar.trim(),
      });
      const updated = normalizeUser(data.user, user);
      updateUser(updated);
      setDisplayName(getDisplayName(updated));
      setAvatar(updated.avatar || '');
      setAvatarFailed(false);
      setSuccess('Đã cập nhật hồ sơ tài khoản.');
    } catch (err: any) {
      setError(err.message || 'Không thể cập nhật hồ sơ.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (newPassword.length < 6) {
      setError('Mật khẩu mới cần tối thiểu 6 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Xác nhận mật khẩu mới chưa khớp.');
      return;
    }

    try {
      setSavingPassword(true);
      clearMessages();
      const { data } = await authApi.changePassword({ oldPassword, newPassword });
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(data.msg || 'Đã đổi mật khẩu.');
    } catch (err: any) {
      setError(err.message || 'Không thể đổi mật khẩu.');
    } finally {
      setSavingPassword(false);
    }
  };

  if (!user) {
    return <div className="account-state">Không tìm thấy thông tin tài khoản.</div>;
  }

  return (
    <div className="account-page">
      <header className="account-hero">
        <div className="account-avatar">
          {avatar && !avatarFailed ? <img src={avatar} alt="" onError={() => setAvatarFailed(true)} /> : initials}
        </div>
        <div>
          <p className="account-eyebrow">Hồ sơ tài khoản</p>
          <h1>{getDisplayName(user)}</h1>
          <p>{user.email} · {roleLabel[user.role]}</p>
        </div>
      </header>

      {(error || success) && (
        <div className={`account-alert ${error ? 'is-error' : 'is-success'}`}>
          {error || success}
          <button type="button" aria-label="Đóng thông báo" onClick={clearMessages}>×</button>
        </div>
      )}

      <section className="account-grid">
        <form className="account-panel" onSubmit={handleProfileSubmit}>
          <div className="account-panel-head">
            <div>
              <span>Thông tin cá nhân</span>
              <h2>Cập nhật hồ sơ</h2>
            </div>
          </div>
          <label>Tên hiển thị
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
          </label>
          <label>Email
            <input value={user.email} disabled />
          </label>
          <label>Số điện thoại
            <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Nhập số điện thoại" />
          </label>
          <label>Địa chỉ
            <textarea rows={3} value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Địa chỉ liên hệ hoặc vùng phụ trách" />
          </label>
          <div className="account-avatar-field">
            <span className="account-field-label">Ảnh đại diện</span>
            <div className="account-avatar-picker">
              <div className="account-avatar-mini">
                {avatar && !avatarFailed ? <img src={avatar} alt="" onError={() => setAvatarFailed(true)} /> : initials}
              </div>
              <div className="account-avatar-actions">
                <label className="account-upload-btn">
                  <input type="file" accept="image/*" disabled={uploadingAvatar} onChange={handleAvatarUpload} />
                  {uploadingAvatar ? 'Đang tải ảnh...' : 'Chọn ảnh từ thiết bị'}
                </label>
                {avatar && avatar !== '/uploads/sample-media/default-avatar.svg' && (
                  <button
                    type="button"
                    className="account-link-btn is-danger"
                    onClick={() => { setAvatar(''); setAvatarFailed(false); }}
                  >
                    Xóa ảnh
                  </button>
                )}
                <button
                  type="button"
                  className="account-link-btn"
                  onClick={() => setShowAvatarUrl((v) => !v)}
                >
                  {showAvatarUrl ? 'Ẩn đường dẫn' : 'Dùng đường dẫn ảnh'}
                </button>
              </div>
            </div>
            {showAvatarUrl && (
              <input
                aria-label="Đường dẫn ảnh đại diện"
                value={avatar}
                onChange={(event) => { setAvatar(event.target.value); setAvatarFailed(false); }}
                placeholder="https://example.com/anh-dai-dien.jpg hoặc /uploads/..."
              />
            )}
          </div>
          <button disabled={savingProfile || uploadingAvatar} type="submit">{uploadingAvatar ? 'Đang tải ảnh...' : savingProfile ? 'Đang lưu...' : 'Lưu hồ sơ'}</button>
        </form>

        <div className="account-side">
          <article className="account-panel account-card">
            <span>Quyền truy cập</span>
            <strong>{roleLabel[user.role]}</strong>
            <p>
              {user.role === 'admin'
                ? 'Bạn có toàn quyền quản trị người dùng, dữ liệu và cấu hình hệ thống.'
                : 'Tài khoản được cấp quyền theo vai trò để thao tác với dữ liệu truy xuất phù hợp.'}
            </p>
          </article>

          <form className="account-panel" onSubmit={handlePasswordSubmit}>
            <div className="account-panel-head">
              <div>
                <span>Bảo mật</span>
                <h2>Đổi mật khẩu</h2>
              </div>
              <button
                type="button"
                className="account-link-btn"
                onClick={() => setShowPasswords((v) => !v)}
              >
                {showPasswords ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              </button>
            </div>
            <label>Mật khẩu hiện tại
              <input type={showPasswords ? 'text' : 'password'} value={oldPassword} onChange={(event) => setOldPassword(event.target.value)} autoComplete="current-password" required />
            </label>
            <label>Mật khẩu mới
              <input type={showPasswords ? 'text' : 'password'} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" placeholder="Tối thiểu 6 ký tự" required />
            </label>
            <label>Xác nhận mật khẩu mới
              <input type={showPasswords ? 'text' : 'password'} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" placeholder="Nhập lại mật khẩu mới" required />
            </label>
            <button disabled={savingPassword} type="submit">{savingPassword ? 'Đang đổi...' : 'Đổi mật khẩu'}</button>
          </form>
        </div>
      </section>
    </div>
  );
};

export default AccountPage;
