<script lang="ts">
    import { io } from "socket.io-client"

    type Field = { id: string; name: string; type: "number" | "text" | "timer" | "toggle"; value: any; buttons?: number[]; running?: boolean; presets?: string[]; text?: string }
    type Scoreboard = { id: string; name: string; showing: boolean; fields: Field[] }

    const socket = io()

    let connected = false
    let error = ""
    let scoreboards: Scoreboard[] = []
    let activeId = localStorage.getItem("scoreboard_active") || ""

    socket.on("connect", () => {
        connected = true
        error = ""
        emit("GET_SCOREBOARDS")
    })
    socket.on("disconnect", () => (connected = false))

    socket.on("SCOREBOARD", (msg) => {
        if (msg.channel === "SCOREBOARDS") scoreboards = msg.data || []
        else if (msg.channel === "ERROR") error = msg.data?.key === "overLimit" ? `Too many connections (max ${msg.data.max})` : "Error"
    })

    function emit(channel: string, data: any = null) {
        socket.emit("SCOREBOARD", { channel, data })
    }

    $: if (scoreboards.length && !scoreboards.find((a) => a.id === activeId)) activeId = scoreboards[0].id
    $: if (activeId) localStorage.setItem("scoreboard_active", activeId)
    $: active = scoreboards.find((a) => a.id === activeId) || null

    function field(fieldId: string, action: string, value: any = null) {
        if (!active) return
        emit("FIELD", { scoreboardId: active.id, fieldId, action, value })
        if (navigator.vibrate) navigator.vibrate(15)
    }

    function toggle() {
        if (!active) return
        emit("TOGGLE", { scoreboardId: active.id, state: !active.showing })
    }

    function resetAll() {
        if (!active || !confirm(`Reset all values on "${active.name}"?`)) return
        emit("RESET", { scoreboardId: active.id })
    }

    function setNumber(f: Field) {
        const value = prompt(`Set ${f.name}`, String(f.value))
        if (value === null || value.trim() === "" || isNaN(Number(value))) return
        field(f.id, "set", Number(value))
    }

    function setText(f: Field, e: Event) {
        field(f.id, "text", (e.target as HTMLInputElement).value)
    }
</script>

<main>
    <header>
        <h1>Scoreboard</h1>
        <span class="status" class:connected title={connected ? "Connected" : "Disconnected"} />
    </header>

    {#if error}
        <div class="center"><p>{error}</p></div>
    {:else if !connected}
        <div class="center"><p>Connecting to FreeShow…</p></div>
    {:else if !scoreboards.length}
        <div class="center"><p>No scoreboards yet. Create one in FreeShow under Functions → Scoreboards.</p></div>
    {:else}
        {#if scoreboards.length > 1}
            <nav>
                {#each scoreboards as scoreboard (scoreboard.id)}
                    <button class:active={scoreboard.id === activeId} on:click={() => (activeId = scoreboard.id)}>
                        {#if scoreboard.showing}<span class="live" />{/if}
                        {scoreboard.name}
                    </button>
                {/each}
            </nav>
        {/if}

        {#if active}
            <div class="controls">
                <button class="show" class:showing={active.showing} on:click={toggle}>
                    {active.showing ? "● LIVE — Hide" : "Show on output"}
                </button>
                <button class="reset" on:click={resetAll}>Reset</button>
            </div>

            <div class="fields">
                {#each active.fields as f (f.id)}
                    <section class="field {f.type}">
                        <h2>{f.name}</h2>

                        {#if f.type === "number"}
                            {@const buttons = f.buttons?.length ? f.buttons : [1]}
                            <button class="value" on:click={() => setNumber(f)} title="Tap to set a value">{f.value}</button>
                            <div class="buttons">
                                <button class="minus" on:click={() => field(f.id, "add", -Math.abs(buttons[0]))}>−{Math.abs(buttons[0])}</button>
                                {#each buttons as amount}
                                    <button class="plus" on:click={() => field(f.id, "add", amount)}>{amount > 0 ? "+" : ""}{amount}</button>
                                {/each}
                            </div>
                        {:else if f.type === "text"}
                            <input type="text" value={f.value} on:change={(e) => setText(f, e)} placeholder="Text" />
                            {#if f.presets?.length}
                                <div class="presets">
                                    {#each f.presets as preset}
                                        <button class:active={preset === f.value} on:click={() => field(f.id, "text", preset)}>{preset || "—"}</button>
                                    {/each}
                                </div>
                            {/if}
                        {:else if f.type === "toggle"}
                            <div class="buttons">
                                <button class:plus={f.value} on:click={() => field(f.id, "indicator", !f.value)}>{f.value ? `${f.text || ""} ON` : "OFF"}</button>
                            </div>
                        {:else if f.type === "timer"}
                            <div class="value time">{f.value}</div>
                            <div class="buttons">
                                <button class={f.running ? "minus" : "plus"} on:click={() => field(f.id, "toggle")}>{f.running ? "Pause" : "Start"}</button>
                                <button on:click={() => field(f.id, "reset")}>Reset</button>
                            </div>
                        {/if}
                    </section>
                {/each}
            </div>
        {/if}
    {/if}
</main>

<style>
    :global(*) {
        box-sizing: border-box;
        -webkit-tap-highlight-color: transparent;
    }
    :global(body) {
        margin: 0;
        background-color: #242832;
        color: #f0f0ff;
        font-family:
            system-ui,
            -apple-system,
            "Segoe UI",
            Roboto,
            sans-serif;
        user-select: none;
    }

    main {
        min-height: 100vh;
        display: flex;
        flex-direction: column;
    }

    header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        background-color: #191923;
    }
    h1 {
        margin: 0;
        font-size: 1.2em;
    }
    .status {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background-color: #ff4136;
    }
    .status.connected {
        background-color: #2ecc71;
    }

    .center {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 20px;
        opacity: 0.7;
    }

    button {
        font: inherit;
        color: inherit;
        border: none;
        border-radius: 10px;
        background-color: #2f3542;
        cursor: pointer;
        touch-action: manipulation;
    }
    button:active {
        transform: scale(0.97);
        filter: brightness(1.2);
    }

    nav {
        display: flex;
        gap: 6px;
        padding: 8px;
        overflow-x: auto;
    }
    nav button {
        padding: 10px 14px;
        white-space: nowrap;
        display: flex;
        align-items: center;
        gap: 6px;
    }
    nav button.active {
        background-color: #f0008c;
    }
    .live {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background-color: #ff4136;
    }

    .controls {
        display: flex;
        gap: 8px;
        padding: 8px;
    }
    .controls button {
        padding: 16px;
        font-size: 1.1em;
        font-weight: 600;
    }
    .show {
        flex: 1;
        background-color: #2ecc71;
        color: #10141a;
    }
    .show.showing {
        background-color: #ff4136;
        color: #ffffff;
    }

    .fields {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
        gap: 10px;
        padding: 8px;
    }
    .field {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 14px;
        border-radius: 14px;
        background-color: #191923;
    }
    h2 {
        margin: 0;
        text-align: center;
        font-size: 1em;
        text-transform: uppercase;
        letter-spacing: 1px;
        opacity: 0.8;
    }

    .value {
        font-size: 4.5em;
        font-weight: 700;
        text-align: center;
        background: none;
        padding: 0;
        font-variant-numeric: tabular-nums;
    }
    .value.time {
        font-size: 3.8em;
    }

    .buttons {
        display: flex;
        gap: 8px;
    }
    .buttons button {
        flex: 1;
        min-height: 72px;
        font-size: 1.6em;
        font-weight: 700;
    }
    .plus {
        background-color: #1f7a48;
    }
    .minus {
        background-color: #8f2830;
    }

    .presets {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
    }
    .presets button {
        flex: 1 1 auto;
        min-height: 52px;
        padding: 8px 12px;
        font-size: 1.1em;
        font-weight: 600;
        border: 2px solid transparent;
    }
    .presets button.active {
        border-color: #f0008c;
        background-color: #3d2440;
    }

    input {
        width: 100%;
        padding: 14px;
        font: inherit;
        font-size: 1.3em;
        color: inherit;
        background-color: #2f3542;
        border: none;
        border-radius: 10px;
    }
</style>
