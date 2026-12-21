import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, Notification, protocol, screen, session, shell, Tray, type MenuItemConstructorOptions, type Rectangle } from 'electron';
import { type Envelope, EVENT_NAMES, MAIN_METHODS, type MainApi, type Settings, WORKER_METHODS, type WindowFrame, type WindowState, type WireError, type WorkerEvents, type WorkspaceInfo } from '../shared/api';
import { cleanStyleSet, exportPage, parseDoc, parseStyleSetsYaml, renderHtml } from '@cave-notes/core-export';
import { cleanDictionary, cleanNoteTypes, portableSettings, SettingsStore } from './settings';
import { ignoredWorkspaces, scanForWorkspaces, scanRoots } from './scan';
import { STARTER, findIgnoreFiles, readGlobalIgnore, suggestIgnoreFolders, removeIgnoreFile, writeIgnoreFile } from './ignoreFiles';
import { noLongerWorkspaces, promoteFolder, removeWorkspace, workspaceStatus } from './workspaces';
import { CONFIG_NOTES, isConfigRoot } from '@cave-notes/service/config-folder';
import { WorkerClient } from './worker-client';
import { integrate, removeIntegration } from './appimage-integration';
import { appConfigFolder } from '@cave-notes/service/app-config';
import { syncBuiltins } from '@cave-notes/service/builtins';
import { UpdateManager } from './update-manager';
import { canRestoreTrash, restoreFromTrash } from './trash';
import { listPrevious, variantOf } from './updater';
import { clearPending, readPending, readPreviousIndex, readSkipVersion, restorePrevious, runSelfTest, SELF_TEST_OK, stateDirOf, writePending, writePreviousIndex, writeSkipVersion } from './failsafe';
import { readConfigSync } from '@cave-notes/core-index/config';
import { Approvals, cleanEnv, confineCwd, runCommand, type ShellRequest } from './automation-shell';
import { ScriptTrust, runScript as runScriptBlock } from './script-runner';
import { workspaceRefusal } from './workspace-guard';
import { FRAME_SCHEME, type FrameRequest, FrameStore, subframeNavigationAllowed } from './frames';
import { PermissionCenter, pluginFolderOf, type Answer } from './permission-center';
import { htmlScriptKey, type Prompt } from './permissions';
import { currentPolicy, findPkexec, readPolicy, writePolicy } from './policy';
import { PDFDocument } from 'pdf-lib';
import { sandboxEnv, sandboxProgram, sandboxed } from './sandbox';
import { BUILTIN_STYLES, stringifyStyleSets, unwrapStyleYaml } from '@cave-notes/core-export';
import { readPluginSources } from './pluginSource';
import { zipFolder } from './zip';
import { listLogSources, readLogSource, type AutomationLogRef } from './logs';
import { refOf, resolveRef, runShow, type ScreenRef, type Show } from './present';
import { configureLog, isLevel, log, logFile, logLevel, rotateLog, setLogLevel, watchEventLoop, type Level } from '../shared/log';

// ---------------------------------------------------------------- start-up flags
/** `--self-test`: an updater is trying this file before it replaces the one in use (see failsafe.ts). It uses a throw-away data folder and touches nothing of the person's. */
const SELF_TEST = process.argv.includes('--self-test');
if (SELF_TEST) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'cave-notes-selftest-')));
/**
 * `--present-show=FILE`: this process only shows a presentation (FILE says what and where) and quits when it ends. The app
 * starts it, under X11, when the slides must go on another screen and the app is a Wayland client (see startPresentation).
 * It keeps its own throw-away data folder, so it neither takes the app's single-instance lock nor touches its settings.
 */
const PRESENT_FILE = process.argv.find((a) => a.startsWith('--present-show='))?.slice('--present-show='.length) ?? null;
const REAL_USER_DATA = app.getPath('userData');
// beside FILE, in the folder the app made for this show and removes when the process has ended (Chromium writes to it to the last)
if (PRESENT_FILE) app.setPath('userData', fs.mkdirSync(path.join(path.dirname(PRESENT_FILE), 'data'), { recursive: true }) ?? path.join(path.dirname(PRESENT_FILE), 'data'));
/** `--safe-mode`: start without custom CSS and without automations, to get at the settings that stop the app from working. */
const SAFE_MODE = process.argv.includes('--safe-mode');
const STATE_DIR = stateDirOf();

// ---------------------------------------------------------------- logging
// One file for the whole app (main, workers, and the windows' console errors): <userData>/logs/cave-notes.log.
// Level: CAVE_LOG=debug|trace in the environment, or Help > Verbose Logging (remembered by a marker file).
const LOG_DIR = path.join(REAL_USER_DATA, 'logs');
const VERBOSE_MARK = path.join(LOG_DIR, 'verbose');
configureLog({
  file: path.join(LOG_DIR, 'cave-notes.log'),
  level: isLevel(process.env.CAVE_LOG) ? process.env.CAVE_LOG : fs.existsSync(VERBOSE_MARK) ? 'debug' : 'info',
  tag: PRESENT_FILE ? 'show' : 'main',
  mirror: true,
});
if (!PRESENT_FILE) rotateLog();
process.on('uncaughtException', (e) => log.error('uncaught exception in main', e));
process.on('unhandledRejection', (e) => log.error('unhandled rejection in main', e));


const THEMES = {
  dark: { bg: '#242424', header: '#303030', symbols: '#ffffff' },
  light: { bg: '#fafafa', header: '#ebebeb', symbols: '#2e3436' },
} as const;
const HEADER_HEIGHT = 47;
/** The window buttons stop one pixel short of the header's bottom border, so the line runs under them too. */
const OVERLAY_HEIGHT = HEADER_HEIGHT - 1;

app.setName('Cave Notes');
protocol.registerSchemesAsPrivileged([
  { scheme: 'cave-asset', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  // the sealed frames of ```html blocks (see frames.ts): an address of their own, never trusted with anything
  { scheme: FRAME_SCHEME, privileges: { standard: true, secure: true } },
]);

/** One open window: its tabs, and whether it may close without asking its page to save first. */
interface WinInfo {
  win: BrowserWindow;
  state: WindowState;
  /** the last state of this window that still had tabs (a closing window may empty its own list first) */
  lastState?: WindowState;
  allowClose: boolean;
  /** colour of the title bar (#rrggbb), null for the theme's own */
  header: string | null;
  /** its size, place and whether it is maximized or full screen, kept for the next start */
  frame?: WindowFrame;
}

/** What is kept of a window for the next start: its tabs, and its own size and state. */
const keptOf = (i: WinInfo): WindowState => ({ tabs: i.state.tabs, activeTab: i.state.activeTab, ...(i.frame ? { frame: i.frame } : {}) });
const wins = new Map<number, WinInfo>();
/** A window closed this shortly before the app itself closes still belongs to the session that is ending. */
const RECENTLY_CLOSED_MS = 30_000;
const recentlyClosed: Array<{ state: WindowState; at: number }> = [];
let settings: SettingsStore;
let quitting = false;

/**
 * A workspace open in at least one window. All windows share one worker per workspace; the worker stays
 * until the last window that has the workspace open lets go of it.
 */
interface Attached {
  id: string;
  root: string;
  /** the folder files may be read from: the root itself, or the folder of a single Markdown file opened on its own (then `root` is the file) */
  scope: string;
  /** set for a single file: its name */
  file: string | null;
  /** a workspace's own `.cave-notes` folder, opened to edit its settings files and templates (a lightweight workspace) */
  config: boolean;
  /** the bundled documentation, opened read only (a lightweight workspace like `config`, which it also sets) */
  docs: boolean;
  windows: Set<number>;
  opened: Promise<WorkspaceInfo> | null;
  lastStatus: { state: 'indexing' | 'ready'; pages: number; files?: number; percent?: number; phase?: string } | null;
  /** what the workspace's automations told us: whether it has any, and whether some depend on the clock */
  automation: { active: boolean; timed: boolean } | null;
}
const attached = new Map<string, Attached>();
const rootById = new Map<string, string>();
const workers = new Map<string, WorkerClient>();
let nextId = 1;

const wireError = (e: unknown): WireError => {
  const err = e as { message?: string; code?: string; name?: string };
  return { message: err?.message ?? String(e), ...(err?.code ? { code: err.code } : {}), ...(err?.name ? { name: err.name } : {}) };
};

const sendTo = (w: BrowserWindow | null | undefined, name: string, payload?: unknown, root?: string): void => {
  if (w && !w.isDestroyed()) w.webContents.send('cave:event', name, payload, root);
};
/** To the window the person is using (menu commands go there). */
const focusedInfo = (): WinInfo | null => {
  const f = BrowserWindow.getFocusedWindow();
  const fi = f ? wins.get(f.id) : undefined;
  return fi ?? [...wins.values()].at(-1) ?? null;
};
const sendFocused = (name: string, payload?: unknown): void => sendTo(focusedInfo()?.win, name, payload);
/** To every window that has this workspace open. */
const sendToRoot = (root: string, name: string, payload?: unknown): void => {
  for (const id of attached.get(root)?.windows ?? []) sendTo(wins.get(id)?.win, name, payload, root);
};
const sendToOthers = (except: BrowserWindow | null, name: string, payload?: unknown): void => {
  for (const i of wins.values()) if (i.win !== except) sendTo(i.win, name, payload);
};

/** The open workspace that contains `abs`, if any. (Everything the renderer asks us to touch must be inside one.) */
const isFileSync = (abs: string): boolean => {
  try {
    return fs.statSync(abs).isFile();
  } catch {
    return false;
  }
};

/** Other places a link written in a page may mean: inside the page's own folder (`Foo.md` → `Foo/`), then at the top of the workspace. */
function alternativeAssets(root: string, from: string | null, href: string | null): string[] {
  if (!from || !href || /^[a-z][a-z0-9+.-]*:/i.test(href)) return [];
  const rel = href.startsWith('/') ? href.slice(1) : decodeURIComponent(href);
  const folder = from.replace(/\.[^./]+$/, '');
  const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
  const out = [path.resolve(root, folder, rel), path.resolve(root, rel)];
  // a link that already names the folder (`Foo/pic.jpg`) read from inside it (`Foo/Foo/pic.jpg`): take the repeat out
  const leaf = folder.split('/').pop() ?? '';
  const parts = rel.split('/');
  if (leaf && parts[0] === leaf) out.push(path.resolve(root, dir, rel.split('/').slice(1).join('/')));
  return out;
}

/** The file a `cave-asset://` address stands for, only if it lies inside the workspace the address names. */
function assetFileOf(address: string): string | null {
  const refused = (why: string): null => {
    // said once per address, so that a page of broken pictures does not fill the log
    if (!assetRefusals.has(address)) {
      if (assetRefusals.size > 500) assetRefusals.clear();
      assetRefusals.add(address);
      log.warn(`picture refused (${why}): ${address}`);
    }
    return null;
  };
  try {
    const url = new URL(address);
    const root = rootById.get(url.hostname);
    if (!root) return refused(`no open workspace has the id “${url.hostname}”: it was closed and opened again, or the window still has an old address`);
    const rel = decodeURIComponent(url.pathname.replace(/^\//, ''));
    let abs = path.resolve(root, rel);
    // inside the workspace the address names (not "the first open workspace that contains it": with workspaces inside
    // workspaces, an outer one would claim the file and the image would be refused)
    const scope = attached.get(root)?.scope ?? root;
    const inside = (a: string): boolean => {
      const r = path.relative(scope, a);
      return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
    };
    if (!inside(abs)) return refused(`outside the workspace ${scope}`);
    if (!isFileSync(abs)) {
      // The link is relative to the page's folder, not to the folder the page stands in (or the other way round): try the
      // other readings of it before giving up.
      const found = alternativeAssets(root, url.searchParams.get('from'), url.searchParams.get('href')).find((a) => inside(a) && isFileSync(a));
      if (found) abs = found;
      else {
        const who = url.searchParams.get('from') ? ` (written as “${url.searchParams.get('href')}” in the page “${url.searchParams.get('from')}”)` : '';
        return refused(`no such file: ${abs}${who}`);
      }
    }
    return abs;
  } catch (e) {
    return refused(`unreadable address: ${(e as Error).message}`);
  }
}

const assetRefusals = new Set<string>();

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.avif': 'image/avif' };

/** Put the pictures of a presentation inside its HTML, so that the file stands alone. */
function inlineAssets(html: string): string {
  return html.replace(/cave-asset:\/\/[^"'()\s<>]+/g, (m) => {
    const abs = assetFileOf(m.replace(/&amp;/g, '&'));
    const mime = abs ? MIME[path.extname(abs).toLowerCase()] : undefined;
    return abs && mime ? `data:${mime};base64,${fs.readFileSync(abs).toString('base64')}` : m;
  });
}

/** The presentation that is running (at most one): a new one, or the app quitting, ends it. */
let currentShow: Show | null = null;

/** Is the app a Wayland client (where windows cannot be placed by their position)? Started with `--ozone-platform=x11` it is not. */
function onWayland(): boolean {
  if (process.platform !== 'linux') return false;
  const forced = app.commandLine.getSwitchValue('ozone-platform');
  if (forced) return forced === 'wayland';
  return process.env.XDG_SESSION_TYPE === 'wayland' || !!process.env.WAYLAND_DISPLAY;
}

/** What the X11 presentation process is told: the slides and the screens, said so that it can find them (ScreenRef). */
interface ShowFile {
  html: string;
  presenterHtml: string | null;
  audience: ScreenRef;
  presenter: ScreenRef;
}

/**
 * Show the slides full screen on their screen, and the presenter's window (if asked) on its own, until the show ends.
 *
 * A Wayland program cannot say which screen its windows go on: a new window opens where the compositor puts it (the
 * screen with the app), and full screen is on the window's own screen. (Chromium's full screen on a chosen screen is
 * not done by Electron there: it showed on the app's screen, and its answer never came.) So when a window must go on
 * another screen, the show runs in a process of its own under X11 (XWayland), where windows are placed by position as
 * on any X11 desktop. Without XWayland, or if that process fails, the show runs here, on the app's screen.
 */
async function startPresentation(req: { html: string; presenterHtml: string | null; screen: string; presenterScreen: string; appWindow: BrowserWindow | null }): Promise<void> {
  currentShow?.stop();
  currentShow = null;
  // the app's window follows the show (its presenter pane): which slide is shown, and when the show is over. Only the
  // newest show speaks: one that a new show replaced ends after the new one has started.
  const gen = ++showGen;
  const onSlide = (index: number): void => {
    if (gen === showGen) sendTo(req.appWindow, 'present:slide', { index });
  };
  try {
    await runPresentation(req, onSlide);
  } finally {
    if (gen === showGen) sendTo(req.appWindow, 'present:ended', undefined);
  }
}

/** The number of the newest show (see startPresentation). */
let showGen = 0;

async function runPresentation(req: { html: string; presenterHtml: string | null; screen: string; presenterScreen: string; appWindow: BrowserWindow | null }, onSlide: (index: number) => void): Promise<void> {
  const displays = screen.getAllDisplays();
  const appDisplay = req.appWindow ? screen.getDisplayMatching(req.appWindow.getBounds()) : screen.getPrimaryDisplay();
  const byId = (id: string): Electron.Display | undefined => displays.find((d) => String(d.id) === id);
  // the audience: the chosen screen, else a screen other than the one with the app, else that one
  const audience = byId(req.screen) ?? displays.find((d) => d.id !== appDisplay.id) ?? appDisplay;
  // the presenter: the chosen screen, else the one with the app (when that is not the audience's), else the audience's
  const presenter = (req.presenterHtml ? byId(req.presenterScreen) : undefined) ?? (appDisplay.id !== audience.id ? appDisplay : audience);
  const html = inlineAssets(req.html);
  const presenterHtml = req.presenterHtml ? inlineAssets(req.presenterHtml) : null;
  const elsewhere = audience.id !== appDisplay.id || (!!presenterHtml && presenter.id !== appDisplay.id);
  if (onWayland() && displays.length > 1 && elsewhere) {
    const file: ShowFile = { html, presenterHtml, audience: refOf(audience, displays), presenter: refOf(presenter, displays) };
    if (await showInX11Process(file, onSlide)) return;
    log.warn('main', 'the presentation is shown on the app’s screen: the X11 presentation process did not start');
  }
  const show = runShow({ html, presenterHtml, audience, presenter, onSlide });
  currentShow = show;
  await show.done;
  if (currentShow === show) currentShow = null;
}

/**
 * Run the show in a process of its own under X11 (see startPresentation). True once it has run (when it ends); false if
 * it did not get its windows up, in which case it is stopped and the caller shows the presentation itself.
 */
async function showInX11Process(file: ShowFile, onSlide: (index: number) => void): Promise<boolean> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cave-present-'));
  const json = path.join(dir, 'show.json');
  await fs.promises.writeFile(json, JSON.stringify(file));
  const args = [
    ...(process.defaultApp ? [app.getAppPath()] : []),
    `--present-show=${json}`,
    '--ozone-platform=x11',
    ...(app.commandLine.hasSwitch('no-sandbox') || process.argv.includes('--no-sandbox') ? ['--no-sandbox'] : []),
  ];
  const env = { ...process.env, ELECTRON_OZONE_PLATFORM_HINT: 'x11' };
  return new Promise<boolean>((resolve) => {
    let shown = false;
    let settled = false;
    const settle = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const child = spawn(process.execPath, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    const stop = (): void => {
      if (child.exitCode === null) child.kill();
    };
    const done = new Promise<void>((r) => child.once('exit', () => r()));
    // the app's presenter pane drives the show through the process's input: one `go N` line a slide
    const go = (n: number): void => {
      if (child.exitCode === null && child.stdin?.writable) child.stdin.write(`go ${Math.trunc(n)}\n`);
    };
    child.stdin?.on('error', () => undefined);
    const show: Show = { done, stop, go };
    currentShow = show;
    // windows up in time, or this way has failed
    const timer = setTimeout(() => {
      if (!shown) {
        log.warn('main', 'the X11 presentation process did not show its windows within 15 s');
        stop();
        settle(false);
      }
    }, 15000);
    // what the process says, a line at a time: CN-SHOWN when its windows are up, CN-SLIDE N when the slide changes
    let out = '';
    child.stdout?.on('data', (b: Buffer) => {
      out += b.toString();
      let nl: number;
      while ((nl = out.indexOf('\n')) >= 0) {
        const line = out.slice(0, nl).trim();
        out = out.slice(nl + 1);
        if (line === 'CN-SHOWN' && !shown) {
          shown = true;
          clearTimeout(timer);
        }
        const m = /^CN-SLIDE (\d+)$/.exec(line);
        if (m) onSlide(Number(m[1]));
      }
    });
    child.stderr?.on('data', (b: Buffer) => {
      const t = b.toString().trim();
      if (t) log.debug('main', `presentation process: ${t.slice(0, 500)}`);
    });
    child.once('error', (e) => {
      log.warn('main', `could not start the X11 presentation process: ${e.message}`);
      settle(false);
    });
    child.once('exit', (code) => {
      if (currentShow === show) currentShow = null;
      void fs.promises.rm(dir, { recursive: true, force: true });
      if (!shown) log.warn('main', `the X11 presentation process ended before showing anything (exit ${code})`);
      settle(shown);
    });
  });
}

/** In the presentation process (`--present-show=FILE`): show what FILE says, on the screens it names, and quit at the end. */
async function runPresentationProcess(file: string): Promise<void> {
  try {
    const req = JSON.parse(await fs.promises.readFile(file, 'utf8')) as ShowFile;
    const displays = screen.getAllDisplays();
    const audience = resolveRef(req.audience, displays) ?? screen.getPrimaryDisplay();
    const presenter = resolveRef(req.presenter, displays) ?? audience;
    log.info('show', `presenting on ${audience.label || audience.id} (${audience.bounds.width}×${audience.bounds.height} at ${audience.bounds.x},${audience.bounds.y}) of ${displays.length} screen(s) under X11${req.presenterHtml ? `; presenter's view on ${presenter.label || presenter.id}` : ''}`);
    const show = runShow({
      html: req.html,
      presenterHtml: req.presenterHtml,
      audience,
      presenter,
      onShown: () => process.stdout.write('CN-SHOWN\n'),
      onSlide: (n) => process.stdout.write(`CN-SLIDE ${n}\n`),
    });
    // the app tells this process which slide to show (its presenter pane): `go N`, a line each
    let input = '';
    process.stdin.on('data', (b: Buffer) => {
      input += b.toString();
      let nl: number;
      while ((nl = input.indexOf('\n')) >= 0) {
        const m = /^go (\d+)$/.exec(input.slice(0, nl).trim());
        input = input.slice(nl + 1);
        if (m) show.go(Number(m[1]));
      }
    });
    process.stdin.on('error', () => undefined);
    await show.done;
  } catch (e) {
    log.warn('show', `presentation process: ${String(e)}`);
  } finally {
    app.exit(0);
  }
}

/** Is the file in the built-in documentation (which is read only: nothing in it is trashed or put back)? */
function inDocs(abs: string): boolean {
  const root = workspaceOf(abs);
  return !!root && !!attached.get(root)?.docs;
}

function workspaceOf(abs: string): string | null {
  for (const [root, a] of attached) {
    const rel = path.relative(a.scope, abs);
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return root;
  }
  return null;
}

/** Does the name end with one of the extensions the app treats as notes (see the preferences)? */
function isNotePath(p: string): boolean {
  const low = p.toLowerCase();
  return settings.get().noteExts.some((e) => low.endsWith(e));
}

/** A notes file (not a folder) that exists. Such a path is opened on its own, in a tab of its own. */
function isMarkdownFile(p: string): boolean {
  try {
    return isNotePath(p) && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * Where the files that belong to one computer are kept (search index, view state, history, undo journals): with the app's own
 * data, never inside the workspace, so they work with any sync tool and nothing has to be excluded.
 */
/** The documentation is plain Markdown pages. */
const DOCS_NOTES = { exts: ['.md'], create: '.md' };
/** Where the bundled documentation is: beside the app's resources once packaged, the repository's docs folder when developing. */
const docsRoot = (): string => path.resolve(app.isPackaged ? path.join(process.resourcesPath, 'docs') : path.join(app.getAppPath(), '..', '..', 'docs'));
const isDocsRoot = (root: string): boolean => path.resolve(root) === docsRoot();

const dataDirFor = (root: string): string => path.join(app.getPath('userData'), 'workspaces', crypto.createHash('sha1').update(root).digest('hex').slice(0, 16));

/** Where workspaces publish the settings they offer to all workspaces, and where this computer's answers are kept. */
const fontsRoot = (): string => path.join(__dirname, 'fonts');
const WINDOW_ICON = path.join(__dirname, 'icons', '256.png');
const WEIGHT_OF = (f: string): number => (/Bold|RB|RBI/.test(f) ? 700 : 400);
const ITALIC_OF = (f: string): boolean => /Italic|RI|RBI/.test(f);
function listBundledFonts(): { url: string; families: Array<{ family: string; files: Array<{ file: string; weight: number; italic: boolean }> }> } {
  const root = fontsRoot();
  const families = fs.existsSync(root)
    ? fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => ({
        family: d.name,
        files: fs.readdirSync(path.join(root, d.name)).filter((f) => /\.ttf$/i.test(f)).map((f) => ({ file: `${d.name}/${f}`, weight: WEIGHT_OF(f), italic: ITALIC_OF(f) })),
      }))
    : [];
  return { url: `${pathToFileURL(root).href}/`, families };
}
/** @font-face rules for the bundled fonts, so an export looks right on a computer that does not have them installed. */
function fontFaceCss(): string {
  const { url, families } = listBundledFonts();
  return families.flatMap((f) => f.files.map((x) => `@font-face{font-family:'${f.family}';font-weight:${x.weight};font-style:${x.italic ? 'italic' : 'normal'};src:url('${url}${x.file.split('/').map(encodeURIComponent).join('/')}')}`)).join('\n');
}
async function copyFonts(dest: string): Promise<void> {
  await fs.promises.mkdir(dest, { recursive: true });
  for (const fam of listBundledFonts().families) {
    for (const f of fam.files) await fs.promises.copyFile(path.join(fontsRoot(), f.file), path.join(dest, path.basename(f.file)));
    const lic = path.join(fontsRoot(), fam.family, 'OFL.txt');
    if (fs.existsSync(lic)) await fs.promises.copyFile(lic, path.join(dest, `${fam.family.replace(/ /g, '-')}-OFL.txt`));
  }
}
const globalDir = (): string => path.join(app.getPath('userData'), 'global-settings');
/** The app's own settings folder (its plugins and templates), and the folder of defaults that ships inside the app. */
const appConfigDir = (): string => appConfigFolder(app.getPath('userData'));

/**
 * The export styles of every workspace live in the app's own folder, in `styles/` like a workspace's. The default styles are
 * written there the first time, so they can be edited like any other. (Before, styles were in `export-styles.yaml` of the
 * app data folder: it is moved here the first time.)
 */
const globalStylesFile = (): string => {
  const dir = path.join(appConfigDir(), 'styles');
  const file = path.join(dir, 'export-styles.yaml');
  const old = path.join(app.getPath('userData'), 'export-styles.yaml');
  const seeded = path.join(dir, '.defaults-seeded');
  try {
    if (!fs.existsSync(file) && fs.existsSync(old)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(old, file);
      fs.rmSync(old, { force: true });
    }
    if (!fs.existsSync(file) && !fs.existsSync(seeded)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, `# The export styles of every workspace. The styles that come with Cave Notes are here so you can change them; delete one and the built-in version is used again.\n# A workspace's own style with the same name wins over the one here.\n${stringifyStyleSets(BUILTIN_STYLES)}`);
      fs.writeFileSync(seeded, 'The default export styles were written to export-styles.yaml once; this file keeps them from coming back if you remove them.\n');
    }
  } catch (e) {
    log.warn(`the global export styles folder: ${(e as Error).message}`);
  }
  return file;
};

/**
 * The styles in the other YAML files of that folder, and in the plugins installed for the app (their `styles/` folders): all of
 * them in one text, each file written the same way (the styles themselves, whether the file had them under `export-style:` or not).
 */
const otherStyleFiles = (): string => {
  const main = globalStylesFile();
  const dir = path.dirname(main);
  const read = (file: string): string => {
    try {
      return unwrapStyleYaml(fs.readFileSync(file, 'utf8'));
    } catch {
      return '';
    }
  };
  const yaml = (d: string): string[] => {
    try {
      return fs.readdirSync(d).filter((n) => /\.ya?ml$/i.test(n) && !n.startsWith('.')).sort((a, b) => a.localeCompare(b));
    } catch {
      return [];
    }
  };
  const out: string[] = yaml(dir).filter((n) => path.join(dir, n) !== main).map((n) => read(path.join(dir, n)));
  const plugins = path.join(appConfigDir(), 'plugins');
  try {
    for (const p of fs.readdirSync(plugins).filter((n) => !n.startsWith('.')).sort((a, b) => a.localeCompare(b))) {
      // only an installed plugin (one with its record) is read
      if (!fs.existsSync(path.join(plugins, p, '.installed.json'))) continue;
      const sd = path.join(plugins, p, 'styles');
      for (const n of yaml(sd)) out.push(read(path.join(sd, n)));
    }
  } catch {
    /* no plugins folder */
  }
  return out.filter((t) => t.trim() !== '').join('\n');
};
const shippedDefaultsDir = (): string => (app.isPackaged ? path.join(process.resourcesPath, 'defaults') : path.join(app.getAppPath(), 'defaults'));

const noteTypesNow = (): { exts: string[]; create: string } => ({ exts: settings.get().noteExts, create: settings.get().noteCreate });

/** Make sure a workspace is in the list of workspaces the app knows about. */
function knownWorkspace(root: string): void {
  const s = settings.get();
  if (s.recent.includes(root) || s.found.includes(root)) return;
  settings.set({ found: [...s.found, root].sort((a, b) => a.localeCompare(b)) });
  sendToOthers(null, 'settings:changed', { found: settings.get().found });
}

/** Forget listed workspaces whose folder is still there but no longer holds a `.cave-notes` folder (removed elsewhere, then synced). */
async function pruneStaleWorkspaces(): Promise<void> {
  const s = settings.get();
  const gone = new Set(await noLongerWorkspaces([...new Set([...s.recent, ...s.found])].filter((r) => !attached.has(path.resolve(r)))));
  if (gone.size === 0) return;
  const now = settings.get();
  const patch = { recent: now.recent.filter((r) => !gone.has(r)), found: now.found.filter((r) => !gone.has(r)) };
  settings.set(patch);
  sendToOthers(null, 'settings:changed', patch);
  log.info(`forgot ${gone.size} workspace(s) whose .cave-notes folder is gone: ${[...gone].join(', ')}`);
}

let scanning: Promise<string[]> | null = null;
/** Look through the chosen folders for workspaces and remember what was found (one scan at a time). */
/** A `.caveignore` was written or removed from the settings: open workspaces look at what it hides again, and so does the search for workspaces. */
async function ignoreFilesChanged(): Promise<void> {
  for (const [root, a] of attached) {
    if (a.opened) await workerFor(root).call('reloadIgnore', []).catch(() => undefined);
  }
  await scanNow().catch(() => undefined);
}

function scanNow(): Promise<string[]> {
  scanning ??= (async () => {
    try {
      const s = settings.get();
      const found = await scanForWorkspaces(scanRoots(s.scanFolders), s.scanIgnore, () => false, readGlobalIgnore(appConfigDir()));
      settings.set({ found });
      sendToOthers(null, 'settings:changed', { found });
      await pruneStaleWorkspaces().catch(() => undefined);
      return settings.get().found;
    } finally {
      scanning = null;
    }
  })();
  return scanning;
}

function attach(rootArg: string, windowId: number): Attached {
  const root = path.resolve(rootArg);
  let a = attached.get(root);
  if (!a) {
    const isFile = isMarkdownFile(root);
    a = { id: `w${nextId++}`, root, scope: isFile ? path.dirname(root) : root, file: isFile ? path.basename(root) : null, config: !isFile && (isConfigRoot(root) || isDocsRoot(root)), docs: !isFile && isDocsRoot(root), windows: new Set(), opened: null, lastStatus: null, automation: null };
    attached.set(root, a);
    rootById.set(a.id, root);
  }
  a.windows.add(windowId);
  log.info(`attach ${root} window=${windowId} (now ${a.windows.size} window(s))${a.file ? ' single-file' : ''}${a.config && !a.docs ? ' config-folder' : ''}${a.docs ? ' documentation' : ''}`);
  return a;
}

/** A window lets go of a workspace; the last one to do so ends its worker. */
async function detach(rootArg: string, windowId: number): Promise<void> {
  const root = path.resolve(rootArg);
  const a = attached.get(root);
  if (!a) return;
  a.windows.delete(windowId);
  // Automations that depend on the clock keep the workspace (and its worker) running without a window, if the person allowed it.
  if (a.windows.size === 0 && windowId !== BACKGROUND && settings.get().automationBackground && a.automation?.timed && !quitting) {
    a.windows.add(BACKGROUND);
    log.info(`detach ${root} window=${windowId}: no window left, kept running in the background for its automations`);
    return;
  }
  log.info(`detach ${root} window=${windowId} (${a.windows.size} window(s) left${a.windows.size === 0 ? ', stopping its worker' : ''})`);
  if (a.windows.size > 0) return;
  attached.delete(root);
  rootById.delete(a.id);
  const w = workers.get(root);
  workers.delete(root);
  if (w) {
    await w.call('closeWorkspace', []).catch(() => {});
    w.kill();
  }
}

/** The worker of an open workspace, started on first use. */
function workerFor(rootArg: string): WorkerClient {
  const root = path.resolve(rootArg);
  const a = attached.get(root);
  if (!a) throw Object.assign(new Error('That workspace is not open'), { code: 'NO_WORKSPACE' });
  let w = workers.get(root);
  if (!w) {
    w = new WorkerClient(path.join(__dirname, 'worker.mjs'), path.basename(root));
    w.onEvent((event, payload) => {
      // what automations ask of the main process (they are never forwarded to windows)
      if (event === 'automation:notify') return showAutomationNotification(payload as WorkerEvents['automation:notify']);
      if (event === 'automation:shell') return void answerAutomationShell(root, w!, payload as WorkerEvents['automation:shell']);
      if (event === 'automation:js') return void answerAutomationJs(w!, payload as WorkerEvents['automation:js']);
      if (event === 'automation:rules') return void answerAutomationRules(w!, payload as WorkerEvents['automation:rules']);
      if (event === 'automation:powerful') return permissionsNow().powerful(root, (payload as WorkerEvents['automation:powerful']).rules);
      if (event === 'automation:active') return onAutomationActive(a, payload as WorkerEvents['automation:active']);
      if (!(EVENT_NAMES as readonly string[]).includes(event)) return;
      if (event === 'index:status') a.lastStatus = payload as Attached['lastStatus'];
      sendToRoot(root, event, payload);
    });
    workers.set(root, w);
  }
  return w;
}

// ---------------------------------------------------------------- automations: notifications, shell commands, background

/** A pseudo window number: a workspace that is "open" in this keeps its worker running although no window shows it. */
const BACKGROUND = -2;

let approvals: Approvals | null = null;
/**
 * What the window may ask the system to open (openPath): a file or folder in an open workspace, one of the app's own
 * folders, or a file the person just saved through a dialog (an export). Never a program or a launcher, wherever it is: a
 * page or a plugin could leave one in a workspace, and opening it would run it outside every rule of the app.
 */
const openable = new Set<string>();
function opened(file: string): string {
  openable.add(path.resolve(file));
  if (openable.size > 200) openable.delete(openable.values().next().value!);
  return file;
}
function openRefusal(abs: string): string | null {
  let real = abs;
  try {
    real = fs.realpathSync(abs);
  } catch {
    /* not there (yet): judged by its name */
  }
  const within = (dir: string, p: string): boolean => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);
  const folders = [app.getPath('userData'), appConfigDir(), LOG_DIR, docsRoot(), ...[...attached.values()].map((a) => a.scope ?? a.root)];
  const allowed = [abs, real].every((p) => openable.has(p) || folders.some((d) => within(path.resolve(d), p) || (fs.existsSync(d) && within(fs.realpathSync(d), p))));
  if (!allowed) return 'That is not in an open workspace.';
  try {
    const st = fs.statSync(real);
    if (st.isFile() && (st.mode & 0o111) !== 0) return 'Cave Notes does not open programs. Open it from your file manager if you trust it.';
  } catch {
    /* not there: the system says so */
  }
  if (/\.(desktop|appimage|flatpakref|flatpakrepo|run|bin|sh|bash|zsh|exe|msi|bat|cmd|com|scr|jar|deb|rpm|command|app|pkg|dmg)$/i.test(real)) return 'Cave Notes does not open programs. Open it from your file manager if you trust it.';
  return null;
}

/** The documents of the sealed frames ```html blocks are drawn in (see frames.ts). */
const frames = new FrameStore();
const approvalsNow = (): Approvals => (approvals ??= new Approvals(path.join(app.getPath('userData'), 'automation-approvals.json')));

let scriptTrust: ScriptTrust | null = null;
const scriptTrustNow = (): ScriptTrust => (scriptTrust ??= new ScriptTrust(path.join(app.getPath('userData'), 'script-trust.json')));
/** The script a window is running right now (the Run button of a code block), so its Stop button can end it. */
const runningScripts = new Map<number, AbortController>();

function showAutomationNotification(n: WorkerEvents['automation:notify']): void {
  try {
    if (!Notification.isSupported()) return;
    const note = new Notification({ title: n.title || 'Cave Notes', body: n.body, silent: false });
    note.on('click', () => {
      const w = focusedInfo()?.win;
      if (w && !w.isDestroyed()) {
        if (w.isMinimized()) w.restore();
        w.focus();
      }
    });
    note.show();
  } catch (e) {
    log.warn(`could not show a notification: ${(e as Error).message}`);
  }
}

/**
 * A question about something long (a command, a script, a file of rules) must not grow taller than the screen: a few lines of it
 * are shown, and when there is more a button opens the whole text, as a copy to read, in the person's own text editor. The question
 * is asked again afterwards. Returns the index of the button pressed (of `buttons`).
 */
const REVIEW_LINES = 10;
const REVIEW_CHARS = 900;
async function askWithText(o: { title: string; message: string; before?: string; text: string; after?: string; buttons: string[]; ext: string; name: string }): Promise<number> {
  const parent = focusedInfo()?.win;
  const lines = o.text.split('\n');
  const long = lines.length > REVIEW_LINES || o.text.length > REVIEW_CHARS;
  let shown = lines.slice(0, REVIEW_LINES).join('\n');
  if (shown.length > REVIEW_CHARS) shown = shown.slice(0, REVIEW_CHARS);
  const more = long ? `\n… (${Math.max(1, lines.length - shown.split('\n').length)} more lines, ${o.text.length} characters in all. Press “Open the full text” to read all of it.)` : '';
  const viewIndex = o.buttons.length;
  for (;;) {
    const opts = {
      type: 'warning' as const,
      title: o.title,
      message: o.message,
      detail: `${o.before ? `${o.before}\n\n` : ''}${shown}${more}${o.after ? `\n\n${o.after}` : ''}`,
      buttons: long ? [...o.buttons, 'Open the full text'] : o.buttons,
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    };
    const r = parent && !parent.isDestroyed() ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts);
    if (!(long && r.response === viewIndex)) return r.response;
    try {
      const dir = path.join(app.getPath('temp'), 'cave-notes-review');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${o.name.replace(/[^A-Za-z0-9._-]+/g, '-')}.${o.ext}`);
      const mark = o.ext === 'js' ? '// A copy to read. Changing it changes nothing.\n' : '# A copy to read. Changing it changes nothing.\n';
      fs.writeFileSync(file, mark + o.text, { mode: 0o600 });
      await shell.openPath(file);
    } catch (e) {
      log.warn(`could not open the text to review: ${(e as Error).message}`);
    }
  }
}

// ---------------------------------------------------------------- permissions (see permissions.ts and permission-center.ts)

/** The app's data and config folders: hidden from sandboxed programs (approvals, settings, plugins of the app). */
const privateFolders = (): string[] => [app.getPath('userData'), appConfigDir(), STATE_DIR];

/** What a plugin's automations are now: a hash of the files in its `automations` folder (null if it is not an installed plugin). */
function pluginState(root: string, source: string): { plugin: string; hash: string } | null {
  const f = pluginFolderOf(source, { root, appConfigDir: appConfigDir() });
  if (!f) return null;
  if (!fs.existsSync(path.join(path.dirname(f.dir), '.installed.json'))) return null;
  const h = crypto.createHash('sha256');
  let names: string[];
  try {
    names = fs.readdirSync(f.dir).filter((n) => !n.startsWith('.')).sort();
  } catch {
    return null;
  }
  for (const n of names) {
    try {
      h.update(`${n}\0`).update(fs.readFileSync(path.join(f.dir, n))).update('\0');
    } catch {
      /* unreadable: counts as changed */
      h.update(`${n}\0?\0`);
    }
  }
  return { plugin: f.plugin, hash: h.digest('hex') };
}

/** Questions waiting for a window's answer (see permissionAnswer). */
const promptWaits = new Map<string, (a: Answer) => void>();
let promptSeq = 1;

/** Ask in a window of the workspace (the focused one if it shows the workspace); 'nowindow' when none shows it. */
function askInWindow(root: string | null, prompt: Prompt): Promise<Answer> {
  const focused = focusedInfo();
  const showing = (i: WinInfo | null | undefined): boolean => !!i && !i.win.isDestroyed() && (root === null || (attached.get(root)?.windows.has(i.win.id) ?? false));
  let target = showing(focused) ? focused : null;
  if (!target && root) for (const id of attached.get(root)?.windows ?? []) if (showing(wins.get(id))) target = wins.get(id)!;
  if (!target) return Promise.resolve('nowindow');
  const id = `q${promptSeq++}`;
  return new Promise<Answer>((resolve) => {
    const timer = setTimeout(() => {
      promptWaits.delete(id);
      resolve('safe');
    }, 10 * 60_000);
    timer.unref();
    promptWaits.set(id, (a) => {
      clearTimeout(timer);
      promptWaits.delete(id);
      resolve(a);
    });
    if (target!.win.isMinimized()) target!.win.restore();
    target!.win.focus();
    sendTo(target!.win, 'permission:ask', { id, prompt });
  });
}

/** Red messages for a workspace that no window shows yet: shown when one does (permissionsPending). */
const unseenNotices = new Map<string, Array<{ text: string; review?: string }>>();

let permissions: PermissionCenter | null = null;
const permissionsNow = (): PermissionCenter =>
  (permissions ??= new PermissionCenter({
    approvals: approvalsNow(),
    policy: () => currentPolicy(),
    passwordGate: () => !!findPkexec(),
    writePolicy: async (p) => {
      const pk = findPkexec();
      if (!pk) return { ok: false, reason: 'there is no password gate on this computer' };
      const r = await writePolicy(p, { pkexec: pk });
      log.info(`permissions file: ${r.ok ? 'written' : `not written (${r.reason})`}`);
      return r;
    },
    settings: () => settings.get(),
    setSettings: (patch) => {
      settings.set(patch);
      sendToOthers(null, 'settings:changed', patch);
    },
    sandbox: () => !!sandboxProgram(),
    pluginState,
    ask: askInWindow,
    notice: (root, text, review) => {
      const shown = (attached.get(root)?.windows.size ?? 0) - (attached.get(root)?.windows.has(BACKGROUND) ? 1 : 0) > 0;
      if (shown) sendToRoot(root, 'permission:notice', { text, ...(review ? { review } : {}) });
      else (unseenNotices.get(root) ?? unseenNotices.set(root, []).get(root)!).push({ text, ...(review ? { review } : {}) });
      log.info(`permission: ${text}`);
    },
    retry: async (root, ruleId, page) => {
      await workerFor(root).call('automationRetry', [ruleId, page || null]);
    },
    run: async (root, req, mode) => {
      const cwd = confineCwd(root, req.cwd);
      if (cwd === null) return { code: -1, denied: true, reason: `the working folder "${req.cwd ?? ''}" is not inside the workspace` };
      let env = cleanEnv(process.env, req.env);
      const bwrap = mode === 'contained' ? sandboxProgram() : null;
      if (mode === 'contained' && !bwrap) return { code: -1, denied: true, reason: 'the sandbox is not available' };
      if (bwrap) env = sandboxEnv(env);
      const res = await runCommand(req, cwd, env, undefined, bwrap ? (p) => sandboxed(p, { bwrap, root, cwd, hide: privateFolders() }) : undefined);
      log.info(`automation program (rule ${req.ruleId}) finished: code ${res.code}${res.timedOut ? ' (timed out)' : ''}`);
      return res;
    },
    log: (m) => log.info(m),
  }));

async function answerAutomationRules(worker: WorkerClient, ev: WorkerEvents['automation:rules']): Promise<void> {
  let answer: { allowed: boolean; reason?: string };
  try {
    answer = await permissionsNow().rules(ev.root, { ruleId: ev.ruleId, source: ev.source, file: ev.file, remove: ev.remove, content: ev.content, interactive: ev.interactive, page: '', summary: ev.summary });
  } catch (e) {
    answer = { allowed: false, reason: (e as Error).message };
  }
  log.info(`automation rules change (rule ${ev.ruleId}, ${ev.file}): ${answer.allowed ? 'allowed' : `not now (${answer.reason})`}`);
  await worker.call('automationRulesResult', [ev.id, answer]).catch(() => undefined);
}

async function answerAutomationJs(worker: WorkerClient, ev: WorkerEvents['automation:js']): Promise<void> {
  let answer: { allowed: boolean; reason?: string };
  try {
    answer = await permissionsNow().js(ev.root, ev);
  } catch (e) {
    answer = { allowed: false, reason: (e as Error).message };
  }
  await worker.call('automationJsResult', [ev.id, answer]).catch(() => undefined);
}

async function answerAutomationShell(root: string, worker: WorkerClient, ev: WorkerEvents['automation:shell']): Promise<void> {
  let result;
  try {
    const req = ev.spec as ShellRequest;
    if (!req.argv && !(typeof req.command === 'string' && req.command.trim() !== '')) result = { code: -1, denied: true, reason: 'there is no command' };
    else result = await permissionsNow().command(root, req, req.template.cwd ?? '(the workspace folder)');
  } catch (e) {
    result = { code: -1, denied: true, reason: (e as Error).message };
  }
  await worker.call('automationShellResult', [ev.id, result]).catch(() => undefined);
}

/** A workspace told us whether it has automations. Without any (or when the person turned background running off), it needs no worker without a window. */
function onAutomationActive(a: Attached, st: WorkerEvents['automation:active']): void {
  a.automation = st;
  if (a.windows.has(BACKGROUND) && (!st.timed || !settings.get().automationBackground)) void detach(a.root, BACKGROUND).then(() => maybeQuitIdle());
}

const TRAY_ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAdklEQVR42u3XMQ6AIAyF4XcoLuFlPDuLs2wmiiYtlBbia8L8fxst8DFp20/LB8lYR1UYr/grwjteIf4NiIpfCAKWBeR83J4b4BnuhcAy3oJYByCNaxEYEdcgCMCouBRBAAEExP8Fmr3Q/B/gWj7NaTbFcRp1nhez0N6NLbZt9AAAAABJRU5ErkJggg==';
let tray: Tray | null = null;

function backgroundRoots(): string[] {
  return [...attached.values()].filter((a) => a.windows.has(BACKGROUND)).map((a) => a.root);
}

/** A little icon (where the desktop has a place for it) to open the app again or end it. */
function ensureTray(): void {
  if (tray) return;
  try {
    tray = new Tray(nativeImage.createFromDataURL(TRAY_ICON));
    tray.setToolTip('Cave Notes: automations are running in the background');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Cave Notes', click: () => openFromBackground() },
      { type: 'separator' },
      { label: 'Quit (stops automations)', click: () => { quitting = false; app.quit(); } },
    ]));
    tray.on('click', () => openFromBackground());
  } catch (e) {
    log.warn(`no tray icon: ${(e as Error).message}`);
  }
}

function openFromBackground(): void {
  const existing = focusedInfo()?.win;
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    return;
  }
  createWindow({ tabs: backgroundRoots().map((root) => ({ root, path: null })), activeTab: 0 }, null);
}

/** With no window and nothing left to run in the background, the app ends. */
function maybeQuitIdle(): void {
  if (wins.size > 0 || backgroundRoots().length > 0 || quitting) return;
  tray?.destroy();
  tray = null;
  app.quit();
}

/** Open a workspace without a window, only for its automations (the app was started with --background). */
async function openForAutomations(root: string): Promise<void> {
  if (!readConfigSync(path.join(root, '.cave-notes')).present.has('rules')) return;
  const a = attach(root, BACKGROUND);
  try {
    a.opened ??= (workerFor(root).call('openWorkspace', [root, { dataDir: dataDirFor(root), notes: noteTypesNow(), deviceName: settings.get().deviceName, firstDay: settings.get().firstDayOfWeek, globalDir: globalDir(), globalsEnabled: settings.get().globalsEnabled, appConfigDir: appConfigDir(), shippedDefaultsDir: shippedDefaultsDir(), safeMode: SAFE_MODE }]) as Promise<WorkspaceInfo>).catch((err) => {
      a.opened = null;
      throw err;
    });
    await a.opened;
  } catch (e) {
    log.warn(`could not open ${root} for its automations: ${(e as Error).message}`);
    await detach(root, BACKGROUND);
  }
}

// ---------------------------------------------------------------- title bar colour

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 0;
  const n = parseInt(m[1]!, 16);
  const ch = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
}

function overlayOf(theme: 'dark' | 'light', color: string | null): { color: string; symbolColor: string; height: number } {
  const t = THEMES[theme];
  if (!color) return { color: t.header, symbolColor: t.symbols, height: OVERLAY_HEIGHT };
  return { color, symbolColor: luminance(color) > 0.4 ? '#2e3436' : '#ffffff', height: OVERLAY_HEIGHT };
}

function paintHeader(info: WinInfo): void {
  try {
    info.win.setTitleBarOverlay(overlayOf(settings.get().theme, info.header));
  } catch {
    /* not supported on this platform/window */
  }
}

function applyTheme(theme: 'dark' | 'light'): void {
  nativeTheme.themeSource = theme;
  for (const i of wins.values()) {
    i.win.setBackgroundColor(THEMES[theme].bg);
    paintHeader(i);
  }
}

// ---------------------------------------------------------------- persistence of the windows

/** True while the windows of the last session are being recreated, and once the app is on its way out. */
let freezeWindowList = false;
function persistWindows(atQuit: boolean = quitting): void {
  if (freezeWindowList) return;
  // Never replace the remembered session with "no windows": that is what is left when the last window has just been
  // closed (or the app is quitting), and that session is exactly the one to bring back at the next start.
  const list = atQuit ? sessionAtQuit() : [...wins.values()].map(keptOf);
  if (list.length === 0 || (!atQuit && wins.size === 0)) return;
  log.debug(`remembering ${list.length} window(s): ${list.map((w) => w.tabs.length).join('+')} tab(s)`);
  settings.set({ windows: list });
}

/**
 * The windows to bring back at the next start when the app closes now: the ones still open (or, when the last one
 * has just been closed, the remembered list) plus every window closed within RECENTLY_CLOSED_MS before this moment.
 * Windows closed longer ago were closed on purpose and stay closed.
 */
function sessionAtQuit(now: number = Date.now()): WindowState[] {
  const live: WindowState[] = [...wins.values()].map(keptOf);
  const list: WindowState[] = live.length > 0 ? live : settings.get().windows.map((w) => ({ tabs: w.tabs, activeTab: w.activeTab, ...(w.frame ? { frame: w.frame } : {}) }));
  const seen = new Set(list.map((w) => JSON.stringify(w.tabs)));
  const extra = recentlyClosed
    .filter((c) => now - c.at <= RECENTLY_CLOSED_MS)
    .sort((a, b) => a.at - b.at)
    .map((c) => c.state)
    .filter((s) => {
      const k = JSON.stringify(s.tabs);
      if (seen.has(k)) return false; // the last window is in the remembered list already
      seen.add(k);
      return true;
    });
  if (extra.length > 0) log.info(`session: ${extra.length} window(s) closed within ${RECENTLY_CLOSED_MS / 1000} s of quitting are kept in it`);
  return [...list, ...extra];
}

// ---------------------------------------------------------------- the API the renderer may call

/** The automation log of each open workspace (the ones with a folder of their own; a single file or the settings folder has none). */
const automationLogRefs = (): AutomationLogRef[] =>
  [...attached.values()].filter((a) => !a.file && !a.config && !a.docs).map((a) => ({ root: a.root, name: path.basename(a.root) || a.root, file: path.join(dataDirFor(a.root), 'automation.log') }));

/**
 * Give the spell checker the preferences: on or off, and the user's own dictionary. The list in the preferences is the
 * only one, so words Chromium kept from earlier are taken out and missing ones put in.
 */
let spellApply: Promise<void> = Promise.resolve();
function applySpelling(): void {
  const s = settings.get();
  spellApply = spellApply
    .then(async () => {
      const ses = session.defaultSession;
      ses.setSpellCheckerEnabled(s.spellcheck);
      const want = cleanDictionary(s.dictionary);
      const have = await ses.listWordsInSpellCheckerDictionary();
      const wantSet = new Set(want);
      for (const w of have) if (!wantSet.has(w)) ses.removeWordFromSpellCheckerDictionary(w);
      const haveSet = new Set(have);
      for (const w of want) if (!haveSet.has(w)) ses.addWordToSpellCheckerDictionary(w);
    })
    .catch((e) => log.warn(`spell checker setup failed: ${e instanceof Error ? e.message : String(e)}`));
}


// ---------------------------------------------------------------- custom CSS, developer mode, the failsafe

const CUSTOM_CSS_MAX = 1_000_000;
const CUSTOM_CSS_STUB = `/* Cave Notes custom CSS. Saved changes show in the open windows within a couple of seconds.
 * The look is built on CSS variables; the docs page "Developer mode and themes" lists them. For example, to change the
 * colours of the dark and the light look (a plain :root rule would lose against these two):
 *
 * :root[data-theme='dark']  { --view-bg: #1b1b1b; --sidebar-bg: #222; }
 * :root[data-theme='light'] { --view-bg: #fffdf7; }
 */
`;

function readCssFile(file: string): string {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return text.length > CUSTOM_CSS_MAX ? text.slice(0, CUSTOM_CSS_MAX) : text;
  } catch {
    return '';
  }
}

/** The custom CSS of the app and (when a workspace is named) of that workspace. Nothing when it is turned off or in safe mode. */
function customCssOf(root: string | null | undefined): { app: string; workspace: string } {
  if (SAFE_MODE || !settings.get().customCss) return { app: '', workspace: '' };
  const abs = typeof root === 'string' && root ? path.resolve(root) : null;
  return {
    app: readCssFile(path.join(appConfigDir(), 'custom.css')),
    workspace: abs && attached.has(abs) ? readCssFile(path.join(abs, '.cave-notes', 'custom.css')) : '',
  };
}

/** The file of custom CSS of the app or of a workspace, made with a short comment when it does not exist yet. */
async function customCssFileFor(scope: 'app' | 'workspace', root: string | null | undefined): Promise<string> {
  let dir: string;
  if (scope === 'app') {
    dir = appConfigDir();
    await syncBuiltins(shippedDefaultsDir(), dir);
  } else {
    const abs = typeof root === 'string' && root ? path.resolve(root) : '';
    if (!attached.has(abs)) throw Object.assign(new Error('That workspace is not open'), { code: 'NO_WORKSPACE' });
    dir = path.join(abs, '.cave-notes');
  }
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'custom.css');
  if (!fs.existsSync(file)) fs.writeFileSync(file, CUSTOM_CSS_STUB);
  return file;
}

/** The AppImage that runs, and the earlier versions kept next to it (newest first). */
function previousVersionsNow(): Array<{ file: string; version: string }> {
  const appImage = process.env.APPIMAGE;
  return appImage && path.isAbsolute(appImage) ? listPrevious(path.dirname(appImage)) : [];
}

/** The window's page is up: stop the watch on it, tell AppRun the start worked, and count a just-installed update as good. */
const windowWatch = new Map<number, NodeJS.Timeout>();
let startupConfirmed = false;
function windowIsUp(w: BrowserWindow): void {
  const t = windowWatch.get(w.id);
  if (t) clearTimeout(t);
  windowWatch.delete(w.id);
  if (startupConfirmed) return;
  startupConfirmed = true;
  const mark = process.env.CAVE_STARTUP_MARK;
  if (mark) {
    try {
      fs.writeFileSync(mark, 'ok\n');
    } catch {
      /* the launcher's folder is gone; nothing to tell it */
    }
  }
  try {
    const pending = readPending(STATE_DIR);
    if (pending && pending.to === app.getVersion()) {
      clearPending(STATE_DIR);
      log.info(`update to ${pending.to} confirmed: the window started`);
    }
  } catch (e) {
    log.warn(`could not update the failsafe notes: ${(e as Error).message}`);
  }
}

const recoveryShown = new Set<number>();
/**
 * The window broke (its page never came up, its process died, it would not load): say so in a dialog that does not depend on the
 * page, with the ways out. Shown once per window.
 */
function offerRecovery(w: BrowserWindow, reason: string): void {
  if (w.isDestroyed() || recoveryShown.has(w.id) || quitting || SELF_TEST) return;
  recoveryShown.add(w.id);
  const appImage = process.env.APPIMAGE && path.isAbsolute(process.env.APPIMAGE) ? process.env.APPIMAGE : null;
  const previous = appImage ? previousVersionsNow()[0] ?? null : null;
  const buttons = ['Reload the window', 'Restart in safe mode', ...(previous ? [`Go back to version ${previous.version}`] : []), 'Show the log', 'Do nothing'];
  log.error(`recovery offered: ${reason}`);
  void dialog
    .showMessageBox(w, {
      type: 'error',
      title: 'Cave Notes',
      message: 'Cave Notes did not start properly',
      detail: `${reason}\n\nYour notes are files in your folders and have not been touched.${previous ? `\n\nThe version before the last update (${previous.version}) is kept next to this file and can be started again.` : ''}`,
      buttons,
      defaultId: 0,
      cancelId: buttons.length - 1,
      noLink: true,
    })
    .then((r) => {
      const chosen = buttons[r.response];
      recoveryShown.delete(w.id);
      if (chosen === 'Reload the window') {
        if (!w.isDestroyed()) {
          watchWindow(w);
          w.webContents.reload();
        }
      } else if (chosen === 'Restart in safe mode') restartForUpdate(['--safe-mode']);
      else if (previous && appImage && chosen?.startsWith('Go back')) {
        try {
          restorePrevious(appImage, previous.file, app.getVersion());
          writeSkipVersion(STATE_DIR, app.getVersion());
          log.info(`went back to ${previous.version}; ${app.getVersion()} is not offered again`);
          restartForUpdate();
        } catch (e) {
          void dialog.showMessageBox(w, { type: 'error', message: 'Could not go back', detail: (e as Error).message });
        }
      } else if (chosen === 'Show the log') void shell.openPath(LOG_DIR);
    });
}

/** Give the window's page this long to say that it is up. */
const WINDOW_START_MS = 30_000;
function watchWindow(w: BrowserWindow): void {
  if (SELF_TEST) return;
  const old = windowWatch.get(w.id);
  if (old) clearTimeout(old);
  const timer = setTimeout(() => {
    windowWatch.delete(w.id);
    offerRecovery(w, `The window's page did not report that it had started within ${WINDOW_START_MS / 1000} seconds.`);
  }, WINDOW_START_MS);
  timer.unref?.();
  windowWatch.set(w.id, timer);
}

/** `--self-test`: what an updater asks of a downloaded file (see failsafe.ts). Exits when done. */
async function runAppSelfTest(): Promise<void> {
  const fail = (why: string): void => {
    process.stdout.write(`CAVE_NOTES_SELF_TEST_FAILED ${why}\n`);
    app.exit(1);
  };
  const guard = setTimeout(() => fail('it took too long'), 80_000);
  let worker: WorkerClient | null = null;
  let win: BrowserWindow | null = null;
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cave-notes-selftest-ws-'));
    fs.writeFileSync(path.join(dir, 'Test.md'), '# Test\n');
    worker = new WorkerClient(path.join(__dirname, 'worker.mjs'), 'selftest');
    await worker.call('openWorkspace', [dir, { dataDir: path.join(dir, '.data'), globalsEnabled: false }]);
    win = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
    let broken = '';
    win.webContents.on('render-process-gone', (_e, d) => (broken = `its window's process ended (${d.reason})`));
    win.webContents.on('did-fail-load', (_e, code, desc) => (broken = `its window did not load (${code} ${desc})`));
    await win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
    const until = Date.now() + 40_000;
    for (;;) {
      if (broken) throw new Error(broken);
      const up = await win.webContents.executeJavaScript(`!!document.getElementById('app') && document.getElementById('app').childElementCount > 0`);
      if (up) break;
      if (Date.now() > until) throw new Error('its window stayed empty');
      await new Promise((r) => setTimeout(r, 200));
    }
    clearTimeout(guard);
    worker.kill();
    process.stdout.write(`${SELF_TEST_OK}\n`);
    app.exit(0);
  } catch (e) {
    worker?.kill();
    fail((e as Error).message);
  }
}

const mainApiFor = (w: BrowserWindow | null): MainApi => {
  const info = (): WinInfo | null => (w ? (wins.get(w.id) ?? null) : null);
  return {
    async chooseWorkspace() {
      const opts = { title: 'Open Workspace Folder', properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'> };
      const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    async getSettings() {
      return settings.get();
    },
    async setSettings(patch: Partial<Settings>) {
      // tabs belong to a window (setWindowTabs); everything else is shared by all windows
      const { tabs: _t, activeTab: _a, windows: _w, ...shared } = patch;
      // Programs are switched on only by a person, in a question the main process asks (and, where there is a password
      // gate, with the system password): a page cannot do it for them. Off is never asked about.
      if (shared.automationShell !== undefined) {
        const on = shared.automationShell === true;
        delete shared.automationShell;
        if (on !== permissionsNow().shellOn()) {
          const root = w ? [...attached.values()].find((x) => x.windows.has(w.id))?.root ?? null : null;
          const r = await permissionsNow().setShell(on, root);
          if (!r.ok) log.info(`programs not switched on: ${r.reason}`);
        }
      }
      // JavaScript in rules is switched on only by a person, in a question the main process asks (scripts run in a sandbox
      // that keeps them to their page, so this is a plain question, and showing each script first is the person's choice)
      if (shared.automationJs === true && !settings.get().automationJs) {
        const parent = w ?? BrowserWindow.getFocusedWindow();
        const question = {
          type: 'question' as const, title: 'Let automations run JavaScript?',
          message: 'Let automations run JavaScript?',
          detail: 'Scripts run in a sandbox: they can change the page they work on, and nothing else.',
          buttons: ['Cancel', 'Let them run JavaScript'], defaultId: 0, cancelId: 0, noLink: true,
        };
        const r = parent ? await dialog.showMessageBox(parent, question) : await dialog.showMessageBox(question);
        if (r.response !== 1) delete shared.automationJs;
      }
      if (typeof shared.deviceName === 'string') shared.deviceName = shared.deviceName.trim().slice(0, 40);
      if (shared.dictionary !== undefined) shared.dictionary = cleanDictionary(shared.dictionary);
      const v = settings.set(shared);
      if (shared.dictionary !== undefined || shared.spellcheck !== undefined) applySpelling();
      if (shared.developerMode !== undefined) {
        buildMenu();
        if (shared.developerMode === false) for (const i of wins.values()) if (!i.win.isDestroyed()) i.win.webContents.closeDevTools();
      }
      if (shared.deviceName !== undefined) for (const [root, a] of attached) if (a.opened && !a.file) void workerFor(root).call('automationSetDevice', [v.deviceName]).catch(() => undefined);
      if (shared.firstDayOfWeek !== undefined) for (const [root, a] of attached) if (a.opened && !a.file) void workerFor(root).call('setFirstDay', [v.firstDayOfWeek]).catch(() => undefined);
      if (shared.automationBackground === false) for (const a of attached.values()) if (a.windows.has(BACKGROUND)) void detach(a.root, BACKGROUND).then(() => maybeQuitIdle());
      if ('noteExts' in shared || 'noteCreate' in shared) {
        // a workspace without a choice of its own follows the app's
        const nt = cleanNoteTypes(v.noteExts, v.noteCreate);
        if (nt) {
          settings.set({ noteExts: nt.exts, noteCreate: nt.create });
          for (const [root, a] of attached) if (a.opened && !a.file && !a.config) void workerFor(root).call('applyAppNoteTypes', [nt]).catch(() => undefined);
        }
      }
      if (Object.keys(shared).length > 0) sendToOthers(w, 'settings:changed', shared);
      return v;
    },
    async attachWorkspace(rootArg) {
      const refused = typeof rootArg === 'string' && path.isAbsolute(rootArg) ? workspaceRefusal(isMarkdownFile(path.resolve(rootArg)) ? path.dirname(path.resolve(rootArg)) : rootArg, { allowed: [appConfigDir(), docsRoot(), shippedDefaultsDir()] }) : 'Not a folder on this computer.';
      if (refused) throw Object.assign(new Error(refused), { code: 'REFUSED' });
      const a = attach(rootArg, w?.id ?? -1);
      if (!a.file && !a.config && !a.docs) settings.remember(a.root);
      return { id: a.id };
    },
    async detachWorkspace(rootArg) {
      await detach(rootArg, w?.id ?? -1);
    },
    async runScript(rootArg, page, code, lang, terminal) {
      const root = path.resolve(rootArg);
      const a = attached.get(root);
      if (!a || a.docs) return { ran: false, reason: 'Scripts cannot be run from this place.' };
      const id = w?.id ?? -1;
      if (runningScripts.has(id)) return { ran: false, reason: 'A script is already running in this window.' };
      const ac = new AbortController();
      runningScripts.set(id, ac);
      try {
        const trust = scriptTrustNow();
        const bwrap = sandboxProgram();
        return await runScriptBlock({
          root,
          page,
          code,
          lang,
          terminal,
          decide: async ({ full, selfAuth }) => {
            const mode = await permissionsNow().block(root, { code, full, selfAuth, workspace: path.basename(root), trusted: trust.isTrusted(root) });
            if (mode !== null && !trust.isTrusted(root)) trust.trust(root);
            return mode;
          },
          ...(bwrap ? { wrap: (p: { cmd: string; args: string[] }, cwd: string, readOnly?: string[]) => sandboxed(p, { bwrap, root, cwd, hide: privateFolders(), ...(readOnly ? { readOnly } : {}) }) } : {}),
          signal: ac.signal,
          log: (m) => log.info(m),
        });
      } finally {
        runningScripts.delete(id);
      }
    },
    async stopScript() {
      runningScripts.get(w?.id ?? -1)?.abort();
    },
    async forgetScriptApprovals() {
      permissionsNow().forgetApprovals();
      scriptTrustNow().clear();
    },
    async permissionAnswer(id: string, answer: 'safe' | 'risky') {
      promptWaits.get(id)?.(answer === 'risky' ? 'risky' : 'safe');
    },
    async permissionReview(id: string) {
      await permissionsNow().review(id);
    },
    async permissionsPending(rootArg: string) {
      const root = path.resolve(rootArg);
      const list = unseenNotices.get(root) ?? [];
      unseenNotices.delete(root);
      return list;
    },
    async permissionStatus() {
      const gate = !!findPkexec();
      const pol = gate ? readPolicy() : null;
      return {
        shellOn: permissionsNow().shellOn(),
        gate: gate ? ('password' as const) : ('app' as const),
        sandbox: !!sandboxProgram(),
        problem: pol && !pol.ok && pol.reason !== 'missing' ? pol.detail : null,
      };
    },
    async approvePlugin(rootArg: string, scope: 'workspace' | 'app' | 'shared', folder: string) {
      const root = path.resolve(rootArg);
      permissionsNow().approvePlugin(root, `${scope === 'app' ? 'app' : 'workspace'}:plugins/${folder}/automations/`);
    },
    async noteScripts(rootArg: string, codes: string[], html?: string[]) {
      if (!Array.isArray(codes)) return;
      const root = path.resolve(rootArg);
      permissionsNow().noteScripts(root, codes.filter((c) => typeof c === 'string').slice(0, 200));
      if (Array.isArray(html)) for (const c of html.filter((x) => typeof x === 'string').slice(0, 200)) approvalsNow().remember(htmlScriptKey(root, c));
    },
    async frameUrl(req: FrameRequest) {
      return frames.add(req);
    },
    async htmlScriptsKnown(rootArg: string, code: string) {
      return typeof code === 'string' && approvalsNow().isKnown(htmlScriptKey(path.resolve(rootArg), code));
    },
    async allowHtmlScripts(rootArg: string, code: string) {
      if (typeof code === 'string') approvalsNow().remember(htmlScriptKey(path.resolve(rootArg), code));
    },
    async openPath(absArg) {
      if (typeof absArg !== 'string' || !path.isAbsolute(absArg)) return 'Not an absolute path';
      const why = openRefusal(path.resolve(absArg));
      if (why) {
        log.warn(`refused to open ${absArg}: ${why}`);
        return why;
      }
      return shell.openPath(path.resolve(absArg));
    },
    async appConfigFolder() {
      const dir = appConfigDir();
      await syncBuiltins(shippedDefaultsDir(), dir);
      return dir;
    },
    async updateStatus() {
      return updates.state();
    },
    async checkForUpdate() {
      return updates.check(true);
    },
    async checkForLaterUpdate() {
      return updates.checkLater();
    },
    async installUpdate() {
      return updates.install();
    },
    async restartApp() {
      restartForUpdate();
    },
    async bootInfo() {
      return { safeMode: SAFE_MODE, canRestoreTrash: canRestoreTrash() };
    },
    async rendererReady() {
      if (w) windowIsUp(w);
    },
    async inspectAt(x, y) {
      if (!w || !settings.get().developerMode) return;
      const z = w.webContents.getZoomFactor();
      w.webContents.inspectElement(Math.round(x * z), Math.round(y * z));
    },
    async toggleDevTools() {
      if (w && settings.get().developerMode) w.webContents.toggleDevTools();
    },
    async customCss(root) {
      return customCssOf(root);
    },
    async customCssFile(scope, root) {
      return customCssFileFor(scope, root);
    },
    async previousVersions() {
      return previousVersionsNow();
    },
    async showInFolder(abs) {
      if (!path.isAbsolute(abs)) return 'Not an absolute path';
      if (!fs.existsSync(abs)) return 'That file is no longer there';
      shell.showItemInFolder(abs);
      return '';
    },
    async fileIcon(absArg) {
      if (!path.isAbsolute(absArg)) return null;
      const abs = path.resolve(absArg);
      if (!workspaceOf(abs) || !fs.existsSync(abs)) return null;
      try {
        const img = await app.getFileIcon(abs, { size: 'normal' });
        return img.isEmpty() ? null : img.toDataURL();
      } catch {
        return null;
      }
    },
    async revealPath(absArg) {
      if (!path.isAbsolute(absArg)) return 'Not an absolute path';
      const abs = path.resolve(absArg);
      if (!workspaceOf(abs)) return 'That is not inside an open workspace';
      try {
        const st = await fs.promises.stat(abs).catch(() => null);
        if (!st) {
          // a page that is not a file yet (a folder of pages): show its folder, or the nearest one that exists
          const ext = settings.get().noteExts.find((e) => abs.toLowerCase().endsWith(e));
          const own = ext ? abs.slice(0, -ext.length) : abs;
          if (own !== abs && fs.existsSync(own)) {
            shell.showItemInFolder(own);
            return '';
          }
          let dir = path.dirname(abs);
          while (dir !== path.dirname(dir) && !fs.existsSync(dir)) dir = path.dirname(dir);
          return shell.openPath(dir);
        }
        // the workspace folder itself is opened; any other folder (a page without a file of its own) is shown, selected, in its parent
        if (st.isDirectory() && workspaceOf(abs) === abs) return shell.openPath(abs);
        if (st.isDirectory() && !attached.has(abs)) {
          shell.showItemInFolder(abs);
          return '';
        }
        if (st.isDirectory()) return shell.openPath(abs);
        shell.showItemInFolder(abs);
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    },
    async openExternal(url) {
      try {
        const u = new URL(url);
        if (!['http:', 'https:', 'mailto:'].includes(u.protocol)) return false;
        await shell.openExternal(u.toString());
        return true;
      } catch {
        return false;
      }
    },
    async workspaceStatus(folder) {
      return workspaceStatus(folder);
    },
    async promoteFolder(folder, copySettingsFrom) {
      const abs = path.resolve(folder);
      const outer = (await workspaceStatus(abs)).containing;
      await promoteFolder(abs, copySettingsFrom);
      knownWorkspace(abs);
      // the workspace it was part of no longer holds its pages
      if (outer && attached.get(outer)?.opened) await workerFor(outer).call('rescan', []).catch(() => undefined);
    },
    async removeWorkspace(rootArg) {
      const root = path.resolve(rootArg);
      if (attached.has(root)) throw new Error('Close the tabs of this workspace first');
      const outer = (await workspaceStatus(root)).containing;
      await removeWorkspace(root);
      settings.set({ recent: settings.get().recent.filter((r) => r !== root), found: settings.get().found.filter((r) => r !== root) });
      sendToOthers(null, 'settings:changed', { recent: settings.get().recent, found: settings.get().found });
      if (outer && attached.get(outer)?.opened) await workerFor(outer).call('rescan', []).catch(() => undefined);
    },
    async scanWorkspaces() {
      return scanNow();
    },
    async ignoredWorkspaces(roots) {
      const s = settings.get();
      return ignoredWorkspaces(roots, s.scanFolders, s.scanIgnore, readGlobalIgnore(appConfigDir()));
    },
    async listIgnoreFiles(workspaceRoot) {
      const s = settings.get();
      return findIgnoreFiles({ appConfigDir: appConfigDir(), workspaceRoot, scanRoots: scanRoots(s.scanFolders), extraFolders: s.ignoreFolders });
    },
    async suggestIgnoreFolders(workspaceRoot, exts) {
      // only for a workspace that is open: the window cannot have any folder of the computer looked through
      const root = path.resolve(String(workspaceRoot));
      if (!attached.has(root)) return [];
      return suggestIgnoreFolders(root, Array.isArray(exts) ? exts.filter((e): e is string => typeof e === 'string') : [], readGlobalIgnore(appConfigDir()));
    },
    async saveIgnoreFile(file, text) {
      writeIgnoreFile(file, text);
      await ignoreFilesChanged();
    },
    async deleteIgnoreFile(file) {
      removeIgnoreFile(file);
      const dir = path.dirname(path.resolve(file));
      if (settings.get().ignoreFolders.includes(dir)) settings.set({ ignoreFolders: settings.get().ignoreFolders.filter((d) => d !== dir) });
      await ignoreFilesChanged();
    },
    async addIgnoreFolder(folder) {
      // a folder named by the window is taken only if it is already one of the list; any other is chosen by the person, in
      // the dialog (the window could otherwise put a file in any folder of the computer)
      let dir = typeof folder === 'string' && settings.get().ignoreFolders.includes(path.resolve(folder)) ? folder : null;
      if (!dir) {
        const opts: Electron.OpenDialogOptions = { title: 'Choose the folder to keep a .caveignore in', properties: ['openDirectory', 'createDirectory'] };
        const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
        if (r.canceled || !r.filePaths[0]) return null;
        dir = r.filePaths[0];
      }
      dir = path.resolve(dir);
      const file = path.join(dir, '.caveignore');
      if (!fs.existsSync(file)) writeIgnoreFile(file, STARTER);
      if (!settings.get().ignoreFolders.includes(dir)) settings.set({ ignoreFolders: [...settings.get().ignoreFolders, dir] });
      return file;
    },
    async trash(absPaths) {
      for (const p of absPaths) {
        const abs = path.resolve(p);
        if (!workspaceOf(abs) || attached.has(abs) || inDocs(abs)) throw new Error(inDocs(abs) ? 'The documentation is read only.' : `Refusing to trash ${p}`);
      }
      for (const p of absPaths) await shell.trashItem(path.resolve(p));
    },
    async restoreTrash(absPaths) {
      for (const p of absPaths) {
        const abs = path.resolve(p);
        if (!workspaceOf(abs) || attached.has(abs) || inDocs(abs)) throw new Error(inDocs(abs) ? 'The documentation is read only.' : `Refusing to restore ${p}`);
      }
      return canRestoreTrash() ? restoreFromTrash(absPaths) : [];
    },
    async setTitle(title) {
      w?.setTitle(title ? `${title} — Cave Notes` : 'Cave Notes');
    },
    async setTheme(theme) {
      settings.set({ theme });
      applyTheme(theme);
      sendToOthers(w, 'settings:changed', { theme });
    },
    async closeNow() {
      const i = info();
      if (i) i.allowClose = true;
      w?.close();
    },
    async getWindowInit() {
      const i = info();
      if (!i) return { tabs: [], activeTab: 0 };
      const init = { ...i.state };
      delete i.state.files; // files from the command line are opened once
      delete i.state.fresh; // and a window starts the way its workspace says only the first time
      return init;
    },
    async quickReadFile() {
      return null; // a computer opens its workspace fast enough
    },
    async quickWriteFile() {
      throw new Error('Not available here');
    },
    async isFile(abs) {
      return path.isAbsolute(abs) && isMarkdownFile(abs);
    },
    async docsFolder() {
      return docsRoot();
    },
    async saveDocsZip() {
      const opts = { title: 'Save the Documentation as a Zip', defaultPath: path.join(app.getPath('documents'), 'Cave Notes Documentation.zip'), filters: [{ name: 'Zip archive', extensions: ['zip'] }] };
      const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
      if (r.canceled || !r.filePath) return null;
      const file = r.filePath.toLowerCase().endsWith('.zip') ? r.filePath : `${r.filePath}.zip`;
      await fs.promises.writeFile(file, zipFolder(docsRoot(), 'Cave Notes Documentation'));
      return opened(file);
    },
    async logSources() {
      return { dir: LOG_DIR, sources: await listLogSources(logFile(), automationLogRefs()) };
    },
    async readLog(id) {
      // only the logs listed here can be read: the id is never turned into a path
      return readLogSource(await listLogSources(logFile(), automationLogRefs()), String(id));
    },
    async setWindowTabs(tabs, activeTab) {
      const i = info();
      if (!i) return;
      i.state = { tabs: tabs.map((t) => ({ root: t.root, path: t.path, ...(t.single ? { single: true } : {}) })), activeTab };
      if (i.state.tabs.length > 0) i.lastState = i.state;
      persistWindows();
    },
    async newWindow(tab, size) {
      createWindow({ tabs: tab ? [{ root: tab.root, path: tab.path, ...(tab.single ? { single: true } : {}) }] : [], activeTab: 0, ...(tab ? { fresh: true } : {}) }, w, size ? { width: size.width, height: size.height } : undefined);
    },
    async moveTabToWindow(tab, screenX, screenY, size) {
      const point = screenX === 0 && screenY === 0 ? screen.getCursorScreenPoint() : { x: Math.round(screenX), y: Math.round(screenY) };
      // dragging a tab out always makes a new window, even when it is let go over another one
      const at = w ? w.getBounds() : { width: 1100, height: 760 };
      const nw = createWindow({ tabs: [{ root: tab.root, path: tab.path, ...(tab.single ? { single: true } : {}) }], activeTab: 0, fresh: true }, w, { x: point.x - 120, y: point.y - 24, width: size?.width ?? at.width, height: size?.height ?? at.height });
      attach(tab.root, nw.id);
    },
    async pickImportFiles(mode) {
      const opts: Electron.OpenDialogOptions = mode === 'folder'
        ? { title: 'Choose a folder to add', properties: ['openDirectory', 'multiSelections'] }
        : mode === 'image'
          ? { title: 'Choose pictures to embed', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp'] }, { name: 'All files', extensions: ['*'] }] }
          : { title: 'Choose files or a zip to add', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Files and zips', extensions: ['yaml', 'yml', 'md', 'markdown', 'txt', 'js', 'json', 'zip'] }, { name: 'All files', extensions: ['*'] }] };
      const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
      return r.canceled ? [] : r.filePaths;
    },
    async readPluginSource(sources) {
      return readPluginSources(sources);
    },
    async getGlobalStyleFiles() {
      return otherStyleFiles();
    },
    async getGlobalExportStyles() {
      return fs.promises.readFile(globalStylesFile(), 'utf8').catch(() => '');
    },
    async setGlobalExportStyles(text) {
      const { errors } = parseStyleSetsYaml(text);
      if (errors.length > 0) throw new Error(errors[0]);
      const file = globalStylesFile();
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      if (text.trim() === '') await fs.promises.rm(file, { force: true });
      else await fs.promises.writeFile(file, text.endsWith('\n') ? text : `${text}\n`);
    },
    async bundledFonts() {
      return listBundledFonts();
    },
    async saveFonts() {
      const opts = { title: 'Save the Fonts To…', properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'> };
      const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
      const dir = r.canceled ? null : r.filePaths[0];
      if (!dir) return null;
      await copyFonts(path.join(dir, 'Cave Notes Fonts'));
      return path.join(dir, 'Cave Notes Fonts');
    },
    async installFonts() {
      const dir = path.join(os.homedir(), '.local', 'share', 'fonts', 'cave-notes');
      await copyFonts(dir);
      const done = await new Promise<boolean>((resolve) => execFile('fc-cache', ['-f', dir], (err) => resolve(!err)));
      return done ? `Installed in ${dir}. Programs you already have open may need a restart to see them.` : `Copied to ${dir}, but the font cache could not be refreshed; log out and in, or run fc-cache.`;
    },
    async saveDataFile(req) {
      const ext = String(req.extension).replace(/[^a-z0-9]/gi, '');
      const base = String(req.defaultName).replace(/[\\/:*?"<>|]+/g, '-').trim() || 'export';
      const opts = { title: String(req.title), defaultPath: `${base}.${ext}`, filters: [{ name: String(req.label), extensions: [ext] }] };
      const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
      if (r.canceled || !r.filePath) return null;
      const bytes = typeof req.data === 'string' ? req.data : Buffer.from(req.data as Uint8Array);
      await fs.promises.writeFile(r.filePath, bytes);
      return opened(r.filePath);
    },
    async exportDocument(req) {
      const style = cleanStyleSet(req.style);
      const ext = req.format;
      const names = { docx: 'Word document', odt: 'OpenDocument text', pdf: 'PDF' } as const;
      const base = req.defaultName.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'page';
      const opts = { title: 'Export Page', defaultPath: `${base}.${ext}`, filters: [{ name: names[ext], extensions: [ext] }] };
      const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
      if (r.canceled || !r.filePath) return null;
      if (ext === 'pdf') {
        // Chromium prints the same HTML the preview shows, with the style set's paper size and margins
        const html = renderHtml(parseDoc(req.markdown, req.diagrams ? { diagrams: req.diagrams } : {}), style, { title: req.title, css: fontFaceCss() });
        const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
        const tmp = path.join(os.tmpdir(), `cave-export-${process.pid}-${Date.now()}.html`);
        try {
          await fs.promises.writeFile(tmp, html);
          await win.loadFile(tmp);
          const pdf = await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
          await fs.promises.writeFile(r.filePath, pdf);
        } finally {
          win.destroy();
          await fs.promises.rm(tmp, { force: true });
        }
      } else {
        const bytes = (await exportPage(req.markdown, ext, style, req.title, req.diagrams)) as Uint8Array;
        await fs.promises.writeFile(r.filePath, bytes);
      }
      return opened(r.filePath);
    },
    async getDisplays() {
      const here = w ? screen.getDisplayMatching(w.getBounds()).id : -1;
      return screen.getAllDisplays().map((d, i) => ({ id: String(d.id), label: d.label || `Screen ${i + 1}`, primary: d.id === screen.getPrimaryDisplay().id, width: d.size.width, height: d.size.height, hasApp: d.id === here }));
    },
    async presentStart(req) {
      await startPresentation({ ...req, appWindow: w ?? null });
    },
    async presentGo(index) {
      currentShow?.go(Math.max(0, Math.trunc(Number(index) || 0)));
    },
    async presentStop() {
      currentShow?.stop();
    },
    async exportPresentation(req) {
      const base = req.defaultName.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'presentation';
      const opts = { title: req.title ? String(req.title) : 'Export Presentation', defaultPath: `${base}.${req.format}`, filters: [{ name: req.format === 'pdf' ? 'PDF' : 'HTML page', extensions: [req.format] }] };
      const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
      if (r.canceled || !r.filePath) return null;
      const html = inlineAssets(req.html);
      if (req.format === 'html') {
        await fs.promises.writeFile(r.filePath, html);
        return opened(r.filePath);
      }
      // one slide to a page: the page's own size comes from its @page rule
      const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
      const tmp = path.join(os.tmpdir(), `cave-slides-${process.pid}-${Date.now()}.html`);
      try {
        await fs.promises.writeFile(tmp, html);
        await win.loadFile(tmp);
        const pdf = await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
        await fs.promises.writeFile(r.filePath, pdf);
      } finally {
        win.destroy();
        await fs.promises.rm(tmp, { force: true });
      }
      return opened(r.filePath);
    },
    async exportPdfParts(req) {
      const base = req.defaultName.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'page';
      const opts = { title: req.title ? String(req.title) : 'Export Page', defaultPath: `${base}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] };
      const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
      if (r.canceled || !r.filePath) return null;
      // each part is printed on its own (with the page size its @page rule asks for), then the PDFs are put one after another
      const out = await PDFDocument.create();
      for (const part of req.parts) {
        const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
        const tmp = path.join(os.tmpdir(), `cave-part-${process.pid}-${Date.now()}.html`);
        try {
          await fs.promises.writeFile(tmp, inlineAssets(part));
          await win.loadFile(tmp);
          const pdf = await PDFDocument.load(await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true }));
          for (const page of await out.copyPages(pdf, pdf.getPageIndices())) out.addPage(page);
        } finally {
          win.destroy();
          await fs.promises.rm(tmp, { force: true });
        }
      }
      await fs.promises.writeFile(r.filePath, await out.save());
      return opened(r.filePath);
    },
    async exportSettings() {
      const opts = { title: 'Export Settings', defaultPath: 'cave-notes-settings.json', filters: [{ name: 'Settings', extensions: ['json'] }] };
      const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
      if (r.canceled || !r.filePath) return false;
      const body = { app: 'cave-notes', version: 1, settings: portableSettings(settings.get()) };
      await fs.promises.writeFile(r.filePath, `${JSON.stringify(body, null, 2)}\n`);
      return true;
    },
    async importSettings() {
      const opts = { title: 'Import Settings', properties: ['openFile'] as Array<'openFile'>, filters: [{ name: 'Settings', extensions: ['json'] }] };
      const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
      const file = r.canceled ? null : r.filePaths[0];
      if (!file) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(await fs.promises.readFile(file, 'utf8'));
      } catch {
        throw new Error('That file is not a Cave Notes settings file (it is not valid JSON).');
      }
      const inner = parsed && typeof parsed === 'object' && 'settings' in parsed ? (parsed as { settings: unknown }).settings : parsed;
      const patch = portableSettings(inner);
      if (Object.keys(patch).length === 0) throw new Error('That file has no Cave Notes settings in it.');
      settings.set(patch);
      if (patch.dictionary !== undefined || patch.spellcheck !== undefined) applySpelling();
      if (patch.theme) applyTheme(patch.theme);
      sendToOthers(w, 'settings:changed', patch);
      return patch;
    },
    async setHeaderColor(color) {
      const i = info();
      if (!i) return;
      i.header = color && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : null;
      paintHeader(i);
    },
  };
};

function contains(b: { x: number; y: number; width: number; height: number }, p: { x: number; y: number }): boolean {
  return p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
}

/** Calls that move, rename or undo pages: logged in full (start, end, how long, and a reminder every 3 s while one is still waiting). */
const MOVE_METHODS = new Set(['planMove', 'applyPlan', 'undoLast']);
let moveCallNo = 0;

async function loggedMoveCall(worker: WorkerClient, method: string, args: unknown[], root: string): Promise<unknown> {
  const n = ++moveCallNo;
  const who = `${method} #${n} (${path.basename(root)})`;
  const brief = (a: unknown): string => {
    if (a && typeof a === 'object' && 'move' in a) {
      const p = a as { id?: string; move: { from: string; to: string }; summary?: unknown };
      return `plan ${p.id ?? ''} ${p.move.from} -> ${p.move.to} ${JSON.stringify(p.summary ?? {})}`;
    }
    return JSON.stringify(a);
  };
  log.info(`move: ${who} sent to its worker (pid ${worker.pid ?? '?'}) args=${args.map(brief).join(' ')}`);
  const t0 = performance.now();
  const beat = setInterval(() => {
    const others = worker.waiting().filter((w) => w.method !== method);
    log.warn(`move: ${who} still waiting after ${Math.round((performance.now() - t0) / 1000)} s; the worker also has ${others.length} other call(s) waiting${others.length ? ` [${others.map((w) => `${w.method} ${w.ms} ms`).join(', ')}]` : ''}`);
  }, 3000);
  try {
    const v = await worker.call(method, args);
    log.info(`move: ${who} answered after ${Math.round(performance.now() - t0)} ms`);
    return v;
  } catch (e) {
    const err = e as Error & { code?: string };
    log.error(`move: ${who} FAILED after ${Math.round(performance.now() - t0)} ms: ${err.code ?? ''} ${err.message}`);
    throw e;
  } finally {
    clearInterval(beat);
  }
}

/**
 * A call that comes from a window's own page: not from a frame inside it (a ```html block, a preview) and not from a page
 * the window was made to go to. The bridge is only given to the window's own page, so this is a second lock on that door.
 */
function fromWindow(e: Electron.IpcMainInvokeEvent): boolean {
  const f = e.senderFrame;
  return !!f && f === e.sender.mainFrame && f.url.startsWith('file://');
}

function registerIpc(): void {
  const fail = (e: unknown, what = ''): Envelope<unknown> => {
    const w = wireError(e);
    // expected, user-level errors stay quiet; anything else is worth a line
    if (!['NOT_FOUND', 'COLLISION', 'INVALID_NAME', 'MOVE_INTO_SELF', 'STALE'].includes(w.code ?? '')) log.warn(`${what} failed: ${w.code ?? ''} ${w.message}`);
    return { ok: false, error: w };
  };
  const bad = (method: string): Error => Object.assign(new Error(`Unknown method ${method}`), { code: 'BAD_METHOD' });

  ipcMain.handle('cave:main', async (e, method: string, args: unknown[]): Promise<Envelope<unknown>> => {
    try {
      if (!fromWindow(e)) throw Object.assign(new Error('Only the window itself may ask'), { code: 'BAD_SENDER' });
      if (!(MAIN_METHODS as readonly string[]).includes(method)) throw bad(method);
      const api = mainApiFor(BrowserWindow.fromWebContents(e.sender)) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
      const fn = api[method];
      if (!fn) throw bad(method);
      const t0 = performance.now();
      const value = await fn(...(Array.isArray(args) ? args : []));
      const ms = Math.round(performance.now() - t0);
      if (ms > 750) log.warn(`main.${method} was slow: ${ms} ms`);
      return { ok: true, value };
    } catch (err) {
      return fail(err, `main.${method}`);
    }
  });

  // Workspace calls go to the worker of the workspace named by the last argument of invoke.
  ipcMain.handle('cave:ws', async (e, method: string, args: unknown[], root?: string): Promise<Envelope<unknown>> => {
    try {
      if (!fromWindow(e)) throw Object.assign(new Error('Only the window itself may ask'), { code: 'BAD_SENDER' });
      if (!(WORKER_METHODS as readonly string[]).includes(method)) throw bad(method);
      if (typeof root !== 'string') throw Object.assign(new Error('No workspace given'), { code: 'NO_WORKSPACE' });
      const a = attached.get(path.resolve(root));
      const worker = workerFor(root);
      // Several windows share a worker: the first to open the workspace opens it, the others get the same answer,
      // and it is closed when the last window detaches (see detach), not when one of them lets go.
      if (method === 'openWorkspace' && a) {
        if (!a.opened) {
          // a single file is opened as its folder with just that file in it; the answer names the file as the root again
          const given = Array.isArray(args) ? args : [];
          const callArgs = a.file
            ? [a.scope, { file: a.file, dataDir: dataDirFor(a.root), notes: noteTypesNow() }]
            : a.docs
            ? [a.root, { docs: true, dataDir: dataDirFor(a.root), notes: DOCS_NOTES, firstDay: settings.get().firstDayOfWeek }]
            : a.config
            ? [a.root, { config: true, dataDir: dataDirFor(a.root), notes: CONFIG_NOTES, firstDay: settings.get().firstDayOfWeek }]
            : [given[0], { dataDir: dataDirFor(a.root), notes: noteTypesNow(), deviceName: settings.get().deviceName, firstDay: settings.get().firstDayOfWeek, globalDir: globalDir(), globalsEnabled: settings.get().globalsEnabled, appConfigDir: appConfigDir(), shippedDefaultsDir: shippedDefaultsDir(), safeMode: SAFE_MODE }];
          a.opened = (worker.call('openWorkspace', callArgs) as Promise<WorkspaceInfo>).then((r) => (a.file ? { ...r, root: a.root } : r)).catch((err) => {
            a.opened = null;
            throw err;
          });
          return { ok: true, value: await a.opened };
        }
        const info = await a.opened;
        const ready = a.lastStatus?.state === 'ready' ? a.lastStatus.pages : undefined;
        return { ok: true, value: { ...info, ...(ready !== undefined ? { indexed: ready } : {}) } };
      }
      if (method === 'closeWorkspace') return { ok: true, value: undefined };
      if (MOVE_METHODS.has(method)) return { ok: true, value: await loggedMoveCall(worker, method, Array.isArray(args) ? args : [], root) };
      return { ok: true, value: await worker.call(method, Array.isArray(args) ? args : []) };
    } catch (err) {
      return fail(err, `ws.${method}${typeof root === 'string' ? ` (${path.basename(root)})` : ''}`);
    }
  });
}

// ---------------------------------------------------------------- diagnostics

function setVerbose(on: boolean): void {
  const level: Level = on ? 'debug' : 'info';
  setLogLevel(level);
  try {
    if (on) fs.writeFileSync(VERBOSE_MARK, 'debug\n');
    else fs.rmSync(VERBOSE_MARK, { force: true });
  } catch {
    /* the level still applies to this session */
  }
  for (const w of workers.values()) w.setLogLevel(level);
  log.info(`verbose logging ${on ? 'ON' : 'off'}`);
}

/** Last `n` lines of the log file. */
function logTail(n: number): string {
  const f = logFile();
  if (!f) return '(no log file)';
  try {
    return fs.readFileSync(f, 'utf8').split('\n').slice(-n - 1).join('\n');
  } catch {
    return '(log unreadable)';
  }
}

/** Everything useful for a bug report in one block of text, on the clipboard. No note text, only paths and numbers. */
async function copyDiagnostics(): Promise<void> {
  const s = settings.get();
  const metrics = app.getAppMetrics().map((m) => `  ${m.type}${m.name ? ` "${m.name}"` : ''} pid=${m.pid} cpu=${m.cpu.percentCPUUsage.toFixed(1)}% mem=${Math.round(m.memory.workingSetSize / 1024)} MB`);
  const open = [...attached.values()].map((a) => `  ${a.root} windows=${[...a.windows].join(',')} index=${a.lastStatus ? `${a.lastStatus.state}/${a.lastStatus.pages}` : '?'} waiting-calls=${JSON.stringify(workers.get(a.root)?.waiting() ?? [])}`);
  const text = [
    `Cave Notes ${app.getVersion()}  electron ${process.versions.electron}  chrome ${process.versions.chrome}  node ${process.versions.node}`,
    `${process.platform} ${process.arch}  session=${process.env.XDG_SESSION_TYPE ?? '?'}  desktop=${process.env.XDG_CURRENT_DESKTOP ?? '?'}  flatpak=${!!process.env.FLATPAK_ID}`,
    `userData=${app.getPath('userData')}  log=${logFile()}  level=${logLevel()}`,
    `settings: scanAuto=${s.scanAuto} scanFolders=${JSON.stringify(s.scanFolders)} found=${s.found.length} windows=${JSON.stringify(s.windows)}`,
    `open workspaces:\n${open.join('\n') || '  (none)'}`,
    `processes:\n${metrics.join('\n')}`,
    `--- last 250 log lines ---`,
    logTail(250),
  ].join('\n');
  clipboard.writeText(text);
  log.info('diagnostic report copied to the clipboard');
  const w = focusedInfo()?.win;
  if (w) void dialog.showMessageBox(w, { type: 'info', message: 'Diagnostic report copied', detail: 'Paste it into your bug report. It holds versions, settings, open workspaces and the last lines of the log; it never contains note text.' });
}

/** Every 30 s: which process is using CPU? A busy one is named in the log, so "Electron uses lots of CPU" has an answer. */
function startMetrics(): void {
  let busy = 0;
  const t = setInterval(() => {
    const ms = app.getAppMetrics();
    const hot = ms.filter((m) => m.cpu.percentCPUUsage >= 25);
    if (hot.length > 0) {
      busy++;
      const desc = hot.map((m) => `${m.type}${m.name ? ` "${m.name}"` : ''} pid=${m.pid} ${m.cpu.percentCPUUsage.toFixed(0)}%`).join('; ');
      const extra = busy % 4 === 1 ? ` | all: ${ms.map((m) => `${m.type}:${m.cpu.percentCPUUsage.toFixed(0)}%/${Math.round(m.memory.workingSetSize / 1024)}MB`).join(' ')}` : '';
      log.warn(`HIGH CPU (sample ${busy} in a row): ${desc}${extra}`);
    } else {
      if (busy > 0) log.info(`cpu back to normal after ${busy} busy sample(s)`);
      busy = 0;
      log.debug(`processes: ${ms.map((m) => `${m.type}${m.name ? `(${m.name})` : ''}:${m.cpu.percentCPUUsage.toFixed(0)}%/${Math.round(m.memory.workingSetSize / 1024)}MB`).join(' ')}`);
    }
  }, 30_000);
  t.unref();
}

// ---------------------------------------------------------------- menu

function buildMenu(): void {
  // menu commands go to the window they were chosen in
  const asWin = (bw: unknown): BrowserWindow | null => (bw instanceof BrowserWindow ? bw : null);
  const menuEvent = (name: string) => (_item: unknown, bw: unknown) => sendTo(asWin(bw) ?? focusedInfo()?.win, name);
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        { label: 'New Window', accelerator: 'CmdOrCtrl+Shift+N', click: (_i, bw) => createWindow({ tabs: [], activeTab: 0 }, asWin(bw) ?? focusedInfo()?.win ?? null) },
        { label: 'Open Folder…', accelerator: 'CmdOrCtrl+O', click: menuEvent('menu:open-folder') },
        { label: 'New Page', accelerator: 'CmdOrCtrl+N', click: menuEvent('menu:new-page') },
        { label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: menuEvent('menu:new-tab') },
        { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: menuEvent('menu:close-tab') },
        { type: 'separator' },
        { label: 'Preferences…', accelerator: 'CmdOrCtrl+,', click: menuEvent('menu:preferences') },
        { type: 'separator' },
        { label: 'Undo Last Move or Rename', click: menuEvent('menu:undo-move') },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    {
      label: 'View',
      submenu: [
        { label: 'Toggle Page Sidebar', accelerator: 'F9', click: menuEvent('menu:toggle-left') },
        { label: 'Toggle Outline Sidebar', accelerator: 'Shift+F9', click: menuEvent('menu:toggle-right') },
        { label: 'Export Page…', accelerator: 'CmdOrCtrl+Shift+E', click: menuEvent('menu:export') },
        { label: 'Toggle Light/Dark', accelerator: 'CmdOrCtrl+Shift+L', click: menuEvent('menu:toggle-theme') },
        { label: 'Next Tab', accelerator: 'CmdOrCtrl+PageDown', click: menuEvent('menu:next-tab') },
        { label: 'Previous Tab', accelerator: 'CmdOrCtrl+PageUp', click: menuEvent('menu:prev-tab') },
        { type: 'separator' },
        { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' },
        { type: 'separator' },
        // developer mode only: the developer tools (Ctrl+Shift+I, and F12 through an item that is not shown)
        ...(settings.get().developerMode
          ? [
              { label: 'Developer Tools', accelerator: 'CmdOrCtrl+Shift+I', click: (_i: unknown, bw: unknown) => asWin(bw)?.webContents.toggleDevTools() },
              { label: 'Developer Tools (F12)', accelerator: 'F12', visible: false, click: (_i: unknown, bw: unknown) => asWin(bw)?.webContents.toggleDevTools() },
            ]
          : []),
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Documentation', accelerator: 'F1', click: menuEvent('menu:documentation') },
        { label: 'Keyboard Shortcuts', accelerator: 'CmdOrCtrl+/', click: menuEvent('menu:shortcuts') },
        { type: 'separator' },
        { label: 'Copy Diagnostic Report', click: () => void copyDiagnostics() },
        { label: 'View Logs…', click: menuEvent('menu:logs') },
        { label: 'Open Log Folder', click: () => void shell.openPath(LOG_DIR) },
        {
          label: 'Verbose Logging',
          type: 'checkbox',
          checked: logLevel() === 'debug' || logLevel() === 'trace',
          click: (item) => setVerbose(item.checked),
        },
        { type: 'separator' },
        { label: 'About Cave Notes', click: menuEvent('menu:about') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------- windows

/**
 * Open a window showing `state`'s tabs. `from` is the window it comes from (the new one is placed a little
 * down and to the right of it, and starts at its size); `where` puts it exactly.
 */
/** Is a good part of the window's title bar on a screen (a screen may be gone since, or set up otherwise)? */
function onAScreen(f: { x?: number; y?: number; width: number }): boolean {
  if (f.x === undefined || f.y === undefined) return false;
  const top = { x: f.x + 40, y: f.y + 10, width: Math.max(1, Math.min(f.width - 80, 200)), height: 20 };
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return top.x < a.x + a.width && top.x + top.width > a.x && top.y < a.y + a.height && top.y + top.height > a.y;
  });
}

function createWindow(state: WindowState, from: BrowserWindow | null = null, where?: Partial<Rectangle>): BrowserWindow {
  const s = settings.get();
  const t = THEMES[s.theme];
  const native = !!process.env.CAVE_NATIVE_FRAME;
  const base = from && !from.isDestroyed() ? from.getBounds() : null;
  // a window of the last session comes back with its own size, place and state
  const own = !from && !where ? state.frame : undefined;
  const size = { width: where?.width ?? base?.width ?? own?.width ?? s.bounds?.width ?? 1280, height: where?.height ?? base?.height ?? own?.height ?? s.bounds?.height ?? 820 };
  const pos = where?.x !== undefined && where.y !== undefined ? { x: where.x, y: where.y } : base ? { x: base.x + 28, y: base.y + 28 } : own?.x !== undefined && own.y !== undefined && onAScreen(own) ? { x: own.x, y: own.y } : {};
  const w = new BrowserWindow({
    ...size,
    ...pos,
    minWidth: 300,
    minHeight: 360,
    show: false,
    title: 'Cave Notes',
    backgroundColor: t.bg,
    ...(fs.existsSync(WINDOW_ICON) ? { icon: WINDOW_ICON } : {}),
    ...(native ? {} : { titleBarStyle: 'hidden' as const, titleBarOverlay: overlayOf(s.theme, null) }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  const info: WinInfo = { win: w, state: { tabs: state.tabs.map((x) => ({ ...x })), activeTab: state.activeTab, ...(state.files ? { files: state.files } : {}) }, allowClose: false, header: null, ...(own ? { frame: { ...own } } : {}) };
  const id = w.id;
  wins.set(id, info);
  log.info(`window ${id} created with ${state.tabs.length} tab(s): ${state.tabs.map((t) => t.root).join(', ') || '(none)'}`);
  persistWindows();
  const wl = log.as(`win ${id}`);
  w.webContents.on('console-message', (e) => {
    const lv = e.level === 'error' ? 'error' : e.level === 'warning' ? 'warn' : 'debug';
    wl[lv](`console: ${e.message}${e.sourceId ? ` (${e.sourceId.split('/').pop()}:${e.lineNumber})` : ''}`);
  });
  w.webContents.on('render-process-gone', (_e, d) => {
    wl.error(`the window's renderer process is gone: reason=${d.reason} exitCode=${d.exitCode}`);
    if (d.reason !== 'clean-exit' && d.reason !== 'killed') offerRecovery(w, `The window's process stopped (${d.reason}).`);
  });
  w.on('unresponsive', () => wl.error('window became UNRESPONSIVE (its renderer is not handling events)'));
  w.on('responsive', () => wl.warn('window is responsive again'));
  w.webContents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    wl.error(`failed to load ${url}: ${code} ${desc}`);
    if (isMainFrame && code !== -3) offerRecovery(w, `The window's page could not be loaded (${desc}).`);
  });
  nativeTheme.themeSource = s.theme;
  w.setMenuBarVisibility(false);
  w.once('ready-to-show', () => w.show());
  watchWindow(w);
  void w.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  w.webContents.setWindowOpenHandler(({ url }) => {
    void mainApiFor(w).openExternal(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) {
      e.preventDefault();
      void mainApiFor(w).openExternal(url);
    }
  });
  // a frame in the window (a ```html block) never goes anywhere but its own address: not even a link the person clicks
  w.webContents.on('will-frame-navigate', (e) => {
    if (e.isMainFrame || subframeNavigationAllowed(e.url)) return;
    e.preventDefault();
    log.warn(`a frame in the window tried to go to ${e.url.slice(0, 200)}: refused`);
  });

  // Remember the size and whether the window was maximized or full screen: each window its own (for the next start),
  // and the last one changed for a new window. The size kept is the un-maximized one, so un-maximizing after a restart
  // goes back to it. A window made from another (a dragged-out tab, a new window) does not start maximized: it is placed
  // exactly where it was asked to be.
  const rememberBounds = (): void => {
    if (w.isDestroyed()) return;
    const full = w.isFullScreen();
    const maximized = w.isMaximized();
    const { x, y, width, height } = full || maximized ? w.getNormalBounds() : w.getBounds();
    if (!width || !height) return;
    const i = wins.get(id);
    if (i) {
      const was = i.frame;
      i.frame = { width, height, x, y, ...(maximized ? { maximized: true } : {}), ...(full ? { full: true } : {}) };
      if (JSON.stringify(was) !== JSON.stringify(i.frame) && !quitting && !freezeWindowList) persistWindows();
    }
    if (full) return;
    const cur = settings.get();
    if (cur.bounds?.width !== width || cur.bounds?.height !== height || cur.maximized !== maximized) settings.set({ bounds: { width, height }, maximized });
  };
  let boundsTimer: NodeJS.Timeout | null = null;
  const soon = (): void => {
    if (boundsTimer) clearTimeout(boundsTimer);
    boundsTimer = setTimeout(rememberBounds, 400);
  };
  w.on('resize', soon);
  w.on('maximize', soon);
  w.on('unmaximize', soon);
  w.on('move', soon);
  w.on('enter-full-screen', soon);
  w.on('leave-full-screen', soon);
  w.on('close', rememberBounds);
  if (own ? own.maximized : s.maximized && !from && !where) w.maximize();
  if (own?.full) w.setFullScreen(true);

  // Give the renderer a chance to save before the window goes away.
  w.on('close', (e) => {
    if (info.allowClose) return;
    e.preventDefault();
    sendTo(w, 'app:before-close');
    setTimeout(() => {
      if (!w.isDestroyed()) wl.warn('the window did not finish saving within 4 s; closing it anyway (its page may be stuck)');
      info.allowClose = true;
      if (!w.isDestroyed()) w.close();
    }, 4000);
  });
  w.on('closed', () => {
    const watch = windowWatch.get(id);
    if (watch) clearTimeout(watch);
    windowWatch.delete(id);
    const others = wins.size - 1;
    const gone = wins.get(id);
    const goneState = gone && gone.state.tabs.length > 0 ? gone.state : gone?.lastState;
    if (goneState && !freezeWindowList) {
      const now = Date.now();
      while (recentlyClosed.length > 0 && now - recentlyClosed[0]!.at > RECENTLY_CLOSED_MS) recentlyClosed.shift();
      recentlyClosed.push({ state: { tabs: goneState.tabs.map((t) => ({ ...t })), activeTab: goneState.activeTab, ...(gone?.frame ? { frame: gone.frame } : {}) }, at: now });
    }
    wins.delete(id);
    log.info(`window ${id} closed (${others} left, quitting=${quitting})`);
    // A window the person closes is not brought back at the next start; when the app is quitting, every window is.
    // (A kill/SIGTERM closes windows one after another: that must not be mistaken for the person closing them.)
    if (!quitting && !freezeWindowList && others > 0) persistWindows();
    for (const root of [...attached.keys()]) void detach(root, id);
  });
  return w;
}

// ---------------------------------------------------------------- startup

const gotLock = PRESENT_FILE ? true : app.requestSingleInstanceLock();
if (!gotLock) app.quit();

/** Folders and Markdown files named on a command line (relative ones are taken from `cwd`). */
function launchArgs(argv: string[], cwd: string = process.cwd()): { folders: string[]; files: string[] } {
  const folders: string[] = [];
  const files: string[] = [];
  for (const a of argv.slice(1)) {
    if (a.startsWith('-')) continue;
    const abs = path.resolve(cwd, a);
    if (abs === app.getAppPath()) continue;
    try {
      const st = fs.statSync(abs);
      if (st.isDirectory()) folders.push(abs);
      else if (st.isFile() && isNotePath(abs)) files.push(abs);
    } catch {
      /* not a path */
    }
  }
  return { folders, files };
}

app.on('second-instance', (_e, argv, cwd) => {
  const { folders, files } = launchArgs(argv, cwd);
  if (wins.size === 0 && folders.length === 0 && files.length === 0) {
    openFromBackground(); // started again while only the automations were running: show the app
    return;
  }
  const inWindow = settings.get().openExternal === 'window';
  const current = focusedInfo()?.win ?? null;
  // preference: everything handed to the running app goes into a window of its own...
  if ((folders.length > 0 || files.length > 0) && (inWindow || (folders.length > 0 && !current))) {
    createWindow({ tabs: folders.map((d) => ({ root: d, path: null })), activeTab: 0, files }, current);
    return;
  }
  // ...or into new tabs of the window in front
  if (folders.length > 0) {
    for (const d of folders) {
      settings.remember(d, true);
      sendTo(current, 'window:adopt-tab', { root: d, path: null });
    }
    if (current) {
      if (current.isMinimized()) current.restore();
      current.focus();
    }
    if (files.length === 0) return;
  }
  if (files.length > 0) {
    for (const f of files) {
      // a file inside a workspace that is already open opens in that workspace; any other opens on its own
      const root = workspaceOf(f);
      const holder = root && !attached.get(root)?.file ? [...(attached.get(root)?.windows ?? [])][0] : undefined;
      const target = (holder !== undefined ? wins.get(holder)?.win : null) ?? focusedInfo()?.win ?? null;
      sendTo(target, 'window:open-file', { path: f });
      if (target) {
        if (target.isMinimized()) target.restore();
        target.focus();
      }
    }
    return;
  }
  const w = focusedInfo()?.win;
  if (w) {
    if (w.isMinimized()) w.restore();
    w.focus();
  }
});

/**
 * Put the launcher and icons into ~/.local/share on first run, so the app is in the application grid and in "Open With" for
 * Markdown files, and fix them when the app has moved. The AppImage ($APPIMAGE is set by its runtime) is started by its
 * file; an unpacked build by its executable. Only on Linux. A source checkout run in development (`npm start`) does NOT
 * register anything: only an installed app (the AppImage or a packaged build) does. `--install-desktop-integration` still
 * forces it for a checkout, and `--remove-desktop-integration` undoes it.
 */
function setupDesktopIntegration(): boolean {
  if (process.platform !== 'linux') return false;
  const appImage = process.env.APPIMAGE;
  const command = appImage ? undefined : app.isPackaged ? [process.execPath] : [process.execPath, app.getAppPath()];
  const optOutFile = path.join(app.getPath('userData'), 'no-desktop-integration');
  try {
    if (process.argv.includes('--remove-desktop-integration')) {
      const gone = removeIntegration();
      fs.writeFileSync(optOutFile, 'remove this file to let the AppImage install its launcher again\n');
      log.info(`desktop integration removed (${gone.length} file(s)); it will not be installed again`);
      app.quit();
      return true;
    }
    const forced = process.argv.includes('--install-desktop-integration');
    if (forced) fs.rmSync(optOutFile, { force: true });
    if (!appImage && !app.isPackaged && !forced) {
      log.info('desktop integration: skipped (running from source; install the app, or pass --install-desktop-integration)');
      return false;
    }
    const result = integrate({ appImage, ...(command ? { command } : {}), iconsDir: path.join(__dirname, 'icons'), version: app.getVersion(), optOutFile });
    log.info(`desktop integration: ${result} (${appImage ?? command?.join(' ')})`);
  } catch (e) {
    log.warn(`desktop integration failed: ${(e as Error).message}`);
  }
  return false;
}

/** The updater: set up once the settings are loaded (see start-up below). */
let updates: UpdateManager;

/** The variant the running AppImage was built with: a file written into it when it was packed, else its file name. */
function runningVariant(appImage: string | null): ReturnType<typeof variantOf> {
  let marker: string | null = null;
  try {
    marker = fs.readFileSync(path.join(process.resourcesPath, 'appimage-variant'), 'utf8');
  } catch {
    /* an older build, or not an AppImage */
  }
  return variantOf(appImage ? path.basename(appImage) : '', marker);
}

/**
 * Start again from the AppImage's own path (the copy inside the mounted image goes away when this process ends).
 *
 * `app.relaunch()` starts the new process the moment this one exits, which can be before this one has let go of the single
 * instance lock: the new one then finds "another Cave Notes" running, hands over its arguments and quits, so the app just closed.
 * So the lock is given up first, and an AppImage is started by a small detached shell that waits a moment (until this process
 * and its mount are gone) and then runs the new file.
 */
function restartForUpdate(extraArgs: string[] = []): void {
  const appImage = process.env.APPIMAGE;
  log.info(`restarting${appImage ? ` from ${appImage}` : ''}`);
  app.releaseSingleInstanceLock();
  if (appImage && path.isAbsolute(appImage)) {
    try {
      // what the old AppImage runtime put in the environment describes the old mount: the new runtime sets its own
      const env = { ...process.env };
      for (const k of ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD', 'APPIMAGE_SILENT_INSTALL']) delete env[k];
      const child = spawn('/bin/sh', ['-c', 'sleep 1; exec "$0" "$@"', appImage, ...extraArgs], { detached: true, stdio: 'ignore', env });
      child.on('error', (e) => log.warn(`restart: could not start ${appImage}: ${e.message}`));
      child.unref();
    } catch (e) {
      log.warn(`restart: ${(e as Error).message}; trying the ordinary relaunch`);
      app.relaunch({ execPath: appImage, args: extraArgs });
    }
  } else app.relaunch(extraArgs.length ? { args: [...process.argv.slice(1).filter((a) => a !== '--safe-mode'), ...extraArgs] } : {});
  app.quit();
}

app.whenReady().then(() => {
  if (PRESENT_FILE) {
    void runPresentationProcess(PRESENT_FILE);
    return;
  }
  if (SELF_TEST) {
    void runAppSelfTest();
    return;
  }
  settings = new SettingsStore(path.join(app.getPath('userData'), 'settings.json'));
  const appImagePath = process.env.APPIMAGE && path.isAbsolute(process.env.APPIMAGE) ? process.env.APPIMAGE : null;
  updates = new UpdateManager({
    version: app.getVersion(),
    appImage: appImagePath,
    variant: runningVariant(appImagePath),
    // the earlier version is kept next to the AppImage, where it can be seen and started
    backupDir: appImagePath ? path.dirname(appImagePath) : path.join(app.getPath('userData'), 'previous-appimage'),
    selfTest: (file) => runSelfTest(file),
    skipVersion: () => readSkipVersion(STATE_DIR),
    installed: ({ from, to, appImage }) => {
      try {
        writePreviousIndex(STATE_DIR, path.dirname(appImage));
        writePending(STATE_DIR, { from, to, appImage });
      } catch (e) {
        log.warn(`could not write the failsafe notes: ${(e as Error).message}`);
      }
    },
    settings: () => settings.get(),
    remember: (patch) => settings.set(patch),
    fetch: (url, init) => net.fetch(url, init) as never,
    emit: (st) => {
      for (const i of wins.values()) sendTo(i.win, 'app:update', st);
    },
  });
  updates.start();
  if (appImagePath) {
    try {
      writePreviousIndex(STATE_DIR, path.dirname(appImagePath));
    } catch {
      /* the notes for AppRun are a convenience */
    }
  }
  const s0 = settings.get();
  applySpelling();
  log.info(`=== Cave Notes ${app.getVersion()} starting: electron ${process.versions.electron}, ${process.platform} ${process.arch}, pid ${process.pid}, log level ${logLevel()}`);
  log.info(`saved session: ${s0.windows.length} window(s) [${s0.windows.map((w) => `${w.tabs.length} tab(s)`).join(', ')}]; scanAuto=${s0.scanAuto} scanFolders=${s0.scanFolders.length || 'home'}`);
  watchEventLoop(300);
  startMetrics();
  if (setupDesktopIntegration()) return; // asked only to remove the launcher
  app.on('child-process-gone', (_e, d) => log.error(`child process gone: type=${d.type} reason=${d.reason} exitCode=${d.exitCode} name=${d.name ?? ''}`));

  void pruneStaleWorkspaces().catch(() => undefined);
  app.on('browser-window-focus', () => void pruneStaleWorkspaces().catch(() => undefined));

  // Look for workspaces in the background a little after start, then every half hour.
  if (s0.scanAuto) setTimeout(() => void scanNow().catch(() => undefined), 4000);
  setInterval(() => {
    if (settings.get().scanAuto) void scanNow().catch(() => undefined);
  }, 30 * 60 * 1000).unref();

  // Every window of the last session comes back. Older versions had one window, whose tabs were kept in the settings.
  let states: WindowState[] = s0.windows.map((x) => ({ tabs: x.tabs, activeTab: x.activeTab, ...(x.frame ? { frame: x.frame } : {}) }));
  if (states.length === 0) {
    const legacy = s0.tabs.length > 0 ? s0.tabs : s0.lastWorkspace ? [{ root: s0.lastWorkspace, path: null }] : [];
    states = [{ tabs: legacy, activeTab: s0.activeTab }];
  }

  // A folder given on the command line (or CAVE_OPEN) is opened at startup, in a tab of its own that is the one shown.
  const launch = launchArgs(process.argv);
  const requested = process.env.CAVE_OPEN && fs.existsSync(process.env.CAVE_OPEN) && fs.statSync(process.env.CAVE_OPEN).isDirectory() ? [path.resolve(process.env.CAVE_OPEN)] : launch.folders;
  if (requested.length > 0) {
    const first = states[0]!;
    let tabs = first.tabs;
    for (const root of requested) {
      settings.remember(root, true);
      tabs = tabs.filter((t) => t.root !== root);
      tabs = [...tabs, { root, path: null }];
    }
    states[0] = { ...first, tabs, activeTab: tabs.length - 1 };
  }
  if (launch.files.length > 0) states[0] = { ...states[0]!, files: launch.files };

  // cave-asset://<workspace id>/<workspace-relative path>: images and attachments inside an open workspace only.
  protocol.handle('cave-asset', (req) => {
    const abs = assetFileOf(req.url);
    return abs ? net.fetch(pathToFileURL(abs).toString()) : new Response('Not found', { status: 404 });
  });
  protocol.handle(FRAME_SCHEME, (req) => frames.respond(req.url));

  registerIpc();
  buildMenu();
  // Started with --background (for example at login): no window, only the automations of the workspaces open last time.
  if (process.argv.includes('--background') && s0.automationBackground) {
    const roots = [...new Set(states.flatMap((x) => x.tabs.map((t) => t.root)))].filter((r) => fs.existsSync(r) && fs.statSync(r).isDirectory());
    log.info(`starting in the background for ${roots.length} workspace(s)`);
    void Promise.all(roots.map((r) => openForAutomations(r))).then(() => {
      if (backgroundRoots().length > 0) ensureTray();
      setTimeout(maybeQuitIdle, 90_000).unref();
    });
    return;
  }
  let first: BrowserWindow | null = null;
  // The list of windows is rewritten once they all exist, not after each one (that would briefly say "one window").
  freezeWindowList = true;
  for (const st of states) {
    // each comes back as it was; an older session, without that, has the others stepped down from the first
    const w = createWindow(st, null, first && !st.frame ? { x: (first.getBounds().x ?? 0) + 28 * wins.size, y: (first.getBounds().y ?? 0) + 28 * wins.size } : undefined);
    first ??= w;
  }
  freezeWindowList = false;
  persistWindows();

  // E2E / development hook: a script that drives the first window (see e2e/).
  const script = process.env.CAVE_E2E;
  if (script && first) {
    const win = first;
    win.webContents.once('did-finish-load', () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      void require(path.resolve(script))({ win, app, send: (name: string, payload?: unknown) => sendTo(win, name, payload), settings, mainApi: mainApiFor(win), wins, createWindow });
    });
  }
});

// Quitting: every window gets the chance to save first, then the app ends once they are all closed.
// A kill from a terminal (SIGTERM/SIGINT/SIGHUP) is a quit like any other: keep the windows as they are for the next start.
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
  process.on(sig, () => {
    log.info(`received ${sig}: quitting, keeping the ${wins.size} open window(s) for the next start`);
    persistWindows(true);
    freezeWindowList = true;
    settings?.flush();
    quitting = true;
    for (const i of wins.values()) i.allowClose = true;
    app.quit();
  });
}

app.on('before-quit', (e?: Electron.Event) => {
  if (PRESENT_FILE) return;
  currentShow?.stop();
  log.info(`before-quit (${wins.size} window(s))`);
  // also when no window is left: the last one was closed a moment ago, which is what made the app quit
  if (!quitting) persistWindows(true);
  if (!quitting && wins.size > 0 && e) {
    quitting = true;
    e.preventDefault();
    for (const i of wins.values()) sendTo(i.win, 'app:before-close');
    setTimeout(() => {
      for (const i of wins.values()) i.allowClose = true;
      app.quit();
    }, 4000);
    return;
  }
  quitting = true;
  settings?.flush();
  for (const w of workers.values()) w.kill();
});
app.on('window-all-closed', () => {
  if (PRESENT_FILE) return; // the presentation process quits when its show ends
  // Automations that run on a clock keep the app alive in the background, when the person allowed that.
  if (!quitting && settings.get().automationBackground && backgroundRoots().length > 0) {
    log.info(`all windows closed; staying in the background for the automations of ${backgroundRoots().length} workspace(s)`);
    ensureTray();
    return;
  }
  app.quit();
});
