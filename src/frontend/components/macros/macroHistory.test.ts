import { get } from "svelte/store"
import { describe, expect, it } from "vitest"
import { variables } from "../../stores"
import { startMacroHistory, undoLastChange } from "./macroHistory"

describe("macro history", () => {
    it("undoes the last change of a box, and values changed together undo together", () => {
        variables.set({ home: { name: "Home", type: "number", number: 0 }, away: { name: "Away", type: "number", number: 0 }, pos_h: { name: "PH", type: "text", text: "●", enabled: true }, pos_a: { name: "PA", type: "text", text: "●", enabled: false } } as any)
        startMacroHistory()

        const setNumber = (id: string, n: number) => variables.update((a: any) => ((a[id].number = n), a))
        setNumber("home", 3)
        setNumber("home", 10)
        setNumber("away", 7)

        // score box (home + away): undoes the latest change (away)
        expect(undoLastChange(["home", "away"])).toBe(true)
        expect((get(variables) as any).away.number).toBe(0)
        expect((get(variables) as any).home.number).toBe(10)

        // then home step by step
        undoLastChange(["home", "away"])
        expect((get(variables) as any).home.number).toBe(3)
        undoLastChange(["home", "away"])
        expect((get(variables) as any).home.number).toBe(0)
        expect(undoLastChange(["home", "away"])).toBe(false)

        // possession: both toggles flipped in one update are restored together
        variables.update((a: any) => ((a.pos_h.enabled = false), (a.pos_a.enabled = true), a))
        undoLastChange(["pos_h", "pos_a"])
        expect((get(variables) as any).pos_h.enabled).toBe(true)
        expect((get(variables) as any).pos_a.enabled).toBe(false)

        // the undo itself is not recorded as a new change
        expect(undoLastChange(["pos_h", "pos_a"])).toBe(false)
    })
})
