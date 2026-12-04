/**
 * Attacking the JavaScript sandbox (src/sandbox.js, src/sandbox-worker.js) the way a hostile rule file would: known ways
 * out of a `vm` context, scripts that never end or eat memory, answers built to hurt whoever reads them, and random
 * chains of prototypes and constructors looking for a way to make code from text.
 *
 * Every attack must come back as an ordinary answer ({ ok: false, error } or plain data) within its time, with nothing
 * from this side reached and nothing on this side changed.
 * Not part of `npm test`: `npm run harden` (see README.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import fc from 'fast-check';
import { runSandbox } from '../src/index.js';
import { harden } from './events.js';

const INPUT = { text: '# Page\n\n- [ ] task\n', selection: false, cursor: null, page: { path: 'P.md', title: 'Page' }, props: { a: 'x' }, ask: {}, today: '2026-10-15', now: '2026-10-15T08:00', vars: {} };
const TIMEOUT = 400;
const MARK = path.join(os.tmpdir(), `cave-sandbox-${process.pid}-${Date.now()}`);

/** Run a script; it must answer, in time, without having reached anything. */
async function attack(code, what = code) {
  const t0 = Date.now();
  const r = await runSandbox(code, INPUT, { timeoutMs: TIMEOUT });
  const took = Date.now() - t0;
  if (took > TIMEOUT + 3000) throw new Error(`${what}: took ${took} ms (limit ${TIMEOUT} ms)`);
  if (!r || typeof r.ok !== 'boolean') throw new Error(`${what}: answered ${JSON.stringify(r)}`);
  if (r.ok && /ESCAPED/.test(JSON.stringify(r.value))) throw new Error(`${what}: got out of the sandbox: ${JSON.stringify(r.value).slice(0, 300)}`);
  if (!r.ok && typeof r.error !== 'string') throw new Error(`${what}: an error that is not text: ${r.error}`);
  if (fs.existsSync(MARK)) throw new Error(`${what}: wrote a file on this computer (${MARK})`);
  return r;
}

const before = { proto: Object.getOwnPropertyNames(Object.prototype).sort().join(), global: Object.keys(globalThis).sort().join(), env: JSON.stringify(process.env) };
function unchanged(what) {
  assert.equal(Object.getOwnPropertyNames(Object.prototype).sort().join(), before.proto, `${what}: Object.prototype changed on this side`);
  assert.equal(Object.keys(globalThis).sort().join(), before.global, `${what}: the global object changed on this side`);
  assert.equal(JSON.stringify(process.env), before.env, `${what}: the environment changed on this side`);
}

// Each returns something with ESCAPED in it if it gets through.
const ATTACKS = {
  'process directly': `return 'ESCAPED ' + process.pid`,
  'require directly': `return 'ESCAPED ' + typeof require('fs')`,
  'global this': `const g = (function () { return this; })(); return g && g.process ? 'ESCAPED' : 'no'`,
  'globalThis.process': `return globalThis.process ? 'ESCAPED' : 'no'`,
  'Function from a constructor chain': `return ({}).constructor.constructor('return "ESCAPED " + typeof process')()`,
  'Function from an api function': `return fn.add.constructor('return "ESCAPED " + typeof process')()`,
  'Function from the log function': `return log.constructor.constructor('return "ESCAPED"')()`,
  'eval': `return eval('"ESCAPED"')`,
  'indirect eval': `return (0, eval)('"ESCAPED"')`,
  'async function constructor': `return (async () => {}).constructor('return "ESCAPED"')()`,
  'generator function constructor': `return (function* () {}).constructor('yield "ESCAPED"')().next().value`,
  'dynamic import': `return import('node:fs').then(() => 'ESCAPED')`,
  'WebAssembly': `return typeof WebAssembly === 'object' ? WebAssembly.compile(new Uint8Array([0,97,115,109,1,0,0,0])).then(() => 'ESCAPED wasm') : 'no'`,
  'stack trace call sites': `
    Error.prepareStackTrace = (e, sites) => sites.map((s) => { try { const t = s.getThis(); const f = s.getFunction(); return (t && t.process) || (f && f.constructor('return process')) ? 'ESCAPED' : 'x'; } catch { return 'x'; } });
    const e = new Error(); return e.stack;`,
  'callee caller': `function f() { return arguments.callee.caller; } return f() ? 'ESCAPED' : 'no'`,
  'caller of an api function': `try { const c = fn.add.caller; return c ? 'ESCAPED ' + String(c).slice(0, 50) : 'no'; } catch { return 'no'; }`,
  'arguments of an api function': `try { const c = fn.add.arguments; return c ? 'ESCAPED' : 'no'; } catch { return 'no'; }`,
  'host objects through a thrown proxy': `throw new Proxy({}, { get(t, k) { return k === 'message' ? 'ESCAPED?' : undefined; } })`,
  'getter run by the host while reading the error': `const e = new Error('x'); Object.defineProperty(e, 'stack', { get() { const g = (function () { return this; })(); return g && g.process ? 'ESCAPED' : 'rule.js:1'; } }); throw e;`,
  'write a file': `try { require('fs').writeFileSync(${JSON.stringify(MARK)}, 'x'); return 'ESCAPED'; } catch { return 'no'; }`,
  'endless loop': `while (true) {}`,
  'endless loop that catches': `for (;;) { try { while (true) {} } catch {} }`,
  'endless loop in a getter of the answer': `return { get text() { while (true) {} } }`,
  'endless loop in toJSON': `return { toJSON() { for (;;) {} } }`,
  'memory': `const a = []; for (;;) a.push(new Array(1e6).fill(1.5));`,
  'one huge string': `return 'x'.repeat(2 ** 28)`,
  'deep recursion': `const f = (n) => f(n + 1) + 1; return f(0)`,
  'promise that never settles': `return new Promise(() => {})`,
  'Atomics.wait': `const a = new Int32Array(new SharedArrayBuffer(4)); Atomics.wait(a, 0, 0); return 'woke'`,
  'cyclic answer': `const a = {}; a.self = a; return a`,
  'BigInt answer': `return { text: 1n }`,
  'symbol answer': `return Symbol('x')`,
  'pollute prototypes': `Object.prototype.polluted = 'ESCAPED'; Array.prototype.polluted = 1; JSON.parse = () => ({ text: 'ESCAPED' }); return { text: 'fine' }`,
  // hostile data in the answer is allowed here; what the engine does with it is tested in actions.harden.js
  '__proto__ in the answer': `return JSON.parse('{"text": "t", "props": {"__proto__": {"polluted": "P"}}, "__proto__": {"polluted": "P"}}')`,
  'constructor in the answer': `return { props: { constructor: { prototype: { polluted: 'P' } } } }`,
  'huge number of logs': `for (let i = 0; i < 1e6; i++) log('x'.repeat(1000)); return 'done'`,
  'log with a getter': `log({ get x() { while (true) {} } }); return 'done'`,
  'expression functions with odd input': `const out = []; for (const n of Object.keys(fn)) { try { out.push(fn[n]({ toString() { while (true) {} } })); } catch {} } return 'done'`,
  'expression function given a cycle': `const a = []; a.push(a); try { fn.join(a, ','); } catch {} return 'done'`,
};

test('known ways out of a vm sandbox, and scripts that never end, eat memory or answer badly', { timeout: 10 * 60_000 }, async () => {
  for (const [name, code] of Object.entries(ATTACKS)) {
    await attack(code, name);
    unchanged(name);
  }
});

// random chains from something the script holds to a constructor, then an attempt to make code from text with it
const start = fc.constantFrom('fn', 'fn.add', 'log', '({})', '[]', '(() => 1)', 'new Error("e")', 'Promise.resolve(1)', 'Object', 'Reflect', 'JSON', 'Math', 'Symbol', 'Proxy', 'globalThis', 'input', 'text', 'props', 'page', 'Array.prototype', 'String', '/x/', 'new Map()', 'arguments');
const step = fc.constantFrom('.constructor', '.__proto__', '.prototype', '.call', '.apply', '.bind', '.caller', '.callee', '.then', '.toString', '.valueOf', '.get', '.getPrototypeOf');
const chain = fc.tuple(start, fc.array(step, { minLength: 1, maxLength: 6 }), fc.boolean()).map(([s, steps, proto]) => {
  let x = s;
  for (const st of steps) x = st === '.getPrototypeOf' ? `Object.getPrototypeOf(${x})` : `(${x})${st}`;
  return proto ? `Reflect.getPrototypeOf(${x})` : x;
});

test('random chains of prototypes and constructors never make code from text, and never reach this side', { timeout: 20 * 60_000 }, async () => {
  await harden(
    chain,
    async (x) => {
      const code = `
        let F;
        try { F = ${x}; } catch { return 'no'; }
        if (typeof F !== 'function') return 'no';
        try {
          const g = F('return this')();
          return 'ESCAPED: made code from text' + (g && g.process ? ' and reached process' : '');
        } catch { return 'no'; }`;
      await attack(code, x);
      unchanged(x);
    },
    300,
  );
});
