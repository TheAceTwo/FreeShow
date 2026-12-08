<script lang="ts">
    import { overlays } from "../../stores"

    // a graphic's name that turns into a text box when clicked (Enter/click away saves, Escape cancels)
    export let id: string
    export let name: string

    let editing = false
    let draft = ""

    function start() {
        draft = name
        editing = true
    }
    function commit() {
        if (!editing) return
        editing = false
        const value = draft.trim()
        if (!value || value === name) return
        // only the display name changes: the field values ({$...} tokens) keep working
        overlays.update((a) => {
            if (a[id]) a[id].name = value
            return a
        })
    }
    function keydown(e: KeyboardEvent) {
        e.stopPropagation()
        if (e.key === "Enter") commit()
        else if (e.key === "Escape") editing = false
    }
    function focus(node: HTMLInputElement) {
        node.focus()
        node.select()
    }
</script>

{#if editing}
    <input class="edit" bind:value={draft} use:focus on:keydown={keydown} on:blur={commit} on:click|stopPropagation on:mousedown|stopPropagation />
{:else}
    <button class="name" title="Click to rename" on:click|stopPropagation={start}>{name}</button>
{/if}

<style>
    .name,
    .edit {
        flex: 1;
        min-width: 0;
        font: inherit;
        color: inherit;
        text-align: start;
        border-radius: 5px;
    }
    .name {
        padding: 2px 4px;
        background: none;
        border: 2px solid transparent;
        cursor: text;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .name:hover {
        border-color: var(--primary-lighter);
    }
    .edit {
        padding: 2px 4px;
        background-color: var(--primary-darker);
        border: 2px solid var(--secondary);
        outline: none;
    }
</style>
