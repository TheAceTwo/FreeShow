<script lang="ts">
    import { outputs, overlays, special } from "../../stores"
    import Icon from "../helpers/Icon.svelte"
    import T from "../helpers/T.svelte"
    import Center from "../system/Center.svelte"
    import { getScoreboards, isScoreboardShowing, toggleScoreboard } from "../drawer/scoreboard/scoreboard"
    import { getTickerFeed, getTickers } from "../drawer/scoreboard/ticker"
    import MacroScoreboard from "./MacroScoreboard.svelte"

    // live game page: every scoreboard and ticker with its controls, no setup/editing
    $: scoreboards = getScoreboards($overlays)
    $: tickers = getTickers($overlays)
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
                                <p class="name">{ticker.name}</p>
                                <p class="url">{feed?.url || "—"}</p>
                            </div>
                            <button class="toggle" class:on={showing} on:click={() => toggleScoreboard(ticker.id)}>
                                <Icon id={showing ? "hide" : "play"} size={1.3} white />
                                <T id={showing ? "scoreboard.hide" : "scoreboard.show"} />
                            </button>
                        </div>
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
