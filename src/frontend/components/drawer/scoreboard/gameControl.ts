// Live game controls on top of the scoreboard fields: finding fields by role/name (for Stream Deck/Companion),
// setting and nudging the game clock, and the Flag / Timeout / Final states that fade in and out on the bug.

import { get } from "svelte/store"
import type { Condition, Item, ScoreboardField } from "../../../../types/Show"
import { activeTimers, timers, variables } from "../../../stores"
import { translateText } from "../../../utils/language"
import { clone } from "../../helpers/array"
import { addField, findField, getFieldToken, getScoreboard, getScoreboards, getTimerSeconds, isPossessionField, isScoreboardShowing, isToggleOn, setText, setToggle, updateScoreboard, type ScoreboardOverlay } from "./scoreboard"

export type Side = "home" | "away" | ""

/** "Home Score" → { side: "home", base: "Score" } */
export function splitFieldName(name: string): { side: Side; base: string } {
    const sides: [Side, string[]][] = [
        ["home", ["home", translateText("scoreboard.home").toLowerCase()]],
        ["away", ["away", translateText("scoreboard.away").toLowerCase()]]
    ]
    const lower = name.toLowerCase()
    for (const [side, words] of sides) {
        const word = words.find((w) => lower.startsWith(w + " "))
        if (word) return { side, base: name.slice(word.length + 1).trim() }
    }
    return { side: "", base: name }
}

// FIND

/** scoreboard by id or name; with nothing given: the one on screen, else the first one */
export function findScoreboard(ref = ""): ScoreboardOverlay | null {
    const list = getScoreboards()
    const wanted = String(ref || "").trim().toLowerCase()
    if (wanted) return list.find((a) => a.id === ref) || list.find((a) => a.name.toLowerCase() === wanted) || list.find((a) => a.name.toLowerCase().includes(wanted)) || null
    return list.find((a) => isScoreboardShowing(a.id)) || list[0] || null
}

export type FieldRole = "score" | "team" | "record" | "rank" | "possession" | "timeouts" | "clock" | "period" | "down" | "label" | "flag" | "timeout"
const FINAL_RE = /^final$/i

function roleMatches(field: ScoreboardField, role: FieldRole) {
    const base = splitFieldName(field.name).base.toLowerCase()
    if (role === "score") return field.type === "number"
    if (role === "clock") return field.type === "timer"
    if (role === "possession") return isPossessionField(field)
    if (role === "flag" || role === "timeout") return field.banner === role
    if (field.type !== "text") return false
    if (role === "period") return !!field.presets?.some((a) => FINAL_RE.test(a)) || /quarter|period|half|qtr/.test(base)
    if (role === "timeouts") return /timeout/.test(base)
    if (role === "down") return /down|distance/.test(base)
    if (role === "label") return /label|title|game/.test(base)
    return base.includes(role)
}

/** a field by role ("score", "clock"...) and side, e.g. findRole(sb, "score", "home") */
export function findRole(scoreboard: ScoreboardOverlay, role: FieldRole, side: Side = "") {
    const fields = scoreboard.scoreboard.fields
    const matching = fields.filter((field) => roleMatches(field, role))
    if (!side) return matching.find((a) => !splitFieldName(a.name).side) || matching[0] || null
    return matching.find((a) => splitFieldName(a.name).side === side) || null
}

/** a field by id, exact name, role name ("score") or part of its name; side narrows it down ("home"/"away") */
export function findFieldByName(scoreboard: ScoreboardOverlay, ref: string, side: Side = ""): ScoreboardField | null {
    const fields = scoreboard.scoreboard.fields
    const wanted = String(ref || "").trim().toLowerCase()
    if (!wanted) return null

    const byId = fields.find((a) => a.id === ref)
    if (byId) return byId
    const exact = fields.find((a) => a.name.toLowerCase() === wanted || (side && a.name.toLowerCase() === `${side} ${wanted}`))
    if (exact) return exact

    const roles: FieldRole[] = ["score", "team", "record", "rank", "possession", "timeouts", "clock", "period", "down", "label", "flag", "timeout"]
    const role = roles.find((a) => a === wanted) || (wanted === "quarter" ? "period" : wanted === "time" ? "clock" : null)
    if (role) {
        const field = findRole(scoreboard, role, side)
        if (field) return field
    }

    const partial = fields.filter((a) => a.name.toLowerCase().includes(wanted))
    return (side ? partial.find((a) => splitFieldName(a.name).side === side) : partial[0]) || null
}

export function getSideTeamName(scoreboard: ScoreboardOverlay, side: Side) {
    const team = findRole(scoreboard, "team", side)
    return (team ? get(variables)[team.variableId || ""]?.text : "") || translateText(`scoreboard.${side || "home"}`)
}

// CLOCK

/** "8:30" → 510, "45" → 45, "1:02:03" → 3723 */
export function parseClockText(text: string): number | null {
    const value = String(text ?? "").trim()
    if (!value) return null
    if (!/^[\d:.]+$/.test(value)) return null
    const parts = value.split(":").map(Number)
    if (parts.some((a) => isNaN(a))) return null
    return Math.max(0, Math.round(parts.reduce((total, part) => total * 60 + part, 0)))
}

/** set the clock to an exact time, keeping it running/stopped as it was */
export function setClock(overlayId: string, fieldId: string, seconds: number) {
    const field = findField(overlayId, fieldId)
    const timerId = field?.type === "timer" ? field.timerId : ""
    const timer = timerId ? get(timers)[timerId] : null
    if (!timerId || !timer || isNaN(Number(seconds))) return

    const time = Math.max(0, Math.round(Number(seconds)))
    activeTimers.update((a) => {
        const index = a.findIndex((t) => t.id === timerId)
        if (index < 0) a.push({ ...clone(timer), id: timerId, currentTime: time, paused: true })
        else {
            a[index].currentTime = time
            // the tick works out the new start time from currentTime
            delete a[index].startTime
        }
        return a
    })
}

/** add/remove seconds from the clock (e.g. -1 / +1 to match the stadium clock) */
export function adjustClock(overlayId: string, fieldId: string, seconds: number) {
    const field = findField(overlayId, fieldId)
    if (field?.type !== "timer") return
    setClock(overlayId, fieldId, Math.round(getTimerSeconds(field)) + Number(seconds || 0))
}

// QUICK VALUES

/** go to the next/previous quick value of a text field (e.g. the next down, one timeout used) */
export function stepPreset(overlayId: string, fieldId: string, direction: number, wrap = false) {
    const field = findField(overlayId, fieldId)
    const presets = field?.presets || []
    if (!field || !presets.length) return

    const current = get(variables)[field.variableId || ""]?.text || ""
    const index = presets.indexOf(current)
    let next = index < 0 ? 0 : index + (direction < 0 ? -1 : 1)
    if (wrap) next = (next + presets.length) % presets.length
    else next = Math.max(0, Math.min(presets.length - 1, next))
    setText(overlayId, fieldId, presets[next])
}

/** who has the ball: "home", "away", "toggle" (swap) or "none" */
export function setPossession(overlayId: string, side: Side | "toggle" | "none") {
    const scoreboard = getScoreboard(overlayId) as ScoreboardOverlay | null
    if (!scoreboard) return
    const home = findRole(scoreboard, "possession", "home")
    const away = findRole(scoreboard, "possession", "away")

    if (side === "none") {
        if (home) setToggle(overlayId, home.id, false)
        if (away) setToggle(overlayId, away.id, false)
        return
    }
    if (side === "toggle") side = home && isToggleOn(home) ? "away" : "home"

    const on = side === "home" ? home : away
    const off = side === "home" ? away : home
    if (off) setToggle(overlayId, off.id, false)
    if (on) setToggle(overlayId, on.id, true)
}

// GAME STATES (Flag / Timeout / Final)

export const DEFAULT_FADE_MS = 400

function condition(variableId: string, operator: "is" | "isNot", value: string): Condition {
    return [[[[{ element: "variable", elementId: variableId, operator, value }]]]]
}

type Box = { x: number; y: number; width: number; height: number }

function styleNumber(style: string, key: string) {
    const match = style.match(new RegExp(`(?:^|;)\\s*${key}\\s*:\\s*(-?[\\d.]+)px`))
    return match ? Number(match[1]) : null
}

function itemBox(item: Item): Box | null {
    const style = item.style || ""
    const [x, y, width, height] = ["left", "top", "width", "height"].map((key) => styleNumber(style, key))
    if (x === null || y === null || width === null || height === null) return null
    return { x, y, width, height }
}

function itemText(item: Item) {
    return (item.lines || []).map((line) => (line.text || []).map((text) => text.value).join("")).join("")
}

/** the textbox that shows a field */
function getFieldItemIndex(items: Item[], field: ScoreboardField | null) {
    const token = field ? getFieldToken(field) : ""
    if (!token) return -1
    return items.findIndex((item) => (item.type || "text") === "text" && itemText(item).includes(token))
}

function fontFamilyOf(item: Item | undefined) {
    const style = item?.lines?.[0]?.text?.[0]?.style || ""
    return style.match(/font-family:[^;]+;/)?.[0] || ""
}

function bannerItem(state: string, value: string, box: Box, background: string, color: string, fontFamily: string, showWhen: Condition, fadeMs: number): Item {
    const fontSize = Math.max(12, Math.round(box.height * 0.72))
    return {
        type: "text",
        style: `left:${Math.round(box.x)}px;top:${Math.round(box.y)}px;width:${Math.round(box.width)}px;height:${Math.round(box.height)}px;background-color:${background};border-radius:4px;padding:0 6px;`,
        align: "align-items:center;justify-content:center;",
        textFit: "shrinkToFit",
        lines: [{ align: "text-align: center;", text: [{ style: `font-size:${fontSize}px;font-weight:bold;color:${color};white-space:nowrap;letter-spacing:1px;${fontFamily}`, value }] }],
        conditions: { showItem: showWhen },
        actions: { conditionFade: fadeMs },
        scoreboardState: state
    } as any
}

export function getPeriodField(scoreboard: ScoreboardOverlay) {
    return findRole(scoreboard, "period")
}
function getFinalValue(field: ScoreboardField) {
    return field.presets?.find((a) => FINAL_RE.test(a)) || "Final"
}

export function hasGameStates(scoreboard: ScoreboardOverlay) {
    return !!scoreboard.scoreboard.finalState || scoreboard.scoreboard.fields.some((a) => a.banner)
}

export interface GameStateOptions {
    flag?: boolean
    timeout?: boolean
    final?: boolean
    flagColor?: string
    timeoutColor?: string
    fadeMs?: number
}

/**
 * add the Flag and Timeout banners (over the down & distance box, or above the clock)
 * and the FINAL state (swaps the clock, quarter and down for FINAL when the quarter is set to Final)
 */
export function addGameStates(overlayId: string, options: GameStateOptions = {}) {
    const scoreboard = getScoreboard(overlayId) as ScoreboardOverlay | null
    if (!scoreboard) return { ok: false, error: "Scoreboard not found" }

    const fadeMs = Math.max(0, Number(options.fadeMs ?? scoreboard.scoreboard.fadeMs ?? DEFAULT_FADE_MS))
    const items = scoreboard.items
    const down = findRole(scoreboard, "down")
    const clock = findRole(scoreboard, "clock")
    const period = getPeriodField(scoreboard)

    const downIndex = getFieldItemIndex(items, down)
    const clockIndex = getFieldItemIndex(items, clock)
    const periodIndex = getFieldItemIndex(items, period)
    const anchor = items[downIndex] || items[clockIndex]
    const anchorBox = anchor ? itemBox(anchor) : null
    const fontFamily = fontFamilyOf(anchor)
    const added: string[] = []

    // FLAG
    if (options.flag !== false && !findRole(scoreboard, "flag") && anchorBox) {
        const fieldId = addField(overlayId, "toggle", "Flag", { text: "FLAG", enabled: false, box: anchorBox })
        updateScoreboard(overlayId, (overlay) => {
            const field = overlay.scoreboard.fields.find((a) => a.id === fieldId)
            if (!field) return
            field.banner = "flag"
            // replace the plain textbox addField made with the banner
            overlay.items.pop()
            overlay.items.push(bannerItem("flag", "FLAG", anchorBox, options.flagColor || "#FFD100", "#000000", fontFamily, condition(field.variableId!, "isNot", ""), fadeMs))
        })
        added.push("flag")
    }

    // TIMEOUT: the toggle's text is the side that called it, each side has its own banner with its team name
    if (options.timeout !== false && !findRole(scoreboard, "timeout") && anchorBox) {
        const fieldId = addField(overlayId, "toggle", "Timeout", { text: "home", enabled: false, box: anchorBox })
        const current = getScoreboard(overlayId) as ScoreboardOverlay
        const teamToken = (side: Side) => {
            const team = findRole(current, "team", side)
            return team ? getFieldToken(team) : translateText(`scoreboard.${side}`).toUpperCase()
        }
        updateScoreboard(overlayId, (overlay) => {
            const field = overlay.scoreboard.fields.find((a) => a.id === fieldId)
            if (!field) return
            field.banner = "timeout"
            overlay.items.pop()
            ;(["home", "away"] as Side[]).forEach((side) => {
                const item = bannerItem(`timeout_${side}`, "TIMEOUT ", anchorBox, options.timeoutColor || "#C8102E", "#FFFFFF", fontFamily, condition(field.variableId!, "is", side), fadeMs)
                item.lines![0].text.push({ ...item.lines![0].text[0], value: teamToken(side) })
                overlay.items.push(item)
            })
        })
        added.push("timeout")
    }

    // FINAL
    if (options.final !== false && period && !scoreboard.scoreboard.finalState) {
        const finalValue = getFinalValue(period)
        const hideIndexes = [downIndex, clockIndex, periodIndex].filter((i) => i > -1)
        const boxes = [clockIndex, periodIndex]
            .filter((i) => i > -1)
            .map((i) => itemBox(items[i]))
            .filter(Boolean) as Box[]
        const finalBox = boxes.length ? boxes.reduce((a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.max(a.x + a.width, b.x + b.width) - Math.min(a.x, b.x), height: Math.max(a.y + a.height, b.y + b.height) - Math.min(a.y, b.y) })) : anchorBox

        if (finalBox) {
            updateScoreboard(overlayId, (overlay) => {
                const notFinal = condition(period.variableId!, "isNot", finalValue)
                hideIndexes.forEach((i) => {
                    const item = overlay.items[i] as any
                    if (!item || item.conditions?.showItem) return
                    item.conditions = { ...(item.conditions || {}), showItem: notFinal }
                    item.actions = { ...(item.actions || {}), conditionFade: fadeMs }
                })
                const item = bannerItem("final", "FINAL", finalBox, "transparent", "#FFFFFF", fontFamilyOf(overlay.items[clockIndex]) || fontFamily, condition(period.variableId!, "is", finalValue), fadeMs)
                item.style = item.style!.replace("background-color:transparent;", "")
                item.lines![0].text[0].style = item.lines![0].text[0].style.replace(/font-size:\d+px/, `font-size:${Math.round(finalBox.height * 0.55)}px`)
                overlay.items.push(item)
                overlay.scoreboard.finalState = true
            })
            added.push("final")
        }
    }

    updateScoreboard(overlayId, (overlay) => {
        overlay.scoreboard.fadeMs = fadeMs
    })

    if (!added.length && !anchorBox) return { ok: false, error: "Couldn't find the down & distance or clock textbox to place the banners on" }
    return { ok: true, added }
}

/** remove the Flag/Timeout banners and the FINAL swap again */
export function removeGameStates(overlayId: string) {
    const scoreboard = getScoreboard(overlayId) as ScoreboardOverlay | null
    if (!scoreboard) return
    const bannerFields = scoreboard.scoreboard.fields.filter((a) => a.banner)
    const period = getPeriodField(scoreboard)

    updateScoreboard(overlayId, (overlay) => {
        overlay.items = overlay.items.filter((item: any) => !item.scoreboardState)
        if (period) {
            const notFinal = JSON.stringify(condition(period.variableId!, "isNot", getFinalValue(period)))
            overlay.items.forEach((item: any) => {
                if (JSON.stringify(item.conditions?.showItem) !== notFinal) return
                delete item.conditions.showItem
                if (!Object.keys(item.conditions).length) delete item.conditions
                if (item.actions) delete item.actions.conditionFade
            })
        }
        overlay.scoreboard.fields = overlay.scoreboard.fields.filter((a) => !a.banner)
        delete overlay.scoreboard.finalState
    })

    variables.update((a) => {
        bannerFields.forEach((field) => delete a[field.variableId || ""])
        return a
    })
}

/** set how long the state banners take to fade in/out */
export function setStateFade(overlayId: string, ms: number) {
    const fadeMs = Math.max(0, Math.min(5000, Math.round(Number(ms) || 0)))
    updateScoreboard(overlayId, (overlay) => {
        overlay.scoreboard.fadeMs = fadeMs
        overlay.items.forEach((item: any) => {
            if (item.actions?.conditionFade !== undefined) item.actions.conditionFade = fadeMs
        })
    })
}

export function isFlagOn(scoreboard: ScoreboardOverlay, _updater: any = null) {
    const field = findRole(scoreboard, "flag")
    return !!field && isToggleOn(field)
}

export function setFlag(overlayId: string, state: boolean | null = null) {
    const scoreboard = getScoreboard(overlayId) as ScoreboardOverlay | null
    const field = scoreboard ? findRole(scoreboard, "flag") : null
    if (field) setToggle(overlayId, field.id, state)
}

/** which side's timeout banner is up ("" = none) */
export function getTimeoutSide(scoreboard: ScoreboardOverlay, updater = get(variables)): Side {
    const field = findRole(scoreboard, "timeout")
    if (!field) return ""
    const variable = updater[field.variableId || ""]
    if (!variable || variable.enabled === false) return ""
    return variable.text === "away" ? "away" : "home"
}

/** show "TIMEOUT {team}"; useTimeout also takes one off that team's timeouts left */
export function callTimeout(overlayId: string, side: Side, useTimeout = true) {
    const scoreboard = getScoreboard(overlayId) as ScoreboardOverlay | null
    if (!scoreboard || (side !== "home" && side !== "away")) return
    const field = findRole(scoreboard, "timeout")
    if (field) {
        setText(overlayId, field.id, side)
        setToggle(overlayId, field.id, true)
    }
    if (!useTimeout) return
    const timeouts = findRole(scoreboard, "timeouts", side)
    if (timeouts) stepPreset(overlayId, timeouts.id, 1)
}

export function hideTimeout(overlayId: string) {
    const scoreboard = getScoreboard(overlayId) as ScoreboardOverlay | null
    const field = scoreboard ? findRole(scoreboard, "timeout") : null
    if (field) setToggle(overlayId, field.id, false)
}

export function isFinal(scoreboard: ScoreboardOverlay, updater = get(variables)) {
    const period = getPeriodField(scoreboard)
    return !!period && FINAL_RE.test(updater[period.variableId || ""]?.text || "")
}

/** set the quarter to Final (or back to the quarter it was before) */
export function setFinal(overlayId: string, state: boolean | null = null) {
    const scoreboard = getScoreboard(overlayId) as ScoreboardOverlay | null
    const period = scoreboard ? getPeriodField(scoreboard) : null
    if (!scoreboard || !period) return

    const current = get(variables)[period.variableId || ""]?.text || ""
    const final = isFinal(scoreboard)
    const newState = state ?? !final
    if (newState === final) return

    if (newState) {
        updateScoreboard(overlayId, (overlay) => {
            overlay.scoreboard.lastPeriod = current
        })
        setText(overlayId, period.id, getFinalValue(period))
    } else {
        const presets = (period.presets || []).filter((a) => !FINAL_RE.test(a))
        setText(overlayId, period.id, scoreboard.scoreboard.lastPeriod || presets[presets.length - 1] || "")
    }
}

