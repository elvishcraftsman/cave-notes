import { describe, expect, it } from 'vitest';
import { NoteEditor, earlyMode, plainMode } from '../src/index';

const DOC = '# Title\n\nSome **bold** text and a [[Link]].\n\n```view\nquery: x\n```\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n![[Other page]]\n\nend';

function make(onMount: (lang: string) => void, opts: { onChange?: () => void } = {}): NoteEditor {
  const parent = document.createElement('div');
  document.body.append(parent);
  return new NoteEditor({
    parent,
    ...(opts.onChange ? { onChange: opts.onChange } : {}),
    viewBlock: { languages: ['view', 'mermaid'], mount: (_el, _s, api) => (onMount(api.lang ?? 'view'), { destroy: () => {} }) as never },
    embed: { mount: () => (onMount('embed'), { destroy: () => {} }) } as never,
    linkStatus: () => (onMount('linkStatus'), 'missing') as never,
  });
}

describe('a page shown before its workspace is open (early)', () => {
  it('draws the Markdown, not plain text', () => {
    const ed = make(() => {});
    ed.load(DOC, { early: true });
    expect(ed.state.facet(plainMode)).toBe(false);
    expect(ed.state.facet(earlyMode)).toBe(true);
    expect(ed.view.dom.querySelector('.cm-plain')).toBeNull();
    expect(ed.outline().map((o) => o.text)).toContain('Title');
  });

  it('draws no view, diagram or embed, and asks nothing of the workspace', () => {
    const asked: string[] = [];
    const ed = make((what) => asked.push(what));
    ed.load(DOC, { early: true });
    expect(asked).toEqual([]);
    expect(ed.view.dom.querySelector('.view-block')).toBeNull();
  });

  it('draws them once the page is loaded normally', () => {
    const asked: string[] = [];
    const ed = make((what) => asked.push(what));
    ed.load(DOC, { early: true });
    ed.load(DOC);
    expect(ed.state.facet(earlyMode)).toBe(false);
    expect(asked.length).toBeGreaterThan(0);
  });

  it('makes no change of its own on opening (footnotes are not reordered)', () => {
    let changes = 0;
    const ed = make(() => {}, { onChange: () => void changes++ });
    ed.load('Text[^2] and[^1].\n\n[^1]: one\n[^2]: two\n', { early: true });
    expect(changes).toBe(0);
  });

  it('read-only early is still drawn the same, and refuses typing', () => {
    const ed = make(() => {});
    ed.load(DOC, { early: true, readOnly: true });
    expect(ed.state.facet(earlyMode)).toBe(true);
    expect(ed.state.readOnly).toBe(true);
  });
});
