// Scoreboard API for Stream Deck / Bitfocus Companion (and anything else that can send an HTTP request).
// Everything can be sent as a plain GET: http://IP:5506/?action=scoreboard_score&side=home&amount=6
// (or POST JSON { "action": "scoreboard_score", "side": "home", "amount": 6 }).
// The scoreboard is picked by id or name with "scoreboard", otherwise the one on screen (or the first one).
// Fields are picked by role ("score", "clock", "down", "quarter", "timeouts", "team"...) + side, or by name.

import { get } from "svelte/store"
import { activeTimers, timers, variables } from "../../stores"
import { addGameStates, adjustClock, callTimeout, removeGameStates, setStateFade, findFieldByName, findRole, findScoreboard, getSideTeamName, getTimeoutSide, hideTimeout, isFinal, isFlagOn, parseClockText, setClock, setFinal, setFlag, setPossession, stepPreset, type Side } from "../drawer/scoreboard/gameControl"
import { changeNumber, getNumberValue, getTimerSeconds, getTimerText, isScoreboardShowing, isTimerRunning, isToggleOn, setNumber, setText, setToggle, timerAction, toggleScoreboard, type ScoreboardOverlay } from "../drawer/scoreboard/scoreboard"
import { undoLastChange } from "../macros/macroHistory"
import { getTickerFont, getTickers, getTickerSpeed, isTickerLabelVisible, setTickerFont, setTickerLabelVisible, setTickerSpeed } from "../drawer/scoreboard/ticker"
import { newGame } from "../drawer/scoreboard/gameSetup"
import { clearTouchdown, getTouchdownEffect, rebuildTouchdownEffect, setTouchdownDuration, touchdownActive, triggerTouchdown } from "../drawer/scoreboard/touchdown"

type Data = { [key: string]: any }
type Result = { ok: boolean; error?: string; [key: string]: any }

function fail(error: string): Result {
    console.warn("Scoreboard API:", error)
    return { ok: false, error }
}

function getSide(value: any): Side {
    const side = String(value ?? "").toLowerCase()
    if (side === "home" || side === "h" || side === "1") return "home"
    if (side === "away" || side === "a" || side === "2" || side === "visitor" || side === "guest") return "away"
    return ""
}

/** "true"/"on"/1 → true, "false"/"off"/0 → false, anything else (or nothing) → null = toggle */
function getState(value: any): boolean | null {
    if (value === true || value === false) return value
    const state = String(value ?? "").toLowerCase()
    if (["true", "on", "1", "show", "yes"].includes(state)) return true
    if (["false", "off", "0", "hide", "no"].includes(state)) return false
    return null
}

function num(value: any) {
    const n = Number(value)
    return value === undefined || value === null || value === "" || isNaN(n) ? null : n
}

function withScoreboard(data: Data, run: (scoreboard: ScoreboardOverlay) => Result | void): Result {
    const scoreboard = findScoreboard(data.scoreboard || data.id || "")
    if (!scoreboard) return fail(data.scoreboard ? `Scoreboard not found: ${data.scoreboard}` : "No scoreboards")
    return run(scoreboard) || { ok: true }
}

function withField(data: Data, fallbackRole: string, run: (scoreboard: ScoreboardOverlay, fieldId: string) => Result | void): Result {
    return withScoreboard(data, (scoreboard) => {
        const side = getSide(data.side)
        const field = findFieldByName(scoreboard, data.field || fallbackRole, side)
        if (!field) return fail(`Field not found: ${data.field || fallbackRole}${side ? ` (${side})` : ""}`)
        return run(scoreboard, field.id)
    })
}

// VALUES

/** add points: { side, amount } (amount can be negative), or set them: { side, value } */
export function scoreboardScore(data: Data) {
    return withField(data, "score", (scoreboard, fieldId) => {
        const value = num(data.value)
        if (value !== null) setNumber(scoreboard.id, fieldId, value)
        else changeNumber(scoreboard.id, fieldId, num(data.amount) ?? 1)
    })
}

/** any number field: { field, side, amount } or { field, side, value } */
export function scoreboardNumber(data: Data) {
    return withField(data, "", (scoreboard, fieldId) => {
        const value = num(data.value)
        if (value !== null) setNumber(scoreboard.id, fieldId, value)
        else changeNumber(scoreboard.id, fieldId, num(data.amount) ?? 1)
    })
}

/** any text field: { field, side, value } */
export function scoreboardText(data: Data) {
    return withField(data, "", (scoreboard, fieldId) => setText(scoreboard.id, fieldId, String(data.value ?? data.text ?? "")))
}

/** a quick value: { field, side, value } or the next/previous one: { field, side, direction: 1 | -1 } (or index, 1 = first) */
export function scoreboardPreset(data: Data, defaultField = "") {
    return withField(data, defaultField, (scoreboard, fieldId) => {
        const field = scoreboard.scoreboard.fields.find((a) => a.id === fieldId)
        const presets = field?.presets || []
        const index = num(data.index)
        if (data.value !== undefined) {
            // match the quick value without caring about case ("final" → "Final")
            const wanted = String(data.value)
            setText(scoreboard.id, fieldId, presets.find((a) => a.toLowerCase() === wanted.toLowerCase()) ?? wanted)
        } else if (index !== null) {
            if (!presets[index - 1] && presets[index - 1] !== "") return fail(`No quick value ${index}`)
            setText(scoreboard.id, fieldId, presets[index - 1])
        } else stepPreset(scoreboard.id, fieldId, num(data.direction) ?? 1, getState(data.wrap) === true)
    })
}

export const scoreboardDown = (data: Data) => scoreboardPreset(data, "down")
export const scoreboardQuarter = (data: Data) => scoreboardPreset(data, "period")
/** timeouts left: { side, direction: 1 } uses one, -1 gives one back, or { side, value / index } */
export const scoreboardTimeouts = (data: Data) => scoreboardPreset(data, "timeouts")

/** an on/off field: { field, side, state } */
export function scoreboardToggle(data: Data) {
    return withField(data, "", (scoreboard, fieldId) => setToggle(scoreboard.id, fieldId, getState(data.state)))
}

/** { side: "home" | "away" | "toggle" | "none" } */
export function scoreboardPossession(data: Data) {
    return withScoreboard(data, (scoreboard) => {
        const value = String(data.side ?? "toggle").toLowerCase()
        setPossession(scoreboard.id, value === "none" || value === "off" ? "none" : getSide(value) || "toggle")
    })
}

// CLOCK

/** { do: "start" | "stop" | "toggle" | "reset" | "set" | "add", time: "8:00" | seconds: 480 } */
export function scoreboardClock(data: Data) {
    return withField(data, "clock", (scoreboard, fieldId) => {
        const action = String(data.do ?? data.command ?? data.mode ?? "toggle").toLowerCase()
        const seconds = data.time !== undefined ? parseClockText(String(data.time)) : num(data.seconds)

        if (action === "start" || action === "play") timerAction(scoreboard.id, fieldId, "play")
        else if (action === "stop" || action === "pause") timerAction(scoreboard.id, fieldId, "pause")
        else if (action === "toggle") timerAction(scoreboard.id, fieldId, "toggle")
        else if (action === "reset") timerAction(scoreboard.id, fieldId, "reset")
        else if (action === "set") {
            if (seconds === null) return fail('Set the clock with "time": "8:00" or "seconds": 480')
            setClock(scoreboard.id, fieldId, seconds)
        } else if (action === "add" || action === "adjust") adjustClock(scoreboard.id, fieldId, seconds ?? 1)
        else return fail(`Unknown clock action: ${action}`)
    })
}

// GAME STATES

export function scoreboardFlag(data: Data) {
    return withScoreboard(data, (scoreboard) => {
        if (!findRole(scoreboard, "flag")) return fail("This scoreboard has no Flag banner yet (Macros > Add Flag / Timeout / Final)")
        setFlag(scoreboard.id, getState(data.state))
    })
}

/** { side } shows TIMEOUT {team} and uses one of their timeouts ("use": false to only show the banner); same side again hides it */
export function scoreboardTimeout(data: Data) {
    return withScoreboard(data, (scoreboard) => {
        if (!findRole(scoreboard, "timeout")) return fail("This scoreboard has no Timeout banner yet (Macros > Add Flag / Timeout / Final)")
        const side = getSide(data.side)
        const state = getState(data.state)
        if (!side || state === false || (state === null && getTimeoutSide(scoreboard) === side)) return hideTimeout(scoreboard.id)
        callTimeout(scoreboard.id, side, getState(data.use) !== false)
    })
}

export function scoreboardFinal(data: Data) {
    return withScoreboard(data, (scoreboard) => setFinal(scoreboard.id, getState(data.state)))
}

// TOUCHDOWN

/** { side } plays the touchdown effect (pressing again while it's up clears it), { state: false } clears it fast, { duration } sets its seconds */
export function scoreboardTouchdown(data: Data) {
    return withScoreboard(data, (scoreboard) => {
        // lay the effect over the scorebug again (replaces edits made in the editor)
        if (getState(data.rebuild) === true) {
            rebuildTouchdownEffect(scoreboard.id)
            return
        }
        const duration = num(data.duration)
        if (duration !== null) setTouchdownDuration(scoreboard.id, duration)

        const effectId = getTouchdownEffect(scoreboard.id)?.id || ""
        const active = !!effectId && !!get(touchdownActive)[effectId]
        const state = getState(data.state)
        const side = getSide(data.side)
        // like the Macros button: pressing while it's up clears it ("state": true always plays it)
        if (state === false || (state === null && active && duration === null)) return clearTouchdown(scoreboard.id)
        if (!side) {
            if (duration !== null) return
            return fail('Give the side that scored: "side": "home" or "away"')
        }
        triggerTouchdown(scoreboard.id, side)
    })
}

export function scoreboardTouchdownClear(data: Data) {
    return withScoreboard(data, (scoreboard) => clearTouchdown(scoreboard.id))
}

// SHOW / HIDE

export function scoreboardVisibility(data: Data, forced: boolean | null = null) {
    return withScoreboard(data, (scoreboard) => toggleScoreboard(scoreboard.id, forced ?? getState(data.state)))
}

/** undo the last change on the scoreboard, or of one field: { field, side } (no side = either side) */
export function scoreboardUndo(data: Data) {
    return withScoreboard(data, (scoreboard) => {
        const side = getSide(data.side)
        let fields = scoreboard.scoreboard.fields
        if (data.field) {
            const sides: Side[] = side ? [side] : ["", "home", "away"]
            fields = sides.map((s) => findFieldByName(scoreboard, data.field, s)).filter((a, i, list) => a && list.indexOf(a) === i) as typeof fields
            if (!fields.length) return fail(`Field not found: ${data.field}`)
        }
        if (!undoLastChange(fields.map((a) => a.variableId || "").filter(Boolean))) return fail("Nothing to undo")
    })
}

export function scoreboardNewGame(data: Data) {
    return withScoreboard(data, (scoreboard) => newGame(scoreboard.id, { home: data.home, away: data.away, keepTeams: getState(data.keepTeams) === true }))
}

// TICKER

/** ticker by id or name; with nothing given: the one on screen, else the first one */
function findTicker(ref = "") {
    const list = getTickers()
    const wanted = String(ref || "").trim().toLowerCase()
    if (wanted) return list.find((a) => a.id === ref) || list.find((a) => a.name.toLowerCase() === wanted) || list.find((a) => a.name.toLowerCase().includes(wanted)) || null
    return list.find((a) => isScoreboardShowing(a.id)) || list[0] || null
}

/** scroll speed in pixels per second: { value: 120 } or { amount: 10 / -10 }, optional { ticker: name/id } */
export function tickerSpeed(data: Data): Result {
    const ticker = findTicker(data.ticker || data.id || "")
    if (!ticker) return fail(data.ticker ? `Ticker not found: ${data.ticker}` : "No tickers")
    const value = num(data.value)
    const current = getTickerSpeed(ticker) || 120
    const speed = value !== null ? value : current + (num(data.amount) ?? 10)
    setTickerSpeed(ticker.id, speed)
    return { ok: true, id: ticker.id, name: ticker.name, speed: Math.max(10, Math.min(1000, speed)) }
}

export function tickerVisibility(data: Data, forced: boolean | null = null): Result {
    const ticker = findTicker(data.ticker || data.id || "")
    if (!ticker) return fail(data.ticker ? `Ticker not found: ${data.ticker}` : "No tickers")
    toggleScoreboard(ticker.id, forced ?? getState(data.state))
    return { ok: true }
}

// SETUP (MCP connector)

/** add the Flag/Timeout banners and FINAL swap: { scoreboard, flag, timeout, final, flagColor, timeoutColor, fadeMs }, or { remove: true } */
export function designScoreboardStates(data: Data): Result {
    return withScoreboard(data, (scoreboard) => {
        if (getState(data.remove) === true) {
            removeGameStates(scoreboard.id)
            return { ok: true, removed: true }
        }
        if (data.fadeMs !== undefined && (scoreboard.scoreboard.finalState || scoreboard.scoreboard.fields.some((a) => a.banner))) setStateFade(scoreboard.id, Number(data.fadeMs))
        return addGameStates(scoreboard.id, {
            flag: getState(data.flag) !== false,
            timeout: getState(data.timeout) !== false,
            final: getState(data.final) !== false,
            flagColor: data.flagColor,
            timeoutColor: data.timeoutColor,
            fadeMs: num(data.fadeMs) ?? undefined
        })
    })
}

// FEEDBACK

/** everything about the scoreboard, with flat keys for Companion variables (home_score, clock, down...) */
export function getScoreboard(data: Data = {}): Result {
    const scoreboard = findScoreboard(data.scoreboard || data.id || "")
    if (!scoreboard) return { ok: false, error: "No scoreboards" }

    const currentVariables = get(variables)
    const currentTimers = get(timers)
    const currentActive = get(activeTimers)
    const values: { [key: string]: any } = {}

    scoreboard.scoreboard.fields.forEach((field) => {
        const key = field.name
            .toLowerCase()
            .replace(/&/g, "and")
            .replace(/[^a-z0-9]+/g, "_")
            .replace(/^_|_$/g, "")
        if (field.type === "number") values[key] = getNumberValue(field, currentVariables)
        else if (field.type === "timer") {
            values[key] = getTimerText(field, currentTimers, currentActive)
            values[`${key}_seconds`] = Math.round(getTimerSeconds(field, currentTimers, currentActive))
            values[`${key}_running`] = isTimerRunning(field, currentActive)
        } else if (field.type === "toggle") values[key] = field.banner === "timeout" ? getTimeoutSide(scoreboard, currentVariables) : isToggleOn(field, currentVariables)
        else values[key] = currentVariables[field.variableId || ""]?.text || ""
    })

    const home = findRole(scoreboard, "possession", "home")
    const away = findRole(scoreboard, "possession", "away")
    values.possession = home && isToggleOn(home, currentVariables) ? "home" : away && isToggleOn(away, currentVariables) ? "away" : ""
    values.flag = isFlagOn(scoreboard)
    values.timeout = getTimeoutSide(scoreboard, currentVariables)
    values.final = isFinal(scoreboard, currentVariables)
    values.showing = isScoreboardShowing(scoreboard.id)
    const touchdownId = getTouchdownEffect(scoreboard.id)?.id || ""
    values.touchdown = (touchdownId && get(touchdownActive)[touchdownId]) || ""
    values.home_name = getSideTeamName(scoreboard, "home")
    values.away_name = getSideTeamName(scoreboard, "away")

    return { ok: true, id: scoreboard.id, name: scoreboard.name, values }
}

/** ticker font: { family: "Arial" } and/or { size: 40 } or { amount: 2 / -2 }, optional { ticker: name/id } */
export function tickerFont(data: Data): Result {
    const ticker = findTicker(data.ticker || data.id || "")
    if (!ticker) return fail(data.ticker ? `Ticker not found: ${data.ticker}` : "No tickers")
    const current = getTickerFont(ticker)
    const changes: { family?: string; size?: number } = {}
    if (typeof data.family === "string") changes.family = data.family
    const size = num(data.size)
    const amount = num(data.amount)
    if (size !== null) changes.size = size
    else if (amount !== null) changes.size = (current.size || 32) + amount
    if (!Object.keys(changes).length) return fail('Give "family" and/or "size" (or "amount")')
    setTickerFont(ticker.id, changes)
    return { ok: true, id: ticker.id, name: ticker.name, ...current, ...changes }
}

/** ticker label box (e.g. SCORES) on/off: { state: true/false } (no state toggles), optional { ticker: name/id } */
export async function tickerLabel(data: Data): Promise<Result> {
    const ticker = findTicker(data.ticker || data.id || "")
    if (!ticker) return fail(data.ticker ? `Ticker not found: ${data.ticker}` : "No tickers")
    const state = getState(data.state)
    const visible = state ?? !isTickerLabelVisible(ticker)
    await setTickerLabelVisible(ticker.id, visible)
    return { ok: true, id: ticker.id, name: ticker.name, labelVisible: visible }
}
