# Lore Library Lite

An enhanced Lorebook and Campaign Manager extension for **SillyTavern**. 
It provides a full-featured three-panel desktop layout and an adaptive mobile interface to replace the native World Info interface with streamlined organization, bulk actions, and deep entry editing.

> **Attribution Notice:**  
> This project is extracted and standalone-forked from [DangerDaza's Dooms Enhancement Suite](https://github.com/DangerDaza/Dooms-Enhancement-Suite).

---

## Purpose

A lightweight extraction of the excellent "Lore Library" feature from Doom's Enhancement Suite. Personally, this was the only part I wanted to use, as I use other tracking software. The Lore Library I find much easier to use and less laggy than the native world lore and lorebook editor. So I extracted it.

Warning: This code is heavily altered from the original project as it was not written as a completely separate module. As such there may be undiscovered bugs. I highly recommend you **back up your work**. 

![Preview Image](preview.png)

## Changes
* **Update 3.3 AI Prompt Settings, Export & Mobile Fixes, Display Fixes**
  * Global World Info settings moved from the inline expander into their own pop-out window, with a short explanation under each option. Changes apply when you click **Save** (Cancel discards).
  * The old expander is replaced by two buttons, **Global WI Settings** and **AI Prompts**, at the bottom of the left panel on desktop and at the top on mobile.
  * Desktop entry rows again show the position and token badges, an inline **Order** box and a **Delete** button, matching the mobile layout. The middle panel is a little wider to fit them.
  * **Export (JSON)** added to the lorebook right-click menu. The export button on the book header still works.
  * Right-click menus now work on mobile too: long-press a lorebook or entry (Rename / Move / Export / Delete, and Duplicate / Move / Delete for entries).
  * Fixed: on the mobile/tablet layout, edits to entries (title, content, keywords, Order, etc.) were not being saved.
  * Fixed: deleting a lorebook from the right-click menu now follows the same rule as the Delete button: the book must be empty first.
  * Fixed: typing in the AI Revision prompt/preview boxes no longer writes stray data into the entry.
  * All AI Revision prompts are now user-editable. Open **AI Prompt Settings** from the gear icon in the Lore Library title bar, or from the "Edit Prompts & Templates" link in the AI Revision Assistant.
  * Editable blocks: System Prompt, Prompt Template (with placeholders such as `{{CHAT_HISTORY}}` and `{{ENTRY_CONTENT}}`), default revision instruction, number of chat messages sent, Output Format instructions, and each Lore Type's instruction and Strict XML Template.
  * Lore Types can be added, renamed, reordered and deleted. Any type with a Strict XML Template gets the "XML Strict Formatting" option.
  * **Restore Defaults** resets everything to the built-in prompts. Each block also has its own Reset button.
  * Fixed: the "Species" Lore Type was sending the NPC (desktop) or Creature (mobile) instructions instead of its own.
* **Update 3.2 Editor Update
  * The popout editor has been updated to support xml syntax hilighting.
  * Minor changes to the strict XML template for NPC generation.
* **Update 3.1 Bug Fix Update**
  * Attention paid to Mobile Rendering - should now be usable on tablet and phone sized screens. This was previously borked.
  * Full Screen toggle added for desktop screens to use ALL viewport space.
  * Hover tooltip added to clarify that toggles on the left panel are Global activation, not per chat or per character.
* **Feature Update 3 and Bug Fix Update**
  * Refined AI Assisted Revisions - System Prompt is now bypassed to prevent prompt collision. This should stop the AI from trying to RP/Storytell when revising lore cards.
  * Strict XML Option added to revise formats. Instructs the AI to use the template for the selected Lore Type (editable since 3.3).
  * Search bar added to filter Library entries. Triggers on KEYWORD and TITLE matches.
  * Lore entry screen organized to be more space efficient.
* **Feature Update 2**
  * AI Assisted Revisions - you can now have the AI suggest changes to a lore entry. Your current context will be sent to the LLM with specific instructions for update based on your selections. You can mark diffs to see what's changed. No changes are made automatically - you will copy and paste the revision into the main entry if you're satisfied with it. Presets for multiple different types of lore with choice of output as Narrative, Key:Value, or XML Tagged.
  * Lock Icon added to prevent accidental loss of focus if your mouse tracks outside the window - top right of title bar.
  * Fixed CSS Issue making checkboxes not showing their current state.
* **Feature Update 1**
  * Delete Lorebook now requires the lorebook to be completely empty before you can delete the lorebook. You will need to delete all entries first. This is to ensure an accidental click and approval when you're trying to delete one entry doesn't delete your entire lorebook.
    
* **Standalone**
  * To operate as a standalone, numerous storage and theming issues, as well as structural issues had to be resolved. Therefore the theme is different as well as it does not have an on/off toggle. It hooks in a little better to the button.

## Key Features

* **Campaign & Library Organization**
  * Group lorebooks into custom-named Campaign folders.
  * Custom icons and color swatches for each library folder.
  * Filter views by **All**, **Active**, **Inactive**, or **Unfiled** lorebooks.
  * Bulk activate, deactivate, or re-assign lorebooks to different campaign folders.

* **3-Panel Desktop Layout**
  * **Left Panel:** Campaign tree navigation, global search, and library controls.
  * **Middle Panel:** Lorebook entry list with token count estimates and instant entry toggles.
  * **Right Panel:** Direct entry editor with side-by-side editing, collapsible advanced settings, and full-screen expansion mode.

* **Advanced Entry Sorting & Editing**
  * Dynamic middle-panel entry sorting by **Order**, **Title**, **Token Count**, or **Status** (Disabled, Normal, Constant, Vectorized)
  * Full access to standard and advanced World Info properties: Positioning (Depth, Role, Outlets), Selective Logic (AND/OR/NOT), Sticky/Cooldown/Delay, Recursion, Group Weighting, and Automation IDs.
  * Token usage estimation per entry and per lorebook.

* **Global World Info Control**
  * Directly modify global scan depth, context budget percentages, cap limits, insertion strategies, and recursive scan settings without opening native sub-menus.

## Credits
  * Originally extracted and forked out of [DangerDaza's Dooms Enhancement Suite](https://github.com/DangerDaza/Dooms-Enhancement-Suite) by **DangerDaza**
