import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { exec, execFile, spawn } from 'child_process';
import util from 'util';
import electronPkg from 'electron';

const execFilePromise = util.promisify(execFile);

const app = electronPkg?.app || electronPkg?.default?.app;

const GITHUB_OWNER = 'aniketlab';
const GITHUB_REPO = 'DriverHub';
const APP_DATA_DIR = path.join(os.homedir(), 'AppData', 'Local', 'DriverHub');
const UPDATES_DIR = path.join(APP_DATA_DIR, 'updates');

try {
  if (!fs.existsSync(UPDATES_DIR)) {
    fs.mkdirSync(UPDATES_DIR, { recursive: true });
  }
} catch {}

export function parseSemver(v) {
  if (!v) return { major: 0, minor: 0, patch: 0, prerelease: '' };
  const clean = String(v).replace(/^v/i, '').trim();
  const [corePart, prePart = ''] = clean.split('-', 2);
  const parts = corePart.split('.').map(n => parseInt(n, 10) || 0);
  while (parts.length < 3) parts.push(0);
  return {
    major: parts[0],
    minor: parts[1],
    patch: parts[2],
    prerelease: prePart
  };
}

export function isNewerVersion(latest, current) {
  const l = parseSemver(latest);
  const c = parseSemver(current);
  if (l.major !== c.major) return l.major > c.major;
  if (l.minor !== c.minor) return l.minor > c.minor;
  if (l.patch !== c.patch) return l.patch > c.patch;
  // Final release (no prerelease) is newer than a prerelease of the same version
  if (!l.prerelease && c.prerelease) return true;
  if (l.prerelease && !c.prerelease) return false;
  if (l.prerelease && c.prerelease) return l.prerelease > c.prerelease;
  return false;
}

export function getCurrentVersion() {
  try {
    return app?.isPackaged ? app.getVersion() : '1.5.0';
  } catch {
    return '1.5.0';
  }
}

/**
 * Detect whether Driver Hub is running in Portable executable mode or installed Setup mode.
 */
export function getBuildContext() {
  const portablePath = process.env.PORTABLE_EXECUTABLE_FILE || '';
  const isPortable = Boolean(portablePath);
  return {
    isPortable,
    buildType: isPortable ? 'portable' : 'setup',
    executablePath: portablePath || process.execPath,
    version: getCurrentVersion()
  };
}

/**
 * Select the right release asset for Portable vs installed Setup users.
 */
export function selectReleaseAsset(assets = [], isPortable = false) {
  const exeAssets = (Array.isArray(assets) ? assets : []).filter(
    a => a && typeof a.name === 'string' && a.name.toLowerCase().endsWith('.exe')
  );

  const isSetupName = (name) => /(?:setup|installer)/i.test(name) && !/portable/i.test(name);
  const isPortableName = (name) => /portable/i.test(name);

  const setupAsset = exeAssets.find(a => isSetupName(a.name)) || null;
  const portableAsset =
    exeAssets.find(a => isPortableName(a.name)) ||
    exeAssets.find(a => !isSetupName(a.name)) ||
    null;

  if (isPortable) {
    const picked = portableAsset || setupAsset || null;
    const assetKind = picked ? (picked === setupAsset && picked !== portableAsset ? 'setup' : 'portable') : null;
    return { picked, assetKind, setupAsset, portableAsset };
  }

  const picked = setupAsset || portableAsset || null;
  const assetKind = picked ? (picked === setupAsset ? 'setup' : 'portable') : null;
  return { picked, assetKind, setupAsset, portableAsset };
}

function normalizeAssetName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '.');
}

async function resolveExpectedAssetSha256(assets = [], pickedAsset = null) {
  if (!pickedAsset) return null;

  const directDigest = typeof pickedAsset.digest === 'string'
    ? pickedAsset.digest.trim().replace(/^sha256:/i, '')
    : '';
  if (/^[a-f0-9]{64}$/i.test(directDigest)) {
    return directDigest.toLowerCase();
  }

  const checksumAsset = (Array.isArray(assets) ? assets : []).find(
    (a) => a && typeof a.name === 'string' && /^sha256sums?\.txt$/i.test(a.name.trim()) && a.browser_download_url
  );
  if (!checksumAsset) return null;

  try {
    const res = await fetch(checksumAsset.browser_download_url, {
      headers: { 'User-Agent': 'DriverHub-Desktop-App' },
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) return null;

    const text = await res.text();
    const targetNorm = normalizeAssetName(pickedAsset.name);
    for (const rawLine of text.split(/\r?\n/)) {
      const m = rawLine.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
      if (!m) continue;
      if (normalizeAssetName(m[2]) === targetNorm) {
        return m[1].toLowerCase();
      }
    }
  } catch {}
  return null;
}

function formatCommitHeadline(rawMsg) {
  const firstLine = String(rawMsg || '').split(/\r?\n/)[0].trim();
  if (!firstLine) return '';
  const cleaned = firstLine
    .replace(/^(feat|feature|add|added|fix|fixed|hotfix|perf|ui|style|refactor|docs|chore)(\([^)]+\))?:\s*/i, '')
    .trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Resolves meaningful changelog markdown for a GitHub release.
 * When a release only carries GitHub's default "**Full Changelog**: .../compare/A...B" footer,
 * fetches the compare commits so current-version or OTA release notes display real changes.
 */
async function resolveReleaseNotesMarkdown(releaseData) {
  const rawBody = String(releaseData?.body || '').trim();
  const hasRealContent = rawBody
    .split(/\r?\n/)
    .some((line) => {
      const t = line.trim();
      if (!t) return false;
      if (/^\*\*full changelog\*\*:/i.test(t) || /^full changelog:/i.test(t)) return false;
      if (/^#{1,4}\s+/.test(t)) return false;
      return true;
    });

  if (hasRealContent) {
    return rawBody;
  }

  const compareMatch = rawBody.match(/\/compare\/([^\s/)]+)\.\.\.([^\s/)]+)/i);
  if (!compareMatch) {
    return rawBody;
  }

  try {
    const compareUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/compare/${compareMatch[1]}...${compareMatch[2]}`;
    const cmpRes = await fetch(compareUrl, {
      headers: {
        'User-Agent': 'DriverHub-Desktop-App',
        'Accept': 'application/vnd.github.v3+json'
      },
      signal: AbortSignal.timeout(4000)
    });
    if (!cmpRes.ok) return rawBody;

    const cmpData = await cmpRes.json();
    const rawCommits = Array.isArray(cmpData?.commits) ? cmpData.commits : [];
    const substantiveCommits = rawCommits.filter((c) => {
      const msg = String(c?.commit?.message || '').split(/\r?\n/)[0].trim();
      return msg && !/^(chore\(release\)|chore\(sync\)):/i.test(msg) && !/\[skip ci\]/i.test(msg);
    });
    const listToFormat = substantiveCommits.length > 0 ? substantiveCommits : rawCommits;
    if (listToFormat.length === 0) return rawBody;

    const added = [];
    const improved = [];
    const fixed = [];

    for (const c of listToFormat) {
      const headline = String(c?.commit?.message || '').split(/\r?\n/)[0].trim();
      const bullet = formatCommitHeadline(headline);
      if (!bullet) continue;
      if (/^(feat|feature|add|added)(\([^)]+\))?:/i.test(headline)) {
        added.push(bullet);
      } else if (/^(fix|fixed|bug|hotfix)(\([^)]+\))?:/i.test(headline)) {
        fixed.push(bullet);
      } else {
        improved.push(bullet);
      }
    }

    const sections = [];
    if (added.length > 0) sections.push(`### Added\n${added.map((b) => `- ${b}`).join('\n')}`);
    if (improved.length > 0) sections.push(`### Improved\n${improved.map((b) => `- ${b}`).join('\n')}`);
    if (fixed.length > 0) sections.push(`### Fixed\n${fixed.map((b) => `- ${b}`).join('\n')}`);

    return sections.length > 0 ? sections.join('\n\n') : rawBody;
  } catch {
    return rawBody;
  }
}

/**
 * Check GitHub Releases for newer version
 */
export async function checkForAppUpdates() {
  const buildCtx = getBuildContext();
  const currentVersion = buildCtx.version;
  const url = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'DriverHub-Desktop-App',
        'Accept': 'application/vnd.github.v3+json'
      }
    });

    if (res.status === 404) {
      return {
        success: true,
        updateAvailable: false,
        status: 'no_releases',
        currentVersion,
        latestVersion: currentVersion,
        buildType: buildCtx.buildType,
        isPortable: buildCtx.isPortable,
        message: 'You are on the latest available build (v' + currentVersion + ').',
        repoUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`
      };
    }

    if (!res.ok) {
      throw new Error(`GitHub API responded with status ${res.status}`);
    }

    let data = await res.json();
    if (!/^v?\d+\.\d+\.\d+/i.test(data.tag_name || '')) {
      const listRes = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=15`, {
        headers: {
          'User-Agent': 'DriverHub-Desktop-App',
          'Accept': 'application/vnd.github.v3+json'
        }
      });
      if (listRes.ok) {
        const list = await listRes.json();
        const appRel = (Array.isArray(list) ? list : []).find(
          (r) => !r.draft && !r.prerelease && /^v?\d+\.\d+\.\d+/i.test(r.tag_name || '')
        );
        if (appRel) data = appRel;
      }
    }
    const tagName = data.tag_name || '';
    const hasNewer = isNewerVersion(tagName, currentVersion);

    // If running up-to-date on a specific tag (or ahead), fetch the exact release notes for currentVersion
    if (!hasNewer && tagName.replace(/^v/i, '') !== currentVersion.replace(/^v/i, '')) {
      try {
        const curRes = await fetch(
          `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tags/v${currentVersion.replace(/^v/i, '')}`,
          {
            headers: {
              'User-Agent': 'DriverHub-Desktop-App',
              'Accept': 'application/vnd.github.v3+json'
            },
            signal: AbortSignal.timeout(3500)
          }
        );
        if (curRes.ok) {
          const curData = await curRes.json();
          if (curData?.tag_name) data = curData;
        }
      } catch {}
    }

    const activeTag = data.tag_name || `v${currentVersion}`;
    const resolvedNotes = await resolveReleaseNotesMarkdown(data);
    const { picked, assetKind } = selectReleaseAsset(data.assets, buildCtx.isPortable);

    if (hasNewer) {
      const expectedSha256 = await resolveExpectedAssetSha256(data.assets, picked);
      const fallbackName = buildCtx.isPortable
        ? `Driver-Hub-Portable-${tagName}.exe`
        : `Driver-Hub-Setup-${tagName}.exe`;
      return {
        success: true,
        updateAvailable: true,
        status: 'update_available',
        currentVersion,
        latestVersion: tagName,
        releaseName: data.name || tagName,
        releaseNotes: resolvedNotes,
        publishedAt: data.published_at,
        htmlUrl: data.html_url,
        buildType: buildCtx.buildType,
        isPortable: buildCtx.isPortable,
        assetKind: assetKind || buildCtx.buildType,
        downloadUrl: picked ? picked.browser_download_url : data.html_url,
        assetName: picked ? picked.name : fallbackName,
        assetSize: picked ? picked.size : 0,
        expectedSha256,
        hasInstaller: Boolean(picked),
        repoUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`
      };
    } else {
      return {
        success: true,
        updateAvailable: false,
        status: 'up_to_date',
        currentVersion,
        latestVersion: activeTag || currentVersion,
        releaseName: data.name || activeTag || 'Current Version',
        releaseNotes: resolvedNotes,
        publishedAt: data.published_at,
        htmlUrl: data.html_url,
        buildType: buildCtx.buildType,
        isPortable: buildCtx.isPortable,
        message: `Driver Hub is up to date (v${currentVersion}).`,
        repoUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`
      };
    }
  } catch (err) {
    console.warn('Update check failed:', err.message);
    return {
      success: false,
      updateAvailable: false,
      status: 'error',
      currentVersion,
      buildType: buildCtx.buildType,
      isPortable: buildCtx.isPortable,
      message: `Could not check GitHub releases: ${err.message}`,
      repoUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`
    };
  }
}

let cachedHistory = null;
let cachedHistoryAt = 0;

/**
 * Fetch recent stable semver GitHub releases with resolved changelog notes so users
 * can dynamically inspect current and older release notes inside the About modal.
 */
export async function getAppReleaseHistory(forceRefresh = false) {
  const buildCtx = getBuildContext();
  const currentVersion = String(buildCtx.version || '').replace(/^v/i, '').trim();
  const now = Date.now();
  if (!forceRefresh && cachedHistory && (now - cachedHistoryAt) < 5 * 60 * 1000) {
    return {
      success: true,
      currentVersion,
      releases: cachedHistory
    };
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=12`, {
      headers: {
        'User-Agent': 'DriverHub-Desktop-App',
        'Accept': 'application/vnd.github.v3+json'
      },
      signal: AbortSignal.timeout(7000)
    });
    if (!res.ok) {
      throw new Error(`GitHub API responded with status ${res.status}`);
    }
    const rawList = await res.json();
    const stableList = (Array.isArray(rawList) ? rawList : [])
      .filter((r) => r && !r.draft && !r.prerelease && /^v?\d+\.\d+\.\d+/i.test(r.tag_name || ''))
      .slice(0, 6);

    const resolved = await Promise.all(
      stableList.map(async (rel, idx) => {
        const verNorm = String(rel.tag_name || '').replace(/^v/i, '').trim();
        const notes = await resolveReleaseNotesMarkdown(rel);
        return {
          tagName: rel.tag_name,
          name: rel.name || rel.tag_name,
          publishedAt: rel.published_at || null,
          htmlUrl: rel.html_url || null,
          releaseNotes: notes || '',
          isLatest: idx === 0,
          isCurrent: Boolean(currentVersion && verNorm === currentVersion)
        };
      })
    );

    cachedHistory = resolved;
    cachedHistoryAt = Date.now();
    return {
      success: true,
      currentVersion,
      releases: resolved
    };
  } catch (err) {
    return {
      success: false,
      currentVersion,
      releases: cachedHistory || [],
      error: err.message
    };
  }
}

/**
 * Download OTA update file into atomic .part staging file with live progress streaming and optional SHA-256 verification
 */
export async function downloadUpdateFile(downloadUrl, assetName, sender, expectedSha256 = null) {
  if (!downloadUrl) {
    throw new Error('No download URL provided for update.');
  }

  if (!fs.existsSync(UPDATES_DIR)) {
    fs.mkdirSync(UPDATES_DIR, { recursive: true });
  }

  const safeName = path.basename(assetName || `DriverHub-Update-${Date.now()}.exe`).replace(/[<>:"/\\|?*]/g, '_');
  const targetPath = path.join(UPDATES_DIR, safeName);
  const partPath = `${targetPath}.part`;
  const hasher = crypto.createHash('sha256');

  try {
    const res = await fetch(downloadUrl, {
      headers: {
        'User-Agent': 'DriverHub-Desktop-App'
      }
    });

    if (!res.ok) {
      throw new Error(`Download failed with HTTP ${res.status}: ${res.statusText}`);
    }

    const total = parseInt(res.headers.get('content-length') || '0', 10);
    let transferred = 0;
    const fileStream = fs.createWriteStream(partPath);

    const reader = res.body.getReader();
    let lastEmit = Date.now();
    const startTime = Date.now();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const chunkBuf = Buffer.from(value);
      hasher.update(chunkBuf);
      transferred += chunkBuf.length;
      if (!fileStream.write(chunkBuf)) {
        await new Promise((resolve) => fileStream.once('drain', resolve));
      }

      const now = Date.now();
      if (now - lastEmit > 100) {
        lastEmit = now;
        const elapsedSec = (now - startTime) / 1000;
        const speed = elapsedSec > 0 ? transferred / elapsedSec : 0;
        const percent = total > 0 ? Math.min(99, Math.round((transferred / total) * 100)) : 0;

        if (sender && !sender.isDestroyed()) {
          sender.send('update:download-progress', {
            percent,
            transferred,
            total,
            speed,
            assetName: safeName
          });
        }
      }
    }

    fileStream.end();
    await new Promise((resolve, reject) => {
      fileStream.on('finish', resolve);
      fileStream.on('error', reject);
    });

    const actualSha256 = hasher.digest('hex').toLowerCase();
    const normalizedExpected = typeof expectedSha256 === 'string' && /^[a-f0-9]{64}$/i.test(expectedSha256.trim())
      ? expectedSha256.trim().toLowerCase()
      : null;

    if (normalizedExpected && actualSha256 !== normalizedExpected) {
      try { fs.unlinkSync(partPath); } catch {}
      throw new Error(`Update integrity check failed (expected ${normalizedExpected.slice(0, 12)}..., got ${actualSha256.slice(0, 12)}...).`);
    }

    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
    fs.renameSync(partPath, targetPath);

    if (sender && !sender.isDestroyed()) {
      sender.send('update:download-progress', {
        percent: 100,
        transferred: total || transferred,
        total: total || transferred,
        speed: 0,
        assetName: safeName
      });
      sender.send('update:downloaded', {
        filePath: targetPath,
        assetName: safeName,
        sha256: actualSha256,
        verified: Boolean(normalizedExpected)
      });
    }

    return {
      success: true,
      filePath: targetPath,
      assetName: safeName,
      sha256: actualSha256,
      verified: Boolean(normalizedExpected)
    };
  } catch (err) {
    console.error('Update download error:', err);
    try {
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
    } catch {}
    throw err;
  }
}

/**
 * Check whether directory can be written without admin elevation
 */
function isDirectoryWritable(dirPath) {
  try {
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Apply downloaded update cleanly:
 * - For Portable builds: waits for current process/NSIS stub exit, swaps the running .exe in place, and relaunches it.
 * - For Setup builds (or Setup installers): launches the elevated Setup executable and closes Driver Hub.
 */
export async function installDownloadedUpdate(filePath, assetKind = null) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error('Downloaded update file does not exist on disk.');
  }

  const ctx = getBuildContext();
  const baseName = path.basename(filePath);
  const downloadedIsSetup = assetKind === 'setup' || (/(?:setup|installer)/i.test(baseName) && !/portable/i.test(baseName));

  // Mode 1: True Self-Replacing Portable Update
  if (ctx.isPortable && !downloadedIsSetup && ctx.executablePath && fs.existsSync(ctx.executablePath)) {
    try {
      const targetExe = ctx.executablePath;
      const scriptPath = path.join(UPDATES_DIR, 'apply_portable_update.ps1');
      const logPath = path.join(UPDATES_DIR, 'portable_update.log');
      const psScript = `param(
  [string]$TargetExe,
  [string]$NewExe,
  [int]$ParentPid,
  [string]$LogPath
)
$ErrorActionPreference = 'Stop'
function Write-Log([string]$msg) {
  try { Add-Content -LiteralPath $LogPath -Value ("[" + (Get-Date -Format 'HH:mm:ss.fff') + "] " + $msg) -Encoding UTF8 } catch {}
}
Write-Log "Updater started (PID=$PID ParentPid=$ParentPid Target=$TargetExe New=$NewExe)"

# 1. Wait for Electron main process to exit completely
for ($i = 0; $i -lt 60; $i++) {
  if (-not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 250
}

# 2. Wait until portable wrapper releases exclusive write lock on TargetExe
for ($i = 0; $i -lt 120; $i++) {
  try {
    if (Test-Path -LiteralPath $TargetExe) {
      $fs = [System.IO.File]::Open($TargetExe, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
      $fs.Close()
      $fs.Dispose()
    }
    Write-Log "Target lock released at attempt $i"
    break
  } catch {
    Start-Sleep -Milliseconds 350
  }
}

$backup = "$TargetExe.bak"
if (Test-Path -LiteralPath $TargetExe) {
  Copy-Item -LiteralPath $TargetExe -Destination $backup -Force -ErrorAction SilentlyContinue
}
try {
  Unblock-File -LiteralPath $NewExe -ErrorAction SilentlyContinue
  Copy-Item -LiteralPath $NewExe -Destination $TargetExe -Force
  Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $NewExe -Force -ErrorAction SilentlyContinue
  Write-Log "Replaced TargetExe successfully"
} catch {
  Write-Log ("Replace failed: " + $_.Exception.Message)
  if (Test-Path -LiteralPath $backup) {
    Copy-Item -LiteralPath $backup -Destination $TargetExe -Force -ErrorAction SilentlyContinue
  }
  throw
}

Start-Sleep -Milliseconds 450
$workDir = Split-Path -Parent $TargetExe
Write-Log "Relaunching $TargetExe"
try {
  $p = Start-Process -FilePath $TargetExe -WorkingDirectory $workDir -PassThru
  Write-Log ("Relaunched PID=" + $p.Id + " SessionId=" + $p.SessionId)
} catch {
  Write-Log ("Relaunch failed: " + $_.Exception.Message)
  throw
}
Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue
`;
      fs.writeFileSync(scriptPath, psScript, 'utf8');

      const writable = isDirectoryWritable(path.dirname(targetExe));
      const escapedScript = scriptPath.replace(/'/g, "''");
      const escapedTarget = targetExe.replace(/'/g, "''");
      const escapedNew = filePath.replace(/'/g, "''");
      const escapedLog = logPath.replace(/'/g, "''");
      const escapedDir = UPDATES_DIR.replace(/'/g, "''");

      if (writable) {
        // Launch via WMI Win32_Process.Create so the helper runs under WmiPrvSE outside Electron's Portable Job Object,
        // inside the user's interactive desktop session, without holding handles inside %TEMP% extraction dir.
        const innerPsCmd = `powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${scriptPath}" -TargetExe "${targetExe}" -NewExe "${filePath}" -ParentPid ${process.pid} -LogPath "${logPath}"`;
        const wmiLauncher = `
$ErrorActionPreference = 'Stop'
$startup = New-CimInstance -ClassName Win32_ProcessStartup -Property @{ ShowWindow = [uint16]0 } -ClientOnly
$cmd = '${innerPsCmd.replace(/'/g, "''")}'
$res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd; CurrentDirectory = '${escapedDir}'; ProcessStartupInformation = $startup }
if ($res.ReturnValue -ne 0) { throw "WMI Create failed: $($res.ReturnValue)" }
`;
        const encodedWmi = Buffer.from(wmiLauncher, 'utf16le').toString('base64');
        try {
          await execFilePromise('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encodedWmi], {
            cwd: UPDATES_DIR,
            windowsHide: true,
            timeout: 8000
          });
        } catch {
          const child = spawn(
            'powershell.exe',
            ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-TargetExe', targetExe, '-NewExe', filePath, '-ParentPid', String(process.pid), '-LogPath', logPath],
            { detached: true, windowsHide: true, cwd: UPDATES_DIR, stdio: 'ignore' }
          );
          child.unref();
        }
      } else {
        const psCmd = `Start-Process -FilePath 'powershell.exe' -WorkingDirectory '${escapedDir}' -ArgumentList '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${escapedScript}" -TargetExe "${escapedTarget}" -NewExe "${escapedNew}" -ParentPid ${process.pid} -LogPath "${escapedLog}"' -Verb RunAs -WindowStyle Hidden`;
        const encoded = Buffer.from(psCmd, 'utf16le').toString('base64');
        await execFilePromise('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
          cwd: UPDATES_DIR,
          windowsHide: true,
          timeout: 15000
        });
      }

      setTimeout(() => {
        try { app.quit(); } catch {}
        setTimeout(() => app.exit(0), 250);
      }, 250);

      return { success: true, mode: 'portable' };
    } catch (err) {
      console.error('Failed to stage portable update:', err);
      return { success: false, error: err.message };
    }
  }

  // Mode 2: Standard Setup Installer Update
  try {
    const psCmd = `Start-Process -FilePath '${filePath.replace(/'/g, "''")}' -Verb RunAs`;
    const encoded = Buffer.from(psCmd, 'utf16le').toString('base64');

    exec(`powershell.exe -NoProfile -WindowStyle Hidden -EncodedCommand ${encoded}`, (err) => {
      if (err) {
        console.warn('Installer failed or was cancelled by user:', err.message);
      }
    });

    setTimeout(() => {
      app.exit(0);
    }, 900);

    return { success: true, mode: 'setup' };
  } catch (err) {
    console.error('Failed to launch installer:', err);
    return { success: false, error: err.message };
  }
}
