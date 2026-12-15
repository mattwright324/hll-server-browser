const commonIgnore = "event, training, test, team17, dev team, devqa, hll playtest";
const euOnly = "$word:eu$, [eu, eu], euro, eu/, /eu, /en, eng/, en/, english, exd, $word:ww$, [taw, wth";
const frOnly = "$word:fr$, fr o, fr -, [fr, fr/, /fr, serveur fr, hllfrance";
const cnOnly = "cn, kook, violet, qq, $regex_cn$";
const gerOnly = "german, ger mic, .de, de/, [ger, ger/, /ger, ger), deut, ger+, ♦ GER, aut, ★ GER, [ GER, GER -";
const spaOnly = "spa o, $word:esp$, hisp, .es, south a, latam";
const rusOnly = "[rus, only ru, russia, /ru, ru/, pkka";
const ausOnly = "$word:au$, .au, /aus, bigd, aust, auss, kiwi, koala, sea region, oceania";
const nlOnly = "[nl, dutch, dll, nl/, /nl";
const otherOnly = "brasil, brazil, portuguese, português, ita, danish, danmark, .dk, $word:dk$, norway, scandin, polish, polski, [pl, $word:pl$, tr";
const asiaOnly = "$word:asia$, asia region";

export const nameFilterPresets = {
    all: {checkIgnore: true, ignore: "", checkOnly: true, only: ""},
    en: {checkIgnore: true, ignore: `${commonIgnore}, ${frOnly}, ${cnOnly}, ${gerOnly}, ${spaOnly}, ${rusOnly}, ${otherOnly}`, checkOnly: true, only: ""},
    "en-us": {checkIgnore: true, ignore: `${commonIgnore}, ${euOnly}, ${frOnly}, ${cnOnly}, ${gerOnly}, ${spaOnly}, ${rusOnly}, ${ausOnly}, ${nlOnly}, ${otherOnly}, ${asiaOnly}`, checkOnly: true, only: ""},
    "en-eu": {checkIgnore: true, ignore: commonIgnore, checkOnly: true, only: euOnly},
    fr: {checkIgnore: true, ignore: commonIgnore, checkOnly: true, only: frOnly},
    cn: {checkIgnore: true, ignore: `${commonIgnore}, ${frOnly}, ${gerOnly}`, checkOnly: true, only: cnOnly},
    ger: {checkIgnore: true, ignore: commonIgnore, checkOnly: true, only: gerOnly},
    spa: {checkIgnore: true, ignore: commonIgnore, checkOnly: true, only: spaOnly},
    rus: {checkIgnore: true, ignore: commonIgnore, checkOnly: true, only: rusOnly},
    aus: {checkIgnore: true, ignore: `${commonIgnore}, ${gerOnly}`, checkOnly: true, only: ausOnly},
    nl: {checkIgnore: true, ignore: `${commonIgnore}, ${gerOnly}`, checkOnly: true, only: nlOnly},
    official: {checkIgnore: true, ignore: commonIgnore, checkOnly: true, only: "$hll_official$"},
    other: {checkIgnore: true, ignore: commonIgnore, checkOnly: true, only: otherOnly},
    custom: {},
};

const chineseName = /[\u3400-\u9fff\ufa0e\ufa0f\ufa11\ufa13\ufa14\ufa1f\ufa21\ufa23\ufa24\ufa27\ufa28\ufa29\u3006\u3007]/;

export function parseFilterParams(search) {
    const params = new URLSearchParams(search);
    const filter = params.get("filter");
    return {
        latestOnly: params.get("latest_only") !== "false",
        hideEmpty: params.get("hide_e") === "true",
        hidePassworded: params.get("hide_pw") !== "false",
        max100: params.get("max_100") !== "false",
        crossplay: params.get("crossplay") === "true" || params.get("crossplay") === "false" ? params.get("crossplay") : "any",
        filter: Object.hasOwn(nameFilterPresets, filter) ? filter : "all",
        ignoreEnabled: params.get("ignore") !== "false",
        ignoreWords: params.get("ignore_words") || "",
        onlyEnabled: params.get("only") !== "false",
        onlyWords: params.get("only_words") || "",
        mapEnabled: params.get("maps") !== "false",
        mapWords: params.get("maps_words") || "",
    };
}

export function serializeFilterParams(settings, baseUrl) {
    const params = new URLSearchParams();
    if (!settings.latestOnly) params.set("latest_only", "false");
    if (settings.hideEmpty) params.set("hide_e", "true");
    if (!settings.hidePassworded) params.set("hide_pw", "false");
    if (!settings.max100) params.set("max_100", "false");
    if (settings.crossplay !== "any") params.set("crossplay", settings.crossplay);
    params.set("filter", settings.filter || "all");
    if (settings.filter === "custom") {
        params.set("ignore", String(settings.ignoreEnabled));
        params.set("ignore_words", (settings.ignoreWords || "").trim().split(/\s*,\s*/).filter(Boolean).join(","));
        params.set("only", String(settings.onlyEnabled));
        params.set("only_words", (settings.onlyWords || "").trim().split(/\s*,\s*/).filter(Boolean).join(","));
    }
    if (!settings.mapEnabled || (settings.mapWords || "").trim()) {
        params.set("maps", String(settings.mapEnabled));
        params.set("maps_words", settings.mapWords.trim().split(/\s*,\s*/).filter(Boolean).join(","));
    }
    const url = new URL(baseUrl);
    url.search = params.toString();
    return url.toString();
}

function termMatches(term, text, server, latestVersion) {
    if (!term) return false;
    if (term === "$regex_cn$") return chineseName.test(text);
    if (term === "$hll_official$") return server.is_official;
    if (term === "$wrong_version$") {
        return Number(server.data?.gameId) !== 686810 ||
            !server.gs_decoded || server.gs_decoded.version !== latestVersion;
    }
    const wordToken = term.match(/^\$word:([^$]+)\$$/);
    if (wordToken) {
        const escaped = wordToken[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`(^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`).test(text);
    }
    return text.includes(term);
}

function matchesAnyTerm(terms, text, server, latestVersion) {
    return terms.split(",").some(value => termMatches(value.trim().toLowerCase(), text, server, latestVersion));
}

export function serverMatchesFilters(server, settings, latestVersion) {
    const data = server.data;
    const name = String(data.name || "").toLowerCase();
    const map = String(server.map_display || data.map || "").toLowerCase();

    if (settings.latestOnly && server.gs_decoded && server.gs_decoded.version !== latestVersion) return false;
    if (settings.hideEmpty && server.players === 0 && !server.is_favorite && !server.is_offline) return false;
    if (settings.hidePassworded && server.is_password_protected) return false;
    if (settings.max100 && Number(data.maxPlayers) !== 100) return false;
    if (settings.ignoreEnabled && matchesAnyTerm(settings.ignoreWords, name, server, latestVersion)) return false;
    if (settings.onlyEnabled && settings.onlyWords.trim() && !matchesAnyTerm(settings.onlyWords, name, server, latestVersion)) return false;
    if (settings.mapEnabled && settings.mapWords.trim() && !matchesAnyTerm(settings.mapWords, map, server, latestVersion)) return false;
    if (settings.crossplay !== "any" && !server.crossplay_is(settings.crossplay)) return false;
    return true;
}