import {decode, determine} from "gamestate";

const escapeHtml = value => String(value ?? "?").replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");

export function debugEnabled(search) {
    return new URLSearchParams(search).has("debug");
}

export function renderDebugRows(table, servers, enabled) {
    document.querySelectorAll("#server-table .gamestate-debug-row").forEach(row => row.remove());
    if (!enabled) return;

    const columnCount = table.columns().visible().toArray().filter(Boolean).length;
    table.rows({page: "current"}).every(function () {
        const server = servers.get(String(this.data()[0]));
        const raw = server?.data?.gamestate?.raw;
        if (typeof raw !== "string" || !raw) return;

        try {
            atob(raw);
        } catch (error) {
            return;
        }

        const decoded = decode(raw);
        const state = decoded.decoded;
        const map = determine.mapDisplayName({gs_decoded: state}) || server.map_display;
        const row = document.createElement("tr");
        row.className = "gamestate-debug-row";
        row.innerHTML = `<td colspan="${columnCount}"><small class="text-muted" style="font-family: Consolas, monospace">
            <table class="bit-table"><tbody><tr>${decoded.bits.join("")}</tr>
            <tr>${decoded.sections.join("")}</tr><tr>${decoded.descs.join("")}</tr></tbody></table>
            Map &amp; Mode: ${escapeHtml(map)}<br>
            VIP: [${escapeHtml(state.currentVip)} / ${escapeHtml(state.maxVip)}]<br>
            Queue: [${escapeHtml(state.currentQueue)} / ${escapeHtml(state.maxQueue)}]
        </small></td>`;
        this.node().after(row);
    });
}