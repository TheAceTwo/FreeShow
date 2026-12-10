<script lang="ts">
    import { onDestroy } from "svelte"
    import { uid } from "uid"
    import { Main } from "../../../../types/IPC/Main"
    import { ToMain } from "../../../../types/IPC/ToMain"
    import type { ScoreboardFieldType } from "../../../../types/Show"
    import type { ScoreboardTemplate } from "./scoreboard"
    import { destroyMain, receiveToMain, sendMain } from "../../../IPC/main"
    import { activeEdit, activePage, activeTimers, labelsDisabled, outputs, overlays, refreshEditSlide, styles, timers, variables } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { keysToID, sortByName } from "../../helpers/array"
    import Icon from "../../helpers/Icon.svelte"
    import { getResolution } from "../../helpers/output"
    import T from "../../helpers/T.svelte"
    import FloatingInputs from "../../input/FloatingInputs.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialDropdown from "../../inputs/MaterialDropdown.svelte"
    import MaterialFilePicker from "../../inputs/MaterialFilePicker.svelte"
    import MaterialNumberInput from "../../inputs/MaterialNumberInput.svelte"
    import MaterialTextInput from "../../inputs/MaterialTextInput.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import Textbox from "../../slide/Textbox.svelte"
    import Zoomed from "../../slide/Zoomed.svelte"
    import Center from "../../system/Center.svelte"
    import ScoreboardOcr from "./ocr/ScoreboardOcr.svelte"
    import TickerPanel from "./TickerPanel.svelte"
    import { createTicker, createTickerFromImage, getTickers } from "./ticker"
    import { addField, changeNumber, createScoreboard, deleteScoreboard, getNumberValue, getScoreboards, getTimerLength, getTimerText, isScoreboardShowing, isTimerRunning, moveField, removeField, renameField, resetScoreboard, setBackground, setFieldButtons, setFieldGroup, setFieldPresets, setNumber, setScoreboardOutput, setText, setTimerLength, setToggle, isToggleOn, timerAction, toggleScoreboard } from "./scoreboard"

    export let searchValue = ""
    export let mode: "scoreboards" | "tickers" = "scoreboards"

    const imageFilter = { name: "Image", extensions: ["png", "webp", "jpg", "jpeg", "gif", "svg"] }

    $: scoreboards = mode === "tickers" ? [] : getScoreboards($overlays).filter((a) => searchValue.length < 2 || a.name.toLowerCase().includes(searchValue.toLowerCase()))

    $: tickers = mode !== "tickers" ? [] : getTickers($overlays).filter((a) => searchValue.length < 2 || a.name.toLowerCase().includes(searchValue.toLowerCase()))

    let activeId = ""
    $: if ((scoreboards.length || tickers.length) && !scoreboards.find((a) => a.id === activeId) && !tickers.find((a) => a.id === activeId)) activeId = scoreboards[0]?.id || tickers[0].id
    $: active = scoreboards.find((a) => a.id === activeId) || null
    $: activeTicker = tickers.find((a) => a.id === activeId) || null

    function newTicker() {
        activeId = createTicker()
    }

    $: resolution = getResolution(null, { $outputs, $styles })
    $: showing = active ? isScoreboardShowing(active.id, $outputs) : false

    $: outputOptions = [{ label: translateText("scoreboard.all_active_outputs"), value: "" }, ...sortByName(keysToID($outputs).filter((a) => a.enabled && !a.stageOutput)).map((a) => ({ label: a.name, value: a.id }))]

    let editing = false
    let cameraSetup = false

    // pick a background image for a new scoreboard
    const PICK_ID = "scoreboard_new_" + uid()
    let pickTemplate: ScoreboardTemplate | "ticker" = "basic"
    function pickNewBackground(template: ScoreboardTemplate | "ticker") {
        pickTemplate = template
        sendMain(Main.OPEN_FILE, { channel: "MEDIA", id: PICK_ID, filter: imageFilter, multiple: false })
    }
    const listenerId = receiveToMain(ToMain.OPEN_FILE2, async (data) => {
        if (data.id !== PICK_ID || data.channel !== "MEDIA" || !data.files?.length) return
        if (pickTemplate === "ticker") activeId = await createTickerFromImage(data.files[0])
        else newScoreboard(data.files[0])
    })
    onDestroy(() => destroyMain(listenerId))

    async function newScoreboard(path: string) {
        if (!path || pickTemplate === "ticker") return
        activeId = await createScoreboard(path, pickTemplate)
        editing = true
    }

    function parsePresets(value: string) {
        return value
            .split(",")
            .map((a) => a.trim())
            .filter((a, i, list) => a || i < list.length - 1) // keep empty values, except a trailing one
    }

    function editLayout() {
        if (!active) return
        if ($activePage === "edit") refreshEditSlide.set(true)
        activePage.set("edit")
        const id = active.id
        setTimeout(() => activeEdit.set({ type: "overlay", id, items: [] }))
    }

    function newField(type: ScoreboardFieldType) {
        if (active) addField(active.id, type)
    }

    function remove() {
        if (!active) return
        if (!confirm(translateText("scoreboard.delete_confirm").replace("{}", active.name))) return
        deleteScoreboard(active.id)
        activeId = ""
    }

    function parseButtons(value: string) {
        return value
            .split(",")
            .map((a) => Number(a.trim()))
            .filter((a) => !isNaN(a) && a !== 0)
    }

    function timeToSeconds(value: string) {
        const parts = value.split(":").map((a) => Number(a.trim()) || 0)
        return parts.reduce((total, part) => total * 60 + part, 0)
    }
    function secondsToTime(seconds: number) {
        const m = Math.floor(seconds / 60)
        const s = Math.floor(seconds % 60)
        return `${m}:${s.toString().padStart(2, "0")}`
    }
</script>

<div class="scoreboards">
    {#if scoreboards.length || tickers.length}
        <!-- list -->
        <div class="tabs">
            {#each scoreboards as scoreboard (scoreboard.id)}
                {@const isShowing = isScoreboardShowing(scoreboard.id, $outputs)}
                <MaterialButton isActive={scoreboard.id === activeId} on:click={() => (activeId = scoreboard.id)} tab>
                    {#if isShowing}<span class="live" />{/if}
                    <p>{scoreboard.name}</p>
                </MaterialButton>
            {/each}
            {#each tickers as ticker (ticker.id)}
                {@const isShowing = isScoreboardShowing(ticker.id, $outputs)}
                <MaterialButton isActive={ticker.id === activeId} on:click={() => (activeId = ticker.id)} tab>
                    {#if isShowing}<span class="live" />{/if}
                    <Icon id="scrolling" white />
                    <p>{ticker.name}</p>
                </MaterialButton>
            {/each}
        </div>

        {#if activeTicker}
            {#key activeTicker.id}
                <TickerPanel ticker={activeTicker} on:deleted={() => (activeId = "")} />
            {/key}
        {/if}

        {#if active}
            <div class="content">
                <!-- preview & main controls -->
                <div class="top">
                    <div class="preview" class:showing>
                        <Zoomed {resolution} background="var(--primary-darkest);" checkered>
                            {#each active.items as item}
                                <Textbox {item} ref={{ type: "overlay", id: active.id }} preview miniPreview />
                            {/each}
                        </Zoomed>
                    </div>

                    <div class="mainControls">
                        <MaterialButton variant="contained" style="font-size: 1.1em;padding: 14px;{showing ? 'background-color: var(--red);' : ''}" icon={showing ? "hide" : "play"} on:click={() => toggleScoreboard(active.id)}>
                            <T id={showing ? "scoreboard.hide" : "scoreboard.show"} />
                        </MaterialButton>

                        <MaterialDropdown label="scoreboard.output" value={active.scoreboard.outputId || ""} options={outputOptions} on:change={(e) => setScoreboardOutput(active.id, e.detail)} />

                        <div class="row">
                            <MaterialButton icon="reset" style="flex: 1;" on:click={() => resetScoreboard(active.id)}>
                                <T id="scoreboard.reset_all" />
                            </MaterialButton>
                            <MaterialButton icon="edit" style="flex: 1;" isActive={editing} on:click={() => (editing = !editing)}>
                                <T id="scoreboard.setup" />
                            </MaterialButton>
                        </div>
                        <MaterialButton icon="camera" isActive={cameraSetup} on:click={() => (cameraSetup = !cameraSetup)}>
                            {#if active.scoreboard.ocr?.enabled}<span class="live reader" />{/if}
                            <T id="scoreboard.ocr" />
                        </MaterialButton>
                    </div>
                </div>

                {#if editing}
                    <div class="setup">
                        <div class="row">
                            <MaterialFilePicker label="scoreboard.background" value={active.scoreboard.background} filter={imageFilter} icon="image" on:change={(e) => setBackground(active.id, e.detail)} />
                            <MaterialButton icon="text_edit" title="scoreboard.edit_layout_tip" on:click={editLayout}>
                                <T id="scoreboard.edit_layout" />
                            </MaterialButton>
                        </div>

                        <div class="row">
                            <MaterialButton icon="number" style="flex: 1;" on:click={() => newField("number")}><T id="scoreboard.add_score" /></MaterialButton>
                            <MaterialButton icon="text" style="flex: 1;" on:click={() => newField("text")}><T id="scoreboard.add_text" /></MaterialButton>
                            <MaterialButton icon="timer" style="flex: 1;" on:click={() => newField("timer")}><T id="scoreboard.add_clock" /></MaterialButton>
                            <MaterialButton icon="eye" style="flex: 1;" on:click={() => newField("toggle")}><T id="scoreboard.add_indicator" /></MaterialButton>
                            <MaterialButton icon="delete" red title="scoreboard.delete" on:click={remove} />
                        </div>
                        <p class="tip"><T id="scoreboard.setup_tip" /></p>
                    </div>
                {/if}

                {#if cameraSetup}
                    {#key active.id}
                        <ScoreboardOcr scoreboard={active} />
                    {/key}
                {/if}

                <!-- fields -->
                {#if active.scoreboard.fields.length}
                    <div class="fields">
                        {#each active.scoreboard.fields as field, i (field.id)}
                            <div class="field {field.type}">
                                <div class="fieldHeader">
                                    {#if editing}
                                        <MaterialTextInput label="inputs.name" value={field.name} on:change={(e) => renameField(active.id, field.id, e.detail)} />
                                        <MaterialButton icon="up" title="actions.move_up" disabled={i === 0} on:click={() => moveField(active.id, field.id, -1)} />
                                        <MaterialButton icon="down" title="actions.move_down" disabled={i === active.scoreboard.fields.length - 1} on:click={() => moveField(active.id, field.id, 1)} />
                                        <MaterialButton icon="delete" title="actions.delete" red on:click={() => removeField(active.id, field.id)} />
                                    {:else}
                                        <p class="name">{field.name}</p>
                                    {/if}
                                </div>

                                {#if field.type === "number"}
                                    {@const value = getNumberValue(field, $variables)}
                                    {@const buttons = field.buttons?.length ? field.buttons : [1]}
                                    <div class="bigValue">
                                        <MaterialNumberInput label="" {value} min={null} on:change={(e) => setNumber(active.id, field.id, e.detail)} center />
                                    </div>
                                    <div class="buttons">
                                        <button class="big minus" on:click={() => changeNumber(active.id, field.id, -Math.abs(buttons[0]))}>−{Math.abs(buttons[0])}</button>
                                        {#each buttons as amount}
                                            <button class="big plus" on:click={() => changeNumber(active.id, field.id, amount)}>{amount > 0 ? "+" : ""}{amount}</button>
                                        {/each}
                                    </div>
                                    {#if editing}
                                        <MaterialTextInput label="scoreboard.buttons" title="scoreboard.buttons_tip" value={buttons.join(", ")} on:change={(e) => setFieldButtons(active.id, field.id, parseButtons(e.detail))} />
                                    {/if}
                                {:else if field.type === "text"}
                                    {@const text = $variables[field.variableId || ""]?.text || ""}
                                    <MaterialTextInput label="variables.value" value={text} on:change={(e) => setText(active.id, field.id, e.detail)} />
                                    {#if field.presets?.length}
                                        <div class="presets">
                                            {#each field.presets as preset}
                                                <button class:active={preset === text} on:click={() => setText(active.id, field.id, preset)}>{preset || "—"}</button>
                                            {/each}
                                        </div>
                                    {/if}
                                    {#if editing}
                                        <MaterialTextInput label="scoreboard.presets" title="scoreboard.presets_tip" value={field.presets?.join(", ") || ""} on:change={(e) => setFieldPresets(active.id, field.id, parsePresets(e.detail))} />
                                    {/if}
                                {:else if field.type === "toggle"}
                                    {@const on = isToggleOn(field, $variables)}
                                    <button class="big {on ? 'plus' : ''}" on:click={() => setToggle(active.id, field.id)}>
                                        {on ? $variables[field.variableId || ""]?.text || "ON" : "OFF"}
                                    </button>
                                    {#if editing}
                                        <div class="row">
                                            <MaterialTextInput label="scoreboard.symbol" value={$variables[field.variableId || ""]?.text || ""} on:change={(e) => setText(active.id, field.id, e.detail)} />
                                            <MaterialTextInput label="scoreboard.group" title="scoreboard.group_tip" value={field.group || ""} on:change={(e) => setFieldGroup(active.id, field.id, e.detail)} />
                                        </div>
                                    {/if}
                                {:else if field.type === "timer"}
                                    {@const running = isTimerRunning(field, $activeTimers)}
                                    {@const length = getTimerLength(field, $timers)}
                                    <div class="bigValue time">{getTimerText(field, $timers, $activeTimers)}</div>
                                    <div class="buttons">
                                        <button class="big {running ? 'minus' : 'plus'}" on:click={() => timerAction(active.id, field.id, "toggle")}>
                                            <Icon id={running ? "pause" : "play"} size={1.6} white />
                                        </button>
                                        <button class="big" on:click={() => timerAction(active.id, field.id, "reset")}>
                                            <Icon id="reset" size={1.6} white />
                                        </button>
                                    </div>
                                    {#if editing}
                                        <div class="row">
                                            <MaterialTextInput label="scoreboard.clock_length" value={secondsToTime(length.seconds)} on:change={(e) => setTimerLength(active.id, field.id, timeToSeconds(e.detail), length.countUp)} />
                                            <MaterialToggleSwitch label="scoreboard.count_up" checked={length.countUp} on:change={(e) => setTimerLength(active.id, field.id, length.seconds, e.detail)} />
                                        </div>
                                    {/if}
                                {/if}
                            </div>
                        {/each}
                    </div>
                {:else}
                    <Center faded><T id="empty.general" /></Center>
                {/if}
            </div>
        {/if}
    {:else}
        <Center faded>
            <Icon id={mode === "tickers" ? "scrolling" : "game"} size={3} white />
            <p style="margin-top: 10px;">{#if mode === "tickers"}No tickers yet{:else}<T id="scoreboard.empty" />{/if}</p>
        </Center>
    {/if}
</div>

<FloatingInputs>
    {#if mode === "tickers"}
    <MaterialButton icon="scrolling" title="scoreboard.new_ticker_tip" on:click={newTicker}>
        {#if !$labelsDisabled}<T id="scoreboard.ticker" />{/if}
    </MaterialButton>
    <div class="divider" />
    <MaterialButton icon="image" title="scoreboard.new_ticker_image_tip" on:click={() => pickNewBackground("ticker")}>
        {#if !$labelsDisabled}<T id="scoreboard.ticker_from_image" />{/if}
    </MaterialButton>
    {:else}
    <MaterialButton icon="add" title="scoreboard.new_tip" on:click={() => pickNewBackground("basic")}>
        {#if !$labelsDisabled}<T id="new.scoreboard" />{/if}
    </MaterialButton>
    <div class="divider" />
    <MaterialButton icon="game" title="scoreboard.new_football_tip" on:click={() => pickNewBackground("football")}>
        {#if !$labelsDisabled}<T id="scoreboard.football" />{/if}
    </MaterialButton>
    <div class="divider" />
    <MaterialButton icon="game" title="scoreboard.new_basketball_tip" on:click={() => pickNewBackground("basketball")}>
        {#if !$labelsDisabled}<T id="scoreboard.basketball" />{/if}
    </MaterialButton>
    {/if}
</FloatingInputs>

<style>
    .scoreboards {
        flex: 1;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    .tabs {
        display: flex;
        overflow-x: auto;
        background-color: var(--primary-darkest);
    }
    .tabs :global(button) {
        flex: 1;
        min-width: 120px;
        position: relative;
        /* centered text, and a clear line between each button */
        justify-content: center !important;
        border-right: 1px solid var(--primary-lighter) !important;
    }
    .tabs :global(button:last-child) {
        border-right: none !important;
    }
    /* keep the live dot out of the way so the name stays centered */
    .tabs .live {
        position: absolute;
        left: 14px;
        top: 50%;
        transform: translateY(-50%);
    }

    .live {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background-color: var(--red);
        margin-inline-end: 6px;
    }
    .live.reader {
        background-color: var(--secondary);
    }

    .content {
        flex: 1;
        overflow-y: auto;
        padding: 10px;
        padding-bottom: 70px;
        display: flex;
        flex-direction: column;
        gap: 10px;
    }

    .top {
        display: flex;
        gap: 10px;
    }
    .preview {
        width: 50%;
        max-width: 420px;
        outline: 2px solid var(--primary-lighter);
    }
    .preview.showing {
        outline-color: var(--red);
    }
    .mainControls {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 8px;
    }

    .row {
        display: flex;
        gap: 6px;
        align-items: center;
    }

    .setup {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px;
        background-color: var(--primary-darkest);
        border-radius: 6px;
    }
    .tip {
        font-size: 0.8em;
        opacity: 0.6;
    }

    .fields {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
        gap: 10px;
    }
    .field {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px;
        border-radius: 8px;
        background-color: var(--primary);
        border: 2px solid var(--primary-lighter);
    }
    .fieldHeader {
        display: flex;
        align-items: center;
        gap: 4px;
    }
    .name {
        flex: 1;
        text-align: center;
        font-weight: 600;
        text-transform: uppercase;
        opacity: 0.85;
    }

    .bigValue {
        font-size: 2.4em;
        text-align: center;
    }
    .bigValue.time {
        font-size: 3em;
        font-variant-numeric: tabular-nums;
    }

    .buttons {
        display: flex;
        gap: 6px;
    }
    button.big {
        flex: 1;
        min-height: 56px;
        font-size: 1.5em;
        font-weight: bold;
        color: var(--text);
        background-color: var(--primary-darker);
        border: none;
        border-radius: 6px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
    }
    button.big:hover {
        background-color: var(--hover);
    }
    button.big:active {
        transform: scale(0.97);
    }
    .presets {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
    }
    .presets button {
        flex: 1 1 auto;
        padding: 8px 10px;
        font-size: 0.95em;
        color: var(--text);
        background-color: var(--primary-darker);
        border: 2px solid transparent;
        border-radius: 5px;
        cursor: pointer;
    }
    .presets button:hover {
        background-color: var(--hover);
    }
    .presets button.active {
        border-color: var(--secondary);
    }

    .divider {
        width: 1px;
        height: 100%;
        background-color: var(--primary-lighter);
    }

    button.plus {
        background-color: rgb(40 160 90 / 0.35);
    }
    button.minus {
        background-color: rgb(200 50 60 / 0.35);
    }
</style>
