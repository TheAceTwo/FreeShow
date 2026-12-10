// Touchdown effect: a full screen animated "TOUCHDOWN / {team}" overlay for a scoreboard.
// It plays its intro (CSS animations in the item styles), stays for the set duration and fades out.
// Clear fades it out very fast (CLEAR_FADE_MS), so a mistaken press is gone before most viewers notice.
// It's a normal overlay ("Touchdown - ..."), so the look can be changed in the overlay editor.

import { get, writable } from "svelte/store"
import { uid } from "uid"
import type { Condition, Item, Overlay, TouchdownData } from "../../../../types/Show"
import { outputs, overlays, variables } from "../../../stores"
import { setOutput } from "../../helpers/output"
import { findRole, type Side } from "./gameControl"
import { getCanvasSize, getFieldToken, getScoreboard, hideScoreboard, showScoreboard, type ScoreboardOverlay } from "./scoreboard"

export const DEFAULT_TOUCHDOWN_SECONDS = 6
export const END_FADE_MS = 600
export const CLEAR_FADE_MS = 150

/** touchdown overlays on air right now: overlayId → side */
export const touchdownActive = writable<{ [overlayId: string]: Side }>({})

export function getTouchdownEffect(scoreboardId: string, updater = get(overlays)) {
    const id = Object.keys(updater).find((key) => updater[key]?.touchdown?.scoreboardId === scoreboardId)
    return id ? { id, overlay: updater[id] as Overlay & { touchdown: TouchdownData } } : null
}

export function getTouchdownDuration(scoreboardId: string, updater = get(overlays)) {
    return getTouchdownEffect(scoreboardId, updater)?.overlay.touchdown.duration ?? DEFAULT_TOUCHDOWN_SECONDS
}

export function setTouchdownDuration(scoreboardId: string, seconds: number) {
    const effect = getTouchdownEffect(scoreboardId) || { id: createTouchdownEffect(scoreboardId) }
    if (!effect.id) return
    overlays.update((a) => {
        if (a[effect.id]?.touchdown) a[effect.id].touchdown!.duration = Math.max(1, Math.min(60, Math.round(Number(seconds) || DEFAULT_TOUCHDOWN_SECONDS)))
        return a
    })
}

// CREATE

function condition(values: { id: string; operator: "is" | "isNot"; value: string }[]): Condition {
    return [[[values.map((a) => ({ element: "variable", elementId: a.id, operator: a.operator, value: a.value }))]]]
}

function text(value: string, style: string) {
    return [{ align: "text-align: center;", text: [{ value, style }] }]
}

const DEFAULT_COLORS = { home: "#0b6b2e", away: "#123e8c" }

type Box = { x: number; y: number; width: number; height: number }

function itemBox(item: Item): Box | null {
    const style = item.style || ""
    const value = (key: string) => {
        const match = style.match(new RegExp(`(?:^|;)\\s*${key}\\s*:\\s*(-?[\\d.]+)px`))
        return match ? Number(match[1]) : null
    }
    const [x, y, width, height] = ["left", "top", "width", "height"].map(value)
    if (x === null || y === null || width === null || height === null) return null
    // boxes squashed with transform: scale / scaleY (e.g. the timeout bars) are smaller than their size
    const scaleY = Number(style.match(/scaleY\(([\d.]+)\)/)?.[1] ?? style.match(/scale\(([\d.]+)\)/)?.[1] ?? 1)
    const scaleX = Number(style.match(/scaleX\(([\d.]+)\)/)?.[1] ?? style.match(/scale\(([\d.]+)\)/)?.[1] ?? 1)
    return { x, y, width: width * scaleX, height: height * scaleY }
}

/** the area the scorebug covers: its boxes and logos, without a full frame background image */
export function getScorebugBox(scoreboard: ScoreboardOverlay): Box {
    const canvas = getCanvasSize()
    const boxes = scoreboard.items
        .map(itemBox)
        .filter((box): box is Box => !!box && box.width * box.height < canvas.width * canvas.height * 0.8)
    if (!boxes.length) return { x: canvas.width * 0.2, y: canvas.height * 0.75, width: canvas.width * 0.6, height: canvas.height * 0.17 }

    const pad = 14
    const left = Math.max(0, Math.min(...boxes.map((a) => a.x)) - pad)
    const top = Math.max(0, Math.min(...boxes.map((a) => a.y)) - pad)
    const right = Math.min(canvas.width, Math.max(...boxes.map((a) => a.x + a.width)) + pad)
    const bottom = Math.min(canvas.height, Math.max(...boxes.map((a) => a.y + a.height)) + pad)
    return { x: Math.round(left), y: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top) }
}

function boxStyle(box: Box) {
    return `left:${Math.round(box.x)}px;top:${Math.round(box.y)}px;width:${Math.round(box.width)}px;height:${Math.round(box.height)}px;`
}

/** the effect's items, laid over the scorebug */
function buildItems(scoreboard: ScoreboardOverlay, data: Omit<TouchdownData, "scoreboardId" | "duration">): Item[] {
    const { sideVariable, stateVariable, fadeVariable } = data
    const bug = getScorebugBox(scoreboard)
    const h = bug.height

    // every item fades out when the state is "out", with the fade time from the fade variable
    const visible = (side: Side | "") => condition([{ id: stateVariable, operator: "isNot", value: "out" }, ...(side ? [{ id: sideVariable, operator: "is" as const, value: side }] : [])])
    const fade = { conditionFade: fadeVariable }
    const items: Item[] = []
    const add = (item: any, side: Side | "" = "") => items.push({ ...item, conditions: { showItem: visible(side) }, actions: fade } as Item)
    const line = (y: number) => boxStyle({ x: bug.x, y, width: bug.width, height: Math.max(3, Math.round(h * 0.035)) })

    ;(["home", "away"] as Side[]).forEach((side) => {
        const color = DEFAULT_COLORS[side as "home" | "away"]
        // team color panel covering the whole bug
        add(
            {
                type: "text",
                style: `${boxStyle(bug)}background:linear-gradient(180deg, ${color} 0%, ${color} 60%, #000000 160%);border-radius:8px;box-shadow:0 0 30px rgba(0,0,0,0.7);animation:fs-td-band 0.45s cubic-bezier(0.2,0.9,0.2,1) both;`,
                align: "",
                lines: text("", "")
            },
            side
        )
    })

    // white flash over the bug
    add({ type: "text", style: `${boxStyle(bug)}background-color:#ffffff;border-radius:8px;opacity:0;animation:fs-td-flash 0.45s ease-out both;`, align: "", lines: text("", "") })

    // gold lines sweeping in along the top and bottom edge
    const gold = "background:linear-gradient(90deg, transparent, #f2c230 20%, #fff3c4 50%, #f2c230 80%, transparent);"
    add({ type: "text", style: `${line(bug.y)}${gold}animation:fs-td-sweep 0.6s 0.1s ease-out both;`, align: "", lines: text("", "") })
    add({ type: "text", style: `${line(bug.y + h - Math.max(3, Math.round(h * 0.035)))}${gold}animation:fs-td-sweep-back 0.6s 0.1s ease-out both;`, align: "", lines: text("", "") })

    // TOUCHDOWN
    add({
        type: "text",
        style: `${boxStyle({ x: bug.x, y: bug.y + h * 0.04, width: bug.width, height: h * 0.64 })}overflow:visible;animation:fs-td-slam 0.6s 0.15s cubic-bezier(0.2,0.9,0.3,1.2) both, fs-td-pulse 1.6s 0.9s ease-in-out 4;`,
        align: "align-items:center;justify-content:center;",
        textFit: "none",
        lines: text("TOUCHDOWN", `font-size:${Math.round(h * 0.56)}px;font-weight:900;font-style:italic;color:#ffffff;letter-spacing:4px;white-space:nowrap;text-shadow:0 4px 0 rgba(0,0,0,0.35), 0 0 26px rgba(255,255,255,0.35);`)
    })

    // team name
    ;(["home", "away"] as Side[]).forEach((side) => {
        const team = findRole(scoreboard, "team", side)
        const teamToken = team ? getFieldToken(team) : side.toUpperCase()
        add(
            {
                type: "text",
                style: `${boxStyle({ x: bug.x, y: bug.y + h * 0.66, width: bug.width, height: h * 0.26 })}animation:fs-td-rise 0.5s 0.45s ease-out both;`,
                align: "align-items:center;justify-content:center;",
                textFit: "none",
                lines: text(teamToken, `font-size:${Math.round(h * 0.2)}px;font-weight:900;color:#f2c230;letter-spacing:${Math.round(h * 0.07)}px;text-transform:uppercase;white-space:nowrap;text-shadow:0 2px 8px rgba(0,0,0,0.6);`)
            },
            side
        )
    })

    return items
}

/** the touchdown overlay for a scoreboard (made once, then edited like any overlay) */
export function createTouchdownEffect(scoreboardId: string) {
    const scoreboard = getScoreboard(scoreboardId) as ScoreboardOverlay | null
    if (!scoreboard) return ""

    const sideVariable = uid()
    const stateVariable = uid()
    const fadeVariable = uid()
    const base = `${scoreboard.name} Touchdown`
    variables.update((a) => {
        a[sideVariable] = { name: `${base} Side`, type: "text", text: "home", enabled: true }
        a[stateVariable] = { name: `${base} State`, type: "text", text: "", enabled: true }
        a[fadeVariable] = { name: `${base} Fade`, type: "number", number: END_FADE_MS, default: END_FADE_MS, step: 50, minValue: 0, maxValue: 5000 }
        return a
    })

    const overlayId = uid()
    const items = buildItems(scoreboard, { sideVariable, stateVariable, fadeVariable })
    overlays.update((a) => {
        a[overlayId] = {
            name: `Touchdown - ${scoreboard.name}`,
            color: null,
            category: null,
            items,
            touchdown: { scoreboardId, duration: DEFAULT_TOUCHDOWN_SECONDS, sideVariable, stateVariable, fadeVariable }
        }
        return a
    })
    return overlayId
}

/** lay the effect out over the scorebug again (e.g. after the bug moved); replaces edits made in the editor */
export function rebuildTouchdownEffect(scoreboardId: string) {
    const scoreboard = getScoreboard(scoreboardId) as ScoreboardOverlay | null
    const effect = getTouchdownEffect(scoreboardId)
    if (!scoreboard) return ""
    if (!effect) return createTouchdownEffect(scoreboardId)

    const items = buildItems(scoreboard, effect.overlay.touchdown)
    overlays.update((a) => {
        if (a[effect.id]) a[effect.id].items = items
        return a
    })
    return effect.id
}

// PLAY / CLEAR

const endTimers: { [overlayId: string]: ReturnType<typeof setTimeout> } = {}
const hideTimers: { [overlayId: string]: ReturnType<typeof setTimeout> } = {}

function setVariables(data: TouchdownData, values: { side?: Side; state?: string; fadeMs?: number }) {
    variables.update((a) => {
        if (values.side !== undefined && a[data.sideVariable]) a[data.sideVariable].text = values.side
        if (values.state !== undefined && a[data.stateVariable]) a[data.stateVariable].text = values.state
        if (values.fadeMs !== undefined && a[data.fadeVariable]) a[data.fadeVariable].number = values.fadeMs
        return a
    })
}

function isOnAir(overlayId: string) {
    return Object.values(get(outputs)).some((output) => output?.out?.overlays?.includes(overlayId))
}

/** the outputs the scoreboard is on, so the effect goes to the same place */
function showWithScoreboard(overlayId: string, scoreboardId: string) {
    const outputIds = Object.keys(get(outputs)).filter((id) => get(outputs)[id]?.enabled && get(outputs)[id]?.out?.overlays?.includes(scoreboardId))
    if (!outputIds.length) return showScoreboard(overlayId)
    outputIds.forEach((outputId) => {
        const current = get(outputs)[outputId]?.out?.overlays || []
        if (!current.includes(overlayId)) setOutput("overlays", [...current, overlayId], false, outputId)
    })
}

function setActive(overlayId: string, side: Side | null) {
    touchdownActive.update((a) => {
        if (side) a[overlayId] = side
        else delete a[overlayId]
        return a
    })
}

/** play the touchdown effect for a side; it fades out by itself after the set duration */
export function triggerTouchdown(scoreboardId: string, side: Side) {
    if (side !== "home" && side !== "away") return
    const overlayId = getTouchdownEffect(scoreboardId)?.id || createTouchdownEffect(scoreboardId)
    const effect = getTouchdownEffect(scoreboardId)
    if (!overlayId || !effect) return

    clearTimeout(endTimers[overlayId])
    clearTimeout(hideTimers[overlayId])

    const start = () => {
        setVariables(effect.overlay.touchdown, { side, state: "on", fadeMs: END_FADE_MS })
        showWithScoreboard(overlayId, scoreboardId)
        setActive(overlayId, side)
        endTimers[overlayId] = setTimeout(() => fadeOut(overlayId, END_FADE_MS), getTouchdownDuration(scoreboardId) * 1000)
    }

    // pressed again while it's up: take it off and start over, so the intro plays again
    if (isOnAir(overlayId)) {
        hideScoreboard(overlayId, true)
        setTimeout(start, 80)
    } else start()
}

function fadeOut(overlayId: string, fadeMs: number) {
    const data = get(overlays)[overlayId]?.touchdown
    clearTimeout(endTimers[overlayId])
    clearTimeout(hideTimers[overlayId])
    setActive(overlayId, null)
    if (!data) return hideScoreboard(overlayId, true)

    setVariables(data, { state: "out", fadeMs })
    // once faded, take it off the output and get ready for the next one
    hideTimers[overlayId] = setTimeout(() => {
        hideScoreboard(overlayId, true)
        setVariables(data, { state: "" })
    }, fadeMs + 80)
}

/** fade the touchdown effect out right away (very fast, for a mistaken press) */
export function clearTouchdown(scoreboardId: string, fadeMs = CLEAR_FADE_MS) {
    const effect = getTouchdownEffect(scoreboardId)
    if (effect) fadeOut(effect.id, fadeMs)
}

/** after a restart/reload a touchdown left on air would stay stuck, so take any off */
export function resetTouchdownsOnStart() {
    const all = get(overlays)
    Object.entries(all).forEach(([id, overlay]) => {
        if (!overlay?.touchdown) return
        if (isOnAir(id)) hideScoreboard(id, true)
        setVariables(overlay.touchdown, { state: "" })
    })
}
