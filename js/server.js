import * as util from "util";
import * as gamestate from "gamestate";

const escapeHtml = value => String(value ?? "").replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");

function storedQueries(key) {
    try {
        const value = typeof localStorage === "undefined" ? null : localStorage.getItem(key);
        const parsed = value ? JSON.parse(value) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

export class Server {
    /**
     * {
     *     gameId: num,
     *     name: string,
     *     map: string,
     *     players: num,
     *     maxPlayers: num,
     *     player_list: [
     *         {
     *             duration: num,
     *             name: string,
     *         },
     *     ],
     *     query: string (ip:query port),
     *     port: num (join port),
     *     visibility: num (0 = public, 1 = password protected),
     *     map_change: string (ISO 8601; present when last map change detected),
     *     last_success: string (ISO 8601; present when query failed),
     *     rules: [
     *         {
     *             name: string,
     *             value: string
     *         },
     *     ],
     *     gamestate: {
     *         raw: string,
     *         bin: string,
     *         decoded: {
     *             currentQueue: num,
     *             currentVip: num,
     *             gamemode: num,
     *             isCrossplay: bool,
     *             isDynWthrDisabled: bool,
     *             isOfficial: bool,
     *             map: num,
     *             matchTimeMin: num,
     *             maxQueue: num,
     *             maxVip: num,
     *             offensiveSide: num,
     *             players: num,
     *             timeOfDay: num,
     *             version: num,
     *             warmupTimeMin: num,
     *             weather: num
     *         }
     *     }
     * }
     * @param {Object} data
     * @param {Set<string>} unknownMaps
     */
    constructor(data, unknownMaps = new Set()) {
        if (!data || typeof data !== "object" || Array.isArray(data)) {
            throw new TypeError("Server data must be an object");
        }
        this.#data = data;
        this.#gs_decoded = this.#data?.gamestate?.decoded;
        this.#is_unknown_map = unknownMaps.has(data.map);

        this.#is_offline = Object.hasOwn(this.#data, "last_success");
        this.#is_password_protected = this.#data.visibility === 1;
        const name = String(this.#data.name ?? "");
        this.#is_official = Boolean(this.#gs_decoded?.isOfficial || name.startsWith("HLL Official"));
        this.#is_dev = Number(this.data?.gameId) !== 686810 ||
            (this.#is_official && !name.startsWith("HLL Official")) ||
            name.includes("DevQA") || name.includes("HLL Dev Team") ||
            name.includes("QA Testing") || name.includes("Playtest");

        const players = this.#data?.players ?? this.#gs_decoded?.players ?? this.#data?.player_list?.length ?? 0;
        this.#players = Number.isFinite(Number(players)) ? Math.max(0, Math.trunc(Number(players))) : 0;

        let status = "";
        if (this.#players <= 0) status += "E"; // Empty
        if (this.#players >= 1 && this.#players < 3) status += "P"; // People (empty)
        if (this.#players >= 3 && this.#players <= 50) status += "S"; // Seeding
        if (this.#players >= 40 && this.#players <= 91) status += "L"; // Live/populated
        if (this.#players > 91) status += "F"; // Full
        if (this.#is_offline) status = "O"; // Offline
        this.#status = status;

        let status_sort = -1;
        if (this.#status.includes("S")) status_sort = 10;
        else if (this.#status.includes("L")) status_sort = 9;
        else if (this.#status.includes("F")) status_sort = 8;
        else if (this.#status.includes("P")) status_sort = 7;
        else if (this.#status.includes("E")) status_sort = 6;
        if (this.#status.includes("O")) status_sort = 0;
        this.#status_sort = status_sort;

        this.#map_display = String(gamestate.determine.mapDisplayName(this) || this.#data.map || "Unknown map");

        try {
            const rules = Array.isArray(data?.rules) ? data.rules : [];
            this.#rules = rules.reduce((a, v) => {
                if (!v || typeof v.name !== "string") return a;
                const value = isNaN(v["value"]) ? v["value"] : parseFloat(v["value"]);
                return ({ ...a, [v["name"]]: value})
            }, {})
        } catch (e) {
            console.warn('Failed to parse rules list')
            this.#rules = {}
        }

        this.#row_data = this.#build_row_data();
    }

    #data;
    #gs_decoded;
    #rules;
    #row_data;

    #players;
    #map_display;
    #status;
    #status_sort;

    #is_offline;
    #is_password_protected;
    #is_official;
    #is_dev;
    #is_unknown_map;

    get data() {
        return this.#data;
    }

    get gs_decoded() {
        return this.#gs_decoded;
    }

    get rules() {
        return this.#rules;
    }

    get row_data() {
        return this.#row_data;
    }

    refresh_row_data() {
        this.#row_data = this.#build_row_data();
        return this.#row_data;
    }

    get map_display() {
        return this.#map_display;
    }

    get is_unknown_map() {
        return this.#is_unknown_map;
    }

    get players() {
        return this.#players;
    }

    get status() {
        return this.#status;
    }

    get is_offline() {
        return this.#is_offline;
    }

    get is_password_protected() {
        return this.#is_password_protected;
    }

    get is_official() {
        return this.#is_official;
    }

    get is_dev() {
        return this.#is_dev;
    }

    get is_favorite() {
        return storedQueries("favorites").includes(this.#data.query);
    }

    get is_vip() {
        return storedQueries("server_vip").includes(this.#data.query);
    }

    #map_image() {
        const name = this.#map_display;

        if (this.#is_offline) return "offline.jpg";

        if (name.includes("Foy")) return "Foy_Day_BG.webp";
        else if (name.includes("du Mont")) return "SMDM_Day_BG.webp";
        else if (name.includes("Hurtgen")) return "Hurtgen_Forest_Day_BG.webp";
        else if (name.includes("Utah")) return "Utah_Day_BG.webp";
        else if (name.includes("Omaha")) return "Omaha_Day_BG.webp";
        else if (name.includes("Eglise")) return "SME_Day_BG.webp";
        else if (name.includes("Purple")) return "PHL_Day_BG.webp";
        else if (name.includes("Hill 400")) return "Hill400_Day_BG.webp";
        else if (name.includes("Carentan")) return "Carentan_Day_BG.webp";
        else if (name.includes("Kursk")) return "Kursk_Day_BG.webp";
        else if (name.includes("Stalin")) return "STA_V2_Day_BG.webp";
        else if (name.includes("Remagen")) return "Remagen_Day_BG.webp";
        else if (name.includes("Kharkov")) return "Kharkov_Day_BG.webp";
        else if (name.includes("Alamein")) return "El_Alamein_Day_BG.webp";
        else if (name.includes("Driel")) return "Driel_Day_BG.webp";
        else if (name.includes("Mortain")) return "Mortain_Day_BG.webp";
        else if (name.includes("Elsenborn")) return "EBR_Day_BG.webp";
        else if (name.includes("Tobruk")) return "TOB_Day_BG.webp";
        else if (name.includes("Smolensk")) return "SMOL_Day_BG.webp";
        else if (name.includes("Juno")) return "JUNO_Day_BG.webp";
        else if (name.includes("Balaton")) return "BAL_Day_BG.webp";

        return "unknown.jpg";
    }

    crossplay_is(enabled) {
        if (Array.isArray(this.#data.rules)) {
            const stringify = JSON.stringify(this.#data.rules);
            if (enabled === "true" && stringify.includes("crossplayenabled") ||
                enabled === "false" && stringify.includes("crossplaydisabled")) {
                return true
            }

            // New crossplay status
            for (let i = 0; i < this.#data.rules.length; i++) {
                const rule = this.#data.rules[i];
                if (rule?.name?.toLowerCase() === "crossplay_b" && String(rule.value).toLowerCase() === enabled) {
                    return true;
                }
            }
        }
        return false;
    }

    #build_row_data() {
        const playerList = Array.isArray(this.#data.player_list) ? this.#data.player_list : [];
        const statusDesc = {
            O: "Offline",
            E: "Empty (0 pop)",
            P: "People (empty)",
            S: "Seeding (3-50)",
            L: "Live (40-91, no queue)",
            F: "Full (92-100, likely queue)",
        }

        const statuses = this.#status.split("");
        const tooltipStatus = []
        for (let i = 0; i < statuses.length; i++) {
            tooltipStatus.push(statusDesc[statuses[i]])
        }

        let tooltipPlayers = ""
        if (this.#players === 0) {
            tooltipPlayers = "Empty"
        } else if (this.#players > 0 && playerList.length === 0) {
            tooltipPlayers = "Failed players query"
        } else if (this.#players > 0 && playerList.length > 0) {
            tooltipPlayers = playerList.slice(0, 7).map(x => x?.name || "").join(", ");

            if (playerList.length > 7) {
                tooltipPlayers += `... and ${playerList.length - 7} more`
            }
        }
        tooltipPlayers = escapeHtml(tooltipPlayers.replaceAll('[', '').replaceAll(']', ''));

        let offline_time = ""
        if (this.#is_offline) {
            const changeTime = moment(this.#data.last_success);
            const duration = moment.duration(moment().diff(changeTime))

            let tooltipText = "Time since last successful query";
            let text = util.formatDuration(duration, true)

            offline_time = `<span data-bs-html="true" data-bs-toggle="tooltip" data-bs-title="${tooltipText || " "}">${text}</span>`
        }

        let runtime = ""
        const timeRemaining = this.#is_offline
            ? null
            : gamestate.getTimeRemainingSeconds(this.#data?.gamestate?.raw);
        if (timeRemaining !== null) {
            const tooltipText = "Game time remaining<br>(reported by gamestate)";
            const text = `${util.formatDuration(moment.duration(timeRemaining, "seconds"), true)} left`;
            runtime = `<span data-bs-html="true" data-bs-toggle="tooltip" data-bs-title="${tooltipText}"><i class="bi bi-clock-history"></i> ${text}</span>`;
        } else if (Object.hasOwn(this.#data, "map_change")) {
            const changeTime = moment(this.#data.map_change);
            const duration = moment.duration(moment().diff(changeTime))
            const warfareEndTime = moment(this.#data.map_change).add(1.5, 'hour')
            const warfareDurationUntilEnd = moment.duration(warfareEndTime.diff(moment()))
            const skirmishEndTime = moment(this.#data.map_change).add(30, 'minute')
            const skirmishDurationUntilEnd = moment.duration(skirmishEndTime.diff(moment()))

            let tooltipText;
            let text;
            if (this.#map_display.includes("Warfare") && duration.asMinutes() <= 92) {
                tooltipText = "Map time remaining<br>(Warfare)"
                text = `${util.formatDuration(warfareDurationUntilEnd, true)} left`
            } else if (this.#map_display.includes("Skirmish") && duration.asMinutes() <= 32) {
                tooltipText = "Map time remaining<br>(Skirmish)"
                text = `${util.formatDuration(skirmishDurationUntilEnd, true)} left`
            } else if (this.#map_display.includes("Offensive") && duration.asMinutes() <= 152) {
                tooltipText = "Map time elapsed<br>(Offensive)"
                text = `${util.formatDuration(duration, true)} elapsed`
            } else {
                tooltipText = "Map time elapsed<br>Same map more than once?"
                text = `<span style="color:darkgoldenrod">${util.formatDuration(duration, true)} elapsed</span>`
            }

            runtime = `<span data-bs-html="true" data-bs-toggle="tooltip" data-bs-title="${tooltipText || " "}"><i class="bi bi-clock-history"></i> ${text}</span>`

            // Server died and the map likely won't change anytime soon
            if (duration.asHours() >= 4 && this.#players === 0) {
                runtime = ""
            }
        }

        let crossplay = ""
        if (Array.isArray(this.#data.rules)) {
            let tooltipText;
            let text;
            if (this.crossplay_is("true")) {
                tooltipText = "Crossplay enabled: Steam+Windows+Epic"
                text = "<span class='crossplay enabled'><i class=\"bi bi-controller\"></i><i class=\"bi bi-check2\"></i></span>"
            } else if (this.crossplay_is("false")) {
                tooltipText = "Crossplay disabled"
                text = "<span class='crossplay disabled'><i class=\"bi bi-controller\"></i><i class=\"bi bi-x-lg\"></i></span>"
            } else {
                tooltipText = "Crossplay unknown"
                text = "<span class='crossplay unknown'><i class=\"bi bi-controller\"></i><i class=\"bi bi-question-lg\"></i></span>"
            }

            crossplay = `<span data-bs-html="true" data-bs-toggle="tooltip" data-bs-title="${tooltipText || " "}">${text}</span>`
        }

        const version = this?.#gs_decoded?.version;
        let wrongVersion = ""
        if (version && gamestate.LATEST_GS_VERSION !== version) {
            let text = `<span class="wrong-version"><i class="bi bi-exclamation-diamond"></i> ${escapeHtml(gamestate.getVersionDisplay(this) || version)}</span>`
            let tooltipText = `Server version does not match latest. This server is not joinable.`
            wrongVersion = `<span data-bs-html="true" data-bs-toggle="tooltip" data-bs-title="${tooltipText || " "}">${text}</span>`
        }

        const diff = gamestate.getChangelistDiff(this);
        let changelistDiff = "";
        if (diff) {
            if (diff > 0) {
                let text = `<span style="color:green"><i class="bi bi-exclamation-diamond"></i> ${diff}</span>`
                let tooltipText = `Changelist build is ahead of latest`
                changelistDiff = `<span data-bs-html="true" data-bs-toggle="tooltip" data-bs-title="${tooltipText || " "}">${text}</span>`
            } else if (diff < 0) {
                let text = `<span style="color:orange"><i class="bi bi-exclamation-diamond"></i> ${diff}</span>`
                let tooltipText = `Changelist build is behind latest`
                changelistDiff = `<span data-bs-html="true" data-bs-toggle="tooltip" data-bs-title="${tooltipText || " "}">${text}</span>`
            }
        }

        let wrongGameId = ""
        if (Number(this.#data.gameId) !== 686810) {
            let text = `<span class="wrong-gameid"><i class="bi bi-exclamation-diamond"></i> ${escapeHtml(this.#data.gameId || "???")}</span>`
            let tooltipText = `Server is not for the base game (686810).`
            wrongGameId = `<span data-bs-html="true" data-bs-toggle="tooltip" data-bs-title="${tooltipText || " "}">${text}</span>`
        }

        const serverDetails = [`<span class="map-name${this.#is_unknown_map ? " unknown_map" : ""}">${escapeHtml(this.#map_display)}</span>`]
        if (offline_time || runtime) {
            serverDetails.push(offline_time || runtime)
        }
        if (crossplay) {
            serverDetails.push(crossplay)
        }
        if (wrongVersion) {
            serverDetails.push(wrongVersion)
        }
        if (changelistDiff) {
            serverDetails.push(changelistDiff)
        }
        if (wrongGameId) {
            serverDetails.push(wrongGameId)
        }

        const serverInfoHtml = `
            <div style="white-space: nowrap; text-overflow: ellipsis; min-width: 100px" class="server-info ${statuses.join(" ")}">
                <div style="display:inline-block; height: 0px">
                    <img class="map-icon ${this.#map_display.includes("Night") ? "night" : ""}" src="./maps/${this.#map_image()}" alt="">
                </div>
                <div style="display:inline-block">
                    ${escapeHtml(this.#data.name || "Unnamed server")}<br>
                    <small class="text-muted">
                        ${serverDetails.join("<span class='separator'></span>")}
                    </small>
                </div>
             </div>`;

        let queueBadge = `<span data-bs-toggle="tooltip" data-bs-title="No gamestate info" data-bs-html="true" class="badge text-bg-dark">?</span>`
        if (this.#gs_decoded && Object.hasOwn(this.#gs_decoded, "currentQueue")) {
            const currentQueue = this.#gs_decoded.currentQueue;
            let badge = 'text-bg-secondary'
            if (currentQueue <= 2) {
                badge = 'text-bg-success'
            }

            if (currentQueue || this.#players > 91) {
                queueBadge = `<sup><span data-bs-toggle="tooltip" data-bs-title="Players in Queue" data-bs-html="true" class="badge ${badge}">${escapeHtml(currentQueue)}/${escapeHtml(this.#gs_decoded.maxQueue ?? "?")}</span></sup>`
            } else {
                queueBadge = ""
            }
        }

        return [
            // 0: serverMap key; hidden
            escapeHtml(this.#data.query),
            // 1: buttons
            `<button type="button" data-for="${escapeHtml(this.#data.query)}" class="btn btn-outline-secondary open-info ${statuses.join(" ")}">Info</button>`,
            // 2: password protected; default hidden
            {
                "display": this.#data.visibility === 1 ? `<i class="bi bi-key-fill ${statuses.join(" ")}" style="color:rgb(255, 193, 7)"></i>` : "",
                "num": this.#data.visibility
            },
            // 3: status s/p/e/f/o
            {
                "display": `<span class="badge ${statuses.join(" ")}" data-bs-toggle="tooltip" data-bs-title="${tooltipStatus.join('<br>') || " "}" data-bs-html="true">
                                             ${this.#status}</span>`,
                "num": this.#status_sort
            },
            // 4: players, max players, queue
            {
                "display": `<span data-bs-toggle="tooltip" data-bs-title="${tooltipPlayers || " "}" class="player-count ${statuses.join(" ")}">${this.#players}/${escapeHtml(this.#data.maxPlayers ?? "?")}</span> ${queueBadge}`,
                "num": this.#players
            },
            // 5: server name and map
            serverInfoHtml,
            // 6: "I have vip here" button
            {
                display: `<button type="button" class="icon-toggle bi ${this.is_vip ? "bi-award-fill selected" : "bi-award"} vip ${statuses.join(" ")}" data-for="${escapeHtml(this.#data.query)}" title="I have VIP here" aria-label="I have VIP on ${escapeHtml(this.#data.name || "this server")}" aria-pressed="${this.is_vip}"></button>`,
                num: () =>  this.is_vip ? 1 : 0
            },
            // 7: favorite button
            {
                display: `<button type="button" class="icon-toggle bi ${this.is_favorite ? "bi-star-fill selected" : "bi-star"} fav ${statuses.join(" ")}" data-for="${escapeHtml(this.#data.query)}" title="Favorite" aria-label="Favorite ${escapeHtml(this.#data.name || "this server")}" aria-pressed="${this.is_favorite}"></button>`,
                num: () => this.is_favorite ? 1 : 0
            }
        ]
    }
}