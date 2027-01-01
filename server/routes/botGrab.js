// A Grab menu screenshot sent to the order app's LINE group, passed on by the order bot (same shared secret as botRider.js).
const { sameToken } = require('./botRider');
const { applyGrabScreen } = require('../lib/grabStock');

async function handle(req, res) {
  const token = String(process.env.BOT_ADMIN_TOKEN || '').trim();
  if (!token || !sameToken(req.get('x-admin-token'), token)) return res.status(401).json({ error: 'Not allowed' });
  try {
    const deps = require('./line').getDefaultDeps();
    const { runCommands } = require('../lib/textCommands');
    const picture = { buffer: Buffer.from(String((req.body || {}).image || ''), 'base64'), mime: (req.body || {}).mime };
    const replies = await applyGrabScreen(picture, { run: (text) => runCommands(text, deps) });
    return res.json({ replies: replies || [] });
  } catch (err) {
    console.error('Grab screenshot from the order group failed:', err);
    return res.status(500).json({ error: 'Something went wrong' });
  }
}

module.exports = { handle };
