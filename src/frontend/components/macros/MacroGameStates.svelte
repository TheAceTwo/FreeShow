<script lang="ts">
    import { variables } from "../../stores"
    import { addGameStates, callTimeout, findRole, getSideTeamName, getTimeoutSide, hasGameStates, hideTimeout, isFinal, isFlagOn, setFinal, setFlag, setStateFade, DEFAULT_FADE_MS } from "../drawer/scoreboard/gameControl"
    import type { ScoreboardOverlay } from "../drawer/scoreboard/scoreboard"

    // Flag / Timeout / Final buttons (they fade in and out on the bug)
    export let scoreboard: ScoreboardOverlay

    $: hasStates = hasGameStates(scoreboard)
    $: hasFlag = !!findRole(scoreboard, "flag")
    $: hasTimeout = !!findRole(scoreboard, "timeout")
    $: hasFinal = !!scoreboard.scoreboard.finalState

    $: flagOn = isFlagOn(scoreboard, $variables)
    $: timeoutSide = getTimeoutSide(scoreboard, $variables)
    $: final = isFinal(scoreboard, $variables)
    $: homeName = teamName(scoreboard, "home", $variables)
    $: awayName = teamName(scoreboard, "away", $variables)
    function teamName(sb: ScoreboardOverlay, side: "home" | "away", _updater: any) {
        return getSideTeamName(sb, side).toUpperCase()
    }
    $: fadeMs = scoreboard.scoreboard.fadeMs ?? DEFAULT_FADE_MS

    // Shift+click calls the banner without using up one of the team's timeouts
    function timeout(e: MouseEvent, side: "home" | "away") {
        if (timeoutSide === side) hideTimeout(scoreboard.id)
        else callTimeout(scoreboard.id, side, !e.shiftKey)
    }
</script>

{#if hasStates}
    <div class="states">
        {#if hasFlag}
            <button class="flag" class:on={flagOn} on:click={() => setFlag(scoreboard.id)}>FLAG</button>
        {/if}
        {#if hasTimeout}
            <button class="timeout" class:on={timeoutSide === "home"} title="Shows TIMEOUT and takes one of their timeouts off (Shift+click: banner only). Click again to hide." on:click={(e) => timeout(e, "home")}>TIMEOUT {homeName}</button>
            <button class="timeout" class:on={timeoutSide === "away"} title="Shows TIMEOUT and takes one of their timeouts off (Shift+click: banner only). Click again to hide." on:click={(e) => timeout(e, "away")}>TIMEOUT {awayName}</button>
        {/if}
        {#if hasFinal}
            <button class="final" class:on={final} on:click={() => setFinal(scoreboard.id)}>FINAL</button>
        {/if}
        <div class="fade" title="How long the banners take to fade in and out">
            <span>Fade</span>
            <button on:click={() => setStateFade(scoreboard.id, fadeMs - 100)}>−</button>
            <span class="fadeValue">{(fadeMs / 1000).toFixed(1)}s</span>
            <button on:click={() => setStateFade(scoreboard.id, fadeMs + 100)}>+</button>
        </div>
    </div>
{:else}
    <button class="add" title="Adds a FLAG and TIMEOUT banner over the down & distance, and swaps the clock for FINAL when the quarter is Final" on:click={() => addGameStates(scoreboard.id)}>+ Add Flag / Timeout / Final</button>
{/if}

<style>
    .states {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
    }
    button {
        color: var(--text);
        background-color: var(--primary-darkest);
        border: 2px solid transparent;
        border-radius: 6px;
        font-weight: bold;
        font-family: inherit;
        cursor: pointer;
    }
    button:hover {
        filter: brightness(1.2);
    }
    .states > button {
        flex: 1 1 140px;
        min-height: 52px;
        font-size: 1.15em;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .flag.on {
        background-color: #ffd100;
        color: #000;
    }
    .timeout.on {
        background-color: #c8102e;
    }
    .final.on {
        background-color: var(--secondary);
        color: var(--secondary-text);
    }
    .fade {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 0.85em;
        opacity: 0.85;
    }
    .fade button {
        width: 32px;
        height: 30px;
        font-size: 1.2em;
        background-color: var(--primary-darker);
    }
    .fadeValue {
        min-width: 34px;
        text-align: center;
        font-variant-numeric: tabular-nums;
    }
    .add {
        align-self: flex-start;
        padding: 8px 14px;
        font-size: 0.95em;
        background-color: var(--primary-darker);
    }
</style>
