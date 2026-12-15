import {nameFilterPresets, parseFilterParams, serializeFilterParams, serverMatchesFilters} from "filter";
import {LATEST_GS_VERSION, LATEST_VERSION} from "gamestate";
import {debugEnabled, renderDebugRows} from "debug";
import * as util from "util";

/**
 * Wait for the DOM to be ready.
 * Alternate to $(document).ready()
 */
export const doc_ready =  async () => {
    return new Promise(resolve => {
        if (document.readyState !== "loading") {
            resolve();
        } else {
            document.addEventListener("DOMContentLoaded", resolve);
        }
    })
}

let enabledTooltips = false;

/**
 * Listener to dynamically create tooltips for elements at hover time.
 * Significantly more efficient than creating all tooltips at page load and constantly recreating them on dynamically changing pages.
 */
export function enable_bs_tooltips() {
    if (enabledTooltips) {
        return
    }
    enabledTooltips = true;

    console.log("Enabling dynamic tooltips");

    document.addEventListener('mouseover', function (e) {
        const target = e.target.closest('[data-bs-toggle="tooltip"]');
        if (target && !target.hasAttribute("bs-tt-added")) {
            target.setAttribute("bs-tt-added", true);
            const tooltip = new bootstrap.Tooltip(target);
            tooltip.show();
        }
    })
}

/**
 * Store all DOM elements and controls here.
 */
export const controls = {}
export const elements = {}

let servers = [];
let serverByQuery = new Map();
let serverByRowQuery = new Map();
let selectedNameFilter = "all";

export function set_servers(nextServers) {
    servers = nextServers;
    serverByQuery = new Map(servers.map(server => [server.data.query, server]));
    serverByRowQuery = new Map(servers.map(server => [escapeHtml(server.data.query), server]));
    if (!controls.serverTable) return;

    const rows = servers.map(server => server.refresh_row_data());
    controls.serverTable.clear();
    controls.serverTable.rows.add(rows).draw(false);
    controls.serverTable.columns.adjust().draw(false);

    const playerRows = [];
    const nonSteamRows = [];
    const failedRows = [];
    for (const server of servers) {
        const playerList = Array.isArray(server.data.player_list) ? server.data.player_list : null;
        let nonSteamCount = 0;
        if (playerList) {
            for (const player of playerList.slice(0, server.players)) {
                if (!player) continue;
                if (!player.name && Number(player.duration) > 180) nonSteamCount += 1;
                if (!player.name) continue;
                const name = escapeHtml(player.name);
                const search = encodeURIComponent(player.name);
                playerRows.push([
                    `<i class="bi bi-steam mr-4"></i><span style="margin-right:8px">${name}</span><a class="steam-name-search" href="https://steamcommunity.com/search/users/#text=%22${search}%22" target="_blank" rel="noopener" aria-label="Search Steam for ${name}"><i class="bi bi-search"></i></a>`,
                    {display: util.formatDuration(moment.duration(Number(player.duration) || 0, "seconds")), num: Number(player.duration) || 0},
                    escapeHtml(server.data.name || "Unnamed server"),
                    `<button type="button" data-for="${escapeHtml(server.data.query)}" class="btn btn-outline-secondary open-info">Info</button> <a class="btn btn-outline-primary" href="${escapeHtml(server.connect_url)}">Join</a>`,
                ]);
            }
            if (nonSteamCount > 0) {
                nonSteamRows.push([
                    {display: `${server.players}/${escapeHtml(server.data.maxPlayers ?? "?")}`, num: server.players},
                    {display: `<i class="bi bi-controller mr-4"></i> ${nonSteamCount}`, num: nonSteamCount},
                    server.row_data[5],
                ]);
            }
        }
        const listedPlayers = playerList?.filter(Boolean).length || 0;
        if (server.players > listedPlayers && !server.is_offline) {
            failedRows.push([
                {display: `${server.players}/${escapeHtml(server.data.maxPlayers ?? "?")}`, num: server.players},
                server.row_data[5],
            ]);
        }
    }

    controls.findPlayerTable.clear();
    controls.findPlayerTable.rows.add(playerRows).draw(false);
    controls.winPlayerServerTable.clear();
    controls.winPlayerServerTable.rows.add(nonSteamRows).draw(false);
    controls.failedPlayerServerTable.clear();
    controls.failedPlayerServerTable.rows.add(failedRows).draw(false);
}

function escapeHtml(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

let readyState;
let readyPromise;

/**
 * Extension of doc_ready() to load required DOM elements and controls.
 */
export const dom_ready = async () => {
    if (readyState === 'ready') {
        return;
    }
    if (readyState === 'loading') {
        return readyPromise;
    }
    readyState = 'loading';

    return readyPromise = dom_load();
}

const dom_load = async () => {
    await doc_ready();

    enable_bs_tooltips();

    new ClipboardJS(".clipboard");
    controls.shareLink = document.getElementById("shareLink");

    controls.btnConnectSeeding = document.getElementById("join-seeding");
    controls.btnConnectLive = document.getElementById("join-live");
    controls.checkLatestOnly = document.getElementById("latest-only");
    controls.checkHideEmpty = document.getElementById("hide-empty");
    controls.checkHidePassworded = document.getElementById("hide-passworded");
    controls.checkMax100 = document.getElementById("max-100-only");
    controls.checkIgnoreKeywords = document.getElementById("ignore-keywords");
    controls.ignoreWordsTextbox = document.getElementById("ignoreWords");
    controls.checkOnlyKeywords = document.getElementById("only-keywords");
    controls.onlyWordsTextbox = document.getElementById("onlyWords");
    controls.crossplayEnabled = document.getElementById("crossplayEnabled");
    controls.crossplayAny = document.getElementById("crossplayAny");
    controls.crossplayDisabled = document.getElementById("crossplayDisabled");
    controls.checkMapKeywords = document.getElementById("map-keywords");
    controls.mapWordsTextbox = document.getElementById("mapWords");
    elements.seedingCount = document.getElementById("seeding-count");
    elements.liveCount = document.getElementById("live-count");
    const versionLabel = document.getElementById("ver-text");
    if (versionLabel) versionLabel.textContent = LATEST_VERSION.display;

    controls.serverTable = new DataTable("#server-table", {
        layout: {
            topStart: 'info'
        },
        columns: [
            {
                title: "IP",
                className: "dt-nowrap",
                visible: false
            },
            {
                title: "",
                className: "dt-nowrap",
                sortable: false
            },
            {
                title: "PW",
                type: "num",
                visible: false,
                render: {
                    _: 'display',
                    sort: 'num'
                },
                className: "dt-nowrap dt-center"
            },
            {
                title: "Status",
                type: "num",
                render: {
                    _: 'display',
                    sort: 'num'
                },
                className: "dt-nowrap dt-center"
            },
            {
                title: "Players",
                type: "num",
                className: "dt-nowrap dt-center",
                render: {
                    _: 'display',
                    sort: 'num'
                },
            },
            {title: "Server"},
            {
                title: "<i class='bi bi-award' title='VIP'></i>",
                type: "num",
                className: "dt-nowrap dt-center",
                render: {
                    _: 'display',
                    sort: 'num'
                },
            },
            {
                title: "<i class='bi bi-star-half' title='Favorite'></i>",
                type: "num",
                className: "dt-nowrap dt-center",
                render: {
                    _: 'display',
                    sort: 'num'
                },
            },
        ],
        columnDefs: [{
            "defaultContent": "",
            "targets": "_all"
        }, {
            "width": "100%",
            "targets": 5
        }],
        order: [[7, 'desc'], [3, 'desc'], [4, 'desc'], [5, 'asc']],
        lengthMenu: [[10, 25, 50, 100, 250, -1], [10, 25, 50, 100, 250, "All"]],
        deferRender: true,
        bDeferRender: true,
        pageLength: -1,
        // drawCallback: function (settings) {
        //     var api = this.api();
        //     var rows = api.rows({page: 'current'}).nodes()
        //     var last = null;
        //
        //     api.column(0, {page: 'current'})
        //         .data()
        //         .each(function (ip, i) {
        //             if (last !== ip) {
        //                 const server = ip2server[ip];
        //
        //                 let hex = "", bin = "";
        //                 if (server?.gamestate?.raw && query.hasOwnProperty("debug")) {
        //                     hex = base64ToHex(server?.gamestate?.raw);
        //                     bin = hex2bin(hex);
        //
        //                     let bits = []
        //                     let sections = []
        //                     let descs = []
        //                     let bin2 = bin;
        //
        //                     function readBin(len, desc, color, func) {
        //                         color = color || "cornflowerblue";
        //                         const bitStr = bin2.slice(0, len);
        //                         bits.push(`<td style="color:${color};border:2px dashed ${color};text-wrap: nowrap">${bitStr.split("").reverse().join("").replaceAll(/(\d{4})/g, '$1 ').trim().split("").reverse().join("")}</td>`)
        //                         descs.push(`<td style="color:${color};border:2px dashed ${color}">${desc}</td>`)
        //                         const value = parseInt(bitStr, 2);
        //                         bin2 = bin2.slice(len)
        //                         sections.push(`<td style="color:${color};border:2px dashed ${color}">${func ? func(value) : value}</td>`)
        //                         return value;
        //                     }
        //
        //                     readBin(2, "???", "yellowgreen");
        //                     readBin(2, "_", "gray");
        //                     const gamemode = readBin(4, "Game mode");
        //
        //                     // readBin(1, "_", "gray");
        //                     const foo1 = readBin(8, "???", "yellowgreen");
        //
        //                     readBin(16, "???", "yellowgreen");
        //                     const version = readBin(32, "Build/Version");
        //                     const players = readBin(7, "Players");
        //                     const official = readBin(1, "Official", "cornflowerblue", val => val === 1);
        //
        //                     readBin(1, "_", "gray") === 1;
        //                     const currentVips = readBin(7, "Curr VIP");
        //
        //                     readBin(1, "???", "yellowgreen") === 1;
        //                     const maxVips = readBin(7, "Max VIP");
        //
        //                     readBin(2, "???", "yellowgreen");
        //                     const currentQueue = readBin(3, "Cur Que");
        //                     const maxQueue = readBin(3, "Max Que");
        //
        //                     readBin(4, "???", "yellowgreen");
        //                     const crossplay = readBin(1, "Crss Play", "cornflowerblue", val => val === 1);
        //                     const attackers = readBin(3, "Off. Attk");
        //                     const map = readBin(8, "Map");
        //                     readBin(4, "???", "yellowgreen");
        //                     const timeOfDay = readBin(4, "Time o Day");
        //                     const weather = readBin(8, "Weather");
        //                     readBin(8, "Match Time (Min)");
        //                     readBin(11, "???", "yellowgreen");
        //                     readBin(1, "Dyn Wthr Disabled", "cornflowerblue", val => val === 1);
        //                     readBin(4, "Warmup Time (Min)");
        //                     readBin(8,"???", "yellowgreen");
        //
        //                     readBin(8,"Time?", "yellowgreen");
        //                     readBin(8,"Time?", "yellowgreen");
        //                     readBin(21,"_", "gray");
        //                     readBin(3,"Allies Score");
        //                     readBin(29,"_", "gray");
        //                     readBin(3,"Axis Score");
        //                     readBin(24,"_", "gray");
        //
        //                     if (bin2) {
        //                         readBin(bin2.length, "Remaining", "red")
        //                     }
        //
        //                     // ${bin.replaceAll(/(\d{4})/g, '$1 ')}<br>
        //                     // ${hex.replaceAll(/(\w{2})/g, '$1 ')}<br>
        //
        //                     $(rows).eq(i).after(`<tr>
        //                                 <td colspan="7">
        //                                     <small class="text-muted" style="font-family: Consolas, monospace">
        //                                         <table class="bit-table">
        //                                         <tbody>
        //                                         <tr>${bits.join('')}</tr>
        //                                         <tr>${sections.join('')}</tr>
        //                                         <tr>${descs.join('')}</tr>
        //                                         </tbody>
        //                                         </table>
        //                                         Map & Mode:
        //                                             ${gs.mapDecode[map]}
        //                                             ${gs.modeDecode[gamemode]}
        //                                             ${gamemode === 3 ? gs.offAttackSide[attackers] : ""}
        //                                             ${weather !== 1 ? gs.weatherDecode[weather] : ""}
        //                                             ${timeOfDay !== 1 ? gs.timeOfDayDecode[timeOfDay] : ""}
        //                                         <br>VIP:
        //                                             [${currentVips} / ${maxVips}]
        //                                         <br>Queue:
        //                                             [${currentQueue} / ${maxQueue}]
        //                                     </small>
        //                                 </td>
        //                             </tr>`)
        //
        //                     last = ip;
        //                 }
        //             }
        //         })
        // }
    });

    controls.findPlayerTable = new DataTable("#find-players-table", {
        columns: [
            {
                title: "Player",
                className: "dt-nowrap",
                type: "html"
            },
            {
                title: "Duration",
                type: "num",
                className: "dt-nowrap dt-left",
                render: {
                    _: 'display',
                    sort: 'num'
                },
                searchable: false,
            },
            {
                title: "Server",
                className: "dt-nowrap",
                searchable: false,
            },
            {
                title: "",
                className: "dt-nowrap",
                sortable: false,
                searchable: false,
            },
        ],
        columnDefs: [{
            "defaultContent": "",
            "targets": "_all"
        }, {
            "width": "100%",
            "targets": 2
        }],
        order: [[1, 'desc'], [2, 'desc']],
        lengthMenu: [[10, 25, 50, 100, 250], [10, 25, 50, 100, 250]],
        deferRender: true,
        bDeferRender: true,
    })

    controls.playerTable = new DataTable("#player-table", {
        layout: {topStart: "info"},
        paging: false,
        columns: [
            {title: "Name", className: "dt-nowrap", type: "html"},
            {title: "Duration", type: "num", className: "dt-nowrap", render: {_: "display", sort: "num"}},
        ],
        order: [[1, "desc"], [0, "asc"]],
        pageLength: -1,
        deferRender: true,
    });
    controls.winPlayerServerTable = new DataTable("#winplayer-server-table", {
        layout: {topStart: "info"},
        paging: false,
        columns: [
            {title: "Players", type: "num", className: "dt-nowrap dt-center", render: {_: "display", sort: "num"}},
            {title: "Non-Steam Players", type: "num", className: "dt-nowrap dt-center", render: {_: "display", sort: "num"}},
            {title: "Server", type: "html"},
        ],
        order: [[1, "desc"], [2, "asc"]],
        columnDefs: [{
            "defaultContent": "",
            "targets": "_all"
        }, {
            "width": "100%",
            "targets": 2
        }],
        pageLength: -1,
        deferRender: true,
    });
    controls.failedPlayerServerTable = new DataTable("#failedplayers-server-table", {
        layout: {topStart: "info"},
        paging: false,
        columns: [
            {title: "Players", type: "num", className: "dt-nowrap dt-center", render: {_: "display", sort: "num"}},
            {title: "Server", type: "html"},
        ],
        order: [[0, "desc"], [1, "asc"]],
        columnDefs: [{
            "defaultContent": "",
            "targets": "_all"
        }, {
            "width": "100%",
            "targets": 1
        }],
        pageLength: -1,
        deferRender: true,
    });

    const filterSettings = () => ({
        latestOnly: controls.checkLatestOnly.checked,
        hideEmpty: controls.checkHideEmpty.checked,
        hidePassworded: controls.checkHidePassworded.checked,
        max100: controls.checkMax100.checked,
        crossplay: controls.crossplayEnabled.checked ? "true" : controls.crossplayDisabled.checked ? "false" : "any",
        filter: selectedNameFilter,
        ignoreEnabled: controls.checkIgnoreKeywords.checked,
        ignoreWords: controls.ignoreWordsTextbox.value,
        onlyEnabled: controls.checkOnlyKeywords.checked,
        onlyWords: controls.onlyWordsTextbox.value,
        mapEnabled: controls.checkMapKeywords.checked,
        mapWords: controls.mapWordsTextbox.value,
    });

    const updateShareLink = () => {
        controls.shareLink.value = serializeFilterParams(filterSettings(), `${location.origin}${location.pathname}`);
    };

    const updateQuickJoin = () => {
        const appliedServers = controls.serverTable.rows({search: "applied"}).data().toArray()
            .map(row => serverByRowQuery.get(String(row[0])))
            .filter(server => server && !server.is_offline && Number(server.data.gameId) === 686810 &&
                (!server.gs_decoded || server.gs_decoded.version === LATEST_GS_VERSION));
        const seeding = appliedServers.filter(server => server.status.includes("S"));
        const live = appliedServers.filter(server => server.status.includes("L") ||
            server.is_vip && server.players >= 40 && server.players <= 99);

        controls.btnConnectSeeding.disabled = seeding.length === 0;
        controls.btnConnectLive.disabled = live.length === 0;
        elements.seedingCount.textContent = `${seeding.length} servers`;
        elements.liveCount.textContent = `${live.length} servers`;
        controls.btnConnectSeeding._joinCandidates = seeding;
        controls.btnConnectLive._joinCandidates = live;
    };

    const applyFilters = (updateShare = true) => {
        controls.serverTable.column(2).visible(!controls.checkHidePassworded.checked);
        controls.serverTable.draw();
        if (updateShare) updateShareLink();
    };

    const applyNameFilter = key => {
        const preset = nameFilterPresets[key];
        if (!preset) return;
        selectedNameFilter = key;
        if (key !== "custom") {
            controls.checkIgnoreKeywords.checked = preset.checkIgnore;
            controls.ignoreWordsTextbox.value = preset.ignore;
            controls.checkOnlyKeywords.checked = preset.checkOnly;
            controls.onlyWordsTextbox.value = preset.only;
        }
        document.querySelectorAll(".name-filter").forEach(button => {
            button.classList.toggle("selected", button.dataset.val === key);
            button.setAttribute("aria-pressed", String(button.dataset.val === key));
        });
        applyFilters();
    };

    const initialSettings = parseFilterParams(location.search);
    controls.checkLatestOnly.checked = initialSettings.latestOnly;
    controls.checkHideEmpty.checked = initialSettings.hideEmpty;
    controls.checkHidePassworded.checked = initialSettings.hidePassworded;
    controls.checkMax100.checked = initialSettings.max100;
    controls.crossplayEnabled.checked = initialSettings.crossplay === "true";
    controls.crossplayDisabled.checked = initialSettings.crossplay === "false";
    controls.crossplayAny.checked = initialSettings.crossplay === "any";
    controls.checkIgnoreKeywords.checked = initialSettings.ignoreEnabled;
    controls.ignoreWordsTextbox.value = initialSettings.ignoreWords;
    controls.checkOnlyKeywords.checked = initialSettings.onlyEnabled;
    controls.onlyWordsTextbox.value = initialSettings.onlyWords;
    controls.checkMapKeywords.checked = initialSettings.mapEnabled;
    controls.mapWordsTextbox.value = initialSettings.mapWords;
    selectedNameFilter = initialSettings.filter;
    if (selectedNameFilter !== "custom") applyNameFilter(selectedNameFilter);
    else {
        document.querySelectorAll(".name-filter").forEach(button => {
            button.classList.toggle("selected", button.dataset.val === selectedNameFilter);
            button.setAttribute("aria-pressed", String(button.dataset.val === selectedNameFilter));
        });
    }

    controls.serverTable.search.fixed("server-filters", (searchString, rowData) => {
        const server = serverByRowQuery.get(String(rowData[0]));
        return server ? serverMatchesFilters(server, filterSettings(), LATEST_GS_VERSION) : false;
    });

    controls.serverTable.on("draw.dt", () => {
        document.querySelectorAll(".tooltip").forEach(tooltip => tooltip.remove());
        renderDebugRows(controls.serverTable, serverByRowQuery, debugEnabled(location.search));
        updateQuickJoin();
    });

    document.querySelectorAll(".name-filter").forEach(button => {
        button.addEventListener("click", () => applyNameFilter(button.dataset.val));
    });
    [controls.checkLatestOnly, controls.checkHideEmpty, controls.checkHidePassworded, controls.checkMax100,
        controls.checkMapKeywords,
        controls.crossplayEnabled, controls.crossplayAny, controls.crossplayDisabled].forEach(control => {
        control.addEventListener("change", () => applyFilters());
    });
    [controls.checkIgnoreKeywords, controls.checkOnlyKeywords].forEach(control => {
        control.addEventListener("change", () => {
            selectedNameFilter = "custom";
            document.querySelectorAll(".name-filter").forEach(button => {
                button.classList.toggle("selected", button.dataset.val === "custom");
                button.setAttribute("aria-pressed", String(button.dataset.val === "custom"));
            });
            applyFilters();
        });
    });
    [controls.ignoreWordsTextbox, controls.onlyWordsTextbox].forEach(input => {
        input.addEventListener("input", () => {
            selectedNameFilter = "custom";
            document.querySelectorAll(".name-filter").forEach(button => {
                button.classList.toggle("selected", button.dataset.val === "custom");
                button.setAttribute("aria-pressed", String(button.dataset.val === "custom"));
            });
            applyFilters();
        });
    });
    controls.mapWordsTextbox.addEventListener("input", () => applyFilters());

    document.addEventListener("click", event => {
        const button = event.target.closest(".fav, .vip");
        if (button) {
            const key = button.classList.contains("fav") ? "favorites" : "server_vip";
            const query = button.dataset.for;
            let values = [];
            try {
                const stored = JSON.parse(localStorage.getItem(key) || "[]");
                if (Array.isArray(stored)) values = stored;
            } catch (e) {
                values = [];
            }
            try {
                if (values.includes(query)) values = values.filter(value => value !== query);
                else values.push(query);
                localStorage.setItem(key, JSON.stringify(values));
            } catch (e) {
                return;
            }
            set_servers(servers);
            return;
        }

        const infoButton = event.target.closest(".open-info");
        if (!infoButton) return;
        const server = serverByQuery.get(infoButton.dataset.for);
        if (!server) return;

        const infoModal = document.getElementById("infoModal");
        infoModal.querySelector(".modal-title").textContent = server.data.name || "Unnamed server";
        infoModal.querySelector(".join-link").href = server.connect_url;
        const query = String(server.data.query || "");
        const ip = query.substring(0, query.lastIndexOf(":")) || query;
        const decoded = server.gs_decoded;
        const playerList = Array.isArray(server.data.player_list) ? server.data.player_list : [];
        const listedPlayers = playerList.slice(0, server.players).filter(Boolean);
        const steamCount = listedPlayers.filter(player => player.name || Number(player.duration) <= 180).length;
        const nonSteamCount = listedPlayers.filter(player => !player.name && Number(player.duration) > 180).length;
        const unknownPlatformCount = Math.max(0, server.players - steamCount - nonSteamCount);
        const details = [
            `<li><span class="property">Server IP: </span><span class="value">${escapeHtml(ip)}</span><ul><li><a target="_blank" rel="noopener" href="https://api.steampowered.com/ISteamApps/GetServersAtAddress/v1/?addr=${encodeURIComponent(ip)}">Search Steam for servers on this host</a></li><li><a target="_blank" rel="noopener" href="https://www.battlemetrics.com/servers/search?q=%22${encodeURIComponent(ip)}%22&sort=score&status=online">Search BattleMetrics for this host</a></li></ul></li>`,
            `<li><span class="property">Query: </span><span class="value">${escapeHtml(query)}</span></li>`,
            `<li><span class="property">Status: </span><span class="value">${escapeHtml(server.status)}</span></li>`,
            `<li><span class="property">Players: </span><span class="value">${server.players} / ${escapeHtml(server.data.maxPlayers ?? "?")}</span></li>`,
            `<li><span class="property">Map: </span><span class="value${server.is_unknown_map ? " unknown_map" : ""}">${escapeHtml(server.map_display)} — ${escapeHtml(server.data.map || "")}</span></li>`,
        ];
        if (decoded) {
            details.push(`<li><span class="property">VIP / Queue: </span><span class="value">${escapeHtml(decoded.currentVip ?? "?")}/${escapeHtml(decoded.maxVip ?? "?")} / ${escapeHtml(decoded.currentQueue ?? "?")}/${escapeHtml(decoded.maxQueue ?? "?")}</span></li>`);
        }
        if (server.players > 0) details.push(`<li><span class="property">Listed platforms: </span><span class="value">Steam ${steamCount}, non-Steam ${nonSteamCount}, unknown ${unknownPlatformCount}</span></li>`);
        const rules = Array.isArray(server.data.rules) ? server.data.rules : [];
        if (rules.length) details.push(`<li><span class="property">Game rules:</span><ul>${rules.map(rule => `<li><small>${escapeHtml(rule?.name)}: ${escapeHtml(rule?.value)}</small></li>`).join("")}</ul></li>`);
        document.getElementById("additional-info").innerHTML = `<small><ul>${details.join("")}</ul></small>`;

        controls.playerTable.clear();
        controls.playerTable.rows.add(playerList.map(player => {
            const name = player?.name ? `<i class="bi bi-steam mr-4"></i><span>${escapeHtml(player.name)}</span> <a class="steam-name-search" href="https://steamcommunity.com/search/users/#text=%22${encodeURIComponent(player.name)}%22" target="_blank" rel="noopener" aria-label="Search Steam for ${escapeHtml(player.name)}"><i class="bi bi-search"></i></a>` : `<small class="text-muted"><i class="bi ${Number(player?.duration) > 180 ? "bi-controller" : "bi-steam"} mr-4"></i>Unnamed ${Number(player?.duration) > 180 ? "Non-Steam" : "Steam"} Player</small>`;
            return [name, {display: util.formatDuration(moment.duration(Number(player?.duration) || 0, "seconds")), num: Number(player?.duration) || 0}];
        })).draw(false);
        bootstrap.Modal.getOrCreateInstance(infoModal).show();
    });

    const goToRandomServer = event => {
        const candidates = event.currentTarget._joinCandidates || [];
        if (!candidates.length) return;
        const selected = candidates[Math.floor(Math.random() * candidates.length)];
        location.href = selected.connect_url;
    };
    controls.btnConnectSeeding.addEventListener("click", goToRandomServer);
    controls.btnConnectLive.addEventListener("click", goToRandomServer);

    const playerSearch = new URLSearchParams(location.search).get("playerSearch");
    if (playerSearch) controls.findPlayerTable.search(playerSearch).draw();
    applyFilters();
    readyState = "ready";
    console.log("Loaded [controls:", controls, "] [elements:", elements, "]");
}