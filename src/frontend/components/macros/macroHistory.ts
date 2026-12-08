// Per-value undo for the Macros page: every change to a variable is recorded (whatever made it:
// buttons, typing, the camera reader, ScoreShow, the API), so a selected box can undo its own last change.

import { writable } from "svelte/store"
import { variables } from "../../stores"

type Snapshot = { number?: number; text?: string; enabled?: boolean }
type Entry = { value: Snapshot; tick: number }

const MAX_STEPS = 50
const stacks: { [variableId: string]: Entry[] } = {}
let lastSeen: { [variableId: string]: string } = {}
let tick = 0
let restoring = false
let started = false

/** the box selected on the Macros page (Ctrl/Cmd+Z undoes its last change) */
export const selectedMacroBox = writable<{ scoreboardId: string; key: string } | null>(null)

function snapshot(variable: any): Snapshot {
    return { number: variable?.number, text: variable?.text, enabled: variable?.enabled }
}

export function startMacroHistory() {
    if (started) return
    started = true

    variables.subscribe((all) => {
        // one tick per store update, so values changed together (e.g. possession home/away) undo together
        tick++
        Object.entries(all || {}).forEach(([id, variable]) => {
            const current = JSON.stringify(snapshot(variable))
            const previous = lastSeen[id]
            lastSeen[id] = current
            if (previous === undefined || previous === current || restoring) return

            const stack = (stacks[id] ||= [])
            stack.push({ value: JSON.parse(previous), tick })
            if (stack.length > MAX_STEPS) stack.shift()
        })
    })
}

/** undo the most recent change among these variables, returns false if there was nothing to undo */
export function undoLastChange(variableIds: string[]) {
    const latest = Math.max(-1, ...variableIds.map((id) => stacks[id]?.[stacks[id].length - 1]?.tick ?? -1))
    if (latest < 0) return false

    const restore = variableIds.filter((id) => stacks[id]?.[stacks[id].length - 1]?.tick === latest).map((id) => ({ id, entry: stacks[id].pop()! }))

    restoring = true
    variables.update((a) => {
        restore.forEach(({ id, entry }) => {
            if (a[id]) Object.assign(a[id], entry.value)
        })
        return a
    })
    restoring = false
    return true
}
