// Crash recovery for live games: the scoreboard values, game clocks and what's on air are snapshotted
// about every second. If FreeShow crashes (or is killed) the snapshot is restored on the next start,
// with a running clock moved on by the time FreeShow was down. A window reload restores the values too
// (the outputs themselves are kept by keepLiveOutputs.ts). A normal close doesn't restore anything.

import { get } from "svelte/store"
import { getScoreboards } from "../components/drawer/scoreboard/scoreboard"
import { resetTouchdownsOnStart } from "../components/drawer/scoreboard/touchdown"
import { setOutput } from "../components/helpers/output"
import { activeTimers, outputs, overlays, timers, variables } from "../stores"
import { newToast } from "./common"

const KEY = "freeshow_game_snapshot"
const RELOAD_KEY = "freeshow_game_reload"
const MAX_AGE = 6 * 60 * 60 * 1000 // an old snapshot is a different game

interface Snapshot {
    time: number
    clean: boolean // closed/reloaded normally
    variables: { [id: string]: { number?: number; text?: string; enabled?: boolean } }
    timers: { id: string; currentTime: number; paused: boolean }[]
    outputs: { [outputId: string]: string[] } // overlays on air
}

function getGameIds() {
    const variableIds: string[] = []
    const timerIds: string[] = []
    getScoreboards().forEach((scoreboard) => {
        scoreboard.scoreboard.fields.forEach((field) => {
            if (field.variableId) variableIds.push(field.variableId)
            if (field.timerId) timerIds.push(field.timerId)
        })
    })
    return { variableIds, timerIds }
}

function takeSnapshot(clean: boolean): Snapshot {
    const { variableIds, timerIds } = getGameIds()
    const allVariables = get(variables)
    const snapshot: Snapshot = { time: Date.now(), clean, variables: {}, timers: [], outputs: {} }

    variableIds.forEach((id) => {
        const variable = allVariables[id]
        if (variable) snapshot.variables[id] = { number: variable.number, text: variable.text, enabled: variable.enabled }
    })
    get(activeTimers).forEach((timer) => {
        if (timerIds.includes(timer.id) && typeof timer.currentTime === "number") snapshot.timers.push({ id: timer.id, currentTime: timer.currentTime, paused: !!timer.paused })
    })
    Object.entries(get(outputs)).forEach(([id, output]) => {
        // a touchdown effect is a moment, not something to bring back
        const live = (output?.out?.overlays || []).filter((overlayId) => !get(overlays)[overlayId]?.touchdown)
        if (output?.enabled && !output.stageOutput && live.length) snapshot.outputs[id] = live
    })
    return snapshot
}

function write(clean = false) {
    try {
        localStorage.setItem(KEY, JSON.stringify(takeSnapshot(clean)))
    } catch (err) {
        console.warn("Could not save the game snapshot", err)
    }
}

function read(): Snapshot | null {
    try {
        const saved = localStorage.getItem(KEY)
        return saved ? JSON.parse(saved) : null
    } catch {
        return null
    }
}

/** clock value now, moving a running clock on by the time since the snapshot */
function recoveredTime(timerId: string, saved: Snapshot["timers"][number], elapsedSeconds: number) {
    if (saved.paused) return saved.currentTime
    const timer = get(timers)[timerId]
    const start = Number(timer?.start) || 0
    const end = Number(timer?.end) || 0
    if (start < end) return Math.min(end, saved.currentTime + elapsedSeconds)
    return Math.max(end, saved.currentTime - elapsedSeconds)
}

function restore(snapshot: Snapshot, crashed: boolean) {
    const elapsed = Math.max(0, Math.round((Date.now() - snapshot.time) / 1000))

    variables.update((a) => {
        Object.entries(snapshot.variables).forEach(([id, value]) => {
            if (!a[id]) return
            if (value.number !== undefined) a[id].number = value.number
            if (value.text !== undefined) a[id].text = value.text
            if (value.enabled !== undefined) a[id].enabled = value.enabled
        })
        return a
    })

    const allTimers = get(timers)
    const restoredTimers = snapshot.timers.filter((a) => allTimers[a.id])
    if (restoredTimers.length) {
        activeTimers.update((active) => {
            restoredTimers.forEach((saved) => {
                const value = { ...allTimers[saved.id], id: saved.id, currentTime: recoveredTime(saved.id, saved, elapsed), paused: saved.paused }
                const index = active.findIndex((a) => a.id === saved.id)
                if (index > -1) active[index] = value
                else active.push(value)
            })
            return active
        })
    }

    if (!crashed) return

    // put the scoreboards/tickers back on air (only on outputs that are empty)
    let restoredOutputs = 0
    setTimeout(() => {
        const allOverlays = get(overlays)
        Object.entries(snapshot.outputs).forEach(([outputId, overlayIds]) => {
            const output = get(outputs)[outputId]
            if (!output?.enabled || output.out?.overlays?.length) return
            const ids = overlayIds.filter((id) => allOverlays[id])
            if (!ids.length) return
            setOutput("overlays", ids, false, outputId)
            restoredOutputs++
        })
        const minutes = Math.round(elapsed / 60)
        newToast(`Recovered the game after FreeShow closed unexpectedly${minutes ? ` ${minutes} min ago` : ""}: scores, clock${restoredOutputs ? " and graphics on air" : ""} are back.`)
    }, 1500)
}

let started = false
export function startGameRecovery() {
    if (started) return
    started = true

    const reloaded = sessionStorage.getItem(RELOAD_KEY) === "1"
    sessionStorage.removeItem(RELOAD_KEY)

    const snapshot = read()
    if (snapshot && Date.now() - snapshot.time < MAX_AGE) {
        const crashed = !snapshot.clean
        if (crashed || reloaded) restore(snapshot, crashed && !reloaded)
    }

    // a touchdown effect still on air after a reload would be stuck (its timer is gone)
    setTimeout(resetTouchdownsOnStart, 2500)

    // the snapshot is "not clean" while running, so a crash leaves it like that
    let pending: ReturnType<typeof setTimeout> | null = null
    const schedule = () => {
        if (pending) return
        pending = setTimeout(() => {
            pending = null
            write()
        }, 800)
    }
    // give the restore a moment before the first snapshot overwrites it
    setTimeout(() => {
        variables.subscribe(schedule)
        activeTimers.subscribe(schedule)
        outputs.subscribe(schedule)
        // a running clock changes every second without a store update we care about, so also save regularly
        setInterval(() => write(), 3000)
    }, 3000)

    window.addEventListener("beforeunload", () => {
        if (pending) clearTimeout(pending)
        write(true)
        sessionStorage.setItem(RELOAD_KEY, "1")
    })
}
