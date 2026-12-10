<script lang="ts">
    import { outputs, overlays, special } from "../../stores"
    import Icon from "../helpers/Icon.svelte"
    import T from "../helpers/T.svelte"
    import Center from "../system/Center.svelte"
    import { getScoreboards, isScoreboardShowing, toggleScoreboard } from "../drawer/scoreboard/scoreboard"
    import { getTickerFeed, getTickers, getTickerSpeed, setTickerFeed, setTickerSpeed } from "../drawer/scoreboard/ticker"
    import MacroScoreboard from "./MacroScoreboard.svelte"
    import MacroName from "./MacroName.svelte"

    // live game page: every scoreboard and ticker with its controls, no setup/editing
    $: scoreboards = getScoreboards($overlays)
    $: tickers = getTickers($overlays)

    const SPEED_PRESETS = [
        { label: "Slow", value: 70 },
        { label: "Normal", value: 120 },
        { label: "Fast", value: 200 }
    ]

    // click the speed to type it
    let editingSpeed = ""
    function speedKeydown(e: KeyboardEvent) {
        e.stopPropagation()
        if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur()
        else if (e.key === "Escape") editingSpeed = ""
    }
    function commitSpeed(tickerId: string, value: string) {
        if (editingSpeed !== tickerId) return
        editingSpeed = ""
        if (value.trim() !== "" && !isNaN(Number(value))) setTickerSpeed(tickerId, Number(value))
    }
    function focus(node: HTMLInputElement) {
        node.focus()
        node.select()
    }

    // sponsor text is saved when leaving the box (or pressing Enter)
    function sponsorKeydown(e: KeyboardEvent) {
        e.stopPropagation()
        if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur()
    }
</script>

<div class="macros">
    {#if scoreboards.length || tickers.length}
        {#each scoreboards as scoreboard (scoreboard.id)}
            <MacroScoreboard {scoreboard} />
        {/each}

        {#if tickers.length}
            <section class="card">
                <h2><T id="scoreboard.tickers" /></h2>
                <div class="tickers">
                    {#each tickers as ticker (ticker.id)}
                        {@const showing = isScoreboardShowing(ticker.id, $outputs)}
                        {@const feed = getTickerFeed(ticker, $special)}
                        <div class="ticker" class:showing>
                            <Icon id="scrolling" size={1.4} white />
                            <div class="info">
                                <p class="name"><MacroName id={ticker.id} name={ticker.name} /></p>
                                <p class="url">{feed?.url || "—"}</p>
                            </div>
                            <button class="toggle" class:on={showing} on:click={() => toggleScoreboard(ticker.id)}>
                                <Icon id={showing ? "hide" : "play"} size={1.3} white />
                                <T id={showing ? "scoreboard.hide" : "scoreboard.show"} />
                            </button>
                        </div>
                        {@const speed = getTickerSpeed(ticker) || 120}
                        <div class="speed" title="Scroll speed in pixels per second">
                            <span class="label">Speed</span>
                            <button on:click={() => setTickerSpeed(ticker.id, speed - 10)}>−</button>
                            {#if editingSpeed === ticker.id}
                                <input type="text" inputmode="numeric" value={speed} use:focus on:keydown={speedKeydown} on:blur={(e) => commitSpeed(ticker.id, e.currentTarget.value)} />
                            {:else}
                                <button class="speedValue" title="Click to type a speed" on:click={() => (editingSpeed = ticker.id)}>{speed} px/s</button>
                            {/if}
                            <button on:click={() => setTickerSpeed(ticker.id, speed + 10)}>+</button>
                            {#each SPEED_PRESETS as preset}
                                <button class="preset" class:on={speed === preset.value} on:click={() => setTickerSpeed(ticker.id, preset.value)}>{preset.label}</button>
                            {/each}
                        </div>
                        {#if feed?.url}
                            <div class="feedOptions">
                                <button class:on={feed.styleFinals} title="FINAL badge, winner bright and loser dimmed, live games show their quarter in color" on:click={() => setTickerFeed(ticker.id, { styleFinals: !feed?.styleFinals })}>FINAL styling</button>
                                <button class:on={feed.segments} title="Group the games by class with a header card (7A, 6A, 5A...)" on:click={() => setTickerFeed(ticker.id, { segments: !feed?.segments })}>Class sections</button>
                                <label class="sponsor" title="A sponsor card at the start of the crawl (leave empty for none)">
                                    Sponsor card
                                    <input type="text" placeholder="e.g. The Breda Pest Management Score Ticker" value={feed.sponsor || ""} on:keydown={sponsorKeydown} on:change={(e) => setTickerFeed(ticker.id, { sponsor: e.currentTarget.value })} />
                                </label>
                            </div>
                        {/if}
                    {/each}
                </div>
            </section>
        {/if}
    {:else}
        <Center faded>
            <Icon id="macros" size={3} white />
            <p style="margin-top: 10px;"><T id="scoreboard.macros_empty" /></p>
        </Center>
    {/if}
</div>

<style>
    .macros {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding: 14px;
        min-height: 100%;
    }

    .card {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px;
        border-radius: 10px;
        background-color: var(--primary);
        border: 2px solid var(--primary-lighter);
    }
    h2 {
        font-size: 1.4em;
    }

    .tickers {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .ticker {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 10px;
        border-radius: 8px;
        background-color: var(--primary-darkest);
        border: 2px solid transparent;
    }
    .ticker.showing {
        border-color: var(--red);
    }
    .info {
        flex: 1;
        overflow: hidden;
    }
    .name {
        font-weight: bold;
        font-size: 1.1em;
    }
    .url {
        font-size: 0.8em;
        opacity: 0.6;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .speed {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 0 10px;
    }
    .speed .label {
        font-size: 0.9em;
        opacity: 0.85;
        margin-inline-end: 4px;
    }
    .speed button,
    .speed input {
        height: 36px;
        min-width: 38px;
        padding: 0 10px;
        font-family: inherit;
        font-size: 1em;
        font-weight: bold;
        color: var(--text);
        background-color: var(--primary-darkest);
        border: 2px solid transparent;
        border-radius: 6px;
        cursor: pointer;
    }
    .speed button:hover {
        background-color: var(--hover);
    }
    .speed .speedValue,
    .speed input {
        width: 100px;
        text-align: center;
        font-variant-numeric: tabular-nums;
        cursor: text;
    }
    .speed input {
        border-color: var(--secondary);
        outline: none;
    }
    .speed .preset {
        font-weight: normal;
    }
    .speed .preset.on {
        border-color: var(--secondary);
    }

    .feedOptions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        padding: 0 10px 4px;
    }
    .feedOptions button {
        padding: 8px 14px;
        font-family: inherit;
        font-weight: bold;
        color: var(--text);
        background-color: var(--primary-darkest);
        border: 2px solid transparent;
        border-radius: 6px;
        cursor: pointer;
    }
    .feedOptions button.on {
        border-color: var(--secondary);
        background-color: var(--primary-darker);
    }
    .sponsor {
        flex: 1;
        min-width: 260px;
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 0.9em;
        opacity: 0.9;
    }
    .sponsor input {
        flex: 1;
        padding: 7px 10px;
        font-family: inherit;
        font-size: 1em;
        color: var(--text);
        background-color: var(--primary-darkest);
        border: 2px solid transparent;
        border-radius: 6px;
        outline: none;
    }
    .sponsor input:focus {
        border-color: var(--secondary);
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
</style>
