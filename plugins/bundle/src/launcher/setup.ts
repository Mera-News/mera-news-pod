// Setup for the one-command install: stops a running Mera News, writes the fixed launchers, points
// `current` at the new version, picks the store port once and adds the icon people start it from.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { appPaths, controlRequest, pointCurrent, readRun } from '../../../web/src/app-home';

export interface SetupOptions {
  appHome: string;
  /** versions/<v>, already in place. */
  versionDir: string;
  platform: NodeJS.Platform;
  home: string;
  icon: boolean;
  /** Also put the app on the Desktop (macOS): the person answered the installer's question. */
  desktopIcon?: boolean;
}

/** Quotes a value for sh. */
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Writes beside the file, then renames over it: a shell still reading the old launcher keeps it. */
function writeAtomic(file: string, text: string, mode = 0o644): void {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, { mode });
  fs.chmodSync(tmp, mode);
  fs.renameSync(tmp, file);
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

async function stopRunning(appHome: string): Promise<void> {
  const run = readRun(appHome);
  if (!run) return;
  try {
    await controlRequest(appHome, 'POST', '/stop');
  } catch {
    // No launcher answers at that pid (a stale run.json whose pid was reused): nothing to stop.
    return;
  }
  // The launcher gives the pod 30 s and the store 10 s before it kills them.
  const until = Date.now() + 60_000;
  while (alive(run.pid)) {
    if (Date.now() > until) throw new Error('Mera News is still running. Quit it, then run the install again.');
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Exit 75 runs again; a failure while an update is on trial puts the previous version back once. */
function posixLauncher(appHome: string): string {
  return `#!/bin/sh
# Starts Mera News. This file never changes on update: updates move the current link.
APP=${shq(appHome)}
while :; do
  code=0
  "$APP/current/node/bin/node" "$APP/current/server/server.cjs" "$@" || code=$?
  [ "$code" -eq 75 ] && continue
  if [ "$code" -ne 0 ] && [ -f "$APP/pending-update" ] && [ -f "$APP/previous" ]; then
    prev=$(cat "$APP/previous")
    if [ -n "$prev" ] && [ -d "$APP/versions/$prev" ]; then
      ln -sfn "$APP/versions/$prev" "$APP/current"
      rm -f "$APP/pending-update"
      continue
    fi
  fi
  exit "$code"
done
`;
}

function cmdLauncher(): string {
  return [
    '@echo off',
    'rem Starts Mera News. This file never changes on update: updates move the current link.',
    'setlocal',
    'set "APP=%~dp0"',
    'set "APP=%APP:~0,-1%"',
    ':run',
    '"%APP%\\current\\node\\node.exe" "%APP%\\current\\server\\server.cjs" %*',
    'set "CODE=%ERRORLEVEL%"',
    'if "%CODE%"=="75" goto run',
    'if "%CODE%"=="0" exit /b 0',
    'if not exist "%APP%\\pending-update" exit /b %CODE%',
    'if not exist "%APP%\\previous" exit /b %CODE%',
    'set "PREV="',
    'set /p PREV=<"%APP%\\previous"',
    'if not defined PREV exit /b %CODE%',
    'if not exist "%APP%\\versions\\%PREV%\\" exit /b %CODE%',
    'rmdir "%APP%\\current"',
    'mklink /J "%APP%\\current" "%APP%\\versions\\%PREV%" >nul',
    'del "%APP%\\pending-update"',
    'goto run',
    '',
  ].join('\r\n');
}

function vbsLauncher(): string {
  return [
    "' shortcut: VBScript launcher until a signed launcher exe exists; revisit when Windows disables VBScript by default.",
    "' Runs mera-news.cmd with no window and does not wait for it.",
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'cmd = """" & fso.GetParentFolderName(WScript.ScriptFullName) & "\\mera-news.cmd"""',
    'For Each a In WScript.Arguments',
    '  cmd = cmd & " """ & Replace(a, """", """""") & """"',
    'Next',
    'CreateObject("WScript.Shell").Run "cmd.exe /d /s /c """ & cmd & """", 0, False',
    '',
  ].join('\r\n');
}

function writeLaunchers(appHome: string, platform: NodeJS.Platform): void {
  const paths = appPaths(appHome, platform);
  if (platform === 'win32') {
    writeAtomic(paths.launcher, cmdLauncher());
    writeAtomic(paths.hidden, vbsLauncher());
  } else writeAtomic(paths.launcher, posixLauncher(appHome), 0o755);
}

async function ensureLauncherFile(appHome: string, platform: NodeJS.Platform): Promise<void> {
  const file = appPaths(appHome, platform).launcherFile;
  if (fs.existsSync(file)) return;
  fs.writeFileSync(file, `${JSON.stringify({ storePort: await freePort() }, null, 2)}\n`, { flag: 'wx' });
}

function macApp(home: string): string {
  return path.join(home, 'Applications', 'Mera News.app');
}

function macDesktopLink(home: string): string {
  return path.join(home, 'Desktop', 'Mera News');
}

function startMenuLink(home: string): string {
  const roaming = process.env.APPDATA || path.win32.join(home, 'AppData', 'Roaming');
  return path.win32.join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Mera News.lnk');
}

function desktopFile(home: string): string {
  return path.join(home, '.local', 'share', 'applications', 'mera-news.desktop');
}

const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>news.mera.app</string>
  <key>CFBundleName</key><string>Mera News</string>
  <key>CFBundleDisplayName</key><string>Mera News</string>
  <key>CFBundleExecutable</key><string>Mera News</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
`;

/** icon.icns from icon.png. Without it the app shows the system's plain icon, so a failure is not fatal. */
function buildIcns(png: string, icns: string): void {
  const set = `${icns.slice(0, -'.icns'.length)}.iconset`;
  try {
    fs.mkdirSync(set, { recursive: true });
    for (const size of [16, 32, 128, 256, 512]) {
      for (const scale of [1, 2]) {
        const px = String(size * scale);
        const name = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`;
        execFileSync('sips', ['-z', px, px, png, '--out', path.join(set, name)], { stdio: 'ignore' });
      }
    }
    execFileSync('iconutil', ['-c', 'icns', set, '-o', icns], { stdio: 'ignore' });
  } catch {
    process.stderr.write('The Mera News icon could not be made; the app keeps a plain icon.\n');
  } finally {
    fs.rmSync(set, { recursive: true, force: true });
  }
}

/** Escapes a .desktop Exec argument: quoted-argument rules, then the string-value backslash rule. */
const desktopArg = (s: string) => `"${s.replace(/[\\"`$]/g, '\\$&').replace(/%/g, '%%').replace(/\\/g, '\\\\')}"`;

/** PowerShell with the script as -EncodedCommand, so no quoting passes through the command line. */
function powershell(script: string): void {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { stdio: 'ignore' });
}
const psq = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** Exits 0 when the launcher is gone (its folder was moved or deleted), or launchd would try again every ten seconds. */
const macExecutable = (launcher: string) => `#!/bin/sh
if [ ! -x ${shq(launcher)} ]; then
  [ $# -gt 0 ] || osascript -e 'display alert "Mera News cannot find its folder" message "Put the Mera News folder back where it was, or run the install command again."'
  exit 0
fi
exec ${shq(launcher)} "\${@:-open}"
`;

function addIcon(appHome: string, versionDir: string, platform: NodeJS.Platform, home: string): void {
  if (platform === 'darwin') {
    const app = macApp(home);
    fs.rmSync(app, { recursive: true, force: true });
    const contents = path.join(app, 'Contents');
    fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
    fs.mkdirSync(path.join(contents, 'Resources'), { recursive: true });
    fs.writeFileSync(path.join(contents, 'Info.plist'), PLIST);
    const exe = path.join(contents, 'MacOS', 'Mera News');
    fs.writeFileSync(exe, macExecutable(appPaths(appHome, platform).launcher), { mode: 0o755 });
    fs.chmodSync(exe, 0o755);
    const png = path.join(versionDir, 'icon.png');
    if (fs.existsSync(png)) buildIcns(png, path.join(contents, 'Resources', 'icon.icns'));
    return;
  }
  if (platform === 'win32') {
    const lnk = startMenuLink(home);
    const w = path.win32;
    const wscript = w.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
    powershell(
      [
        `New-Item -ItemType Directory -Force -Path ${psq(w.dirname(lnk))} | Out-Null`,
        `$s = (New-Object -ComObject WScript.Shell).CreateShortcut(${psq(lnk)})`,
        `$s.TargetPath = ${psq(wscript)}`,
        `$s.Arguments = ${psq(`"${appPaths(appHome, platform).hidden}" open`)}`,
        `$s.WorkingDirectory = ${psq(appHome)}`,
        `$s.IconLocation = ${psq(`${w.join(appHome, 'current', 'icon.ico')},0`)}`,
        `$s.Description = 'Mera News'`,
        '$s.Save()',
      ].join('\n'),
    );
    return;
  }
  const file = desktopFile(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeAtomic(
    file,
    [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Mera News',
      `Exec=${desktopArg(appPaths(appHome, platform).launcher)} open`,
      `Icon=${path.posix.join(appHome, 'current', 'icon.png')}`,
      'Terminal=false',
      'Categories=Network;News;',
      '',
    ].join('\n'),
  );
}

/** A link to the app, never over something already there. */
function addDesktopIcon(home: string): void {
  try {
    fs.symlinkSync(macApp(home), macDesktopLink(home));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') process.stderr.write('The Mera News icon could not be put on the Desktop. Mera News is in the Applications folder in your home folder.\n');
  }
}

export async function setup({ appHome, versionDir, platform, home, icon, desktopIcon }: SetupOptions): Promise<void> {
  await stopRunning(appHome);
  fs.mkdirSync(appHome, { recursive: true });
  writeLaunchers(appHome, platform);
  pointCurrent(appHome, versionDir, platform);
  await ensureLauncherFile(appHome, platform);
  if (icon) addIcon(appHome, versionDir, platform, home);
  if (icon && desktopIcon && platform === 'darwin') addDesktopIcon(home);
}

export function removeIcon({ platform, home }: { appHome: string; platform: NodeJS.Platform; home: string }): void {
  if (platform === 'darwin') {
    try {
      if (fs.readlinkSync(macDesktopLink(home)) === macApp(home)) fs.rmSync(macDesktopLink(home));
    } catch {
      // No icon of ours on the Desktop, or macOS keeps this process out of it.
    }
    fs.rmSync(macApp(home), { recursive: true, force: true });
  } else if (platform === 'win32') fs.rmSync(startMenuLink(home), { force: true });
  else fs.rmSync(desktopFile(home), { force: true });
}
