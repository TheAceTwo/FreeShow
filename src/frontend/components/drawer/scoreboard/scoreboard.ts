import { get } from "svelte/store"
import { uid } from "uid"
import type { Item, Overlay, ScoreboardData, ScoreboardField, ScoreboardFieldType, ScoreboardOcrConfig } from "../../../../types/Show"
import { activeTimers, outputs, overlays, timers, variables } from "../../../stores"
import { translateText } from "../../../utils/language"
import { clone, keysToID, sortByName } from "../../helpers/array"
import { encodeFilePath } from "../../helpers/media"
import { getAllActiveOutputs, getFirstActiveOutput, getOutputResolution, setOutput } from "../../helpers/output"
import { getVariableNameId } from "../../helpers/showActions"
import { joinTimeBig } from "../../helpers/time"
import { getCurrentTimerValue, playPauseGlobal, resetTimer } from "../timers/timers"

// A scoreboard is an overlay with a background image item and one text item per field.
// Number/text fields are stored as variables, timer fields as global timers,
// so the values render live through the normal dynamic value system ({$name} / {timer_name}).

export type ScoreboardOverlay = Overlay & { id: string; scoreboard: ScoreboardData }

export function getScoreboards(updater = get(overlays)): ScoreboardOverlay[] {
    return sortByName(keysToID(updater).filter((a) => a?.scoreboard)) as ScoreboardOverlay[]
}

export function getScoreboard(overlayId: string) {
    const overlay = get(overlays)[overlayId]
    if (!overlay?.scoreboard) return null
    return overlay as Overlay & { scoreboard: ScoreboardData }
}

export function updateScoreboard(overlayId: string, updater: (overlay: Overlay & { scoreboard: ScoreboardData }) => void) {
    overlays.update((a) => {
        if (!a[overlayId]?.scoreboard) return a
        updater(a[overlayId] as Overlay & { scoreboard: ScoreboardData })
        a[overlayId].modified = Date.now()
        return a
    })
}

/** order of the control boxes on the Macros page (empty list = default order) */
export function setMacroOrder(overlayId: string, order: string[]) {
    updateScoreboard(overlayId, (overlay) => {
        if (order.length) overlay.scoreboard.macroOrder = order
        else delete overlay.scoreboard.macroOrder
    })
}

// POSSESSION GAP

export const DEFAULT_POSSESSION_GAP = 12

export function isPossessionField(field: ScoreboardField) {
    return field.type === "toggle" && (field.group === "possession" || /possession/i.test(field.name))
}

export function getPossessionGap(scoreboard: ScoreboardData) {
    return scoreboard.possessionGap ?? DEFAULT_POSSESSION_GAP
}

/** space between the team name and the possession marker: a margin on the marker's text span, on the side facing the name */
export function setPossessionGap(overlayId: string, px: number) {
    const gap = Math.max(0, Math.min(300, Math.round(Number(px) || 0)))
    updateScoreboard(overlayId, (overlay) => {
        overlay.scoreboard.possessionGap = gap
        const tokens = overlay.scoreboard.fields.filter(isPossessionField).map(getFieldToken).filter(Boolean)

        overlay.items.forEach((item) => {
            item.lines?.forEach((line) => {
                const spans = line.text || []
                spans.forEach((span, index) => {
                    if (!tokens.some((token) => span.value?.includes(token))) return
                    // only spans sharing a line with other text (e.g. the team name) get a gap
                    const before = spans.slice(0, index).some((a) => a.value?.trim())
                    const after = spans.slice(index + 1).some((a) => a.value?.trim())
                    if (!before && !after) return

                    const style = (span.style || "").replace(/margin-(left|right)\s*:[^;]*;?/g, "")
                    span.style = style + (before ? `margin-left:${gap}px;` : "") + (after ? `margin-right:${gap}px;` : "")
                })
                // spacer spans are replaced by the margin
                line.text = spans.filter((a) => a.value === "" || a.value?.trim() || !spans.some((b) => tokens.some((t) => b.value?.includes(t))))
            })
        })
    })
}

/** change the camera reader (OCR) settings of a scoreboard */
export function updateOcrConfig(overlayId: string, updater: (config: ScoreboardOcrConfig) => void) {
    updateScoreboard(overlayId, (overlay) => {
        if (!overlay.scoreboard.ocr) {
            const profileId = uid()
            overlay.scoreboard.ocr = { activeProfile: profileId, profiles: [{ id: profileId, name: translateText("scoreboard.ocr_default_venue"), regions: [] }] }
        }
        updater(overlay.scoreboard.ocr)
    })
}

// NAMES

function uniqueName(name: string, existing: string[]) {
    const ids = existing.map((a) => getVariableNameId(a))
    if (!ids.includes(getVariableNameId(name))) return name

    let i = 2
    while (ids.includes(getVariableNameId(`${name} ${i}`))) i++
    return `${name} ${i}`
}

function getValueName(scoreboardName: string, fieldName: string, type: ScoreboardFieldType) {
    const name = `${scoreboardName} ${fieldName}`
    if (type === "timer")
        return uniqueName(
            name,
            Object.values(get(timers)).map((a) => a.name)
        )
    return uniqueName(
        name,
        Object.values(get(variables)).map((a) => a.name)
    )
}

/** the dynamic value text that is placed in the overlay textbox for this field */
export function getFieldToken(field: ScoreboardField) {
    if (field.type === "timer") {
        const timer = get(timers)[field.timerId || ""]
        return timer ? `{timer_${getVariableNameId(timer.name)}}` : ""
    }

    const variable = get(variables)[field.variableId || ""]
    return variable ? `{$${getVariableNameId(variable.name)}}` : ""
}

// CREATE

type Box = { x: number; y: number; width: number; height: number }
export type ScoreboardTemplate = "basic" | "football" | "basketball"
export interface FieldOptions {
    box?: Box
    fontSize?: number
    align?: "left" | "center" | "right"
    text?: string // initial text (text & toggle fields)
    presets?: string[] // quick values (text fields)
    group?: string // only one toggle in a group can be on
    timerSeconds?: number
    enabled?: boolean // initial toggle state
    buttons?: number[] // number fields
}

function createTextItem(token: string, box: Box, fontSize: number, align = "center"): Item {
    return {
        type: "text",
        style: `left:${Math.round(box.x)}px;top:${Math.round(box.y)}px;width:${Math.round(box.width)}px;height:${Math.round(box.height)}px;`,
        align: "",
        // values change during the game (e.g. a 3 digit score), so shrink to fit instead of wrapping
        textFit: "shrinkToFit",
        lines: [{ align: `text-align: ${align};`, text: [{ style: `font-size:${Math.max(10, Math.round(fontSize))}px;font-weight:bold;color:#FFFFFF;white-space:nowrap;`, value: token }] }]
    } as Item
}

export function getImageSize(path: string): Promise<{ width: number; height: number } | null> {
    return new Promise((resolve) => {
        const img = new Image()
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
        img.onerror = () => resolve(null)
        img.src = encodeFilePath(path)
    })
}

// output size in pixels (getResolution only gives the aspect ratio when the output style has no resolution set)
export function getCanvasSize() {
    return getOutputResolution(getFirstActiveOutput()?.id || "")
}

/** where the background image is placed, and the area the fields should be laid out in */
async function getBackgroundLayout(path: string): Promise<{ background: Box; area: Box }> {
    const resolution = getCanvasSize()
    const full = { x: 0, y: 0, width: resolution.width, height: resolution.height }
    // for a full frame graphic we can't know where the bug is drawn, assume a lower third band
    const lowerThird = { x: resolution.width * 0.2, y: resolution.height * 0.78, width: resolution.width * 0.6, height: resolution.height * 0.1 }

    const size = path ? await getImageSize(path) : null
    if (!size?.width || !size?.height) return { background: full, area: lowerThird }

    // a full frame graphic (same aspect ratio as the output) covers the whole output
    const imageRatio = size.width / size.height
    const outputRatio = resolution.width / resolution.height
    if (Math.abs(imageRatio - outputRatio) < 0.02) return { background: full, area: lowerThird }

    // smaller graphics (like a score bug) keep their size (scaled down to fit) and are placed at the bottom center
    const scale = Math.min(1, (resolution.width * 0.9) / size.width, (resolution.height * 0.9) / size.height)
    const width = Math.round(size.width * scale)
    const height = Math.round(size.height * scale)
    const box = { x: Math.round((resolution.width - width) / 2), y: Math.round(resolution.height * 0.93 - height), width, height }
    return { background: box, area: box }
}

function boxStyle(box: Box) {
    return `left:${Math.round(box.x)}px;top:${Math.round(box.y)}px;width:${Math.round(box.width)}px;height:${Math.round(box.height)}px;`
}

function createBackgroundItem(path: string, style: string): Item {
    return { type: "media", style, src: path, fit: "fill" } as Item
}

/** create a new scoreboard overlay from a background image */
export async function createScoreboard(backgroundPath: string, template: ScoreboardTemplate = "basic", name = "") {
    const overlayId = uid()
    const scoreboardName = uniqueName(
        name || translateText("scoreboard.scoreboard"),
        Object.values(get(overlays)).map((a) => a.name)
    )

    const layout = await getBackgroundLayout(backgroundPath)

    const overlay: Overlay = {
        name: scoreboardName,
        color: null,
        category: null,
        locked: true, // keep the scoreboard on screen when overlays are cleared
        items: [createBackgroundItem(backgroundPath, boxStyle(layout.background))],
        scoreboard: { background: backgroundPath, fields: [] }
    }

    overlays.update((a) => {
        a[overlayId] = overlay
        return a
    })

    if (template === "football") addFootballFields(overlayId, layout.area)
    else if (template === "basketball") addBasketballFields(overlayId, layout.area)
    else addBasicFields(overlayId, layout.area)

    return overlayId
}

// box relative to an area (values 0-1)
function relative(area: Box, x: number, y: number, width: number, height: number): Box {
    return { x: area.x + area.width * x, y: area.y + area.height * y, width: area.width * width, height: area.height * height }
}
// same box on the other side
function mirrored(area: Box, x: number, y: number, width: number, height: number): Box {
    return relative(area, 1 - x - width, y, width, height)
}

function addBasicFields(overlayId: string, area: Box) {
    const h = area.height
    addField(overlayId, "number", translateText("scoreboard.home"), { box: relative(area, 0.1, 0.1, 0.3, 0.8), fontSize: h * 0.6 })
    addField(overlayId, "number", translateText("scoreboard.away"), { box: mirrored(area, 0.1, 0.1, 0.3, 0.8), fontSize: h * 0.6 })
}

const DOWNS = ["1st & 10", "2nd & 10", "3rd & 10", "4th & 10", "1st & Goal", "2nd & Goal", "3rd & Goal", "4th & Goal", "PAT", "Kickoff", "Flag", ""]
const QUARTERS = ["1 QTR", "2 QTR", "Half", "3 QTR", "4 QTR", "OT", "Final"]
const TIMEOUTS = ["▬ ▬ ▬", "▬ ▬", "▬", ""]

// laid out like a typical football score bug: [home name/record | score] [down / clock / quarter] [score | away name/record]
function addFootballFields(overlayId: string, area: Box) {
    const h = area.height
    const small = h * 0.26
    const sides: [string, (x: number, y: number, w: number, hh: number) => Box, "left" | "right"][] = [
        [translateText("scoreboard.home"), (x, y, w, hh) => relative(area, x, y, w, hh), "left"],
        [translateText("scoreboard.away"), (x, y, w, hh) => mirrored(area, x, y, w, hh), "right"]
    ]

    sides.forEach(([side, box, align]) => {
        addField(overlayId, "text", `${side} ${translateText("scoreboard.team")}`, { box: box(0.01, 0.02, 0.22, 0.4), fontSize: small, align, text: side.toUpperCase() })
        addField(overlayId, "text", `${side} ${translateText("scoreboard.record")}`, { box: box(0.13, 0.5, 0.1, 0.42), fontSize: small, text: "0-0" })
        addField(overlayId, "toggle", `${side} ${translateText("scoreboard.possession")}`, { box: box(0.23, 0.02, 0.05, 0.4), fontSize: small, text: "⬬", group: "possession", enabled: side === translateText("scoreboard.home") })
        addField(overlayId, "text", `${side} ${translateText("scoreboard.timeouts")}`, { box: box(0.23, 0.55, 0.08, 0.4), fontSize: small * 0.8, text: TIMEOUTS[0], presets: TIMEOUTS })
        addField(overlayId, "number", `${side} ${translateText("scoreboard.score")}`, { box: box(0.3, 0.05, 0.12, 0.9), fontSize: h * 0.68, buttons: [1, 2, 3, 6] })
    })

    addField(overlayId, "text", translateText("scoreboard.down"), { box: relative(area, 0.42, 0.0, 0.16, 0.33), fontSize: small, text: DOWNS[0], presets: DOWNS })
    addField(overlayId, "timer", translateText("scoreboard.clock"), { box: relative(area, 0.42, 0.33, 0.16, 0.4), fontSize: h * 0.32, timerSeconds: 12 * 60 })
    addField(overlayId, "text", translateText("scoreboard.period"), { box: relative(area, 0.42, 0.74, 0.16, 0.26), fontSize: small * 0.75, text: QUARTERS[0], presets: QUARTERS })
}

const BASKETBALL_PERIODS = ["1st", "2nd", "Half", "3rd", "4th", "OT", "2OT", "Final"]
const BASKETBALL_TIMEOUTS = ["▬ ▬ ▬ ▬ ▬", "▬ ▬ ▬ ▬", "▬ ▬ ▬", "▬ ▬", "▬", ""]

// [home name/fouls/bonus | score] [period / clock / shot clock] [score | away name/fouls/bonus]
function addBasketballFields(overlayId: string, area: Box) {
    const h = area.height
    const small = h * 0.26
    const sides: [string, (x: number, y: number, w: number, hh: number) => Box, "left" | "right"][] = [
        [translateText("scoreboard.home"), (x, y, w, hh) => relative(area, x, y, w, hh), "left"],
        [translateText("scoreboard.away"), (x, y, w, hh) => mirrored(area, x, y, w, hh), "right"]
    ]

    sides.forEach(([side, box, align]) => {
        addField(overlayId, "text", `${side} ${translateText("scoreboard.team")}`, { box: box(0.01, 0.02, 0.22, 0.4), fontSize: small, align, text: side.toUpperCase() })
        addField(overlayId, "toggle", `${side} ${translateText("scoreboard.bonus")}`, { box: box(0.01, 0.5, 0.11, 0.42), fontSize: small * 0.8, text: "BONUS" })
        addField(overlayId, "number", `${side} ${translateText("scoreboard.fouls")}`, { box: box(0.13, 0.5, 0.08, 0.42), fontSize: small })
        addField(overlayId, "toggle", `${side} ${translateText("scoreboard.possession")}`, { box: box(0.23, 0.02, 0.05, 0.4), fontSize: small, text: "●", group: "possession", enabled: side === translateText("scoreboard.home") })
        addField(overlayId, "text", `${side} ${translateText("scoreboard.timeouts")}`, { box: box(0.21, 0.55, 0.09, 0.4), fontSize: small * 0.6, text: BASKETBALL_TIMEOUTS[0], presets: BASKETBALL_TIMEOUTS })
        addField(overlayId, "number", `${side} ${translateText("scoreboard.score")}`, { box: box(0.3, 0.05, 0.12, 0.9), fontSize: h * 0.68, buttons: [1, 2, 3] })
    })

    addField(overlayId, "text", translateText("scoreboard.period"), { box: relative(area, 0.42, 0.0, 0.16, 0.3), fontSize: small * 0.85, text: BASKETBALL_PERIODS[0], presets: BASKETBALL_PERIODS })
    addField(overlayId, "timer", translateText("scoreboard.clock"), { box: relative(area, 0.42, 0.3, 0.16, 0.42), fontSize: h * 0.34, timerSeconds: 8 * 60 })
    addField(overlayId, "timer", translateText("scoreboard.shot_clock"), { box: relative(area, 0.42, 0.72, 0.16, 0.28), fontSize: small * 0.85, timerSeconds: 30 })
}

/** add a field (with its variable/timer and text item) to a scoreboard */
export function addField(overlayId: string, type: ScoreboardFieldType, name = "", options: FieldOptions = {}) {
    const scoreboard = getScoreboard(overlayId)
    if (!scoreboard) return

    const defaultNames = { number: "scoreboard.score", text: "scoreboard.text", timer: "scoreboard.clock", toggle: "scoreboard.indicator" }
    const fieldName = name || translateText(defaultNames[type])
    const valueName = getValueName(scoreboard.name, fieldName, type)
    const field: ScoreboardField = { id: uid(), name: fieldName, type }

    if (type === "timer") {
        const timerId = uid()
        const seconds = options.timerSeconds ?? 600
        timers.update((a) => {
            // counts down to zero
            a[timerId] = { name: valueName, type: "counter", start: seconds, end: 0 }
            return a
        })
        field.timerId = timerId
    } else {
        const variableId = uid()
        variables.update((a) => {
            if (type === "number") a[variableId] = { name: valueName, type: "number", number: 0, default: 0, step: 1, minValue: 0, maxValue: 999 }
            else if (type === "toggle") a[variableId] = { name: valueName, type: "text", text: options.text ?? "●", enabled: options.enabled ?? false }
            else a[variableId] = { name: valueName, type: "text", text: options.text ?? "", enabled: true }
            return a
        })
        field.variableId = variableId
    }

    if (type === "number") field.buttons = options.buttons?.length ? options.buttons : [1]
    if (options.presets?.length) field.presets = options.presets
    if (options.group) field.group = options.group

    // default placement: the middle of the output
    const resolution = getCanvasSize()
    const defaultSize = type === "number" ? { width: 360, height: 180 } : { width: 480, height: 120 }
    const box = options.box || { x: resolution.width / 2 - defaultSize.width / 2, y: resolution.height / 2 - defaultSize.height / 2, ...defaultSize }
    const fontSize = options.fontSize || (type === "number" ? 120 : 80)
    const item = createTextItem(getFieldToken(field), box, fontSize, options.align)

    updateScoreboard(overlayId, (overlay) => {
        overlay.scoreboard.fields.push(field)
        overlay.items.push(item)
    })

    return field.id
}

// EDIT

/** replace the dynamic value token in all overlay textboxes */
function replaceToken(overlay: Overlay, oldToken: string, newToken: string) {
    if (!oldToken || oldToken === newToken) return
    overlay.items.forEach((item) => {
        item.lines?.forEach((line) => {
            line.text?.forEach((text) => {
                if (typeof text.value === "string" && text.value.includes(oldToken)) text.value = text.value.replaceAll(oldToken, newToken)
            })
        })
    })
}

export function renameField(overlayId: string, fieldId: string, newName: string) {
    const scoreboard = getScoreboard(overlayId)
    const field = scoreboard?.scoreboard.fields.find((a) => a.id === fieldId)
    if (!scoreboard || !field || !newName.trim() || field.name === newName) return

    const oldToken = getFieldToken(field)

    // rename the linked variable/timer so the name in the variables/timers list matches
    const valueName = getValueName(scoreboard.name, newName, field.type)
    if (field.type === "timer") {
        timers.update((a) => {
            if (a[field.timerId || ""]) a[field.timerId!].name = valueName
            return a
        })
    } else {
        variables.update((a) => {
            if (a[field.variableId || ""]) a[field.variableId!].name = valueName
            return a
        })
    }

    const newToken = getFieldToken(field)

    updateScoreboard(overlayId, (overlay) => {
        const current = overlay.scoreboard.fields.find((a) => a.id === fieldId)
        if (current) current.name = newName
        replaceToken(overlay, oldToken, newToken)
    })
}

export function setFieldPresets(overlayId: string, fieldId: string, presets: string[]) {
    updateScoreboard(overlayId, (overlay) => {
        const field = overlay.scoreboard.fields.find((a) => a.id === fieldId)
        if (!field) return
        if (presets.length) field.presets = presets
        else delete field.presets
    })
}

export function setFieldGroup(overlayId: string, fieldId: string, group: string) {
    updateScoreboard(overlayId, (overlay) => {
        const field = overlay.scoreboard.fields.find((a) => a.id === fieldId)
        if (!field) return
        if (group.trim()) field.group = group.trim()
        else delete field.group
    })
}

export function setFieldButtons(overlayId: string, fieldId: string, buttons: number[]) {
    updateScoreboard(overlayId, (overlay) => {
        const field = overlay.scoreboard.fields.find((a) => a.id === fieldId)
        if (field) field.buttons = buttons.filter((a) => !isNaN(a) && a !== 0)
    })
}

export function moveField(overlayId: string, fieldId: string, direction: -1 | 1) {
    updateScoreboard(overlayId, (overlay) => {
        const fields = overlay.scoreboard.fields
        const index = fields.findIndex((a) => a.id === fieldId)
        const newIndex = index + direction
        if (index < 0 || newIndex < 0 || newIndex >= fields.length) return
        fields.splice(newIndex, 0, fields.splice(index, 1)[0])
    })
}

export function removeField(overlayId: string, fieldId: string) {
    const scoreboard = getScoreboard(overlayId)
    const field = scoreboard?.scoreboard.fields.find((a) => a.id === fieldId)
    if (!scoreboard || !field) return

    const token = getFieldToken(field)

    updateScoreboard(overlayId, (overlay) => {
        overlay.scoreboard.fields = overlay.scoreboard.fields.filter((a) => a.id !== fieldId)
        // remove textboxes that only show this field
        if (token)
            overlay.items = overlay.items.filter(
                (item) =>
                    !(
                        item.lines?.length &&
                        item.lines
                            .map((line) => line.text?.map((text) => text.value).join(""))
                            .join("")
                            .trim() === token
                    )
            )
    })

    deleteFieldValue(field)
}

function deleteFieldValue(field: ScoreboardField) {
    if (field.type === "timer") {
        resetTimer(field.timerId || "")
        timers.update((a) => {
            delete a[field.timerId || ""]
            return a
        })
    } else {
        variables.update((a) => {
            delete a[field.variableId || ""]
            return a
        })
    }
}

export async function setBackground(overlayId: string, path: string) {
    const scoreboard = getScoreboard(overlayId)
    if (!scoreboard) return

    const oldPath = scoreboard.scoreboard.background
    const backgroundIndex = scoreboard.items.findIndex((item) => item.type === "media" && item.src === oldPath)
    const style = backgroundIndex < 0 ? boxStyle((await getBackgroundLayout(path)).background) : ""

    updateScoreboard(overlayId, (overlay) => {
        overlay.scoreboard.background = path
        const index = overlay.items.findIndex((item) => item.type === "media" && item.src === oldPath)
        // keep the position the user has set in the editor
        if (index > -1) overlay.items[index].src = path
        else overlay.items.unshift(createBackgroundItem(path, style))
    })
}

export function setScoreboardOutput(overlayId: string, outputId: string) {
    const wasShowing = isScoreboardShowing(overlayId)
    if (wasShowing) hideScoreboard(overlayId)

    updateScoreboard(overlayId, (overlay) => {
        overlay.scoreboard.outputId = outputId
    })

    if (wasShowing) showScoreboard(overlayId)
}

export function deleteScoreboard(overlayId: string) {
    const scoreboard = getScoreboard(overlayId)
    if (!scoreboard) return

    hideScoreboard(overlayId, true)
    scoreboard.scoreboard.fields.forEach(deleteFieldValue)

    overlays.update((a) => {
        delete a[overlayId]
        return a
    })
}

// OUTPUT

function getTargetOutputIds(overlayId: string, allOutputs = false) {
    const outputId = getScoreboard(overlayId)?.scoreboard.outputId || ""
    if (!allOutputs && outputId && get(outputs)[outputId]) return [outputId]
    if (allOutputs) return Object.keys(get(outputs)).filter((id) => get(outputs)[id]?.out?.overlays?.includes(overlayId))
    return getAllActiveOutputs().map((a) => a.id)
}

export function isScoreboardShowing(overlayId: string, updater = get(outputs)) {
    const outputId = get(overlays)[overlayId]?.scoreboard?.outputId
    if (outputId && updater[outputId]) return !!updater[outputId].out?.overlays?.includes(overlayId)
    return Object.values(updater).some((output) => output?.enabled && !output.stageOutput && output.out?.overlays?.includes(overlayId))
}

export function showScoreboard(overlayId: string) {
    getTargetOutputIds(overlayId).forEach((outputId) => {
        const current = get(outputs)[outputId]?.out?.overlays || []
        if (current.includes(overlayId)) return
        setOutput("overlays", [...current, overlayId], false, outputId)
    })
}

export function hideScoreboard(overlayId: string, allOutputs = true) {
    getTargetOutputIds(overlayId, allOutputs).forEach((outputId) => {
        const current = get(outputs)[outputId]?.out?.overlays || []
        if (!current.includes(overlayId)) return
        setOutput(
            "overlays",
            current.filter((id) => id !== overlayId),
            false,
            outputId
        )
    })
}

export function toggleScoreboard(overlayId: string, state: boolean | null = null) {
    const show = state ?? !isScoreboardShowing(overlayId)
    if (show) showScoreboard(overlayId)
    else hideScoreboard(overlayId)
}

// VALUES

export function findField(overlayId: string, fieldId: string) {
    return getScoreboard(overlayId)?.scoreboard.fields.find((a) => a.id === fieldId) || null
}

export function getNumberValue(field: ScoreboardField, updater = get(variables)) {
    return Number(updater[field.variableId || ""]?.number) || 0
}

export function setNumber(overlayId: string, fieldId: string, value: number) {
    const field = findField(overlayId, fieldId)
    if (field?.type !== "number" || isNaN(Number(value))) return

    variables.update((a) => {
        const variable = a[field.variableId || ""]
        if (!variable) return a

        const min = Number(variable.minValue ?? -Infinity)
        const max = Number(variable.maxValue ?? Infinity)
        variable.number = Math.max(min, Math.min(max, Number(value)))
        return a
    })
}

export function changeNumber(overlayId: string, fieldId: string, amount: number) {
    const field = findField(overlayId, fieldId)
    if (field?.type !== "number") return
    setNumber(overlayId, fieldId, getNumberValue(field) + Number(amount || 0))
}

export function setText(overlayId: string, fieldId: string, value: string) {
    const field = findField(overlayId, fieldId)
    if (field?.type !== "text" && field?.type !== "toggle") return

    variables.update((a) => {
        if (a[field.variableId || ""]) a[field.variableId!].text = String(value ?? "")
        return a
    })
}

export function isToggleOn(field: ScoreboardField, updater = get(variables)) {
    return updater[field.variableId || ""]?.enabled !== false
}

/** turn an indicator on/off (state null = toggle), turning off the others in the same group */
export function setToggle(overlayId: string, fieldId: string, state: boolean | null = null) {
    const scoreboard = getScoreboard(overlayId)
    const field = scoreboard?.scoreboard.fields.find((a) => a.id === fieldId)
    if (!scoreboard || field?.type !== "toggle") return

    const newState = state ?? !isToggleOn(field)
    const groupFields = field.group && newState ? scoreboard.scoreboard.fields.filter((a) => a.type === "toggle" && a.group === field.group && a.id !== field.id) : []

    variables.update((a) => {
        if (a[field.variableId || ""]) a[field.variableId!].enabled = newState
        groupFields.forEach((other) => {
            if (a[other.variableId || ""]) a[other.variableId!].enabled = false
        })
        return a
    })
}

export function getTimerSeconds(field: ScoreboardField, timersUpdater = get(timers), activeUpdater = get(activeTimers)) {
    const timer = timersUpdater[field.timerId || ""]
    if (!timer) return 0
    return getCurrentTimerValue(timer, { id: field.timerId }, new Date(), activeUpdater)
}

export function getTimerText(field: ScoreboardField, timersUpdater = get(timers), activeUpdater = get(activeTimers)) {
    return joinTimeBig(getTimerSeconds(field, timersUpdater, activeUpdater), false)
}

export function isTimerRunning(field: ScoreboardField, activeUpdater = get(activeTimers)) {
    const active = activeUpdater.find((a) => a.id === field.timerId)
    return !!active && !active.paused
}

export function timerAction(overlayId: string, fieldId: string, action: "toggle" | "play" | "pause" | "reset") {
    const field = findField(overlayId, fieldId)
    if (field?.type !== "timer" || !field.timerId) return

    const timer = get(timers)[field.timerId]
    if (!timer) return

    if (action === "reset") resetTimer(field.timerId)
    else if (action === "play") playPauseGlobal(field.timerId, timer, true)
    else if (action === "pause") playPauseGlobal(field.timerId, timer, false, true)
    else playPauseGlobal(field.timerId, timer)
}

/** set the timer length (in seconds), counting down to zero (or up from zero if countUp) */
export function setTimerLength(overlayId: string, fieldId: string, seconds: number, countUp = false) {
    const field = findField(overlayId, fieldId)
    if (field?.type !== "timer" || !field.timerId || isNaN(seconds)) return

    resetTimer(field.timerId)
    timers.update((a) => {
        const timer = a[field.timerId!]
        if (!timer) return a
        timer.start = countUp ? 0 : Math.max(0, seconds)
        timer.end = countUp ? Math.max(0, seconds) : 0
        return a
    })
}

/** show a fixed clock value (stopped), used when the clock is read from a real scoreboard */
export function setTimerDisplay(overlayId: string, fieldId: string, seconds: number) {
    const field = findField(overlayId, fieldId)
    if (field?.type !== "timer" || !field.timerId || isNaN(seconds)) return

    const timerId = field.timerId
    if (get(activeTimers).find((a) => a.id === timerId)) resetTimer(timerId)
    timers.update((a) => {
        if (a[timerId]) a[timerId].start = Math.max(0, seconds)
        return a
    })
}

export function getTimerLength(field: ScoreboardField, updater = get(timers)) {
    const timer = updater[field.timerId || ""]
    if (!timer) return { seconds: 0, countUp: false }
    const start = Number(timer.start) || 0
    const end = Number(timer.end) || 0
    return { seconds: Math.max(start, end), countUp: start < end }
}

export function resetScoreboard(overlayId: string) {
    const scoreboard = getScoreboard(overlayId)
    if (!scoreboard) return

    scoreboard.scoreboard.fields.forEach((field) => {
        if (field.type === "number") {
            const variable = get(variables)[field.variableId || ""]
            setNumber(overlayId, field.id, Number(variable?.default) || 0)
        } else if (field.type === "timer") {
            resetTimer(field.timerId || "")
        }
    })
}

// REMOTE (web GUI)

export function getScoreboardsData() {
    const currentVariables = get(variables)
    const currentTimers = get(timers)
    const currentActiveTimers = get(activeTimers)
    const currentOutputs = get(outputs)

    return getScoreboards().map((overlay) => ({
        id: overlay.id,
        name: overlay.name,
        showing: isScoreboardShowing(overlay.id, currentOutputs),
        fields: clone(overlay.scoreboard.fields).map((field) => {
            const data: any = { id: field.id, name: field.name, type: field.type }
            if (field.type === "number") {
                data.value = getNumberValue(field, currentVariables)
                data.buttons = field.buttons?.length ? field.buttons : [1]
            } else if (field.type === "text") {
                data.value = currentVariables[field.variableId || ""]?.text || ""
                if (field.presets?.length) data.presets = field.presets
            } else if (field.type === "toggle") {
                data.value = isToggleOn(field, currentVariables)
                data.text = currentVariables[field.variableId || ""]?.text || ""
            } else {
                data.value = getTimerText(field, currentTimers, currentActiveTimers)
                data.running = isTimerRunning(field, currentActiveTimers)
            }
            return data
        })
    }))
}
