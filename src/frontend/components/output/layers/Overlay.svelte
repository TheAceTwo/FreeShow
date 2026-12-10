<script lang="ts">
    import { onDestroy } from "svelte"
    import type { Item, Transition } from "../../../../types/Show"
    import { variables } from "../../../stores"
    import { _getVariableValue, shouldItemBeShown } from "../../edit/scripts/itemHelpers"
    import { clone } from "../../helpers/array"
    import Textbox from "../../slide/Textbox.svelte"
    import SlideItemTransition from "../transitions/SlideItemTransition.svelte"

    export let outputId: string
    export let isClearing = false

    export let id: string = ""
    export let overlay: { items: Item[]; [key: string]: any }
    export let mirror = false
    export let preview = false
    export let transition: Transition
    export let styleIdOverride = ""

    $: transitionEnabled = !!((transition.type !== "none" && transition.duration) || transition.in || transition.out)

    let currentItems: Item[] = []
    let show = false

    $: if (overlay?.items !== undefined && JSON.stringify(overlay.items) !== JSON.stringify(currentItems)) updateItems()

    // WIP similar to SlideContent.svelte
    let timeout: NodeJS.Timeout | null = null
    function updateItems() {
        show = false

        // wait for previous items to start fading out (svelte will keep them until the transition is done!)
        if (timeout) clearTimeout(timeout)
        timeout = setTimeout(() => {
            currentItems = clone(overlay.items || [])
            show = true
        })
    }

    const showItemRef = { outputId, type: "default" }
    let conditionsUpdater = 0
    let isMic = false
    $: isMic = JSON.stringify(currentItems.map((a) => a?.conditions) || "").includes('"element":"volume"')

    let updaterInterval: NodeJS.Timeout
    $: {
        clearInterval(updaterInterval)
        updaterInterval = setInterval(
            () => {
                if (isClearing || !Array.isArray(currentItems)) return
                if (currentItems.find((a) => a?.conditions)) conditionsUpdater++
            },
            isMic ? 100 : 300
        )
    }
    onDestroy(() => clearInterval(updaterInterval))

    // fading items react to variable changes right away (not on the next condition poll)
    let variablesTick = 0
    $: if ($variables) variablesTick++
    // the fade time can be a number, or a variable id (so a quick "clear" can fade faster than the normal end)
    function getFadeMs(value: any, _updater: any) {
        if (typeof value === "string") return Number(_getVariableValue(value)) || 0
        return Number(value) || 0
    }
</script>

{#key show}
    {#each currentItems as item}
        {#if show && item?.conditions && item.actions?.conditionFade !== undefined}
            <!-- scoreboard game states (Flag/Timeout/Final): fade in/out when the condition changes instead of popping -->
            {@const visible = shouldItemBeShown(item, (item.type || "text") === "text" ? [] : currentItems, showItemRef, `${conditionsUpdater}_${variablesTick}`)}
            <div class="conditionFade" style="opacity: {visible ? 1 : 0};transition: opacity {getFadeMs(item.actions.conditionFade, variablesTick)}ms ease-in-out;">
                <!-- (passes a copy: the textbox writes its fitted font size to the item, which would re-trigger updateItems) -->
                <SlideItemTransition transitionEnabled={false} {isClearing} {preview} globalTransition={transition} {item} let:customItem>
                    <Textbox item={customItem} ref={{ type: "overlay", id }} {mirror} {preview} {outputId} {styleIdOverride} updateDynamicValues={!isClearing} />
                </SlideItemTransition>
            </div>
        {:else if show && shouldItemBeShown(item, (item.type || "text") === "text" ? [] : currentItems, showItemRef, conditionsUpdater)}
            {@const itemTransitionEnabled = (!mirror || preview) && transitionEnabled}

            <SlideItemTransition transitionEnabled={itemTransitionEnabled} {isClearing} {preview} globalTransition={transition} {item} let:customItem>
                <Textbox item={customItem} ref={{ type: "overlay", id }} {mirror} {preview} {outputId} {styleIdOverride} updateDynamicValues={!isClearing} />
            </SlideItemTransition>
        {/if}
    {/each}
{/key}

<style>
    /* touchdown effect animations (used in the items' style: "animation: fs-td-slam ...") */
    @keyframes -global-fs-td-flash {
        0% { opacity: 0.9; }
        100% { opacity: 0; }
    }
    @keyframes -global-fs-td-band {
        0% { transform: scaleY(0) scaleX(0.6); opacity: 0; }
        60% { transform: scaleY(1.08) scaleX(1); opacity: 1; }
        100% { transform: scaleY(1) scaleX(1); opacity: 1; }
    }
    @keyframes -global-fs-td-sweep {
        0% { transform: translateX(-110%); }
        100% { transform: translateX(0); }
    }
    @keyframes -global-fs-td-sweep-back {
        0% { transform: translateX(110%); }
        100% { transform: translateX(0); }
    }
    @keyframes -global-fs-td-slam {
        0% { transform: scale(2.6); opacity: 0; filter: blur(12px); }
        55% { transform: scale(0.94); opacity: 1; filter: blur(0); }
        75% { transform: scale(1.04); }
        100% { transform: scale(1); opacity: 1; filter: blur(0); }
    }
    @keyframes -global-fs-td-pulse {
        0%, 100% { transform: scale(1); }
        50% { transform: scale(1.035); }
    }
    @keyframes -global-fs-td-rise {
        0% { transform: translateY(40px); opacity: 0; }
        100% { transform: translateY(0); opacity: 1; }
    }

    .conditionFade {
        position: absolute;
        inset: 0;
        pointer-events: none;
    }
</style>
