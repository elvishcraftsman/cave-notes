/**
 * Vega and Vega-Lite as one script of its own (`vega.min.js`, see build.mjs), loaded the first time a page has a chart. The
 * interpreter runs the expressions of a chart without `eval`, which the app's content security policy does not allow.
 */
import { Warn, View, loader, logger, parse } from 'vega';
import { expressionInterpreter } from 'vega-interpreter';
import { compile } from 'vega-lite';

(globalThis as Record<string, unknown>).caveVega = { View, Warn, compile, expressionInterpreter, loader, logger, parse };
