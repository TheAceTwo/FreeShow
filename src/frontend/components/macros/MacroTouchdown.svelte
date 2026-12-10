<script lang="ts">
    import { overlays, variables } from "../../stores"
    import { getSideTeamName } from "../drawer/scoreboard/gameControl"
    import type { ScoreboardOverlay } from "../drawer/scoreboard/scoreboard"
    import { clearTouchdown, getTouchdownDuration, getTouchdownEffect, setTouchdownDuration, touchdownActive, triggerTouchdown } from "../drawer/scoreboard/touchdown"

    // TOUCHDOWN buttons; while the effect is up they become one CLEAR button in the same spot
    export let scoreboard: ScoreboardOverlay

    $: effectId = getTouchdownEffect(scoreboard.id, $overlays)?.id || ""
    $: active = effectId ? $touchdownActive[effectId] : ""
    $: duration = getTouchdownDuration(scoreboard.id, $overlays)
    $: homeName = teamName(scoreboard, "home", $variables)
    $: awayName = teamName(scoreboard, "away", $variables)

    function teamName(sb: ScoreboardOverlay, side: "home" | "away", _updater: any) {
        return getSideTeamName(sb, side).toUpperCase()
    }
</script>

<div class="touchdown">
    {#if active}
        <!-- mousedown, so the clear starts the moment the button is pressed -->
        <button class="clear" title="Fades the touchdown out very fast" on:mousedown|preventDefault={() => clearTouchdown(scoreboard.id)}>CLEAR TOUCHDOWN</button>
    {:else}
        <button class="td" on:click={() => triggerTouchdown(scoreboard.id, "home")}>TOUCHDOWN {homeName}</button>
        <button class="td" on:click={() => triggerTouchdown(scoreboard.id, "away")}>TOUCHDOWN {awayName}</button>
    {/if}
    <div class="duration" title="How long the touchdown effect stays up before it fades out">
        <span>On screen</span>
        <button on:click={() => setTouchdownDuration(scoreboard.id, duration - 1)}>−</button>
        <span class="value">{duration}s</span>
        <button on:click={() => setTouchdownDuration(scoreboard.id, duration + 1)}>+</button>
    </div>
</div>

<style>
    .touchdown {
        display: flex;
        gap: 8px;
        align-items: stretch;
    }
    button {
        color: var(--text);
        font-family: inherit;
        font-weight: bold;
        border: 2px solid transparent;
        border-radius: 6px;
        cursor: pointer;
    }
    button:hover {
        filter: brightness(1.2);
    }
    .td,
    .clear {
        flex: 1;
        min-height: 60px;
        font-size: 1.25em;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .td {
        background-color: rgb(40 160 90 / 0.45);
    }
    .clear {
        /* both touchdown buttons' space, so the clear is right under the finger that pressed touchdown */
        flex: 2.05;
        font-size: 1.4em;
        letter-spacing: 1px;
        background-color: var(--red);
        animation: pulse 1s ease-in-out infinite;
    }
    @keyframes pulse {
        50% {
            filter: brightness(1.25);
        }
    }
    .duration {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 0 6px;
        font-size: 0.85em;
        opacity: 0.9;
        white-space: nowrap;
    }
    .duration button {
        width: 32px;
        height: 32px;
        font-size: 1.2em;
        background-color: var(--primary-darkest);
    }
    .value {
        min-width: 30px;
        text-align: center;
        font-variant-numeric: tabular-nums;
    }
</style>
