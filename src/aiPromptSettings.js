/*
 * Modifications and standalone adaptation Copyright (c) [2026] [aelfwyne @ github].
 *
 * Licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).
 * See the LICENSE file in the project root for full terms.
 */

/**
 * AI Prompt Settings Screen
 * ────────────────────────────────────────────────────────────────────────
 * A self-contained modal for editing everything the AI Revision Assistant
 * sends to the model: the system prompt, the user prompt template, the
 * output-format instructions, and each lore type's instruction and strict
 * XML template. Lore types can be added, removed, renamed and reordered.
 *
 * Edits are made on a draft copy; nothing is persisted until Save.
 * "Restore Defaults" loads the built-in defaults into the draft (Save to
 * apply, Cancel to back out).
 */

import { escapeHtml } from './utils.js';
import {
    getAiPromptConfig,
    getDefaultAiPromptConfig,
    getDefaultLoreType,
    saveAiPromptConfig,
    buildLoreTypeOptionsHtml,
    buildFormatOptionsHtml,
    FORMAT_NAMES,
    PROMPT_PLACEHOLDERS,
} from './aiPrompts.js';

const MODAL_ID = 'rpg-lb-aiprompts-modal';

const FORMAT_DESCRIPTIONS = {
    'Narrative': 'Prose output.',
    'Key: Value': 'Attribute list output.',
    'XML Tagged': 'Free-form XML tags.',
    'XML Strict Formatting': "Sent together with the selected lore type's Strict XML Template. Only offered for types that have one.",
};

let modalReady = false;

/** @type {{ draft: import('./aiPrompts.js').AiPromptConfig|null, original: string|null, section: string }} */
let state = { draft: null, original: null, section: 'system' };

// ─── Modal shell ────────────────────────────────────────────────────────────

function ensureModal() {
    if (modalReady) return;

    const html = `
    <div id="${MODAL_ID}" class="rpg-lb-modal" style="display:none; z-index: 200010;">
        <div class="rpg-lb-modal-content rpg-lb-aip-content">
            <div class="rpg-lb-modal-header">
                <h3><i class="fa-solid fa-wand-magic-sparkles"></i> AI Prompt Settings</h3>
                <div class="rpg-lb-spacer"></div>
                <button type="button" class="rpg-lb-close" id="rpg-lb-aip-close" title="Close">&times;</button>
            </div>
            <div class="rpg-lb-modal-body rpg-lb-aip-body">
                <nav class="rpg-lb-aip-nav"></nav>
                <div class="rpg-lb-aip-pane"></div>
            </div>
            <div class="rpg-lb-modal-footer rpg-lb-aip-footer">
                <button type="button" id="rpg-lb-aip-restore" class="rpg-lb-btn-import rpg-lb-aip-restore" title="Load the built-in prompts and templates (Save to apply)"><i class="fa-solid fa-rotate-left"></i> Restore Defaults</button>
                <div class="rpg-lb-footer-right">
                    <span class="rpg-lb-aip-dirty" style="display:none;"><i class="fa-solid fa-circle"></i> Unsaved changes</span>
                    <button type="button" id="rpg-lb-aip-cancel" class="rpg-lb-btn-import" style="width:auto;"><i class="fa-solid fa-xmark"></i> Cancel</button>
                    <button type="button" id="rpg-lb-aip-save" class="rpg-lb-btn-new-book" style="width:auto; background: rgba(46, 204, 113, 0.2); border-color: #2ecc71; color: #fff;"><i class="fa-solid fa-floppy-disk"></i> Save</button>
                </div>
            </div>
        </div>
    </div>`;

    $('body').append(html);
    const $m = $(`#${MODAL_ID}`);

    $m.on('click', '#rpg-lb-aip-close, #rpg-lb-aip-cancel', () => closeAiPromptSettings(false));
    $m.on('click', '#rpg-lb-aip-save', () => save());
    $m.on('click', '#rpg-lb-aip-restore', () => restoreDefaults());

    // Keep clicks inside from bubbling to the lorebook modal's
    // click-outside-to-close handler; no click-outside close here either.
    $m.on('click', function (e) { e.stopPropagation(); });

    // Navigation
    $m.on('click', '.rpg-lb-aip-nav-item', function () {
        state.section = this.dataset.section;
        render();
    });
    $m.on('click', '.rpg-lb-aip-add-type', () => addLoreType());

    // Field binding: data-bind="systemPrompt" | "formats.<name>" | "type.<idx>.<field>"
    $m.on('input', '[data-bind]', function () {
        writeBinding(this.dataset.bind, this.value);
        if (this.dataset.bind.endsWith('.name')) refreshNavLabels();
        updateDirty();
    });

    // Per-block reset
    $m.on('click', '[data-reset]', function () {
        resetBlock(this.dataset.reset);
    });

    // Placeholder chips insert at the caret of the template textarea
    $m.on('click', '.rpg-lb-aip-chip', function () {
        const ta = $m.find('[data-bind="userPromptTemplate"]').get(0);
        if (!ta) return;
        const token = `{{${this.dataset.token}}}`;
        const startPos = ta.selectionStart ?? ta.value.length;
        const endPos = ta.selectionEnd ?? ta.value.length;
        ta.value = ta.value.slice(0, startPos) + token + ta.value.slice(endPos);
        ta.focus();
        ta.setSelectionRange(startPos + token.length, startPos + token.length);
        $(ta).trigger('input');
    });

    // Lore type actions
    $m.on('click', '.rpg-lb-aip-type-up', function () { moveLoreType(Number(this.dataset.idx), -1); });
    $m.on('click', '.rpg-lb-aip-type-down', function () { moveLoreType(Number(this.dataset.idx), 1); });
    $m.on('click', '.rpg-lb-aip-type-delete', function () { deleteLoreType(Number(this.dataset.idx)); });

    modalReady = true;
}

// ─── Public API ─────────────────────────────────────────────────────────────

export function openAiPromptSettings() {
    ensureModal();
    const config = getAiPromptConfig();
    state.draft = config;
    state.original = JSON.stringify(config);
    if (!isValidSection(state.section)) state.section = 'system';
    render();
    $(`#${MODAL_ID}`).css('display', 'flex');
}

export function isAiPromptSettingsOpen() {
    const el = document.getElementById(MODAL_ID);
    return !!el && el.style.display !== 'none' && el.style.display !== '';
}

/**
 * Closes the screen, asking first if there are unsaved edits.
 * @param {boolean} skipUnsavedCheck
 */
export function closeAiPromptSettings(skipUnsavedCheck) {
    if (!isAiPromptSettingsOpen()) return;
    if (!skipUnsavedCheck && isDirty()) {
        if (!confirm('You have unsaved changes to the AI prompts.\n\nClick OK to discard them and close, or Cancel to keep editing.')) {
            return;
        }
    }
    $(`#${MODAL_ID}`).css('display', 'none');
    state.draft = null;
    state.original = null;
}

/**
 * Rebuilds every Lore Type / Format dropdown in the given root so it
 * reflects the current saved config, keeping each selection if possible.
 * @param {Element|JQuery} root
 */
export function refreshAiRevisionDropdowns(root) {
    const config = getAiPromptConfig();
    $(root).find('.rpg-lb-type-select').each(function () {
        const $type = $(this);
        const prevType = $type.val();
        $type.html(buildLoreTypeOptionsHtml(prevType, config));
        const $format = $type.closest('.rpg-lb-editor, .rpg-lb-entry').find('.rpg-lb-format-select');
        if ($format.length) {
            $format.html(buildFormatOptionsHtml($type.val(), $format.val(), config));
        }
    });
}

// ─── Draft helpers ──────────────────────────────────────────────────────────

function isDirty() {
    return !!state.draft && JSON.stringify(state.draft) !== state.original;
}

function updateDirty() {
    $(`#${MODAL_ID} .rpg-lb-aip-dirty`).toggle(isDirty());
}

function isValidSection(section) {
    if (['system', 'template', 'formats'].includes(section)) return true;
    const m = /^type:(\d+)$/.exec(section || '');
    return !!m && !!state.draft && Number(m[1]) < state.draft.loreTypes.length;
}

function writeBinding(bind, value) {
    const d = state.draft;
    if (!d) return;
    const parts = bind.split('.');
    if (parts[0] === 'formats') {
        d.formats[parts.slice(1).join('.')] = value;
    } else if (parts[0] === 'type') {
        const t = d.loreTypes[Number(parts[1])];
        if (t) t[parts[2]] = value;
    } else if (bind === 'chatHistoryDepth') {
        const n = parseInt(value, 10);
        d.chatHistoryDepth = Number.isFinite(n) && n >= 0 ? n : 0;
    } else {
        d[bind] = value;
    }
}

function resetBlock(key) {
    const defaults = getDefaultAiPromptConfig();
    const d = state.draft;
    if (key === 'system') {
        d.systemPrompt = defaults.systemPrompt;
    } else if (key === 'template') {
        d.userPromptTemplate = defaults.userPromptTemplate;
        d.defaultInstruction = defaults.defaultInstruction;
        d.chatHistoryDepth = defaults.chatHistoryDepth;
    } else if (key === 'formats') {
        d.formats = { ...defaults.formats };
    } else if (key.startsWith('type:')) {
        const idx = Number(key.slice(5));
        const t = d.loreTypes[idx];
        const def = t && getDefaultLoreType(t.name);
        if (!def) return;
        t.instruction = def.instruction;
        t.strictTemplate = def.strictTemplate;
    }
    render();
}

function restoreDefaults() {
    if (!confirm(
        'Restore all AI prompts and templates to the built-in defaults?\n\n' +
        'This replaces the system prompt, prompt template, format instructions and every lore type. ' +
        'Lore types you added will be removed.\n\n' +
        'Nothing is saved until you click Save.',
    )) return;
    state.draft = getDefaultAiPromptConfig();
    state.section = 'system';
    render();
}

function addLoreType() {
    const d = state.draft;
    let n = 1;
    let name = 'New Type';
    while (d.loreTypes.some((t) => t.name === name)) name = `New Type ${++n}`;
    d.loreTypes.push({ name, instruction: '', strictTemplate: '' });
    state.section = `type:${d.loreTypes.length - 1}`;
    render();
    $(`#${MODAL_ID} [data-bind="type.${d.loreTypes.length - 1}.name"]`).trigger('focus').trigger('select');
}

function moveLoreType(idx, delta) {
    const list = state.draft.loreTypes;
    const to = idx + delta;
    if (to < 0 || to >= list.length) return;
    [list[idx], list[to]] = [list[to], list[idx]];
    state.section = `type:${to}`;
    render();
}

function deleteLoreType(idx) {
    const list = state.draft.loreTypes;
    if (list.length <= 1) {
        alert('At least one lore type is required.');
        return;
    }
    const t = list[idx];
    if (!confirm(`Delete the lore type "${t.name}"?`)) return;
    list.splice(idx, 1);
    state.section = `type:${Math.min(idx, list.length - 1)}`;
    render();
}

function validate() {
    const seen = new Set();
    for (let i = 0; i < state.draft.loreTypes.length; i++) {
        const name = (state.draft.loreTypes[i].name || '').trim();
        if (!name) return { idx: i, msg: 'Every lore type needs a name.' };
        if (seen.has(name.toLowerCase())) return { idx: i, msg: `There are two lore types named "${name}". Names must be unique.` };
        seen.add(name.toLowerCase());
    }
    if (!state.draft.systemPrompt.trim()) {
        return { section: 'system', msg: 'The system prompt is empty. Enter one, or reset this block to the default.' };
    }
    if (!state.draft.userPromptTemplate.trim()) {
        return { section: 'template', msg: 'The prompt template is empty. Enter one, or reset this block to the default.' };
    }
    return null;
}

function save() {
    const problem = validate();
    if (problem) {
        state.section = problem.section || `type:${problem.idx}`;
        render();
        alert(problem.msg);
        return;
    }
    state.draft.loreTypes.forEach((t) => { t.name = t.name.trim(); });
    saveAiPromptConfig(state.draft);
    refreshAiRevisionDropdowns(document.getElementById('rpg-lorebook-modal'));
    closeAiPromptSettings(true);
    if (typeof toastr !== 'undefined') toastr.success('AI prompt settings saved.');
}

// ─── Rendering ──────────────────────────────────────────────────────────────

function render() {
    if (!state.draft) return;
    if (!isValidSection(state.section)) state.section = 'system';
    renderNav();
    renderPane();
    updateDirty();
}

function navItem(section, icon, label, extraClass = '') {
    const active = state.section === section ? 'active' : '';
    return `<button type="button" class="rpg-lb-aip-nav-item ${active} ${extraClass}" data-section="${section}"><i class="fa-solid ${icon}"></i> <span class="rpg-lb-aip-nav-label">${escapeHtml(label)}</span></button>`;
}

function renderNav() {
    const d = state.draft;
    let html = '<div class="rpg-lb-aip-nav-heading">Prompts</div>';
    html += navItem('system', 'fa-shield-halved', 'System Prompt');
    html += navItem('template', 'fa-file-lines', 'Prompt Template');
    html += navItem('formats', 'fa-file-code', 'Output Formats');
    html += '<div class="rpg-lb-aip-nav-heading">Lore Types</div>';
    d.loreTypes.forEach((t, i) => {
        const icon = t.strictTemplate.trim() ? 'fa-code' : 'fa-tag';
        html += navItem(`type:${i}`, icon, t.name || '(unnamed)', 'rpg-lb-aip-nav-type');
    });
    html += '<button type="button" class="rpg-lb-aip-add-type"><i class="fa-solid fa-plus"></i> Add Lore Type</button>';
    $(`#${MODAL_ID} .rpg-lb-aip-nav`).html(html);
}

function refreshNavLabels() {
    const $nav = $(`#${MODAL_ID} .rpg-lb-aip-nav`);
    state.draft.loreTypes.forEach((t, i) => {
        $nav.find(`[data-section="type:${i}"] .rpg-lb-aip-nav-label`).text(t.name || '(unnamed)');
    });
}

function blockHeader(title, desc, resetKey) {
    let html = '<div class="rpg-lb-aip-block-header">';
    html += `<div><h4>${title}</h4>${desc ? `<p class="rpg-lb-aip-desc">${desc}</p>` : ''}</div>`;
    if (resetKey) {
        html += `<button type="button" class="rpg-lb-aip-reset" data-reset="${resetKey}" title="Reset this block to its default"><i class="fa-solid fa-rotate-left"></i> Reset</button>`;
    }
    html += '</div>';
    return html;
}

function textarea(bind, value, rows, extra = '') {
    return `<textarea class="rpg-lb-textarea rpg-lb-aip-textarea" data-bind="${bind}" rows="${rows}" spellcheck="false" ${extra}>${escapeHtml(value)}</textarea>`;
}

function renderPane() {
    const d = state.draft;
    const s = state.section;
    let html = '';

    if (s === 'system') {
        html += blockHeader(
            'System Prompt',
            "Sent as the system prompt for every revision, replacing SillyTavern's roleplay system prompt so the model edits the entry instead of continuing the story.",
            'system',
        );
        html += textarea('systemPrompt', d.systemPrompt, 14, 'style="flex:1;"');
    } else if (s === 'template') {
        html += blockHeader(
            'Prompt Template',
            'The user message sent to the model. Placeholders are filled in at generation time; click one to insert it at the cursor.',
            'template',
        );
        html += '<div class="rpg-lb-aip-chips">';
        for (const p of PROMPT_PLACEHOLDERS) {
            html += `<button type="button" class="rpg-lb-aip-chip" data-token="${p.key}" title="${escapeHtml(p.desc)}">{{${p.key}}}</button>`;
        }
        html += '</div>';
        html += textarea('userPromptTemplate', d.userPromptTemplate, 18, 'style="flex:1; min-height: 220px;"');
        html += '<div class="rpg-lb-aip-row">';
        html += '<div class="rpg-lb-aip-field" style="flex:1;"><label>Default revision instruction <span class="rpg-lb-aip-hint">(used when "Update Lore Prompt" is left blank)</span></label>';
        html += textarea('defaultInstruction', d.defaultInstruction, 2);
        html += '</div>';
        html += '<div class="rpg-lb-aip-field" style="flex: 0 0 140px;"><label>Chat messages to include</label>';
        html += `<input type="number" class="rpg-lb-input" data-bind="chatHistoryDepth" min="0" max="500" value="${Number(d.chatHistoryDepth)}">`;
        html += '</div></div>';
    } else if (s === 'formats') {
        html += blockHeader('Output Formats', 'The instruction sent for each choice in the Format dropdown.', 'formats');
        for (const name of FORMAT_NAMES) {
            html += '<div class="rpg-lb-aip-field">';
            html += `<label>${escapeHtml(name)} <span class="rpg-lb-aip-hint">${escapeHtml(FORMAT_DESCRIPTIONS[name] || '')}</span></label>`;
            html += textarea(`formats.${name}`, d.formats[name] ?? '', 3);
            html += '</div>';
        }
    } else if (s.startsWith('type:')) {
        const idx = Number(s.slice(5));
        const t = d.loreTypes[idx];
        const hasDefault = !!getDefaultLoreType(t.name);
        html += blockHeader('Lore Type', 'Each lore type appears in the Lore Type dropdown of the AI Revision Assistant.', hasDefault ? s : '');
        html += '<div class="rpg-lb-aip-row">';
        html += '<div class="rpg-lb-aip-field" style="flex:1;"><label>Name</label>';
        html += `<input type="text" class="rpg-lb-input" data-bind="type.${idx}.name" value="${escapeHtml(t.name)}">`;
        html += '</div>';
        html += '<div class="rpg-lb-aip-type-actions">';
        html += `<button type="button" class="rpg-lb-aip-icon-btn rpg-lb-aip-type-up" data-idx="${idx}" title="Move up" ${idx === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>`;
        html += `<button type="button" class="rpg-lb-aip-icon-btn rpg-lb-aip-type-down" data-idx="${idx}" title="Move down" ${idx === d.loreTypes.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>`;
        html += `<button type="button" class="rpg-lb-aip-icon-btn rpg-lb-aip-type-delete" data-idx="${idx}" title="Delete lore type"><i class="fa-solid fa-trash"></i></button>`;
        html += '</div></div>';
        html += '<div class="rpg-lb-aip-field"><label>Category instruction <span class="rpg-lb-aip-hint">({{TYPE_GUIDANCE}})</span></label>';
        html += textarea(`type.${idx}.instruction`, t.instruction, 4);
        html += '</div>';
        html += '<div class="rpg-lb-aip-field" style="flex:1; display:flex; flex-direction:column;"><label>Strict XML Template <span class="rpg-lb-aip-hint">Leave empty to hide "XML Strict Formatting" for this type.</span></label>';
        html += textarea(`type.${idx}.strictTemplate`, t.strictTemplate, 18, 'style="flex:1; min-height: 240px;"');
        html += '</div>';
    }

    const $pane = $(`#${MODAL_ID} .rpg-lb-aip-pane`);
    $pane.html(html).scrollTop(0);
}
