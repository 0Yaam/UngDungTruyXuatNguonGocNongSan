import crypto from 'crypto';
import User, { IUser } from '../models/User';
import { createJWT } from '../utils/jwt';
import { BadRequestError, UnauthenticatedError } from '../utils/errors';
import { validateSafeDocumentUrl } from '../utils/urlValidation';

const createUserToken = (user: IUser) => ({
  userId: user._id,
  email: user.email,
  name: `${user.first_name} ${user.last_name}`.trim(),
  first_name: user.first_name,
  last_name: user.last_name,
  avatar: user.avatar,
  phone: user.phone,
  address: user.address,
  role: user.role,
});

const normalizeEmail = (email: unknown): string => {
  if (typeof email !== 'string') {
    throw new BadRequestError('Email không hợp lệ');
  }
  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    throw new BadRequestError('Vui lòng nhập email');
  }
  return normalized;
};

export const register = async (data: {
  first_name: string;
  last_name: string;
  email: string;
  password: string;
}) => {
  const email = normalizeEmail(data.email);
  const first_name = typeof data.first_name === 'string' ? data.first_name.trim() : '';
  const last_name = typeof data.last_name === 'string' ? data.last_name.trim() : '';
  const password = typeof data.password === 'string' ? data.password : '';

  if (!first_name || !last_name || !password) {
    throw new BadRequestError('Vui lòng nhập đầy đủ họ, tên, email và mật khẩu');
  }

  const existing = await User.findOne({ email });
  if (existing) {
    throw new BadRequestError('Email đã tồn tại');
  }

  // First account becomes admin.
  const isFirst = (await User.countDocuments({})) === 0;
  const role = isFirst ? 'admin' : 'consumer';

  const user = await User.create({
    first_name,
    last_name,
    email,
    password,
    role,
  });
  const tokenUser = createUserToken(user);
  const token = createJWT(tokenUser);

  return { user: tokenUser, token };
};

export const login = async (email: string, password: string) => {
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    throw new BadRequestError('Vui lòng nhập email và mật khẩu');
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('+password');
  if (!user) {
    throw new UnauthenticatedError('Email hoặc mật khẩu không đúng');
  }

  if (user.isActive === false) {
    throw new UnauthenticatedError('Tài khoản đã bị khóa');
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new UnauthenticatedError('Email hoặc mật khẩu không đúng');
  }

  const tokenUser = createUserToken(user);
  const token = createJWT(tokenUser);

  return { user: tokenUser, token };
};

export const getCurrentUser = async (userId: string) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new UnauthenticatedError('Không tìm thấy tài khoản');
  }
  return createUserToken(user);
};

export const getAllUsers = async () => {
  return User.find({}).select('-password');
};

export const getUserById = async (userId: string) => {
  const user = await User.findById(userId).select('-password');
  if (!user) {
    throw new BadRequestError(`Không tìm thấy người dùng ${userId}`);
  }
  return user;
};

export const updateUser = async (
  userId: string,
  data: Partial<IUser>
) => {
  const allowedFields: Record<string, unknown> = {};
  if (typeof data.first_name === 'string') {
    allowedFields.first_name = data.first_name.trim();
  }
  if (typeof data.last_name === 'string') {
    allowedFields.last_name = data.last_name.trim();
  }
  if (typeof data.phone === 'string') {
    allowedFields.phone = data.phone.trim();
  }
  if (typeof data.address === 'string') {
    allowedFields.address = data.address.trim();
  }
  if (typeof data.avatar === 'string') {
    const trimmedAvatar = data.avatar.trim();
    const validatedAvatar = trimmedAvatar
      ? validateSafeDocumentUrl(trimmedAvatar, 'Đường dẫn ảnh đại diện không hợp lệ')
      : undefined;
    allowedFields.avatar = validatedAvatar || '/uploads/sample-media/default-avatar.svg';
  }

  const user = await User.findByIdAndUpdate(userId, allowedFields, {
    new: true,
    runValidators: true,
  }).select('-password');

  if (!user) {
    throw new BadRequestError(`Không tìm thấy người dùng ${userId}`);
  }

  return user;
};

export const forgotPassword = async (email: string) => {
  const normalizedEmail = normalizeEmail(email);
  const user = await User.findOne({ email: normalizedEmail });

  if (user && user.isActive !== false) {
    const resetToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(resetToken).digest('hex');

    user.resetPasswordToken = hashedToken;
    user.resetPasswordExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await user.save();
  }

  return {
    msg: 'Nếu email tồn tại trong hệ thống, hướng dẫn đặt lại mật khẩu đã được ghi nhận. Vui lòng liên hệ quản trị viên để được hỗ trợ cấp lại quyền truy cập.',
  };
};

export const resetPassword = async (token: string, newPassword: string) => {
  if (typeof token !== 'string' || !token.trim()) {
    throw new BadRequestError('Token không hợp lệ hoặc đã hết hạn');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 6) {
    throw new BadRequestError('Mật khẩu mới tối thiểu 6 ký tự');
  }

  const hashedToken = crypto.createHash('sha256').update(token.trim()).digest('hex');

  const user = await User.findOne({
    resetPasswordToken: hashedToken,
    resetPasswordExpires: { $gt: new Date() },
  }).select('+password +resetPasswordToken +resetPasswordExpires');

  if (!user) {
    throw new BadRequestError('Token không hợp lệ hoặc đã hết hạn');
  }

  user.password = newPassword;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  await user.save();

  return { msg: 'Đặt lại mật khẩu thành công' };
};

export const changePassword = async (
  userId: string,
  oldPassword: string,
  newPassword: string
) => {
  if (typeof oldPassword !== 'string' || !oldPassword) {
    throw new BadRequestError('Vui lòng nhập mật khẩu hiện tại');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 6) {
    throw new BadRequestError('Mật khẩu mới tối thiểu 6 ký tự');
  }

  const user = await User.findById(userId).select('+password');
  if (!user) {
    throw new BadRequestError('Người dùng không tồn tại');
  }

  const isMatch = await user.comparePassword(oldPassword);
  if (!isMatch) {
    throw new BadRequestError('Mật khẩu cũ không đúng');
  }

  user.password = newPassword;
  await user.save();

  return { msg: 'Đổi mật khẩu thành công' };
};
