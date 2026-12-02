// "Sync now" on the Audit. Does two things, both safe to repeat:
// 1. Pulls anything waiting in the "Ready for BOH" Drive folder (the same import that runs every 15 minutes).
// 2. Looks in Drive: Daily Screenshots, month folder, day folder (like 30/11) and counts the screenshots there,
//    so you can see the upload landed. The 16:05 run reads the pictures; BOH only checks they are there.

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SCREENSHOTS_ROOT = process.env.DRIVE_SCREENSHOTS_FOLDER_ID || '1RlTIVMOyF694vvZc9oHaRYQu5OG_hUSj';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

const parts = (dmy) => { const m = String(dmy || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? { d: Number(m[1]), m: Number(m[2]), y: Number(m[3]) } : null; };

// Day folders are named like 30/11, but Drive users also type 30-11 or 30.11. Match any of them.
const isDayFolder = (name, d, m) => { const x = String(name || '').trim().match(/^0?(\d{1,2})\s*[\/\-.]\s*0?(\d{1,2})/); return !!x && Number(x[1]) === d && Number(x[2]) === m; };
const isMonthFolder = (name, m) => String(name || '').trim().toLowerCase().startsWith(MONTH_NAMES[m - 1].toLowerCase().slice(0, 3));

async function children(drive, parentId) {
  const res = await drive.files.list({
    q: `'${parentId}' in parents and trashed = false`,
    fields: 'files(id, name, mimeType, createdTime)', pageSize: 200, supportsAllDrives: true, includeItemsFromAllDrives: true,
  });
  return res.data.files || [];
}

// What is in that day's folder: { count, latest } (latest = newest upload time, ISO), or null when the folder is not there yet.
async function peekDay(drive, dmy, root = SCREENSHOTS_ROOT) {
  const p = parts(dmy); if (!p) return null;
  const top = await children(drive, root);
  const month = top.find((f) => f.mimeType === FOLDER_MIME && isMonthFolder(f.name, p.m));
  if (!month) return null;
  const day = (await children(drive, month.id)).find((f) => f.mimeType === FOLDER_MIME && isDayFolder(f.name, p.d, p.m));
  if (!day) return null;
  const files = (await children(drive, day.id)).filter((f) => f.mimeType !== FOLDER_MIME);
  const times = files.map((f) => f.createdTime).filter(Boolean).sort();
  return { count: files.length, latest: times.length ? times[times.length - 1] : null };
}
async function countDay(drive, dmy, root) { const r = await peekDay(drive, dmy, root); return r ? r.count : null; }

// The 16:05 Bangkok run is 09:05 UTC. A card whose screenshots are in Drive waits for the first run after the upload
// (plus 30 minutes for the import), then shows again if it is still unfixed.
const RUN_UTC_MIN = 9 * 60 + 5; const GRACE_MIN = 30;
function waitsUntil(uploadedIso) {
  const t = new Date(uploadedIso); if (Number.isNaN(t.getTime())) return null;
  const c = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 0, RUN_UTC_MIN));
  if (c <= t) c.setUTCDate(c.getUTCDate() + 1);
  return new Date(c.getTime() + GRACE_MIN * 60000);
}

const dd = (dmy) => { const p = parts(dmy); return p ? `${p.d}/${p.m}` : dmy; };

async function syncNow(days = [], { drive, importFromDrive, root }) {
  const lines = [];
  try {
    const run = await importFromDrive();
    if (run.busy) lines.push('An import was already running.');
    else if (run.files && run.files.length) lines.push(`Imported ${run.files.length} file${run.files.length === 1 ? '' : 's'} from Ready for BOH.`);
    else lines.push('Nothing new waiting in Ready for BOH.');
  } catch (err) { lines.push(`Could not read Ready for BOH: ${err.message}`); }
  for (const dmy of [...new Set(days)].slice(0, 5)) {
    try {
      const n = await countDay(drive(), dmy, root);
      if (n === null) lines.push(`No folder for ${dd(dmy)} in Daily Screenshots yet.`);
      else if (n === 0) lines.push(`The ${dd(dmy)} folder is empty.`);
      else lines.push(`${n} screenshot${n === 1 ? '' : 's'} in ${dd(dmy)}. The 16:05 run will read ${n === 1 ? 'it' : 'them'}.`);
    } catch (err) { lines.push(`Could not look in Drive for ${dd(dmy)}: ${err.message}`); }
  }
  return lines.join(' ');
}

module.exports = { syncNow, countDay, peekDay, waitsUntil, isDayFolder, isMonthFolder, parts };
