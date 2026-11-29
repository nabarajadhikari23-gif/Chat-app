import mongoose from 'mongoose';
import ContactRequest from '../models/ContactRequest.js';

// Works out how two people are related without exposing anything else.
// Possible values:
//   accepted           both can talk freely
//   none               strangers
//   request_sent       I asked them and they have not answered
//   request_received   they asked me
//   declined_by_them   they said no
//   declined_by_me     I said no
//   blocked_by_me      I blocked them
//   blocked_me         they blocked me
export const getRelationship = async (meId, otherId) => {
  const row = await ContactRequest.findOne({
    $or: [
      { from: meId, to: otherId },
      { from: otherId, to: meId },
    ],
  }).lean();

  if (!row) return { state: 'none', request: null };

  const mine = String(row.from) === String(meId);

  if (row.status === 'accepted') return { state: 'accepted', request: row };
  if (row.status === 'blocked') return { state: mine ? 'blocked_by_me' : 'blocked_me', request: row };
  if (row.status === 'pending') {
    return { state: mine ? 'request_sent' : 'request_received', request: row };
  }
  return { state: mine ? 'declined_by_me' : 'declined_by_them', request: row };
};

// True when a message may be delivered in either direction
export const canExchangeMessages = (state) =>
  state === 'accepted' || state === 'request_sent' || state === 'request_received';

export const isValidObjectId = (id) => mongoose.isValidObjectId(id);
