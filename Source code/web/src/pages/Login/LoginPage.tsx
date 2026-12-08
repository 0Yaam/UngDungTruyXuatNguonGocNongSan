import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AgriLivingScene from '../../components/visual/AgriLivingScene';
import { useAuth } from '../../core/hooks/useAuth';
import './LoginPage.css';

const BrandLeafMark: React.FC = () => (
  <svg viewBox="0 0 36 36" fill="none" aria-hidden="true" width="26" height="26">
    <path d="M31 5C17.5 5 7.2 11.2 6.4 26.1 17.7 26.6 26.3 19.4 31 5Z" fill="currentColor" />
    <path d="M5.5 31C10.2 21.8 16.3 16.2 25.5 10.8" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
);

const LoginPage: React.FC = () => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState(() => localStorage.getItem('agritrace.remember-email') || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(() => !!localStorage.getItem('agritrace.remember-email'));
  const [traceCode, setTraceCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login, register, isAuthenticated } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    document.title = mode === 'login' ? 'Đăng nhập · AgriTrace' : 'Đăng ký · AgriTrace';
  }, [mode]);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');

    if (mode === 'register') {
      if (!firstName.trim() || !lastName.trim()) {
        setError('Vui lòng nhập đầy đủ họ và tên.');
        return;
      }
      if (password.length < 6) {
        setError('Mật khẩu cần tối thiểu 6 ký tự.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Xác nhận mật khẩu chưa khớp.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        await register({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: email.trim(),
          password,
        });
      } else {
        await login(email.trim(), password);
        if (remember) localStorage.setItem('agritrace.remember-email', email.trim());
        else localStorage.removeItem('agritrace.remember-email');
      }
      navigate('/');
    } catch (authError: any) {
      setError(
        authError?.message ||
          (mode === 'register'
            ? 'Đăng ký thất bại. Vui lòng kiểm tra lại thông tin.'
            : 'Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.')
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePublicLookup = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = traceCode.trim();
    if (cleaned) {
      navigate(`/trace/${encodeURIComponent(cleaned)}`);
    } else {
      navigate('/trace');
    }
  };

  return (
    <main className="login-page">
      <section className="login-story" aria-label="Giới thiệu AgriTrace">
        <AgriLivingScene className="login-story__scene" />
        <Link className="login-brand" to="/trace" aria-label="AgriTrace - tra cứu công khai">
          <span className="login-brand__leaf" aria-hidden="true"><BrandLeafMark /></span>
          <div><strong>AgriTrace</strong><small>Minh bạch từ nông trại</small></div>
        </Link>
        <div className="login-story-copy">
          <span className="login-kicker">Dữ liệu đáng tin cho mỗi mùa vụ</span>
          <h1>Mỗi nông sản <br />mang một <em>hành trình.</em></h1>
          <p>Kết nối nông hộ, đơn vị quản lý và người tiêu dùng bằng hồ sơ truy xuất rõ ràng, có thể kiểm chứng.</p>
          <div className="login-proof" aria-label="Tính năng nền tảng">
            <div><strong>Mã QR</strong><small>Mở hồ sơ truy xuất</small></div>
            <div><strong>Nhật ký</strong><small>Theo dõi từng công đoạn</small></div>
          </div>
        </div>
      </section>

      <section className="login-form-side">
        <div className="login-card">
          <div className="login-mobile-brand">
            <span className="login-brand__leaf" aria-hidden="true"><BrandLeafMark /></span>
            <strong>AgriTrace</strong>
          </div>
          <span className="login-welcome">{mode === 'login' ? 'Chào mừng trở lại' : 'Tài khoản mới'}</span>
          <h2>{mode === 'login' ? 'Đăng nhập tài khoản' : 'Tạo tài khoản'}</h2>
          <p className="login-subtitle">
            {mode === 'login'
              ? 'Tiếp tục quản lý hoặc tra cứu hành trình nông sản của bạn.'
              : 'Đăng ký để theo dõi lô nông sản, chứng nhận và báo cáo chất lượng.'}
          </p>
          <form onSubmit={handleSubmit}>
            {mode === 'register' && (
              <div className="login-name-row">
                <label htmlFor="register-first-name">
                  Họ
                  <span className="login-input">
                    <input
                      id="register-first-name"
                      type="text"
                      value={firstName}
                      onChange={(event) => setFirstName(event.target.value)}
                      placeholder="Nguyễn"
                      autoComplete="family-name"
                      required
                    />
                  </span>
                </label>
                <label htmlFor="register-last-name">
                  Tên
                  <span className="login-input">
                    <input
                      id="register-last-name"
                      type="text"
                      value={lastName}
                      onChange={(event) => setLastName(event.target.value)}
                      placeholder="Văn A"
                      autoComplete="given-name"
                      required
                    />
                  </span>
                </label>
              </div>
            )}
            <label htmlFor="login-email">
              Email
              <span className="login-input">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM4 7l8 6 8-6" /></svg>
                <input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  onInput={(event) => event.currentTarget.setCustomValidity('')}
                  onInvalid={(event) => event.currentTarget.setCustomValidity(event.currentTarget.validity.valueMissing ? 'Vui lòng nhập email.' : 'Email không đúng định dạng.')}
                  placeholder="name@example.com"
                  autoComplete="email"
                  required
                />
              </span>
            </label>
            <label htmlFor="login-password">
              Mật khẩu
              <span className="login-input">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 10V7a6 6 0 0 1 12 0v3M4 10h16v11H4z" /></svg>
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  onInput={(event) => event.currentTarget.setCustomValidity('')}
                  onInvalid={(event) => event.currentTarget.setCustomValidity('Vui lòng nhập mật khẩu.')}
                  placeholder={mode === 'register' ? 'Tối thiểu 6 ký tự' : 'Nhập mật khẩu'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  required
                />
                <button type="button" aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Ẩn' : 'Hiện'}</button>
              </span>
            </label>
            {mode === 'register' && (
              <label htmlFor="register-confirm-password">
                Xác nhận mật khẩu
                <span className="login-input">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 10V7a6 6 0 0 1 12 0v3M4 10h16v11H4z" /></svg>
                  <input
                    id="register-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="Nhập lại mật khẩu"
                    autoComplete="new-password"
                    required
                  />
                </span>
              </label>
            )}
            {mode === 'login' && (
              <div className="login-options">
                <label><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} /> Ghi nhớ email</label>
                <a href="mailto:support@agritrace.vn?subject=Hỗ trợ đặt lại mật khẩu">Quên mật khẩu?</a>
              </div>
            )}
            {error && <div className="login-error" role="alert">{error}</div>}
            <button className="login-submit" type="submit" disabled={loading}>
              {loading
                ? <><i aria-hidden="true" /> {mode === 'login' ? 'Đang đăng nhập...' : 'Đang tạo tài khoản...'}</>
                : <>{mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'} <span aria-hidden="true">→</span></>}
            </button>
          </form>

          <p className="login-switch">
            {mode === 'login' ? (
              <>
                Chưa có tài khoản?{' '}
                <button type="button" onClick={() => { setMode('register'); setError(''); }}>
                  Đăng ký ngay
                </button>
              </>
            ) : (
              <>
                Đã có tài khoản?{' '}
                <button type="button" onClick={() => { setMode('login'); setError(''); }}>
                  Quay lại đăng nhập
                </button>
              </>
            )}
          </p>

          <div className="login-divider"><span>Truy xuất công khai không cần đăng nhập</span></div>
          <form className="login-trace-lookup" onSubmit={handlePublicLookup}>
            <input
              type="search"
              aria-label="Nhập mã lô nông sản để tra cứu công khai"
              value={traceCode}
              onChange={(event) => setTraceCode(event.target.value)}
              placeholder="Nhập mã lô (VD: DL-CUCHI-2610-05)"
            />
            <button type="submit">Tra cứu</button>
          </form>
          <p className="login-help">
            <Link to="/trace">Xem danh mục nông sản công khai</Link> · <a href="mailto:support@agritrace.vn">Hỗ trợ</a>
          </p>
        </div>
        <footer>© 2026 AgriTrace · Nền tảng truy xuất nguồn gốc nông sản</footer>
      </section>
    </main>
  );
};

export default LoginPage;
