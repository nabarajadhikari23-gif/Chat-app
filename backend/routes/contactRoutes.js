import { Router } from 'express';
import {
  sendContactRequest,
  getContactRequests,
  getSentContactRequests,
  acceptContactRequest,
  declineContactRequest,
  cancelContactRequest,
  getContacts,
  removeContact,
  blockUser,
  unblockUser,
  getBlockedUsers,
} from '../controllers/contactController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);

router.post('/request', sendContactRequest);
router.get('/requests', getContactRequests);
router.get('/sent', getSentContactRequests);
router.patch('/requests/:id/accept', acceptContactRequest);
router.patch('/requests/:id/decline', declineContactRequest);
router.delete('/requests/:id', cancelContactRequest);

router.get('/blocked', getBlockedUsers);
router.post('/block/:userId', blockUser);
router.delete('/block/:userId', unblockUser);

router.get('/', getContacts);
router.delete('/:userId', removeContact);

export default router;
