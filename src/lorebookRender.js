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

import { getSettings, saveSettings } from '../index.js';
import * as lorebookAPI from './lorebookAPI.js';
import * as campaignManager from './campaignManager.js';
import { getLorebookModal } from './lorebookModal.js';
import { renderMobileLorebook, initMobileLorebookEventDelegation, renderEntriesForBook } from './lorebookMobile.js';
import { escapeHtml, getPositionBadgeText, estimateEntryTokens } from './utils.js';
import { buildLoreTypeOptionsHtml, buildFormatOptionsHtml } from './aiPrompts.js';
import { hasSuggestion, getSuggestion, rememberSuggestion, forgetSuggestion } from './aiRevisionStore.js';
import { openCompareDialog, isCompareDialogOpen } from './lorebookDiffView.js';
import { openXmlFormEditor, isXmlFormEditorOpen, closeXmlFormEditor } from './lorebookXmlEditor.js';
import { refreshPopoutHighlight, expandAllPopoutFolds } from './lorebookPopoutHighlight.js';
import { openAiPromptSettings, isAiPromptSettingsOpen, closeAiPromptSettings } from './aiPromptSettings.js';
import { openGlobalSettings, isGlobalSettingsOpen, closeGlobalSettings } from './globalSettingsModal.js';

const CAMPAIGN_ICONS = [
    'fa-dragon', 'fa-hat-wizard', 'fa-wand-sparkles', 'fa-shield-halved',
    'fa-skull-crossbones', 'fa-crown', 'fa-dungeon',
    'fa-rocket', 'fa-robot', 'fa-atom', 'fa-satellite', 'fa-meteor', 'fa-user-astronaut',
    'fa-mountain-sun', 'fa-tree', 'fa-water', 'fa-globe', 'fa-seedling',
    'fa-ghost', 'fa-heart', 'fa-masks-theater', 'fa-gun', 'fa-car', 'fa-city',
    'fa-house', 'fa-scroll',
    'fa-folder', 'fa-book', 'fa-star', 'fa-fire', 'fa-bolt', 'fa-gem',
];

const CAMPAIGN_COLORS = [
    '#e94560', '#e07b39', '#f0c040', '#2ecc71', '#1abc9c',
    '#4a7ba7', '#9b59b6', '#e84393', '#95a5a6', '',
];

function buildIconPickerHtml(campaignId, currentIcon, currentColor) {
    let html = `<div class="rpg-lb-icon-picker" data-campaign="${campaignId}">`;
    html += '<div class="rpg-lb-icon-grid">';
    for (const icon of CAMPAIGN_ICONS) {
        const isSelected = icon === currentIcon ? ' selected' : '';
        html += `<button class="rpg-lb-icon-option${isSelected}" data-icon="${icon}" title="${icon.replace('fa-', '')}"><i class="fa-solid ${icon}"></i></button>`;
    }
    html += '</div><div class="rpg-lb-color-row">';
    for (const color of CAMPAIGN_COLORS) {
        const isSelected = color === currentColor ? ' selected' : '';
        if (color) {
            html += `<button class="rpg-lb-color-swatch${isSelected}" data-color="${color}" style="background:${color};" title="${color}"></button>`;
        } else {
            html += `<button class="rpg-lb-color-swatch${isSelected}" data-color="" title="Default"><i class="fa-solid fa-xmark"></i></button>`;
        }
    }
    html += '</div></div>';
    return html;
}

let saveDebounceTimer = null;
function debouncedSave(worldName, data) {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = setTimeout(() => {
        lorebookAPI.saveWorldData(worldName, data);
    }, 500);
}

let searchDebounceTimer = null;

let selectedBook = null;
let selectedEntry = null;
let expandedEditor = false;
let currentSortMode = 'order';

export function resetLorebookViewState() {
    selectedBook = null;
    selectedEntry = null;
    expandedEditor = false;
    currentSortMode = getSettings().lorebook?.lastSortMode || 'order';
}

export function setSelectedBookAndEntry(bookName, uid) {
    selectedBook = bookName;
    selectedEntry = uid != null ? { world: bookName, uid: Number(uid) } : null;
    expandedEditor = false;
}

let middlePanelData = null;
let middlePanelEntries = [];

export function renderLorebook() {
    const body = document.querySelector('#rpg-lorebook-modal .rpg-lb-modal-body');
    if (!body) return;

    if (isMobileView()) {
        renderMobileLorebook();
        return;
    }

    renderListView(body);
    renderFooter();
}

function renderListView(body) {
    if (expandedEditor && selectedEntry) {
        body.innerHTML = renderExpandedEditor();
    } else {
        const hasEditor = selectedEntry ? 'true' : 'false';
        let html = `<div class="rpg-lb-list-layout" data-mobile-panel="left" data-has-editor="${hasEditor}">`;
        html += renderLeftPanel();
        html += renderMiddlePanel();
        html += renderRightPanel();
        html += '</div>';
        body.innerHTML = html;
    }
}

function renderLeftPanel() {
    const allNames = lorebookAPI.getAllWorldNames();
    const activeNames = lorebookAPI.getActiveWorldNames();
    const campaigns = campaignManager.getCampaignsInOrder();
    const unfiled = campaignManager.getUnfiledBooks();
    const settings = getSettings();
    const lb = settings.lorebook || {};
    const lastFilter = lb.lastFilter || 'all';

    let html = '<aside class="rpg-lb-panel-left">';

    html += '<div class="rpg-lb-panel-header">';
    html += '<div class="rpg-lb-search-wrap"><i class="fa-solid fa-magnifying-glass"></i>';
    html += `<input type="text" class="rpg-lb-search" placeholder="Search..." value="${escapeHtml(lb.lastSearch || '')}">`;
    html += '</div>';
    html += '<div class="rpg-lb-filter-pills">';
    html += `<button class="rpg-lb-fpill ${lastFilter === 'all' ? 'active' : ''}" data-filter="all">All</button>`;
    html += `<button class="rpg-lb-fpill ${lastFilter === 'active' ? 'active' : ''}" data-filter="active">Active</button>`;
    html += `<button class="rpg-lb-fpill ${lastFilter === 'inactive' ? 'active' : ''}" data-filter="inactive">Inactive</button>`;
    html += '</div></div>';

    html += '<div class="rpg-lb-tree-list">';

    for (const { id, campaign } of campaigns) {
        const isCollapsed = campaignManager.isCampaignCollapsed(id);
        const books = (campaign.books || []).filter(b => allNames.includes(b));
        const activeInCampaign = books.filter(b => activeNames.includes(b)).length;

        const visibleBooks = lastFilter === 'active'
            ? books.filter(b => activeNames.includes(b))
            : lastFilter === 'inactive'
                ? books.filter(b => !activeNames.includes(b))
                : books;
        if (visibleBooks.length === 0 && lastFilter !== 'all') continue;

		const allBooksActive = books.length > 0 && activeInCampaign === books.length;

        html += `<div class="rpg-lb-campaign-group" data-campaign="${id}">`;
        html += `<div class="rpg-lb-campaign-header ${isCollapsed ? 'collapsed' : ''}" data-campaign="${id}">`;
        const iconClass = campaign.icon || 'fa-folder';
        const iconColor = campaign.color ? ` style="color: ${escapeHtml(campaign.color)};"` : '';
        html += `<i class="fa-solid ${escapeHtml(iconClass)} rpg-lb-campaign-icon" data-campaign="${id}"${iconColor} title="Click to change icon"></i>`;

		html += `<span class="rpg-lb-campaign-name">${escapeHtml(campaign.name)}</span>`;
        html += `<span class="rpg-lb-campaign-stats">${activeInCampaign}/${books.length}</span>`;
        // Tooltip clarifies that toggling the library folder activates/deactivates every lorebook inside it globally across all chats and characters
        html += `<div class="rpg-lb-toggle rpg-lb-campaign-toggle ${allBooksActive ? 'active' : ''}" data-type="campaign" data-campaign="${id}" title="Library Level (Global): Toggle all lorebooks in '${escapeHtml(campaign.name)}' globally across ALL chats and characters."></div>`;
        html += `<button class="rpg-lb-campaign-delete" data-campaign="${id}" title="Delete"><i class="fa-solid fa-trash"></i></button>`;

        html += `<i class="fa-solid fa-chevron-down rpg-lb-campaign-chevron ${isCollapsed ? '' : 'rotated'}"></i>`;
        html += '</div>';

        html += `<div class="rpg-lb-campaign-body" ${isCollapsed ? 'style="display:none;"' : ''}>`;
        for (const worldName of books) {
            html += buildTreeBookHtml(worldName, activeNames, lastFilter);
        }
        html += '</div></div>';
    }

    if (unfiled.length > 0) {
        const isUnfiledCollapsed = campaignManager.isCampaignCollapsed('unfiled');
        const visibleUnfiled = lastFilter === 'active'
            ? unfiled.filter(b => activeNames.includes(b))
            : lastFilter === 'inactive'
                ? unfiled.filter(b => !activeNames.includes(b))
                : unfiled;

        if (visibleUnfiled.length > 0 || lastFilter === 'all') {
            html += '<div class="rpg-lb-campaign-group unfiled-group" data-campaign="unfiled">';
            html += `<div class="rpg-lb-campaign-header ${isUnfiledCollapsed ? 'collapsed' : ''}" data-campaign="unfiled">`;
            html += '<i class="fa-solid fa-folder-open rpg-lb-campaign-icon"></i>';
            html += '<span class="rpg-lb-campaign-name">Unfiled</span>';
            html += `<span class="rpg-lb-campaign-stats">${unfiled.length}</span>`;
            html += `<i class="fa-solid fa-chevron-down rpg-lb-campaign-chevron ${isUnfiledCollapsed ? '' : 'rotated'}"></i>`;
            html += '</div>';
            html += `<div class="rpg-lb-campaign-body" ${isUnfiledCollapsed ? 'style="display:none;"' : ''}>`;
            for (const worldName of unfiled) {
                html += buildTreeBookHtml(worldName, activeNames, lastFilter);
            }
            html += '</div></div>';
        }
    }

    html += '</div>';

    html += '<div class="rpg-lb-panel-actions">';
    html += '<button class="rpg-lb-tab-add" title="New Library"><i class="fa-solid fa-folder-plus"></i></button>';
    html += '<button class="rpg-lb-btn-new-book"><i class="fa-solid fa-plus"></i> Lorebook</button>';
    html += '<button class="rpg-lb-btn-import"><i class="fa-solid fa-file-import"></i> Import</button>';
    html += '<input type="file" class="rpg-lb-import-file" accept=".json,.lorebook,.png" hidden>';
    html += '</div>';

    html += '<div class="rpg-lb-settings-buttons">'
        + '<button type="button" class="rpg-lb-settings-btn rpg-lb-global-settings-btn" title="Scan depth, budget, recursion and matching options for World Info (all chats)"><i class="fa-solid fa-sliders"></i> Global WI Settings</button>'
        + '<button type="button" class="rpg-lb-settings-btn rpg-lb-ai-settings" title="Edit the prompts and XML templates used for AI generation"><i class="fa-solid fa-wand-magic-sparkles"></i> AI Prompts</button>'
        + '</div>';

    html += '</aside>';

    setTimeout(() => {
        const leftPanel = document.querySelector('.rpg-lb-panel-left');
        if (!leftPanel) return;
        applyStatusFilter(leftPanel, lb.lastFilter || 'all');
        const searchVal = (lb.lastSearch || '').trim().toLowerCase();
        if (searchVal) applySearchFilter(leftPanel, searchVal);
    }, 0);

    return html;
}

function buildTreeBookHtml(worldName, activeNames, filter) {
    const isActive = activeNames.includes(worldName);
    const w = escapeHtml(worldName);
    const isSelected = selectedBook === worldName;

    if (filter === 'active' && !isActive) return '';
    if (filter === 'inactive' && isActive) return '';


	let html = `<div class="rpg-lb-tree-book ${isActive ? 'active-book' : 'inactive'} ${isSelected ? 'selected' : ''}" data-world="${w}">`;
    // Tooltip explicitly clarifies that this toggle activates the lorebook globally across all chats and characters in SillyTavern (Global World Info scope), not just the current active conversation
    html += `<div class="rpg-lb-toggle ${isActive ? 'active' : ''}" data-type="book" data-world="${w}" title="Lorebook Level (Global): Toggle '${w}' (${isActive ? 'Active' : 'Inactive'}). When active, entries are scanned globally across ALL chats and characters."></div>`;
    html += `<i class="fa-solid fa-book rpg-lb-tree-book-icon"></i>`;

    html += `<span class="rpg-lb-tree-book-name">${w}</span>`;
    html += `<span class="rpg-lb-tree-book-badge">...</span>`;
    html += '</div>';
    return html;
}

function renderMiddlePanel() {
    let html = '<section class="rpg-lb-panel-middle">';

    html += '<button class="rpg-lb-mobile-back" data-target="left"><i class="fa-solid fa-chevron-left"></i> Libraries</button>';

    if (!selectedBook) {
        html += '<div class="rpg-lb-placeholder"><i class="fa-solid fa-arrow-left"></i><p>Select a lorebook</p></div>';
        html += '</section>';
        return html;
    }

    const w = escapeHtml(selectedBook);
    const isBookActive = lorebookAPI.isWorldActive(selectedBook);

    html += '<div class="rpg-lb-panel-header">';
    html += `<h4 class="rpg-lb-panel-title"><i class="fa-solid fa-book"></i> ${w}</h4>`;
    html += '<div class="rpg-lb-panel-header-actions">';
    html += `<button class="rpg-lb-spine-export" data-world="${w}" title="Export"><i class="fa-solid fa-file-export"></i></button>`;
    html += `<button class="rpg-lb-spine-delete" data-world="${w}" title="Delete"><i class="fa-solid fa-trash"></i></button>`;
    html += '</div></div>';

    if (!isBookActive) {
        html += '<div class="rpg-lb-inactive-banner"><i class="fa-solid fa-eye-slash"></i> Book is deactivated — entries won\'t be scanned</div>';
    }

    html += '<div class="rpg-lb-panel-toolbar" style="display: flex; gap: 8px; align-items: center;">';
    html += '<select class="rpg-lb-entry-sort" title="Sort entries" style="flex: 1;">';
    html += `<option value="order" ${currentSortMode === 'order' ? 'selected' : ''}>By Order</option>`;
    html += `<option value="title" ${currentSortMode === 'title' ? 'selected' : ''}>By Title</option>`;
    html += `<option value="tokens" ${currentSortMode === 'tokens' ? 'selected' : ''}>By Tokens</option>`;
    html += `<option value="status" ${currentSortMode === 'status' ? 'selected' : ''}>By Status</option>`;
    html += '</select>';
    html += '<div class="rpg-lb-search-wrap" style="flex: 1; position: relative;">';
    html += '<i class="fa-solid fa-magnifying-glass" style="position: absolute; left: 8px; top: 50%; transform: translateY(-50%); font-size: 0.75em; color: #888;"></i>';
    html += '<input type="text" class="rpg-lb-entry-search-input" placeholder="Filter entries..." style="width: 100%; background: rgba(0, 0, 0, 0.2); border: 1px solid rgba(74, 123, 167, 0.15); color: #ccc; border-radius: 6px; padding: 5px 8px 5px 26px; font-size: 0.78em; outline: none;">';
    html += '</div>';
    html += '</div>';

    html += `<div class="rpg-lb-entry-list ${!isBookActive ? 'book-inactive' : ''}" data-world="${w}">`;
    html += '<div class="rpg-lb-loading"><i class="fa-solid fa-spinner fa-spin"></i> Loading entries...</div>';
    html += '</div>';

    html += `<div class="rpg-lb-panel-actions"><button class="rpg-lb-btn-add-entry" data-world="${w}"><i class="fa-solid fa-plus"></i> New Entry</button></div>`;

    html += '</section>';

    setTimeout(() => loadMiddlePanelEntries(selectedBook), 0);

    return html;
}

async function loadMiddlePanelEntries(worldName) {
    const container = document.querySelector(`.rpg-lb-entry-list[data-world="${CSS.escape(worldName)}"]`);
    if (!container) return;

    const data = await lorebookAPI.loadWorldData(worldName);
    if (!data) {
        container.innerHTML = '<div class="rpg-lb-placeholder"><p>Failed to load</p></div>';
        return;
    }

    middlePanelData = data;
    middlePanelEntries = lorebookAPI.getEntriesSorted(data, currentSortMode);

    let html = '';
    for (const { uid, entry } of middlePanelEntries) {
        html += buildEntryRowHtml(worldName, uid, entry);
    }

    if (middlePanelEntries.length === 0) {
        html = '<div class="rpg-lb-placeholder"><p>No entries yet</p></div>';
    }

    container.innerHTML = html;

    const bookEl = document.querySelector(`.rpg-lb-tree-book[data-world="${CSS.escape(worldName)}"] .rpg-lb-tree-book-badge`);
    if (bookEl) bookEl.textContent = `${middlePanelEntries.length}`;
}

function buildEntryRowHtml(worldName, uid, entry) {
    const w = escapeHtml(worldName);
    const isEnabled = !entry.disable;
    const titleText = entry.comment || `Entry ${uid}`;
    const tokEst = estimateEntryTokens(entry);
    const isSelected = selectedEntry && selectedEntry.world === worldName && selectedEntry.uid === uid;

    let stateEmoji = '🟢';
    if (entry.constant) stateEmoji = '🔵';
    else if (entry.vectorized) stateEmoji = '🔗';

    // Mirrors the mobile entry header: badges, inline Order and a Delete button.
    let html = `<div class="rpg-lb-entry-row ${isSelected ? 'selected' : ''} ${isEnabled ? '' : 'disabled'}" data-world="${w}" data-uid="${uid}">`;
    html += `<div class="rpg-lb-toggle ${isEnabled ? 'active' : ''}" data-type="entry" data-world="${w}" data-uid="${uid}"></div>`;
    html += `<span class="rpg-lb-entry-row-state">${stateEmoji}</span>`;
    html += `<span class="rpg-lb-entry-row-title" title="${escapeHtml(titleText)}">${escapeHtml(titleText)}</span>`;
    html += `<span class="rpg-lb-entry-badge rpg-lb-entry-pos-badge" title="Insertion position">${escapeHtml(getPositionBadgeText(entry))}</span>`;
    html += `<span class="rpg-lb-entry-badge rpg-lb-entry-tok-badge" title="Estimated tokens">~${tokEst} tok</span>`;
    html += `<div class="rpg-lb-entry-order-inline" title="Insertion order"><span>Order</span><input type="number" value="${entry.order ?? 100}" min="0" max="9999" data-world="${w}" data-uid="${uid}" data-field="order"></div>`;
    html += `<button class="rpg-lb-entry-action-btn rpg-lb-entry-delete rpg-lb-entry-row-delete" data-world="${w}" data-uid="${uid}" title="Delete entry"><i class="fa-solid fa-trash"></i></button>`;
    html += '</div>';
    return html;
}

/**
 * Re-renders every visible list of a book's entries (desktop middle panel
 * and/or the expanded mobile accordion) after entries were added/removed.
 * @param {string} worldName
 */
async function refreshBookEntries(worldName) {
    if (selectedBook === worldName && document.querySelector('.rpg-lb-panel-middle')) {
        await loadMiddlePanelEntries(worldName);
    }
    const mobileLists = document.querySelectorAll(`#rpg-lorebook-modal .rpg-lb-lore-entries[data-world="${CSS.escape(worldName)}"]`);
    for (const list of mobileLists) {
        if (list.style.display !== 'none' || list.children.length) {
            await renderEntriesForBook(worldName, list);
        }
    }
}

/**
 * After one field of an entry changes, update every place it is displayed
 * (desktop row, mobile header, open editor) without re-rendering.
 */
function syncEntryDisplays(worldName, uid, field, entry, $source) {
    if (!entry) return;
    const $modal = $('#rpg-lorebook-modal');
    const sel = `[data-world="${CSS.escape(worldName)}"][data-uid="${uid}"]`;
    const $hosts = $modal.find(`.rpg-lb-entry-row${sel}, .rpg-lb-entry${sel}`);

    if (field === 'comment') {
        const title = entry.comment || `Entry ${uid}`;
        $hosts.find('.rpg-lb-entry-row-title').text(title).attr('title', title);
        $hosts.find('.rpg-lb-entry-title-text').text(title);
    }
    if (field === 'position' || field === 'depth') {
        $hosts.find('.rpg-lb-entry-pos-badge').text(getPositionBadgeText(entry));
    }
    if (field === 'content') {
        $hosts.find('.rpg-lb-entry-tok-badge').text(`~${estimateEntryTokens(entry)} tok`);
    }
    if (field === 'order') {
        $modal.find(`input[data-field="order"]${sel}`).not($source).val(entry.order ?? 100);
    }
}
function renderRightPanel() {
    let html = '<main class="rpg-lb-panel-right">';

    html += `<button class="rpg-lb-mobile-back" data-target="middle"><i class="fa-solid fa-chevron-left"></i> ${selectedBook ? escapeHtml(selectedBook) : 'Entries'}</button>`;

    if (!selectedEntry) {
        html += '<div class="rpg-lb-placeholder"><i class="fa-solid fa-pen-to-square"></i><p>Select an entry to edit</p></div>';
        html += '</main>';
        return html;
    }

    const entry = findSelectedEntry();
    if (!entry) {
        html += '<div class="rpg-lb-placeholder"><p>Entry not found</p></div>';
        html += '</main>';
        return html;
    }

    html += buildEditorHtml(selectedEntry.world, selectedEntry.uid, entry, false);
    html += '</main>';

    return html;
}

function renderExpandedEditor() {
    const entry = findSelectedEntry();
    if (!entry) return '<div class="rpg-lb-placeholder"><p>Entry not found</p></div>';

    const campaign = campaignManager.getCampaignForBook(selectedEntry.world);
    const campaignName = campaign ? campaign.campaign.name : 'Unfiled';

    let html = '<div class="rpg-lb-expanded-layout">';
    html += '<div class="rpg-lb-breadcrumb">';
    html += '<button class="rpg-lb-breadcrumb-back" title="Back to list"><i class="fa-solid fa-arrow-left"></i></button>';
    html += `<span class="rpg-lb-breadcrumb-text">`;
    html += `<span class="rpg-lb-breadcrumb-part">${escapeHtml(campaignName)}</span>`;
    html += `<i class="fa-solid fa-chevron-right"></i>`;
    html += `<span class="rpg-lb-breadcrumb-part">${escapeHtml(selectedEntry.world)}</span>`;
    html += `<i class="fa-solid fa-chevron-right"></i>`;
    html += `<span class="rpg-lb-breadcrumb-part">${escapeHtml(entry.comment || `Entry ${selectedEntry.uid}`)}</span>`;
    html += '</span></div>';

    html += '<div class="rpg-lb-expanded-editor">';
    html += buildEditorHtml(selectedEntry.world, selectedEntry.uid, entry, true);
    html += '</div></div>';

    return html;
}

function findSelectedEntry() {
    if (!selectedEntry) return null;
    if (middlePanelData && selectedEntry.world === selectedBook) {
        const found = middlePanelEntries.find(e => e.uid === selectedEntry.uid);
        if (found) return found.entry;
    }
    return null;
}

function buildEditorHtml(worldName, uid, entry, isExpanded) {
    const w = escapeHtml(worldName);
    const tokEst = Math.round((entry.content?.length || 0) / 3.5);

    let html = '<div class="rpg-lb-editor" data-world="' + w + '" data-uid="' + uid + '">';

    html += '<div class="rpg-lb-editor-header">';
    html += `<span class="rpg-lb-editor-title"><i class="fa-solid fa-scroll"></i> ${escapeHtml(entry.comment || `Entry ${uid}`)}</span>`;
    if (!isExpanded) {
        html += '<button class="rpg-lb-expand-btn" title="Expand to full width"><i class="fa-solid fa-expand"></i></button>';
        html += '<button class="rpg-lb-close-editor-btn" title="Close editor"><i class="fa-solid fa-xmark"></i></button>';
    }
    html += '</div>';

    html += '<div class="rpg-lb-form-section"><div class="rpg-lb-form-row">';
    html += `<div class="rpg-lb-field-group"><div class="rpg-lb-field-label"><i class="fa-solid fa-tag"></i> Title / Memo</div><input class="rpg-lb-input" type="text" value="${escapeHtml(entry.comment || '')}" data-world="${w}" data-uid="${uid}" data-field="comment"></div>`;
    html += '</div></div>';

    const posVal = entry.position ?? 0;
    const roleVal = entry.role ?? 0;
    html += '<div class="rpg-lb-form-section"><div class="rpg-lb-form-row">';
    html += `<div class="rpg-lb-field-group sm"><div class="rpg-lb-field-label"><i class="fa-solid fa-circle-dot"></i> Status</div>`;
    html += `<select class="rpg-lb-select rpg-lb-state-select" data-world="${w}" data-uid="${uid}" data-field="entryState" title="Entry Status">`;
    html += `<option value="normal" ${!entry.constant && !entry.vectorized ? 'selected' : ''}>🟢 Normal</option>`;
    html += `<option value="constant" ${entry.constant ? 'selected' : ''}>🔵 Constant</option>`;
    html += `<option value="vectorized" ${entry.vectorized ? 'selected' : ''}>🔗 Vectorized</option>`;
    html += `</select></div>`;
    html += `<div class="rpg-lb-field-group sm"><div class="rpg-lb-field-label"><i class="fa-solid fa-fingerprint"></i> UID</div><input class="rpg-lb-input" type="text" value="${uid}" disabled style="opacity:0.5;text-align:center;"></div>`;
    html += `<div class="rpg-lb-field-group md"><div class="rpg-lb-field-label"><i class="fa-solid fa-location-dot"></i> Position</div>`;
    html += `<select class="rpg-lb-select rpg-lb-position-select" data-world="${w}" data-uid="${uid}" data-field="position">`;
    html += `<option value="0" data-role="" ${posVal == 0 ? 'selected' : ''}>↑Char — Before Char Defs</option>`;
    html += `<option value="1" data-role="" ${posVal == 1 ? 'selected' : ''}>↓Char — After Char Defs</option>`;
    html += `<option value="2" data-role="" ${posVal == 2 ? 'selected' : ''}>↑AN — Before Author's Note</option>`;
    html += `<option value="3" data-role="" ${posVal == 3 ? 'selected' : ''}>↓AN — After Author's Note</option>`;
    html += `<option value="4" data-role="0" ${posVal == 4 && roleVal == 0 ? 'selected' : ''}>@D ⚙️ — At Depth (System)</option>`;
    html += `<option value="4" data-role="1" ${posVal == 4 && roleVal == 1 ? 'selected' : ''}>@D 👤 — At Depth (User)</option>`;
    html += `<option value="4" data-role="2" ${posVal == 4 && roleVal == 2 ? 'selected' : ''}>@D 🤖 — At Depth (Assistant)</option>`;
    html += `<option value="5" data-role="" ${posVal == 5 ? 'selected' : ''}>↑EM — Before Examples</option>`;
    html += `<option value="6" data-role="" ${posVal == 6 ? 'selected' : ''}>↓EM — After Examples</option>`;
    html += `<option value="7" data-role="" ${posVal == 7 ? 'selected' : ''}>➡️ Outlet</option>`;
    html += '</select></div>';
    html += `<div class="rpg-lb-field-group sm"><div class="rpg-lb-field-label"><i class="fa-solid fa-layer-group"></i> Depth</div><input class="rpg-lb-input rpg-lb-number" type="number" value="${entry.depth ?? 4}" data-world="${w}" data-uid="${uid}" data-field="depth"></div>`;
    html += '</div>';

    html += `<div class="rpg-lb-form-row rpg-lb-outlet-row" ${posVal != 7 ? 'style="display:none;"' : ''}>`;
    html += `<div class="rpg-lb-field-group"><div class="rpg-lb-field-label"><i class="fa-solid fa-plug"></i> Outlet Name</div>`;
    html += `<input class="rpg-lb-input" type="text" value="${escapeHtml(entry.outletName || '')}" data-world="${w}" data-uid="${uid}" data-field="outletName" placeholder="Outlet Name"></div>`;
    html += '</div></div>';

    html += '<div class="rpg-lb-keywords-card compact-row">';
    html += '<div class="rpg-lb-kw-section"><div class="rpg-lb-kw-section-header"><div class="rpg-lb-field-label"><i class="fa-solid fa-key"></i> Primary Keywords</div></div>';
    html += `<textarea class="rpg-lb-input rpg-lb-kw-textarea" data-world="${w}" data-uid="${uid}" data-field="key" rows="2" placeholder="Comma-separated keywords">${(entry.key || []).join(', ')}</textarea></div>`;

    html += '<div class="rpg-lb-kw-booleans">';
    html += `<div class="rpg-lb-field-label"><i class="fa-solid fa-code-branch"></i> Logic</div>`;
    html += `<select class="rpg-lb-kw-logic-select" data-world="${w}" data-uid="${uid}" data-field="selectiveLogic">`;
    html += `<option value="0" ${entry.selectiveLogic == 0 ? 'selected' : ''}>AND ANY</option>`;
    html += `<option value="1" ${entry.selectiveLogic == 1 ? 'selected' : ''}>AND ALL</option>`;
    html += `<option value="2" ${entry.selectiveLogic == 2 ? 'selected' : ''}>NOT ALL</option>`;
    html += `<option value="3" ${entry.selectiveLogic == 3 ? 'selected' : ''}>NOT ANY</option>`;
    html += '</select>';
    html += `<label class="rpg-lb-wi-checkbox" style="margin-top: 6px;"><input type="checkbox" ${entry.selective ? 'checked' : ''} data-world="${w}" data-uid="${uid}" data-field="selective"><span class="rpg-lb-check-box"><i class="fa-solid fa-check"></i></span> Selective</label>`;
    html += '</div>';

    html += '<div class="rpg-lb-kw-section"><div class="rpg-lb-kw-section-header"><div class="rpg-lb-field-label"><i class="fa-solid fa-key"></i> Secondary Keywords</div></div>';
    html += `<textarea class="rpg-lb-input rpg-lb-kw-textarea secondary" data-world="${w}" data-uid="${uid}" data-field="keysecondary" rows="2" placeholder="Comma-separated secondary keywords">${(entry.keysecondary || []).join(', ')}</textarea></div>`;
    html += '</div>';

    html += '<div class="rpg-lb-form-section">';
    html += '<div class="rpg-lb-field-label" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">';
    html += '<span><i class="fa-solid fa-align-left"></i> Content</span>';
    html += `<button type="button" class="rpg-lb-btn-popout" data-world="${w}" data-uid="${uid}" style="background: rgba(74, 123, 167, 0.15); border: 1px solid rgba(74, 123, 167, 0.3); color: #ccc; border-radius: 4px; padding: 4px 10px; cursor: pointer; font-size: 0.9em; transition: background 0.2s;"><i class="fa-solid fa-expand"></i> Pop-out Editor</button>`;
    html += `<button type="button" class="rpg-lb-btn-xmlform" data-world="${w}" data-uid="${uid}" style="background: rgba(74, 123, 167, 0.15); border: 1px solid rgba(74, 123, 167, 0.3); color: #ccc; border-radius: 4px; padding: 4px 10px; cursor: pointer; font-size: 0.9em; transition: background 0.2s; margin-left: 6px;" title="Build a form from the XML tags in this entry's content"><i class="fa-solid fa-code"></i> XML Form Editor</button>`;
    html += '</div>';

    html += `<textarea class="rpg-lb-textarea" data-world="${w}" data-uid="${uid}" data-field="content" rows="${isExpanded ? 10 : 5}">${escapeHtml(entry.content || '')}</textarea>`;
    html += '<div class="rpg-lb-content-footer">';
    html += `<span class="rpg-lb-token-count"><i class="fa-solid fa-coins"></i> ~${tokEst} tokens</span>`;
    html += `<label class="rpg-lb-wi-checkbox"><input type="checkbox" ${entry.selective ? 'checked' : ''} data-world="${w}" data-uid="${uid}" data-field="selective"><span class="rpg-lb-check-box"><i class="fa-solid fa-check"></i></span> Selective</label>`;
    html += '</div></div>';

    html += '<div class="rpg-lb-form-section"><div class="rpg-lb-form-row">';
    html += `<div class="rpg-lb-field-group sm"><div class="rpg-lb-field-label"><i class="fa-solid fa-sort-numeric-up"></i> Order</div><input class="rpg-lb-input rpg-lb-number" type="number" value="${entry.order ?? 100}" data-world="${w}" data-uid="${uid}" data-field="order"></div>`;
    html += `<div class="rpg-lb-field-group sm"><div class="rpg-lb-field-label"><i class="fa-solid fa-percent"></i> Trigger %</div><input class="rpg-lb-input rpg-lb-number" type="number" value="${entry.probability ?? 100}" data-world="${w}" data-uid="${uid}" data-field="probability"></div>`;
    html += `<div class="rpg-lb-field-group sm"><div class="rpg-lb-field-label"><i class="fa-solid fa-magnifying-glass"></i> Scan Depth</div><input class="rpg-lb-input rpg-lb-number" type="number" value="${entry.scanDepth ?? ''}" placeholder="Global" data-world="${w}" data-uid="${uid}" data-field="scanDepth"></div>`;
    html += `<div class="rpg-lb-field-group"><div class="rpg-lb-field-label"><i class="fa-solid fa-object-group"></i> Inclusion Group</div><input class="rpg-lb-input" type="text" value="${escapeHtml(entry.group || '')}" placeholder="Group label" data-world="${w}" data-uid="${uid}" data-field="group"></div>`;
    html += '</div></div>';

    html += '<div class="rpg-lb-section-divider collapsed"><i class="fa-solid fa-sliders"></i> Advanced Options <i class="fa-solid fa-chevron-down rpg-lb-section-toggle"></i></div>';
    html += '<div class="rpg-lb-collapsible-section" style="display:none;">';

    html += '<div class="rpg-lb-form-row">';
    html += buildTriStateSelect(w, uid, 'caseSensitive', 'Case Sensitive', entry.caseSensitive);
    html += buildTriStateSelect(w, uid, 'matchWholeWords', 'Match Whole Words', entry.matchWholeWords);
    html += buildTriStateSelect(w, uid, 'useGroupScoring', 'Group Scoring', entry.useGroupScoring);
    html += '</div>';

    html += '<div class="rpg-lb-form-row">';
    html += `<div class="rpg-lb-field-group sm"><div class="rpg-lb-field-label">Group Weight</div><input class="rpg-lb-input rpg-lb-number" type="number" value="${entry.groupWeight ?? 100}" data-world="${w}" data-uid="${uid}" data-field="groupWeight"></div>`;
    html += `<div class="rpg-lb-field-group" style="display:flex;align-items:flex-end;padding-bottom:2px;"><label class="rpg-lb-wi-checkbox"><input type="checkbox" ${entry.groupOverride ? 'checked' : ''} data-world="${w}" data-uid="${uid}" data-field="groupOverride"><span class="rpg-lb-check-box"><i class="fa-solid fa-check"></i></span> Prioritize in group</label></div>`;
    html += '</div>';

    html += '<div class="rpg-lb-form-row">';
    html += `<div class="rpg-lb-field-group sm"><div class="rpg-lb-field-label"><i class="fa-solid fa-thumbtack"></i> Sticky</div><input class="rpg-lb-input rpg-lb-number" type="number" value="${entry.sticky ?? ''}" placeholder="Off" data-world="${w}" data-uid="${uid}" data-field="sticky"></div>`;
    html += `<div class="rpg-lb-field-group sm"><div class="rpg-lb-field-label"><i class="fa-solid fa-clock"></i> Cooldown</div><input class="rpg-lb-input rpg-lb-number" type="number" value="${entry.cooldown ?? ''}" placeholder="Off" data-world="${w}" data-uid="${uid}" data-field="cooldown"></div>`;
    html += `<div class="rpg-lb-field-group sm"><div class="rpg-lb-field-label"><i class="fa-solid fa-hourglass-start"></i> Delay</div><input class="rpg-lb-input rpg-lb-number" type="number" value="${entry.delay ?? ''}" placeholder="Off" data-world="${w}" data-uid="${uid}" data-field="delay"></div>`;
    html += `<div class="rpg-lb-field-group sm"><div class="rpg-lb-field-label"><i class="fa-solid fa-repeat"></i> Recursion Lv</div><input class="rpg-lb-input rpg-lb-number" type="number" value="${entry.delayUntilRecursion ?? 0}" data-world="${w}" data-uid="${uid}" data-field="delayUntilRecursion"></div>`;
    html += '</div>';

    html += '<div class="rpg-lb-wi-checkbox-row">';
    html += buildCheckbox(w, uid, 'excludeRecursion', 'Non-recursable', entry.excludeRecursion);
    html += buildCheckbox(w, uid, 'preventRecursion', 'Prevent recursion', entry.preventRecursion);
    html += buildCheckbox(w, uid, 'ignoreBudget', 'Ignore budget', entry.ignoreBudget);
    html += buildCheckbox(w, uid, 'useProbability', 'Use probability', entry.useProbability !== false);
    html += buildCheckbox(w, uid, 'constant', 'Constant', entry.constant);
    html += '</div>';

    html += '<div class="rpg-lb-form-row">';
    html += `<div class="rpg-lb-field-group"><div class="rpg-lb-field-label"><i class="fa-solid fa-bolt"></i> Automation ID</div><input class="rpg-lb-input" type="text" value="${escapeHtml(entry.automationId || '')}" placeholder="( None )" data-world="${w}" data-uid="${uid}" data-field="automationId"></div>`;
    html += '</div>';

    html += '</div>';

    html += '<div class="rpg-lb-form-section rpg-lb-ai-revision-section">';
    html += '<div class="rpg-lb-section-divider collapsed"><i class="fa-solid fa-wand-magic-sparkles"></i> AI Revision Assistant <i class="fa-solid fa-chevron-down rpg-lb-section-toggle"></i></div>';
    html += '<div class="rpg-lb-collapsible-section" style="display:none; padding-top: 8px;">';
    html += '<div class="rpg-lb-ai-settings-link-row"><button type="button" class="rpg-lb-ai-settings rpg-lb-ai-settings-link" title="Edit the prompts and XML templates used for AI generation"><i class="fa-solid fa-gear"></i> Edit Prompts &amp; Templates</button></div>';

    html += '<div class="rpg-lb-form-row" style="margin-bottom: 8px;">';
    html += '<div class="rpg-lb-field-group md"><div class="rpg-lb-field-label"><i class="fa-solid fa-tags"></i> Lore Type</div>';
    html += `<select class="rpg-lb-select rpg-lb-type-select" data-world="${w}" data-uid="${uid}">`;
    html += buildLoreTypeOptionsHtml();
    html += '</select></div>';

    html += '<div class="rpg-lb-field-group md"><div class="rpg-lb-field-label"><i class="fa-solid fa-file-code"></i> Format</div>';
    html += `<select class="rpg-lb-select rpg-lb-format-select" data-world="${w}" data-uid="${uid}">`;
    html += buildFormatOptionsHtml();
    html += '</select></div>';
    html += '</div>'; // closes the Lore Type / Format row

    html += `<div class="rpg-lb-field-group" style="margin-bottom: 8px;">`;
    html += `<div class="rpg-lb-field-label"><i class="fa-solid fa-comment-dots"></i> Update Lore Prompt</div>`;
    html += `<textarea class="rpg-lb-textarea rpg-lb-update-prompt" data-world="${w}" data-uid="${uid}" rows="2" placeholder="e.g., Update this entry to reflect recent developments..."></textarea>`;
    html += `</div>`;

    html += '<div class="rpg-lb-revision-actions">';
    html += `<button type="button" class="rpg-lb-btn-suggest-revision" data-world="${w}" data-uid="${uid}"><i class="fa-solid fa-bolt"></i> Suggest Revision</button>`;
    html += `<button type="button" class="rpg-lb-btn-reopen-revision" data-world="${w}" data-uid="${uid}" title="Open the last suggestion for this entry again" style="${hasSuggestion(worldName, uid) ? '' : 'display:none;'}"><i class="fa-solid fa-clock-rotate-left"></i> Reopen Last Suggestion</button>`;
    html += '</div>';
    html += '<div class="rpg-lb-revision-hint"><i class="fa-solid fa-code-compare"></i> The suggestion opens side by side with the current entry. Edit it, revert single changes, then Accept to save it into the entry or Reject to discard it.</div>';

    html += '</div></div>';

    html += '<div class="rpg-lb-editor-actions">';
    html += `<button class="rpg-lb-entry-action-btn rpg-lb-entry-delete" data-world="${w}" data-uid="${uid}" title="Delete"><i class="fa-solid fa-trash"></i> Delete</button>`;
    html += '</div>';

    html += '</div>';
    return html;
}

function buildTriStateSelect(w, uid, field, label, value) {
    return `<div class="rpg-lb-field-group md"><div class="rpg-lb-field-label">${label}</div><select class="rpg-lb-select" data-world="${w}" data-uid="${uid}" data-field="${field}"><option value="null" ${value === null || value === undefined ? 'selected' : ''}>Use global</option><option value="true" ${value === true ? 'selected' : ''}>Yes</option><option value="false" ${value === false ? 'selected' : ''}>No</option></select></div>`;
}

function buildCheckbox(w, uid, field, label, checked) {
    return `<label class="rpg-lb-wi-checkbox"><input type="checkbox" ${checked ? 'checked' : ''} data-world="${w}" data-uid="${uid}" data-field="${field}"><span class="rpg-lb-check-box"><i class="fa-solid fa-check"></i></span> ${label}</label>`;
}

function renderFooter() {
    const footer = document.querySelector('#rpg-lorebook-modal .rpg-lb-modal-footer');
    if (!footer) return;

    const allNames = lorebookAPI.getAllWorldNames();
    const activeNames = lorebookAPI.getActiveWorldNames();
    const gs = lorebookAPI.getGlobalWISettings();
    const budgetCap = gs.world_info_budget_cap || 0;

    let html = '<div class="rpg-lb-footer-left">';
    html += `<span class="rpg-lb-footer-dot"></span>`;
    html += `<span class="rpg-lb-footer-stat">Active: ${activeNames.length} Lorebooks</span>`;
    html += `<span class="rpg-lb-footer-stat">Total: ${allNames.length} Lorebooks</span>`;
    html += '</div>';

    html += '<div class="rpg-lb-footer-right">';
    if (budgetCap > 0) {
        html += `<span class="rpg-lb-footer-stat">Budget Cap: ${budgetCap} tokens</span>`;
        html += '<div class="rpg-lb-context-bar"><div class="rpg-lb-context-fill" style="width: 0%"></div></div>';
    }
    html += '</div>';

    footer.innerHTML = html;
}

function applyStatusFilter(container, filter) {
    if (filter === 'all') {
        container.querySelectorAll('.rpg-lb-campaign-group').forEach(g => g.style.display = '');
        return;
    }
    const books = container.querySelectorAll('.rpg-lb-tree-book');
    for (const book of books) {
        const isActive = book.classList.contains('active-book');
        if (filter === 'active') {
            book.style.display = isActive ? '' : 'none';
        } else if (filter === 'inactive') {
            book.style.display = isActive ? 'none' : '';
        }
    }
    container.querySelectorAll('.rpg-lb-campaign-group').forEach(group => {
        const visibleBooks = group.querySelectorAll('.rpg-lb-tree-book:not([style*="display: none"])');
        group.style.display = visibleBooks.length === 0 ? 'none' : '';
    });
}

function applySearchFilter(container, query) {
    const books = container.querySelectorAll('.rpg-lb-tree-book');
    for (const book of books) {
        const name = (book.dataset.world || '').toLowerCase();
        if (!name.includes(query)) {
            book.style.display = 'none';
        }
    }
}

function syncAllBookToggleStates() {
    const $modal = $('#rpg-lorebook-modal');
    $modal.find('.rpg-lb-tree-book').each(function () {
        const $book = $(this);
        const worldName = $book.data('world');
        const isActive = lorebookAPI.isWorldActive(worldName);
        $book.find('.rpg-lb-toggle[data-type="book"]').toggleClass('active', isActive);
        $book.toggleClass('active-book', isActive).toggleClass('inactive', !isActive);
    });
    $modal.find('.rpg-lb-book-spine').each(function () {
        const $spine = $(this);
        const worldName = $spine.data('world');
        const isActive = lorebookAPI.isWorldActive(worldName);
        $spine.find('.rpg-lb-toggle[data-type="book"]').toggleClass('active', isActive);
        $spine.toggleClass('active-book', isActive).toggleClass('inactive', !isActive);
    });
}

function refreshActiveStats() {
    const $modal = $('#rpg-lorebook-modal');
    const activeNames = lorebookAPI.getActiveWorldNames();

    $modal.find('.rpg-lb-campaign-group').each(function () {
        const $group = $(this);
        const campaignId = $group.data('campaign');
        const $statsSpan = $group.find('.rpg-lb-campaign-stats').first();
        const books = $group.find('.rpg-lb-tree-book, .rpg-lb-book-spine');
        let groupActive = 0;
        books.each(function () {
            if (activeNames.includes($(this).data('world'))) groupActive++;
        });
        if (campaignId === 'unfiled') {
            $statsSpan.text(`${books.length}`);
        } else {
            $statsSpan.text(`${groupActive}/${books.length}`);
        }
    });

    renderFooter();
}

function refreshCampaignToggles() {
    const $modal = $('#rpg-lorebook-modal');
    const activeNames = lorebookAPI.getActiveWorldNames();

    $modal.find('.rpg-lb-campaign-toggle').each(function () {
        const $toggle = $(this);
        const $group = $toggle.closest('.rpg-lb-campaign-group');
        const $books = $group.find('.rpg-lb-tree-book, .rpg-lb-book-spine');
        if ($books.length === 0) { $toggle.removeClass('active'); return; }
        let allActive = true;
        $books.each(function () {
            if (!activeNames.includes($(this).data('world'))) { allActive = false; return false; }
        });
        $toggle.toggleClass('active', allActive);
    });
}

function isMobileView() {
    const isSmallScreen = window.matchMedia('(max-width: 1024px)').matches;
    const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    return isSmallScreen || isMobileUA;
}

function setMobilePanel(panel) {
    const layout = document.querySelector('.rpg-lb-list-layout');
    if (layout) layout.dataset.mobilePanel = panel;
}

function updateMiddlePanel() {
    const container = document.querySelector('.rpg-lb-panel-middle');
    if (!container) return;
    const parent = container.parentElement;
    if (!parent) return;
    const newHtml = renderMiddlePanel();
    const temp = document.createElement('div');
    temp.innerHTML = newHtml;
    parent.replaceChild(temp.firstElementChild, container);
}

function updateRightPanel() {
    const container = document.querySelector('.rpg-lb-panel-right');
    if (!container) return;
    const parent = container.parentElement;
    if (!parent) return;
    const newHtml = renderRightPanel();
    const temp = document.createElement('div');
    temp.innerHTML = newHtml;
    parent.replaceChild(temp.firstElementChild, container);
    const layout = document.querySelector('.rpg-lb-list-layout');
    if (layout) layout.dataset.hasEditor = selectedEntry ? 'true' : 'false';
}

export function initLorebookEventDelegation() {
    const $modal = $('#rpg-lorebook-modal');
    if (!$modal.length) return;

    initMobileLorebookEventDelegation();

    let resizeDebounceTimer = null;
    $(window).off('resize.rpgLorebook').on('resize.rpgLorebook', function () {
        const modal = getLorebookModal();
        if (modal && modal.isOpen()) {
            clearTimeout(resizeDebounceTimer);
            resizeDebounceTimer = setTimeout(() => {
                renderLorebook();
            }, 150);
        }
    });

    let popoutState = {
        isOpen: false,
        worldName: null,
        uid: null,
        originalText: '',
        $sourceTextarea: null
    };

    $modal.on('click', '.rpg-lb-btn-popout', function(e) {
        e.preventDefault();
        const worldName = $(this).data('world');
        const uid = $(this).data('uid');
        const $sourceTextarea = $(this).closest('.rpg-lb-form-section').find('textarea[data-field="content"]');

        popoutState = {
            isOpen: true,
            worldName,
            uid,
            originalText: $sourceTextarea.val(),
            $sourceTextarea
        };

        $('#rpg-lb-popout-textarea').val(popoutState.originalText);
        $('#rpg-lb-popout-modal').css('display', 'flex');
        refreshPopoutHighlight();
    });

    $modal.on('click', '.rpg-lb-btn-xmlform', function (e) {
        e.preventDefault();
        const $sourceTextarea = $(this).closest('.rpg-lb-form-section').find('textarea[data-field="content"]');
        openXmlFormEditor($sourceTextarea.get(0));
    });

    function closePopoutEditor(force = false) {
        if (!popoutState.isOpen) return;
        expandAllPopoutFolds(); // never let a collapsed "<tag>…</tag>" stub leak into a save/dirty-check
        const currentText = $('#rpg-lb-popout-textarea').val();

        if (!force && currentText !== popoutState.originalText) {
            const userWantsToSave = confirm("You have unsaved changes in the editor.\n\nClick OK to Save and close.\nClick Cancel to keep the editor open.");
            if (userWantsToSave) {
                savePopoutEditor();
                return;
            } else {
                return;
            }
        }

        $('#rpg-lb-popout-modal').css('display', 'none');
        popoutState.isOpen = false;
    }

    function savePopoutEditor() {
        if (!popoutState.isOpen) return;

        expandAllPopoutFolds(); // ditto — the saved text must be the real content, never a fold stub
        const newText = $('#rpg-lb-popout-textarea').val();
        popoutState.$sourceTextarea.val(newText).trigger('input'); 
        popoutState.originalText = newText;
        closePopoutEditor(true);
    }

    $('body').off('click', '#rpg-lb-popout-save').on('click', '#rpg-lb-popout-save', function() {
        savePopoutEditor();
    });

    $('body').off('click', '#rpg-lb-popout-close').on('click', '#rpg-lb-popout-close', function() {
        closePopoutEditor();
    });

    // Pop-out Editor → compare view. The compare window is just another way
    // to edit the same unsaved draft: left = the entry as it was when the
    // Pop-out Editor opened, right = the current draft (editable).
    // "Back to Editor" carries the right side back into the Pop-out Editor;
    // "Save & Close" saves it to the entry straight away.
    $('body').off('click', '#rpg-lb-popout-compare').on('click', '#rpg-lb-popout-compare', async function () {
        if (!popoutState.isOpen || isCompareDialogOpen()) return;
        expandAllPopoutFolds(); // compare the real text, never fold stubs
        const draft = $('#rpg-lb-popout-textarea').val();

        let title = 'Compare Changes';
        try {
            const data = await lorebookAPI.loadWorldData(popoutState.worldName);
            const entry = data?.entries?.[popoutState.uid];
            if (entry) title = `Compare Changes: ${entry.comment || `Entry ${popoutState.uid}`}`;
        } catch { /* title is cosmetic */ }

        const result = await openCompareDialog({
            title,
            leftText: popoutState.originalText,
            rightText: draft,
            leftLabel: 'Entry (as opened)',
            rightLabel: 'Your edits',
            acceptLabel: 'Save & Close',
            acceptTitle: 'Save the right side into the entry and close the editor',
            rejectLabel: 'Back to Editor',
            rejectTitle: 'Return to the Pop-out Editor (your edits are kept, not saved yet)',
            rejectIcon: 'fa-arrow-left',
            hint: 'Edit the right side and watch the differences update. ↶ puts the original back for one change.',
        });

        if (!popoutState.isOpen) return;
        $('#rpg-lb-popout-textarea').val(result.text);
        refreshPopoutHighlight();
        if (result.action === 'accept') {
            savePopoutEditor();
        } else {
            $('#rpg-lb-popout-textarea').trigger('focus');
        }
    });

    $('body').off('click', '#rpg-lb-popout-discard').on('click', '#rpg-lb-popout-discard', function() {
        expandAllPopoutFolds(); // so a "just collapsed, nothing else changed" state isn't seen as dirty
        const currentText = $('#rpg-lb-popout-textarea').val();
        if (currentText !== popoutState.originalText) {
            if (confirm("Are you sure you want to discard your changes?")) {
                closePopoutEditor(true);
            }
        } else {
            closePopoutEditor(true);
        }
    });

    $('body').off('click', '#rpg-lb-popout-modal').on('click', '#rpg-lb-popout-modal', function(e) {
        if (e.target === this) {
            e.preventDefault();
            e.stopPropagation();
        }
    });

    $modal.on('click', '.rpg-lb-close', function () {
        const modal = getLorebookModal();
        if (modal) modal.close();
    });

    $modal.on('click', function (e) {
        if (e.target === $modal[0]) {
            if ($modal.find('.rpg-lb-lock').hasClass('is-locked')) {
                return;
            }
            const modal = getLorebookModal();
            if (modal) modal.close();
        }
    });

	// Fullscreen button toggle handler (Desktop viewport maximize)
    $modal.on('click', '.rpg-lb-fullscreen', function () {
        const $btn = $(this);
        const $icon = $btn.find('i');
        const $content = $modal.find('.rpg-lb-modal-content');
        
        $content.toggleClass('is-fullscreen');
        
        if ($content.hasClass('is-fullscreen')) {
            $icon.removeClass('fa-maximize fa-expand').addClass('fa-minimize fa-compress');
            $btn.attr('title', 'Restore window size');
        } else {
            $icon.removeClass('fa-minimize fa-compress').addClass('fa-maximize fa-expand');
            $btn.attr('title', 'Toggle fullscreen view');
        }
    });

    // Lock button toggle handler
    $modal.on('click', '.rpg-lb-lock', function () {
        const $btn = $(this);
        const $icon = $btn.find('i');
        
        $btn.toggleClass('is-locked');
        
        if ($btn.hasClass('is-locked')) {
            $icon.removeClass('fa-lock-open').addClass('fa-lock');
            $btn.attr('title', 'Unlock modal');
        } else {
            $icon.removeClass('fa-lock').addClass('fa-lock-open');
            $btn.attr('title', 'Lock modal (prevent accidental close)');
        }
    });

    // AI Prompt Settings (header gear + "Edit Prompts & Templates" link)
    $modal.on('click', '.rpg-lb-ai-settings', function (e) {
        e.preventDefault();
        e.stopPropagation();
        openAiPromptSettings();
    });

    // Only offer "XML Strict Formatting" for lore types that have a strict template.
    // Covers both the desktop editor (.rpg-lb-editor) and mobile cards (.rpg-lb-entry).
    $modal.on('change', '.rpg-lb-type-select', function () {
        const $scope = $(this).closest('.rpg-lb-editor, .rpg-lb-entry');
        const $format = $scope.find('.rpg-lb-format-select');
        const available = lorebookAPI.hasStrictTemplate($(this).val());

        $format.find('option[value="XML Strict Formatting"]')
            .prop({ hidden: !available, disabled: !available });

        if (!available && $format.val() === 'XML Strict Formatting') {
            $format.val('XML Tagged');
        }
    });

    // ─── AI Revision → Meld-style compare window ───────────────────────
    // The suggestion opens side by side with the current entry. Accept
    // writes the (edited) right side into the entry's Content and saves.

    const revisionBusy = new Set();

    /** Current AI options for an entry, read from its editor (desktop or mobile). */
    function readRevisionParams($scope, fallback) {
        if (!$scope || !$scope.length || !document.body.contains($scope[0])) return fallback;
        return {
            promptText: $scope.find('.rpg-lb-update-prompt').val()?.trim() || '',
            loreType: $scope.find('.rpg-lb-type-select').val() || 'NPC',
            format: $scope.find('.rpg-lb-format-select').val() || 'Narrative',
        };
    }

    function revisionScopeFor($el) {
        return $el.closest('.rpg-lb-editor, .rpg-lb-entry');
    }

    async function generateRevision(worldName, uid, params) {
        const data = await lorebookAPI.loadWorldData(worldName);
        const entry = data?.entries?.[uid];
        if (!entry) throw new Error('This entry no longer exists.');
        return lorebookAPI.suggestEntryRevision(params.promptText, entry, params.loreType, params.format);
    }

    function updateReopenButtons(worldName, uid) {
        const sel = `.rpg-lb-btn-reopen-revision[data-world="${CSS.escape(worldName)}"][data-uid="${uid}"]`;
        $modal.find(sel).css('display', hasSuggestion(worldName, uid) ? '' : 'none');
    }

    /** Write accepted text into the entry and refresh every place it is shown. */
    async function applyRevision(worldName, uid, text, originalContent) {
        const data = await lorebookAPI.loadWorldData(worldName);
        const entry = data?.entries?.[uid];
        if (!entry) {
            alert('This entry no longer exists, so the revision could not be saved.');
            return false;
        }
        if ((entry.content || '') !== originalContent &&
            !confirm('This entry was changed while the compare window was open.\n\nReplace its content with the accepted version anyway?')) {
            return false;
        }
        entry.content = text;
        await lorebookAPI.saveWorldData(worldName, data);

        const sel = `[data-world="${CSS.escape(worldName)}"][data-uid="${uid}"]`;
        $modal.find(`textarea[data-field="content"]${sel}`).each(function () {
            $(this).val(text);
            $(this).closest('.rpg-lb-form-section').find('.rpg-lb-token-count').html(
                `<i class="fa-solid fa-coins"></i> ~${estimateEntryTokens(text)} tokens`,
            );
        });
        syncEntryDisplays(worldName, uid, 'content', entry);
        if (typeof toastr !== 'undefined') toastr.success('Revision saved to the entry.');
        return true;
    }

    async function showRevisionCompare(worldName, uid, suggestion, $scope, params) {
        const data = await lorebookAPI.loadWorldData(worldName);
        const entry = data?.entries?.[uid];
        if (!entry) {
            alert('Failed to load entry details.');
            return;
        }
        const original = entry.content || '';
        let lastParams = params;
        // The AI reply is trimmed; match the entry's final newline so it isn't shown as a change.
        const matchEnding = (t) => (original.endsWith('\n') && !String(t).endsWith('\n') ? `${t}\n` : t);

        const result = await openCompareDialog({
            title: `AI Revision: ${entry.comment || `Entry ${uid}`}`,
            leftText: original,
            rightText: matchEnding(suggestion),
            leftLabel: 'Current entry',
            rightLabel: 'AI suggestion',
            acceptLabel: 'Accept & Save',
            onRegenerate: async () => {
                lastParams = readRevisionParams($scope, lastParams);
                return matchEnding(await generateRevision(worldName, uid, lastParams));
            },
        });

        if (result.action === 'accept') {
            const saved = await applyRevision(worldName, uid, result.text, original);
            if (saved) forgetSuggestion(worldName, uid);
            else rememberSuggestion(worldName, uid, result.text);
        } else {
            // keep it (including any edits) so it can be reopened
            rememberSuggestion(worldName, uid, result.text);
        }
        updateReopenButtons(worldName, uid);
    }

    $modal.on('click', '.rpg-lb-btn-suggest-revision', async function (e) {
        e.preventDefault();
        e.stopPropagation();

        const $btn = $(this);
        const $scope = revisionScopeFor($btn);
        const worldName = String($btn.attr('data-world'));
        const uid = Number($btn.attr('data-uid'));
        const busyKey = `${worldName}\u0000${uid}`;
        if (revisionBusy.has(busyKey)) return;

        const params = readRevisionParams($scope, { promptText: '', loreType: 'NPC', format: 'Narrative' });
        const originalBtnHtml = $btn.html();
        revisionBusy.add(busyKey);
        $btn.prop('disabled', true).html('<i class="fa-solid fa-spinner fa-spin"></i> Generating Revision...');

        let suggestion = null;
        try {
            suggestion = await generateRevision(worldName, uid, params);
        } catch (err) {
            console.error('[Lore Library] AI revision failed:', err);
            alert(`Error generating revision: ${err.message || err}`);
        } finally {
            revisionBusy.delete(busyKey);
            $btn.prop('disabled', false).html(originalBtnHtml);
        }

        if (typeof suggestion === 'string') {
            rememberSuggestion(worldName, uid, suggestion);
            updateReopenButtons(worldName, uid);
            await showRevisionCompare(worldName, uid, suggestion, $scope, params);
        }
    });

    $modal.on('click', '.rpg-lb-btn-reopen-revision', async function (e) {
        e.preventDefault();
        e.stopPropagation();
        const $btn = $(this);
        const worldName = String($btn.attr('data-world'));
        const uid = Number($btn.attr('data-uid'));
        const suggestion = getSuggestion(worldName, uid);
        if (suggestion === null) {
            updateReopenButtons(worldName, uid);
            return;
        }
        const $scope = revisionScopeFor($btn);
        const params = readRevisionParams($scope, { promptText: '', loreType: 'NPC', format: 'Narrative' });
        await showRevisionCompare(worldName, uid, suggestion, $scope, params);
    });

    $(document).on('keydown.rpgLorebook', function (e) {
        if (e.key === 'Escape') {
            const modal = getLorebookModal();
            if (modal && modal.isOpen()) {
                if (isCompareDialogOpen()) {
                    e.stopImmediatePropagation();
                } else if (isAiPromptSettingsOpen()) {
                    closeAiPromptSettings(false);
                    e.stopImmediatePropagation();
                } else if (isGlobalSettingsOpen()) {
                    closeGlobalSettings(false);
                    e.stopImmediatePropagation();
                } else if (isXmlFormEditorOpen()) {
                    closeXmlFormEditor(false);
                    e.stopImmediatePropagation();
                } else if (expandedEditor) {
                    expandedEditor = false;
                    renderLorebook();
                    e.stopImmediatePropagation();
                } else {
                    modal.close();
                    e.stopImmediatePropagation();
                }
            }
        }
    });

    $modal.on('click', '.rpg-lb-tree-book', function (e) {
        if ($(e.target).closest('.rpg-lb-toggle').length) return;
        const worldName = $(this).data('world');
        selectedBook = worldName;
        selectedEntry = null;
        expandedEditor = false;
        $modal.find('.rpg-lb-tree-book').removeClass('selected');
        $(this).addClass('selected');
        updateMiddlePanel();
        updateRightPanel();
        if (isMobileView()) setMobilePanel('middle');
    });

    function showContextMenu(e, items) {
        e.preventDefault();
        e.stopPropagation();
        $('.rpg-lb-context-menu').remove();
        const $menu = $('<div class="rpg-lb-context-menu"></div>');

        function populateMenu(menuItems, isSubmenu) {
            $menu.empty();
            if (isSubmenu) {
                const $back = $(`<div class="rpg-lb-context-menu-item rpg-lb-context-menu-back"><i class="fa-solid fa-chevron-left"></i> Back</div>`);
                $back.on('click', (ev) => { ev.stopPropagation(); populateMenu(items, false); });
                $menu.append($back);
                $menu.append('<div class="rpg-lb-context-menu-sep"></div>');
            }
            for (const item of menuItems) {
                if (item.separator) {
                    $menu.append('<div class="rpg-lb-context-menu-sep"></div>');
                    continue;
                }
                const dangerClass = item.danger ? ' rpg-lb-context-menu-danger' : '';
                const arrowHint = item.submenu ? '<i class="fa-solid fa-chevron-right" style="margin-left:auto;opacity:0.4;font-size:0.75em;"></i>' : '';
                const $item = $(`<div class="rpg-lb-context-menu-item${dangerClass}"><i class="${item.icon}"></i> ${item.label}${arrowHint}</div>`);
                $item.on('click', (ev) => {
                    ev.stopPropagation();
                    if (item.submenu) {
                        const subItems = item.action();
                        populateMenu(subItems, true);
                    } else {
                        $('.rpg-lb-context-menu').remove();
                        item.action();
                    }
                });
                $menu.append($item);
            }
        }

        populateMenu(items, false);
        $menu.css({ top: Math.min(e.clientY, window.innerHeight - 200), left: Math.min(e.clientX, window.innerWidth - 180) });
        $('body').append($menu);
        setTimeout(() => $(document).one('click', () => $('.rpg-lb-context-menu').remove()), 0);
    }

    // Touch: long-press opens the same menus as right-click.
    const LONG_PRESS_TARGETS = '.rpg-lb-tree-book, .rpg-lb-book-spine, .rpg-lb-campaign-header, .rpg-lb-entry-row, .rpg-lb-entry-header';
    let longPressTimer = null;
    let longPressFiredAt = 0;
    let longPressStart = null;
    $modal.on('touchstart', LONG_PRESS_TARGETS, function (e) {
        if ($(e.target).closest('input, textarea, select, button, .rpg-lb-toggle').length) return;
        const touch = e.originalEvent.touches[0];
        if (!touch) return;
        const el = this;
        longPressStart = { x: touch.clientX, y: touch.clientY };
        clearTimeout(longPressTimer);
        longPressTimer = setTimeout(() => {
            longPressTimer = null;
            longPressFiredAt = Date.now();
            $(el).trigger($.Event('contextmenu', { clientX: longPressStart.x, clientY: longPressStart.y, target: el }));
        }, 550);
    });
    $modal.on('touchmove', LONG_PRESS_TARGETS, function (e) {
        const touch = e.originalEvent.touches[0];
        if (!longPressTimer || !touch || !longPressStart) return;
        if (Math.abs(touch.clientX - longPressStart.x) > 10 || Math.abs(touch.clientY - longPressStart.y) > 10) {
            clearTimeout(longPressTimer);
            longPressTimer = null;
        }
    });
    $modal.on('touchend touchcancel', LONG_PRESS_TARGETS, function (e) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
        // Swallow the tap that ends a long-press so the row doesn't also
        // expand/select underneath the menu.
        if (Date.now() - longPressFiredAt < 1000 && e.cancelable) e.preventDefault();
    });
    // Android also fires a native contextmenu on long-press; ignore that duplicate.
    $modal.on('contextmenu', LONG_PRESS_TARGETS, function (e) {
        if (!e.originalEvent) return; // our own synthetic event
        if (longPressTimer) {
            // Native menu event arrived first: let it through, cancel ours.
            clearTimeout(longPressTimer);
            longPressTimer = null;
            longPressFiredAt = Date.now();
        } else if (Date.now() - longPressFiredAt < 1000) {
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    });

    $modal.on('contextmenu', '.rpg-lb-campaign-header', function (e) {
        const campaignId = $(this).data('campaign');
        if (campaignId === '__unfiled__' || campaignId === 'unfiled') return;
        showContextMenu(e, [
            {
                icon: 'fa-solid fa-pen',
                label: 'Rename',
                action: () => {
                    const currentName = $(this).find('.rpg-lb-campaign-name').text();
                    const newName = prompt('Rename campaign:', currentName);
                    if (newName && newName.trim() && newName.trim() !== currentName) {
                        campaignManager.renameCampaign(campaignId, newName.trim());
                        saveSettings();
                        renderLorebook();
                    }
                },
            },
        ]);
    });

    // Lorebook menu: desktop tree rows and mobile book spines.
    $modal.on('contextmenu', '.rpg-lb-tree-book, .rpg-lb-book-spine', function (e) {
        const worldName = $(this).data('world');
        const currentCampaign = campaignManager.getCampaignForBook(worldName);
        const campaigns = campaignManager.getCampaignsInOrder();

        const menuItems = [
            {
                icon: 'fa-solid fa-pen',
                label: 'Rename',
                action: async () => {
                    const newName = prompt('Rename lorebook:', worldName);
                    if (newName && newName.trim() && newName.trim() !== worldName) {
                        const trimmed = newName.trim();
                        try {
                            if (currentCampaign) {
                                campaignManager.removeBookFromCampaign(currentCampaign.id, worldName);
                                campaignManager.addBookToCampaign(currentCampaign.id, trimmed);
                            }
                            await lorebookAPI.renameWorld(worldName, trimmed);
                            if (selectedBook === worldName) selectedBook = trimmed;
                            saveSettings();
                            renderLorebook();
                        } catch (err) {
                            console.error('[LoreLibrary] Rename failed:', err);
                            alert('Rename failed: ' + err.message);
                        }
                    }
                },
            },
            {
                icon: 'fa-solid fa-arrows-up-down-left-right',
                label: 'Move to...',
                submenu: true,
                action: () => {
                    const subItems = [];
                    for (const { id, campaign } of campaigns) {
                        if (currentCampaign && currentCampaign.id === id) continue;
                        subItems.push({
                            icon: 'fa-solid fa-folder',
                            label: campaign.name,
                            action: () => {
                                campaignManager.moveBookBetweenCampaigns(
                                    currentCampaign ? currentCampaign.id : null,
                                    id,
                                    worldName,
                                );
                                saveSettings();
                                renderLorebook();
                            },
                        });
                    }
                    if (currentCampaign) {
                        subItems.push({
                            icon: 'fa-solid fa-folder-minus',
                            label: 'Unfiled',
                            action: () => {
                                campaignManager.removeBookFromCampaign(currentCampaign.id, worldName);
                                saveSettings();
                                renderLorebook();
                            },
                        });
                    }
                    return subItems;
                },
            },
            {
                icon: 'fa-solid fa-file-export',
                label: 'Export (JSON)',
                action: async () => {
                    try {
                        await lorebookAPI.exportWorld(worldName);
                    } catch (err) {
                        console.error('[LoreLibrary] Export failed:', err);
                        alert('Export failed: ' + err.message);
                    }
                },
            },
            { separator: true },
            {
                icon: 'fa-solid fa-trash',
                label: 'Delete',
                danger: true,
                action: async () => {
                    // Same safety rule as the Delete button: only empty books.
                    const bookData = await lorebookAPI.loadWorldData(worldName, true);
                    const entryCount = lorebookAPI.getEntryCount(bookData);
                    if (entryCount > 0) {
                        alert(`Cannot delete lorebook "${worldName}" because it still contains ${entryCount} entr${entryCount === 1 ? 'y' : 'ies'}. Please delete all entries first.`);
                        return;
                    }
                    if (!confirm(`Permanently delete empty lorebook "${worldName}"?`)) return;
                    try {
                        if (currentCampaign) {
                            campaignManager.removeBookFromCampaign(currentCampaign.id, worldName);
                        }
                        await lorebookAPI.deleteWorld(worldName);
                        if (selectedBook === worldName) {
                            selectedBook = null;
                            selectedEntry = null;
                        }
                        saveSettings();
                        renderLorebook();
                    } catch (err) {
                        console.error('[LoreLibrary] Delete failed:', err);
                        alert('Delete failed: ' + err.message);
                    }
                },
            },
        ];

        showContextMenu(e, menuItems);
    });

    // Entry menu: desktop rows and mobile entry headers.
    $modal.on('contextmenu', '.rpg-lb-entry-row, .rpg-lb-entry-header', function (e) {
        if ($(e.target).is('input, textarea, select')) return; // keep native menu for text fields
        const $host = $(this).closest('.rpg-lb-entry-row, .rpg-lb-entry');
        const worldName = $host.data('world');
        const uid = Number($host.data('uid'));
        const allBooks = lorebookAPI.getAllWorldNames().filter(n => n !== worldName);

        const menuItems = [
            {
                icon: 'fa-solid fa-copy',
                label: 'Duplicate',
                action: async () => {
                    try {
                        const data = await lorebookAPI.loadWorldData(worldName);
                        if (!data) return;
                        const source = data.entries[uid];
                        if (!source) return;
                        const newEntry = lorebookAPI.createEntry(worldName, data);
                        const copyFields = ['key', 'keysecondary', 'comment', 'content', 'position', 'depth',
                            'order', 'disable', 'selectiveLogic', 'constant', 'group', 'groupOverride',
                            'groupWeight', 'scanDepth', 'caseSensitive', 'matchWholeWords', 'automationId',
                            'excludeRecursion', 'preventRecursion', 'delayUntilRecursion', 'probability',
                            'useProbability', 'sticky', 'cooldown', 'delay', 'role', 'vectorized'];
                        for (const field of copyFields) {
                            if (source[field] !== undefined) newEntry[field] = JSON.parse(JSON.stringify(source[field]));
                        }
                        newEntry.comment = (source.comment || '') + ' (Copy)';
                        await lorebookAPI.saveWorldData(worldName, data);
                        await refreshBookEntries(worldName);
                    } catch (err) {
                        console.error('[LoreLibrary] Duplicate failed:', err);
                    }
                },
            },
            {
                icon: 'fa-solid fa-arrow-right-arrow-left',
                label: 'Move to...',
                submenu: true,
                action: () => {
                    return allBooks.map(bookName => ({
                        icon: 'fa-solid fa-book',
                        label: bookName,
                        action: async () => {
                            try {
                                const sourceData = await lorebookAPI.loadWorldData(worldName, true);
                                const targetData = await lorebookAPI.loadWorldData(bookName, true);
                                if (!sourceData || !targetData) return;
                                const source = sourceData.entries[uid];
                                if (!source) return;
                                const newEntry = lorebookAPI.createEntry(bookName, targetData);
                                const copyFields = ['key', 'keysecondary', 'comment', 'content', 'position', 'depth',
                                    'order', 'disable', 'selectiveLogic', 'constant', 'group', 'groupOverride',
                                    'groupWeight', 'scanDepth', 'caseSensitive', 'matchWholeWords', 'automationId',
                                    'excludeRecursion', 'preventRecursion', 'delayUntilRecursion', 'probability',
                                    'useProbability', 'sticky', 'cooldown', 'delay', 'role', 'vectorized'];
                                for (const field of copyFields) {
                                    if (source[field] !== undefined) newEntry[field] = JSON.parse(JSON.stringify(source[field]));
                                }
                                await lorebookAPI.saveWorldData(bookName, targetData);
                                await lorebookAPI.deleteEntry(sourceData, uid);
                                await lorebookAPI.saveWorldData(worldName, sourceData);
                                if (selectedEntry && selectedEntry.world === worldName && selectedEntry.uid === uid) selectedEntry = null;
                                await refreshBookEntries(worldName);
                                await refreshBookEntries(bookName);
                                updateRightPanel();
                            } catch (err) {
                                console.error('[LoreLibrary] Move entry failed:', err);
                                alert('Move failed: ' + err.message);
                            }
                        },
                    }));
                },
            },
            { separator: true },
            {
                icon: 'fa-solid fa-trash',
                label: 'Delete',
                danger: true,
                action: async () => {
                    const data = await lorebookAPI.loadWorldData(worldName, true);
                    if (!data) return;
                    const entry = data.entries[uid];
                    const entryName = entry?.comment || entry?.key?.join(', ') || `Entry ${uid}`;
                    if (!confirm(`Delete "${entryName}"? This cannot be undone.`)) return;
                    try {
                        await lorebookAPI.deleteEntry(data, uid);
                        await lorebookAPI.saveWorldData(worldName, data);
                        if (selectedEntry && selectedEntry.world === worldName && selectedEntry.uid === uid) {
                            selectedEntry = null;
                            updateRightPanel();
                        }
                        await refreshBookEntries(worldName);
                    } catch (err) {
                        console.error('[LoreLibrary] Delete entry failed:', err);
                    }
                },
            },
        ];

        showContextMenu(e, menuItems);
    });

    $modal.on('click', '.rpg-lb-entry-row', function (e) {
        if ($(e.target).closest('.rpg-lb-toggle, .rpg-lb-entry-order-inline, .rpg-lb-entry-action-btn').length) return;
        const worldName = $(this).data('world');
        const uid = Number($(this).data('uid'));
        selectedEntry = { world: worldName, uid };
        $modal.find('.rpg-lb-entry-row').removeClass('selected');
        $(this).addClass('selected');
        updateRightPanel();
        if (isMobileView()) setMobilePanel('right');
    });

    $modal.on('click', '.rpg-lb-mobile-back', function () {
        const target = $(this).data('target');
        setMobilePanel(target);
    });

    $modal.on('click', '.rpg-lb-expand-btn', function () {
        expandedEditor = true;
        renderLorebook();
    });

    $modal.on('click', '.rpg-lb-close-editor-btn', function () {
        selectedEntry = null;
        expandedEditor = false;
        renderLorebook();
    });

    $modal.on('click', '.rpg-lb-breadcrumb-back', function () {
        expandedEditor = false;
        renderLorebook();
    });

    $modal.on('click', '.rpg-lb-campaign-header', function (e) {
        if ($(e.target).closest('.rpg-lb-campaign-toggle, .rpg-lb-campaign-delete, .rpg-lb-icon-picker').length) return;
        const id = $(this).data('campaign');
        if (!id || id === 'unfiled') {
            campaignManager.toggleCampaignCollapsed('unfiled');
            $(this).toggleClass('collapsed');
            $(this).find('.rpg-lb-campaign-chevron').toggleClass('rotated');
            $(this).next('.rpg-lb-campaign-body').slideToggle(200);
            return;
        }
        campaignManager.toggleCampaignCollapsed(id);
        $(this).toggleClass('collapsed');
        $(this).find('.rpg-lb-campaign-chevron').toggleClass('rotated');
        $(this).next('.rpg-lb-campaign-body').slideToggle(200);
    });

    $modal.on('click', '.rpg-lb-campaign-delete', function (e) {
        e.stopPropagation();
        const campaignId = $(this).data('campaign');
        const campaign = (getSettings().lorebook?.campaigns || {})[campaignId];
        if (!campaign) return;
        if (!confirm(`Delete library "${campaign.name}"? Books inside will become unfiled.`)) return;
        campaignManager.deleteCampaign(campaignId);
        renderLorebook();
    });

    $modal.on('click', '.rpg-lb-toggle[data-type="book"]', async function (e) {
        e.stopPropagation();
        const worldName = $(this).data('world');
        if (lorebookAPI.isWorldActive(worldName)) {
            await lorebookAPI.deactivateWorld(worldName);
        } else {
            await lorebookAPI.activateWorld(worldName);
        }
        syncAllBookToggleStates();
        refreshActiveStats();
        refreshCampaignToggles();
        if (selectedBook === worldName) {
            updateMiddlePanel();
        }
    });

    $modal.on('click', '.rpg-lb-campaign-toggle', async function (e) {
        e.stopPropagation();
        const $group = $(this).closest('.rpg-lb-campaign-group');
        const $books = $group.find('.rpg-lb-tree-book, .rpg-lb-book-spine');
        if ($books.length === 0) return;

        let allActive = true;
        for (const book of $books) {
            if (!lorebookAPI.isWorldActive($(book).data('world'))) { allActive = false; break; }
        }

        for (const book of $books) {
            const wn = $(book).data('world');
            if (allActive) {
                if (lorebookAPI.isWorldActive(wn)) await lorebookAPI.deactivateWorld(wn);
            } else {
                if (!lorebookAPI.isWorldActive(wn)) await lorebookAPI.activateWorld(wn);
            }
        }

        syncAllBookToggleStates();
        refreshActiveStats();
        refreshCampaignToggles();

        if (selectedBook) {
            const bookInGroup = $group.find(`.rpg-lb-tree-book[data-world="${CSS.escape(selectedBook)}"]`).length > 0;
            if (bookInGroup) {
                updateMiddlePanel();
            }
        }
    });

    $modal.on('click', '.rpg-lb-toggle[data-type="entry"]', async function (e) {
        e.stopPropagation();
        const $toggle = $(this);
        const worldName = $toggle.data('world');
        const uid = Number($toggle.data('uid'));
        const isActive = $toggle.hasClass('active');

        const data = await lorebookAPI.loadWorldData(worldName);
        if (!data) return;

        lorebookAPI.updateEntryField(data, uid, 'disable', isActive);
        await lorebookAPI.saveWorldData(worldName, data);
        $toggle.toggleClass('active');
        $toggle.closest('.rpg-lb-entry-row').toggleClass('disabled', isActive);
    });

    $modal.on('click', '.rpg-lb-state-select', function (e) {
        e.stopPropagation();
    });

    $modal.on('change', '.rpg-lb-state-select', async function () {
        const $sel = $(this);
        const worldName = $sel.data('world');
        const uid = Number($sel.data('uid'));
        const stateValue = $sel.val();

        const data = await lorebookAPI.loadWorldData(worldName);
        if (!data) return;

        const isConstant = stateValue === 'constant';
        const isVectorized = stateValue === 'vectorized';
        lorebookAPI.updateEntryField(data, uid, 'constant', isConstant);
        lorebookAPI.updateEntryField(data, uid, 'vectorized', isVectorized);
        await lorebookAPI.saveWorldData(worldName, data);

        const $row = $modal.find(`.rpg-lb-entry-row[data-world="${CSS.escape(worldName)}"][data-uid="${uid}"] .rpg-lb-entry-row-state`);
        $row.text(isConstant ? '🔵' : isVectorized ? '🔗' : '🟢');
    });

    $modal.on('change', '.rpg-lb-entry-sort', async function () {
        currentSortMode = $(this).val();
        
        const settings = getSettings();
        if (!settings.lorebook) settings.lorebook = {};
        settings.lorebook.lastSortMode = currentSortMode;
        saveSettings();

        if (selectedBook) {
            await loadMiddlePanelEntries(selectedBook);
        }
    });

    $modal.on('click', '.rpg-lb-fpill', function () {
        const filter = $(this).data('filter');
        $modal.find('.rpg-lb-fpill').removeClass('active');
        $(this).addClass('active');
        campaignManager.setLastFilter(filter);

        const leftPanel = $modal.find('.rpg-lb-panel-left')[0];
        if (leftPanel) {
            leftPanel.querySelectorAll('.rpg-lb-tree-book').forEach(b => b.style.display = '');
            applyStatusFilter(leftPanel, filter);
            const lb = getSettings().lorebook || {};
            const search = (lb.lastSearch || '').trim().toLowerCase();
            if (search) applySearchFilter(leftPanel, search);
        }
    });

    $modal.on('input', '.rpg-lb-panel-left .rpg-lb-search', function () {
        const query = $(this).val().trim().toLowerCase();
        campaignManager.setLastSearch(query);
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => saveSettings(), 500);

        const leftPanel = $modal.find('.rpg-lb-panel-left')[0];
        if (!leftPanel) return;
        leftPanel.querySelectorAll('.rpg-lb-tree-book').forEach(b => b.style.display = '');
        const lb = getSettings().lorebook || {};
        applyStatusFilter(leftPanel, lb.lastFilter || 'all');
        if (query) applySearchFilter(leftPanel, query);
    });

    $modal.on('input', '.rpg-lb-entry-search-input', function () {
        const query = $(this).val().trim().toLowerCase();
        const $entryList = $modal.find('.rpg-lb-panel-middle .rpg-lb-entry-list');

        if (!query) {
            $entryList.find('.rpg-lb-entry-row').show();
            return;
        }

        $entryList.find('.rpg-lb-entry-row').each(function () {
            const uid = Number($(this).data('uid'));
            const entryObj = middlePanelEntries.find(e => e.uid === uid)?.entry;

            if (!entryObj) {
                $(this).hide();
                return;
            }

            const title = (entryObj.comment || `Entry ${uid}`).toLowerCase();
            const primaryKeys = (entryObj.key || []).map(k => String(k).toLowerCase());
            const secondaryKeys = (entryObj.keysecondary || []).map(k => String(k).toLowerCase());

            const matchTitle = title.includes(query);
            const matchKeywords = primaryKeys.some(k => k.includes(query)) || secondaryKeys.some(k => k.includes(query));

            if (matchTitle || matchKeywords) {
                $(this).show();
            } else {
                $(this).hide();
            }
        });
    });

    $modal.on('click', '.rpg-lb-tab-add', function () {
        const name = prompt('Enter a name for the new Lore Library:');
        if (name && name.trim()) {
            campaignManager.createCampaign(name.trim());
            renderLorebook();
        }
    });

    $modal.on('click', '.rpg-lb-entry-delete', async function (e) {
        e.stopPropagation();
        const worldName = $(this).data('world');
        const uid = Number($(this).data('uid'));

        const data = await lorebookAPI.loadWorldData(worldName);
        if (!data) return;
        const entry = data.entries[uid];
        const entryName = entry?.comment || entry?.key?.join(', ') || `Entry ${uid}`;

        if (!confirm(`Delete "${entryName}" from "${worldName}"? This cannot be undone.`)) return;

        await lorebookAPI.deleteEntry(data, uid);
        await lorebookAPI.saveWorldData(worldName, data);

        if (selectedEntry && selectedEntry.world === worldName && selectedEntry.uid === uid) {
            selectedEntry = null;
            expandedEditor = false;
            if (!document.querySelector('.rpg-lb-panel-middle')) renderLorebook();
        }

        await refreshBookEntries(worldName);
        updateRightPanel();
    });

    $modal.on('click', '.rpg-lb-spine-delete', async function (e) {
        e.stopPropagation();
        const worldName = $(this).data('world');
        if (!worldName) return;

        try {
            const data = await lorebookAPI.loadWorldData(worldName, true);
            const entryCount = lorebookAPI.getEntryCount(data);
            
            if (entryCount > 0) {
                alert(`Cannot delete lorebook "${worldName}" because it still contains ${entryCount} entr${entryCount === 1 ? 'y' : 'ies'}. Please delete all entries first.`);
                return;
            }

            if (!confirm(`Permanently delete empty lorebook "${worldName}"?`)) return;

            const ownerCampaign = campaignManager.getCampaignForBook(worldName);
            if (ownerCampaign) campaignManager.removeBookFromCampaign(ownerCampaign.id, worldName);
            await lorebookAPI.deleteWorld(worldName);

            if (selectedBook === worldName) {
                selectedBook = null;
                selectedEntry = null;
                expandedEditor = false;
            }
            renderLorebook();
        } catch (err) {
            console.error('[Lore Library] Failed to delete lorebook:', err);
            alert(`Failed to delete lorebook: ${err.message}`);
        }
    });

    $modal.off('click', '.rpg-lb-btn-add-entry').on('click', '.rpg-lb-btn-add-entry', async function (e) {
        e.preventDefault();
        e.stopPropagation();
        
        const worldName = $(this).data('world');
        const data = await lorebookAPI.loadWorldData(worldName);
        if (!data) return;

        const newEntry = lorebookAPI.createEntry(worldName, data);
        if (!newEntry) return;

        await lorebookAPI.saveWorldData(worldName, data);
        
        await refreshBookEntries(worldName);
    });

    $modal.on('click', '.rpg-lb-btn-new-book', async function () {
        const name = prompt('Enter a name for the new lorebook:');
        if (name && name.trim()) {
            await lorebookAPI.createNewWorld(name.trim());
            renderLorebook();
        }
    });

    $modal.on('click', '.rpg-lb-btn-import', function () {
        $modal.find('.rpg-lb-import-file').trigger('click');
    });

    $modal.on('change', '.rpg-lb-import-file', async function (e) {
        const file = e.target.files[0];
        if (!file) return;
        const namesBefore = new Set(lorebookAPI.getAllWorldNames());
        await lorebookAPI.importWorld(file);
        e.target.value = '';
        const namesAfter = lorebookAPI.getAllWorldNames();
        for (const name of namesAfter) {
            if (!namesBefore.has(name) && !lorebookAPI.isWorldActive(name)) {
                await lorebookAPI.activateWorld(name);
            }
        }
        renderLorebook();
    });

    $modal.on('click', '.rpg-lb-spine-export', async function (e) {
        e.stopPropagation();
        const worldName = $(this).data('world');
        await lorebookAPI.exportWorld(worldName);
    });

    // Entry field saving. Covers the desktop editor, the inline Order input
    // on desktop rows, and the mobile accordion cards. Only elements with a
    // data-field are entry fields; the state select has its own handler.
    const FIELD_SCOPES = '.rpg-lb-editor, .rpg-lb-entry-row, .rpg-lb-entry';
    $modal.on('change', 'input[data-field], select[data-field]', async function () {
        const $el = $(this);
        if (!$el.closest(FIELD_SCOPES).length || $el.hasClass('rpg-lb-state-select')) return;
        await handleFieldChange($el);
    });

    $modal.on('input', 'textarea[data-field]', async function () {
        if (!$(this).closest(FIELD_SCOPES).length) return;
        const $el = $(this);
        const worldName = $el.data('world');
        const uid = Number($el.data('uid'));
        const field = $el.data('field');

        const data = await lorebookAPI.loadWorldData(worldName);
        if (!data) return;

        const value = parseFieldValue(field, $el.val(), $el);
        lorebookAPI.updateEntryField(data, uid, field, value);
        debouncedSave(worldName, data);

        if (field === 'content') {
            const tokEst = estimateEntryTokens($el.val() || '');
            $el.closest('.rpg-lb-form-section').find('.rpg-lb-token-count').html(
                `<i class="fa-solid fa-coins"></i> ~${tokEst} tokens`,
            );
        }

        syncEntryDisplays(worldName, uid, field, data.entries[uid], $el);
    });


	$modal.off('click', '.rpg-lb-section-divider').on('click', '.rpg-lb-section-divider', function (e) {
        e.preventDefault();
        e.stopPropagation();
        $(this).toggleClass('collapsed');
        $(this).find('.rpg-lb-section-toggle').toggleClass('rotated');
        $(this).next('.rpg-lb-collapsible-section').stop(true, true).slideToggle(200);
    });

    // Global WI Settings pop-out (replaces the old inline expander)
    $modal.on('click', '.rpg-lb-global-settings-btn', function (e) {
        e.preventDefault();
        e.stopPropagation();
        openGlobalSettings({ onSaved: () => { if (!isMobileView()) renderFooter(); } });
    });

    $modal.on('click', '.rpg-lb-campaign-icon[data-campaign]', function (e) {
        e.stopPropagation();
        const $icon = $(this);
        const campaignId = $icon.data('campaign');
        if (!campaignId || campaignId === 'unfiled') return;
        $modal.find('.rpg-lb-icon-picker').remove();
        const campaign = (getSettings().lorebook?.campaigns || {})[campaignId];
        if (!campaign) return;
        const pickerHtml = buildIconPickerHtml(campaignId, campaign.icon || 'fa-folder', campaign.color || '');
        const $picker = $(pickerHtml);
        $icon.closest('.rpg-lb-campaign-header').append($picker);
        $picker.hide().fadeIn(150);
    });

    $modal.on('click', '.rpg-lb-icon-option', function (e) {
        e.stopPropagation();
        const $btn = $(this);
        const $picker = $btn.closest('.rpg-lb-icon-picker');
        const campaignId = $picker.data('campaign');
        const newIcon = $btn.data('icon');
        campaignManager.updateCampaignIcon(campaignId, newIcon);
        const $header = $picker.closest('.rpg-lb-campaign-header');
        const $iconEl = $header.find('.rpg-lb-campaign-icon');
        const classes = $iconEl.attr('class').split(/\s+/).filter(c => !c.startsWith('fa-') || c === 'fa-solid');
        classes.push(newIcon, 'rpg-lb-campaign-icon');
        $iconEl.attr('class', classes.join(' '));
        $picker.find('.rpg-lb-icon-option').removeClass('selected');
        $btn.addClass('selected');
        $picker.fadeOut(150, () => $picker.remove());
    });

    $modal.on('click', '.rpg-lb-color-swatch', function (e) {
        e.stopPropagation();
        const $btn = $(this);
        const $picker = $btn.closest('.rpg-lb-icon-picker');
        const campaignId = $picker.data('campaign');
        const newColor = $btn.data('color');
        campaignManager.updateCampaignColor(campaignId, newColor);
        const $header = $picker.closest('.rpg-lb-campaign-header');
        $header.find('.rpg-lb-campaign-icon').css('color', newColor || '');
        $picker.find('.rpg-lb-color-swatch').removeClass('selected');
        $btn.addClass('selected');
        $picker.fadeOut(150, () => $picker.remove());
    });

    $modal.on('click', function (e) {
        if (!$(e.target).closest('.rpg-lb-icon-picker, .rpg-lb-campaign-icon').length) {
            $modal.find('.rpg-lb-icon-picker').fadeOut(150, function () { $(this).remove(); });
        }
    });

    $modal.on('click', '.rpg-lb-bulk-btn[data-action="move"]', function () {
        const $dropdown = $(this).parent('.rpg-lb-move-dropdown');
        if (!$dropdown.find('.rpg-lb-move-menu').length) {
            const campaigns = campaignManager.getCampaignsInOrder();
            let menu = '<div class="rpg-lb-move-menu">';
            for (const { id, campaign } of campaigns) {
                menu += `<div class="rpg-lb-move-menu-item" data-campaign="${id}">${escapeHtml(campaign.name)}</div>`;
            }
            menu += '<div class="rpg-lb-move-menu-item" data-campaign="">Unfiled</div>';
            menu += '</div>';
            $dropdown.append(menu);
        }
        $dropdown.find('.rpg-lb-move-menu').toggle();
    });

    $modal.on('click', '.rpg-lb-move-menu-item', function () {
        const targetCampaignId = $(this).data('campaign');
        const checked = $modal.find('.rpg-lb-book-check.checked');
        for (const el of checked) {
            const $book = $(el).closest('.rpg-lb-tree-book');
            const worldName = $book.data('world');
            const currentCampaign = $book.closest('.rpg-lb-campaign-group').data('campaign') || '';
            if (targetCampaignId) {
                campaignManager.moveBookBetweenCampaigns(currentCampaign || null, targetCampaignId, worldName);
            } else if (currentCampaign) {
                campaignManager.removeBookFromCampaign(currentCampaign, worldName);
            }
        }
        $(this).closest('.rpg-lb-move-menu').hide();
        checked.removeClass('checked');
        renderLorebook();
    });
}

async function handleFieldChange($el) {
    const worldName = $el.data('world');
    const uid = Number($el.data('uid'));
    const field = $el.data('field');
    if (!worldName || uid === undefined || !field) return;

    const data = await lorebookAPI.loadWorldData(worldName);
    if (!data) return;

    const value = parseFieldValue(field, $el.is(':checkbox') ? $el.prop('checked') : $el.val(), $el);
    lorebookAPI.updateEntryField(data, uid, field, value);

    if (field === 'position') {
        const $selected = $el.find('option:selected');
        const roleStr = $selected.data('role');
        if (roleStr !== '' && roleStr !== undefined) {
            lorebookAPI.updateEntryField(data, uid, 'role', Number(roleStr));
        }
        const $editor = $el.closest('.rpg-lb-editor, .rpg-lb-entry');
        const $outletRow = $editor.find('.rpg-lb-outlet-row');
        if (Number(value) === 7) {
            $outletRow.slideDown(200);
        } else {
            $outletRow.slideUp(200);
        }
    }

    await lorebookAPI.saveWorldData(worldName, data);

    syncEntryDisplays(worldName, uid, field, data.entries[uid], $el);
}

function parseFieldValue(field, rawValue, $el) {
    if (field === 'key' || field === 'keysecondary') {
        return String(rawValue).split(',').map(s => s.trim()).filter(Boolean);
    }
    if (field === 'caseSensitive' || field === 'matchWholeWords' || field === 'useGroupScoring') {
        if (rawValue === 'null') return null;
        if (rawValue === 'true') return true;
        if (rawValue === 'false') return false;
        return rawValue;
    }
    const numericFields = [
        'position', 'depth', 'role', 'selectiveLogic', 'order',
        'probability', 'scanDepth', 'groupWeight', 'sticky',
        'cooldown', 'delay', 'delayUntilRecursion',
    ];
    if (numericFields.includes(field)) {
        const num = Number(rawValue);
        return isNaN(num) ? undefined : num;
    }
    const boolFields = [
        'selective', 'constant', 'excludeRecursion', 'preventRecursion',
        'ignoreBudget', 'useProbability', 'groupOverride', 'disable',
    ];
    if (boolFields.includes(field)) {
        return $el.is(':checkbox') ? $el.prop('checked') : Boolean(rawValue);
    }
    return rawValue;
}
