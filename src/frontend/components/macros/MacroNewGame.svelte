<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import { special } from "../../stores"
    import MaterialFilePicker from "../inputs/MaterialFilePicker.svelte"
    import type { Side } from "../drawer/scoreboard/gameControl"
    import { applyTeam, deleteTeam, getSavedTeams, getSideTeam, newGame, saveTeam, type SavedTeam } from "../drawer/scoreboard/gameSetup"
    import type { ScoreboardOverlay } from "../drawer/scoreboard/scoreboard"

    // set up the next game: pick/edit both teams, then reset scores, clock, quarter, down and timeouts
    export let scoreboard: ScoreboardOverlay

    const dispatch = createEventDispatcher()
    const imageFilter = { name: "Image", extensions: ["png", "webp", "jpg", "jpeg", "gif", "svg"] }
    const sides: ("home" | "away")[] = ["home", "away"]

    let drafts: { [key: string]: Omit<SavedTeam, "id"> } = {
        home: getSideTeam(scoreboard, "home"),
        away: getSideTeam(scoreboard, "away")
    }
    let savedNote = ""

    $: teams = getSavedTeams($special)

    function load(side: Side, teamId: string) {
        const team = teams.find((a) => a.id === teamId)
        if (!team) return
        drafts[side] = { name: team.name, rank: team.rank || "", record: team.record || "", logo: team.logo || drafts[side].logo }
    }

    function save(side: Side) {
        if (!saveTeam(drafts[side])) return
        savedNote = `Saved ${drafts[side].name}`
        setTimeout(() => (savedNote = ""), 2500)
    }

    function start() {
        newGame(scoreboard.id, { keepTeams: true })
        sides.forEach((side) => applyTeam(scoreboard.id, side, drafts[side]))
        dispatch("close")
    }

    function stop(e: KeyboardEvent) {
        // keep FreeShow shortcuts from firing while typing
        e.stopPropagation()
    }
</script>

<div class="setup">
    <div class="teams">
        {#each sides as side}
            <div class="team">
                <p class="title">{side === "home" ? "Home" : "Away"}</p>
                {#if teams.length}
                    <select value="" on:change={(e) => load(side, e.currentTarget.value)}>
                        <option value="" disabled>Load a saved team…</option>
                        {#each teams as team (team.id)}
                            <option value={team.id}>{team.name}{team.record ? ` (${team.record})` : ""}</option>
                        {/each}
                    </select>
                {/if}
                <label>Team <input type="text" bind:value={drafts[side].name} on:keydown={stop} /></label>
                <div class="row">
                    <label>Rank <input type="text" placeholder="#3" bind:value={drafts[side].rank} on:keydown={stop} /></label>
                    <label>Record <input type="text" placeholder="0-0" bind:value={drafts[side].record} on:keydown={stop} /></label>
                </div>
                <MaterialFilePicker label="Logo" value={drafts[side].logo || ""} filter={imageFilter} icon="image" on:change={(e) => (drafts[side].logo = e.detail)} />
                <button class="small" disabled={!drafts[side].name?.trim()} on:click={() => save(side)}>Save to teams list</button>
            </div>
        {/each}
    </div>

    {#if teams.length}
        <details>
            <summary>Saved teams ({teams.length})</summary>
            <div class="saved">
                {#each teams as team (team.id)}
                    <span class="chip">{team.name}<button title="Remove from the list" on:click={() => deleteTeam(team.id)}>×</button></span>
                {/each}
            </div>
        </details>
    {/if}

    <div class="actions">
        {#if savedNote}<span class="note">{savedNote}</span>{/if}
        <button class="small" on:click={() => dispatch("close")}>Cancel</button>
        <button class="start" title="Sets these teams and resets scores, clock, quarter, down, timeouts, possession and banners" on:click={start}>Start new game</button>
    </div>
</div>

<style>
    .setup {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 10px;
        border-radius: 8px;
        background-color: var(--primary-darkest);
        border: 2px solid var(--secondary);
    }
    .teams {
        display: flex;
        gap: 12px;
    }
    .team {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
    }
    .team + .team {
        padding-inline-start: 12px;
        border-inline-start: 2px solid var(--primary-lighter);
    }
    .title {
        font-weight: bold;
        text-transform: uppercase;
        color: var(--secondary);
    }
    .row {
        display: flex;
        gap: 6px;
    }
    label {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 0.8em;
        opacity: 0.85;
    }
    input,
    select {
        padding: 6px 8px;
        font-size: 1.15em;
        font-family: inherit;
        color: var(--text);
        background-color: var(--primary-darker);
        border: 2px solid transparent;
        border-radius: 6px;
        outline: none;
    }
    input:focus,
    select:focus {
        border-color: var(--secondary);
    }

    button {
        color: var(--text);
        font-family: inherit;
        font-weight: bold;
        border: none;
        border-radius: 6px;
        cursor: pointer;
        background-color: var(--primary-darker);
    }
    button:hover:not(:disabled) {
        filter: brightness(1.2);
    }
    button:disabled {
        opacity: 0.4;
        cursor: default;
    }
    button.small {
        padding: 8px 12px;
    }
    .actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
    }
    .note {
        margin-inline-end: auto;
        opacity: 0.8;
    }
    .start {
        padding: 12px 22px;
        font-size: 1.1em;
        background-color: rgb(40 160 90 / 0.6);
    }

    .saved {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        padding-top: 6px;
    }
    .chip {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 3px 4px 3px 10px;
        border-radius: 20px;
        background-color: var(--primary-darker);
    }
    .chip button {
        width: 22px;
        height: 22px;
        border-radius: 50%;
        background-color: transparent;
    }
    summary {
        cursor: pointer;
        opacity: 0.8;
    }
</style>
