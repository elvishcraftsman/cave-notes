import { PluginsMenu } from './PluginsMenu';
import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Controller } from '../controller';
import { Icon } from './icons';
import { narrow, drawerPane } from '../layout';
import { FloatingMenu, MenuItem, Popover } from './Overlays';
import { pageTitleOf } from '../paths';
import { PhoneTabCount, TabBar } from './TabBar';

const ws0 = (ctl: Controller): string => ctl.workspace.value?.root ?? '';

export function HeaderBar({ ctl }: { ctl: Controller }): JSX.Element {
  const [menu, setMenu] = useState(false);
  // the pages before (or after) the shown one in this tab, from a right-click on Back (or Forward)
  const [hist, setHist] = useState<{ dir: -1 | 1; x: number; y: number } | null>(null);
  const openHistory = (e: MouseEvent, dir: -1 | 1): void => {
    e.preventDefault();
    if (ctl.historyList(dir).length === 0) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setHist({ dir, x: r.left, y: r.bottom + 2 });
  };
  const [plug, setPlug] = useState(false);
  const [pres, setPres] = useState(false);
  const plugins = ctl.plugins.value;
  const root = ws0(ctl);
  useEffect(() => {
    void ctl.refreshPlugins();
  }, [root]);
  const s = ctl.settings.value;
  const ws = ctl.workspace.value;
  const single = ctl.activeSingle.value;
  const close = (): void => setMenu(false);
  // a narrow window has one drawer for the pages, the outline, the links and the menu (a single page has no drawer)
  const drawer = narrow.value && !!ws && !single;
  const run = (fn: () => void) => (): void => {
    close();
    fn();
  };

  return (
    <header class={`headerbar ${ctl.headerColor.value ? 'tinted' : ''}`} style={ctl.headerColor.value ? { '--headerbar-bg': ctl.headerColor.value } : undefined}>
      <div class="headerbar-inner">
        <div class="hb-group">
          {ctl.caps.keyboardAndMouse && (
            <div class="nav-buttons">
            <button class="icon-button" title="Back in this tab (Alt+Left); right-click for the pages before" aria-label="Back" disabled={!ctl.canGoBack.value} onClick={() => void ctl.stepHistory(-1)} onContextMenu={(e) => openHistory(e, -1)}>
              <Icon name="chevron" class="flip" />
            </button>
            <button class="icon-button" title="Forward in this tab (Alt+Right); right-click for the pages after" aria-label="Forward" disabled={!ctl.canGoForward.value} onClick={() => void ctl.stepHistory(1)} onContextMenu={(e) => openHistory(e, 1)}>
              <Icon name="chevron" />
            </button>
            {hist && <HistoryMenu ctl={ctl} dir={hist.dir} x={hist.x} y={hist.y} onClose={() => setHist(null)} />}
          </div>
          )}
          {ws && !single && (
            <>
              {!drawer && (
                <button class={`icon-button ${s.showLeft ? 'active' : ''}`} title={drawer ? 'Pages, outline, links and menu' : 'Pages (F9)'} aria-label={drawer ? 'Open the menu' : 'Toggle page sidebar'} aria-pressed={s.showLeft} onClick={() => { if (drawer && !s.showLeft) drawerPane.value = 'pages'; ctl.toggleLeft(); }}>
                  <Icon name={drawer ? 'menu' : 'sidebar-left'} />
                </button>
              )}
            </>
          )}
        </div>

        <TabBar ctl={ctl} />

        <div class="hb-group right">
          {ws && !drawer && (
            <button class={`icon-button ${s.showRight ? 'active' : ''}`} title="Outline and links (Shift+F9)" aria-label="Toggle outline sidebar" aria-pressed={s.showRight} onClick={() => ctl.toggleRight()}>
              <Icon name="sidebar-right" />
            </button>
          )}
          {ws && ctl.slideMode.value && <div class="menu-anchor">
            <button class={`icon-button ${pres ? 'active' : ''}`} title={ctl.slideMode.value === 'page' ? 'Present this page as slides' : 'Present the slides of this page (its ::: slide blocks)'} aria-label="Present" aria-haspopup="menu" aria-expanded={pres} onClick={() => setPres(!pres)}>
              <Icon name="presentation" />
            </button>
            <Popover open={pres} onClose={() => setPres(false)}>
              <MenuItem icon="presentation" label="Preview slides…" onClick={() => { setPres(false); ctl.openPresentation(false); }} />
              {ctl.caps.windows && <MenuItem icon="maximize" label="Present full screen" onClick={() => { setPres(false); ctl.openPresentation(true); }} />}
              {ctl.caps.exportDocuments && <MenuItem icon="file-down" label="Export as PDF…" onClick={() => { setPres(false); void ctl.exportPresentation('pdf'); }} />}
              {ctl.caps.exportDocuments && <MenuItem icon="file-code" label="Export as HTML…" onClick={() => { setPres(false); void ctl.exportPresentation('html'); }} />}
            </Popover>
          </div>}
          {ws && <button class="icon-button" title="History: undo, redo, automations and recent messages" aria-label="History" onClick={() => ctl.openActivity()}>
            <Icon name="history" />
          </button>}
          {ws && !ctl.activeSingle.value && (plugins.length > 0 || ctl.workspace.value) && <div class="menu-anchor">
            <button class={`icon-button ${plug ? 'active' : ''}`} title="Plugins: rules that change the selected text" aria-label="Plugins" aria-haspopup="menu" aria-expanded={plug} onClick={() => { if (!plug) void ctl.refreshPlugins(); setPlug(!plug); }}>
              <Icon name="zap" />
            </button>
            <Popover open={plug} onClose={() => setPlug(false)}>
              <PluginsMenu ctl={ctl} close={() => setPlug(false)} />
            </Popover>
          </div>}
          {narrow.value && <PhoneTabCount ctl={ctl} />}
          {drawer && (
            <button class={`icon-button ${s.showLeft ? 'active' : ''}`} title="Pages, outline, links and menu" aria-label="Open the menu" aria-pressed={s.showLeft} onClick={() => { if (!s.showLeft) drawerPane.value = 'pages'; ctl.toggleLeft(); }}>
              <Icon name="menu" />
            </button>
          )}
          {!drawer && <div class="menu-anchor">
            <button class={`icon-button ${menu ? 'active' : ''}`} title="Main menu" aria-label="Main menu" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
              <Icon name="menu" />
            </button>
            <Popover open={menu} onClose={close}>
              <MainMenuItems ctl={ctl} run={run} />
            </Popover>
          </div>}
        </div>
      </div>
    </header>
  );
}

/** The entries of the main menu: in the pop-up of the header bar, and as a pane of the drawer in a narrow window. */
export function MainMenuItems({ ctl, run }: { ctl: Controller; run: (fn: () => void) => () => void }): JSX.Element {
  const ws = ctl.workspace.value;
  const single = ctl.activeSingle.value;
  return (
    <>
      <MenuToolbar ctl={ctl} run={run} />
      {ctl.caps.softKeyboard && <MenuItem icon="cave" label="Workspaces and tabs…" onClick={run(() => { ctl.tabSwitcherOpen.value = true; })} />}
      {ws && <MenuItem icon="plus" label="New Page" shortcut="Ctrl+N" onClick={run(() => void ctl.newPage())} />}
      <MenuItem icon="folder" label="Open Folder…" shortcut="Ctrl+O" onClick={run(() => void ctl.chooseWorkspace())} />
      {ws && ctl.caps.exportDocuments && ctl.current.value?.exists && <MenuItem icon="page" label="Export Page…" shortcut="Ctrl+Shift+E" onClick={run(() => ctl.openExport())} />}
      <div class="menu-separator" />
      <MenuItem icon="menu" label="Preferences…" shortcut="Ctrl+," onClick={run(() => ctl.openPreferences())} />
      <div class="menu-separator" />
      {ctl.caps.windows && <MenuItem icon="help" label="Keyboard Shortcuts" shortcut="Ctrl+/" onClick={run(() => ctl.openHelp('shortcuts'))} />}
      <MenuItem icon="help" label="Help" shortcut="F1" onClick={run(() => ctl.openHelp('docs'))} />
    </>
  );
}

/** A row of icon buttons at the top of the main menu: undo and redo in the text, and the page's history. */
function MenuToolbar({ ctl, run }: { ctl: Controller; run: (fn: () => void) => () => void }): JSX.Element | null {
  const ws = ctl.workspace.value;
  const ed = ctl.editor;
  const page = !!ws && !!ctl.current.value?.exists;
  const moves = !!ws && !ctl.activeSingle.value;
  if (!page && !moves) return null;
  return (
    <>
      <div class="menu-toolbar" role="group" aria-label="Edit">
        {page && (
          <>
            <button type="button" class="icon-button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!ed || !ed.canUndo()} onClick={run(() => void ed?.undo())}>
              <Icon name="undo" />
            </button>
            <button type="button" class="icon-button" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!ed || !ed.canRedo()} onClick={run(() => void ed?.redo())}>
              <Icon name="redo" />
            </button>
            <button type="button" class="icon-button" title="Page History…" aria-label="Page History" onClick={run(() => ctl.openHistory())}>
              <Icon name="history" />
            </button>
          </>
        )}
        {moves && (
          <button type="button" class="icon-button" title="Undo Last Move or Rename" aria-label="Undo Last Move or Rename" disabled={!ctl.lastMoveAvailable.value} onClick={run(() => void ctl.undoMove())}>
            <Icon name="undomove" />
          </button>
        )}
      </div>
      <div class="menu-separator" />
    </>
  );
}

/**
 * The pages before (dir -1) or after (+1) the shown one in this tab, nearest first, as a browser's Back and Forward buttons
 * list them: a click goes there, the button at the end of a row opens the page in a new tab beside this one (staying here,
 * so several can be opened), and the last row opens them all.
 */
function HistoryMenu({ ctl, dir, x, y, onClose }: { ctl: Controller; dir: -1 | 1; x: number; y: number; onClose: () => void }): JSX.Element {
  const list = ctl.historyList(dir).slice(0, 20);
  // a page that has the same name as another in the list says which folder it is in
  const names = list.map((h) => pageTitleOf(h.path));
  const label = (path: string, i: number): string => {
    if (names.filter((n) => n === names[i]).length < 2) return names[i]!;
    const folder = path.split('/').slice(-2, -1)[0];
    return folder ? `${names[i]} (${folder})` : names[i]!;
  };
  const [opened, setOpened] = useState<Set<number>>(() => new Set());
  const open = (index: number, path: string): void => {
    ctl.openInBackgroundTab(path);
    setOpened((o) => new Set(o).add(index));
  };
  return (
    <FloatingMenu x={x} y={y} onClose={onClose}>
      {list.map((h, i) => (
        <MenuItem
          key={h.index}
          icon={/\.canvas$/i.test(h.path) ? 'canvas' : 'page'}
          label={label(h.path, i)}
          onClick={() => { onClose(); void ctl.goToHistory(h.index); }}
          trailing={{ label: opened.has(h.index) ? 'Opened in a new tab (open another)' : 'Open in a new tab', icon: opened.has(h.index) ? 'check' : 'external-link', onClick: () => open(h.index, h.path) }}
        />
      ))}
      {list.length > 1 && (
        <MenuItem icon="plus" label={`Open All ${list.length} in New Tabs`} onClick={() => { onClose(); for (const h of list) ctl.openInBackgroundTab(h.path); }} />
      )}
    </FloatingMenu>
  );
}
