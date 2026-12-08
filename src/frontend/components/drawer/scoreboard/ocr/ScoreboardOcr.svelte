<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { uid } from "uid"
    import type { ScoreboardFieldType, ScoreboardOcrFormat, ScoreboardOcrProfile, ScoreboardOcrRegion } from "../../../../../types/Show"
    import { cameraManager, type CameraData } from "../../../../media/cameraManager"
    import { translateText } from "../../../../utils/language"
    import T from "../../../helpers/T.svelte"
    import MaterialButton from "../../../inputs/MaterialButton.svelte"
    import MaterialDropdown from "../../../inputs/MaterialDropdown.svelte"
    import MaterialNumberInput from "../../../inputs/MaterialNumberInput.svelte"
    import MaterialTextInput from "../../../inputs/MaterialTextInput.svelte"
    import MaterialToggleSwitch from "../../../inputs/MaterialToggleSwitch.svelte"
    import { updateOcrConfig, type ScoreboardOverlay } from "../scoreboard"
    import { getActiveProfile, ocrStatus, readRegion, type OcrReading } from "./ocrReader"

    export let scoreboard: ScoreboardOverlay

    $: overlayId = scoreboard.id
    $: config = scoreboard.scoreboard.ocr
    $: profile = getActiveProfile(config)
    $: regions = profile?.regions || []
    $: fields = scoreboard.scoreboard.fields
    $: status = $ocrStatus[overlayId]

    // CAMERAS

    let cameras: CameraData[] = []
    onMount(async () => {
        cameras = await cameraManager.getCamerasList()
        if (!config) updateOcrConfig(overlayId, () => {}) // create the default venue
    })
    $: cameraOptions = cameras.map((a) => ({ label: a.name, value: a.id }))

    let video: HTMLVideoElement
    let attachedVideo: HTMLVideoElement | null = null
    let attachedId = ""
    let videoWidth = 16
    let videoHeight = 9
    $: cameraId = profile?.cameraId || ""
    $: attach(video, cameraId)
    async function attach(element: HTMLVideoElement | null, id: string) {
        if (element === attachedVideo && id === attachedId) return
        if (attachedId) cameraManager.detachCamera(attachedVideo, attachedId)
        attachedVideo = element
        attachedId = element ? id : ""
        if (element && id) await cameraManager.attachCamera(element, id)
    }
    onDestroy(() => {
        if (attachedId) cameraManager.detachCamera(attachedVideo, attachedId)
    })

    // VENUES

    $: profileOptions = (config?.profiles || []).map((a) => ({ label: a.name, value: a.id }))

    function update(updater: Parameters<typeof updateOcrConfig>[1]) {
        updateOcrConfig(overlayId, updater)
    }
    function updateProfile(updater: (regions: ScoreboardOcrRegion[], profile: ScoreboardOcrProfile) => void) {
        update((c) => {
            const current = getActiveProfile(c)
            if (current) updater(current.regions, current)
        })
    }
    function updateRegion(regionId: string, changes: Partial<ScoreboardOcrRegion>) {
        updateProfile((list) => {
            const region = list.find((a) => a.id === regionId)
            if (region) Object.assign(region, changes)
        })
    }

    function newVenue() {
        const id = uid()
        update((c) => {
            // copy the current boxes as a starting point, venues are often laid out the same way
            const current = getActiveProfile(c)
            c.profiles.push({ id, name: translateText("scoreboard.ocr_new_venue"), cameraId: current?.cameraId, regions: JSON.parse(JSON.stringify(current?.regions || [])) })
            c.activeProfile = id
        })
    }
    function deleteVenue() {
        if (!profile || (config?.profiles.length || 0) < 2) return
        if (!confirm(translateText("scoreboard.ocr_delete_venue").replace("{}", profile.name))) return
        const id = profile.id
        update((c) => {
            c.profiles = c.profiles.filter((a) => a.id !== id)
            c.activeProfile = c.profiles[0].id
        })
    }

    // REGIONS

    const FORMATS: { [key in ScoreboardFieldType]: ScoreboardOcrFormat } = { number: "number", timer: "clock", text: "text", toggle: "light" }
    $: formatOptions = [
        { label: translateText("scoreboard.ocr_format_number"), value: "number" },
        { label: translateText("scoreboard.ocr_format_clock"), value: "clock" },
        { label: translateText("scoreboard.ocr_format_text"), value: "text" },
        { label: translateText("scoreboard.ocr_format_light"), value: "light" }
    ]
    $: fieldOptions = fields.map((a) => ({ label: a.name, value: a.id }))
    const fieldName = (id: string) => fields.find((a) => a.id === id)?.name || "?"

    let selectedId = ""
    let drawing: { x0: number; y0: number; x1: number; y1: number } | null = null
    let frame: HTMLDivElement

    function position(e: MouseEvent) {
        const rect = frame.getBoundingClientRect()
        return { x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) }
    }
    function mousedown(e: MouseEvent) {
        if (e.button !== 0 || (e.target as HTMLElement).closest(".region")) return
        const { x, y } = position(e)
        drawing = { x0: x, y0: y, x1: x, y1: y }
    }
    function mousemove(e: MouseEvent) {
        if (!drawing) return
        const { x, y } = position(e)
        drawing = { ...drawing, x1: x, y1: y }
    }
    function mouseup() {
        if (!drawing) return
        const box = { x: Math.min(drawing.x0, drawing.x1), y: Math.min(drawing.y0, drawing.y1), width: Math.abs(drawing.x1 - drawing.x0), height: Math.abs(drawing.y1 - drawing.y0) }
        drawing = null
        if (box.width < 0.01 || box.height < 0.01) return

        // link the box to the first field that does not have one yet
        const used = regions.map((a) => a.fieldId)
        const field = fields.find((a) => !used.includes(a.id)) || fields[0]
        const id = uid()
        updateProfile((list) => list.push({ id, fieldId: field?.id || "", format: FORMATS[field?.type || "number"], ...box }))
        selectedId = id
    }

    function removeRegion(regionId: string) {
        updateProfile((list) => list.splice(list.findIndex((a) => a.id === regionId), 1))
    }

    function changeField(region: ScoreboardOcrRegion, fieldId: string) {
        const field = fields.find((a) => a.id === fieldId)
        updateRegion(region.id, { fieldId, format: FORMATS[field?.type || "number"] })
    }

    // PREVIEW READINGS (also when the reader is off, so boxes can be tested while setting up)

    let preview: { [regionId: string]: OcrReading } = {}
    const previewTimer = setInterval(() => {
        if (config?.enabled || !video?.videoWidth) return
        const result: typeof preview = {}
        regions.forEach((region) => (result[region.id] = readRegion(video, region)))
        preview = result
    }, 300)
    onDestroy(() => clearInterval(previewTimer))

    $: readings = config?.enabled ? status?.readings || {} : preview

    function readingText(reading: OcrReading | undefined) {
        if (!reading) return "—"
        if (reading.value === null) return `${reading.text || "?"} ✗`
        if (typeof reading.value === "boolean") return `${reading.value ? "ON" : "OFF"} (${reading.text})`
        return reading.text
    }
</script>

<div class="ocr">
    <div class="row">
        <MaterialToggleSwitch label="scoreboard.ocr_enable" checked={!!config?.enabled} on:change={(e) => update((c) => (c.enabled = e.detail))} />
        {#if config?.enabled}
            <span class="status" class:error={status?.error}>
                {status?.error ? (status.error === "no_camera" ? translateText("scoreboard.ocr_no_camera") : status.error) : translateText("scoreboard.ocr_live")}
            </span>
        {/if}
    </div>

    <div class="row">
        <MaterialDropdown label="scoreboard.ocr_venue" value={profile?.id || ""} options={profileOptions} on:change={(e) => update((c) => (c.activeProfile = e.detail))} />
        <MaterialTextInput label="inputs.name" value={profile?.name || ""} on:change={(e) => updateProfile((_list, p) => (p.name = e.detail))} />
        <MaterialButton icon="add" title="scoreboard.ocr_new_venue_tip" on:click={newVenue} />
        <MaterialButton icon="delete" title="scoreboard.ocr_delete_venue_tip" red disabled={(config?.profiles.length || 0) < 2} on:click={deleteVenue} />
    </div>

    <MaterialDropdown label="scoreboard.ocr_camera" value={cameraId} options={cameraOptions} on:change={(e) => updateProfile((_list, p) => (p.cameraId = e.detail))} />

    {#if cameraId}
        <!-- svelte-ignore a11y-no-static-element-interactions -->
        <div class="frame" bind:this={frame} style="aspect-ratio: {videoWidth} / {videoHeight};" on:mousedown={mousedown} on:mousemove={mousemove} on:mouseup={mouseup} on:mouseleave={mouseup}>
            <!-- svelte-ignore a11y-media-has-caption -->
            <video bind:this={video} bind:videoWidth bind:videoHeight muted playsinline />

            {#each regions as region (region.id)}
                {@const reading = readings[region.id]}
                <!-- svelte-ignore a11y-click-events-have-key-events -->
                <div
                    class="region"
                    class:selected={region.id === selectedId}
                    class:failed={reading && reading.value === null}
                    style="left: {region.x * 100}%; top: {region.y * 100}%; width: {region.width * 100}%; height: {region.height * 100}%;"
                    on:click={() => (selectedId = region.id)}
                >
                    <span class="label">{fieldName(region.fieldId)}: {readingText(reading)}</span>
                </div>
            {/each}

            {#if drawing}
                <div class="region drawing" style="left: {Math.min(drawing.x0, drawing.x1) * 100}%; top: {Math.min(drawing.y0, drawing.y1) * 100}%; width: {Math.abs(drawing.x1 - drawing.x0) * 100}%; height: {Math.abs(drawing.y1 - drawing.y0) * 100}%;" />
            {/if}
        </div>
        <p class="tip"><T id="scoreboard.ocr_draw_tip" /></p>
    {/if}

    {#each regions as region (region.id)}
        {@const reading = readings[region.id]}
        <!-- svelte-ignore a11y-click-events-have-key-events -->
        <!-- svelte-ignore a11y-no-static-element-interactions -->
        <div class="regionRow" class:selected={region.id === selectedId} on:click={() => (selectedId = region.id)}>
            <MaterialDropdown label="scoreboard.ocr_field" value={region.fieldId} options={fieldOptions} on:change={(e) => changeField(region, e.detail)} />
            <MaterialDropdown label="scoreboard.ocr_format" value={region.format} options={formatOptions} on:change={(e) => updateRegion(region.id, { format: e.detail })} />
            <MaterialToggleSwitch label="scoreboard.ocr_invert" title="scoreboard.ocr_invert_tip" checked={!!region.invert} on:change={(e) => updateRegion(region.id, { invert: e.detail })} />
            <div data-title={translateText("scoreboard.ocr_threshold_tip")}>
                <MaterialNumberInput label="scoreboard.ocr_threshold" value={region.threshold || 0} min={0} max={254} on:change={(e) => updateRegion(region.id, { threshold: e.detail })} />
            </div>
            <span class="reading" class:failed={reading && reading.value === null}>{readingText(reading)}</span>
            <MaterialButton icon="delete" title="actions.delete" red on:click={() => removeRegion(region.id)} />
        </div>
    {/each}

    <div class="row">
        <MaterialNumberInput label="scoreboard.ocr_interval" value={config?.interval || 250} min={50} max={5000} step={50} on:change={(e) => update((c) => (c.interval = e.detail))} />
        <div style="flex: 1;" data-title={translateText("scoreboard.ocr_confirm_tip")}>
            <MaterialNumberInput label="scoreboard.ocr_confirm" value={config?.confirmReads || 2} min={1} max={20} on:change={(e) => update((c) => (c.confirmReads = e.detail))} />
        </div>
    </div>
    <p class="tip"><T id="scoreboard.ocr_tip" /></p>
</div>

<style>
    .ocr {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px;
        background-color: var(--primary-darkest);
        border-radius: 6px;
    }
    .row {
        display: flex;
        gap: 6px;
        align-items: center;
    }

    .status {
        font-size: 0.9em;
        color: var(--secondary);
        white-space: nowrap;
    }
    .status.error {
        color: var(--red);
    }

    .frame {
        position: relative;
        width: 100%;
        max-width: 900px;
        background-color: black;
        cursor: crosshair;
        user-select: none;
        overflow: hidden;
    }
    video {
        width: 100%;
        height: 100%;
        display: block;
        pointer-events: none;
    }

    .region {
        position: absolute;
        border: 2px solid var(--secondary);
        background-color: rgb(255 255 255 / 0.05);
        cursor: pointer;
    }
    .region.selected {
        border-color: white;
        box-shadow: 0 0 0 2px var(--secondary);
    }
    .region.failed {
        border-color: var(--red);
    }
    .region.drawing {
        border-style: dashed;
        pointer-events: none;
    }
    .label {
        position: absolute;
        bottom: 100%;
        left: -2px;
        padding: 1px 5px;
        font-size: 0.75em;
        white-space: nowrap;
        background-color: rgb(0 0 0 / 0.75);
        color: white;
    }

    .regionRow {
        display: flex;
        gap: 6px;
        align-items: center;
        padding: 4px;
        border-radius: 5px;
        border: 2px solid transparent;
    }
    .regionRow.selected {
        border-color: var(--secondary);
    }
    .reading {
        min-width: 90px;
        font-size: 1.3em;
        font-variant-numeric: tabular-nums;
        text-align: center;
    }
    .reading.failed {
        color: var(--red);
    }

    .tip {
        font-size: 0.8em;
        opacity: 0.6;
    }
</style>
