<script lang="ts">
    import type { ScoreboardField } from "../../../types/Show"
    import { activeTimers, timers, variables } from "../../stores"
    import Icon from "../helpers/Icon.svelte"
    import { changeNumber, getNumberValue, getTimerText, isTimerRunning, isToggleOn, setNumber, setText, setToggle, timerAction } from "../drawer/scoreboard/scoreboard"
    import { adjustClock, parseClockText, setClock } from "../drawer/scoreboard/gameControl"

    // the live control for one scoreboard field
    export let scoreboardId: string
    export let field: ScoreboardField

    // click a value to type it directly (Enter/click away saves, Escape cancels)
    let editing = false
    let draft = ""

    function startEdit(value: string | number) {
        draft = String(value)
        editing = true
    }
    function commit() {
        if (!editing) return
        editing = false
        if (field.type === "number") {
            const value = draft.trim()
            if (value !== "" && !isNaN(Number(value))) setNumber(scoreboardId, field.id, Number(value))
        } else if (field.type === "timer") {
            const seconds = parseClockText(draft)
            if (seconds !== null) setClock(scoreboardId, field.id, seconds)
        } else setText(scoreboardId, field.id, draft)
    }
    function keydown(e: KeyboardEvent) {
        // keep FreeShow shortcuts (arrows, space, etc.) from firing while typing
        e.stopPropagation()
        if (e.key === "Enter") commit()
        else if (e.key === "Escape") editing = false
    }
    function focus(node: HTMLInputElement) {
        node.focus()
        node.select()
    }
</script>

{#if field.type === "number"}
    {@const buttons = field.buttons?.length ? field.buttons : [1]}
    {#if editing}
        <input class="value edit" type="text" inputmode="numeric" bind:value={draft} use:focus on:keydown={keydown} on:blur={commit} />
    {:else}
        {@const value = getNumberValue(field, $variables)}
        <button class="value clickable" title="Click to type a value" on:click={() => startEdit(value)}>{value}</button>
    {/if}
    <div class="buttons">
        <button class="minus" on:click={() => changeNumber(scoreboardId, field.id, -Math.abs(buttons[0]))}>−{Math.abs(buttons[0])}</button>
        {#each buttons as amount}
            <button class="plus" on:click={() => changeNumber(scoreboardId, field.id, amount)}>{amount > 0 ? "+" : ""}{amount}</button>
        {/each}
    </div>
{:else if field.type === "timer"}
    {@const running = isTimerRunning(field, $activeTimers)}
    {@const time = getTimerText(field, $timers, $activeTimers)}
    {#if editing}
        <input class="value time edit" type="text" placeholder="m:ss" bind:value={draft} use:focus on:keydown={keydown} on:blur={commit} />
    {:else}
        <button class="value time clickable" title="Click to type the time (e.g. 8:30)" on:click={() => startEdit(time)}>{time}</button>
    {/if}
    <div class="buttons">
        <button class="nudge" title="Clock back 1 second" on:click={() => adjustClock(scoreboardId, field.id, -1)}>−1s</button>
        <button class={running ? "minus" : "plus"} on:click={() => timerAction(scoreboardId, field.id, "toggle")}><Icon id={running ? "pause" : "play"} size={1.4} white /></button>
        <button class="nudge" title="Clock forward 1 second" on:click={() => adjustClock(scoreboardId, field.id, 1)}>+1s</button>
        <button title="Reset the clock" on:click={() => timerAction(scoreboardId, field.id, "reset")}><Icon id="reset" size={1.4} white /></button>
    </div>
{:else if field.type === "toggle"}
    {@const on = isToggleOn(field, $variables)}
    <button class="big {on ? 'plus' : ''}" on:click={() => setToggle(scoreboardId, field.id)}>
        {on ? $variables[field.variableId || ""]?.text || "ON" : "OFF"}
    </button>
{:else}
    {@const text = $variables[field.variableId || ""]?.text || ""}
    {#if field.presets?.length}
        <div class="presets">
            {#each field.presets as preset}
                <button class:active={preset === text} on:click={() => setText(scoreboardId, field.id, preset)}>{preset || "—"}</button>
            {/each}
        </div>
    {:else if editing}
        <input class="value text edit" type="text" bind:value={draft} use:focus on:keydown={keydown} on:blur={commit} />
    {:else}
        <button class="value text clickable" title="Click to type a value" on:click={() => startEdit(text)}>{text || "—"}</button>
    {/if}
{/if}

<style>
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

    .value {
        text-align: center;
        font-size: 2.4em;
        font-weight: bold;
        font-variant-numeric: tabular-nums;
    }
    .value.time {
        font-size: 3em;
    }
    .value.text {
        font-size: 1.3em;
        padding: 6px 0;
    }

    /* clickable values look like plain numbers until hovered */
    button.value {
        width: 100%;
        background-color: transparent;
        cursor: text;
    }
    button.value:hover {
        background-color: var(--hover);
        border-color: var(--primary-lighter);
    }
    button.value:active {
        transform: none;
    }
    input.edit {
        width: 100%;
        min-width: 0;
        color: var(--text);
        font-family: inherit;
        background-color: var(--primary-darker);
        border: 2px solid var(--secondary);
        border-radius: 6px;
        outline: none;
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

    .buttons button.nudge {
        flex: 0.7;
        font-size: 1.05em;
    }

    .plus {
        background-color: rgb(40 160 90 / 0.35);
    }
    .minus {
        background-color: rgb(200 50 60 / 0.35);
    }
</style>
