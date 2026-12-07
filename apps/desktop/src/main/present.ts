import { BrowserWindow, screen } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { log } from '../shared/log';

/**
 * A screen, said so that another process can find the same one: Wayland and X11 number screens differently, and under
 * X11 their positions may be in device pixels where Wayland's are not. So it is found again by its place among the
 * screens (left to right, then top to bottom), then by its name, and only then by where it is.
 */
export interface ScreenRef {
  index: number;
  count: number;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
}

const ordered = (all: Electron.Display[]): Electron.Display[] => [...all].sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);

export function refOf(d: Electron.Display, all: Electron.Display[] = screen.getAllDisplays()): ScreenRef {
  const list = ordered(all);
  return { index: list.findIndex((x) => x.id === d.id), count: list.length, label: d.label ?? '', bounds: { ...d.bounds } };
}

export function resolveRef(ref: ScreenRef | null | undefined, all: Electron.Display[] = screen.getAllDisplays()): Electron.Display | undefined {
  if (!ref) return undefined;
  const list = ordered(all);
  if (list.length === ref.count && list[ref.index]) return list[ref.index];
  if (ref.label) {
    const named = list.find((d) => d.label === ref.label);
    if (named) return named;
  }
  return list.find((d) => d.bounds.x === ref.bounds.x && d.bounds.y === ref.bounds.y);
}

export interface ShowRequest {
  /** the slides, pictures already inside */
  html: string;
  presenterHtml: string | null;
  /** where the slides go; the screen the window opens on when it cannot be placed */
  audience: Electron.Display;
  /** where the presenter's window goes */
  presenter: Electron.Display;
  /** called once the windows are up */
  onShown?: () => void;
  /** called when the slide being shown changes (in the slides' window or the presenter's), with its number from 0 */
  onSlide?: (index: number) => void;
}

/**
 * A presentation that is running: `done` settles when its windows are gone, `stop` closes them, and `go` shows a slide
 * (from the app's own presenter pane).
 */
export interface Show {
  done: Promise<void>;
  stop: () => void;
  go: (index: number) => void;
}

/**
 * Show the slides full screen and, if asked, the presenter's window. The windows have no connection to the app: they say
 * what slide they are on by writing `CN:{...}` to their console, which is read here and passed to the other window. Every
 * handler (the keys that end the show, closing, the messages) is in place before anything is waited for, so nothing a
 * slow or failing step does can leave a window that will not close, or a second show beside the first.
 */
export function runShow(req: ShowRequest): Show {
  const wins: BrowserWindow[] = [];
  const temp: string[] = [];
  let stopped = false;
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => (resolveDone = r));
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    for (const w of wins) if (!w.isDestroyed()) w.destroy();
  };
  let left = 0;
  const finished = (): void => {
    if (--left > 0) return;
    for (const f of temp) fs.rmSync(f, { force: true });
    resolveDone();
  };

  /** Show slide `n` in every window but `except` (the one it came from), without their saying so again. */
  const tell = (n: number, except?: BrowserWindow): void => {
    for (const other of wins) if (other !== except && !other.isDestroyed()) void other.webContents.executeJavaScript(`window.cnGo && window.cnGo(${Math.trunc(n)})`).catch(() => undefined);
  };

  const make = (d: Electron.Display, full: boolean): BrowserWindow => {
    const area = d.bounds;
    const win = new BrowserWindow({
      x: full ? area.x : area.x + Math.round(area.width * 0.05),
      y: full ? area.y : area.y + Math.round(area.height * 0.05),
      width: full ? area.width : Math.round(area.width * 0.9),
      height: full ? area.height : Math.round(area.height * 0.9),
      frame: !full,
      backgroundColor: '#111111',
      autoHideMenuBar: true,
      show: false,
      title: full ? 'Presentation' : 'Presenter',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    win.setMenuBarVisibility(false);
    const i = wins.length;
    wins.push(win);
    left++;
    win.webContents.on('console-message', (...args: unknown[]) => {
      const first = args[0] as { message?: unknown } | undefined;
      const message = typeof first?.message === 'string' ? first.message : String(args[2] ?? '');
      if (!message.startsWith('CN:')) return;
      try {
        const m = JSON.parse(message.slice(3)) as { go?: number; exit?: boolean };
        if (m.exit) return stop();
        if (typeof m.go === 'number') {
          tell(Math.trunc(m.go), win);
          req.onSlide?.(Math.trunc(m.go));
        }
      } catch {
        /* not for us */
      }
    });
    win.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') stop();
    });
    // the slides' window going out of full screen (Esc, where the window manager takes that key itself) ends the show too
    if (full) win.on('leave-full-screen', () => stop());
    win.on('closed', () => {
      if (i === 0) stop();
      finished();
    });
    return win;
  };

  const load = async (win: BrowserWindow, html: string, full: boolean, d: Electron.Display): Promise<void> => {
    const file = path.join(os.tmpdir(), `cave-present-${process.pid}-${Date.now()}-${temp.length}.html`);
    temp.push(file);
    await fs.promises.writeFile(file, html);
    if (win.isDestroyed()) return;
    await win.loadFile(file).catch((e: unknown) => log.warn('present', `could not load the ${full ? 'slides' : 'presenter view'}: ${String(e)}`));
    if (win.isDestroyed()) return;
    win.show();
    // put on its screen again once shown: a window manager may place a new window by its own rules (under Wayland this
    // asks for nothing, and the window stays where the compositor put it)
    const a = d.bounds;
    if (full) win.setBounds(a);
    else win.setBounds({ x: a.x + Math.round(a.width * 0.05), y: a.y + Math.round(a.height * 0.05), width: Math.round(a.width * 0.9), height: Math.round(a.height * 0.9) });
    if (full) win.setFullScreen(true); // on the screen the window is on: its own (placed), or the one the compositor gave it
  };

  // both windows at once: the presenter's view does not wait for the slides
  const audience = make(req.audience, true);
  const presenter = req.presenterHtml ? make(req.presenter, false) : null;
  void Promise.all([load(audience, req.html, true, req.audience), presenter && req.presenterHtml ? load(presenter, req.presenterHtml, false, req.presenter) : null]).then(() => {
    if (stopped) return;
    if (!audience.isDestroyed()) audience.focus();
    req.onShown?.();
  });
  return { done, stop, go: (n) => tell(n) };
}
