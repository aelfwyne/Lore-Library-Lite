/*
 * Modifications and standalone adaptation Copyright (c) [2026] [aelfwyne @ github].
 *
 * Licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).
 * See the LICENSE file in the project root for full terms.
 */

/**
 * Global World Info Settings pop-out
 * ────────────────────────────────────────────────────────────────────────
 * Replaces the old inline "Global Settings" expander. Works like the AI
 * Prompt Settings screen: values are edited on a draft and only pushed to
 * SillyTavern's World Info settings on Save (Cancel discards).
 */

import { escapeHtml } from './utils.js';
import { getGlobalWISettings, setGlobalWISetting } from './lorebookAPI.js';

const MODAL_ID = 'rpg-lb-globalwi-modal';

/** Field definitions, in display order. */
const NUMBER_FIELDS = [
    { key: 'world_info_depth', label: 'Scan Depth', min: 0, max: 1000, help: 'How many recent messages are scanned for keywords.' },
    { key: 'world_info_budget', label: 'Context %', min: 1, max: 100, help: 'Maximum share of the context window World Info may use.' },
    { key: 'world_info_budget_cap', label: 'Budget Cap (tokens)', min: 0, max: 65536, help: 'Hard token limit for World Info. 0 = no cap.' },
    { key: 'world_info_min_activations', label: 'Min Activations', min: 0, max: 100, help: 'Keep scanning further back until at least this many entries trigger. 0 = off.' },
    { key: 'world_info_min_activations_depth_max', label: 'Min Activations: Max Depth', min: 0, max: 100, help: 'How far back that extra scanning may go. 0 = unlimited.' },
    { key: 'world_info_max_recursion_steps', label: 'Max Recursion Steps', min: 0, max: 10, help: 'Limit on recursive scan passes. 0 = unlimited.' },
];

const STRATEGY_OPTIONS = [
    { value: 0, label: 'Sorted Evenly' },
    { value: 1, label: 'Character Lore First' },
    { value: 2, label: 'Global Lore First' },
];

const CHECKBOX_FIELDS = [
    { key: 'world_info_include_names', label: 'Include Names', help: 'Include message sender names in the scanned text.' },
    { key: 'world_info_recursive', label: 'Recursive Scan', help: 'Activated entries can trigger other entries.' },
    { key: 'world_info_case_sensitive', label: 'Case Sensitive', help: 'Keywords must match capitalization.' },
    { key: 'world_info_match_whole_words', label: 'Match Whole Words', help: 'Keywords only match complete words.' },
    { key: 'world_info_use_group_scoring', label: 'Use Group Scoring', help: 'Choose among inclusion-group entries by number of matching keys.' },
    { key: 'world_info_overflow_alert', label: 'Alert On Overflow', help: 'Show a warning when World Info exceeds its budget.' },
];

const ALL_KEYS = [
    ...NUMBER_FIELDS.map((f) => f.key),
    'world_info_character_strategy',
    ...CHECKBOX_FIELDS.map((f) => f.key),
];

let modalReady = false;
let onSavedCallback = null;
/** @type {{ draft: Object|null, original: Object|null }} */
let state = { draft: null, original: null };

// ─── Modal shell ────────────────────────────────────────────────────────────

function ensureModal() {
    if (modalReady) return;

    const html = `
    <div id="${MODAL_ID}" class="rpg-lb-modal" style="display:none; z-index: 200010;">
        <div class="rpg-lb-modal-content rpg-lb-gwi-content">
            <div class="rpg-lb-modal-header">
                <h3><i class="fa-solid fa-sliders"></i> Global World Info Settings</h3>
                <div class="rpg-lb-spacer"></div>
                <button type="button" class="rpg-lb-close" id="rpg-lb-gwi-close" title="Close">&times;</button>
            </div>
            <div class="rpg-lb-modal-body rpg-lb-gwi-body"></div>
            <div class="rpg-lb-modal-footer rpg-lb-gwi-footer">
                <span class="rpg-lb-gwi-note"><i class="fa-solid fa-globe"></i> These apply to all chats and characters.</span>
                <div class="rpg-lb-footer-right">
                    <span class="rpg-lb-aip-dirty rpg-lb-gwi-dirty" style="display:none;"><i class="fa-solid fa-circle"></i> Unsaved changes</span>
                    <button type="button" id="rpg-lb-gwi-cancel" class="rpg-lb-btn-import" style="width:auto;"><i class="fa-solid fa-xmark"></i> Cancel</button>
                    <button type="button" id="rpg-lb-gwi-save" class="rpg-lb-btn-new-book" style="width:auto; background: rgba(46, 204, 113, 0.2); border-color: #2ecc71; color: #fff;"><i class="fa-solid fa-floppy-disk"></i> Save</button>
                </div>
            </div>
        </div>
    </div>`;

    $('body').append(html);
    const $m = $(`#${MODAL_ID}`);

    $m.on('click', '#rpg-lb-gwi-close, #rpg-lb-gwi-cancel', () => closeGlobalSettings(false));
    $m.on('click', '#rpg-lb-gwi-save', () => save());

    $m.on('input change', '[data-gwi]', function () {
        if (!state.draft) return;
        const key = this.dataset.gwi;
        if (this.type === 'checkbox') {
            state.draft[key] = this.checked;
        } else {
            const n = Number(this.value);
            state.draft[key] = Number.isFinite(n) ? n : state.original[key];
        }
        updateDirty();
    });

    modalReady = true;
}

// ─── Public API ─────────────────────────────────────────────────────────────

/**
 * @param {{ onSaved?: Function }} [options]
 */
export function openGlobalSettings(options = {}) {
    ensureModal();
    onSavedCallback = options.onSaved || null;

    const current = getGlobalWISettings();
    const snapshot = {};
    for (const key of ALL_KEYS) snapshot[key] = normalize(key, current[key]);
    state.original = snapshot;
    state.draft = { ...snapshot };

    render();
    $(`#${MODAL_ID}`).css('display', 'flex');
}

export function isGlobalSettingsOpen() {
    const el = document.getElementById(MODAL_ID);
    return !!el && el.style.display !== 'none' && el.style.display !== '';
}

/**
 * @param {boolean} skipUnsavedCheck
 */
export function closeGlobalSettings(skipUnsavedCheck) {
    if (!isGlobalSettingsOpen()) return;
    if (!skipUnsavedCheck && changedKeys().length > 0) {
        if (!confirm('You have unsaved changes to the Global World Info settings.\n\nClick OK to discard them and close, or Cancel to keep editing.')) {
            return;
        }
    }
    $(`#${MODAL_ID}`).css('display', 'none');
    state = { draft: null, original: null };
}

// ─── Internals ──────────────────────────────────────────────────────────────

function normalize(key, value) {
    if (CHECKBOX_FIELDS.some((f) => f.key === key)) return Boolean(value);
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

function changedKeys() {
    if (!state.draft) return [];
    return ALL_KEYS.filter((k) => state.draft[k] !== state.original[k]);
}

function updateDirty() {
    $(`#${MODAL_ID} .rpg-lb-gwi-dirty`).toggle(changedKeys().length > 0);
}

function save() {
    for (const field of NUMBER_FIELDS) {
        const v = state.draft[field.key];
        if (v < field.min || v > field.max) {
            alert(`${field.label} must be between ${field.min} and ${field.max}.`);
            $(`#${MODAL_ID} [data-gwi="${field.key}"]`).trigger('focus');
            return;
        }
    }
    for (const key of changedKeys()) {
        setGlobalWISetting(key, state.draft[key]);
    }
    closeGlobalSettings(true);
    if (typeof onSavedCallback === 'function') onSavedCallback();
    if (typeof toastr !== 'undefined') toastr.success('Global World Info settings saved.');
}

function render() {
    const d = state.draft;
    let html = '';

    html += '<section class="rpg-lb-gwi-section"><h4><i class="fa-solid fa-magnifying-glass"></i> Scanning &amp; Budget</h4>';
    html += '<div class="rpg-lb-gwi-grid">';
    for (const f of NUMBER_FIELDS) {
        html += '<label class="rpg-lb-gwi-field">';
        html += `<span class="rpg-lb-gwi-label">${escapeHtml(f.label)}</span>`;
        html += `<input type="number" class="rpg-lb-input" data-gwi="${f.key}" value="${d[f.key]}" min="${f.min}" max="${f.max}">`;
        html += `<span class="rpg-lb-gwi-help">${escapeHtml(f.help)}</span>`;
        html += '</label>';
    }
    html += '</div></section>';

    html += '<section class="rpg-lb-gwi-section"><h4><i class="fa-solid fa-layer-group"></i> Insertion</h4>';
    html += '<label class="rpg-lb-gwi-field">';
    html += '<span class="rpg-lb-gwi-label">Insertion Strategy</span>';
    html += '<select class="rpg-lb-select" data-gwi="world_info_character_strategy">';
    for (const o of STRATEGY_OPTIONS) {
        html += `<option value="${o.value}" ${Number(d.world_info_character_strategy) === o.value ? 'selected' : ''}>${escapeHtml(o.label)}</option>`;
    }
    html += '</select>';
    html += '<span class="rpg-lb-gwi-help">Order in which character-linked and global lorebooks are inserted.</span>';
    html += '</label></section>';

    html += '<section class="rpg-lb-gwi-section"><h4><i class="fa-solid fa-toggle-on"></i> Matching &amp; Behavior</h4>';
    html += '<div class="rpg-lb-gwi-checks">';
    for (const f of CHECKBOX_FIELDS) {
        html += '<label class="rpg-lb-wi-checkbox rpg-lb-gwi-check">';
        html += `<input type="checkbox" data-gwi="${f.key}" ${d[f.key] ? 'checked' : ''}>`;
        html += '<span class="rpg-lb-check-box"><i class="fa-solid fa-check"></i></span>';
        html += `<span class="rpg-lb-gwi-check-text"><span class="rpg-lb-gwi-label">${escapeHtml(f.label)}</span><span class="rpg-lb-gwi-help">${escapeHtml(f.help)}</span></span>`;
        html += '</label>';
    }
    html += '</div></section>';

    $(`#${MODAL_ID} .rpg-lb-gwi-body`).html(html).scrollTop(0);
    updateDirty();
}
