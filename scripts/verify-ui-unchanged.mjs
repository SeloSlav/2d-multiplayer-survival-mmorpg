import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const lockPath = '.webgpu-ui-lock.local';
const capture = process.argv.includes('--capture');
const refresh = process.argv.includes('--refresh');
if (capture && refresh) throw new Error('Use either --capture or --refresh.');

const mixedPlayerRenderer = 'client/src/utils/renderers/playerRenderingUtils.ts';
const uiPainters = /\/(labelRenderingUtils|healthBarUtils|healthBarOverlayUtils|interactionIndicatorRenderingUtils|playerRenderingUtils|healthOverlayUtils|brothEffectsOverlayUtils|insanityOverlayUtils|mobileRenderingUtils)\.ts$/;
const protectedPath = path => /\.(tsx|css)$/.test(path)
  || /^client\/src\/(components|contexts|common|blog)\//.test(path)
  || /^client\/src\/assets\/(ui|items|fonts)\//.test(path) || uiPainters.test(path);
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const gitHash = data => crypto.createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
const normalizeText = data => Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'));

// The 2D world renderer shares this file with HUD painters. Lock the hover
// and label code, including the label calls made at the end of the body pass.
function protectedPlayerUi(data) {
  const source = data.toString('utf8');
  const start = source.indexOf('export const isPlayerHovered =');
  const body = source.indexOf('// Renders a complete player', start);
  const labels = source.indexOf('  // Show nametag for:', body);
  if (start < 0 || body <= start || labels <= body) throw new Error('Player UI protection markers are missing');
  return Buffer.from(source.slice(start, body) + source.slice(labels));
}

const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const rows = execFileSync('git', ['ls-tree', '-r', '-z', revision, 'client/src'], { maxBuffer: 16 * 1024 * 1024 }).toString().split('\0');
const current = {};
const mismatches = [];
for (const row of rows) {
  if (!row) continue;
  const [metadata, path] = row.split('\t');
  if (!protectedPath(path)) continue;
  const data = fs.readFileSync(path);
  if (path === mixedPlayerRenderer) {
    const baseline = execFileSync('git', ['show', `${revision}:${path}`]);
    const ui = protectedPlayerUi(data);
    if (!normalizeText(ui).equals(normalizeText(protectedPlayerUi(baseline)))) mismatches.push(path);
    current[path] = sha256(ui);
    continue;
  }
  // Verify unchanged source against Git, then lock the actual mixed-EOL
  // workspace bytes without normalizing or rewriting any protected file.
  const canonical = /\.(tsx?|jsx?|css|md|json|html|svg)$/.test(path) ? normalizeText(data) : data;
  if (gitHash(canonical) !== metadata.split(' ')[2]) mismatches.push(path);
  current[path] = sha256(data);
}
const workspacePaths = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', 'client/src'], { maxBuffer: 16 * 1024 * 1024 }).toString().split('\0');
const addedUi = workspacePaths.filter(path => path && protectedPath(path) && !(path in current)
  && !path.startsWith('client/src/engine/presentation/world3d/inspection/'));
if (addedUi.length) throw new Error(`New UI source must stay in the isolated development inspection entry:\n${addedUi.join('\n')}`);
if (mismatches.length) throw new Error(`Existing UI differs from the Git baseline:\n${mismatches.join('\n')}`);

const hasLock = fs.existsSync(lockPath);
if (refresh && !hasLock) throw new Error('No local UI lock to refresh. Use --capture to create it.');
if (capture || refresh) {
  const contents = JSON.stringify({ revision, playerUiSlices: true, files: current }, null, 2) + '\n';
  if (refresh) {
    const pending = `${lockPath}.${process.pid}.tmp`;
    fs.writeFileSync(pending, contents, { flag: 'wx' });
    try {
      fs.renameSync(pending, lockPath);
    } finally {
      fs.rmSync(pending, { force: true });
    }
  } else {
    fs.writeFileSync(lockPath, contents, { flag: 'wx' });
  }
  process.stdout.write(`${refresh ? 'Refreshed' : 'Captured'} the local UI byte lock at ${revision.slice(0, 12)}.\n`);
} else if (hasLock) {
  const locked = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  for (const [path, hash] of Object.entries(locked.files)) {
    if (path === mixedPlayerRenderer && !locked.playerUiSlices) continue;
    if (current[path] !== hash) mismatches.push(path);
  }
}
if (mismatches.length) {
  throw new Error(`Protected UI bytes changed:\n${mismatches.join('\n')}\nIf you intend to accept the committed UI in this checkout, run npm run verify:ui-unchanged -- --refresh.`);
}
process.stdout.write(`Verified ${Object.keys(current).length} existing UI source/assets against Git${hasLock || capture ? ' and the byte-for-byte workspace lock' : ''}.\n`);
