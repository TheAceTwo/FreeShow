// Output API: lets external tools (e.g. the FreeShow MCP connector for Claude) see and change
// the output windows (which screen, size/position, enabled, NDI/transparent...), output styles
// (resolution, layers, background) and add outputs. Mirrors what Settings > Outputs/Styles do.

import { get } from "svelte/store"
import { uid } from "uid"
import { OUTPUT } from "../../../types/Channels"
import { Main } from "../../../types/IPC/Main"
import type { Output } from "../../../types/Output"
import { AudioAnalyser } from "../../audio/audioAnalyser"
import { requestMain } from "../../IPC/main"
import { ndiData, omtData, os, outputs, stageShows, styles } from "../../stores"
import { send } from "../../utils/request"
import { clone } from "../helpers/array"
import { addOutput, checkFFmpeg, getOutputResolution, toggleOutputs } from "../helpers/output"
import { changeSingleOutputStyle } from "../helpers/showActions"

type Result = { ok: boolean; error?: string; [key: string]: any }
const fail = (error: string): Result => ({ ok: false, error })

// settings that can be changed with output_update (complex/secret ones like RTMP keys are left to the app)
const OUTPUT_KEYS = ["name", "color", "enabled", "alwaysOnTop", "transparent", "invisible", "taskbar", "hideFromPreview", "boundsLocked", "style", "stageOutput", "cropping", "blending", "forcedResolution", "ndi", "ndiData", "omt", "omtData", "blackmagic", "blackmagicData", "webrtc"]
// window options fixed when the window is created, so the window is recreated
const RECREATE_KEYS = ["transparent", "invisible", "ndi", "omt", "webrtc", "rtmp", "blackmagic"]

const STYLE_KEYS = ["name", "layers", "background", "backgroundImage", "clearStyleBackgroundOnText", "fit", "fitPosition", "blurAmount", "blurOpacity", "volume", "resolution", "aspectRatio", "cropping", "lines", "showAsFaded", "lineOpacity", "template", "templateScripture", "transition"]

async function getDisplays() {
    const displays = ((await requestMain(Main.GET_DISPLAYS)) || []) as any[]
    return displays.map((a, index) => ({ id: String(a.id), name: a.label || `Screen ${index + 1}`, internal: !!a.internal, bounds: a.bounds, scaleFactor: a.scaleFactor }))
}

function describeOutput(id: string, output: Output) {
    return {
        id,
        name: output.name,
        enabled: output.enabled,
        screen: output.screen,
        bounds: output.bounds,
        boundsLocked: !!output.boundsLocked,
        resolution: getOutputResolution(id),
        style: output.style || "",
        styleName: output.style ? get(styles)[output.style]?.name || "" : "",
        alwaysOnTop: output.alwaysOnTop !== false,
        transparent: !!output.transparent,
        invisible: !!output.invisible,
        hideFromPreview: !!output.hideFromPreview,
        stageOutput: output.stageOutput || "",
        cropping: output.cropping || null,
        blending: output.blending || null,
        forcedResolution: output.forcedResolution || null,
        ndi: !!output.ndi,
        ndiData: output.ndiData || null,
        omt: !!output.omt,
        blackmagic: !!output.blackmagic,
        webrtc: !!output.webrtc,
        rtmp: !!output.rtmp,
        color: output.color,
        live: { overlays: output.out?.overlays || [], slide: !!output.out?.slide, background: !!output.out?.background }
    }
}

/** everything about the outputs, the physical screens they can go on, and the output styles */
export async function outputList(): Promise<Result> {
    const all = get(outputs)
    return {
        ok: true,
        outputs: Object.entries(all).map(([id, output]) => describeOutput(id, output)),
        screens: await getDisplays(),
        styles: Object.entries(get(styles)).map(([id, style]) => ({ id, ...clone(style) })),
        editableOutputSettings: OUTPUT_KEYS,
        editableStyleSettings: STYLE_KEYS
    }
}

/** change one output setting the same way Settings > Outputs does (including recreating the window when needed) */
async function setOutputValue(outputId: string, key: string, value: any) {
    if (key === "style") {
        changeSingleOutputStyle(outputId, value || "")
        return
    }

    let enableAfter: Output | null = null
    outputs.update((a) => {
        const out = a[outputId]
        if (!out) return a
        out[key] = value

        if (key === "enabled") {
            if (value) enableAfter = clone(out)
            else {
                send(OUTPUT, ["REMOVE"], { id: outputId })
                out.hideFromPreview = false
                ndiData.update((n) => (delete n[outputId], n))
                omtData.update((n) => (delete n[outputId], n))
                AudioAnalyser.recorderDeactivate()
            }
        } else if (out.enabled) {
            const recreate = [...RECREATE_KEYS, ...(get(os).platform === "darwin" ? ["alwaysOnTop"] : [])]
            if (recreate.includes(key)) send(OUTPUT, ["CREATE"], { id: outputId, ...out })
            else if (key === "alwaysOnTop") send(OUTPUT, ["SET_VALUE"], { id: outputId, key, value })
        }
        return a
    })

    if (enableAfter) {
        if ((enableAfter as Output).rtmp) await checkFFmpeg()
        send(OUTPUT, ["CREATE"], { ...(enableAfter as Output), id: outputId })
        AudioAnalyser.recorderActivate()
    }
}

/** change output settings, e.g. { id, settings: { transparent: true, ndi: true, style: "styleId" } } */
export async function outputUpdate(data: { id: string; settings: { [key: string]: any } }): Promise<Result> {
    if (!get(outputs)[data.id]) return fail("Output not found")
    const settings = data.settings || {}
    const unknown = Object.keys(settings).filter((key) => !OUTPUT_KEYS.includes(key))
    if (unknown.length) return fail(`Can't change: ${unknown.join(", ")}. Editable: ${OUTPUT_KEYS.join(", ")}`)
    if (settings.style && !get(styles)[settings.style]) return fail("Style not found")
    if (settings.stageOutput && !get(stageShows)[settings.stageOutput]) return fail("Stage layout not found")

    // turn on last, so the window is created with the other new options
    const keys = Object.keys(settings).sort((a, b) => (a === "enabled" ? 1 : 0) - (b === "enabled" ? 1 : 0))
    for (const key of keys) await setOutputValue(data.id, key, settings[key])
    return { ok: true, output: describeOutput(data.id, get(outputs)[data.id]) }
}

/** put an output fullscreen on a physical screen (like clicking the screen in Settings > Outputs) */
export async function outputSetScreen(data: { id: string; screen: string }): Promise<Result> {
    const output = get(outputs)[data.id]
    if (!output) return fail("Output not found")
    const display = (await getDisplays()).find((a) => a.id === String(data.screen) || a.name === data.screen)
    if (!display) return fail("Screen not found, use output_list to see the screens")

    outputs.update((a) => {
        a[data.id].bounds = { x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height }
        a[data.id].screen = display.id
        return a
    })
    setTimeout(() => {
        toggleOutputs([data.id], { state: true })
        send(OUTPUT, ["UPDATE_BOUNDS"], { id: data.id, ...get(outputs)[data.id] })
    }, 100)
    return { ok: true, output: describeOutput(data.id, get(outputs)[data.id]) }
}

/** move/resize an output window to exact pixels (e.g. a window instead of fullscreen) */
export function outputSetBounds(data: { id: string; x?: number; y?: number; width?: number; height?: number }): Result {
    const output = get(outputs)[data.id]
    if (!output) return fail("Output not found")
    const bounds = { ...output.bounds }
    ;(["x", "y", "width", "height"] as const).forEach((key) => {
        if (data[key] !== undefined && !isNaN(Number(data[key]))) bounds[key] = Math.round(Number(data[key]))
    })
    if (bounds.width < 10 || bounds.height < 10) return fail("Width and height must be at least 10px")

    outputs.update((a) => {
        a[data.id].bounds = bounds
        a[data.id].screen = null
        return a
    })
    send(OUTPUT, ["UPDATE_BOUNDS"], { id: data.id, ...get(outputs)[data.id] })
    return { ok: true, output: describeOutput(data.id, get(outputs)[data.id]) }
}

/** add a new output window */
export function outputAdd(data: { name?: string; style?: string; enabled?: boolean }): Result {
    if (data.style && !get(styles)[data.style]) return fail("Style not found")
    const id = addOutput(false, data.style || "", data.enabled !== false, data.name || "")
    if (!id) return fail("Could not add output")
    return { ok: true, id, output: describeOutput(id, get(outputs)[id]) }
}

/** briefly show each screen's number on the screens */
export async function outputIdentifyScreens(): Promise<Result> {
    const screens = await getDisplays()
    send(OUTPUT, ["IDENTIFY_SCREENS"], screens)
    return { ok: true, screens }
}

// STYLES

/** change an output style, e.g. { id, settings: { resolution: { width: 1920, height: 1080 }, layers: ["overlays"] } } */
export function styleUpdate(data: { id: string; settings: { [key: string]: any } }): Result {
    if (!get(styles)[data.id]) return fail("Style not found")
    const settings = data.settings || {}
    const unknown = Object.keys(settings).filter((key) => !STYLE_KEYS.includes(key))
    if (unknown.length) return fail(`Can't change: ${unknown.join(", ")}. Editable: ${STYLE_KEYS.join(", ")}`)
    if (settings.layers && (!Array.isArray(settings.layers) || settings.layers.some((a: string) => !["background", "slide", "overlays"].includes(a)))) return fail('layers must be a list of "background", "slide", "overlays"')

    styles.update((a) => {
        Object.entries(settings).forEach(([key, value]) => {
            if (value === null) delete a[data.id][key]
            else a[data.id][key] = value
        })
        return a
    })
    return { ok: true, style: { id: data.id, ...clone(get(styles)[data.id]) } }
}

/** create an output style (optionally copying another), then use output_update { style } to apply it */
export function styleCreate(data: { name: string; copyFrom?: string; settings?: { [key: string]: any } }): Result {
    const id = uid()
    const base = data.copyFrom ? clone(get(styles)[data.copyFrom]) : null
    if (data.copyFrom && !base) return fail("Style to copy not found")
    styles.update((a) => {
        a[id] = { ...(base || {}), name: data.name || "Style" }
        return a
    })
    if (data.settings) {
        const result = styleUpdate({ id, settings: data.settings })
        if (!result.ok) return result
    }
    return { ok: true, id, style: { id, ...clone(get(styles)[id]) } }
}
