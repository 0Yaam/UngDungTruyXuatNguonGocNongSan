import { Router } from 'express';
import {
  getBatchSnapshot,
  getBatchTransactions,
  getDecodedTransaction,
} from '../controllers/blockchain.controller';
import { optionalAuthenticate } from '../middlewares/auth.middleware';

const router = Router();

router.get('/transactions/:txHash', getDecodedTransaction);
router.get('/batches/:batchId', optionalAuthenticate, getBatchSnapshot);
router.get('/batches/:batchId/transactions', optionalAuthenticate, getBatchTransactions);

export default router;
