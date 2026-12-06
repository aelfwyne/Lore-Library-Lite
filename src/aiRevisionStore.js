/*
 * Modifications and standalone adaptation Copyright (c) [2026] [aelfwyne @ github].
 *
 * Licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).
 * See the LICENSE file in the project root for full terms.
 */

/**
 * Remembers the last AI suggestion per entry for this session, so a
 * rejected (or accidentally closed) compare window can be reopened with
 * "Reopen Last Suggestion" instead of paying for another generation.
 * Nothing here is persisted.
 */

const lastSuggestions = new Map();

const key = (worldName, uid) => `${worldName}\u0000${Number(uid)}`;

export function rememberSuggestion(worldName, uid, text) {
    if (typeof text === 'string' && text.trim()) lastSuggestions.set(key(worldName, uid), text);
}

export function getSuggestion(worldName, uid) {
    return lastSuggestions.get(key(worldName, uid)) ?? null;
}

export function hasSuggestion(worldName, uid) {
    return lastSuggestions.has(key(worldName, uid));
}

export function forgetSuggestion(worldName, uid) {
    lastSuggestions.delete(key(worldName, uid));
}
