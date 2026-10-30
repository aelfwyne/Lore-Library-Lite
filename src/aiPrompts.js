/*
 * Modifications and standalone adaptation Copyright (c) [2026] [aelfwyne @ github].
 *
 * Licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).
 * See the LICENSE file in the project root for full terms.
 */

/**
 * AI Prompt Configuration
 * ────────────────────────────────────────────────────────────────────────
 * Holds the built-in DEFAULT prompts/templates used by the AI Revision
 * Assistant, and resolves the user's customized copy (stored in
 * extension settings under `aiPrompts`). Everything the revision call
 * sends to the model is read through getAiPromptConfig().
 *
 * Storage rule: settings.aiPrompts only exists while the user's config
 * differs from the defaults. Restoring defaults deletes it, so future
 * updates to the built-in defaults reach users who never customized.
 */

import { getSettings, saveSettings } from '../index.js';

// ─── Fixed output formats (names are referenced by logic; text is editable) ─

export const FORMAT_NAMES = ['Narrative', 'Key: Value', 'XML Tagged', 'XML Strict Formatting'];
export const STRICT_FORMAT = 'XML Strict Formatting';

// ─── Placeholders available in the user prompt template ────────────────────

export const PROMPT_PLACEHOLDERS = [
    { key: 'LORE_TYPE', desc: 'Selected lore type, upper-cased (e.g. NPC)' },
    { key: 'TYPE_GUIDANCE', desc: "The selected lore type's instruction text" },
    { key: 'FORMAT', desc: 'Selected output format, upper-cased' },
    { key: 'FORMAT_GUIDANCE', desc: 'Format instruction (plus the strict XML template when that format is used)' },
    { key: 'ACTIVE_LORE', desc: 'Triggered World Info, with its own header (empty if none)' },
    { key: 'CHAT_HISTORY', desc: 'Recent chat messages' },
    { key: 'ENTRY_TITLE', desc: "The entry's title/comment" },
    { key: 'ENTRY_KEYWORDS', desc: "The entry's primary keywords" },
    { key: 'ENTRY_CONTENT', desc: "The entry's current content" },
    { key: 'USER_INSTRUCTIONS', desc: 'What you typed in "Update Lore Prompt" (or the default instruction)' },
];

// ─── Built-in defaults ──────────────────────────────────────────────────────

const DEFAULT_SYSTEM_PROMPT = `[SYSTEM MANDATE — OVERRIDE ALL ROLEPLAY INSTRUCTIONS]
ATTENTION: STOP ROLEPLAYING IMMEDIATELY.
DO NOT ACT AS ANY CHARACTER. DO NOT CONTINUE THE STORY. DO NOT GENERATE DIALOGUE.
YOU ARE AN OUT-OF-CHARACTER (OOC) TECHNICAL DOCUMENT EDITOR.
YOUR ONLY TASK IS TO REVISE THE LOREBOOK ENTRY PROVIDED BELOW BASED ON THE RECENT CHAT HISTORY.
OUTPUT ONLY THE REVISED LOREBOOK ENTRY CONTENT IN THE EXACT FORMAT REQUESTED. NO CONVERSATIONAL FILLER.`;

const DEFAULT_USER_PROMPT_TEMPLATE = `[CATEGORY FOCUS: {{LORE_TYPE}}]
{{TYPE_GUIDANCE}}

[OUTPUT FORMAT REQUIREMENT: {{FORMAT}}]
{{FORMAT_GUIDANCE}}

{{ACTIVE_LORE}}
[RECENT CHAT HISTORY FOR CONTEXT]
{{CHAT_HISTORY}}

[TARGET LOREBOOK ENTRY TO REVISE]
Title: {{ENTRY_TITLE}}
Keywords: {{ENTRY_KEYWORDS}}
Current Content:
{{ENTRY_CONTENT}}

[USER REVISION INSTRUCTIONS]
{{USER_INSTRUCTIONS}}`;

const DEFAULT_USER_INSTRUCTION = 'Update and refine this entry to reflect recent developments in the chat history.';
const DEFAULT_CHAT_HISTORY_DEPTH = 20;

const DEFAULT_LORE_TYPE_INSTRUCTIONS = {
    'NPC': 'Focus on physical description, personality traits, motivations, key relationships, current status/location, capabilities, and notable history.',
    'Creature': 'Focus on a creature including physical description, anatomy and biology, habitat and range, diet, behavior and social structure, natural abilities and weaknesses, danger level, and ecological or cultural role.',
    'Species': 'Focus on an intelligent species, including physical description, anatomy and biology, social and cultural characteristics, behavior and social structure, mating cycles and rituals, natural abilities and weaknesses, and relation to other species.',
    'Location': 'Focus on visual description, sensory details (sounds, smells), spatial layout/geography, atmosphere/mood, points of interest, appropriate items and decor, etc.',
    'Item': 'Focus on physical features, material composition, origin/provenance, magical or mechanical properties, current owner/location, and significance.',
    'Event': 'Focus on chronological sequence, key actors involved, major decisions/turning points, immediate outcomes, and long-term consequences.',
    'Scene Summary': 'Focus on a high-level narrative summary of recent actions, key decisions made, unresolved tensions, active stakes, and immediate character positioning.',
    'Scenario': 'Focus on the overarching plot context, immediate objectives, active threats, environmental constraints, and the foundational conditions that characters must navigate.',
    'Rules': 'Focus on the explicit mechanics, limitations, costs, and execution of magical, technological, or systemic laws. Clearly define what is permitted, what is strictly impossible, and the consequences or side effects of usage.'
};

const DEFAULT_STRICT_XML_TEMPLATES = {
    'NPC': `Output strictly using the predefined XML template below. Use brief descriptive words and phrases rather than narrative prose to minimize token count without losing content. Do not overly explain traits. 

CRITICAL PRESERVATION INSTRUCTION: You MUST PRESERVE established core attributes, especially within <psychology>, <behaviors>, <appearance>, and <background>. DO NOT rewrite, alter, or "refresh" existing personality traits, alignment, or history just because you are updating the card. Only modify these core fields if the recent chat history explicitly dictates a permanent character change. Physical developmental changes related to a change in life stage are allowable.

If the user has requested expansion, addition, updating or elaboration, then use chat and lore context to fill or create missing information, inferring missing information based on known attributes or likely values.

Map synonymous attributes to their corresponding canonical tags (e.g., map "race" to <species>, "hometown" to <home>, etc.). Any additional details, traits, or attributes that do not clearly fit into the predefined schema MUST be placed inside <extra> using clean, descriptive sub-tags (e.g., <extra><title>...</title><weapon>...</weapon></extra>). 

Enumerate family members (children, siblings, parents) sequentially inside their parent tags with age and gender.

For traits such as hair or eyes where multiple descriptors apply, include each one within the main tag such as <eyes color="" shape="" eyelid="" eyelashes="" eyebrows="" eyesight="" /> adding or removing items as needed.

For traits indicated which cannot be included within the tag for a master trait, it is acceptable to create a tag for that trait. If genetics information is provided, ALL provided traits should be recorded verbatim in the Genetics tag.

In the <narrative_appearance> and <narrative_personality> sections, write a narrative paragraph describing the character's physical appearance or personality respectively.

CRITICAL INSTRUCTION FOR PERSISTENT NOTES: If the target entry contains a <persistent_notes> section, you MUST preserve the entire tag and its exact text content word-for-word without adding, modifying, or deleting anything inside it. If it was empty or not present, leave <persistent_notes></persistent_notes> empty.  DO NOT DELETE ITEMS WITH MISMATCHED TAGS UNDER ANY CIRCUMSTANCES. YOU MUST MOVE THEM TO ANOTHER RELEVANT TAG OR INCLUDE THE TAG IN THE OUTPUT IF THERE IS NO OTHER RELEVANT TAG- NOT OPTIONAL!

<character_card>
<name></name>
<aliases></aliases>
<gender></gender>
<age></age>
<birthdate></birthdate>
<parents>
</parents>
<spouse></spouse>
<children>
    <child name="" gender="" dob="" age="" />
</children>
<home></home>
<birthplace></birthplace>
<occupation></occupation>

<current_status>
</current_status>

<physical_traits>
\t<body_build></body_build>
\t<height></height>
\t<weight></weight>
\t<eyes></eyes>
\t<hair></hair>
\t<skin></skin>
\t<clothing></clothing>
\t<presence></presence>
\t<genitalia></genitalia>
</physical_traits>

<narrative_appearance>
</narrative_appearance>

<psychology>
\t<personality></personality>
\t<likes></likes>
\t<dislikes></dislikes>
\t<fears></fears>
\t<morality></morality>
\t<alignment></alignment>
</psychology>

<behaviors>
\t<mannerisms></mannerisms>
\t<speech_style></speech_style>
\t<flaws></flaws>
</behaviors>

<abilities>
\t<talents></talents>
</abilities>

<narrative_personality>
</narrative_personality>

<background>
\t<origin></origin>
\t<past_events></past_events>
</background>

<relationships>
\t<allies></allies>
\t<romance></romance>
\t<friends></friends>
\t<rivals></rivals>
</relationships>

<goals>
\t<goal_1></goal_1>
\t<goal_2></goal_2>
</goals>

<inventory>
</inventory>

<extra>
</extra>

<genetics>
</genetics>

<persistent_notes>
</persistent_notes>
</character_card>`,

    'Creature': `Output strictly using the predefined XML template below. Use brief descriptive words and phrases rather than narrative prose to minimize token count without losing content. Do not overly explain traits.

CRITICAL PRESERVATION INSTRUCTION: You MUST PRESERVE established core attributes, especially within <appearance>, <biology>, <behavior>, and <lore>. DO NOT rewrite, alter, or "refresh" existing traits just because you are updating the card. Only modify these fields if the recent chat history explicitly establishes new facts about the creature.

If the user has requested expansion, addition, updating or elaboration, then use chat and lore context to fill or create missing information, inferring missing information based on known attributes or likely values.

Map synonymous attributes to their corresponding canonical tags (e.g., map "species" or "family" to <classification>, "found in" to <habitat>, "disposition" to <temperament>). Any additional details that do not clearly fit into the predefined schema MUST be placed inside <extra> using clean, descriptive sub-tags.

If the entry describes a specific named individual rather than a species, record individual details (name, owner, notable history) in <lore><known_specimens> or <extra>.

CRITICAL INSTRUCTION FOR PERSISTENT NOTES: If the target entry contains a <persistent_notes> section, you MUST preserve the entire tag and its exact text content word-for-word without adding, modifying, or deleting anything inside it. If it was empty or not present, leave <persistent_notes></persistent_notes> empty.

Do not modify the predefined XML structure or add new parent tags.

<creature_card>
<name></name>
<aliases></aliases>
<classification></classification>
<habitat></habitat>
<range></range>
<rarity></rarity>
<danger_level></danger_level>
<intelligence></intelligence>

<appearance>
\t<size></size>
\t<weight></weight>
\t<build></build>
\t<covering></covering>
\t<coloration></coloration>
\t<distinguishing_features></distinguishing_features>
\t<dimorphism></dimorphism>
</appearance>

<biology>
\t<diet></diet>
\t<lifespan></lifespan>
\t<senses></senses>
\t<reproduction></reproduction>
\t<life_cycle></life_cycle>
</biology>

<behavior>
\t<temperament></temperament>
\t<social_structure></social_structure>
\t<activity_cycle></activity_cycle>
\t<hunting_or_foraging></hunting_or_foraging>
\t<territoriality></territoriality>
\t<communication></communication>
</behavior>

<abilities>
\t<natural_weapons></natural_weapons>
\t<defenses></defenses>
\t<special_abilities></special_abilities>
\t<weaknesses></weaknesses>
</abilities>

<ecology>
\t<predators></predators>
\t<prey></prey>
\t<ecological_role></ecological_role>
\t<uses_and_domestication></uses_and_domestication>
</ecology>

<lore>
\t<origin></origin>
\t<cultural_significance></cultural_significance>
\t<known_specimens></known_specimens>
</lore>

<extra>
</extra>

<persistent_notes>
</persistent_notes>
</creature_card>`
};

const DEFAULT_FORMAT_INSTRUCTIONS = {
    'Narrative': 'Output as clean, cohesive narrative prose using well-structured paragraphs.',
    'Key: Value': 'Output strictly as a list of `Key: Value` attributes (e.g., Name: ..., Status: ..., Traits: ...). Keep entries concise and easy to scan.',
    'XML Tagged': 'Output using clean XML tags to isolate distinct attributes (e.g., <appearance>...</appearance>, <traits>...</traits>, <history>...</history>). If existing entry includes specific tags, use those in your response in addition to any other appropriate tags.',
    'XML Strict Formatting': 'Output strictly matching the template provided for this category.'
};

/**
 * Builds a fresh, fully-independent copy of the built-in configuration.
 * @returns {AiPromptConfig}
 */
export function getDefaultAiPromptConfig() {
    return {
        systemPrompt: DEFAULT_SYSTEM_PROMPT,
        userPromptTemplate: DEFAULT_USER_PROMPT_TEMPLATE,
        defaultInstruction: DEFAULT_USER_INSTRUCTION,
        chatHistoryDepth: DEFAULT_CHAT_HISTORY_DEPTH,
        formats: { ...DEFAULT_FORMAT_INSTRUCTIONS },
        loreTypes: Object.keys(DEFAULT_LORE_TYPE_INSTRUCTIONS).map((name) => ({
            name,
            instruction: DEFAULT_LORE_TYPE_INSTRUCTIONS[name],
            strictTemplate: DEFAULT_STRICT_XML_TEMPLATES[name] || '',
        })),
    };
}

/**
 * Default values for a single lore type, if it is one of the built-ins.
 * @param {string} name
 * @returns {{name:string, instruction:string, strictTemplate:string}|null}
 */
export function getDefaultLoreType(name) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_LORE_TYPE_INSTRUCTIONS, name)) return null;
    return {
        name,
        instruction: DEFAULT_LORE_TYPE_INSTRUCTIONS[name],
        strictTemplate: DEFAULT_STRICT_XML_TEMPLATES[name] || '',
    };
}

/**
 * @typedef {Object} AiPromptConfig
 * @property {string} systemPrompt
 * @property {string} userPromptTemplate
 * @property {string} defaultInstruction
 * @property {number} chatHistoryDepth
 * @property {Object<string,string>} formats
 * @property {Array<{name:string, instruction:string, strictTemplate:string}>} loreTypes
 */

/**
 * Normalizes a (possibly partial or stale) stored config against the
 * defaults so callers can always rely on every field being present.
 */
function normalizeConfig(stored) {
    const defaults = getDefaultAiPromptConfig();
    if (!stored || typeof stored !== 'object') return defaults;

    const str = (v, fallback) => (typeof v === 'string' ? v : fallback);

    const depth = Number(stored.chatHistoryDepth);
    const formats = {};
    for (const name of FORMAT_NAMES) {
        formats[name] = str(stored.formats?.[name], defaults.formats[name]);
    }

    let loreTypes = defaults.loreTypes;
    if (Array.isArray(stored.loreTypes) && stored.loreTypes.length > 0) {
        loreTypes = stored.loreTypes
            .filter((t) => t && typeof t.name === 'string' && t.name.trim())
            .map((t) => ({
                name: t.name.trim(),
                instruction: str(t.instruction, ''),
                strictTemplate: str(t.strictTemplate, ''),
            }));
        if (loreTypes.length === 0) loreTypes = defaults.loreTypes;
    }

    return {
        systemPrompt: str(stored.systemPrompt, defaults.systemPrompt),
        userPromptTemplate: str(stored.userPromptTemplate, defaults.userPromptTemplate),
        defaultInstruction: str(stored.defaultInstruction, defaults.defaultInstruction),
        chatHistoryDepth: Number.isFinite(depth) && depth >= 0 ? Math.floor(depth) : defaults.chatHistoryDepth,
        formats,
        loreTypes,
    };
}

/**
 * Returns the active configuration (user overrides, or the defaults).
 * Always returns a fresh object; mutating it does not affect settings.
 * @returns {AiPromptConfig}
 */
export function getAiPromptConfig() {
    const settings = getSettings();
    return normalizeConfig(settings.aiPrompts ? JSON.parse(JSON.stringify(settings.aiPrompts)) : null);
}

/**
 * Persists a configuration. If it matches the built-in defaults exactly,
 * the override is removed instead (see storage rule at the top).
 * @param {AiPromptConfig} config
 */
export function saveAiPromptConfig(config) {
    const settings = getSettings();
    const normalized = normalizeConfig(config);
    if (JSON.stringify(normalized) === JSON.stringify(getDefaultAiPromptConfig())) {
        delete settings.aiPrompts;
    } else {
        settings.aiPrompts = normalized;
    }
    saveSettings();
}

/** Removes all customizations, reverting to the built-in defaults. */
export function resetAiPromptConfig() {
    const settings = getSettings();
    delete settings.aiPrompts;
    saveSettings();
}

// ─── Lookups used by the revision call and the UI ───────────────────────────

/**
 * @param {string} loreType
 * @param {AiPromptConfig} [config]
 */
export function findLoreType(loreType, config = getAiPromptConfig()) {
    return config.loreTypes.find((t) => t.name === loreType) || config.loreTypes[0];
}

/**
 * Whether a lore type has a non-empty strict XML template (and therefore
 * should offer the "XML Strict Formatting" option).
 * @param {string} loreType
 * @param {AiPromptConfig} [config]
 * @returns {boolean}
 */
export function hasStrictTemplate(loreType, config = getAiPromptConfig()) {
    const type = config.loreTypes.find((t) => t.name === loreType);
    return !!(type && type.strictTemplate && type.strictTemplate.trim());
}

/**
 * Replaces {{PLACEHOLDER}} tokens in one pass, so substituted values (chat
 * text, entry content) are never themselves scanned for placeholders.
 * Unknown tokens (e.g. SillyTavern's own {{char}}) are left untouched.
 * @param {string} template
 * @param {Object<string,string>} values
 */
export function fillPromptTemplate(template, values) {
    return String(template || '').replace(/\{\{\s*([A-Z_]+)\s*\}\}/g, (match, key) =>
        Object.prototype.hasOwnProperty.call(values, key) ? String(values[key] ?? '') : match,
    );
}

// ─── Dropdown HTML (shared by desktop and mobile editors) ──────────────────

function escapeAttr(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * <option> list for the Lore Type select.
 * @param {string} [selected] - Defaults to the first configured type.
 */
export function buildLoreTypeOptionsHtml(selected, config = getAiPromptConfig()) {
    const current = config.loreTypes.some((t) => t.name === selected) ? selected : config.loreTypes[0]?.name;
    return config.loreTypes
        .map((t) => `<option value="${escapeAttr(t.name)}" ${t.name === current ? 'selected' : ''}>${escapeAttr(t.name)}</option>`)
        .join('');
}

/**
 * <option> list for the Format select. The strict option is hidden and
 * disabled when the given lore type has no strict template.
 * @param {string} [loreType] - Defaults to the first configured type.
 * @param {string} [selected='Narrative']
 */
export function buildFormatOptionsHtml(loreType, selected = 'Narrative', config = getAiPromptConfig()) {
    const type = loreType || config.loreTypes[0]?.name;
    const strictOk = hasStrictTemplate(type, config);
    const current = (selected === STRICT_FORMAT && !strictOk) ? 'XML Tagged' : selected;
    return FORMAT_NAMES.map((name) => {
        const off = name === STRICT_FORMAT && !strictOk;
        return `<option value="${escapeAttr(name)}" ${name === current ? 'selected' : ''} ${off ? 'hidden disabled' : ''}>${escapeAttr(name)}</option>`;
    }).join('');
}
