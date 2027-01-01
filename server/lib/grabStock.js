// A screenshot of the Grab Merchant "Menu" screen, sent to either LINE group, sets the stock left. The screen is read
// once by Claude Haiku (a very small cost per picture) and turned into the same "left ..." message Lily types, so BOH
// and the order app update exactly as they do for a typed count. Switched off items are 0, "3 left" is 3, and an item
// that is switched on with no number is not touched.
const Anthropic = require('@anthropic-ai/sdk');

const MODEL = () => process.env.GRAB_MODEL || 'claude-haiku-5-5';

const DISHES = [
  [/lamb\s*shank/i, 'ls'], [/red wine.*stew/i, 'rws'], [/dark beer.*stew/i, 'dbs'], [/tuscan/i, 'tpb'], [/noir\s*rag/i, 'noir'],
  [/bolognese/i, 'bolo'], [/pecorino|broccoli/i, 'brocs'], [/chicken.*soup/i, 'cs'], [/pomodoro|rosso/i, 'rosso'],
];

const PROMPT = `This picture was sent to a small kitchen's chat. It may be a phone screenshot of the menu list in the GrabFood Merchant app, often cropped, with no title. Each row there has a small dish photo, the dish name (often cut off with "..."), a price in baht and an on/off switch. Under the name there may be "N left" or "Out of stock indefinitely".
List every such row. Return strict JSON only, no markdown fences:
{"items": [{"name": string, "on": boolean, "left": number or null}]}
"on" is the row's switch (green is on, grey is off; "Out of stock" means off). "left" is the number in "N left", otherwise null.
Only list rows whose name and switch are both visible. Never guess a number. If the picture has no such rows (a receipt, food, anything else), return {"items": []}.`;

let client = null;
async function readScreen(buffer, mime) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set in Railway');
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const msg = await client.messages.create({
    model: MODEL(),
    max_tokens: 2000,
    thinking: { type: 'disabled' },
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: String(mime || 'image/jpeg').split(';')[0], data: buffer.toString('base64') } },
      { type: 'text', text: PROMPT },
    ] }],
  });
  const block = msg.content.find((b) => b.type === 'text');
  if (!block) throw new Error('No answer from the reading');
  return JSON.parse(block.text.replace(/```json|```/g, '').trim());
}

// Pure: what was read -> the "left" message, plus the names that were not used.
function toCommand(read) {
  const counts = new Map();
  const skipped = [];
  for (const item of (read && read.items) || []) {
    const hit = DISHES.find(([re]) => re.test(String(item.name || '')));
    const left = item.on === false ? 0 : item.left;
    if (!hit || !Number.isInteger(left) || left < 0 || left > 500) { skipped.push(String(item.name || '').split(/\s[-:]\s|:/)[0].trim()); continue; }
    if (!counts.has(hit[1])) counts.set(hit[1], left);
  }
  return { command: counts.size ? `left ${[...counts].map(([w, n]) => `${w} ${n}`).join(', ')}` : '', skipped: skipped.filter(Boolean) };
}

// run(text) applies a typed command and gives back its replies. Returns the lines to post, or null when the picture is
// not a Grab menu screen, so other photos in a group stay ignored.
async function applyGrabScreen({ buffer, mime }, { read = readScreen, run }) {
  const seen = await read(buffer, mime);
  const rows = (seen && seen.items) || [];
  // Decided by what is on the rows, not by the reader's opinion of the picture: one of our dishes must be there.
  if (!rows.some((item) => DISHES.some(([re]) => re.test(String(item.name || ''))))) {
    console.log(`Picture read as not a Grab menu: ${JSON.stringify(seen).slice(0, 300)}`);
    return null;
  }
  const { command, skipped } = toCommand(seen);
  if (!command) return ['I can see your Grab menu but no counts I can use, so nothing changed.'];
  const replies = (await run(command)) || [];
  const notes = skipped.length ? `\nNot changed: ${skipped.join(', ')}` : '';
  return [`Read from your Grab screen:\n${command}${notes}\nWrong number? Just send the right one.`, ...replies];
}

module.exports = { applyGrabScreen, toCommand, readScreen };
