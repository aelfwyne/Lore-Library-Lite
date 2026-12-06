/*
 * Modifications and standalone adaptation Copyright (c) [2026] [aelfwyne @ github].
 *
 * Licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).
 * See the LICENSE file in the project root for full terms.
 */

// Line and word diff for the two-pane compare view (lorebookDiffView.js).
// Backported from Family Tracker's src/diff.js, unchanged.

/** Longest-common-subsequence diff of two arrays (compared with ===).
 *  Returns ops [{op: 'equal'|'delete'|'insert', a, b}] with indexes. */
function lcsOps(A, B) {
    const n = A.length, m = B.length;
    // trim common prefix / suffix first (cheap and very common)
    let pre = 0;
    while (pre < n && pre < m && A[pre] === B[pre]) pre++;
    let suf = 0;
    while (suf < n - pre && suf < m - pre && A[n - 1 - suf] === B[m - 1 - suf]) suf++;
    const a = A.slice(pre, n - suf), b = B.slice(pre, m - suf);
    const N = a.length, M = b.length;
    const W = M + 1;
    const dp = new Uint32Array((N + 1) * W);
    for (let i = N - 1; i >= 0; i--) {
        for (let j = M - 1; j >= 0; j--) {
            dp[i * W + j] = a[i] === b[j] ? dp[(i + 1) * W + j + 1] + 1 : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
        }
    }
    const ops = [];
    for (let k = 0; k < pre; k++) ops.push({ op: 'equal', a: k, b: k });
    let i = 0, j = 0;
    while (i < N && j < M) {
        if (a[i] === b[j]) {
            ops.push({ op: 'equal', a: pre + i, b: pre + j });
            i++;
            j++;
        } else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) {
            ops.push({ op: 'delete', a: pre + i });
            i++;
        } else {
            ops.push({ op: 'insert', b: pre + j });
            j++;
        }
    }
    while (i < N) ops.push({ op: 'delete', a: pre + i++ });
    while (j < M) ops.push({ op: 'insert', b: pre + j++ });
    for (let k = 0; k < suf; k++) ops.push({ op: 'equal', a: n - suf + k, b: m - suf + k });
    return ops;
}

/** Line diff as chunks: [{type: 'equal'|'replace'|'delete'|'insert', a0, a1, b0, b1}]
 *  (half-open line ranges on the left (a) and right (b)). */
export function diffLines(left, right) {
    const A = left.split('\n'), B = right.split('\n');
    const ops = lcsOps(A, B);
    const chunks = [];
    let a = 0, b = 0;
    let k = 0;
    while (k < ops.length) {
        if (ops[k].op === 'equal') {
            const a0 = a, b0 = b;
            while (k < ops.length && ops[k].op === 'equal') {
                a++;
                b++;
                k++;
            }
            chunks.push({ type: 'equal', a0, a1: a, b0, b1: b });
        } else {
            const a0 = a, b0 = b;
            while (k < ops.length && ops[k].op !== 'equal') {
                if (ops[k].op === 'delete') a++;
                else b++;
                k++;
            }
            const type = a > a0 && b > b0 ? 'replace' : a > a0 ? 'delete' : 'insert';
            chunks.push({ type, a0, a1: a, b0, b1: b });
        }
    }
    if (!chunks.length) chunks.push({ type: 'equal', a0: 0, a1: A.length, b0: 0, b1: B.length });
    return { chunks: refine(chunks, A, B), left: A, right: B };
}

const words = (line) => (line.toLowerCase().match(/[a-z0-9\u00C0-\uFFFF]+/g) || []);

/** How alike two lines are (0..1), by their words. */
function similarity(x, y) {
    const a = words(x), b = words(y);
    if (!a.length && !b.length) return x.trim() === y.trim() ? 1 : 0.5;
    if (!a.length || !b.length) return 0;
    const count = new Map();
    for (const w of a) count.set(w, (count.get(w) || 0) + 1);
    let common = 0;
    for (const w of b) {
        const c = count.get(w);
        if (c) {
            common++;
            count.set(w, c - 1);
        }
    }
    return (2 * common) / (a.length + b.length);
}

const MATCH = 0.34;

/** Inside each changed block, line up lines that are alike (as Meld does), so
 *  a block becomes smaller changed / deleted / inserted pieces. */
function refine(chunks, A, B) {
    const out = [];
    for (const c of chunks) {
        const n = c.a1 - c.a0, m = c.b1 - c.b0;
        if (c.type !== 'replace' || n * m > 160000 || (n === 1 && m === 1)) {
            out.push(c);
            continue;
        }
        const W = m + 1;
        const sim = new Float32Array(n * m);
        for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) sim[i * m + j] = similarity(A[c.a0 + i], B[c.b0 + j]);
        const score = new Float32Array((n + 1) * W);
        for (let i = n - 1; i >= 0; i--) {
            for (let j = m - 1; j >= 0; j--) {
                let best = Math.max(score[(i + 1) * W + j], score[i * W + j + 1]);
                const sv = sim[i * m + j];
                if (sv >= MATCH) best = Math.max(best, score[(i + 1) * W + j + 1] + sv);
                score[i * W + j] = best;
            }
        }
        const steps = [];
        let i = 0, j = 0;
        while (i < n && j < m) {
            const sv = sim[i * m + j];
            if (sv >= MATCH && Math.abs(score[i * W + j] - (score[(i + 1) * W + j + 1] + sv)) < 1e-6) {
                steps.push('p');
                i++;
                j++;
            } else if (score[(i + 1) * W + j] >= score[i * W + j + 1]) {
                steps.push('d');
                i++;
            } else {
                steps.push('i');
                j++;
            }
        }
        while (i++ < n) steps.push('d');
        while (j++ < m) steps.push('i');
        let a = c.a0, b = c.b0, k = 0;
        while (k < steps.length) {
            const t = steps[k];
            const a0 = a, b0 = b;
            if (t === 'p') {
                while (k < steps.length && steps[k] === 'p') { a++; b++; k++; }
                out.push({ type: 'replace', a0, a1: a, b0, b1: b });
            } else {
                // a run of deletes and inserts with no pairing between them
                while (k < steps.length && steps[k] !== 'p') {
                    if (steps[k] === 'd') a++;
                    else b++;
                    k++;
                }
                if (a > a0 && b > b0) {
                    out.push({ type: 'delete', a0, a1: a, b0, b1: b0 });
                    out.push({ type: 'insert', a0: a, a1: a, b0, b1: b });
                } else out.push({ type: a > a0 ? 'delete' : 'insert', a0, a1: a, b0, b1: b });
            }
        }
    }
    return out;
}

const tokenize = (s) => s.match(/\s+|[A-Za-z0-9_À-￿]+|[^\sA-Za-z0-9_À-￿]/g) || [];

/** Word-level changes between two lines: {left: [[start, end]], right: [[start, end]]}
 *  character ranges that differ (for highlighting inside changed lines). */
export function diffWords(l, r) {
    const A = tokenize(l), B = tokenize(r);
    if (A.length * B.length > 250000) return { left: [[0, l.length]], right: [[0, r.length]] };
    const ops = lcsOps(A, B);
    const pos = (arr) => {
        const p = [0];
        for (const t of arr) p.push(p[p.length - 1] + t.length);
        return p;
    };
    const pa = pos(A), pb = pos(B);
    const left = [], right = [];
    const add = (list, s, e) => {
        if (e <= s) return;
        const last = list[list.length - 1];
        if (last && last[1] === s) last[1] = e;
        else list.push([s, e]);
    };
    for (const o of ops) {
        if (o.op === 'delete' && A[o.a].trim()) add(left, pa[o.a], pa[o.a + 1]);
        if (o.op === 'insert' && B[o.b].trim()) add(right, pb[o.b], pb[o.b + 1]);
    }
    return { left, right };
}
