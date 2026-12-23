// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DESKTOP_CAPABILITIES } from '@cave-notes/service';
import { Controller } from '../src/renderer/controller';

const quiet = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : quiet()), apply: () => Promise.resolve(undefined) });

/** A controller whose main process and workspace answer as given (everything else answers with nothing). */
function make(main: Record<string, unknown> = {}, ws: Record<string, unknown> = {}, caps?: Record<string, boolean>): Controller {
  const deps = new Proxy(quiet() as object, {
    get: (t, k) => (k === 'main' ? new Proxy(quiet() as object, { get: (m, mk) => (mk in main ? main[mk as string] : (m as Record<string | symbol, unknown>)[mk]) }) : k === 'capabilities' && caps ? caps : (t as Record<string | symbol, unknown>)[k]),
  });
  const ctl = new Controller(deps as never);
  Object.defineProperty(ctl, 'ws', { get: () => new Proxy(quiet() as object, { get: (w, wk) => (wk in ws ? ws[wk as string] : (w as Record<string | symbol, unknown>)[wk]) }) });
  return ctl;
}

describe('settings offered to all workspaces', () => {
  it('are not offered to the documentation, nor to settings folders', async () => {
    const docs = '/tmp/.mount_X/app/resources/docs';
    const ctl = make({ docsFolder: () => Promise.resolve(docs) });
    ctl.settings.value = { ...ctl.settings.value, recent: ['/home/me/Notes', docs, '/home/me/Notes/.cave-notes', '/home/me/.config/@cave-notes/desktop/app-config/.cave-notes'], found: ['/home/me/Work'] };
    const targets = await (ctl as unknown as { globalsTargets: (r: string) => Promise<string[]> }).globalsTargets('/home/me/Notes');
    expect(targets).toEqual(['/home/me/Notes', '/home/me/Work']);
  });
});

describe('template blocks after ![[@', () => {
  it('offers the templates by name, those starting with what is typed first', async () => {
    const ctl = make({}, { templatesFor: () => Promise.resolve({ templates: [{ name: 'Meeting notes', where: 'workspace' }, { name: 'checklist', where: '' }, { name: 'Weekly check', where: 'Projects' }], default: null }) });
    const all = await ctl.templateSuggestions('');
    expect(all.map((t) => t.label)).toEqual(['@checklist', '@Meeting notes', '@Weekly check']);
    const check = await ctl.templateSuggestions('check');
    expect(check.map((t) => t.label)).toEqual(['@checklist', '@Weekly check']);
    expect(check[1]!.detail).toBe('template, Projects');
  });
  it('offers the snippets first, and a snippet hides a template of the same name', async () => {
    const ctl = make({}, {
      templatesFor: () => Promise.resolve({ templates: [{ name: 'Meeting notes', where: 'workspace' }, { name: 'Sign-off', where: '' }], default: null }),
      listSnippets: () => Promise.resolve([{ name: 'Sign-off', rel: '.cave-notes/snippets/Sign-off.md', preview: 'With thanks' }, { name: 'Address', rel: '.cave-notes/snippets/Address.md', preview: '' }]),
    });
    const all = await ctl.templateSuggestions('');
    expect(all.map((t) => [t.label, t.detail])).toEqual([['@Address', 'snippet'], ['@Sign-off', 'snippet: With thanks'], ['@Meeting notes', 'template, workspace']]);
  });
});

describe('what the app adds to the slash menu', () => {
  it('pictures and starter pages on the desktop', () => {
    const labels = make({}, {}, { ...DESKTOP_CAPABILITIES }).slashMenuItems().map((i) => i.label);
    expect(labels.slice(0, 2)).toEqual(['Snippet', 'Embed an image']);
    expect(labels.length).toBeGreaterThan(2);
  });

  it('only snippets on a phone, which has no file dialog and keeps the menu short', () => {
    const phone = Object.fromEntries(Object.keys(DESKTOP_CAPABILITIES).map((k) => [k, false]));
    expect(make({}, {}, { ...phone, softKeyboard: true }).slashMenuItems().map((i) => i.label)).toEqual(['Snippet']);
  });
});
