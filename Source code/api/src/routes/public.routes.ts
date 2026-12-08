import { Router } from 'express';
import { getPublicTrace, listPublicProducts } from '../controllers/publicTrace.controller';

const router = Router();

router.get('/products', listPublicProducts);
router.get('/trace/:productId', getPublicTrace);

export default router;
