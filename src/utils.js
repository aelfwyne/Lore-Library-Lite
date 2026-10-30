/*
 * Modifications and standalone adaptation Copyright (c) [2026] [aelfwyne @ github].
 * Contains code extracted and modified from [Doom's Enhancement Suite for SillyTavern] 
 * Copyright (c) [DangerDaza].
 *
 * Portions of the code were used from the original project, heavily modified for the reduced
 * scope of this project. Full compliance with AGPL-3.0 is maintained, and all source code is 
 * provided for free.
 *
 * Licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).
 * See the LICENSE file in the project root for full terms.
 */

export function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
// ─── Shared entry display helpers (desktop rows + mobile cards) ─────────────

const POSITION_BADGES = { 0: '↑Char', 1: '↓Char', 2: '↑AN', 3: '↓AN', 4: '@D', 5: '↑EM', 6: '↓EM', 7: 'Outlet' };

/**
 * Short label for an entry's insertion position, e.g. "↑Char" or "@D 4".
 * @param {Object} entry
 * @returns {string}
 */
export function getPositionBadgeText(entry) {
    const pos = entry?.position;
    const label = POSITION_BADGES[pos] ?? '↑Char';
    return Number(pos) === 4 ? `${label} d${entry.depth ?? 4}` : label;
}

/**
 * Rough token estimate for an entry's content (same heuristic used elsewhere).
 * @param {Object|string} entryOrContent
 * @returns {number}
 */
export function estimateEntryTokens(entryOrContent) {
    const text = typeof entryOrContent === 'string' ? entryOrContent : (entryOrContent?.content || '');
    return Math.round(text.length / 3.5);
}
