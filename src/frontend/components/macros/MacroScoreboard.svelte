<script lang="ts">
    import { activeTimers, outputs, timers, variables } from "../../stores"
    import Icon from "../helpers/Icon.svelte"
    import T from "../helpers/T.svelte"
    import { changeNumber, getNumberValue, getTimerText, isScoreboardShowing, isTimerRunning, isToggleOn, setText, setToggle, timerAction, toggleScoreboard, type ScoreboardOverlay } from "../drawer/scoreboard/scoreboard"

    // live operator controls for one scoreboard (no setup/editing here)
    export let scoreboard: ScoreboardOverlay

    $: showing = isScoreboardShowing(scoreboard.id, $outputs)
    $: fields = scoreboard.scoreboard.fields
    $: reading = !!scoreboard.scoreboard.ocr?.enabled
</script>

<section class="card" class:showing id="macro_{scoreboard.id}">
    <header>
        <h2>{scoreboard.name}</h2>
        {#if reading}<span class="badge"><Icon id="camera" size={0.9} white /><T id="scoreboard.ocr_live" /></span>{/if}
        <button class="toggle" class:on={showing} on:click={() => toggleScoreboard(scoreboard.id)}>
            <Icon id={showing ? "hide" : "play"} size={1.3} white />
            <T id={showing ? "scoreboard.hide" : "scoreboard.show"} />
        </button>
    </header>

    <div class="fields">
        {#each fields as field (field.id)}
            <div class="field {field.type}">
                <p class="name">{field.name}</p>

                {#if field.type === "number"}
                    {@const buttons = field.buttons?.length ? field.buttons : [1]}
                    <div class="value">{getNumberValue(field, $variables)}</div>
                    <div class="buttons">
                        <button class="minus" on:click={() => changeNumber(scoreboard.id, field.id, -Math.abs(buttons[0]))}>−{Math.abs(buttons[0])}</button>
                        {#each buttons as amount}
                            <button class="plus" on:click={() => changeNumber(scoreboard.id, field.id, amount)}>{amount > 0 ? "+" : ""}{amount}</button>
                        {/each}
                    </div>
                {:else if field.type === "timer"}
                    {@const running = isTimerRunning(field, $activeTimers)}
                    <div class="value time">{getTimerText(field, $timers, $activeTimers)}</div>
                    <div class="buttons">
                        <button class={running ? "minus" : "plus"} on:click={() => timerAction(scoreboard.id, field.id, "toggle")}><Icon id={running ? "pause" : "play"} size={1.4} white /></button>
                        <button on:click={() => timerAction(scoreboard.id, field.id, "reset")}><Icon id="reset" size={1.4} white /></button>
                    </div>
                {:else if field.type === "toggle"}
                    {@const on = isToggleOn(field, $variables)}
                    <button class="big {on ? 'plus' : ''}" on:click={() => setToggle(scoreboard.id, field.id)}>
                        {on ? $variables[field.variableId || ""]?.text || "ON" : "OFF"}
                    </button>
                {:else}
                    {@const text = $variables[field.variableId || ""]?.text || ""}
                    {#if field.presets?.length}
                        <div class="presets">
                            {#each field.presets as preset}
                                <button class:active={preset === text} on:click={() => setText(scoreboard.id, field.id, preset)}>{preset || "—"}</button>
                            {/each}
                        </div>
                    {:else}
                        <div class="value text">{text || "—"}</div>
                    {/if}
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
        font-size: 1.4em;
    }
    .badge {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 3px 8px;
        font-size: 0.85em;
        border-radius: 20px;
        background-color: var(--secondary-opacity, rgb(255 255 255 / 0.1));
    }

    button {
        color: var(--text);
        background-color: var(--primary-darker);
        border: 2px solid transparent;
        border-radius: 6px;
        font-weight: bold;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        font-family: inherit;
    }
    button:hover {
        background-color: var(--hover);
    }
    button:active {
        transform: scale(0.97);
    }

    .toggle {
        min-width: 200px;
        min-height: 52px;
        padding: 0 18px;
        font-size: 1.15em;
        background-color: rgb(40 160 90 / 0.45);
    }
    .toggle.on {
        background-color: var(--red);
    }

    .fields {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
        gap: 8px;
    }
    .field {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 8px;
        border-radius: 8px;
        background-color: var(--primary-darkest);
    }
    .name {
        text-align: center;
        font-size: 0.85em;
        font-weight: 600;
        text-transform: uppercase;
        opacity: 0.75;
    }
    .value {
        text-align: center;
        font-size: 2.4em;
        font-weight: bold;
        font-variant-numeric: tabular-nums;
    }
    .value.text {
        font-size: 1.3em;
        padding: 6px 0;
    }

    .buttons {
        display: flex;
        gap: 5px;
    }
    .buttons button,
    button.big {
        flex: 1;
        min-height: 50px;
        font-size: 1.35em;
    }
    .presets {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
    }
    .presets button {
        flex: 1 1 auto;
        padding: 8px 6px;
        font-size: 0.95em;
    }
    .presets button.active {
        border-color: var(--secondary);
    }

    .plus {
        background-color: rgb(40 160 90 / 0.35);
    }
    .minus {
        background-color: rgb(200 50 60 / 0.35);
    }
</style>
