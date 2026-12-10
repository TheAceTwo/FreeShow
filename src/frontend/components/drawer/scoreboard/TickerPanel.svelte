<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import { activeEdit, activePage, outputs, refreshEditSlide, special, styles } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { getResolution } from "../../helpers/output"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialDropdown from "../../inputs/MaterialDropdown.svelte"
    import MaterialNumberInput from "../../inputs/MaterialNumberInput.svelte"
    import MaterialTextInput from "../../inputs/MaterialTextInput.svelte"
    import Textbox from "../../slide/Textbox.svelte"
    import Zoomed from "../../slide/Zoomed.svelte"
    import { isScoreboardShowing, toggleScoreboard } from "./scoreboard"
    import MaterialFilePicker from "../../inputs/MaterialFilePicker.svelte"
    import MaterialFontDropdown from "../../inputs/MaterialFontDropdown.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import { deleteTicker, getTickerBackground, getTickerFeed, getTickerFont, getTickerLabel, getTickerSpeed, isTickerLabelVisible, setTickerBackground, setTickerFeed, setTickerFont, setTickerLabel, setTickerLabelVisible, setTickerSpeed, type TickerOverlay } from "./ticker"

    export let ticker: TickerOverlay

    const dispatch = createEventDispatcher()

    $: resolution = getResolution(null, { $outputs, $styles })
    $: showing = isScoreboardShowing(ticker.id, $outputs)
    $: feed = getTickerFeed(ticker, $special)
    $: speed = getTickerSpeed(ticker)
    $: label = getTickerLabel(ticker)
    $: background = getTickerBackground(ticker)
    $: font = getTickerFont(ticker)
    $: labelVisible = isTickerLabelVisible(ticker)

    const imageFilter = { name: "Image", extensions: ["png", "webp", "jpg", "jpeg", "gif", "svg"] }

    const intervals = ["0.5", "1", "2", "5", "10", "15", "30", "60"]
    $: intervalOptions = intervals.map((value) => ({ label: `${value} ${translateText("scoreboard.ticker_minutes")}`, value }))

    function editLayout() {
        if ($activePage === "edit") refreshEditSlide.set(true)
        activePage.set("edit")
        const id = ticker.id
        setTimeout(() => activeEdit.set({ type: "overlay", id, items: [] }))
    }

    function remove() {
        if (!confirm(translateText("scoreboard.ticker_delete_confirm").replace("{}", ticker.name))) return
        deleteTicker(ticker.id)
        dispatch("deleted")
    }
</script>

<div class="content">
    <div class="top">
        <div class="preview" class:showing>
            <Zoomed {resolution} background="var(--primary-darkest);" checkered>
                {#each ticker.items as item}
                    <Textbox {item} ref={{ type: "overlay", id: ticker.id }} preview miniPreview />
                {/each}
            </Zoomed>
        </div>

        <div class="mainControls">
            <MaterialButton variant="contained" style="font-size: 1.1em;padding: 14px;{showing ? 'background-color: var(--red);' : ''}" icon={showing ? "hide" : "play"} on:click={() => toggleScoreboard(ticker.id)}>
                <T id={showing ? "scoreboard.hide" : "scoreboard.show"} />
            </MaterialButton>

            <div class="row">
                <MaterialButton icon="text_edit" style="flex: 1;" title="scoreboard.edit_layout_tip" on:click={editLayout}>
                    <T id="scoreboard.edit_layout" />
                </MaterialButton>
                <MaterialButton icon="delete" red title="scoreboard.ticker_delete" on:click={remove} />
            </div>
        </div>
    </div>

    <div class="setup">
        <div class="row">
            <MaterialFilePicker label="scoreboard.ticker_background" value={background} filter={imageFilter} icon="image" on:change={(e) => setTickerBackground(ticker.id, e.detail)} />
            {#if background}
                <MaterialButton icon="close" title="scoreboard.ticker_background_remove" on:click={() => setTickerBackground(ticker.id, "")} />
            {/if}
        </div>
        {#if feed}
            <MaterialTextInput label="scoreboard.ticker_feed" title="scoreboard.ticker_feed_tip" value={feed.url} on:change={(e) => setTickerFeed(ticker.id, { url: e.detail.trim() })} />
            <div class="row">
                <MaterialDropdown label="scoreboard.ticker_refresh" value={String(feed.updateInterval || "1")} options={intervalOptions} on:change={(e) => setTickerFeed(ticker.id, { updateInterval: e.detail })} />
                <MaterialNumberInput label="scoreboard.ticker_speed" value={speed || 120} min={10} max={1000} step={10} on:change={(e) => setTickerSpeed(ticker.id, e.detail)} />
            </div>
            <div class="row">
                {#if label}
                    <MaterialTextInput label="scoreboard.ticker_label" value={label} on:change={(e) => setTickerLabel(ticker.id, e.detail)} />
                {/if}
                <MaterialTextInput label="scoreboard.ticker_divider" value={feed.divider ?? " | "} on:change={(e) => setTickerFeed(ticker.id, { divider: e.detail })} />
                <MaterialNumberInput label="scoreboard.ticker_count" value={feed.count || 100} min={1} max={1000} on:change={(e) => setTickerFeed(ticker.id, { count: e.detail })} />
            </div>
            <div class="row">
                <MaterialFontDropdown label="scoreboard.ticker_font" value={font.family} style="flex: 2;" on:change={(e) => setTickerFont(ticker.id, { family: e.detail })} />
                <MaterialNumberInput label="scoreboard.ticker_font_size" value={font.size || 32} min={8} max={300} step={2} on:change={(e) => setTickerFont(ticker.id, { size: e.detail })} />
            </div>
            {#if label}
                <MaterialToggleSwitch label="scoreboard.ticker_label_box" title="scoreboard.ticker_label_box_tip" checked={labelVisible} on:change={(e) => setTickerLabelVisible(ticker.id, e.detail)} />
            {/if}
        {/if}
        <p class="tip"><T id="scoreboard.ticker_tip" /></p>
    </div>
</div>

<style>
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
</style>
