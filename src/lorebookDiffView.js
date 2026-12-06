/*
 * Modifications and standalone adaptation Copyright (c) [2026] [aelfwyne @ github].
 *
 * Licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).
 * See the LICENSE file in the project root for full terms.
 */

/**
 * Two-pane compare window (in the spirit of Meld)
 * ────────────────────────────────────────────────────────────────────────
 * Backported from Family Tracker's src/diffview.js and adapted to Lore
 * Library's own windows and styling.
 *
 * Left: the original, read-only. Right: the new text, editable. Changed
 * line ranges are highlighted on both sides and joined by bands in the
 * middle; changed words inside changed lines are marked. Both panes scroll
 * together, chunk by chunk, and editing the right pane re-compares as you
 * type. Each change has a ↶ button that puts the original lines back on
 * the right (reject that change only).
 *
 * openCompareDialog() resolves to { action: 'accept' | 'reject', text },
 * where text is the right pane's (possibly edited) content either way.
 */

import { diffLines, diffWords } from './lorebookDiff.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function lineHtml(text, ranges, cls) {
    if (!text) return `<div class="rpg-lb-dl ${cls}">​</div>`;
    if (!ranges || !ranges.length) return `<div class="rpg-lb-dl ${cls}">${esc(text)}</div>`;
    let out = '', p = 0;
    for (const [s, e] of ranges) {
        out += esc(text.slice(p, s)) + `<span class="rpg-lb-dw">${esc(text.slice(s, e))}</span>`;
        p = e;
    }
    return `<div class="rpg-lb-dl ${cls}">${out}${esc(text.slice(p))}</div>`;
}

/** Render both sides' line lists for a diff. */
function renderSides(d) {
    const L = [], R = [];
    for (const c of d.chunks) {
        if (c.type === 'equal') {
            for (let i = c.a0; i < c.a1; i++) L.push(lineHtml(d.left[i], null, ''));
            for (let j = c.b0; j < c.b1; j++) R.push(lineHtml(d.right[j], null, ''));
            continue;
        }
        const n = c.a1 - c.a0, m = c.b1 - c.b0;
        const words = [];
        if (c.type === 'replace') for (let k = 0; k < Math.min(n, m); k++) words.push(diffWords(d.left[c.a0 + k], d.right[c.b0 + k]));
        const lc = c.type === 'delete' ? 'rpg-lb-dl-del' : 'rpg-lb-dl-chg';
        const rc = c.type === 'insert' ? 'rpg-lb-dl-ins' : 'rpg-lb-dl-chg';
        for (let k = 0; k < n; k++) L.push(lineHtml(d.left[c.a0 + k], words[k] && words[k].left, lc));
        for (let k = 0; k < m; k++) R.push(lineHtml(d.right[c.b0 + k], words[k] && words[k].right, rc));
    }
    return [L.join(''), R.join('')];
}

/** Small DOM helper. */
function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
        if (c === null || c === undefined || c === false) continue;
        node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
}

let active = null;   // { finish(action) } while a compare window is open

/** Whether a compare window is open (it handles its own Escape key). */
export function isCompareDialogOpen() {
    return !!active;
}

/**
 * Show the compare window.
 * @param {Object} opts
 * @param {string} opts.title
 * @param {string} opts.leftText - the original (read-only)
 * @param {string} opts.rightText - the new text (editable)
 * @param {string} [opts.leftLabel]
 * @param {string} [opts.rightLabel]
 * @param {string} [opts.acceptLabel]
 * @param {string} [opts.acceptTitle]
 * @param {string} [opts.rejectLabel]
 * @param {string} [opts.rejectTitle]
 * @param {string} [opts.rejectIcon] - Font Awesome class for the reject button
 * @param {string} [opts.hint] - footer hint text
 * @param {() => Promise<string>} [opts.onRegenerate] - resolves to fresh text
 * @returns {Promise<{action: 'accept'|'reject', text: string}>}
 */
export function openCompareDialog({
    title = 'Compare',
    leftText,
    rightText,
    leftLabel = 'Original',
    rightLabel = 'New',
    acceptLabel = 'Accept & Save',
    acceptTitle = 'Write the right side into the entry',
    rejectLabel = 'Reject',
    rejectTitle = 'Close without changing the entry',
    rejectIcon = 'fa-xmark',
    hint = 'Edit the right side freely. ↶ puts the original back for one change.',
    onRegenerate = null,
}) {
    if (active) active.finish('reject');

    return new Promise((resolve) => {
        leftText = String(leftText ?? '');
        let lastGenerated = String(rightText ?? '');
        let d = null, geo = null, timer = null, syncing = null, current = -1, busy = false;

        // ─── DOM ──────────────────────────────────────────────────────────
        const leftLines = el('div', { class: 'rpg-lb-cmp-lines' });
        const leftScroll = el('div', { class: 'rpg-lb-cmp-pane rpg-lb-cmp-left' }, leftLines);
        const backdrop = el('div', { class: 'rpg-lb-cmp-lines rpg-lb-cmp-backdrop', 'aria-hidden': 'true' });
        const ta = el('textarea', { class: 'rpg-lb-cmp-edit', spellcheck: 'false' });
        ta.value = lastGenerated;
        const rightPane = el('div', { class: 'rpg-lb-cmp-pane rpg-lb-cmp-right' }, backdrop, ta);
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'rpg-lb-cmp-bands');
        const arrowLayer = el('div', { class: 'rpg-lb-cmp-arrows' });
        const gutter = el('div', { class: 'rpg-lb-cmp-gutter' }, svg, arrowLayer);
        const busyEl = el('div', { class: 'rpg-lb-cmp-busy' }, el('i', { class: 'fa-solid fa-spinner fa-spin' }), ' Generating...');
        busyEl.style.display = 'none';
        const navLabel = el('span', { class: 'rpg-lb-cmp-navlabel' });
        const revertBtn = el('button', { type: 'button', class: 'rpg-lb-cmp-btn', title: 'Put the original back for the selected change', onclick: () => revertCurrent() },
            el('i', { class: 'fa-solid fa-rotate-left' }), ' Revert change');

        const regenBtn = onRegenerate
            ? el('button', { type: 'button', class: 'rpg-lb-btn-import rpg-lb-cmp-footer-btn', onclick: () => regenerate() },
                el('i', { class: 'fa-solid fa-rotate' }), ' Regenerate')
            : null;
        const rejectBtn = el('button', { type: 'button', class: 'rpg-lb-btn-import rpg-lb-cmp-footer-btn', title: rejectTitle, onclick: () => finish('reject') },
            el('i', { class: `fa-solid ${rejectIcon}` }), ` ${rejectLabel}`);
        const acceptBtn = el('button', { type: 'button', class: 'rpg-lb-btn-new-book rpg-lb-cmp-footer-btn rpg-lb-cmp-accept', title: acceptTitle, onclick: () => finish('accept') },
            el('i', { class: 'fa-solid fa-check' }), ` ${acceptLabel}`);

        const root = el('div', { class: 'rpg-lb-modal rpg-lb-cmp-modal', role: 'dialog' },
            el('div', { class: 'rpg-lb-modal-content rpg-lb-cmp-content' },
                el('div', { class: 'rpg-lb-modal-header' },
                    el('h3', {}, el('i', { class: 'fa-solid fa-code-compare' }), ` ${title}`),
                    el('div', { class: 'rpg-lb-spacer' }),
                    el('button', { type: 'button', class: 'rpg-lb-close', title: rejectTitle, onclick: () => finish('reject') }, '×')),
                el('div', { class: 'rpg-lb-modal-body rpg-lb-cmp-body' },
                    el('div', { class: 'rpg-lb-cmp-head' },
                        el('span', { class: 'rpg-lb-cmp-label' }, leftLabel),
                        el('div', { class: 'rpg-lb-cmp-nav' },
                            el('button', { type: 'button', class: 'rpg-lb-cmp-btn', title: 'Previous change', onclick: () => goTo(current - 1) }, '▲'),
                            el('button', { type: 'button', class: 'rpg-lb-cmp-btn', title: 'Next change', onclick: () => goTo(current + 1) }, '▼'),
                            navLabel,
                            revertBtn),
                        el('span', { class: 'rpg-lb-cmp-label rpg-lb-cmp-label-right' }, `${rightLabel} (editable)`)),
                    el('div', { class: 'rpg-lb-cmp-panes' }, leftScroll, gutter, rightPane, busyEl)),
                el('div', { class: 'rpg-lb-modal-footer rpg-lb-cmp-footer' },
                    el('span', { class: 'rpg-lb-cmp-hint' }, el('i', { class: 'fa-solid fa-circle-info' }), ` ${hint}`),
                    el('div', { class: 'rpg-lb-footer-right' }, regenBtn, rejectBtn, acceptBtn))));

        // ─── Geometry, bands and scroll sync ─────────────────────────────
        const tops = (container, n) => {
            const kids = container.children;
            const t = new Array(n + 1);
            for (let i = 0; i < n; i++) t[i] = kids[i] ? kids[i].offsetTop : 0;
            const last = kids[n - 1];
            t[n] = last ? last.offsetTop + last.offsetHeight : (kids[0] ? kids[0].offsetTop : 0);
            return t;
        };
        const measure = () => {
            geo = { L: tops(leftLines, d.left.length), R: tops(backdrop, d.right.length) };
        };
        const segments = () => d.chunks.map((c) => ({ c, L0: geo.L[c.a0], L1: geo.L[c.a1], R0: geo.R[c.b0], R1: geo.R[c.b1] }));
        const changes = () => d.chunks.filter((c) => c.type !== 'equal');

        const drawGutter = () => {
            if (!geo) return;
            const w = svg.clientWidth || 46, hgt = svg.clientHeight || leftScroll.clientHeight;
            const sl = leftScroll.scrollTop, sr = ta.scrollTop;
            let paths = '';
            arrowLayer.textContent = '';
            const list = changes();
            for (const s of segments()) {
                if (s.c.type === 'equal') continue;
                const l0 = s.L0 - sl, l1 = Math.max(s.L1 - sl, l0 + 1), r0 = s.R0 - sr, r1 = Math.max(s.R1 - sr, r0 + 1);
                if (Math.max(l1, r1) < 0 || Math.min(l0, r0) > hgt) continue;
                const m = w / 2;
                paths += `<path class="rpg-lb-band rpg-lb-band-${s.c.type}" d="M0,${l0} C${m},${l0} ${m},${r0} ${w},${r0} L${w},${r1} C${m},${r1} ${m},${l1} 0,${l1} Z"/>`;
                // Meld-style arrow: put the original back for this change
                const top = Math.max(0, Math.min(hgt - 18, (Math.max(l0, 0) + Math.max(r0, 0)) / 2));
                const idx = list.indexOf(s.c);
                const btn = el('button', {
                    type: 'button',
                    class: 'rpg-lb-cmp-arrow',
                    title: s.c.type === 'insert' ? 'Remove these added lines' : 'Put the original back for this change',
                }, '↶');
                btn.style.top = `${top}px`;
                btn.disabled = busy;
                btn.addEventListener('click', () => revertChunk(s.c, idx));
                arrowLayer.append(btn);
            }
            svg.innerHTML = paths;
        };

        /** Map a y position on one side to the other side, chunk by chunk. */
        const mapY = (y, from) => {
            const segs = segments();
            const [a0, a1, b0, b1] = from === 'R' ? ['R0', 'R1', 'L0', 'L1'] : ['L0', 'L1', 'R0', 'R1'];
            for (const s of segs) {
                if (y >= s[a0] && y < s[a1]) return s[b0] + ((y - s[a0]) / (s[a1] - s[a0])) * (s[b1] - s[b0]);
            }
            const last = segs[segs.length - 1];
            return y >= (last ? last[a1] : 0) ? (last ? last[b1] : 0) + (y - (last ? last[a1] : 0)) : 0;
        };

        const syncFrom = (side) => {
            if (!geo || syncing === (side === 'R' ? 'L' : 'R')) return;
            syncing = side;
            const hgt = leftScroll.clientHeight;
            if (side === 'R') {
                backdrop.scrollTop = ta.scrollTop;
                backdrop.scrollLeft = ta.scrollLeft;
                leftScroll.scrollTop = mapY(ta.scrollTop + hgt / 2, 'R') - hgt / 2;
            } else {
                ta.scrollTop = mapY(leftScroll.scrollTop + hgt / 2, 'L') - hgt / 2;
                backdrop.scrollTop = ta.scrollTop;
            }
            drawGutter();
            requestAnimationFrame(() => { syncing = null; });
        };

        const updateNav = () => {
            const n = changes().length;
            navLabel.textContent = n
                ? (current >= 0 ? `Change ${current + 1} of ${n}` : `${n} change${n === 1 ? '' : 's'}`)
                : 'No differences';
            revertBtn.disabled = busy || !(current >= 0 && current < n);
        };

        const goTo = (k) => {
            const list = changes();
            if (!list.length || !geo) return;
            current = (k + list.length) % list.length;
            const c = list[current];
            const hgt = leftScroll.clientHeight;
            ta.scrollTop = Math.max(0, geo.R[c.b0] - hgt / 3);
            backdrop.scrollTop = ta.scrollTop;
            leftScroll.scrollTop = Math.max(0, geo.L[c.a0] - hgt / 3);
            drawGutter();
            updateNav();
        };

        const refresh = () => {
            d = diffLines(leftText, ta.value);
            const [lh, rh] = renderSides(d);
            leftLines.innerHTML = lh;
            backdrop.innerHTML = rh + '<div class="rpg-lb-dl">​</div>';
            // the textarea's scrollbar narrows its text: mirror that on the backdrop
            const sb = ta.offsetWidth - ta.clientWidth;
            backdrop.style.paddingRight = `calc(var(--rpg-lb-cmp-pad) + ${Math.max(0, sb)}px)`;
            backdrop.scrollTop = ta.scrollTop;
            measure();
            drawGutter();
            if (current >= changes().length) current = -1;
            updateNav();
        };
        const refreshSoon = () => {
            clearTimeout(timer);
            timer = setTimeout(refresh, 120);
        };

        // ─── Per-change revert ───────────────────────────────────────────
        /** Replace the whole right text, keeping the browser's undo history if possible. */
        const setRightText = (text) => {
            const scroll = ta.scrollTop;
            ta.focus();
            ta.select();
            let ok = false;
            try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
            if (!ok || ta.value !== text) ta.value = text;
            ta.scrollTop = scroll;
        };

        const revertChunk = (c, idx) => {
            if (busy || !c || c.type === 'equal') return;
            const lines = ta.value.split('\n');
            lines.splice(c.b0, c.b1 - c.b0, ...d.left.slice(c.a0, c.a1));
            setRightText(lines.join('\n'));
            clearTimeout(timer);
            refresh();
            // stay on the same position in the change list (the reverted one is gone)
            const n = changes().length;
            current = n ? Math.min(Math.max(idx, 0), n - 1) : -1;
            updateNav();
            drawGutter();
        };

        const revertCurrent = () => {
            const list = changes();
            if (current >= 0 && current < list.length) revertChunk(list[current], current);
        };

        // ─── Regenerate / finish ─────────────────────────────────────────
        const setBusy = (on) => {
            busy = on;
            busyEl.style.display = on ? '' : 'none';
            for (const b of [regenBtn, rejectBtn, acceptBtn]) if (b) b.disabled = on;
            ta.readOnly = on;
            updateNav();
            drawGutter();
        };

        const regenerate = async () => {
            if (busy || !onRegenerate) return;
            if (ta.value !== lastGenerated && !confirm('Discard your edits to the new version and generate it again?')) return;
            setBusy(true);
            try {
                const t = await onRegenerate();
                if (typeof t === 'string') {
                    lastGenerated = t;
                    ta.value = t;
                    current = -1;
                    refresh();
                    if (changes().length) goTo(0);
                }
            } catch (err) {
                alert(`Regenerate failed: ${err?.message || err}`);
            } finally {
                setBusy(false);
            }
        };

        const onKey = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                if (!busy) finish('reject');
            }
        };

        let resizeObs = null;
        function finish(action) {
            if (!active || active.root !== root) return;
            active = null;
            clearTimeout(timer);
            document.removeEventListener('keydown', onKey, true);
            if (resizeObs) resizeObs.disconnect();
            root.remove();
            resolve({ action, text: ta.value });
        }

        // ─── Wire up and show ────────────────────────────────────────────
        ta.addEventListener('input', refreshSoon);
        ta.addEventListener('scroll', () => syncFrom('R'));
        leftScroll.addEventListener('scroll', () => syncFrom('L'));
        // keep typing away from SillyTavern's global shortcuts
        for (const t of ['keydown', 'keyup', 'keypress']) root.addEventListener(t, (e) => e.stopPropagation());
        document.addEventListener('keydown', onKey, true);

        if (globalThis.ResizeObserver) {
            let w = 0, hgt = 0;
            resizeObs = new ResizeObserver(() => {
                if (ta.offsetWidth !== w || ta.offsetHeight !== hgt) {
                    w = ta.offsetWidth;
                    hgt = ta.offsetHeight;
                    refreshSoon();
                }
            });
            resizeObs.observe(ta);
        }

        document.body.append(root);
        active = { root, finish };
        requestAnimationFrame(() => {
            refresh();
            if (changes().length) goTo(0);
            ta.focus({ preventScroll: true });
        });
    });
}
