<script lang="ts">
    import { overlays, special } from "../../../stores"
    import MaterialColorInput from "../../inputs/MaterialColorInput.svelte"
    import MaterialNumberInput from "../../inputs/MaterialNumberInput.svelte"
    import MaterialTextInput from "../../inputs/MaterialTextInput.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import { getTickerFeed, getTickerSpeed, setTickerFeed, setTickerSpeed, type TickerFeed } from "../../drawer/scoreboard/ticker"

    // ticker (score crawl) settings shown in the overlay editor when its scrolling text is selected.
    // The crawl's font, size and color are the normal text settings below; this styles the parts the feed adds.
    export let overlayId: string

    const ACCENT = "#f2c230"

    $: overlay = $overlays[overlayId]
    $: feed = overlay ? getTickerFeed(overlay, $special) : null
    $: speed = overlay ? getTickerSpeed(overlay) || 120 : 120
    $: isScores = !!feed?.url

    function set(changes: Partial<TickerFeed>) {
        setTickerFeed(overlayId, changes)
    }

    function reset() {
        set({ finalBackground: undefined, finalColor: undefined, liveColor: undefined, loserOpacity: undefined, classBackground: undefined, classColor: undefined, sponsorBackground: undefined, sponsorColor: undefined, cardRadius: undefined, cardBold: undefined, accentColor: undefined })
    }
</script>

{#if feed}
    <div class="ticker">
        <h3>Ticker</h3>

        <MaterialNumberInput label="Scroll speed (px/s)" value={speed} min={10} max={1000} step={10} showSlider sliderValues={{ min: 10, max: 400, step: 10 }} on:change={(e) => setTickerSpeed(overlayId, e.detail)} />
        <MaterialTextInput label="Divider between games" value={feed.divider || " | "} on:change={(e) => set({ divider: e.detail })} />

        {#if isScores}
            <MaterialToggleSwitch label="FINAL styling" checked={!!feed.styleFinals} on:change={(e) => set({ styleFinals: e.detail })} />
            {#if feed.styleFinals}
                <MaterialColorInput label="FINAL badge" value={feed.finalBackground || feed.accentColor || ACCENT} allowGradients on:change={(e) => set({ finalBackground: e.detail })} />
                <MaterialColorInput label="FINAL badge text" value={feed.finalColor || "#000000"} on:change={(e) => set({ finalColor: e.detail })} />
                <MaterialColorInput label="Live game status (quarter/time)" value={feed.liveColor || feed.accentColor || ACCENT} on:change={(e) => set({ liveColor: e.detail })} />
                <MaterialNumberInput label="Losing team opacity (%)" value={Math.round((feed.loserOpacity ?? 0.6) * 100)} min={0} max={100} step={5} showSlider on:change={(e) => set({ loserOpacity: Number(e.detail) / 100 })} />
            {/if}

            <MaterialToggleSwitch label="Class sections (7A, 6A...)" checked={!!feed.segments} on:change={(e) => set({ segments: e.detail })} />
            {#if feed.segments}
                <MaterialColorInput label="Class card" value={feed.classBackground || feed.accentColor || ACCENT} allowGradients on:change={(e) => set({ classBackground: e.detail })} />
                <MaterialColorInput label="Class card text" value={feed.classColor || "#000000"} on:change={(e) => set({ classColor: e.detail })} />
            {/if}

            <MaterialTextInput label="Sponsor card text" placeholder="Empty = no sponsor card" value={feed.sponsor || ""} on:change={(e) => set({ sponsor: e.detail })} />
            {#if feed.sponsor}
                <MaterialColorInput label="Sponsor card" value={feed.sponsorBackground || "#ffffff"} allowGradients on:change={(e) => set({ sponsorBackground: e.detail })} />
                <MaterialColorInput label="Sponsor card text" value={feed.sponsorColor || "#000000"} on:change={(e) => set({ sponsorColor: e.detail })} />
            {/if}

            {#if feed.styleFinals || feed.segments || feed.sponsor}
                <MaterialNumberInput label="Card corner radius (px)" value={feed.cardRadius ?? 4} min={0} max={40} on:change={(e) => set({ cardRadius: Number(e.detail) })} />
                <MaterialToggleSwitch label="Bold cards" checked={feed.cardBold !== false} on:change={(e) => set({ cardBold: e.detail })} />
                <button class="reset" on:click={reset}>Reset ticker colors</button>
            {/if}
        {/if}
    </div>
{/if}

<style>
    .ticker {
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 10px;
        margin-bottom: 8px;
        border-bottom: 2px solid var(--primary-lighter);
    }
    h3 {
        font-size: 0.9em;
        text-transform: uppercase;
        opacity: 0.7;
        padding-bottom: 4px;
    }
    .reset {
        align-self: flex-start;
        margin-top: 4px;
        padding: 6px 12px;
        font-family: inherit;
        color: var(--text);
        background-color: var(--primary-darker);
        border: none;
        border-radius: 6px;
        cursor: pointer;
    }
    .reset:hover {
        background-color: var(--hover);
    }
</style>
