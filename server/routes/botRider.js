// A rider fee typed in the order app's LINE group, passed on by the order bot so Lily and staff stay in one chat.
// Same words and same saving as the back of house group (lib/riderCommand.js), nothing else can be run from here.
// The order bot proves who it is with the secret the two apps already share (BOT_ADMIN_TOKEN here, ADMIN_API_TOKEN there).
const crypto = require('crypto');
const { processRider } = require('../lib/riderCommand');
const { bangkokToday } = require('../lib/dates');

const same = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function createHandler(getDeps) {
  return async function botRider(req, res) {
    const token = String(process.env.BOT_ADMIN_TOKEN || '').trim();
    if (!token || !same(req.get('x-admin-token'), token)) return res.status(401).json({ error: 'Not allowed' });
    try {
      const replies = await processRider(String((req.body || {}).text || ''), bangkokToday(Date.now()), getDeps());
      if (!replies) return res.status(400).json({ error: 'Not a rider fee' });
      return res.json({ replies });
    } catch (err) {
      console.error('Rider fee from the order group failed:', err);
      return res.status(500).json({ error: 'Something went wrong' });
    }
  };
}

const handle = createHandler(() => require('./line').getDefaultDeps().rider);
module.exports = { handle, createHandler, sameToken: same };
