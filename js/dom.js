import {nameFilterPresets, parseFilterParams, serializeFilterParams, serverMatchesFilters} from "filter";
import {LATEST_GS_VERSION, LATEST_VERSION} from "gamestate";
import {debugEnabled, renderDebugRows} from "debug";
import * as util from "util";
import * as gsp from "gsp";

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
 * Store DOM controls here.
 */
export const controls = {}

let servers = [];
let serverByQuery = new Map();
let serverByRowQuery = new Map();
let selectedNameFilter = "all";
let selectedInfoQuery = null;

export function set_servers(nextServers) {
    servers = nextServers;
    serverByQuery = new Map(servers.map(server => [server.data.query, server]));
    serverByRowQuery = new Map(servers.map(server => [util.escapeHtml(server.data.query), server]));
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
                const name = util.escapeHtml(player.name);
                const search = encodeURIComponent(player.name);
                playerRows.push([
                    `<i class="bi bi-steam mr-4"></i><span style="margin-right:8px">${name}</span><a class="steam-name-search" href="https://steamcommunity.com/search/users/#text=%22${search}%22" target="_blank" rel="noopener" aria-label="Search Steam for ${name}"><i class="bi bi-search"></i></a>`,
                    {display: util.formatDuration(moment.duration(Number(player.duration) || 0, "seconds")), num: Number(player.duration) || 0},
                    util.escapeHtml(server.data.name || "Unnamed server"),
                    `<button type="button" data-for="${util.escapeHtml(server.data.query)}" class="btn btn-outline-secondary open-info">Info</button>`,
                ]);
            }
            if (nonSteamCount > 0) {
                nonSteamRows.push([
                    {display: `${server.players}/${util.escapeHtml(server.data.maxPlayers ?? "?")}`, num: server.players},
                    {display: `<i class="bi bi-controller mr-4"></i> ${nonSteamCount}`, num: nonSteamCount},
                    server.row_data[5],
                ]);
            }
        }
        const listedPlayers = playerList?.filter(Boolean).length || 0;
        if (server.players > listedPlayers && !server.is_offline) {
            failedRows.push([
                {display: `${server.players}/${util.escapeHtml(server.data.maxPlayers ?? "?")}`, num: server.players},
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
    refreshSelectedInfo();
}

const statusDescriptions = {
    O: "Offline",
    E: "Empty (0 pop)",
    P: "People (empty)",
    S: "Seeding (3-50)",
    L: "Live (40-91, no queue)",
    F: "Full (92-100, likely queue)",
};

function renderServerInfo(server) {
    const infoModal = document.getElementById("infoModal");
    if (!infoModal || !controls.playerTable) return;

    infoModal.querySelector(".modal-title").textContent = server.data.name || "Unnamed server";
    const query = String(server.data.query ?? "");
    const ip = query.substring(0, query.lastIndexOf(":")) || query;
    const details = [
        `<li><span class="property">Server IP: </span><span class="value">${util.escapeHtml(ip)}</span><ul><li><a target="_blank" rel="noopener" href="https://api.steampowered.com/ISteamApps/GetServersAtAddress/v1/?addr=${encodeURIComponent(ip)}">Search for other servers on the same box (SteamAPI)</a></li><li><a target="_blank" rel="noopener" href="https://www.battlemetrics.com/servers/search?q=%22${encodeURIComponent(ip)}%22&sort=score&status=online">Search for other servers on the same box (BattleMetrics)</a></li></ul></li>`,
        `<li><span class="property">Query Port: </span><span class="value">${util.escapeHtml(query)}</span></li>`,
        `<li><span class="property">Most Likely GSP: </span><span class="value">${util.escapeHtml(gsp.findMostLikely(server))}</span></li>`,
        `<li><span class="property">Status(es): </span><span class="value">${util.escapeHtml(String(server.status || "").split("").map(status => statusDescriptions[status] || status).join(", ") || "Unknown")}</span></li>`,
    ];

    if (!server.is_offline) {
        const decoded = server.gs_decoded;
        const queue = decoded
            ? `<ul><li>(${util.escapeHtml(decoded.currentVip ?? "?")}/${util.escapeHtml(decoded.maxVip ?? "?")}) VIP slots, (${util.escapeHtml(decoded.currentQueue ?? "?")} / ${util.escapeHtml(decoded.maxQueue ?? "?")}) in QUEUE</li></ul>`
            : "";
        details.push(`<li><span class="property">Player Count: </span><span class="value">${util.escapeHtml(server.players)} / ${util.escapeHtml(server.data.maxPlayers ?? "?")}</span>${queue}</li>`);

        const platformCounts = util.countPlayerPlatforms(server.data.player_list, {isOnline: true});
        if (platformCounts) details.push(`<li><span class="property">Platform Count: </span><span class="value"><i class="bi bi-steam mr-4"></i> ${platformCounts.steam} : <i class="bi bi-controller mr-4"></i> ${platformCounts.nonSteam}</span></li>`);

        const mapDisplay = server.map_display
            ? `${server.map_display} — ${server.data.map ?? ""}`
            : server.data.map ?? "?";
        details.push(`<li><span class="property">Current Map: </span><span class="value${server.is_unknown_map ? " unknown_map" : ""}">${util.escapeHtml(mapDisplay)}</span></li>`);
    }

    const rules = Array.isArray(server.data.rules) ? server.data.rules : [];
    if (rules.length) details.push(`<li><span class="property">Game Rules: </span><ul>${rules.map(rule => `<li><small>${util.escapeHtml(rule?.name)}: ${util.escapeHtml(rule?.value)}</small></li>`).join("")}</ul></li>`);
    document.getElementById("additional-info").innerHTML = `<small><ul>${details.join("")}</ul></small>`;

    const playerList = Array.isArray(server.data.player_list) ? server.data.player_list : null;
    const playerRows = playerList ? playerList.filter(player => player && typeof player === "object").map(player => {
        const duration = Number(player.duration) || 0;
        let name;
        if (!player.name) {
            const isNonSteam = Number(player.duration) > 180;
            name = `<small class="text-muted"><i class="bi ${isNonSteam ? "bi-controller" : "bi-steam"} mr-4"></i>Unnamed ${isNonSteam ? "Non-Steam" : "Steam"} Player</small>`;
        } else {
            const safeName = util.escapeHtml(player.name);
            name = `<i class="bi bi-steam mr-4"></i><span style="margin-right:8px">${safeName}</span> <a class="steam-name-search" href="https://steamcommunity.com/search/users/#text=%22${encodeURIComponent(player.name)}%22" target="_blank" rel="noopener" aria-label="Search Steam for ${safeName}"><i class="bi bi-search"></i></a>`;
        }
        return [name, {display: util.formatDuration(moment.duration(duration, "seconds")), num: duration}];
    }) : [];
    controls.playerTable.clear();
    controls.playerTable.rows.add(playerRows).draw(false);
    controls.playerTable.columns.adjust().draw(false);
}

function refreshSelectedInfo() {
    if (!selectedInfoQuery) return;
    const infoModal = document.getElementById("infoModal");
    if (!infoModal?.classList.contains("show")) return;
    const server = serverByQuery.get(selectedInfoQuery);
    if (server) {
        renderServerInfo(server);
        return;
    }

    infoModal.querySelector(".modal-title").textContent = "Server unavailable";
    document.getElementById("additional-info").textContent = "";
    controls.playerTable.clear().draw(false);
    controls.playerTable.columns.adjust().draw(false);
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
        pageLength: -1,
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
        selectedInfoQuery = server.data.query;
        renderServerInfo(server);
        bootstrap.Modal.getOrCreateInstance(infoModal).show();
    });

    const infoModal = document.getElementById("infoModal");
    infoModal.addEventListener("hidden.bs.modal", () => {
        selectedInfoQuery = null;
    });

    const playerSearch = new URLSearchParams(location.search).get("playerSearch");
    if (playerSearch) controls.findPlayerTable.search(playerSearch).draw();
    applyFilters();
    readyState = "ready";
    console.log("Loaded [controls:", controls, "]");
}