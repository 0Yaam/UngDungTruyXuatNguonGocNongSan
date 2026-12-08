import { Types } from 'mongoose';
import FarmingArea from '../models/FarmingArea';
import Product from '../models/Product';
import TraceEvent, { ActionType } from '../models/TraceEvent';
import Certification from '../models/Certification';
import QualityInspection from '../models/QualityInspection';
import SupplyChainRecord from '../models/SupplyChainRecord';
import InventoryTransaction from '../models/InventoryTransaction';

/**
 * Bộ dữ liệu demo mở rộng: thêm vùng trồng và các lô nông sản có hành trình
 * đầy đủ (gieo trồng → chăm sóc → thu hoạch → đóng gói → vận chuyển), kèm
 * kiểm nghiệm, chứng nhận và chuỗi cung ứng. Có thể chạy lại an toàn (upsert).
 */

const oid = (value: string) => new Types.ObjectId(value);
const img = (filename: string) => ({ path: `/uploads/sample-media/${filename}`, filename });
const vid = (filename: string) => ({ path: `/uploads/sample-media/${filename}`, filename, mimeType: 'video/mp4' });
const at = (iso: string) => new Date(`${iso}+07:00`);

type Media = { path: string; filename: string };
type VideoMedia = Media & { mimeType: string };

interface ShowcaseEvent {
  type: ActionType;
  at: string;
  description: string;
  details: Record<string, string | number | boolean>;
  images?: Media[];
  videos?: VideoMedia[];
}

interface ShowcaseProduct {
  id: string;
  batch_code: string;
  name: string;
  category: string;
  type: 'Plant' | 'Animal';
  description: string;
  origin: string;
  cultivation_time: string;
  area: string;
  initial_quantity: number;
  current_quantity: number;
  unit: string;
  status: 'draft' | 'active' | 'completed' | 'recalled';
  image: string;
  events: ShowcaseEvent[];
}

const AREAS = [
  {
    _id: oid('6b1000000000000000000005'),
    name: 'Trang trại dưa lưới công nghệ cao Củ Chi',
    address: 'Xã Tân Thạnh Đông, Củ Chi, TP. Hồ Chí Minh',
    coordinates: { lat: 10.9874, lng: 106.6012 },
    area_size: 2.1,
    description: 'Nhà màng trồng dưa lưới trên giá thể xơ dừa, tưới nhỏ giọt điều khiển tự động theo cảm biến độ ẩm.',
    images: [img('cantaloupe.png')],
  },
  {
    _id: oid('6b1000000000000000000006'),
    name: 'Nhà màng ớt chuông Đơn Dương',
    address: 'Xã Lạc Xuân, Đơn Dương, Lâm Đồng',
    coordinates: { lat: 11.7583, lng: 108.4851 },
    area_size: 1.6,
    description: 'Nhà màng trồng ớt chuông và cà chua bi, áp dụng IPM và thiên địch thay cho thuốc hóa học.',
    images: [img('bell-peppers.png')],
  },
  {
    _id: oid('6b1000000000000000000007'),
    name: 'Trại gà thả vườn Ba Vì',
    address: 'Xã Vân Hòa, Ba Vì, Hà Nội',
    coordinates: { lat: 21.0731, lng: 105.3792 },
    area_size: 5.2,
    description: 'Trang trại gà ri lai thả vườn dưới tán cây ăn quả, thức ăn ngô – thóc tự phối trộn, không kháng sinh tăng trọng.',
    images: [img('free-range-eggs.png')],
  },
  {
    _id: oid('6b1000000000000000000008'),
    name: 'Cánh đồng khoai lang Bình Tân',
    address: 'Xã Thành Lợi, Bình Tân, Vĩnh Long',
    coordinates: { lat: 10.1206, lng: 105.7802 },
    area_size: 6.4,
    description: 'Vùng chuyên canh khoai lang tím Nhật trên đất cát pha phù sa, luân canh với lúa để cắt mầm bệnh.',
    images: [img('sweet-potatoes.png')],
  },
];

const PRODUCTS: ShowcaseProduct[] = [
  {
    id: '6b2000000000000000000005',
    batch_code: 'DL-CUCHI-2610-05',
    name: 'Dưa lưới Taki ruột cam',
    category: 'Trái cây',
    type: 'Plant',
    description: 'Dưa lưới giống Taki trồng nhà màng, độ ngọt 14–16 Brix, mỗi trái 1,4–1,8 kg, dán tem QR từng trái.',
    origin: 'Củ Chi, TP. Hồ Chí Minh',
    cultivation_time: '2026-08-05 đến 2026-10-22',
    area: '6b1000000000000000000005',
    initial_quantity: 1850,
    current_quantity: 640,
    unit: 'kg',
    status: 'completed',
    image: 'cantaloupe.png',
    events: [
      { type: 'SEEDING', at: '2026-08-05T07:30:00', description: 'Ươm hạt giống dưa lưới Taki (Nhật Bản) trong khay xơ dừa, tỷ lệ nảy mầm 96%.', details: { seedVariety: 'Taki F1', seedLot: 'TK-2607-118', quantity: 4200, unit: 'cây', germinationRate: '96%' }, images: [img('cantaloupe.png')] },
      { type: 'FERTILIZING', at: '2026-08-28T06:45:00', description: 'Bón dinh dưỡng giai đoạn ra hoa qua hệ thống châm phân tự động.', details: { fertilizer: 'Dung dịch A-B thủy canh', ec: 2.2, ph: 6.0, operator: 'Lê Văn Phúc' } },
      { type: 'WATERING', at: '2026-09-10T06:00:00', description: 'Điều chỉnh lịch tưới nhỏ giọt theo cảm biến ẩm độ, 6 lần/ngày.', details: { wateringMethod: 'Nhỏ giọt tự động', waterVolume: 1.8, waterUnit: 'lít/cây/ngày', soilMoisture: '68%' } },
      { type: 'PEST_CONTROL', at: '2026-09-24T08:15:00', description: 'Kiểm tra bọ trĩ và phấn trắng; dùng chế phẩm sinh học Bacillus, cách ly 7 ngày.', details: { pestName: 'Bọ trĩ, phấn trắng', treatment: 'Chế phẩm Bacillus subtilis', preHarvestIntervalDays: 7, inspector: 'KTV Trần Thảo' }, images: [img('cantaloupe.png')] },
      { type: 'HARVESTING', at: '2026-10-22T05:30:00', description: 'Thu hoạch dưa đạt độ chín, đo Brix ngẫu nhiên 30 trái trước khi cắt cuống.', details: { harvestTeam: 'Tổ thu hoạch Củ Chi 01', brix: 15.2, avgWeightKg: 1.6, qualityGrade: 'Loại 1' }, images: [img('cantaloupe.png')], videos: [vid('demo-harvest-field.mp4')] },
      { type: 'PACKAGING', at: '2026-10-22T14:00:00', description: 'Lau sạch, bọc lưới xốp và đóng hộp 2 trái, dán tem QR truy xuất từng hộp.', details: { packageType: 'Hộp carton 2 trái', packageCount: 580, qcStaff: 'QC-CC-02', storageTemperatureC: 12 }, images: [img('fruit-packaging.png')], videos: [vid('demo-packing-line.mp4')] },
      { type: 'SHIPPING', at: '2026-10-23T04:30:00', description: 'Giao xe lạnh đến trung tâm phân phối Thủ Đức và chuỗi siêu thị Nông sản Xanh.', details: { vehicle: '51C-468.21', driver: 'Phạm Quốc Toàn', temperature: '10°C', destination: 'Thủ Đức, TP. Hồ Chí Minh', distanceKm: 42 } },
    ],
  },
  {
    id: '6b2000000000000000000006',
    batch_code: 'OC-DD-2611-06',
    name: 'Ớt chuông Đà Lạt 3 màu',
    category: 'Rau quả',
    type: 'Plant',
    description: 'Ớt chuông đỏ – vàng – cam trồng nhà màng, quả dày cùi, phân loại 200–250 g/quả.',
    origin: 'Đơn Dương, Lâm Đồng',
    cultivation_time: '2026-07-01 đến 2026-11-10',
    area: '6b1000000000000000000006',
    initial_quantity: 960,
    current_quantity: 960,
    unit: 'kg',
    status: 'active',
    image: 'bell-peppers.png',
    events: [
      { type: 'SEEDING', at: '2026-07-01T07:00:00', description: 'Trồng cây con ớt chuông ghép gốc vào túi giá thể, mật độ 2,5 cây/m².', details: { seedVariety: 'Ớt chuông Hà Lan ghép gốc', quantity: 3800, unit: 'cây', operator: 'Hợp tác xã Lạc Xuân' }, images: [img('bell-peppers.png')] },
      { type: 'FERTILIZING', at: '2026-08-12T06:30:00', description: 'Bổ sung Canxi – Bo giai đoạn nuôi quả để hạn chế thối đít trái.', details: { fertilizer: 'Canxi Nitrat + Bo', amount: 35, unit: 'kg', ec: 2.4 } },
      { type: 'PEST_CONTROL', at: '2026-09-05T08:00:00', description: 'Thả ong ký sinh và treo bẫy dính vàng kiểm soát bọ phấn trắng theo IPM.', details: { pestName: 'Bọ phấn trắng', treatment: 'Thiên địch Encarsia + bẫy dính', chemicalFree: true }, images: [img('disease-tests/bell-pepper/bell-pepper-healthy.png')] },
      { type: 'WATERING', at: '2026-10-02T06:00:00', description: 'Giảm lượng tưới 10% khi trời nhiều mây để tránh nứt quả.', details: { wateringMethod: 'Nhỏ giọt', waterVolume: 1.2, waterUnit: 'lít/cây/ngày', humidity: '78%' } },
      { type: 'HARVESTING', at: '2026-11-10T06:30:00', description: 'Thu hoạch đợt 1 các quả đã lên màu trên 90%.', details: { harvestTeam: 'Tổ thu hoạch Lạc Xuân', qualityGrade: 'Loại A', colorRatio: 'Đỏ 45% · Vàng 35% · Cam 20%' }, images: [img('bell-peppers.png')] },
    ],
  },
  {
    id: '6b2000000000000000000007',
    batch_code: 'TG-BV-2611-07',
    name: 'Trứng gà ri thả vườn Ba Vì',
    category: 'Chăn nuôi',
    type: 'Animal',
    description: 'Trứng gà ri lai nuôi thả vườn, lòng đỏ đậm tự nhiên, thu nhặt trong ngày và đóng hộp 10 quả.',
    origin: 'Ba Vì, Hà Nội',
    cultivation_time: 'Thu nhặt 2026-11-01 đến 2026-11-07',
    area: '6b1000000000000000000007',
    initial_quantity: 12000,
    current_quantity: 4300,
    unit: 'quả',
    status: 'active',
    image: 'free-range-eggs.png',
    events: [
      { type: 'FERTILIZING', at: '2026-10-25T06:00:00', description: 'Phối trộn thức ăn ngô – thóc – bột đậu nành cho đàn gà mái đẻ, không dùng kháng sinh.', details: { feed: 'Ngô 50% · Thóc 30% · Đậu nành 20%', amount: 420, unit: 'kg/ngày', flockSize: 3500 } },
      { type: 'PEST_CONTROL', at: '2026-10-28T08:00:00', description: 'Tiêm nhắc vắc-xin Newcastle và phun khử trùng chuồng trại định kỳ.', details: { vaccine: 'Newcastle (ND-IB)', veterinarian: 'BSTY Nguyễn Hải', disinfectant: 'Benkocid 0,5%' } },
      { type: 'HARVESTING', at: '2026-11-07T07:00:00', description: 'Thu nhặt trứng trong ngày, soi trứng loại bỏ quả nứt và dị dạng.', details: { collected: 12400, rejected: 400, unit: 'quả', qualityGrade: 'Loại 1' }, images: [img('free-range-eggs.png')] },
      { type: 'PACKAGING', at: '2026-11-07T13:30:00', description: 'Lau khô, in ngày đẻ lên vỏ và đóng hộp giấy 10 quả có tem QR.', details: { packageType: 'Hộp giấy 10 quả', packageCount: 1200, storageTemperatureC: 18 }, images: [img('free-range-eggs.png')], videos: [vid('demo-packing-line.mp4')] },
      { type: 'SHIPPING', at: '2026-11-08T05:00:00', description: 'Giao hàng cho chuỗi cửa hàng thực phẩm sạch nội thành Hà Nội.', details: { vehicle: '29H-215.67', driver: 'Đỗ Văn Lâm', destination: 'Cầu Giấy, Hà Nội', distanceKm: 58 } },
    ],
  },
  {
    id: '6b2000000000000000000008',
    batch_code: 'KL-VL-2609-08',
    name: 'Khoai lang tím Nhật Bình Tân',
    category: 'Rau củ',
    type: 'Plant',
    description: 'Khoai lang tím Nhật vỏ mỏng, ruột tím đậm, củ 200–400 g, đạt chuẩn xuất khẩu.',
    origin: 'Bình Tân, Vĩnh Long',
    cultivation_time: '2026-06-01 đến 2026-09-25',
    area: '6b1000000000000000000008',
    initial_quantity: 8500,
    current_quantity: 1200,
    unit: 'kg',
    status: 'completed',
    image: 'sweet-potatoes.png',
    events: [
      { type: 'SEEDING', at: '2026-06-01T06:30:00', description: 'Cắm hom khoai lang tím Nhật đã xử lý nấm, lên luống cao 40 cm.', details: { seedVariety: 'Khoai tím Nhật Murasaki', quantity: 52000, unit: 'hom', operator: 'Tổ hợp tác Thành Lợi' }, images: [img('sweet-potatoes.png')] },
      { type: 'FERTILIZING', at: '2026-07-05T07:00:00', description: 'Bón thúc phân hữu cơ vi sinh kết hợp Kali giai đoạn phình củ.', details: { fertilizer: 'Hữu cơ vi sinh + Kali sulfat', amount: 1.2, unit: 'tấn', weather: 'Nắng nhẹ' } },
      { type: 'PEST_CONTROL', at: '2026-08-10T07:30:00', description: 'Đặt bẫy pheromone phòng sùng khoai, không phát hiện mật độ gây hại.', details: { pestName: 'Sùng khoai lang', treatment: 'Bẫy pheromone', trapCount: 120, chemicalFree: true } },
      { type: 'HARVESTING', at: '2026-09-25T05:30:00', description: 'Thu hoạch thủ công, phơi ráo củ dưới mái che trước khi phân loại.', details: { harvestTeam: 'Tổ thu hoạch Thành Lợi', yieldPerHa: '28 tấn', qualityGrade: 'Loại xuất khẩu' }, images: [img('sweet-potatoes.png')], videos: [vid('demo-harvest-field.mp4')] },
      { type: 'PACKAGING', at: '2026-09-27T09:00:00', description: 'Phân loại theo trọng lượng, đóng thùng carton 10 kg có lỗ thông khí.', details: { packageType: 'Thùng carton 10 kg', packageCount: 820, qcStaff: 'QC-VL-01' }, images: [img('fruit-packaging.png')] },
      { type: 'SHIPPING', at: '2026-09-29T06:00:00', description: 'Vận chuyển container lạnh đến cảng Cát Lái để xuất khẩu.', details: { vehicle: 'Container 40RF', destination: 'Cảng Cát Lái, TP. Hồ Chí Minh', temperature: '13°C', distanceKm: 160 } },
    ],
  },
  {
    id: '6b2000000000000000000009',
    batch_code: 'CT-DD-2611-09',
    name: 'Cà chua bi socola Đơn Dương',
    category: 'Rau quả',
    type: 'Plant',
    description: 'Cà chua bi socola trồng giá thể trong nhà màng, vị ngọt đậm, đóng hộp 500 g.',
    origin: 'Đơn Dương, Lâm Đồng',
    cultivation_time: '2026-08-20 đến 2026-11-30',
    area: '6b1000000000000000000006',
    initial_quantity: 0,
    current_quantity: 0,
    unit: 'kg',
    status: 'active',
    image: 'cherry-tomatoes.png',
    events: [
      { type: 'SEEDING', at: '2026-08-20T07:00:00', description: 'Trồng cây con cà chua bi socola vào máng giá thể, lắp dây treo cây.', details: { seedVariety: 'Cà chua bi socola F1', quantity: 2600, unit: 'cây' }, images: [img('cherry-tomatoes.png')] },
      { type: 'FERTILIZING', at: '2026-09-18T06:30:00', description: 'Điều chỉnh công thức dinh dưỡng giai đoạn ra chùm hoa thứ 3.', details: { fertilizer: 'Dinh dưỡng thủy canh cà chua', ec: 2.6, ph: 5.9 } },
      { type: 'PEST_CONTROL', at: '2026-10-15T08:30:00', description: 'Phát hiện vài lá có đốm nâu nghi bệnh sớm; ngắt lá, tăng thông gió và theo dõi bằng AI chẩn đoán.', details: { pestName: 'Nghi bệnh đốm vòng (Early blight)', treatment: 'Ngắt lá bệnh + tăng thông gió', aiConfidence: '87%' }, images: [img('disease-tests/tomato/tomato-early-blight.png')] },
      { type: 'WATERING', at: '2026-11-05T06:00:00', description: 'Tưới bổ sung buổi trưa do nhiệt độ nhà màng tăng cao.', details: { wateringMethod: 'Nhỏ giọt', waterVolume: 1.5, waterUnit: 'lít/cây/ngày', temperatureC: 31 } },
    ],
  },
  {
    id: '6b2000000000000000000010',
    batch_code: 'XL-DL-2610-10',
    name: 'Xà lách Lollo thủy canh (thu hồi)',
    category: 'Rau ăn lá',
    type: 'Plant',
    description: 'Lô xà lách Lollo tím bị thu hồi chủ động do kết quả kiểm nghiệm vi sinh vượt ngưỡng.',
    origin: 'Đà Lạt, Lâm Đồng',
    cultivation_time: '2026-09-10 đến 2026-10-12',
    area: '6b1000000000000000000002',
    initial_quantity: 420,
    current_quantity: 0,
    unit: 'kg',
    status: 'recalled',
    image: 'hydroponic-lettuce.png',
    events: [
      { type: 'SEEDING', at: '2026-09-10T07:00:00', description: 'Gieo hạt xà lách Lollo tím vào giá thể mút xốp.', details: { seedVariety: 'Lollo Rosso', quantity: 6000, unit: 'cây' }, images: [img('hydroponic-lettuce.png')] },
      { type: 'WATERING', at: '2026-09-28T06:30:00', description: 'Thay dung dịch dinh dưỡng, nguồn nước bồn chứa số 2.', details: { ph: 6.3, ec: 1.4, waterSource: 'Bồn chứa số 2' } },
      { type: 'HARVESTING', at: '2026-10-12T05:30:00', description: 'Thu hoạch và đóng túi 300 g.', details: { harvestTeam: 'Tổ nhà kính B', qualityGrade: 'Loại A' }, images: [img('hydroponic-lettuce.png')] },
      { type: 'STATUS_UPDATE', at: '2026-10-16T10:00:00', description: 'Thu hồi toàn bộ lô do kết quả kiểm nghiệm Coliforms vượt ngưỡng; đã vệ sinh bồn chứa số 2.', details: { reason: 'Coliforms vượt ngưỡng (KN-2026-010)', action: 'Thu hồi 100% sản phẩm tại điểm bán', newStatus: 'recalled' } },
    ],
  },
];

const INSPECTIONS = [
  { report_number: 'KN-2026-005', product: '6b2000000000000000000005', inspection_type: 'NUTRITION', laboratory: 'Trung tâm Kỹ thuật Tiêu chuẩn Đo lường Chất lượng 3', sample_date: '2026-10-20', result_date: '2026-10-21', result: 'passed', summary: 'Độ ngọt và hàm lượng vitamin C đạt tiêu chuẩn dưa lưới loại 1.', metrics: [{ name: 'Độ Brix', value: '15.2', unit: '%', limit: '≥ 13 %', passed: true }, { name: 'Vitamin C', value: '36.5', unit: 'mg/100g', limit: '≥ 25 mg/100g', passed: true }] },
  { report_number: 'KN-2026-006', product: '6b2000000000000000000005', inspection_type: 'PESTICIDE_RESIDUE', laboratory: 'Trung tâm Kỹ thuật Tiêu chuẩn Đo lường Chất lượng 3', sample_date: '2026-10-20', result_date: '2026-10-22', result: 'passed', summary: 'Không phát hiện dư lượng 120 hoạt chất bảo vệ thực vật.', metrics: [{ name: 'Abamectin', value: 'Không phát hiện', unit: 'mg/kg', limit: '0.01 mg/kg', passed: true }, { name: 'Chlorpyrifos', value: 'Không phát hiện', unit: 'mg/kg', limit: '0.05 mg/kg', passed: true }] },
  { report_number: 'KN-2026-007', product: '6b2000000000000000000006', inspection_type: 'PESTICIDE_RESIDUE', laboratory: 'Trung tâm Phân tích và Chứng nhận Chất lượng Lâm Đồng', sample_date: '2026-11-11', result: 'pending', summary: 'Đã lấy mẫu, đang chờ kết quả phân tích.', metrics: [] },
  { report_number: 'KN-2026-008', product: '6b2000000000000000000007', inspection_type: 'MICROBIOLOGY', laboratory: 'Viện Kiểm nghiệm An toàn Vệ sinh Thực phẩm Quốc gia', sample_date: '2026-11-07', result_date: '2026-11-09', result: 'passed', summary: 'Không phát hiện Salmonella trên vỏ và lòng trứng.', metrics: [{ name: 'Salmonella', value: 'Không phát hiện', unit: '/25g', limit: 'Không phát hiện', passed: true }, { name: 'Tổng vi sinh vật hiếu khí', value: '1.2 × 10²', unit: 'CFU/g', limit: '10⁵ CFU/g', passed: true }] },
  { report_number: 'KN-2026-009', product: '6b2000000000000000000008', inspection_type: 'HEAVY_METAL', laboratory: 'SGS Việt Nam', sample_date: '2026-09-26', result_date: '2026-09-28', result: 'passed', summary: 'Kim loại nặng đạt quy định xuất khẩu Nhật Bản.', metrics: [{ name: 'Chì (Pb)', value: '0.012', unit: 'mg/kg', limit: '0.1 mg/kg', passed: true }, { name: 'Cadimi (Cd)', value: '0.004', unit: 'mg/kg', limit: '0.1 mg/kg', passed: true }] },
  { report_number: 'KN-2026-010', product: '6b2000000000000000000010', inspection_type: 'MICROBIOLOGY', laboratory: 'Viện Pasteur Nha Trang', sample_date: '2026-10-12', result_date: '2026-10-15', result: 'failed', summary: 'Coliforms vượt giới hạn cho phép; lô hàng được thu hồi.', metrics: [{ name: 'Coliforms', value: '2.4 × 10³', unit: 'CFU/g', limit: '10³ CFU/g', passed: false }, { name: 'E. coli', value: 'Không phát hiện', unit: 'CFU/g', limit: '10 CFU/g', passed: true }] },
] as const;

const CERTIFICATIONS = [
  { _id: oid('6b3000000000000000000005'), name: 'VietGAP dưa lưới nhà màng Củ Chi', type: 'VietGAP', issuing_authority: 'Chi cục Trồng trọt và Bảo vệ thực vật TP. Hồ Chí Minh', certificate_number: 'VG-HCM-2026-0412', issue_date: '2026-04-10', expiry_date: '2028-04-10', scope: 'Trồng trọt và sơ chế dưa lưới trong nhà màng', status: 'valid', area: '6b1000000000000000000005', products: ['6b2000000000000000000005'] },
  { _id: oid('6b3000000000000000000006'), name: 'GlobalGAP nhà màng rau quả Đơn Dương', type: 'GlobalGAP', issuing_authority: 'Control Union Vietnam', certificate_number: 'GGN-4063061987654', issue_date: '2026-02-01', expiry_date: '2027-02-01', scope: 'Ớt chuông, cà chua bi trong nhà màng', status: 'valid', area: '6b1000000000000000000006', products: ['6b2000000000000000000006', '6b2000000000000000000009'] },
  { _id: oid('6b3000000000000000000007'), name: 'Chứng nhận chăn nuôi an toàn sinh học', type: 'Other', issuing_authority: 'Chi cục Chăn nuôi và Thú y Hà Nội', certificate_number: 'ATSH-HN-2026-087', issue_date: '2026-01-15', expiry_date: '2027-01-15', scope: 'Cơ sở chăn nuôi gà đẻ an toàn sinh học', status: 'valid', area: '6b1000000000000000000007', products: ['6b2000000000000000000007'] },
  { _id: oid('6b3000000000000000000008'), name: 'Mã số vùng trồng xuất khẩu khoai lang', type: 'Other', issuing_authority: 'Cục Bảo vệ thực vật', certificate_number: 'VN-VLOR-0091', issue_date: '2025-12-01', expiry_date: '2027-12-01', scope: 'Vùng trồng khoai lang xuất khẩu Nhật Bản', status: 'valid', area: '6b1000000000000000000008', products: ['6b2000000000000000000008'] },
  { _id: oid('6b3000000000000000000009'), name: 'ISO 22000 nhà sơ chế Bình Tân', type: 'ISO22000', issuing_authority: 'Bureau Veritas Vietnam', certificate_number: 'ISO22K-BV-2025-331', issue_date: '2025-10-05', expiry_date: '2028-10-05', scope: 'Sơ chế, đóng gói khoai lang tươi', status: 'valid', area: '6b1000000000000000000008', products: ['6b2000000000000000000008'] },
] as const;

const FARMER_SHOWCASE_AREA_IDS = new Set(['6b1000000000000000000006']);
const FARMER_SHOWCASE_PRODUCT_IDS = new Set([
  '6b2000000000000000000006',
  '6b2000000000000000000009',
]);

export async function seedShowcaseDemo(
  createdBy: Types.ObjectId,
  org: Record<string, Types.ObjectId>,
  farmerUserId?: Types.ObjectId
) {
  const resolveAreaOwner = (id: string) =>
    farmerUserId && FARMER_SHOWCASE_AREA_IDS.has(id) ? farmerUserId : createdBy;
  const resolveProductOwner = (id: string) =>
    farmerUserId && FARMER_SHOWCASE_PRODUCT_IDS.has(id) ? farmerUserId : createdBy;

  for (const area of AREAS) {
    await FarmingArea.findOneAndUpdate(
      { _id: area._id },
      { $set: { ...area, owner: resolveAreaOwner(area._id.toString()), status: 'active' }, $setOnInsert: { certifications: [] } },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );
  }

  let eventsUpserted = 0;
  for (const p of PRODUCTS) {
    const productId = oid(p.id);
    const firstAt = at(p.events[0].at);
    await Product.findOneAndUpdate(
      { _id: productId },
      {
        $set: {
          batch_code: p.batch_code,
          name: p.name,
          category: p.category,
          type: p.type,
          description: p.description,
          origin: p.origin,
          cultivation_time: p.cultivation_time,
          farming_area: oid(p.area),
          initial_quantity: p.initial_quantity,
          current_quantity: p.current_quantity,
          unit: p.unit,
          status: p.status,
          images: [img(p.image)],
          live_cameras: [],
          created_by: resolveProductOwner(p.id),
          isDeleted: false,
          createdAt: firstAt,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true, timestamps: false }
    );

    for (const [index, e] of p.events.entries()) {
      const key = `showcase-${p.batch_code}-${index + 1}`;
      const when = at(e.at);
      await TraceEvent.findOneAndUpdate(
        { product: productId, 'details.seed_key': key },
        {
          $set: {
            product: productId,
            batchId: p.id,
            eventType: e.type,
            description: e.description,
            details: { ...e.details, seed_key: key, source: 'showcase-demo-data' },
            images: e.images || [],
            videos: e.videos || [],
            recorded_by: createdBy,
            createdAt: when,
            updatedAt: when,
          },
          $setOnInsert: { onChainStatus: 'skipped', dataHashVersion: 'v2' },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true, timestamps: false }
      );
      eventsUpserted += 1;
    }

    if (p.initial_quantity > 0) {
      const harvest = p.events.find((e) => e.type === 'HARVESTING');
      const initialAt = at((harvest || p.events[p.events.length - 1]).at);
      await InventoryTransaction.findOneAndUpdate(
        { 'metadata.seed_key': `showcase-${p.batch_code}-initial` },
        {
          $set: {
            product: productId, type: 'INITIAL', quantity: p.initial_quantity, unit: p.unit,
            balance_before: 0, balance_after: p.initial_quantity, related_products: [],
            note: `Nhập tồn kho sau thu hoạch lô ${p.batch_code}`, occurred_at: initialAt,
            metadata: { seed_key: `showcase-${p.batch_code}-initial`, source: 'showcase-demo-data' },
            created_by: createdBy,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
      );
      const out = p.initial_quantity - p.current_quantity;
      if (out > 0) {
        const outAt = new Date(initialAt.getTime() + 2 * 24 * 3600 * 1000);
        await InventoryTransaction.findOneAndUpdate(
          { 'metadata.seed_key': `showcase-${p.batch_code}-out` },
          {
            $set: {
              product: productId, type: 'ADJUST_OUT', quantity: out, unit: p.unit,
              balance_before: p.initial_quantity, balance_after: p.current_quantity, related_products: [],
              note: p.status === 'recalled' ? 'Thu hồi toàn bộ lô khỏi điểm bán' : 'Xuất kho giao nhà phân phối',
              occurred_at: outAt,
              metadata: { seed_key: `showcase-${p.batch_code}-out`, source: 'showcase-demo-data' },
              created_by: createdBy,
            },
          },
          { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
        );
      }
    }
  }

  for (const r of INSPECTIONS) {
    await QualityInspection.findOneAndUpdate(
      { report_number: r.report_number },
      {
        $set: {
          ...r,
          product: oid(r.product),
          sample_date: at(`${r.sample_date}T08:00:00`),
          ...('result_date' in r ? { result_date: at(`${r.result_date}T16:00:00`) } : {}),
          created_by: createdBy,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );
  }

  for (const c of CERTIFICATIONS) {
    const { area, products, issue_date, expiry_date, ...rest } = c;
    await Certification.findOneAndUpdate(
      { _id: c._id },
      {
        $set: {
          ...rest,
          issue_date: at(`${issue_date}T00:00:00`),
          expiry_date: at(`${expiry_date}T00:00:00`),
          holder: resolveAreaOwner(area),
          farming_area: oid(area),
          products: products.map(oid),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    await FarmingArea.updateOne({ _id: oid(area) }, { $addToSet: { certifications: c._id } });
  }

  const melon = oid('6b2000000000000000000005');
  const potato = oid('6b2000000000000000000008');
  const lettuce = oid('6b2000000000000000000010');
  const records = [
    { key: 'showcase-melon-processing', product: melon, operation_type: 'PROCESSING', title: 'Sơ chế và đóng hộp dưa lưới', description: 'Lau sạch, bọc lưới xốp, đóng hộp 2 trái tại nhà sơ chế.', from_organization: org.cooperative, to_organization: org.processor, status: 'COMPLETED', quantity: 1850, unit: 'kg', occurred_at: at('2026-10-22T14:00:00'), location: 'Củ Chi, TP. Hồ Chí Minh' },
    { key: 'showcase-melon-transport', product: melon, operation_type: 'TRANSPORT', title: 'Vận chuyển lạnh về Thủ Đức', description: 'Xe lạnh duy trì 10°C, theo dõi nhiệt độ mỗi 15 phút.', from_organization: org.carrier, to_organization: org.distributor, status: 'COMPLETED', quantity: 1210, unit: 'kg', occurred_at: at('2026-10-23T04:30:00'), location: 'Củ Chi – Thủ Đức', temperature: 10, humidity: 80, vehicle: '51C-468.21', driver: 'Phạm Quốc Toàn' },
    { key: 'showcase-melon-retail', product: melon, operation_type: 'TRANSFER', title: 'Phân phối đến siêu thị', description: 'Bàn giao cho chuỗi Siêu thị Nông sản Xanh.', from_organization: org.distributor, to_organization: org.retailer, status: 'COMPLETED', quantity: 1210, unit: 'kg', occurred_at: at('2026-10-23T09:00:00'), location: 'Quận 7, TP. Hồ Chí Minh' },
    { key: 'showcase-potato-warehouse-in', product: potato, operation_type: 'WAREHOUSE_IN', title: 'Nhập kho lạnh chờ xuất khẩu', description: 'Lưu kho 13°C, độ ẩm 85% chờ lịch tàu.', from_organization: org.processor, to_organization: org.warehouse, status: 'COMPLETED', quantity: 8200, unit: 'kg', occurred_at: at('2026-09-27T15:00:00'), location: 'Cái Răng, Cần Thơ', temperature: 13, humidity: 85 },
    { key: 'showcase-potato-transport', product: potato, operation_type: 'TRANSPORT', title: 'Container lạnh ra cảng Cát Lái', description: 'Kẹp chì container, giao hãng tàu.', from_organization: org.warehouse, to_organization: org.carrier, status: 'COMPLETED', quantity: 7300, unit: 'kg', occurred_at: at('2026-09-29T06:00:00'), location: 'Cần Thơ – Cát Lái', temperature: 13, humidity: 85, vehicle: 'Container 40RF', driver: 'Lý Thanh Sơn' },
    { key: 'showcase-lettuce-recall', product: lettuce, operation_type: 'RECALL', title: 'Thu hồi lô xà lách Lollo', description: 'Thu hồi toàn bộ sản phẩm tại điểm bán sau kết quả kiểm nghiệm KN-2026-010.', from_organization: org.retailer, to_organization: org.cooperative, status: 'COMPLETED', quantity: 420, unit: 'kg', occurred_at: at('2026-10-16T10:00:00'), location: 'Đà Lạt, Lâm Đồng' },
    { key: 'showcase-pepper-planned', product: oid('6b2000000000000000000006'), operation_type: 'TRANSPORT', title: 'Kế hoạch giao ớt chuông đợt 1', description: 'Dự kiến giao kho lạnh Mekong sau khi có kết quả kiểm nghiệm.', from_organization: org.cooperative, to_organization: org.warehouse, status: 'PLANNED', quantity: 900, unit: 'kg', occurred_at: at('2026-11-18T05:00:00'), location: 'Đơn Dương – Cần Thơ' },
  ];
  for (const record of records) {
    const { key, ...data } = record;
    await SupplyChainRecord.findOneAndUpdate(
      { 'metadata.seed_key': key },
      { $set: { ...data, metadata: { seed_key: key, source: 'showcase-demo-data' }, created_by: createdBy } },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );
  }

  return {
    farmingAreasUpserted: AREAS.length,
    productsUpserted: PRODUCTS.length,
    traceEventsUpserted: eventsUpserted,
    inspectionsUpserted: INSPECTIONS.length,
    certificationsUpserted: CERTIFICATIONS.length,
    supplyChainRecordsUpserted: records.length,
  };
}
