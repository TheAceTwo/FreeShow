// Camera scoreboard reader: watches a camera pointed at a real scoreboard and
// keeps the FreeShow scoreboard fields in sync with what the board shows.

import { get, writable } from "svelte/store"
import type { ScoreboardOcrConfig, ScoreboardOcrProfile, ScoreboardOcrRegion } from "../../../../../types/Show"
import { cameraManager } from "../../../../media/cameraManager"
import { activeTimers, overlays, timers, variables } from "../../../../stores"
import { getNumberValue, getScoreboards, getTimerSeconds, isToggleOn, setNumber, setText, setTimerDisplay, setToggle } from "../scoreboard"
import { litFraction, parseClock, readDigits, toGray } from "./sevenSegment"

export interface OcrReading {
    text: string // what was seen, e.g. "12:34"
    value: number | string | boolean | null // parsed value, null = could not read
    confidence: number
    applied?: boolean // the value is confirmed and was sent to the field
}
export interface OcrStatus {
    running: boolean
    error?: string
    lastRead?: number // timestamp
    readings: { [regionId: string]: OcrReading }
}

/** live reader state per scoreboard, for the setup UI */
export const ocrStatus = writable<{ [overlayId: string]: OcrStatus }>({})

const DEFAULT_INTERVAL = 250
const DEFAULT_CONFIRM_READS = 2
const LIGHT_ON_FRACTION = 0.15
const MIN_CONFIDENCE = 0.15

// READ

let sharedCanvas: HTMLCanvasElement | null = null

/** read one region from a playing video (also used by the setup UI to preview) */
export function readRegion(video: HTMLVideoElement, region: ScoreboardOcrRegion): OcrReading {
    const videoWidth = video.videoWidth
    const videoHeight = video.videoHeight
    if (!videoWidth || !videoHeight) return { text: "", value: null, confidence: 0 }

    const sx = Math.max(0, region.x * videoWidth)
    const sy = Math.max(0, region.y * videoHeight)
    const sw = Math.min(videoWidth - sx, region.width * videoWidth)
    const sh = Math.min(videoHeight - sy, region.height * videoHeight)
    if (sw < 2 || sh < 2) return { text: "", value: null, confidence: 0 }

    // digits are read at a fixed height: big enough for detail, small enough to be fast
    const scale = Math.min(4, 80 / sh)
    const width = Math.max(1, Math.round(sw * scale))
    const height = Math.max(1, Math.round(sh * scale))

    if (!sharedCanvas) sharedCanvas = document.createElement("canvas")
    sharedCanvas.width = width
    sharedCanvas.height = height
    const ctx = sharedCanvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) return { text: "", value: null, confidence: 0 }

    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, width, height)
    const gray = toGray(ctx.getImageData(0, 0, width, height).data, width, height)
    const options = { invert: region.invert, threshold: region.threshold }

    if (region.format === "light") {
        const fraction = litFraction(gray, options)
        return { text: Math.round(fraction * 100) + "%", value: fraction > LIGHT_ON_FRACTION, confidence: 1 }
    }

    const result = readDigits(gray, options)
    if (result.unknown || result.confidence < MIN_CONFIDENCE) return { text: result.text, value: null, confidence: result.confidence }

    let value: number | string | null = null
    if (region.format === "clock") value = parseClock(result)
    else if (region.format === "number") value = result.digits.length ? Number(result.digits) : 0 // blank board = 0
    else value = result.text

    return { text: result.text, value, confidence: result.confidence }
}

// APPLY

function applyValue(overlayId: string, region: ScoreboardOcrRegion, value: OcrReading["value"]) {
    const scoreboard = getScoreboards().find((a) => a.id === overlayId)
    const field = scoreboard?.scoreboard.fields.find((a) => a.id === region.fieldId)
    if (!field || value === null) return

    if (field.type === "number" && typeof value === "number") {
        if (getNumberValue(field, get(variables)) !== value) setNumber(overlayId, field.id, value)
    } else if (field.type === "timer" && typeof value === "number") {
        const current = getTimerSeconds(field, get(timers), get(activeTimers))
        if (Math.abs(current - value) >= 0.05) setTimerDisplay(overlayId, field.id, value)
    } else if (field.type === "toggle") {
        const on = typeof value === "boolean" ? value : !!value
        if (isToggleOn(field, get(variables)) !== on) setToggle(overlayId, field.id, on)
    } else if (field.type === "text") {
        const text = String(value)
        if ((get(variables)[field.variableId || ""]?.text || "") !== text) setText(overlayId, field.id, text)
    }
}

// READERS

class ScoreboardReader {
    private video: HTMLVideoElement
    private timer: ReturnType<typeof setInterval> | null = null
    private cameraId = ""
    private profile: ScoreboardOcrProfile | null = null
    private config: ScoreboardOcrConfig | null = null
    // value seen in the last reads (not yet confirmed) per region
    private pending: { [regionId: string]: { key: string; count: number } } = {}
    // last value sent to the field per region (key includes the field, so relinking a box sends again)
    private applied: { [regionId: string]: string } = {}

    constructor(private overlayId: string) {
        this.video = document.createElement("video")
        this.video.muted = true
        this.video.playsInline = true
    }

    async update(config: ScoreboardOcrConfig, profile: ScoreboardOcrProfile) {
        this.config = config
        this.profile = profile

        const interval = Math.max(50, Number(config.interval) || DEFAULT_INTERVAL)
        if (this.timer) clearInterval(this.timer)
        this.timer = setInterval(() => this.read(), interval)

        if (profile.cameraId === this.cameraId) return

        if (this.cameraId) cameraManager.detachCamera(this.video, this.cameraId)
        this.cameraId = profile.cameraId || ""
        this.setStatus({ running: !!this.cameraId, error: this.cameraId ? undefined : "no_camera", readings: {} })
        if (!this.cameraId) return

        const result = await cameraManager.attachCamera(this.video, this.cameraId)
        if (typeof result === "string") this.setStatus({ running: false, error: result, readings: {} })
    }

    private read() {
        if (!this.profile || !this.config || !this.cameraId || this.video.readyState < 2) return

        const confirmReads = Math.max(1, Number(this.config.confirmReads) || DEFAULT_CONFIRM_READS)
        const readings: OcrStatus["readings"] = {}

        this.profile.regions.forEach((region) => {
            if (!region.fieldId) return
            const reading = readRegion(this.video, region)
            readings[region.id] = reading
            if (reading.value === null) return

            // only change a value after it was read the same way several times in a row
            const key = String(reading.value)
            const pending = this.pending[region.id]
            if (pending?.key === key) pending.count++
            else this.pending[region.id] = { key, count: 1 }

            if (this.pending[region.id].count < confirmReads) return
            reading.applied = true

            // only send when the board changes, so a manual correction stays until the board changes again
            const appliedKey = region.fieldId + ":" + key
            if (this.applied[region.id] === appliedKey) return
            this.applied[region.id] = appliedKey
            applyValue(this.overlayId, region, reading.value)
        })

        this.setStatus({ running: true, lastRead: Date.now(), readings })
    }

    private setStatus(status: OcrStatus) {
        ocrStatus.update((a) => {
            a[this.overlayId] = status
            return a
        })
    }

    destroy() {
        if (this.timer) clearInterval(this.timer)
        this.timer = null
        if (this.cameraId) cameraManager.detachCamera(this.video, this.cameraId)
        this.cameraId = ""
        ocrStatus.update((a) => {
            delete a[this.overlayId]
            return a
        })
    }
}

const readers = new Map<string, ScoreboardReader>()

export function getActiveProfile(config: ScoreboardOcrConfig | undefined) {
    if (!config?.profiles?.length) return null
    return config.profiles.find((a) => a.id === config.activeProfile) || config.profiles[0]
}

/** start/stop camera readers whenever scoreboard settings change */
export function scoreboardOcrSubscriber() {
    let lastKey = ""
    overlays.subscribe(() => {
        const active = getScoreboards()
            .map((scoreboard) => ({ id: scoreboard.id, config: scoreboard.scoreboard.ocr, profile: getActiveProfile(scoreboard.scoreboard.ocr) }))
            .filter((a) => a.config?.enabled && a.profile)

        // overlays change often, only restart readers when the reader settings changed
        const key = JSON.stringify(active)
        if (key === lastKey) return
        lastKey = key

        const activeIds = active.map((a) => a.id)
        readers.forEach((reader, id) => {
            if (activeIds.includes(id)) return
            reader.destroy()
            readers.delete(id)
        })

        active.forEach(({ id, config, profile }) => {
            let reader = readers.get(id)
            if (!reader) {
                reader = new ScoreboardReader(id)
                readers.set(id, reader)
            }
            reader.update(config!, profile!)
        })
    })
}
