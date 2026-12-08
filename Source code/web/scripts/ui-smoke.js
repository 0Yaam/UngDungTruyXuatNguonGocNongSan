// Run with the web dev server on port 3000:
// playwright-cli open http://localhost:3000
// playwright-cli run-code --filename scripts/ui-smoke.js
async (page) => {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const product = {
    _id: '6b2000000000000000000005', name: 'Xoài Cát', batch_code: 'XOAI-001',
    type: 'Plant', category: 'Trái cây', origin: 'Đồng Tháp', status: 'active',
    initial_quantity: 100, current_quantity: 80, unit: 'kg',
    createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z',
  };
  let unread = true;
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.unrouteAll();
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/notice1/read')) unread = false;
    const body = path === '/api/v1/products' ? { products: [product] }
      : path === `/api/v1/products/${product._id}` ? { product }
      : path === '/api/v1/farming-areas' ? { farmingAreas: [] }
      : path === '/api/v1/certifications' ? { certifications: [] }
      : path === '/api/v1/quality-inspections' ? { inspections: [] }
      : path === '/api/v1/supply-chain/records' ? { records: [] }
      : path === '/api/v1/supply-chain/organizations' ? { organizations: [] }
      : path === '/api/v1/notifications/unread-count' ? { count: unread ? 1 : 0 }
      : path === '/api/v1/notifications' ? { notifications: [{
        _id: 'notice1', title: 'Sự kiện mới', message: 'Nhật ký đã cập nhật',
        type: 'info', category: 'product', relatedEntity: { type: 'product', id: product._id }, isRead: !unread,
      }] } : {};
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://localhost:3000/login');
  let loginPosts = 0;
  page.on('request', (request) => { if (request.url().endsWith('/auth/login')) loginPosts += 1; });
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  check(loginPosts === 0, 'Empty login sent a request');
  check(await page.locator('#login-email').evaluate((input) => input.validationMessage === 'Vui lòng nhập email.'), 'Login validation is missing');

  await page.evaluate(() => {
    localStorage.setItem('token', 'demo');
    localStorage.setItem('user', JSON.stringify({ name: 'Demo Admin', email: 'admin@example.com', role: 'admin' }));
  });
  await page.goto('http://localhost:3000/products');
  await page.getByRole('button', { name: 'Tạo lô mới' }).click();
  await page.getByRole('dialog').waitFor();
  await page.waitForFunction(() => !!document.activeElement?.closest('[role=dialog]'));
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.textContent?.includes('Tạo lô mới'));

  await page.goto('http://localhost:3000/');
  await page.getByRole('button', { name: /Thông báo/ }).click();
  await page.getByRole('button', { name: /Sự kiện mới/ }).click();
  await page.waitForURL(`**/products/${product._id}`);
  check(!unread, 'Notification was not marked as read');

  await page.evaluate(() => localStorage.setItem('user', JSON.stringify({ name: 'Khách hàng', email: 'consumer@example.com', role: 'consumer' })));
  await page.goto('http://localhost:3000/products');
  await page.getByRole('heading', { name: 'Quản lý lô nông sản' }).waitFor();
  check(await page.getByRole('button', { name: 'Tạo lô mới' }).count() === 0, 'Consumer can create a product');
  check(await page.getByRole('link', { name: 'Nhật ký' }).count() === 0, 'Consumer sees a forbidden journal route');
  await page.goto('http://localhost:3000/admin');
  await page.waitForURL('http://localhost:3000/');
  check(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`);
  return 'UI smoke passed: login, modal, notification, consumer permissions';
}
