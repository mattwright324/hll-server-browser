import {dom_ready, set_servers} from "dom";
import {StatsCounter} from "stats";
import * as util from "util";
import {Server} from "server";

(async function () {
    'use strict';

    try {
        await dom_ready();
    } catch (e) {
        console.error("Failed to initialize:", e)
        return;
    }

    const socket = io('https://hllsb-socket.apps.mattw.io/');
    // const socket = io('localhost:3000');
    const stats = new StatsCounter();
    let lastUpdatedTime = 0;

    socket.on('list-update', message => {
        console.log("Socket [list-update]", message)
        if (!message || !Array.isArray(message.servers)) {
            console.error("Ignoring invalid list-update: servers must be an array");
            return;
        }

        const sortedRecords = util.sortArrayOfObjects(message.servers, [item => String(item?.name || "")]);
        const failures = Array.isArray(message.failures) ? message.failures : [];
        const unknownMaps = new Set(message.unknown_maps && typeof message.unknown_maps === "object" &&
            !Array.isArray(message.unknown_maps) ? Object.keys(message.unknown_maps) : []);
        const nextServers = [];

        stats.reset();
        for (const record of [...sortedRecords, ...failures]) {
            if (!record || typeof record !== "object" || Array.isArray(record) ||
                typeof record.query !== "string" || !record.query.trim()) {
                console.warn("Skipping malformed server record", record);
                continue;
            }
            try {
                const server = new Server(record, unknownMaps);
                nextServers.push(server);
                try {
                    stats.count(server);
                } catch (error) {
                    console.warn(`Could not count statistics for ${record.query}`, error);
                }
            } catch (error) {
                console.warn(`Skipping malformed server ${record.query}`, error);
            }
        }

        document.getElementById("player-stats").innerHTML = stats.to_html();
        set_servers(nextServers);
        lastUpdatedTime = message.time;
    })

    setInterval(function () {
        if (lastUpdatedTime) {
            const diff = moment().diff(moment(lastUpdatedTime));
            const duration = moment.duration(diff);
            const time = util.formatDuration(duration)
            $(".last-updated").text(time + " ago")
        }
    }, 1000);
}());