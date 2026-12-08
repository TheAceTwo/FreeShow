<script lang="ts">
    import { outputs, overlays } from "../../stores"
    import Icon from "../helpers/Icon.svelte"
    import T from "../helpers/T.svelte"
    import { getScoreboards, hideScoreboard, isScoreboardShowing, toggleScoreboard } from "../drawer/scoreboard/scoreboard"
    import { getTickers } from "../drawer/scoreboard/ticker"
    import MacroName from "./MacroName.svelte"

    // left panel: every graphic with a quick show/hide, plus hide all
    $: graphics = [...getScoreboards($overlays).map((a) => ({ ...a, icon: "game" })), ...getTickers($overlays).map((a) => ({ ...a, icon: "scrolling" }))]
    $: anyShowing = graphics.some((a) => isScoreboardShowing(a.id, $outputs))

    function jumpTo(id: string) {
        document.getElementById("macro_" + id)?.scrollIntoView({ behavior: "smooth", block: "start" })
    }

    function hideAll() {
        graphics.forEach((a) => hideScoreboard(a.id))
    }
</script>

<div class="list">
    <p class="title"><T id="menu.macros" /></p>

    {#each graphics as graphic (graphic.id)}
        {@const showing = isScoreboardShowing(graphic.id, $outputs)}
        <div class="row" class:showing>
            <div class="name">
                <button class="jump" title="Go to its controls" on:click={() => jumpTo(graphic.id)}>
                    <Icon id={graphic.icon} white />
                </button>
                <MacroName id={graphic.id} name={graphic.name} />
            </div>
            <button class="toggle" class:on={showing} title={showing ? "Hide" : "Show"} on:click={() => toggleScoreboard(graphic.id)}>
                <Icon id={showing ? "hide" : "play"} white />
            </button>
        </div>
    {/each}

    <button class="hideAll" disabled={!anyShowing} on:click={hideAll}>
        <Icon id="hide" white />
        <T id="scoreboard.hide_all" />
    </button>
</div>

<style>
    .list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px;
        height: 100%;
        overflow-y: auto;
    }
    .title {
        font-weight: bold;
        opacity: 0.7;
        text-transform: uppercase;
        font-size: 0.85em;
        padding: 4px 2px;
    }

    .row {
        display: flex;
        gap: 4px;
        border-radius: 6px;
        border: 2px solid transparent;
    }
    .row.showing {
        border-color: var(--red);
    }

    button {
        color: var(--text);
        background-color: var(--primary-darker);
        border: none;
        border-radius: 5px;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 8px;
        font-family: inherit;
        font-size: 1em;
    }
    button:hover:not(:disabled) {
        background-color: var(--hover);
    }
    button:disabled {
        opacity: 0.4;
        cursor: default;
    }

    .name {
        flex: 1;
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 6px;
        min-width: 0;
        border-radius: 5px;
        background-color: var(--primary-darker);
    }
    .jump {
        padding: 4px;
        background: none;
    }
    .toggle {
        width: 48px;
        justify-content: center;
        background-color: rgb(40 160 90 / 0.45);
    }
    .toggle.on {
        background-color: var(--red);
    }

    .hideAll {
        margin-top: auto;
        justify-content: center;
        padding: 12px;
        font-weight: bold;
    }
</style>
