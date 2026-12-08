import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import User from '../models/User';
import FarmingArea from '../models/FarmingArea';
import Certification from '../models/Certification';
import Product from '../models/Product';
import TraceEvent from '../models/TraceEvent';
import InventoryTransaction from '../models/InventoryTransaction';
import SupplyChainRecord from '../models/SupplyChainRecord';
import { getPublicTrace, listPublicProducts } from './publicTrace.service';
import { getAllProducts, getProductById, updateProductStatus, createProduct, updateProduct, updateProductCameras } from './product.service';
import { updateUser } from './auth.service';
import { updateCertification } from './certification.service';
import {
  createFarmingArea,
  getAllFarmingAreas,
  getFarmingAreaById,
  getFarmingAreasByOwner,
  updateFarmingArea,
} from './farmingArea.service';
import { createCamera, heartbeatByAgent, rotateIngestKey, updateCamera } from './camera.service';
import Camera from '../models/Camera';
import { previewCameraTask } from './cameraTask.service';
import { adjustInventory, mergeProducts, recallProduct, splitProduct } from './inventory.service';
import { getBatchBlockchainSnapshot, getIndexedTransactionsForBatch } from './blockchain/query.service';
import {
  blockchainErrorMessage,
  createTraceEvent,
  getEventsByProduct,
  getFullTrace,
  isBlockchainUnavailable,
  verifyTraceEvent,
} from './traceEvent.service';
import {
  create as createInspection,
  getAll as getAllInspections,
  getById as getInspectionById,
  getByProduct as getInspectionsByProduct,
} from './qualityInspection.service';
import {
  createRecord as createSupplyChainRecord,
  getProductLineage,
  getRecords as getSupplyChainRecords,
  getRecordsByProduct as getSupplyChainRecordsByProduct,
  updateRecord as updateSupplyChainRecord,
} from './supplyChain.service';
import {
  exportProductToPDF,
  generateQRCode,
  generateQRCodesPDFBatch,
} from './export.service';
import { getEventStats, searchProducts } from './search.service';
import { validateSafeDocumentUrl, validateSafeStreamUrl } from '../utils/urlValidation';

let memoryServer: MongoMemoryServer | null = null;
let testDbName = '';
let farmerId = '';
let areaId = '';

const buildTestUri = (baseUri: string, dbName: string) => {
  const url = new URL(baseUri);
  url.pathname = `/${dbName}`;
  return url.toString();
};

const connectTestMongo = async () => {
  testDbName = `agritrace_regression_${process.pid}_${Date.now()}`;
  const candidates: string[] = [];
  const envUri = process.env.DB_URI || process.env.MONGO_URI;
  if (envUri) {
    try {
      candidates.push(buildTestUri(envUri, testDbName));
    } catch {
      // ignore invalid env URI
    }
  }
  candidates.push(`mongodb://127.0.0.1:27017/${testDbName}`);

  for (const uri of candidates) {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 2000 });
      return;
    } catch {
      await mongoose.disconnect().catch(() => undefined);
    }
  }
  memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri(testDbName));
};

before(async () => {
  await connectTestMongo();
  const farmer = await User.create({
    first_name: 'Nông',
    last_name: 'Hộ Test',
    email: `farmer.${Date.now()}@test.local`,
    password: 'Password@2026',
    role: 'farmer',
    isActive: true,
  });
  farmerId = farmer._id.toString();

  const area = await FarmingArea.create({
    name: 'Vùng Test Hồi Quy',
    address: 'Đà Lạt, Lâm Đồng',
    area_size: 2.5,
    owner: farmer._id,
    status: 'active',
  });
  areaId = area._id.toString();
});

after(async () => {
  if (mongoose.connection.readyState === 1) {
    // Wait for background Mongoose autoIndex creation and fire-and-forget
    // notification writes to settle so dropDatabase() does not get recreated.
    await Promise.allSettled(
      Object.values(mongoose.models).map((model) => model.init())
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    await mongoose.connection.dropDatabase().catch(() => undefined);
    await mongoose.disconnect().catch(() => undefined);
  }
  if (memoryServer) {
    await memoryServer.stop().catch(() => undefined);
  }
});

test('public trace distinguishes 12-char batch_code from 24-hex ObjectId', async () => {
  const batchCode12 = 'XOAI-2610-01';
  assert.equal(batchCode12.length, 12);

  const product = await Product.create({
    name: 'Xoài Cát 12-char',
    batch_code: batchCode12,
    category: 'Xoài',
    type: 'Plant',
    description: 'Kiểm thử phân biệt batch_code 12 ký tự',
    origin: 'Đồng Tháp',
    farming_area: areaId,
    initial_quantity: 50,
    current_quantity: 50,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  const byCode = await getPublicTrace(batchCode12.toLowerCase());
  assert.equal(byCode.product._id.toString(), product._id.toString());
  assert.equal(byCode.product.batch_code, batchCode12);

  const byId = await getPublicTrace(product._id.toString());
  assert.equal(byId.product._id.toString(), product._id.toString());

  // 24-hex string that does not exist must return NotFoundError cleanly (never CastError)
  await assert.rejects(
    () => getPublicTrace('6b2000000000000000009999'),
    /Không tìm thấy/
  );
  // 12-char unknown batch code must also return NotFoundError cleanly
  await assert.rejects(
    () => getPublicTrace('XXXX-9999-99'),
    /Không tìm thấy/
  );
});

test('draft products are blocked from public trace, search and consumer views', async () => {
  const draft = await Product.create({
    name: 'Lô Nháp Nội Bộ',
    batch_code: 'NHAP-2610-99',
    category: 'Rau',
    type: 'Plant',
    description: 'Không được hiển thị công khai',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 10,
    current_quantity: 10,
    unit: 'kg',
    status: 'draft',
    created_by: farmerId,
  });

  await assert.rejects(() => getPublicTrace(draft._id.toString()), /Không tìm thấy/);
  await assert.rejects(() => getPublicTrace('NHAP-2610-99'), /Không tìm thấy/);

  const catalog = await listPublicProducts('NHAP-2610-99', 20);
  assert.equal(
    catalog.products.some((item: any) => item._id.toString() === draft._id.toString()),
    false
  );

  const consumerProducts = await getAllProducts('consumer');
  assert.equal(
    consumerProducts.some((item) => item._id.toString() === draft._id.toString()),
    false
  );
  await assert.rejects(() => getProductById(draft._id.toString(), 'consumer'), /Không tìm thấy/);

  const adminProduct = await getProductById(draft._id.toString(), 'admin');
  assert.equal(adminProduct._id.toString(), draft._id.toString());

  const searchDraft = await searchProducts({ status: 'draft' }, { page: 1, limit: 20 });
  assert.equal(
    searchDraft.data.some((item: any) => item._id.toString() === draft._id.toString()),
    false
  );
});

test('certifications keep revoked status on expiry update and sync expired on farming area reads', async () => {
  const revokedCert = await Certification.create({
    name: 'Chứng nhận bị thu hồi',
    type: 'VietGAP',
    issuing_authority: 'Sở NN&PTNT',
    certificate_number: `REV-${Date.now()}`,
    issue_date: new Date('2025-01-01'),
    expiry_date: new Date('2027-01-01'),
    status: 'revoked',
    farming_area: areaId,
    holder: farmerId,
  });

  const updatedRevoked = await updateCertification(revokedCert._id.toString(), {
    expiry_date: new Date('2028-06-01'),
  });
  assert.equal(updatedRevoked.status, 'revoked');

  const staleExpiredCert = await Certification.create({
    name: 'Chứng nhận đã quá hạn',
    type: 'GlobalGAP',
    issuing_authority: 'Tổ chức kiểm định',
    certificate_number: `EXP-${Date.now()}`,
    issue_date: new Date('2020-01-01'),
    expiry_date: new Date('2021-01-01'),
    status: 'valid',
    farming_area: areaId,
    holder: farmerId,
  });

  await FarmingArea.findByIdAndUpdate(areaId, {
    $addToSet: { certifications: { $each: [revokedCert._id, staleExpiredCert._id] } },
  });

  const fetchedArea = await getFarmingAreaById(areaId);
  const certs = fetchedArea.certifications as unknown as Array<{ _id: Types.ObjectId; status: string }>;
  const expiredEntry = certs.find((c) => c._id.toString() === staleExpiredCert._id.toString());
  const revokedEntry = certs.find((c) => c._id.toString() === revokedCert._id.toString());

  assert.equal(expiredEntry?.status, 'expired');
  assert.equal(revokedEntry?.status, 'revoked');

  const allAreas = await getAllFarmingAreas();
  const ownerAreas = await getFarmingAreasByOwner(farmerId);
  assert.ok(allAreas.length >= 1);
  assert.ok(ownerAreas.length >= 1);
});

test('recall supports quantity=0 and blocks duplicate recall or new trace events', async () => {
  const zeroStockProduct = await Product.create({
    name: 'Cà chua hết tồn cần thu hồi',
    batch_code: 'ZERO-2610-01',
    category: 'Cà chua',
    type: 'Plant',
    description: 'Lô đã phân phối hết nhưng cần phát lệnh thu hồi',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 100,
    current_quantity: 0,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  await assert.rejects(
    () =>
      recallProduct(
        zeroStockProduct._id.toString(),
        { quantity: -1, reason: 'Lý do hợp lệ trên 5 ký tự' },
        farmerId,
        'farmer'
      ),
    /không được âm/
  );

  await assert.rejects(
    () =>
      recallProduct(
        zeroStockProduct._id.toString(),
        { quantity: 0, reason: 'ngắn' },
        farmerId,
        'farmer'
      ),
    /tối thiểu 5 ký tự/
  );

  const recalled = await recallProduct(
    zeroStockProduct._id.toString(),
    { quantity: 0, reason: 'Phát hiện dư lượng sau khi phân phối hết hàng' },
    farmerId,
    'farmer'
  );
  assert.equal(recalled.product.status, 'recalled');
  assert.equal(recalled.product.current_quantity, 0);
  assert.equal(recalled.balance.recalled, 0);
  assert.equal(recalled.balance.balanced, true);

  const recallEvents = await TraceEvent.find({ product: zeroStockProduct._id });
  assert.equal(recallEvents.length, 1);
  assert.equal(recallEvents[0].eventType, 'STATUS_UPDATE');

  // Cannot recall twice
  await assert.rejects(
    () =>
      recallProduct(
        zeroStockProduct._id.toString(),
        { reason: 'Thu hồi lần 2 không hợp lệ' },
        farmerId,
        'farmer'
      ),
    /đã ở trạng thái thu hồi/
  );

  // Cannot add new trace events to recalled product
  await assert.rejects(
    () =>
      createTraceEvent(
        {
          product: zeroStockProduct._id.toString(),
          eventType: 'HARVESTING',
          description: 'Ghi thêm sau thu hồi',
        },
        farmerId,
        'farmer'
      ),
    /đã bị thu hồi/
  );

  // Cannot create STATUS_UPDATE via createTraceEvent
  await assert.rejects(
    () =>
      createTraceEvent(
        {
          product: zeroStockProduct._id.toString(),
          eventType: 'STATUS_UPDATE',
          description: 'Tạo trực tiếp status update',
        },
        farmerId,
        'farmer'
      ),
    /chuyển trạng thái/
  );
});

test('blockchain outage detection covers Docker DNS/network failures without leaking RPC URL', () => {
  const dnsErr = Object.assign(new Error('getaddrinfo ENOTFOUND blockchain'), { code: 'ENOTFOUND' });
  assert.equal(isBlockchainUnavailable(dnsErr), true);
  const dnsMsg = blockchainErrorMessage(dnsErr);
  assert.match(dnsMsg, /Không kết nối được node blockchain/);
  assert.doesNotMatch(dnsMsg, /http:\/\/|https:\/\//);

  const nestedCauseErr = { message: 'fetch failed', cause: { code: 'ECONNREFUSED' } };
  assert.equal(isBlockchainUnavailable(nestedCauseErr), true);
  assert.match(blockchainErrorMessage(nestedCauseErr), /Không kết nối được node blockchain/);

  const missingContractErr = new Error('could not decode result data (value="0x")');
  assert.equal(isBlockchainUnavailable(missingContractErr), true);
  assert.match(blockchainErrorMessage(missingContractErr), /Không tìm thấy smart contract/);

  const appErr = new Error('Batch already exists');
  assert.equal(isBlockchainUnavailable(appErr), false);
  assert.equal(blockchainErrorMessage(appErr), 'Batch already exists');

  const coalescedRpcErr = new Error('could not coalesce error (error={ "code": -32000, "message": "Nonce too high" })');
  assert.equal(isBlockchainUnavailable(coalescedRpcErr), false);
});

test('internal trace resolves batch_code case-insensitively and blocks draft across trace, inspection, supply chain, and event stats', async () => {
  const activeProduct = await Product.create({
    name: 'Dưa Lưới Tra Cứu Mã',
    batch_code: 'DL-CODE-2610',
    category: 'Dưa lưới',
    type: 'Plant',
    description: 'Kiểm thử tra cứu nội bộ bằng batch_code',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 80,
    current_quantity: 80,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  const draftProduct = await Product.create({
    name: 'Lô Nháp Kiểm Tra Quyền',
    batch_code: 'DRFT-2610-02',
    category: 'Rau củ',
    type: 'Plant',
    description: 'Bản nháp không được lộ qua endpoint public/consumer',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 20,
    current_quantity: 20,
    unit: 'kg',
    status: 'draft',
    created_by: farmerId,
  });

  const draftEvent = await TraceEvent.create({
    product: draftProduct._id,
    batchId: draftProduct._id.toString(),
    eventType: 'SEEDING',
    description: 'Gieo hạt lô nháp',
    recorded_by: farmerId,
    onChainStatus: 'skipped',
    dataHashVersion: 'v2',
  });

  const activeEvent = await TraceEvent.create({
    product: activeProduct._id,
    batchId: activeProduct._id.toString(),
    eventType: 'SEEDING',
    description: 'Gieo hạt lô hoạt động',
    recorded_by: farmerId,
    onChainStatus: 'skipped',
    dataHashVersion: 'v2',
  });

  // getFullTrace & getEventsByProduct accept case-insensitive batch_code
  const fullByCode = await getFullTrace('dl-code-2610', 'consumer');
  assert.equal(fullByCode.product._id.toString(), activeProduct._id.toString());
  const eventsByCode = await getEventsByProduct('dl-code-2610', 'consumer');
  assert.equal(eventsByCode.length, 1);
  assert.equal(eventsByCode[0]._id.toString(), activeEvent._id.toString());

  // Consumer/anonymous blocked from draft on getFullTrace, getEventsByProduct, verifyTraceEvent
  await assert.rejects(() => getFullTrace(draftProduct._id.toString(), 'consumer'), /Không tìm thấy/);
  await assert.rejects(() => getFullTrace('DRFT-2610-02', 'consumer'), /Không tìm thấy/);
  await assert.rejects(() => getEventsByProduct(draftProduct._id.toString(), 'consumer'), /Không tìm thấy/);
  await assert.rejects(() => verifyTraceEvent(draftEvent._id.toString(), 'consumer'), /Không tìm thấy/);
  await assert.rejects(() => verifyTraceEvent(draftEvent._id.toString(), undefined), /Không tìm thấy/);

  // Admin can still read draft trace & verify draft event
  const adminFull = await getFullTrace('DRFT-2610-02', 'admin');
  assert.equal(adminFull.product._id.toString(), draftProduct._id.toString());
  const adminVerify = await verifyTraceEvent(draftEvent._id.toString(), 'admin');
  assert.equal(adminVerify.event._id.toString(), draftEvent._id.toString());

  // Quality inspections: admin creates on draft; public/consumer cannot see it
  const draftInspection = await createInspection(
    {
      product: draftProduct._id.toString(),
      report_number: `LAB-DRAFT-${Date.now()}`,
      inspection_type: 'PESTICIDE_RESIDUE',
      laboratory: 'Trung tâm kiểm nghiệm nội bộ',
      sample_date: new Date(),
      result: 'passed',
      summary: 'Đạt ngưỡng an toàn',
    },
    farmerId
  );
  assert.ok(draftInspection);
  await assert.rejects(() => getInspectionsByProduct(draftProduct._id.toString(), undefined), /Không tìm thấy/);
  await assert.rejects(() => getInspectionsByProduct(draftProduct._id.toString(), 'consumer'), /Không tìm thấy/);
  await assert.rejects(() => getInspectionById(draftInspection!._id.toString(), undefined), /Không tìm thấy/);
  const publicInspections = await getAllInspections({}, undefined);
  assert.equal(
    publicInspections.some((item: any) => item._id.toString() === draftInspection!._id.toString()),
    false
  );
  const adminInspections = await getInspectionsByProduct(draftProduct._id.toString(), 'admin');
  assert.equal(adminInspections.length, 1);

  // Supply chain records & lineage: admin creates on draft; public/consumer cannot see it
  const draftRecord = await createSupplyChainRecord(
    {
      product: draftProduct._id.toString(),
      operation_type: 'WAREHOUSE_IN',
      title: 'Nhập kho thử lô nháp',
      status: 'COMPLETED',
    },
    farmerId,
    'admin'
  );
  assert.ok(draftRecord);
  await assert.rejects(() => getSupplyChainRecordsByProduct(draftProduct._id.toString(), undefined), /Không tìm thấy/);
  await assert.rejects(() => getProductLineage(draftProduct._id.toString(), undefined), /Không tìm thấy/);
  await assert.rejects(() => getProductLineage(draftProduct._id.toString(), 'consumer'), /Không tìm thấy/);
  const publicRecords = await getSupplyChainRecords({}, undefined);
  assert.equal(
    publicRecords.some((item: any) => item._id.toString() === draftRecord!._id.toString()),
    false
  );
  const adminLineage = await getProductLineage(draftProduct._id.toString(), 'admin');
  assert.equal(adminLineage.records.length, 1);

  // Event stats exclude draft product events
  const stats = await getEventStats();
  const publicProductsCounted = await Product.find({ isDeleted: { $ne: true }, status: { $ne: 'draft' } }).distinct('_id');
  const expectedPublicEvents = await TraceEvent.countDocuments({ product: { $in: publicProductsCounted } });
  assert.equal(stats.total, expectedPublicEvents);

  // Draft QR exports blocked, PDF report still succeeds cleanly
  await assert.rejects(() => generateQRCode(draftProduct._id.toString(), { role: 'admin', userId: farmerId }), /Bản nháp/);
  await assert.rejects(() => generateQRCodesPDFBatch([draftProduct._id.toString()]), /Bản nháp/);
  const draftPdf = await exportProductToPDF(draftProduct._id.toString(), { role: 'admin', userId: farmerId });
  assert.ok(Buffer.isBuffer(draftPdf) && draftPdf.length > 500);
});

test('validateSafeDocumentUrl blocks path traversal, double-encoding, query/fragment/slash smuggling, and dangerous schemes', () => {
  assert.equal(validateSafeDocumentUrl('https://example.com/docs/vietgap.pdf'), 'https://example.com/docs/vietgap.pdf');
  assert.equal(validateSafeDocumentUrl('/uploads/cert-2026.pdf'), '/uploads/cert-2026.pdf');
  assert.equal(validateSafeDocumentUrl('/uploads/sample-media/demo-vietgap-certificate.txt'), '/uploads/sample-media/demo-vietgap-certificate.txt');
  assert.equal(validateSafeDocumentUrl(''), undefined);

  for (const invalid of [
    '/uploads/../../etc/passwd',
    '/uploads/..%2fsecret.txt',
    '/uploads/%252e%252e/secret',
    '/uploads/%252e%252e%252fsecret',
    '/uploads/%25252e%25252e/secret',
    '/uploads/sub\\file.pdf',
    '/uploads/sub%5cfile.pdf',
    '/uploads/file.pdf?download=1',
    '/uploads/file.pdf%3fdownload=1',
    '/uploads/file.pdf#frag',
    '/uploads/file.pdf%23frag',
    '/uploads//etc/passwd',
    '/uploads/a//b.pdf',
    '/uploads/a%2fb.pdf',
    '/uploads/.',
    '/uploads/./a.pdf',
    '/uploads/a.pdf/',
    '/uploads/a%00.pdf',
    '/uploads/',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'http://',
    'https://example.com/bad url.pdf',
  ]) {
    assert.throws(() => validateSafeDocumentUrl(invalid), /không hợp lệ|không được phép/, `Expected rejection for: ${invalid}`);
  }
});

test('updateProductStatus to recalled delegates to recallProduct and balances inventory + supply chain', async () => {
  const product = await Product.create({
    name: 'Rau Cải Thu Hồi Qua Status',
    batch_code: 'RC-REC-2610',
    category: 'Rau cải',
    type: 'Plant',
    description: 'Kiểm thử hợp nhất luồng thu hồi qua PATCH status',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 42.5,
    current_quantity: 42.5,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  const updated = await updateProductStatus(
    product._id.toString(),
    {
      status: 'recalled',
      reason: 'Phát hiện mẫu không đạt chuẩn an toàn vệ sinh',
      note: 'Thu hồi toàn bộ tồn kho còn lại',
    },
    farmerId,
    'farmer'
  );

  assert.equal(updated.status, 'recalled');
  assert.equal(updated.current_quantity, 0);

  const recallTx = await InventoryTransaction.findOne({ product: product._id, type: 'RECALL_OUT' });
  assert.ok(recallTx);
  assert.equal(recallTx!.quantity, 42.5);
  assert.equal(recallTx!.balance_before, 42.5);
  assert.equal(recallTx!.balance_after, 0);

  const recallSc = await SupplyChainRecord.findOne({ product: product._id, operation_type: 'RECALL' });
  assert.ok(recallSc);
  assert.equal(recallSc!.quantity, 42.5);

  const statusEvents = await TraceEvent.find({ product: product._id, eventType: 'STATUS_UPDATE' });
  assert.equal(statusEvents.length, 1);
});

test('validateSafeStreamUrl, live_cameras and avatar URL validation block unsafe schemes and traversal', async () => {
  assert.equal(validateSafeStreamUrl('https://example.com/cam.mjpg'), 'https://example.com/cam.mjpg');
  assert.equal(validateSafeStreamUrl('phone://cam-demo-01'), 'phone://CAM-DEMO-01');
  for (const bad of [
    'javascript:alert(1)',
    'javascript:alert(1)//player.vimeo.com/video/123',
    'data:text/html,boom',
    'phone://bad path',
    'file:///etc/passwd',
    '',
  ]) {
    assert.throws(() => validateSafeStreamUrl(bad), /không hợp lệ/);
  }

  await assert.rejects(
    () => updateUser(farmerId, { avatar: '/uploads/../../etc/passwd' }),
    /không hợp lệ/
  );
  await assert.rejects(
    () => updateUser(farmerId, { avatar: 'javascript:alert(1)' }),
    /không hợp lệ/
  );

  await assert.rejects(
    () =>
      createProduct(
        {
          name: 'Lô kiểm tra tồn và camera',
          category: 'Rau',
          type: 'Plant',
          description: 'Test validation',
          farming_area: areaId,
          initial_quantity: 10,
          current_quantity: 50,
        },
        farmerId,
        'farmer'
      ),
    /không được vượt quá số lượng ban đầu/
  );

  const validProd = await Product.create({
    name: 'Lô kiểm tra camera URL',
    batch_code: `CAM-URL-${Date.now()}`,
    category: 'Rau',
    type: 'Plant',
    description: 'Kiểm thử URL camera',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 10,
    current_quantity: 10,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  await assert.rejects(
    () =>
      updateProductCameras(
        validProd._id.toString(),
        [{ name: 'Cam độc hại', stream_url: 'javascript:alert(1)', is_active: true }],
        farmerId,
        'farmer'
      ),
    /http:\/\/, https:\/\/ hoặc phone:\/\//
  );
});

test('farming area rejects empty coordinate strings instead of coercing to (0, 0)', async () => {
  await assert.rejects(
    () =>
      createFarmingArea(
        {
          name: 'Vùng tọa độ rỗng',
          address: 'Đà Lạt',
          coordinates: { lat: '' as any, lng: '' as any },
        },
        farmerId
      ),
    /Vĩ độ/
  );
  await assert.rejects(
    () =>
      createFarmingArea(
        {
          name: 'Vùng tọa độ null',
          address: 'Đà Lạt',
          coordinates: { lat: 10.5, lng: null as any },
        },
        farmerId
      ),
    /Kinh độ/
  );
});

test('inventory adjust initializes initial_quantity on zero-stock IN and split blocks draft + preserves stock on error', async () => {
  const zeroProd = await Product.create({
    name: 'Lô khởi tạo 0',
    batch_code: `ZERO-IN-${Date.now()}`,
    category: 'Rau',
    type: 'Plant',
    description: 'Lô bắt đầu từ 0',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 0,
    current_quantity: 0,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  const adjusted = await adjustInventory(
    zeroProd._id.toString(),
    { type: 'IN', quantity: 25, note: 'Nhập thu hoạch đợt 1' },
    farmerId,
    'farmer'
  );
  assert.equal(adjusted.product.current_quantity, 25);
  assert.equal(adjusted.product.initial_quantity, 25);
  assert.equal(adjusted.transaction.balance_before, 0);
  assert.equal(adjusted.transaction.balance_after, 25);

  // Invalid child type must NOT debit source stock
  await assert.rejects(
    () =>
      splitProduct(
        zeroProd._id.toString(),
        {
          quantity: 10,
          children: [{ name: 'Con lỗi', type: 'InvalidType' as any, quantity: 10 }],
        },
        farmerId,
        'farmer'
      ),
    /không hợp lệ/
  );
  const afterFailedSplit = await Product.findById(zeroProd._id);
  assert.equal(afterFailedSplit?.current_quantity, 25);

  const draftProd = await Product.create({
    name: 'Lô nháp không được tách',
    batch_code: `DRFT-SPL-${Date.now()}`,
    category: 'Rau',
    type: 'Plant',
    description: 'Draft batch',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 20,
    current_quantity: 20,
    unit: 'kg',
    status: 'draft',
    created_by: farmerId,
  });
  await assert.rejects(
    () =>
      splitProduct(
        draftProd._id.toString(),
        { quantity: 10, children: [{ quantity: 10 }] },
        farmerId,
        'farmer'
      ),
    /bản nháp/
  );
});

test('blockchain batch queries resolve batch_code case-insensitively and hide draft or deleted batches from public', async () => {
  const pubBatchCode = `BC-PUB-${Date.now()}`;
  const pubProd = await Product.create({
    name: 'Lô blockchain công khai',
    batch_code: pubBatchCode,
    category: 'Trái cây',
    type: 'Plant',
    description: 'Kiểm thử truy vấn blockchain theo mã lô',
    origin: 'Tiền Giang',
    farming_area: areaId,
    initial_quantity: 100,
    current_quantity: 100,
    unit: 'kg',
    status: 'active',
    batchTxHash: '0x' + 'a'.repeat(64),
    created_by: farmerId,
  });

  const byCode = await getIndexedTransactionsForBatch(pubBatchCode.toLowerCase(), undefined);
  assert.equal(byCode.length, 1);
  assert.equal(byCode[0].kind, 'BATCH_CREATED');

  const snapByCode = await getBatchBlockchainSnapshot(pubBatchCode.toLowerCase(), undefined);
  assert.equal(snapByCode.batchId, pubProd._id.toString());
  assert.equal(snapByCode.indexedTransactions.length, 1);

  const draftCode = `BC-DRFT-${Date.now()}`;
  const draftProd = await Product.create({
    name: 'Lô blockchain nháp',
    batch_code: draftCode,
    category: 'Trái cây',
    type: 'Plant',
    description: 'Draft',
    origin: 'Tiền Giang',
    farming_area: areaId,
    initial_quantity: 10,
    current_quantity: 10,
    unit: 'kg',
    status: 'draft',
    batchTxHash: '0x' + 'b'.repeat(64),
    created_by: farmerId,
  });

  await assert.rejects(() => getIndexedTransactionsForBatch(draftProd._id.toString(), undefined), /Không tìm thấy/);
  await assert.rejects(() => getIndexedTransactionsForBatch(draftCode, 'consumer'), /Không tìm thấy/);
  await assert.rejects(() => getBatchBlockchainSnapshot(draftCode, undefined), /Không tìm thấy/);

  const adminTxs = await getIndexedTransactionsForBatch(draftCode, 'admin');
  assert.equal(adminTxs.length, 1);

  const deletedProd = await Product.create({
    name: 'Lô đã xóa',
    batch_code: `BC-DEL-${Date.now()}`,
    category: 'Trái cây',
    type: 'Plant',
    description: 'Deleted',
    origin: 'Tiền Giang',
    farming_area: areaId,
    initial_quantity: 10,
    current_quantity: 10,
    unit: 'kg',
    status: 'active',
    isDeleted: true,
    created_by: farmerId,
  });
  await assert.rejects(() => getBatchBlockchainSnapshot(deletedProd._id.toString(), 'admin'), /Không tìm thấy/);
});

test('mergeProducts validates inputs, initializes zero-stock target, and prevents concurrent double-spend or double-recall', async () => {
  const srcA = await Product.create({
    name: 'Lô nguồn gộp A',
    batch_code: `MRG-A-${Date.now()}`,
    category: 'Xoài',
    type: 'Plant',
    description: 'Nguồn A',
    origin: 'Tiền Giang',
    farming_area: areaId,
    initial_quantity: 50,
    current_quantity: 50,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });
  const srcB = await Product.create({
    name: 'Lô nguồn gộp B',
    batch_code: `MRG-B-${Date.now()}`,
    category: 'Xoài',
    type: 'Plant',
    description: 'Nguồn B',
    origin: 'Tiền Giang',
    farming_area: areaId,
    initial_quantity: 40,
    current_quantity: 40,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });
  const zeroTarget = await Product.create({
    name: 'Lô đích tồn 0',
    batch_code: `MRG-ZERO-${Date.now()}`,
    category: 'Xoài',
    type: 'Plant',
    description: 'Đích khởi tạo 0',
    origin: 'Tiền Giang',
    farming_area: areaId,
    initial_quantity: 0,
    current_quantity: 0,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  // Invalid target live_cameras URL must fail BEFORE debiting sources
  await assert.rejects(
    () =>
      mergeProducts(
        {
          sources: [
            { product: srcA._id.toString(), quantity: 20 },
            { product: srcB._id.toString(), quantity: 20 },
          ],
          target: {
            name: 'Lô gộp lỗi camera',
            live_cameras: [{ name: 'Bad', stream_url: 'javascript:alert(1)', is_active: true }],
          },
        },
        farmerId,
        'farmer'
      ),
    /http:\/\/, https:\/\/ hoặc phone:\/\//
  );
  assert.equal((await Product.findById(srcA._id))?.current_quantity, 50);
  assert.equal((await Product.findById(srcB._id))?.current_quantity, 40);

  // Merging into zero-initial-quantity target initializes initial_quantity cleanly
  const mergedIntoZero = await mergeProducts(
    {
      sources: [{ product: srcA._id.toString(), quantity: 30 }],
      target: { product: zeroTarget._id.toString() },
    },
    farmerId,
    'farmer'
  );
  assert.equal(mergedIntoZero.target.current_quantity, 30);
  assert.equal(mergedIntoZero.target.initial_quantity, 30);
  assert.equal((await Product.findById(srcA._id))?.current_quantity, 20);

  // Concurrent merges exceeding remaining srcA (20kg) must allow at most one to succeed
  const concurrentMerges = await Promise.allSettled([
    mergeProducts(
      {
        sources: [
          { product: srcA._id.toString(), quantity: 20 },
          { product: srcB._id.toString(), quantity: 10 },
        ],
        target: { name: 'Lô gộp cạnh tranh 1' },
      },
      farmerId,
      'farmer'
    ),
    mergeProducts(
      {
        sources: [
          { product: srcA._id.toString(), quantity: 20 },
          { product: srcB._id.toString(), quantity: 10 },
        ],
        target: { name: 'Lô gộp cạnh tranh 2' },
      },
      farmerId,
      'farmer'
    ),
  ]);
  const mergeSuccessCount = concurrentMerges.filter((r) => r.status === 'fulfilled').length;
  assert.equal(mergeSuccessCount, 1);
  assert.equal((await Product.findById(srcA._id))?.current_quantity, 0);
  assert.equal((await Product.findById(srcA._id))?.status, 'completed');
  // Failed concurrent merge must NOT leave srcB double-debited!
  assert.equal((await Product.findById(srcB._id))?.current_quantity, 30);

  // Concurrent recalls on srcB must succeed at most once
  const concurrentRecalls = await Promise.allSettled([
    recallProduct(srcB._id.toString(), { reason: 'Thu hồi đồng thời lần 1' }, farmerId, 'farmer'),
    recallProduct(srcB._id.toString(), { reason: 'Thu hồi đồng thời lần 2' }, farmerId, 'farmer'),
  ]);
  const recallSuccessCount = concurrentRecalls.filter((r) => r.status === 'fulfilled').length;
  assert.equal(recallSuccessCount, 1);
  const recallTxs = await InventoryTransaction.find({ product: srcB._id, type: 'RECALL_OUT' });
  assert.equal(recallTxs.length, 1);
});

test('concurrent split, decimal adjust, existing-target merge, and rollback preserve exact inventory without lost updates', async () => {
  // 1. Concurrent splits on 100kg lot (30kg + 40kg -> 30kg remaining, never overwritten to 70kg)
  const splitLot = await Product.create({
    name: 'Lô tách đồng thời không mất cập nhật',
    batch_code: `CONC-SPL-${Date.now()}`,
    category: 'Xoài',
    type: 'Plant',
    description: 'Kiểm thử tránh lost-update khi tách song song',
    origin: 'Đồng Tháp',
    farming_area: areaId,
    initial_quantity: 100,
    current_quantity: 100,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  const [split1, split2] = await Promise.all([
    splitProduct(
      splitLot._id.toString(),
      { quantity: 30, children: [{ name: 'Con A', quantity: 30, unit: 'Kg' }] },
      farmerId,
      'farmer'
    ),
    splitProduct(
      splitLot._id.toString(),
      { quantity: 40, children: [{ name: 'Con B', quantity: 40, unit: 'KG' }] },
      farmerId,
      'farmer'
    ),
  ]);
  assert.equal(split1.children.length, 1);
  assert.equal(split2.children.length, 1);
  const splitLotAfter = await Product.findById(splitLot._id);
  assert.equal(splitLotAfter?.current_quantity, 30);

  // 2. Concurrent decimal adjustments (100 - 30.1 - 20 = 49.9)
  const decimalLot = await Product.create({
    name: 'Lô điều chỉnh số thập phân song song',
    batch_code: `CONC-DEC-${Date.now()}`,
    category: 'Rau',
    type: 'Plant',
    description: 'Kiểm thử float precision khi adjust song song',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 100,
    current_quantity: 100,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  await Promise.all([
    adjustInventory(decimalLot._id.toString(), { type: 'OUT', quantity: 30.1 }, farmerId, 'farmer'),
    adjustInventory(decimalLot._id.toString(), { type: 'OUT', quantity: 20 }, farmerId, 'farmer'),
  ]);
  const decimalAfter = await Product.findById(decimalLot._id);
  assert.equal(decimalAfter?.current_quantity, 49.9);

  // 3. Concurrent merges into SAME existing target preserve BOTH stock and source_products
  const [mSrc1, mSrc2, mTarget] = await Promise.all([
    Product.create({
      name: 'Nguồn gộp song song 1',
      batch_code: `CMS1-${Date.now()}`,
      category: 'Xoài',
      type: 'Plant',
      description: 'Nguồn 1',
      origin: 'Tiền Giang',
      farming_area: areaId,
      initial_quantity: 25,
      current_quantity: 25,
      unit: 'Kg',
      status: 'active',
      created_by: farmerId,
    }),
    Product.create({
      name: 'Nguồn gộp song song 2',
      batch_code: `CMS2-${Date.now()}`,
      category: 'Xoài',
      type: 'Plant',
      description: 'Nguồn 2',
      origin: 'Tiền Giang',
      farming_area: areaId,
      initial_quantity: 15,
      current_quantity: 15,
      unit: 'kg',
      status: 'active',
      created_by: farmerId,
    }),
    Product.create({
      name: 'Đích gộp song song',
      batch_code: `CMT-${Date.now()}`,
      category: 'Xoài',
      type: 'Plant',
      description: 'Đích có sẵn',
      origin: 'Tiền Giang',
      farming_area: areaId,
      initial_quantity: 10,
      current_quantity: 10,
      unit: 'kg',
      status: 'active',
      created_by: farmerId,
    }),
  ]);

  await Promise.all([
    mergeProducts(
      { sources: [{ product: mSrc1._id.toString(), quantity: 25 }], target: { product: mTarget._id.toString() } },
      farmerId,
      'farmer'
    ),
    mergeProducts(
      { sources: [{ product: mSrc2._id.toString(), quantity: 15 }], target: { product: mTarget._id.toString() } },
      farmerId,
      'farmer'
    ),
  ]);
  const targetAfter = await Product.findById(mTarget._id);
  assert.equal(targetAfter?.current_quantity, 50);
  const targetSourceIds = (targetAfter?.source_products || []).map((id) => id.toString()).sort();
  assert.deepEqual(targetSourceIds, [mSrc1._id.toString(), mSrc2._id.toString()].sort());

  // 4. Split rollback after concurrent debit adds back only its own qty without clobbering concurrent write
  const rbLot = await Product.create({
    name: 'Lô kiểm thử rollback an toàn',
    batch_code: `CONC-RB-${Date.now()}`,
    category: 'Rau',
    type: 'Plant',
    description: 'Kiểm thử rollback không ghi đè giao dịch khác',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 100,
    current_quantity: 100,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  const originalCreate = Product.create.bind(Product);
  let intercepted = false;
  (Product as any).create = async (...args: any[]) => {
    if (!intercepted) {
      intercepted = true;
      await adjustInventory(rbLot._id.toString(), { type: 'OUT', quantity: 40 }, farmerId, 'farmer');
      throw new Error('Injected child creation failure');
    }
    return (originalCreate as any)(...args);
  };
  try {
    await assert.rejects(
      () =>
        splitProduct(
          rbLot._id.toString(),
          { quantity: 30, children: [{ name: 'Con lỗi tạo', quantity: 30 }] },
          farmerId,
          'farmer'
        ),
      /Injected child creation failure/
    );
  } finally {
    (Product as any).create = originalCreate;
  }
  const rbAfter = await Product.findById(rbLot._id);
  assert.equal(rbAfter?.current_quantity, 60);
});

test('media URLs are sanitized across product, trace event, farming area, split, and merge; blank updates rejected cleanly', async () => {
  const malicious = [{ path: 'javascript:alert(1)', filename: 'xss.png' }];
  const traversal = [{ path: '/uploads/../../etc/passwd', filename: 'etc.png' }];

  await assert.rejects(
    () =>
      createProduct(
        {
          name: 'Lô ảnh độc hại',
          category: 'Rau',
          type: 'Plant',
          description: 'Test',
          farming_area: areaId,
          images: malicious,
        },
        farmerId,
        'farmer'
      ),
    /không hợp lệ/
  );

  await assert.rejects(
    () =>
      createFarmingArea(
        {
          name: 'Vùng ảnh traversal',
          address: 'Đà Lạt',
          images: traversal,
        },
        farmerId
      ),
    /không hợp lệ/
  );

  const validProd = await Product.create({
    name: 'Lô kiểm thử media & validation',
    batch_code: `MEDIA-${Date.now()}`,
    category: 'Rau',
    type: 'Plant',
    description: 'Valid product',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 50,
    current_quantity: 50,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  await assert.rejects(
    () => updateProduct(validProd._id.toString(), { images: traversal }, farmerId, 'farmer'),
    /không hợp lệ/
  );
  await assert.rejects(
    () => updateProduct(validProd._id.toString(), { name: '   ' }, farmerId, 'farmer'),
    /tên sản phẩm/
  );
  await assert.rejects(
    () => updateProduct(validProd._id.toString(), { farming_area: '' }, farmerId, 'farmer'),
    /vùng trồng/
  );
  await assert.rejects(
    () =>
      createTraceEvent(
        {
          product: validProd._id.toString(),
          eventType: 'SEEDING',
          description: 'Ảnh độc hại trong nhật ký',
          images: malicious,
        },
        farmerId,
        'farmer'
      ),
    /không hợp lệ/
  );
  await assert.rejects(
    () =>
      createTraceEvent(
        {
          product: validProd._id.toString(),
          eventType: 'SEEDING',
          description: 'Video traversal trong nhật ký',
          videos: traversal,
        },
        farmerId,
        'farmer'
      ),
    /không hợp lệ/
  );
  await assert.rejects(
    () =>
      splitProduct(
        validProd._id.toString(),
        { quantity: 10, children: [{ quantity: 10, images: malicious }] },
        farmerId,
        'farmer'
      ),
    /không hợp lệ/
  );
  await assert.rejects(
    () => updateFarmingArea(areaId, { name: '   ' }, farmerId, 'farmer'),
    /tên vùng canh tác/
  );
  await assert.rejects(
    () =>
      createSupplyChainRecord(
        {
          product: validProd._id.toString(),
          operation_type: 'WAREHOUSE_IN',
          title: 'Kiểm tra nhiệt độ lỗi',
          temperature: 'not-a-number' as any,
        },
        farmerId,
        'farmer'
      ),
    /Nhiệt độ không hợp lệ/
  );

  const scRec = await createSupplyChainRecord(
    {
      product: validProd._id.toString(),
      operation_type: 'WAREHOUSE_IN',
      title: 'Nhập kho lạnh',
      temperature: 4.5,
      humidity: 80,
    },
    farmerId,
    'farmer'
  );
  const clearedSc = await updateSupplyChainRecord(
    scRec!._id.toString(),
    { temperature: '', humidity: '' },
    farmerId,
    'farmer'
  );
  assert.equal(clearedSc?.temperature, undefined);
  assert.equal(clearedSc?.humidity, undefined);
});

test('camera create/update enforces protocol per source_type, rejects deleted product, and allows immediate blank stream_path update', async () => {
  await assert.rejects(
    () =>
      createCamera(
        {
          name: 'Cam MJPEG dùng phone://',
          source_type: 'mjpeg',
          playback_url: 'phone://FAKE-CAM',
          farming_area: areaId,
        },
        farmerId,
        'farmer'
      ),
    /không hỗ trợ giao thức/
  );

  const deletedProd = await Product.create({
    name: 'Lô đã xóa cho camera test',
    batch_code: `CAM-DEL-${Date.now()}`,
    category: 'Rau',
    type: 'Plant',
    description: 'Deleted',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 10,
    current_quantity: 10,
    unit: 'kg',
    status: 'active',
    isDeleted: true,
    created_by: farmerId,
  });

  await assert.rejects(
    () =>
      createCamera(
        {
          name: 'Cam gắn lô đã xóa',
          source_type: 'mjpeg',
          playback_url: 'https://example.com/stream.mjpg',
          farming_area: areaId,
          product: deletedProd._id.toString(),
        },
        farmerId,
        'farmer'
      ),
    /Không tìm thấy lô/
  );

  const created = await createCamera(
    {
      name: 'Cam MJPEG hợp lệ',
      source_type: 'mjpeg',
      playback_url: 'https://example.com/stream.mjpg',
      farming_area: areaId,
    },
    farmerId,
    'farmer'
  );

  // Immediate update sending stream_path: "" (like CameraPage edit right after create) must succeed
  const updated = await updateCamera(
    created.camera._id.toString(),
    { name: 'Cam MJPEG đã sửa', stream_path: '' },
    farmerId,
    'farmer'
  );
  assert.equal(updated.name, 'Cam MJPEG đã sửa');
  assert.equal(updated.stream_path, created.camera.stream_path);

  // Clearing playback_url on mjpeg must fail cleanly
  await assert.rejects(
    () =>
      updateCamera(
        created.camera._id.toString(),
        { playback_url: '' },
        farmerId,
        'farmer'
      ),
    /URL phát/
  );

  // Clearing farming_area must fail with BadRequestError (not CastError)
  await assert.rejects(
    () =>
      updateCamera(
        created.camera._id.toString(),
        { farming_area: '' },
        farmerId,
        'farmer'
      ),
    /vùng trồng/
  );

  // Punctuation-only stream_path must be rejected cleanly on createCamera (not store stream_path: "")
  await assert.rejects(
    () =>
      createCamera(
        {
          name: 'Cam stream_path chỉ ký tự đặc biệt',
          source_type: 'mediamtx',
          stream_path: '!!!',
          farming_area: areaId,
        },
        farmerId,
        'farmer'
      ),
    (error: any) => error?.statusCode === 400 && error?.code === 'STREAM_PATH_REQUIRED'
  );

  // Blank/whitespace stream_path falls back to camera code and exposes valid stream_urls
  const mediaMtxCreated = await createCamera(
    {
      name: 'Cam MediaMTX mặc định',
      source_type: 'mediamtx',
      stream_path: '   ',
      farming_area: areaId,
    },
    farmerId,
    'farmer'
  );
  assert.ok(mediaMtxCreated.camera.stream_path.startsWith('cam-'));
  assert.ok(mediaMtxCreated.camera.stream_urls?.webrtc?.endsWith(`/${mediaMtxCreated.camera.stream_path}`));
  assert.ok(mediaMtxCreated.camera.playback_url.endsWith(`/${mediaMtxCreated.camera.stream_path}`));

  // previewCameraTask must reject corrupt image buffers with HTTP 400 INVALID_CAMERA_FRAME
  await assert.rejects(
    () =>
      previewCameraTask(
        mediaMtxCreated.camera._id.toString(),
        'plant-disease',
        farmerId,
        'farmer',
        {
          buffer: Buffer.from('not-an-image'),
          originalname: 'corrupt.jpg',
        } as Express.Multer.File
      ),
    (error: any) => error?.statusCode === 400 && error?.code === 'INVALID_CAMERA_FRAME'
  );
});

test('recallProduct validates status, occurred_at, and string metadata before mutating product, and updateProductStatus is concurrency-safe', async () => {
  const lot = await Product.create({
    name: 'Lô kiểm thử validate trước recall',
    batch_code: `REC-VAL-${Date.now()}`,
    category: 'Cà chua',
    type: 'Plant',
    description: 'Không được đổi trạng thái nếu payload thu hồi không hợp lệ',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 60,
    current_quantity: 60,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  await assert.rejects(
    () =>
      recallProduct(
        lot._id.toString(),
        {
          reason: 'Phát hiện lỗi bao bì cần kiểm tra',
          status: 'INVALID_STATUS' as any,
        },
        farmerId,
        'farmer'
      ),
    /IN_PROGRESS hoặc COMPLETED/
  );

  await assert.rejects(
    () =>
      recallProduct(
        lot._id.toString(),
        {
          reason: 'Phát hiện lỗi bao bì cần kiểm tra',
          occurred_at: 'not-a-valid-date',
        },
        farmerId,
        'farmer'
      ),
    /Thời điểm thu hồi không hợp lệ/
  );

  // Product and related collections must remain completely untouched after invalid recall attempts
  const intact = await Product.findById(lot._id);
  assert.equal(intact?.status, 'active');
  assert.equal(intact?.current_quantity, 60);
  assert.equal(await TraceEvent.countDocuments({ product: lot._id }), 0);
  assert.equal(await InventoryTransaction.countDocuments({ product: lot._id }), 0);
  assert.equal(await SupplyChainRecord.countDocuments({ product: lot._id }), 0);

  // Valid COMPLETED status + valid occurred_at must succeed cleanly
  const validDate = '2026-06-15T08:30:00.000Z';
  const recalled = await recallProduct(
    lot._id.toString(),
    {
      reason: 'Thu hồi hoàn tất sau kiểm nghiệm',
      status: 'COMPLETED',
      occurred_at: validDate,
      location: 'Kho lạnh Đà Lạt',
    },
    farmerId,
    'farmer'
  );
  assert.equal(recalled.product.status, 'recalled');
  assert.equal(recalled.product.current_quantity, 0);
  assert.equal(recalled.supplyChainRecord.status, 'COMPLETED');
  assert.equal(new Date(recalled.supplyChainRecord.occurred_at).toISOString(), validDate);

  // Concurrent updateProductStatus (draft -> active) must succeed at most once
  const draftLot = await Product.create({
    name: 'Lô nháp chuyển trạng thái song song',
    batch_code: `STAT-RACE-${Date.now()}`,
    category: 'Rau',
    type: 'Plant',
    description: 'Kiểm thử atomic status transition',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 20,
    current_quantity: 20,
    unit: 'kg',
    status: 'draft',
    created_by: farmerId,
  });

  const transitions = await Promise.allSettled([
    updateProductStatus(
      draftLot._id.toString(),
      { status: 'active', reason: 'Kích hoạt lần 1' },
      farmerId,
      'farmer'
    ),
    updateProductStatus(
      draftLot._id.toString(),
      { status: 'active', reason: 'Kích hoạt lần 2' },
      farmerId,
      'farmer'
    ),
  ]);
  const succeeded = transitions.filter((item) => item.status === 'fulfilled').length;
  assert.equal(succeeded, 1);
  assert.equal(
    await TraceEvent.countDocuments({ product: draftLot._id, eventType: 'STATUS_UPDATE' }),
    1
  );

  // Non-string reason/note on updateProductStatus must fail with HTTP 400 (never TypeError 500)
  await assert.rejects(
    () =>
      updateProductStatus(
        draftLot._id.toString(),
        { status: 'completed', reason: { bad: 1 } as any },
        farmerId,
        'farmer'
      ),
    (error: any) => error?.statusCode === 400
  );
});

test('inventory operations validate >1000-char note before mutating products, recall handles 1200-char reason cleanly, and Camera last_error stays <=500 chars', async () => {
  const lotA = await Product.create({
    name: 'Lô kiểm thử note dài A',
    batch_code: `LONG-A-${Date.now()}`,
    category: 'Rau',
    type: 'Plant',
    description: 'Kiểm thử pre-mutation note validation',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 100,
    current_quantity: 100,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });
  const lotB = await Product.create({
    name: 'Lô kiểm thử note dài B',
    batch_code: `LONG-B-${Date.now()}`,
    category: 'Rau',
    type: 'Plant',
    description: 'Kiểm thử pre-mutation merge note validation',
    origin: 'Đà Lạt',
    farming_area: areaId,
    initial_quantity: 50,
    current_quantity: 50,
    unit: 'kg',
    status: 'active',
    created_by: farmerId,
  });

  const overNote = 'N'.repeat(1001);

  // adjustInventory with >1000-char note must reject BEFORE debiting stock
  await assert.rejects(
    () => adjustInventory(lotA._id.toString(), { type: 'OUT', quantity: 20, note: overNote }, farmerId, 'farmer'),
    (error: any) => error?.statusCode === 400 && /1000/.test(error?.message || '')
  );
  assert.equal((await Product.findById(lotA._id))?.current_quantity, 100);
  assert.equal(await InventoryTransaction.countDocuments({ product: lotA._id }), 0);

  // splitProduct with >1000-char note must reject BEFORE debiting stock or creating orphan children
  await assert.rejects(
    () =>
      splitProduct(
        lotA._id.toString(),
        { quantity: 30, children: [{ name: 'Con không tạo', quantity: 30 }], note: overNote },
        farmerId,
        'farmer'
      ),
    (error: any) => error?.statusCode === 400 && /1000/.test(error?.message || '')
  );
  assert.equal((await Product.findById(lotA._id))?.current_quantity, 100);
  assert.equal(await Product.countDocuments({ parent_product: lotA._id }), 0);

  // mergeProducts with >1000-char note must reject BEFORE debiting any source
  await assert.rejects(
    () =>
      mergeProducts(
        {
          sources: [
            { product: lotA._id.toString(), quantity: 20 },
            { product: lotB._id.toString(), quantity: 20 },
          ],
          note: overNote,
        },
        farmerId,
        'farmer'
      ),
    (error: any) => error?.statusCode === 400 && /1000/.test(error?.message || '')
  );
  assert.equal((await Product.findById(lotA._id))?.current_quantity, 100);
  assert.equal((await Product.findById(lotB._id))?.current_quantity, 50);

  // recallProduct with >1000-char note must reject BEFORE setting status='recalled'
  await assert.rejects(
    () =>
      recallProduct(
        lotA._id.toString(),
        { reason: 'Lý do thu hồi hợp lệ', note: overNote },
        farmerId,
        'farmer'
      ),
    (error: any) => error?.statusCode === 400 && /1000/.test(error?.message || '')
  );
  const intactA = await Product.findById(lotA._id);
  assert.equal(intactA?.status, 'active');
  assert.equal(intactA?.current_quantity, 100);
  assert.equal(await TraceEvent.countDocuments({ product: lotA._id }), 0);
  assert.equal(await InventoryTransaction.countDocuments({ product: lotA._id }), 0);
  assert.equal(await SupplyChainRecord.countDocuments({ product: lotA._id }), 0);

  // recallProduct with valid 1200-char reason (no note) must succeed cleanly (truncating InventoryTransaction.note to 1000)
  const longReason = 'R'.repeat(1200);
  const recalledLong = await recallProduct(
    lotA._id.toString(),
    { reason: longReason },
    farmerId,
    'farmer'
  );
  assert.equal(recalledLong.product.status, 'recalled');
  assert.equal(recalledLong.transaction.note?.length, 1000);
  assert.equal(recalledLong.supplyChainRecord.recall_reason?.length, 1200);

  // Camera with legacy >500-char last_error must remain editable, rotatable, and heartbeat-capped <=500 chars
  const createdCam = await createCamera(
    {
      name: 'Cam kiểm thử last_error',
      source_type: 'mjpeg',
      playback_url: 'https://example.com/live.mjpg',
      farming_area: areaId,
    },
    farmerId,
    'farmer'
  );
  await Camera.updateOne({ _id: createdCam.camera._id }, { $set: { last_error: 'E'.repeat(650) } });
  const updatedCam = await updateCamera(
    createdCam.camera._id.toString(),
    { name: 'Cam sửa sau lỗi dài' },
    farmerId,
    'farmer'
  );
  assert.equal(updatedCam.name, 'Cam sửa sau lỗi dài');
  assert.ok((updatedCam.last_error?.length || 0) <= 500);

  await Camera.updateOne({ _id: createdCam.camera._id }, { $set: { last_error: 'F'.repeat(650) } });
  const rotated = await rotateIngestKey(createdCam.camera._id.toString(), farmerId, 'farmer');
  const beat = await heartbeatByAgent(createdCam.camera.code, rotated.ingest_key, 'H'.repeat(700));
  assert.equal(beat.last_error?.length, 500);

  // Non-string camera name / URL fields must return HTTP 400 (never TypeError 500)
  await assert.rejects(
    () =>
      createCamera(
        { name: 123 as any, farming_area: areaId },
        farmerId,
        'farmer'
      ),
    (error: any) => error?.statusCode === 400
  );
  await assert.rejects(
    () =>
      updateCamera(
        createdCam.camera._id.toString(),
        { snapshot_url: { bad: 1 } as any },
        farmerId,
        'farmer'
      ),
    (error: any) => error?.statusCode === 400
  );

  // Camera snapshot_url accepts safe local /uploads/... path and rejects traversal or loopback API URL
  const withLocalSnapshot = await updateCamera(
    createdCam.camera._id.toString(),
    { snapshot_url: '/uploads/sample-media/fruit-packaging.png' },
    farmerId,
    'farmer'
  );
  assert.equal(withLocalSnapshot.snapshot_url, '/uploads/sample-media/fruit-packaging.png');

  await assert.rejects(
    () =>
      updateCamera(
        createdCam.camera._id.toString(),
        { snapshot_url: '/uploads/../package.json' },
        farmerId,
        'farmer'
      ),
    (error: any) => error?.statusCode === 400
  );

  await assert.rejects(
    () =>
      updateCamera(
        createdCam.camera._id.toString(),
        { snapshot_url: 'http://127.0.0.1:5000/uploads/sample-media/fruit-packaging.png' },
        farmerId,
        'farmer'
      ),
    (error: any) => error?.statusCode === 400 && error?.code === 'FORBIDDEN_CAMERA_HOST'
  );
});
