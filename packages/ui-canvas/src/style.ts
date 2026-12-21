/** The canvas's look. Colours come from the app's theme variables, with fallbacks so it also stands alone. */
export const CANVAS_CSS = `
.cv-root { position: relative; width: 100%; height: 100%; min-height: 240px; overflow: hidden; outline: none; user-select: none; touch-action: none; cursor: grab;
  background-color: var(--editor-bg, var(--window-bg, #fff)); color: var(--editor-fg, var(--window-fg, #222));
  background-image: radial-gradient(circle, var(--cv-dot, rgba(128,128,128,.35)) 1px, transparent 1px);
  background-size: calc(var(--cv-step, 25px) * var(--cv-zoom, 1)) calc(var(--cv-step, 25px) * var(--cv-zoom, 1)); background-position: var(--cv-x, 0) var(--cv-y, 0); }
.cv-root input, .cv-root textarea, .cv-root .cm-editor { user-select: text; -webkit-user-select: text; }
.cv-root:active { cursor: grabbing; }
.cv-root.cv-on-edge, .cv-root.cv-on-edge * { cursor: move !important; }
.cv-root.cv-on-port, .cv-root.cv-on-port * { cursor: crosshair !important; }
.cv-readonly .cv-port, .cv-readonly .cv-handle { display: none; }
.cv-world { position: absolute; left: 0; top: 0; width: 0; height: 0; transform-origin: 0 0; }
.cv-edges { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; pointer-events: none; z-index: 0; }
.cv-edge-hit { fill: none; stroke: transparent; stroke-width: 16px; pointer-events: stroke; cursor: pointer; }
.cv-edge-line { fill: none; stroke-width: var(--cv-lw, 2px); pointer-events: none; }
/* a selected arrow keeps its width: a soft band of the accent colour lies around the line and its arrowheads, like a border */
.cv-edge-halo { fill: none; stroke: var(--accent, #3584e4); stroke-opacity: .45; pointer-events: none; }
.cv-edge-halo-head { fill: none; stroke: var(--accent, #3584e4); stroke-opacity: .45; stroke-linejoin: round; }
.cv-edge-draft { stroke: var(--accent, #3584e4); stroke-dasharray: 6 4; }
.cv-edge-moving .cv-edge-line { opacity: .3; }
.cv-edge-end { fill: var(--accent, #3584e4); stroke: var(--editor-bg, #fff); stroke-width: 2px; pointer-events: all; cursor: grab; }
.cv-hint { fill: var(--editor-bg, #fff); stroke: var(--accent, #3584e4); stroke-width: 2px; pointer-events: none; }
.cv-hint-on { fill: var(--accent, #3584e4); }
.cv-edge-label { font: 13px/1 var(--ui-font, sans-serif); fill: currentColor; text-anchor: middle; dominant-baseline: middle; paint-order: stroke; stroke: var(--editor-bg, var(--window-bg, #fff)); stroke-width: 6px; pointer-events: none; }
.cv-node { position: absolute; box-sizing: border-box; overflow: visible; cursor: default; }
.cv-node[data-node] { --cv-edge-z: 1; }
.cv-shape { position: absolute; inset: 0; box-sizing: border-box; pointer-events: none; border: var(--cv-bw, 2px) var(--cv-bs, solid) var(--cv-color, var(--cv-border, rgba(128,128,128,.55))); border-radius: 8px; background: var(--cv-bg, var(--cv-card, var(--card-bg, var(--editor-bg, #fff)))); background-image: var(--cv-img, none); background-size: var(--cv-img-size, cover); background-repeat: var(--cv-img-repeat, no-repeat); background-position: center; }
.cv-shape-rectangle { border-radius: 0; } .cv-shape-pill { border-radius: 9999px; } .cv-shape-ellipse { border-radius: 50%; }
.cv-shape-diamond { --cv-poly: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
.cv-shape-triangle { --cv-poly: polygon(50% 0, 100% 100%, 0 100%); }
.cv-shape-hexagon { --cv-poly: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%); }
.cv-shape-parallelogram { --cv-poly: polygon(20% 0, 100% 0, 80% 100%, 0 100%); }
.cv-shape-star { --cv-poly: polygon(50% 0, 61.2% 34.5%, 97.6% 34.5%, 68.2% 55.9%, 79.4% 90.5%, 50% 69.1%, 20.6% 90.5%, 31.8% 55.9%, 2.4% 34.5%, 38.8% 34.5%); }
.cv-shape-poly { background-image: none; border: 0; border-radius: 0; clip-path: var(--cv-poly); background: var(--cv-color, var(--cv-border, rgba(128,128,128,.55))); }
.cv-shape-poly::before { content: ''; position: absolute; inset: var(--cv-bw, 2px); clip-path: var(--cv-poly); background: var(--cv-bg, var(--cv-card, var(--card-bg, var(--editor-bg, #fff)))); background-image: var(--cv-img, none); background-size: var(--cv-img-size, cover); background-repeat: var(--cv-img-repeat, no-repeat); background-position: center; }
.cv-node[style*="--cv-bs: none"] .cv-shape-poly::before { inset: 0; }
.cv-node[style*="--cv-ink"] > .cv-body { color: var(--cv-ink); }
.cv-node[data-image] > .cv-body { text-shadow: 0 0 3px var(--cv-card, var(--card-bg, var(--editor-bg, #fff))), 0 0 6px var(--cv-card, var(--card-bg, var(--editor-bg, #fff))); }
.cv-md img, .cv-node .cv-md-img { max-width: 100%; height: auto; display: block; margin: 4px 0; border-radius: 4px; }
.cv-node.cv-selected > .cv-shape { box-shadow: 0 0 0 3px var(--accent, #3584e4); }
.cv-node.cv-selected > .cv-shape-poly { box-shadow: none; background: var(--accent, #3584e4); }
.cv-node.cv-selected > .cv-shape-poly::before { inset: 3px; }
.cv-node[data-shape="ellipse"] > .cv-body { padding: 10% 14%; } .cv-node[data-shape="diamond"] > .cv-body { padding: 22% 25%; } .cv-node[data-shape="pill"] > .cv-body { padding: 6px 18px; }
.cv-node[data-shape="triangle"] > .cv-body { padding: 45% 22% 6%; } .cv-node[data-shape="hexagon"] > .cv-body { padding: 8% 22%; }
.cv-node[data-shape="parallelogram"] > .cv-body { padding: 6px 22%; } .cv-node[data-shape="star"] > .cv-body { padding: 36% 30% 24%; }
.cv-body { position: absolute; inset: 0; overflow: auto; border-radius: 6px; padding: 6px 10px; }
.cv-text .cv-body { cursor: text; }
/* the text of a note card sits in its middle, both ways (\`safe\`: text taller than the card starts at its top and scrolls) */
.cv-text > .cv-body { display: flex; flex-direction: column; justify-content: safe center; text-align: center; overflow: auto; scrollbar-width: thin; padding-top: 0; padding-bottom: 0; }
.cv-text > .cv-body > * { flex: none; }
/* only the text is centred: the space a paragraph, heading or list keeps above and below it is dropped at the ends */
.cv-text > .cv-body > :first-child, .cv-text > .cv-body .cm-content > :first-child { margin-top: 0 !important; padding-top: 0 !important; }
.cv-text > .cv-body > :last-child, .cv-text > .cv-body .cm-content > :last-child { margin-bottom: 0 !important; padding-bottom: 0 !important; }
.cv-text > .cv-body .cm-scroller { line-height: inherit !important; font-family: inherit; }
.cv-text > .cv-body .cm-editor { height: auto !important; min-height: 0 !important; background: transparent; }
.cv-text > .cv-body .cm-scroller { overflow: visible !important; }
.cv-text > .cv-body .cm-editor .cm-content { max-width: none !important; margin: 0 !important; padding: 0 !important; text-align: center; }
.cv-text > .cv-body .cm-line { text-align: center; }
.cv-editing .cv-body { overflow: auto; }
.cv-plain-edit { width: 100%; height: 100%; box-sizing: border-box; border: 0; resize: none; background: transparent; color: inherit; font: inherit; outline: none; }
.cv-group > .cv-shape { background-color: var(--cv-bg, color-mix(in srgb, var(--cv-color, rgba(128,128,128,.9)) 8%, transparent)); border-style: var(--cv-bs, dashed); }
.cv-group .cv-body { pointer-events: none; padding: 0; overflow: visible; }
.cv-group-label { position: absolute; left: 0; bottom: 100%; box-sizing: border-box; line-height: 1.4; max-width: 100%; padding: 2px 10px; border-radius: 6px 6px 0 0; background: color-mix(in srgb, var(--cv-color, rgba(128,128,128,.9)) 25%, var(--editor-bg, var(--window-bg, #fff))); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: auto; cursor: grab; }
div.cv-group-label:empty { display: none; }
.cv-labeling > .cv-group-label { visibility: hidden; }
.cv-group-tabs { position: absolute; left: 0; top: 0; width: 0; height: 0; pointer-events: none; }
.cv-group-tab { position: absolute; height: 0; }
/* the name of a group, typed in its own tab: the same box and letters, with a caret */
.cv-group-label-input { z-index: 4; border: 0; outline: none; color: inherit; font: inherit; font-weight: 600; cursor: text; min-width: 4em; max-width: none; box-shadow: inset 0 -2px 0 var(--accent, #3584e4); }
.cv-handle { position: absolute; width: 10px; height: 10px; border-radius: 3px; background: var(--accent, #3584e4); border: 2px solid var(--editor-bg, #fff); box-sizing: border-box; z-index: 3; }
.cv-h-nw { left: -6px; top: -6px; cursor: nwse-resize; } .cv-h-ne { right: -6px; top: -6px; cursor: nesw-resize; }
.cv-h-sw { left: -6px; bottom: -6px; cursor: nesw-resize; } .cv-h-se { right: -6px; bottom: -6px; cursor: nwse-resize; }
.cv-h-n { left: calc(50% - 5px); top: -6px; cursor: ns-resize; } .cv-h-s { left: calc(50% - 5px); bottom: -6px; cursor: ns-resize; }
.cv-h-e { right: -6px; top: calc(50% - 5px); cursor: ew-resize; } .cv-h-w { left: -6px; top: calc(50% - 5px); cursor: ew-resize; }
.cv-port { position: absolute; width: 12px; height: 12px; border-radius: 50%; background: var(--editor-bg, #fff); border: 2px solid var(--accent, #3584e4); box-sizing: border-box; cursor: crosshair; z-index: 3; }
.cv-p-top { left: calc(50% - 6px); top: -18px; } .cv-p-bottom { left: calc(50% - 6px); bottom: -18px; }
.cv-p-left { left: -18px; top: calc(50% - 6px); } .cv-p-right { right: -18px; top: calc(50% - 6px); }
/* each dot is joined to its card by a short line, so it is plain which card a dot belongs to */
.cv-port::after { content: ''; position: absolute; background: var(--accent, #3584e4); pointer-events: none; }
.cv-p-top::after { left: 3px; top: 10px; width: 2px; height: 6px; } .cv-p-bottom::after { left: 3px; top: -8px; width: 2px; height: 6px; }
.cv-p-left::after { left: 10px; top: 3px; width: 6px; height: 2px; } .cv-p-right::after { left: -8px; top: 3px; width: 6px; height: 2px; }
.cv-file .cv-body, .cv-link .cv-body { display: flex; flex-direction: column; gap: 4px; overflow-wrap: anywhere; }
.cv-body, .cv-card-title, .cv-card-sub { white-space: normal; word-break: break-word; }
.cv-file .cv-body { padding-right: 30px; }
.cv-expand { position: absolute; top: 4px; right: 4px; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; cursor: pointer; z-index: 2; }
.cv-expand:hover { background: rgba(128,128,128,.25); }
.cv-expand:focus-visible { outline: 2px solid var(--accent, #3584e4); }
.cv-card-clamp { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.cv-page-preview { margin-top: 4px; padding-top: 6px; border-top: 1px solid var(--cv-border, rgba(128,128,128,.35)); overflow: auto; flex: 1 1 auto; min-height: 0; }
.cv-card-title { font-weight: 600; overflow-wrap: anywhere; }
.cv-card-sub { color: var(--dim-fg, #777); font-size: 12px; overflow-wrap: anywhere; }
.cv-body img { max-width: 100%; max-height: 100%; object-fit: contain; }
.cv-rubber { position: absolute; border: 1px solid var(--accent, #3584e4); background: color-mix(in srgb, var(--accent, #3584e4) 15%, transparent); pointer-events: none; z-index: 5; }
.cv-overlay { position: absolute; inset: 0; pointer-events: none; z-index: 6; }
.cv-overlay > * { pointer-events: auto; }
.cv-edge-input { position: absolute; z-index: 9999; transform: translate(-50%, -50%); padding: 1px 3px; border: 0; border-radius: 3px; outline: none; background: var(--editor-bg, var(--window-bg, #fff)); color: inherit; font: 13px/1 var(--ui-font, sans-serif); text-align: center; box-shadow: 0 2px 0 -0.5px var(--accent, #3584e4); }
.cv-toolbar { position: absolute; transform: translateX(-50%); display: flex; gap: 2px; align-items: center; padding: 4px; border-radius: 10px; z-index: 6; background: var(--card-bg, var(--window-bg, #fff)); border: 1px solid var(--cv-border, rgba(128,128,128,.4)); box-shadow: 0 2px 10px rgba(0,0,0,.2); }
.cv-toolbar[hidden], .cv-rubber[hidden] { display: none; }
.cv-btn { min-width: 28px; height: 28px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.cv-btn:hover { background: rgba(128,128,128,.22); }
.cv-btn:focus-visible { outline: 2px solid var(--accent, #3584e4); }
.cv-swatch { min-width: 20px; width: 20px; height: 20px; margin: 4px 2px; border-radius: 50%; padding: 0; }
.cv-danger:hover { background: rgba(224,27,36,.35); }
.cv-palette { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; gap: 2px; padding: 4px; border-radius: 10px; z-index: 6; background: var(--card-bg, var(--window-bg, #fff)); border: 1px solid var(--cv-border, rgba(128,128,128,.4)); box-shadow: 0 2px 10px rgba(0,0,0,.2); }
.cv-readonly .cv-palette { display: none; }
.cv-btn.cv-on { background: color-mix(in srgb, var(--accent, #3584e4) 35%, transparent); }
.cv-btn:disabled { opacity: .4; cursor: default; }
.cv-menu { position: absolute; z-index: 8; min-width: 190px; display: flex; flex-direction: column; padding: 4px; border-radius: 10px; background: var(--card-bg, var(--window-bg, #fff)); color: inherit; border: 1px solid var(--cv-border, rgba(128,128,128,.4)); box-shadow: 0 2px 10px rgba(0,0,0,.25); font-size: 14px; user-select: none; }
.cv-menu-item { text-align: left; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; padding: 6px 10px; cursor: pointer; }
.cv-menu-item:hover, .cv-menu-item:focus-visible { background: rgba(128,128,128,.22); outline: none; }
.cv-menu-head { padding: 4px 10px 2px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; opacity: .65; }
.cv-menu-sep { height: 1px; margin: 4px 6px; background: var(--cv-border, rgba(128,128,128,.35)); }
.cv-embedded { touch-action: pan-y pinch-zoom; }
.cv-zoom { position: absolute; right: 10px; bottom: 10px; display: flex; flex-direction: column; gap: 2px; padding: 4px; border-radius: 10px; z-index: 6; background: var(--card-bg, var(--window-bg, #fff)); border: 1px solid var(--cv-border, rgba(128,128,128,.4)); box-shadow: 0 2px 10px rgba(0,0,0,.2); }
`;
