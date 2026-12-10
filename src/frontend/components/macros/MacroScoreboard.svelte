<script lang="ts">
    import type { ScoreboardField } from "../../../types/Show"
    import { outputs, variables } from "../../stores"
    import { translateText } from "../../utils/language"
    import Icon from "../helpers/Icon.svelte"
    import T from "../helpers/T.svelte"
    import { getPossessionGap, isPossessionField, isScoreboardShowing, setMacroOrder, setPossessionGap, toggleScoreboard, type ScoreboardOverlay } from "../drawer/scoreboard/scoreboard"
    import MacroField from "./MacroField.svelte"
    import MacroName from "./MacroName.svelte"
    import MacroGameStates from "./MacroGameStates.svelte"
    import MacroNewGame from "./MacroNewGame.svelte"
    import MacroTouchdown from "./MacroTouchdown.svelte"
    import { findRole } from "../drawer/scoreboard/gameControl"
    import { getTouchdownEffect } from "../drawer/scoreboard/touchdown"
    import { overlays } from "../../stores"
    import { onMount } from "svelte"
    import { selectedMacroBox, undoLastChange } from "./macroHistory"

    // live operator controls for one scoreboard (no setup/editing here)
    export let scoreboard: ScoreboardOverlay

    $: showing = isScoreboardShowing(scoreboard.id, $outputs)
    $: reading = !!scoreboard.scoreboard.ocr?.enabled
    let settingUp = false

    // GROUPS: "Home Score" + "Away Score" become one "Score" box with the two side by side

    type Side = "home" | "away" | ""
    interface Group {
        name: string
        type: ScoreboardField["type"]
        hasPresets: boolean
        fields: { side: Side; field: ScoreboardField }[]
    }

    function splitName(name: string): { side: Side; base: string } {
        const sides: [Side, string[]][] = [
            ["home", ["home", translateText("scoreboard.home").toLowerCase()]],
            ["away", ["away", translateText("scoreboard.away").toLowerCase()]]
        ]
        const lower = name.toLowerCase()
        for (const [side, words] of sides) {
            const word = words.find((w) => lower.startsWith(w + " "))
            if (word) return { side, base: name.slice(word.length + 1).trim() }
        }
        return { side: "", base: name }
    }

    // most used controls first: scores, clock, quarter/down, possession, timeouts, then names/records
    function groupRank(group: Group) {
        if (group.type === "number") return 0
        if (group.type === "timer") return 1
        if (group.type === "text" && group.hasPresets && group.fields.length === 1) return 2
        if (group.type === "toggle") return 3
        if (group.type === "text" && group.hasPresets) return 4
        return 5
    }

    $: groups = applyOrder(getGroups(scoreboard.scoreboard.fields), scoreboard.scoreboard.macroOrder)
    $: customOrder = !!scoreboard.scoreboard.macroOrder?.length

    function groupKey(group: Group) {
        return `${group.type}:${group.name.toLowerCase()}`
    }

    // saved order first, boxes added later keep their default place after them
    function applyOrder(list: Group[], order: string[] | undefined) {
        if (!order?.length) return list
        const position = (group: Group) => {
            const index = order.indexOf(groupKey(group))
            return index < 0 ? order.length : index
        }
        return list.map((group, index) => ({ group, index })).sort((a, b) => position(a.group) - position(b.group) || a.index - b.index).map((a) => a.group)
    }

    // DRAG & DROP

    let dragKey = ""
    let dropTarget: { key: string; after: boolean } | null = null

    function dragStart(e: DragEvent, group: Group) {
        // dragging starts from the box itself, not from its buttons or a value being typed
        if (e.target instanceof HTMLInputElement) {
            e.preventDefault()
            return
        }
        dragKey = groupKey(group)
        e.dataTransfer?.setData("text/plain", dragKey)
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move"
    }
    function dragOver(e: DragEvent, group: Group) {
        if (!dragKey) return
        e.preventDefault()
        const key = groupKey(group)
        if (key === dragKey) {
            dropTarget = null
            return
        }
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
        dropTarget = { key, after: e.clientX > rect.left + rect.width / 2 }
    }
    function drop(e: DragEvent) {
        e.preventDefault()
        if (!dragKey || !dropTarget) return dragEnd()

        const keys = groups.map(groupKey).filter((key) => key !== dragKey)
        const targetIndex = keys.indexOf(dropTarget.key)
        keys.splice(targetIndex + (dropTarget.after ? 1 : 0), 0, dragKey)
        setMacroOrder(scoreboard.id, keys)
        dragEnd()
    }
    function dragEnd() {
        dragKey = ""
        dropTarget = null
    }

    // SELECT & UNDO: click a box, then Ctrl+Z (Cmd+Z on Mac) undoes that box's last change

    function select(group: Group) {
        selectedMacroBox.set({ scoreboardId: scoreboard.id, key: groupKey(group) })
    }
    function deselectOutside(e: MouseEvent) {
        if (!(e.target as HTMLElement)?.closest?.(".group")) selectedMacroBox.set(null)
    }

    onMount(() => {
        // capture phase so this runs before FreeShow's global undo shortcut
        const keydown = (e: KeyboardEvent) => {
            const selected = $selectedMacroBox
            if (!selected || selected.scoreboardId !== scoreboard.id) return
            if (e.key === "Escape") return selectedMacroBox.set(null)
            if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== "KeyZ") return
            // typing in a value box keeps the normal text undo
            const active = document.activeElement
            if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return

            const group = groups.find((a) => groupKey(a) === selected.key)
            if (!group) return
            e.preventDefault()
            e.stopPropagation()
            undoLastChange(group.fields.map(({ field }) => field.variableId || "").filter(Boolean))
        }
        window.addEventListener("keydown", keydown, true)
        return () => window.removeEventListener("keydown", keydown, true)
    })

    function getGroups(fields: ScoreboardField[]) {
        const list: Group[] = []
        fields.forEach((field) => {
            // Flag/Timeout banners have their own buttons
            if (field.banner) return
            const { side, base } = splitName(field.name)
            const key = base.toLowerCase()
            let group = side ? list.find((a) => a.name.toLowerCase() === key && a.type === field.type && !a.fields.find((f) => f.side === side || !f.side)) : null
            if (!group) {
                group = { name: side ? base : field.name, type: field.type, hasPresets: false, fields: [] }
                list.push(group)
            }
            group.fields.push({ side, field })
            if (field.presets?.length) group.hasPresets = true
        })
        // home on the left, away on the right
        list.forEach((group) => group.fields.sort((a, b) => (a.side === "away" ? 1 : 0) - (b.side === "away" ? 1 : 0)))
        return list.map((group, index) => ({ group, index })).sort((a, b) => groupRank(a.group) - groupRank(b.group) || a.index - b.index).map((a) => a.group)
    }

    // label each side with the team name when there is one ("MATT" instead of "Home")
    function sideLabel(side: Side, fields: ScoreboardField[], _updater: any) {
        if (!side) return ""
        const team = fields.find((f) => f.type === "text" && splitName(f.name).side === side && /team/i.test(splitName(f.name).base))
        const name = team ? $variables[team.variableId || ""]?.text : ""
        return name || translateText(`scoreboard.${side}`)
    }
</script>

<svelte:window on:mousedown={deselectOutside} />

<section class="card" class:showing id="macro_{scoreboard.id}">
    <header>
        <h2><MacroName id={scoreboard.id} name={scoreboard.name} /></h2>
        {#if reading}<span class="badge"><Icon id="camera" size={0.9} white /><T id="scoreboard.ocr_live" /></span>{/if}
        {#if customOrder}
            <button class="resetOrder" data-title={translateText("scoreboard.macros_reset_order_tip")} on:click={() => setMacroOrder(scoreboard.id, [])}>
                <Icon id="reset" white />
                <T id="scoreboard.macros_reset_order" />
            </button>
        {/if}
        <button class="resetOrder" class:active={settingUp} data-title="Pick the teams and reset everything for the next game" on:click={() => (settingUp = !settingUp)}>
            <Icon id="add" white />
            New game
        </button>
        <button class="toggle" class:on={showing} on:click={() => toggleScoreboard(scoreboard.id)}>
            <Icon id={showing ? "hide" : "play"} size={1.3} white />
            <T id={showing ? "scoreboard.hide" : "scoreboard.show"} />
        </button>
    </header>

    {#if settingUp}
        <MacroNewGame {scoreboard} on:close={() => (settingUp = false)} />
    {/if}

    <MacroGameStates {scoreboard} />

    <!-- football scoreboards (they have a down & distance) -->
    {#if findRole(scoreboard, "down") || getTouchdownEffect(scoreboard.id, $overlays)}
        <MacroTouchdown {scoreboard} />
    {/if}

    <div class="groups">
        {#each groups as group (group.fields[0].field.id)}
            {@const key = groupKey(group)}
            <!-- svelte-ignore a11y-no-static-element-interactions -->
            <div
                class="group"
                class:pair={group.fields.length > 1}
                class:dragging={dragKey === key}
                class:selected={$selectedMacroBox?.scoreboardId === scoreboard.id && $selectedMacroBox?.key === key}                on:mousedown={() => select(group)}
                class:dropBefore={dropTarget?.key === key && !dropTarget.after}
                class:dropAfter={dropTarget?.key === key && dropTarget.after}
                draggable="true"
                on:dragstart={(e) => dragStart(e, group)}
                on:dragover={(e) => dragOver(e, group)}
                on:drop={drop}
                on:dragend={dragEnd}
            >
                <p class="name">{group.name}</p>
                <div class="sides">
                    {#each group.fields as { side, field } (field.id)}
                        <div class="side">
                            {#if group.fields.length > 1}<p class="sideName">{sideLabel(side, scoreboard.scoreboard.fields, $variables)}</p>{/if}
                            <MacroField scoreboardId={scoreboard.id} {field} />
                        </div>
                    {/each}
                </div>
                {#if group.fields.some(({ field }) => isPossessionField(field))}
                    {@const gap = getPossessionGap(scoreboard.scoreboard)}
                    <div class="gap" data-title="Space between the team name and the possession marker">
                        <span>Gap from name</span>
                        <button on:click={() => setPossessionGap(scoreboard.id, gap - 2)}>−</button>
                        <span class="gapValue">{gap}px</span>
                        <button on:click={() => setPossessionGap(scoreboard.id, gap + 2)}>+</button>
                    </div>
                {/if}
            </div>
        {/each}
    </div>
</section>

<style>
    .card {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px;
        border-radius: 10px;
        background-color: var(--primary);
        border: 2px solid var(--primary-lighter);
    }
    .card.showing {
        border-color: var(--red);
    }

    header {
        display: flex;
        align-items: center;
        gap: 10px;
    }
    h2 {
        flex: 1;
        display: flex;
        min-width: 0;
        font-size: 1.4em;
    }
    .badge {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 3px 8px;
        font-size: 0.85em;
        border-radius: 20px;
        background-color: rgb(255 255 255 / 0.1);
    }

    .toggle {
        min-width: 200px;
        min-height: 52px;
        padding: 0 18px;
        font-size: 1.15em;
        font-weight: bold;
        font-family: inherit;
        color: var(--text);
        border: none;
        border-radius: 6px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        background-color: rgb(40 160 90 / 0.45);
    }
    .toggle:hover {
        filter: brightness(1.15);
    }
    .toggle.on {
        background-color: var(--red);
    }

    /* paired (home/away) boxes take two columns, single boxes one */
    .groups {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
        grid-auto-flow: row dense;
        gap: 8px;
    }
    .group {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 8px;
        border-radius: 8px;
        background-color: var(--primary-darkest);
    }
    .group.pair {
        grid-column: span 2;
    }
    .group {
        position: relative;
        cursor: grab;
    }
    .group {
        border: 2px solid transparent;
    }
    .group.selected {
        border-color: var(--secondary);
    }
    .group.dragging {
        opacity: 0.35;
    }
    /* drop marker on the side the box will land */
    .group.dropBefore::before,
    .group.dropAfter::after {
        content: "";
        position: absolute;
        top: 0;
        bottom: 0;
        width: 4px;
        border-radius: 2px;
        background-color: var(--secondary);
    }
    .group.dropBefore::before {
        left: -6px;
    }
    .group.dropAfter::after {
        right: -6px;
    }

    .gap {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        font-size: 0.85em;
        opacity: 0.85;
    }
    .gap button {
        width: 34px;
        height: 30px;
        font-size: 1.2em;
        font-weight: bold;
        font-family: inherit;
        color: var(--text);
        background-color: var(--primary-darker);
        border: none;
        border-radius: 6px;
        cursor: pointer;
    }
    .gap button:hover {
        background-color: var(--hover);
    }
    .gapValue {
        min-width: 44px;
        text-align: center;
        font-variant-numeric: tabular-nums;
    }

    .resetOrder {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 8px 12px;
        font-family: inherit;
        font-size: 0.9em;
        color: var(--text);
        background-color: var(--primary-darker);
        border: none;
        border-radius: 6px;
        cursor: pointer;
    }
    .resetOrder.active {
        outline: 2px solid var(--secondary);
    }
    .resetOrder:hover {
        background-color: var(--hover);
    }
    .name {
        text-align: center;
        font-size: 0.85em;
        font-weight: 600;
        text-transform: uppercase;
        opacity: 0.75;
    }

    .sides {
        display: flex;
        gap: 8px;
        flex: 1;
    }
    .side {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .pair .side + .side {
        padding-inline-start: 8px;
        border-inline-start: 2px solid var(--primary-lighter);
    }
    .sideName {
        text-align: center;
        font-weight: bold;
        color: var(--secondary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
</style>
