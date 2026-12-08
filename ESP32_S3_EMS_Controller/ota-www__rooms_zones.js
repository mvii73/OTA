// =========================================================
// STREFY POMIESZCZEN - zakladka "Strefy" na /config/rooms (www/rooms_list.py), ZM001.md 16.7.
// Strefa = pomieszczenia polaczone stale otwartymi przejsciami. GET/PUT /rooms/zones
// (storage/rooms_store.py), temperatury i zadane z GET /rooms/status. Karty stref z kafelkami
// pomieszczen (nazwa, temperatura / zadana); przenoszenie przeciaganiem albo - na ekranie
// dotykowym - dotknieciem kafelka i wyborem strefy. Zmiany zapisuje "Zapisz".
// Pasek doby w karcie: godziny dzisiejszego harmonogramu, w ktorych roznica zadanych pomieszczen
// strefy (z glowica EMS) przekracza limit strefy - przyblizenie jak ems/rooms_heating.py::
// zone_conflicts() (zakresy z obecnoscia jak przy obecnosci).
// =========================================================
(function () {

    var box = document.getElementById("zones-box");
    if (!box) { return; }

    var ERRORS = {
        zone_name_required: "Podaj nazwę strefy.",
        zone_name_duplicate: "Nazwy stref muszą być różne.",
        zone_diff_out_of_range: "Limit różnicy: 0–5 °C.",
        zone_room_not_found: "Pomieszczenie nie istnieje (odśwież stronę).",
        zone_room_twice: "Pomieszczenie może należeć tylko do jednej strefy."
    };

    var state = { rooms: {}, status: {}, zones: [], dirty: false, menuFor: null, seq: 0 };

    function el(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
        });
    }

    function num(v, d) { return v == null || isNaN(v) ? "–" : Number(v).toFixed(d).replace(".", ","); }

    function api(url, method, body) {
        var opts = { method: method || "GET" };
        if (body !== undefined) {
            opts.headers = { "Content-Type": "application/json" };
            opts.body = JSON.stringify(body);
        }
        return fetch(url, opts).then(function (r) { return r.json(); });
    }

    function setStatus(text, error) {
        var s = el("zones-status");
        s.textContent = text || "";
        s.style.color = error ? "var(--danger)" : "var(--text-muted)";
    }

    function hasTrv(room) {
        return !!(room && (room.thermostat_device_id || (room.thermostat_device_ids || []).length));
    }

    // ---------- harmonogram (dzisiejszy dzien tygodnia, co 30 min) ----------

    function minutes(text) {
        var p = String(text || "0:0").split(":");
        return parseInt(p[0], 10) * 60 + parseInt(p[1], 10);
    }

    // zadana z harmonogramu jak przy obecnosci: pierwszy pasujacy zakres, inaczej domyslna
    function targetAt(room, weekday, minute) {
        var list = room.schedule || [];
        for (var i = 0; i < list.length; i++) {
            var r = list[i], a = minutes(r.from), b = minutes(r.to);
            var inside = a < b ? (minute >= a && minute < b) : (minute >= a || minute < b);
            // zakres przez polnoc: czesc po polnocy nalezy do dnia rozpoczecia
            var day = a < b || minute >= a ? weekday : (weekday + 6) % 7;
            if (inside && (!r.days || r.days.indexOf(day) >= 0)) { return Number(r.temp); }
        }
        return Number((room["default"] || {}).temp);
    }

    function dayBar(zone) {
        var members = zone.rooms.map(function (id) { return state.rooms[id]; }).filter(hasTrv);
        if (members.length < 2) {
            return '<div class="zone-hint">Pasek różnic zadanych – potrzebne co najmniej 2 pomieszczenia z głowicą EMS.</div>';
        }
        var wd = (new Date().getDay() + 6) % 7, limit = Number(zone.max_diff_c) + 0.01;
        var cells = "", over = 0;
        for (var m = 0; m < 1440; m += 30) {
            var temps = members.map(function (r) { return targetAt(r, wd, m); });
            var diff = Math.max.apply(null, temps) - Math.min.apply(null, temps);
            var bad = diff > limit;
            if (bad) { over += 30; }
            var hh = ("0" + Math.floor(m / 60)).slice(-2) + ":" + (m % 60 ? "30" : "00");
            cells += '<span class="zone-slot' + (bad ? " zone-slot-bad" : "") + '" title="' + hh + " – różnica zadanych " + num(diff, 1) + ' °C"></span>';
        }
        return '<div class="zone-bar">' + cells + '</div>' +
            '<div class="zone-bar-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>' +
            '<div class="zone-hint">' + (over ? "Dziś " + num(over / 60, 1) + " h z różnicą zadanych ponad limit (zaznaczone)." :
                "Dziś różnica zadanych w limicie przez całą dobę.") + '</div>';
    }

    // ---------- widok ----------

    function chip(id) {
        var room = state.rooms[id] || { name: id }, st = state.status[id] || {};
        var temps = hasTrv(room)
            ? num(st.room_temp, 1) + " / " + num(st.target_temp, 1)
            : (room.free_radiator ? "bez sterowania" : "bez głowicy");
        return '<div class="zone-chip" draggable="true" data-room="' + esc(id) + '" title="Przeciągnij albo dotknij, aby przenieść">' +
            '<span class="zone-chip-name">' + esc(room.name || id) + '</span><span class="zone-chip-temp">' + temps + '</span></div>';
    }

    function maxDiffNow(zone) {
        var t = zone.rooms.filter(function (id) { return hasTrv(state.rooms[id]); })
            .map(function (id) { return (state.status[id] || {}).target_temp; })
            .filter(function (v) { return v != null; });
        return t.length > 1 ? Math.max.apply(null, t) - Math.min.apply(null, t) : null;
    }

    function zoneCard(zone, index) {
        var diff = maxDiffNow(zone);
        var diffText = diff == null ? "" : '<span class="zone-diff' + (diff > Number(zone.max_diff_c) + 0.01 ? " zone-diff-bad" : "") + '">' +
            "Różnica zadanych teraz: " + num(diff, 1) + " °C</span>";
        return '<div class="zone-card" data-index="' + index + '">' +
            '<div class="zone-head">' +
            '<input class="zone-name" data-field="name" data-index="' + index + '" value="' + esc(zone.name) + '" aria-label="Nazwa strefy">' +
            '<label class="zone-limit">Limit różnicy <input type="number" min="0" max="5" step="0.5" data-field="max_diff_c" data-index="' + index + '" value="' + esc(zone.max_diff_c) + '"> °C</label>' +
            '<label class="zone-limit" title="Gdy pomieszczenie strefy grzeje, pozostałe (z głowicą EMS) dostają zadaną nie niższą niż jego zadana minus limit">' +
            '<input type="checkbox" data-field="shared_heating" data-index="' + index + '"' + (zone.shared_heating ? " checked" : "") + '> Wspólne grzanie</label>' +
            '<button type="button" class="maintenance-button maintenance-button-danger" data-remove-zone="' + index + '">Usuń strefę</button>' +
            '</div>' +
            '<div class="zone-drop" data-zone="' + index + '">' + (zone.rooms.length ? zone.rooms.map(chip).join("") :
                '<span class="zone-empty">Przeciągnij tu pomieszczenia</span>') + '</div>' +
            diffText + dayBar(zone) + '</div>';
    }

    function render() {
        var assigned = {};
        state.zones.forEach(function (z) { z.rooms.forEach(function (id) { assigned[id] = true; }); });
        var free = Object.keys(state.rooms).filter(function (id) { return !assigned[id]; })
            .sort(function (a, b) { return (state.rooms[a].name || a).localeCompare(state.rooms[b].name || b); });

        box.innerHTML = state.zones.map(zoneCard).join("") +
            '<div class="zone-card zone-card-free"><div class="zone-head"><strong>Bez strefy</strong></div>' +
            '<div class="zone-drop" data-zone="-1">' + (free.length ? free.map(chip).join("") : '<span class="zone-empty">Wszystkie pomieszczenia są w strefach</span>') + '</div></div>' +
            (state.menuFor ? moveMenu() : "");
        el("zones-save").disabled = !state.dirty;
    }

    function moveMenu() {
        var room = state.rooms[state.menuFor] || {};
        return '<div class="zone-menu" role="dialog"><div class="zone-menu-title">Przenieś „' + esc(room.name || state.menuFor) + '” do:</div>' +
            state.zones.map(function (z, i) { return '<button type="button" class="maintenance-button maintenance-button-secondary" data-move="' + i + '">' + esc(z.name) + '</button>'; }).join("") +
            '<button type="button" class="maintenance-button maintenance-button-secondary" data-move="-1">Bez strefy</button>' +
            '<button type="button" class="maintenance-button" data-move="cancel">Anuluj</button></div>';
    }

    function move(roomId, index) {
        state.zones.forEach(function (z) { z.rooms = z.rooms.filter(function (id) { return id !== roomId; }); });
        if (index >= 0 && state.zones[index]) { state.zones[index].rooms.push(roomId); }
        state.menuFor = null;
        markDirty();
        render();
    }

    function markDirty() {
        state.dirty = true;
        setStatus("Niezapisane zmiany");
    }

    // ---------- zdarzenia ----------

    var dragged = null, dragMoved = false;

    box.addEventListener("dragstart", function (e) {
        var c = e.target.closest && e.target.closest(".zone-chip");
        if (!c) { return; }
        dragged = c.getAttribute("data-room");
        dragMoved = true;
        e.dataTransfer.effectAllowed = "move";
        try { e.dataTransfer.setData("text/plain", dragged); } catch (err) { /* IE */ }
    });
    box.addEventListener("dragend", function () { dragged = null; setTimeout(function () { dragMoved = false; }, 0); });
    box.addEventListener("dragover", function (e) {
        var d = e.target.closest && e.target.closest(".zone-drop");
        if (d && dragged) { e.preventDefault(); d.classList.add("zone-drop-over"); }
    });
    box.addEventListener("dragleave", function (e) {
        var d = e.target.closest && e.target.closest(".zone-drop");
        if (d) { d.classList.remove("zone-drop-over"); }
    });
    box.addEventListener("drop", function (e) {
        var d = e.target.closest && e.target.closest(".zone-drop");
        if (!d || !dragged) { return; }
        e.preventDefault();
        move(dragged, parseInt(d.getAttribute("data-zone"), 10));
    });

    box.addEventListener("click", function (e) {
        var t = e.target;
        var mv = t.getAttribute && t.getAttribute("data-move");
        if (mv !== null && mv !== undefined) {
            if (mv === "cancel") { state.menuFor = null; render(); return; }
            move(state.menuFor, parseInt(mv, 10));
            return;
        }
        var rm = t.getAttribute && t.getAttribute("data-remove-zone");
        if (rm !== null && rm !== undefined) {
            var z = state.zones[parseInt(rm, 10)];
            if (z && confirm("Usunąć strefę „" + z.name + "”? Jej pomieszczenia trafią do „Bez strefy”.")) {
                state.zones.splice(parseInt(rm, 10), 1);
                markDirty();
                render();
            }
            return;
        }
        // dotkniecie kafelka (bez przeciagania) - menu przeniesienia
        var c = t.closest && t.closest(".zone-chip");
        if (c && !dragMoved) {
            state.menuFor = c.getAttribute("data-room");
            render();
        }
    });

    box.addEventListener("change", function (e) {
        var f = e.target.getAttribute("data-field"), i = e.target.getAttribute("data-index");
        if (!f || i === null) { return; }
        var z = state.zones[parseInt(i, 10)];
        if (!z) { return; }
        z[f] = f === "shared_heating" ? e.target.checked
            : (f === "max_diff_c" ? (e.target.value === "" ? 1 : parseFloat(String(e.target.value).replace(",", "."))) : e.target.value);
        markDirty();
        render();
    });

    el("zones-add").addEventListener("click", function () {
        var n = state.zones.length + 1;
        state.zones.push({ id: null, name: "Strefa " + n, max_diff_c: 1, shared_heating: false, rooms: [] });
        markDirty();
        render();
    });

    el("zones-save").addEventListener("click", function () {
        var payload = state.zones.map(function (z) {
            return { id: z.id, name: String(z.name || "").trim(), max_diff_c: z.max_diff_c, shared_heating: !!z.shared_heating, rooms: z.rooms };
        });
        setStatus("Zapisywanie…");
        api("/rooms/zones", "PUT", { zones: payload }).then(function (res) {
            if (res.error) { setStatus(ERRORS[res.error] || ("Błąd: " + res.error), true); return; }
            state.dirty = false;
            fromServer(res.zones || {});
            setStatus("Zapisano");
            render();
        }).catch(function () { setStatus("Błąd zapisu.", true); });
    });

    window.addEventListener("beforeunload", function (e) {
        if (state.dirty) { e.preventDefault(); e.returnValue = ""; }
    });

    // ---------- dane ----------

    function fromServer(zones) {
        state.zones = Object.keys(zones).map(function (id) {
            var z = zones[id];
            return { id: id, name: z.name, max_diff_c: z.max_diff_c, shared_heating: !!z.shared_heating, rooms: (z.rooms || []).slice() };
        }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    }

    function load() {
        return Promise.all([api("/rooms"), api("/rooms/zones"), api("/rooms/status").catch(function () { return {}; })])
            .then(function (res) {
                state.rooms = res[0] || {};
                state.status = res[2] || {};
                fromServer((res[1] || {}).zones || {});
                render();
            })
            .catch(function () { box.innerHTML = '<div class="history-empty">Błąd odczytu stref</div>'; });
    }

    // ---------- zakladki Pomieszczenia / Strefy ----------

    function showTab(tab) {
        Array.prototype.forEach.call(document.querySelectorAll("#rooms-tabs .dev-tab"), function (b) {
            b.classList.toggle("dev-tab-active", b.getAttribute("data-tab") === tab);
        });
        Array.prototype.forEach.call(document.querySelectorAll("[data-pane]"), function (p) {
            p.hidden = p.getAttribute("data-pane") !== tab;
        });
        if (tab === "zones" && !state.loaded) { state.loaded = true; load(); }
    }

    el("rooms-tabs").addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest(".dev-tab");
        if (!b) { return; }
        var tab = b.getAttribute("data-tab");
        if (history.replaceState) { history.replaceState(null, "", tab === "zones" ? "#strefy" : location.pathname); }
        showTab(tab);
    });

    showTab(location.hash === "#strefy" ? "zones" : "rooms");
})();
