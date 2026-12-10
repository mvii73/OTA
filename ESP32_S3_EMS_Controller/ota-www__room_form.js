// Dwa ekrany pomieszczenia (www/room_form.py) z jednym skryptem:
// Konfiguracja pomieszczenia (/config/rooms/form) i Harmonogram ogrzewania
// pomieszczenia (/config/rooms/schedule, jest #schedule-list). Kazdy zapisuje
// TYLKO swoje pola - reszta pomieszczenia z odczytu GET /rooms/<id>
// (PUT przyjmuje cale pomieszczenie, storage/rooms_store.py).
(function () {

    function el(id) { return document.getElementById(id); }

    function getQueryParam(name) {
        return new URLSearchParams(window.location.search).get(name);
    }

    function api(url, method, body) {
        var opts = { method: method || "GET" };

        if (body !== undefined) {
            opts.headers = { "Content-Type": "application/json" };
            opts.body = JSON.stringify(body);
        }

        return fetch(url, opts).then(function (r) { return r.json(); });
    }

    function setStatus(text, isError) {
        var elm = el("room-form-status");
        elm.textContent = text;
        elm.className = "settings-message " + (isError ? "error" : "success");
    }

    function escapeHtml(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c];
        });
    }

    var DAY_NAMES = ["pn", "wt", "śr", "cz", "pt", "sb", "nd"];

    // typy glowic Zigbee - jak THERMOSTAT_TYPES w www/zigbee_config.js
    // (drivers/thermostat.py::ADAPTERS)
    var THERMOSTAT_TYPES = [4, 5];

    // czujniki bez odczytu temperatury / bez obecnosci (patrz ems/schedule.py)
    var NO_TEMPERATURE_KINDS = ["ld2410c"];
    var NO_PRESENCE_KINDS = ["ds18b20", "local_ds18b20"];
    var NO_HUMIDITY_KINDS = ["ld2410c", "ds18b20", "local_ds18b20"];

    var editId = getQueryParam("id");
    var isSchedule = !!el("schedule-list");

    // pomieszczenie z odczytu - pola drugiego ekranu zapisywane bez zmian
    var loaded = null;

    var ERRORS = {
        "missing_field:name": "Podaj nazwę pomieszczenia.",
        "invalid_days": "Każdy zakres musi mieć zaznaczony co najmniej jeden dzień.",
        "empty_range": "Godzina \"od\" i \"do\" zakresu nie mogą być takie same.",
        "temp_out_of_range": "Temperatura musi być w przedziale 5–30 °C.",
        "free_radiator_temp_required": "Wybierz pozycję niesterowanej głowicy.",
        "free_radiator_pos_invalid": "Nieprawidłowa pozycja niesterowanej głowicy.",
        "radiators_invalid": "Nieprawidłowa lista grzejników.",
        "radiator_control_invalid": "Wybierz sterowanie grzejnika.",
        "radiator_trv_required": "Wybierz głowicę EMS dla grzejnika z głowicą EMS.",
        "radiator_trv_duplicate": "Ta sama głowica wybrana przy dwóch grzejnikach.",
        "radiator_size_invalid": "Nieprawidłowe wymiary grzejnika.",
        "radiator_power_invalid": "Moc nominalna grzejnika poza zakresem 50-10000 W.",
        "radiator_valve_invalid": "Otwarcie zaworu poza zakresem 0-100 %.",
        "invalid_presence_min": "Obecność: podaj liczbę minut 0–8640.",
        "presence_sensor_required": "Zakres harmonogramu z kontrolą obecności wymaga czujnika obecności (Konfiguracja pomieszczenia) - wybierz czujnik albo ustaw obecność 0 w harmonogramie.",
        "invalid_manual_hold": "Tryb ręczny: podaj liczbę minut 0–1440.",
        "invalid_humidity": "Wilgotność maksymalna: podaj wartość 30–95 % (wymagane przy włączonej redukcji).",
        "invalid_humidity_hysteresis": "Histereza wilgotności: podaj wartość 0–30 %.",
        "humidity_sensor_required": "Kontrola wilgotności wymaga wybrania czujnika wilgotności.",
        "invalid_volume": "Kubatura: podaj wartość większą od 0 i nie większą niż 2000 m³ (albo zostaw puste).",
    };

    // =====================================================
    // EKRAN: HARMONOGRAM OGRZEWANIA
    // =====================================================

    function scheduleScreen() {

        var scheduleList = el("schedule-list");
        var defaultTemp = el("room-default-temp");

        // kolumna "Obec. (min)" tylko przy czujniku obecnosci (Konfiguracja pomieszczenia)
        function hasPresenceSensor() {
            return !!(loaded && loaded.presence_sensor_id);
        }

        function gridColumns() {
            return hasPresenceSensor()
                ? "minmax(300px, 1fr) 96px 96px 72px 64px 76px"
                : "minmax(300px, 1fr) 96px 96px 72px 76px";
        }

        function updatePresenceColumn() {

            var visible = hasPresenceSensor();
            var columns = gridColumns();

            el("schedule-head").style.gridTemplateColumns = columns;
            el("default-row").style.gridTemplateColumns = columns;
            el("presence-head").hidden = !visible;
            el("default-presence-cell").hidden = !visible;

            Array.prototype.forEach.call(scheduleList.children, function (row) {
                row.style.gridTemplateColumns = columns;
                row.querySelector(".range-presence").hidden = !visible;
            });
        }

        function rangeRow(range) {

            var row = document.createElement("div");
            row.className = "edit-table-row";
            row.style.gridTemplateColumns = gridColumns();

            var days = range.days || [];

            var daysHtml = DAY_NAMES.map(function (label, i) {
                var checked = days.indexOf(i) !== -1 ? " checked" : "";
                return "<label style=\"display:inline-flex; align-items:center; gap:2px; font-weight:normal; margin-right:3px\">" +
                    "<input type=\"checkbox\" class=\"range-day\" value=\"" + i + "\"" + checked + ">" + label + "</label>";
            }).join("");

            row.innerHTML =
                "<div style=\"white-space:nowrap\">" + daysHtml + "</div>" +
                "<input type=\"time\" class=\"range-from\" value=\"" + escapeHtml(range.from || "06:00") + "\">" +
                "<input type=\"time\" class=\"range-to\" value=\"" + escapeHtml(range.to || "22:00") + "\">" +
                "<input type=\"number\" step=\"0.5\" min=\"5\" max=\"30\" class=\"range-temp\" style=\"padding:8px 6px\" value=\"" + (range.temp != null ? range.temp : 21) + "\">" +
                "<input type=\"number\" step=\"1\" min=\"0\" max=\"8640\" class=\"range-presence\" style=\"padding:8px 6px\" title=\"0 = bez kontroli obecności\" value=\"" + (range.presence_min || 0) + "\">" +
                "<button type=\"button\" class=\"maintenance-button maintenance-button-secondary maintenance-button-danger\" data-remove>Usuń</button>";

            row.querySelector("[data-remove]").addEventListener("click", function () {
                row.remove();
            });

            row.querySelector(".range-presence").hidden = !hasPresenceSensor();

            return row;
        }

        el("add-range-button").addEventListener("click", function () {
            scheduleList.appendChild(rangeRow({ days: [0, 1, 2, 3, 4, 5, 6] }));
            updatePresenceColumn();
        });

        function fill(room) {
            defaultTemp.value = room["default"].temp;
            scheduleList.innerHTML = "";
            (room.schedule || []).forEach(function (r) {
                scheduleList.appendChild(rangeRow(r));
            });
            updatePresenceColumn();
        }

        function collect() {
            return {
                "default": { temp: parseFloat(defaultTemp.value) },
                schedule: Array.prototype.map.call(scheduleList.children, function (row) {
                    return {
                        days: Array.prototype.filter.call(row.querySelectorAll(".range-day"), function (cb) {
                            return cb.checked;
                        }).map(function (cb) { return parseInt(cb.value, 10); }),
                        from: row.querySelector(".range-from").value,
                        to: row.querySelector(".range-to").value,
                        temp: parseFloat(row.querySelector(".range-temp").value),
                        presence_min: parseInt(row.querySelector(".range-presence").value, 10) || 0,
                    };
                }),
            };
        }

        if (!editId) {
            setStatus("Brak pomieszczenia - zapisz najpierw konfigurację pomieszczenia.", true);
            el("room-form-save").disabled = true;
            return null;
        }

        api("/rooms/" + editId).then(function (room) {
            if (room.error) {
                setStatus("Błąd: " + room.error, true);
                return;
            }
            loaded = room;
            fill(room);
        }).catch(function () {
            setStatus("Błąd wczytywania danych.", true);
        });

        return collect;
    }

    // =====================================================
    // EKRAN: KONFIGURACJA POMIESZCZENIA
    // =====================================================

    function configScreen() {

        var nameInput = el("room-name");
        var tempSelect = el("room-temp-sensor");
        var presenceSelect = el("room-presence-sensor");
        var heaterSelect = el("room-heater");
        var manualHoldInput = el("room-manual-hold");
        var volumeInput = el("room-volume");
        var thermostatOptions = [];     // glowice Zigbee do wyboru w grzejnikach: [{id, name}]
        var humidityEnabled = el("room-humidity-enabled");
        var humiditySelect = el("room-humidity-sensor");
        var maxTempInput = el("room-max-temp");
        var humidityMaxInput = el("room-humidity-max");
        var humidityHystInput = el("room-humidity-hyst");

        function fillSelect(select, entries, emptyLabel) {
            select.innerHTML = "<option value=\"\">" + escapeHtml(emptyLabel) + "</option>" +
                entries.map(function (entry) {
                    return "<option value=\"" + escapeHtml(entry.id) + "\">" + escapeHtml(entry.name || entry.id) + "</option>";
                }).join("");
        }

        function setSelectValue(select, value) {

            if (value && !select.querySelector("option[value=\"" + value + "\"]")) {
                // przypisany wczesniej, a dzis juz niedostepny - zostaje widoczny
                var option = document.createElement("option");
                option.value = value;
                option.textContent = value + " (brak)";
                select.appendChild(option);
            }

            select.value = value || "";
        }

        function loadOptions() {

            return Promise.all([
                api("/device/schedule/sensors"),
                api("/device/schedule/devices"),
                api("/zigbee/devices"),
            ]).then(function (res) {

                var sensors = res[0] || {};
                var devices = res[1] || {};
                var zigbeeTypes = {};

                (res[2] || []).forEach(function (dev) {
                    zigbeeTypes[dev.ieee] = dev.device_type;
                });

                var sensorIds = Object.keys(sensors);

                fillSelect(tempSelect, sensorIds.filter(function (id) {
                    return NO_TEMPERATURE_KINDS.indexOf(sensors[id].kind) === -1;
                }).map(function (id) { return { id: id, name: sensors[id].name }; }), "– brak –");

                fillSelect(humiditySelect, sensorIds.filter(function (id) {
                    return NO_HUMIDITY_KINDS.indexOf(sensors[id].kind) === -1;
                }).map(function (id) { return { id: id, name: sensors[id].name }; }), "– brak –");

                fillSelect(presenceSelect, sensorIds.filter(function (id) {
                    return NO_PRESENCE_KINDS.indexOf(sensors[id].kind) === -1;
                }).map(function (id) { return { id: id, name: sensors[id].name }; }), "– brak –");

                thermostatOptions = Object.keys(devices).filter(function (id) {
                    var d = devices[id];
                    return d.kind === "zigbee" && THERMOSTAT_TYPES.indexOf(zigbeeTypes[d.ieee]) !== -1;
                }).map(function (id) { return { id: id, name: devices[id].name }; });

                // urzadzenie grzewcze - dowolne ON/OFF, bez glowic termostatycznych
                fillSelect(heaterSelect, Object.keys(devices).filter(function (id) {
                    var d = devices[id];
                    return !(d.kind === "zigbee" && THERMOSTAT_TYPES.indexOf(zigbeeTypes[d.ieee]) !== -1);
                }).map(function (id) { return { id: id, name: devices[id].name }; }), "– brak –");
            });
        }

        // GRZEJNIKI (storage/rooms_store.py "radiators") - karta na grzejnik, pola wg typu i sterowania
        var radBox = el("room-radiators");
        var PANEL = { "11": [1030, 2.9], "21": [1380, 5.0], "22": [1680, 5.8], "33": [2430, 8.6] };
        var KNOBS = [[0, "* (ok. 7 °C)"], [1, "1 (ok. 12 °C)"], [1.5, "1,5 (ok. 14 °C)"], [2, "2 (ok. 16 °C)"], [2.5, "2,5 (ok. 18 °C)"],
            [3, "3 (ok. 20 °C)"], [3.5, "3,5 (ok. 22 °C)"], [4, "4 (ok. 24 °C)"], [4.5, "4,5 (ok. 26 °C)"], [5, "5 (ok. 28 °C)"]];

        function num(v) { return v === "" || v == null ? null : parseFloat(String(v).replace(",", ".")); }

        // jak storage/rooms_store.py::radiator_estimate()
        function estimate(r) {
            var h = r.height_mm;
            if (r.type === "cast_iron") {
                if (!r.sections || !h) { return null; }
                return [Math.round(r.sections * 110 * h / 500), Math.round(r.sections * 1.1 * h / 500 * 10) / 10];
            }
            var spec = PANEL[r.panel_type];
            if (!spec || !h || !r.length_mm) { return null; }
            var m = r.length_mm / 1000 * h / 600;
            return [Math.round(spec[0] * m), Math.round(spec[1] * m * 10) / 10];
        }

        function row(label, control, hint) {
            return "<div class=\"settings-row\"><div class=\"settings-row-text\"><label>" + label + "</label>" +
                (hint ? "<div class=\"settings-hint\">" + hint + "</div>" : "") + "</div>" + control + "</div>";
        }

        function options(list, value) {
            return list.map(function (o) {
                return "<option value=\"" + escapeHtml(o[0]) + "\"" + (String(o[0]) === String(value) ? " selected" : "") + ">" + escapeHtml(o[1]) + "</option>";
            }).join("");
        }

        function addRadiator(r) {
            r = r || { type: "panel", control: thermostatOptions.length ? "trv" : "manual", knob: 3 };
            var card = document.createElement("div");
            card.className = "room-radiator";
            card.style.cssText = "border:1px solid var(--border, #e3e7eb); border-radius:10px; padding:4px 12px; margin:8px 0";
            card.dataset.id = r.id || "";
            var trvList = [["", "– wybierz –"]].concat(thermostatOptions.map(function (o) { return [o.id, o.name || o.id]; }));
            if (r.device_id && !thermostatOptions.some(function (o) { return o.id === r.device_id; })) { trvList.push([r.device_id, r.device_id + " (brak)"]); }
            card.innerHTML =
                "<div class=\"settings-row\" style=\"border:0\"><div class=\"settings-row-text\"><b class=\"rad-title\"></b></div>" +
                "<button type=\"button\" class=\"maintenance-button maintenance-button-secondary maintenance-button-danger rad-remove\">Usuń</button></div>" +
                row("Typ", "<select class=\"rad-type\">" + options([["panel", "stalowy płytowy (blaszak)"], ["cast_iron", "żeliwny"]], r.type) + "</select>") +
                "<div class=\"rad-panel\">" +
                row("Typ płyty", "<select class=\"rad-panel-type\">" + options([["", "–"], ["11", "11"], ["21", "21"], ["22", "22"], ["33", "33"]], r.panel_type || "") + "</select>") +
                row("Długość (mm)", "<input type=\"number\" class=\"rad-length\" min=\"200\" max=\"4000\" step=\"10\" value=\"" + (r.length_mm || "") + "\">") +
                "</div><div class=\"rad-cast\">" +
                row("Liczba sekcji", "<input type=\"number\" class=\"rad-sections\" min=\"1\" max=\"60\" step=\"1\" value=\"" + (r.sections || "") + "\">") +
                "</div>" +
                row("Wysokość (mm)", "<input type=\"number\" class=\"rad-height\" min=\"150\" max=\"1500\" step=\"10\" value=\"" + (r.height_mm || "") + "\">") +
                row("Moc nominalna (W)", "<input type=\"number\" class=\"rad-power\" min=\"50\" max=\"10000\" step=\"10\" value=\"" + (r.power_w || "") + "\">",
                    "<span class=\"rad-est\"></span>") +
                row("Sterowanie", "<select class=\"rad-control\">" + options([["trv", "głowica EMS"], ["manual", "głowica ręczna"], ["none", "brak głowicy"]], r.control) + "</select>") +
                "<div class=\"rad-trv\">" +
                row("Głowica", "<select class=\"rad-device\">" + options(trvList, r.device_id || "") + "</select>") +
                row("Temperatura sterująca", "<select class=\"rad-source\">" + options([["sensor", "czujnik w pomieszczeniu"], ["internal", "czujnik głowicy"]], r.temp_source || "sensor") + "</select>",
                    "Czujnik w pomieszczeniu - EMS wysyła jego odczyt do głowicy (wymaga czujnika temperatury pomieszczenia).") +
                "</div><div class=\"rad-manual\">" +
                row("Pozycja pokrętła", "<select class=\"rad-knob\">" + options(KNOBS, r.knob != null ? r.knob : 3) + "</select>") +
                "</div><div class=\"rad-none\">" +
                row("Otwarcie zaworu (%)", "<input type=\"number\" class=\"rad-valve\" min=\"0\" max=\"100\" step=\"5\" value=\"" + (r.valve_pct != null ? r.valve_pct : 100) + "\">",
                    "Stałe otwarcie zaworu (nakrętka / zawór bez głowicy), np. 100 % albo 25 %.") +
                "</div>";
            function q(cls) { return card.querySelector("." + cls); }
            function update() {
                var cast = q("rad-type").value === "cast_iron";
                q("rad-panel").hidden = cast;
                q("rad-cast").hidden = !cast;
                var c = q("rad-control").value;
                q("rad-trv").hidden = c !== "trv";
                q("rad-manual").hidden = c !== "manual";
                q("rad-none").hidden = c !== "none";
                var e = estimate(readRadiator(card));
                q("rad-est").textContent = e ? "Z wymiarów ok. " + e[0] + " W, ok. " + String(e[1]).replace(".", ",") + " l wody (75/65/20, szacunek). Puste = z wymiarów." :
                    "Puste = z wymiarów (typ i wymiary).";
                renumber();
                updateHeaterAlert();
            }
            card.addEventListener("change", update);
            card.addEventListener("input", update);
            q("rad-remove").addEventListener("click", function () { card.remove(); renumber(); updateHeaterAlert(); });
            radBox.appendChild(card);
            update();
        }

        function readRadiator(card) {
            function q(cls) { return card.querySelector("." + cls); }
            var type = q("rad-type").value, control = q("rad-control").value;
            var r = { id: card.dataset.id || null, type: type, control: control, height_mm: num(q("rad-height").value), power_w: num(q("rad-power").value) };
            if (type === "cast_iron") { r.sections = num(q("rad-sections").value); }
            else { r.panel_type = q("rad-panel-type").value || null; r.length_mm = num(q("rad-length").value); }
            if (control === "trv") { r.device_id = q("rad-device").value || null; r.temp_source = q("rad-source").value; }
            else if (control === "manual") { r.knob = parseFloat(q("rad-knob").value); }
            else { r.valve_pct = num(q("rad-valve").value); }
            return r;
        }

        function radiators() {
            return Array.prototype.map.call(radBox.querySelectorAll(".room-radiator"), readRadiator);
        }

        function renumber() {
            Array.prototype.forEach.call(radBox.querySelectorAll(".room-radiator"), function (card, i) {
                card.querySelector(".rad-title").textContent = "Grzejnik " + (i + 1);
            });
        }

        el("room-radiator-add").addEventListener("click", function () { addRadiator(null); });

        // glowice EMS z grzejnikow (bez powtorzen), pierwsza - glowna
        function thermostatIds() {
            var ids = [];
            radiators().forEach(function (r) {
                if (r.control === "trv" && r.device_id && ids.indexOf(r.device_id) === -1) { ids.push(r.device_id); }
            });
            return ids;
        }

        // urzadzenie grzewcze bez termostatu i czujnika temperatury - brak
        // odczytu, EMS trzyma je wylaczone (ems/rooms_heating.py) - ostrzezenie,
        // zapis dozwolony
        var heaterAlert = el("room-heater-alert");

        function updateHeaterAlert() {
            heaterAlert.hidden = !(heaterSelect.value && !thermostatIds().length && !tempSelect.value);
        }

        [heaterSelect, tempSelect].forEach(function (select) {
            select.addEventListener("change", updateHeaterAlert);
        });

        // redukcja wilgotnosci wylaczona - pola progu i histerezy wyszarzone
        // (czujnik zostaje aktywny, bo sluzy tez do odczytow)
        function updateHumidityFields() {
            humidityMaxInput.disabled = humidityHystInput.disabled = !humidityEnabled.checked;
        }

        humidityEnabled.addEventListener("change", updateHumidityFields);

        function fill(room) {
            nameInput.value = room.name || "";
            setSelectValue(tempSelect, room.temp_sensor_id);
            setSelectValue(presenceSelect, room.presence_sensor_id);
            radBox.innerHTML = "";
            (room.radiators || []).forEach(addRadiator);
            setSelectValue(heaterSelect, room.heater_device_id);
            manualHoldInput.value = room.manual_hold_min != null ? room.manual_hold_min : 120;
            volumeInput.value = room.volume_m3 != null ? room.volume_m3 : "";
            humidityEnabled.checked = room.humidity_enabled != null ? !!room.humidity_enabled : room.humidity_max != null;
            setSelectValue(humiditySelect, room.humidity_sensor_id);
            maxTempInput.value = room.max_temp != null ? room.max_temp : "";
            humidityMaxInput.value = room.humidity_max != null ? room.humidity_max : "";
            humidityHystInput.value = room.humidity_hysteresis != null ? room.humidity_hysteresis : 5;
            updateHumidityFields();
            updateHeaterAlert();
        }

        function collect() {

            var name = nameInput.value.trim();

            if (!name) {
                setStatus(ERRORS["missing_field:name"], true);
                return null;
            }

            return {
                name: name,
                temp_sensor_id: tempSelect.value || null,
                presence_sensor_id: presenceSelect.value || null,
                // glowice i grzejnik bez sterowania - z listy grzejnikow (storage/rooms_store.py)
                radiators: radiators(),
                heater_device_id: heaterSelect.value || null,
                manual_hold_min: manualHoldInput.value === "" ? 120 : parseInt(manualHoldInput.value, 10),
                volume_m3: volumeInput.value === "" ? null : parseFloat(volumeInput.value),
                humidity_enabled: humidityEnabled.checked,
                humidity_sensor_id: humiditySelect.value || null,
                max_temp: maxTempInput.value === "" ? null : parseFloat(maxTempInput.value),
                humidity_max: humidityMaxInput.value === "" ? null : parseFloat(humidityMaxInput.value),
                humidity_hysteresis: humidityHystInput.value === "" ? null : parseFloat(humidityHystInput.value),
            };
        }

        loadOptions().then(function () {

            if (!editId) {
                // nowe pomieszczenie - harmonogram domyslny (zmiana na ekranie
                // Harmonogram ogrzewania po zapisie)
                loaded = {
                    name: "",
                    "default": { temp: 18 },
                    schedule: [
                        { days: [0, 1, 2, 3, 4], from: "06:00", to: "08:00", temp: 21 },
                        { days: [0, 1, 2, 3, 4, 5, 6], from: "16:00", to: "22:00", temp: 21 },
                    ],
                };
                fill(loaded);
                return;
            }

            el("room-form-title").textContent = "Edytuj pomieszczenie";

            return api("/rooms/" + editId).then(function (room) {

                if (room.error) {
                    setStatus("Błąd: " + room.error, true);
                    return;
                }

                loaded = room;
                fill(room);
            }).then(loadLosses);

        }).catch(function () {
            setStatus("Błąd wczytywania danych.", true);
        });

        // szacunek strat pomieszczenia (ems/room_losses.py) - tylko podglad, po wczytaniu formularza
        function loadLosses() {
            return api("/heating/losses?days=2").then(function (d) {
                var n = (d && d.now) || {};
                var r = (n.rooms || []).filter(function (x) { return x.id === editId; })[0];
                if (!r) { return; }
                function f(v, digits, unit) { return v == null ? "–" : Number(v).toFixed(digits).replace(".", ",") + (unit || ""); }
                var days = (d.days || []).map(function (day) {
                    var x = (day.rooms || []).filter(function (q) { return q.id === editId; })[0];
                    var label = day.today ? "Dziś (do teraz)" : String(day.date || "").slice(5).split("-").reverse().join(".");
                    return label + ": <b>" + (x && x.kwh != null ? f(x.kwh, 1, " kWh") : "–") + "</b>" +
                        (x && x.temp_avg != null ? " przy średnio " + f(x.temp_avg, 1, " °C") : "") +
                        (day.outdoor_avg_c != null ? ", na zewnątrz " + f(day.outdoor_avg_c, 1, " °C") : "");
                });
                el("room-losses").innerHTML =
                    "Straty pomieszczenia H: <b>" + f(r.h_w_k, 0, " W/K") + "</b> (kubatura " + f(r.volume_m3, 0, " m³") + " z " +
                    f(n.design_load_kw, 1, " kW") + " strat obliczeniowych domu)<br>" +
                    "Teraz: <b>" + f(r.loss_kw, 2, " kW") + "</b> przy " + (r.temp != null ? f(r.temp, 1, " °C") : "brak odczytu") +
                    (r.temp_source && r.temp_source !== "odczyt" ? " (" + escapeHtml(r.temp_source) + ")" : "") +
                    " i " + f(n.outdoor_c, 1, " °C") + " na zewnątrz; w zapotrzebowaniu " + f(r.demand_kw, 2, " kW") +
                    (r.heating ? " (grzeje)" : "") + "<br>" + days.join("<br>") +
                    "<br><a href=\"/report/room-losses\">Straty wszystkich pomieszczeń</a>";
                el("room-losses-panel").hidden = false;
            }).catch(function () {});
        }

        return collect;
    }

    // =====================================================
    // ZAPIS
    // =====================================================

    var collect = isSchedule ? scheduleScreen() : configScreen();

    // niezapisany harmonogram dla symulacji temperatury (nizej, POST /rooms/<id>/forecast)
    if (isSchedule && collect) {
        window.roomScheduleDraft = collect;
    }

    el("room-form-save").addEventListener("click", function () {

        if (!collect || !loaded) {
            return;
        }

        var part = collect();

        if (!part) {
            return;
        }

        var data = Object.assign({}, loaded, part);

        setStatus("Zapisywanie...", false);

        var req = editId
            ? api("/rooms/" + editId, "PUT", data)
            : api("/rooms", "POST", data);

        req.then(function (res) {

            if (res.error) {
                setStatus(ERRORS[res.error] || ("Błąd: " + res.error), true);
                return;
            }

            // strefa (ZM001.md 16.7): godziny z roznica zadanych ponad limit strefy - tylko informacja
            var warn = res.zone_warnings || [];
            if (warn.length) {
                alert("Zapisano. Uwaga – w strefie różnica zadanych przekracza limit strefy:\n\n" +
                    warn.map(function (w) { return w.room + ": " + w.text; }).join("\n") +
                    "\n\nPomieszczenia w strefie wymieniają ciepło przez otwarte przejścia – przy dużej różnicy " +
                    "cieplejsze z nich może nie dochodzić do zadanej.");
            }

            window.location.href = "/config/rooms";
        }).catch(function () {
            setStatus("Błąd zapisu.", true);
        });
    });
})();

// =========================================================
// SYMULACJA TEMPERATURY POMIESZCZENIA (ekran Harmonogram ogrzewania): GET /rooms/<id>/forecast
// (ems/away_plan.py::room_forecast()) - wariant od konca jak w symulacji ogrzewania, model
// nagrzewania i wychladzania z nauki pomieszczenia; dwa warianty: obecnosc / brak obecnosci przez
// caly czas. Zadana - schodki przerywane, temperatura - linia ciagla, pod spodem godziny grzania.
// =========================================================
(function () {

    var box = document.getElementById("room-forecast");
    var roomId = (document.getElementById("room-id") || {}).value;

    if (!box || !roomId) {
        return;
    }

    var W = 720, PAD_L = 34, PAD_R = 8, TOP = 10, BOTTOM = 170;
    var VARIANTS = [
        { key: "present", label: "obecność przez cały dzień", color: "var(--info)" },
        { key: "absent", label: "brak obecności przez cały dzień", color: "var(--idle)" }
    ];

    function fmt(v, d) { return v === null || v === undefined ? "–" : Number(v).toFixed(d).replace(".", ","); }

    function hhmm(ts) {
        var d = new Date(ts * 1000);
        return (d.getHours() < 10 ? "0" : "") + d.getHours() + ":00";
    }

    // [wschod, zachod] slonca (unix s) doby UTC zaczynajacej sie w dayTs - wzor NOAA (dokladnosc
    // ok. 1 min); null przy dniu/nocy polarnej
    function sunTimes(dayTs, lat, lon) {
        var rad = Math.PI / 180;
        var n = dayTs / 86400 + 2440587.5 - 2451545.0 + 0.5 - lon / 360;    // dzien juliański od J2000 (poludnie lokalne)
        var M = (357.5291 + 0.98560028 * n) % 360;
        var C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
        var L = (M + C + 180 + 102.9372) % 360;
        var transit = 2451545.0 + n + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * L * rad);
        var decl = Math.asin(Math.sin(L * rad) * Math.sin(23.4397 * rad));
        var cosH = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(decl)) / (Math.cos(lat * rad) * Math.cos(decl));
        if (cosH < -1 || cosH > 1) { return null; }
        var H = Math.acos(cosH) / rad / 360;
        var toUnix = function (jd) { return (jd - 2440587.5) * 86400; };
        return [toUnix(transit - H), toUnix(transit + H)];
    }

    // tlo wykresu: noc (od zachodu do wschodu slonca - lekko szare), siatka (wartosci z "unit"
    // co "step"), os czasu co 3 h
    function frame(f, x, y, lo, hi, step, unit) {

        var n = f.t.length - 1;
        var t0 = f.t[0], t1 = f.t[n];
        var svg = "";

        // noc (od zachodu do wschodu slonca) - lekko szare tlo
        if (f.lat != null && f.lon != null) {
            var day0 = Math.floor(t0 / 86400) * 86400;
            var nights = [];
            for (var dd = day0 - 86400; dd <= t1 + 86400; dd += 86400) {
                var ss = sunTimes(dd, f.lat, f.lon);
                if (!ss) { continue; }
                var nx = sunTimes(dd + 86400, f.lat, f.lon);
                if (nx) { nights.push([ss[1], nx[0]]); }
            }
            nights.forEach(function (nt) {
                var a = Math.max(nt[0], t0), b = Math.min(nt[1], t1);
                if (b > a) {
                    svg += '<rect x="' + x(a).toFixed(1) + '" y="' + TOP + '" width="' + (x(b) - x(a)).toFixed(1) +
                        '" height="' + (BOTTOM - TOP) + '" fill="currentColor" fill-opacity="0.07"/>';
                }
            });
        }

        for (var g = lo; g <= hi + 1e-9; g += step) {
            svg += '<line x1="' + PAD_L + '" x2="' + (W - PAD_R) + '" y1="' + y(g).toFixed(1) + '" y2="' + y(g).toFixed(1) +
                '" stroke="currentColor" stroke-opacity="0.15"/>' +
                '<text x="' + (PAD_L - 4) + '" y="' + (y(g) + 3).toFixed(1) + '" font-size="9" text-anchor="end" fill="currentColor">' +
                (Math.round(g * 10) / 10) + unit + '</text>';
        }

        // os czasu co 3 h
        for (var i = 0; i <= n; i++) {
            if (new Date(f.t[i] * 1000).getHours() % 3 === 0) {
                svg += '<line x1="' + x(f.t[i]).toFixed(1) + '" x2="' + x(f.t[i]).toFixed(1) + '" y1="' + TOP + '" y2="' + BOTTOM +
                    '" stroke="currentColor" stroke-opacity="0.08"/>' +
                    '<text x="' + x(f.t[i]).toFixed(1) + '" y="' + (BOTTOM + 13) + '" font-size="9" text-anchor="middle" fill="currentColor">' + hhmm(f.t[i]) + '</text>';
            }
        }

        return svg;
    }

    function draw(f, variants) {

        var n = f.t.length - 1;
        var t0 = f.t[0], t1 = f.t[n];
        var all = [];
        variants.forEach(function (v) { all = all.concat(f[v.key].temp, f[v.key].req); });
        var lo = Math.floor(Math.min.apply(null, all) - 0.5), hi = Math.ceil(Math.max.apply(null, all) + 0.5);

        function x(ts) { return PAD_L + (ts - t0) / (t1 - t0) * (W - PAD_L - PAD_R); }
        function y(v) { return BOTTOM - (v - lo) / (hi - lo) * (BOTTOM - TOP); }

        var H = BOTTOM + 22 + variants.length * 14;
        var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Symulacja temperatury pomieszczenia" style="width:100%;height:auto">';
        // siatka co 1 C (co 2 C przy duzym zakresie)
        svg += frame(f, x, y, lo, hi, hi - lo > 8 ? 2 : 1, "°");
        var i;

        variants.forEach(function (v, row) {
            var s = f[v.key];
            // zadana z harmonogramu - schodki (wartosc godziny do nastepnej), przerywana
            var d = "";
            for (var i = 0; i <= n; i++) {
                d += i ? "H" + x(f.t[i]).toFixed(1) + "V" + y(s.req[i]).toFixed(1) : "M" + x(f.t[0]).toFixed(1) + " " + y(s.req[0]).toFixed(1);
            }
            svg += '<path d="' + d + '" fill="none" stroke="' + v.color + '" stroke-width="1.2" stroke-dasharray="5 4"/>';
            // temperatura symulowana - wartosci na granicach godzin
            d = "";
            for (i = 0; i <= n; i++) { d += (i ? "L" : "M") + x(f.t[i]).toFixed(1) + " " + y(s.temp[i]).toFixed(1); }
            svg += '<path d="' + d + '" fill="none" stroke="' + v.color + '" stroke-width="2"/>';
            // godziny grzania
            var by = BOTTOM + 22 + row * 14;
            for (i = 0; i < n; i++) {
                if (s.heat[i]) {
                    svg += '<rect x="' + x(f.t[i]).toFixed(1) + '" y="' + by + '" width="' + Math.max(1, x(f.t[i + 1]) - x(f.t[i]) - 0.5).toFixed(1) +
                        '" height="9" fill="' + v.color + '" fill-opacity="0.6"><title>' + hhmm(f.t[i]) + ' – grzanie (' + v.label + ')</title></rect>';
                }
            }
        });

        // punkty z podpowiedzia (godzina, temperatury, zadane, T zewn.)
        for (i = 0; i <= n; i++) {
            var tip = hhmm(f.t[i]) + " · zewn. " + fmt(f.out[i], 1) + " °C";
            variants.forEach(function (v) {
                tip += "\n" + v.label + ": " + fmt(f[v.key].temp[i], 1) + " °C (zadana " + fmt(f[v.key].req[i], 1) + " °C)";
            });
            var x0 = i ? (x(f.t[i - 1]) + x(f.t[i])) / 2 : PAD_L;
            var x1 = i < n ? (x(f.t[i]) + x(f.t[i + 1])) / 2 : W - PAD_R;
            svg += '<rect x="' + x0.toFixed(1) + '" y="' + TOP + '" width="' + (x1 - x0).toFixed(1) + '" height="' + (BOTTOM - TOP) +
                '" fill="transparent"><title>' + tip + '</title></rect>';
        }

        return svg + "</svg>";
    }

    // caly dom (GET/POST /rooms/<id>/forecast?scope=house): moc grzania wszystkich pomieszczen (kWh
    // ciepla w godzinie = srednie kW) w obu wariantach - schodki, wartosc godziny do nastepnej
    function drawHouse(f, variants) {

        var n = f.t.length - 1;
        var t0 = f.t[0], t1 = f.t[n];
        var top = 0;
        variants.forEach(function (v) { top = Math.max(top, Math.max.apply(null, f[v.key].kw)); });
        var step = top > 8 ? 2 : (top > 4 ? 1 : 0.5);
        var lo = 0, hi = Math.max(step, Math.ceil(top / step) * step);

        function x(ts) { return PAD_L + (ts - t0) / (t1 - t0) * (W - PAD_L - PAD_R); }
        function y(v) { return BOTTOM - (v - lo) / (hi - lo) * (BOTTOM - TOP); }

        var svg = '<svg viewBox="0 0 ' + W + ' ' + (BOTTOM + 20) + '" role="img" aria-label="Symulacja mocy grzania całego domu" style="width:100%;height:auto">';
        svg += frame(f, x, y, lo, hi, step, " kW");

        variants.forEach(function (v) {
            var kw = f[v.key].kw, d = "";
            for (var i = 0; i < n; i++) {
                d += (i ? "L" : "M") + x(f.t[i]).toFixed(1) + " " + y(kw[i]).toFixed(1) + "H" + x(f.t[i + 1]).toFixed(1);
            }
            svg += '<path d="' + d + '" fill="none" stroke="' + v.color + '" stroke-width="2"/>';
        });

        // godziny z podpowiedzia (moc obu wariantow, T zewn.)
        for (var i = 0; i < n; i++) {
            var tip = hhmm(f.t[i]) + " · zewn. " + fmt(f.out[i], 1) + " °C";
            variants.forEach(function (v) { tip += "\n" + v.label + ": " + fmt(f[v.key].kw[i], 2) + " kW"; });
            svg += '<rect x="' + x(f.t[i]).toFixed(1) + '" y="' + TOP + '" width="' + (x(f.t[i + 1]) - x(f.t[i])).toFixed(1) +
                '" height="' + (BOTTOM - TOP) + '" fill="transparent"><title>' + tip + '</title></rect>';
        }

        return svg + "</svg>";
    }

    // szacowany koszt pierwszej doby: cale cieplo z gazu albo z pradu (strefy taryfy wg godziny);
    // prad - energia (pelna cena z VAT) i oplaty zalezne od zuzycia; "deposit" - energia
    // z depozytu (0 zl), w koszcie tylko oplaty zmienne; "lowOnly" - caly prad w cenie najtanszej
    // strefy ("el_low" z odpowiedzi: bateria ladowana w niskiej strefie zasila dogrzewacz o kazdej porze)
    function costTable(f, variants, deposit, lowOnly) {
        var en = function (v) { return deposit ? 0 : v; };
        var low = lowOnly ? f.el_low : null;
        // prad wariantu: strefy z symulacji albo cale cieplo w najtanszej strefie
        var zonesOf = function (c) {
            if (!low) { return c.el_zones || []; }
            return c.heat_kwh > 0 ? [{ name: low.name, kwh: c.heat_kwh, energy: c.heat_kwh * low.energy, fees: c.heat_kwh * low.fees }] : [];
        };
        var sum = function (zs, key) { return zs.reduce(function (a, z) { return a + z[key]; }, 0); };
        var th = function (t) { return '<th class="align-right">' + t + "</th>"; };
        var td = function (t, b) { return '<td class="align-right">' + (b ? "<b>" + t + "</b>" : t) + "</td>"; };
        var html = '<div class="history-measurements-wrapper" style="margin-top:12px"><table class="history-measurements">' +
            "<thead><tr><th>Szacowany koszt – najbliższe " + f.cost_hours + " h</th>" + th("Ciepło (kWh)") +
            th("Gaz: paliwo (kWh)") + th("Gaz (zł)") + th("Prąd: energia (zł)") + th("Prąd: opłaty (zł)") +
            th("Prąd razem (zł)") + "</tr></thead><tbody>";
        variants.forEach(function (v) {
            var c = f[v.key].cost;
            var zs = zonesOf(c), energy = low ? sum(zs, "energy") : c.el_energy, fees = low ? sum(zs, "fees") : c.el_fees;
            html += "<tr><td>" + v.label + "</td>" + td(fmt(c.heat_kwh, 1)) + td(fmt(c.gas_fuel_kwh, 1)) +
                td(fmt(c.gas_cost, 2), true) + td(fmt(en(energy), 2)) + td(fmt(fees, 2)) +
                td(fmt(en(energy) + fees, 2), true) + "</tr>";
        });
        html += "</tbody></table></div>";

        // prad wg stref taryfy
        html += '<div class="history-measurements-wrapper" style="margin-top:10px"><table class="history-measurements">' +
            "<thead><tr><th>Prąd wg stref</th><th>Strefa</th>" + th("Ciepło (kWh)") + th("Energia (zł)") +
            th("Opłaty (zł)") + th("Razem (zł)") + "</tr></thead><tbody>";
        variants.forEach(function (v) {
            zonesOf(f[v.key].cost).forEach(function (z, i) {
                html += "<tr><td>" + (i ? "" : v.label) + "</td><td>" + z.name + "</td>" + td(fmt(z.kwh, 1)) +
                    td(fmt(en(z.energy), 2)) + td(fmt(z.fees, 2)) + td(fmt(en(z.energy) + z.fees, 2), true) + "</tr>";
            });
        });
        return html + "</tbody></table></div>" +
            '<div class="settings-hint" style="padding-top:6px">Całe ciepło z gazu (sprawność kotła ' + fmt(f.efficiency_pct, 0) +
            " %, " + fmt(f.gas_heat_price, 3) + " zł/kWh ciepła) albo całe z prądu (dogrzewacz, " +
            (low ? "cały prąd w cenie strefy „" + low.name + "” – bateria ładowana w niskiej strefie zasila dogrzewacz o każdej porze). "
                : "cena strefy w danej godzinie). ") +
            (deposit ? "Prąd: energia z depozytu (0 zł), w koszcie tylko opłaty zmienne – składniki strefy zależne od zużycia (dystrybucja itp.) z VAT. "
                : "Prąd: energia – pełna cena energii strefy z VAT (bez depozytu), opłaty – składniki strefy zależne od zużycia (dystrybucja itp.) z VAT. ") +
            "Bez opłat stałych.</div>";
    }

    // stale elementy panelu - wykres, przelaczniki depozytu i niskiej strefy (stan zostaje przy
    // przeliczeniu; niska strefa tylko przy taryfie wielostrefowej - "el_low"), koszty
    box.innerHTML =
        '<div style="display:flex;gap:10px;align-items:center;justify-content:flex-end;font-size:12px">' +
        '<span id="room-forecast-status"></span>' +
        '<button type="button" id="room-forecast-recalc" class="maintenance-button maintenance-button-secondary">Przelicz</button></div>' +
        '<label style="display:flex;gap:8px;align-items:center;margin:6px 0;font-size:13px;color:var(--text)">' +
        '<input type="checkbox" id="room-forecast-house"> Cały dom (wszystkie pomieszczenia)</label>' +
        '<div id="room-forecast-chart"></div>' +
        '<label style="display:flex;gap:8px;align-items:center;margin-top:12px;font-size:13px;color:var(--text)">' +
        '<input type="checkbox" id="room-forecast-deposit" checked> Energia z depozytu (koszt energii 0 zł, liczą się tylko opłaty zmienne)</label>' +
        '<label id="room-forecast-low-row" style="display:none;gap:8px;align-items:center;margin-top:6px;font-size:13px;color:var(--text)">' +
        '<input type="checkbox" id="room-forecast-low"> Prąd tylko w niskiej strefie (bateria)</label>' +
        '<div id="room-forecast-costs"></div>';

    var chart = document.getElementById("room-forecast-chart");
    var costs = document.getElementById("room-forecast-costs");
    var deposit = document.getElementById("room-forecast-deposit");
    var lowOnly = document.getElementById("room-forecast-low");
    var house = document.getElementById("room-forecast-house");
    var lowRow = document.getElementById("room-forecast-low-row");
    var status = document.getElementById("room-forecast-status");
    var last = null;      // {f, variants} ostatniej odpowiedzi
    var seq = 0;          // starsze odpowiedzi (przy szybkich zmianach) pomijane

    function renderCosts() {
        if (!last) { return; }
        lowRow.style.display = last.f.el_low ? "flex" : "none";
        costs.innerHTML = costTable(last.f, last.variants, deposit.checked, lowOnly.checked && !!last.f.el_low);
    }

    deposit.addEventListener("change", renderCosts);
    lowOnly.addEventListener("change", renderCosts);

    function legend(variants, note) {
        return '<div style="display:flex;gap:16px;flex-wrap:wrap;font-size:12px;padding-top:6px">' +
            variants.map(function (v) {
                return '<span><span style="display:inline-block;width:18px;height:3px;background:' + v.color +
                    ';vertical-align:middle;margin-right:6px"></span>' + v.label + '</span>';
            }).join("") + '<span>' + note + '</span></div>';
    }

    // wykres domu ("kw") - zawsze oba warianty: pelna obecnosc i pelna nieobecnosc
    function renderHouse(f, draft) {
        last = { f: f, variants: VARIANTS };
        chart.innerHTML = drawHouse(f, VARIANTS) + legend(VARIANTS, "moc grzania wszystkich pomieszczeń (średnia godziny)");
        renderCosts();
        document.getElementById("room-forecast-hint").textContent =
            (draft ? "Ten pokój z harmonogramem z ekranu (jeszcze niezapisanym - zapisz, aby obowiązywał). " : "") +
            "Cały dom: " + f.rooms.length + " pomieszczeń z modelem (" + f.rooms.join(", ") + "), każde wg własnego " +
            "harmonogramu, modelu i bieżącej temperatury; obecność przez cały dzień – zakresy z kontrolą obecności działają, " +
            "brak obecności – nie działają. Moc i koszt to ciepło dostarczone ponad samo wychładzanie, jak w wykresie " +
            "pomieszczenia; bez grzejników bez sterowania EMS i bez limitu mocy źródła. Temperatura zewnętrzna z prognozy. " +
            "Najedź na wykres, aby zobaczyć wartości godzin.";
        document.getElementById("room-forecast-panel").hidden = false;
    }

    function render(f, draft) {
        if (f.rooms) { renderHouse(f, draft); return; }
        var variants = f.has_presence ? VARIANTS : [{ key: "present", label: "harmonogram", color: "var(--info)" }];
        last = { f: f, variants: variants };
        chart.innerHTML = draw(f, variants) +
            '<div style="display:flex;gap:16px;flex-wrap:wrap;font-size:12px;padding-top:6px">' +
            variants.map(function (v) {
                return '<span><span style="display:inline-block;width:18px;height:3px;background:' + v.color +
                    ';vertical-align:middle;margin-right:6px"></span>' + v.label + '</span>';
            }).join("") +
            '<span>linia ciągła – temperatura, przerywana – zadana; paski – godziny grzania</span></div>';
        renderCosts();
        document.getElementById("room-forecast-hint").textContent =
            (draft ? "Symulacja harmonogramu z ekranu (jeszcze niezapisanego - zapisz, aby obowiązywał). " : "") +
            "Start: " + fmt(f.start_temp, 1) + " °C (" + f.start_src + "). Model pomieszczenia: wychładzanie τ = " +
            fmt(f.tau_h, 0) + " h (" + (f.tau_learned ? "τ domu z nauki" : "domyślne") + "), nagrzewanie ok. " +
            fmt(f.rate_c_h, 2) + " °C/h (" + (f.rate_learned ? "z mocy grzejników" : "domyślne") + "). " +
            "Wariant od końca jak w Symulacji ogrzewania: grzanie zaczyna się tak, by zadana była osiągnięta na początek zakresu; " +
            "temperatura zewnętrzna z prognozy. Bez limitu mocy źródła ciepła. Zmiana harmonogramu przelicza symulację po sekundzie. " +
            "Najedź na wykres, aby zobaczyć wartości godzin.";
        document.getElementById("room-forecast-panel").hidden = false;
    }

    // draft - harmonogram z ekranu (window.roomScheduleDraft z ekranu harmonogramu), POST;
    // bez niego (pierwsze wczytanie) - zapisany, GET
    function load(draft) {
        var my = ++seq;
        var opts = draft ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) } : {};
        status.textContent = "Przeliczanie…";
        fetch("/rooms/" + encodeURIComponent(roomId) + "/forecast" + (house.checked ? "?scope=house" : ""), opts)
            .then(function (r) { return r.json(); })
            .then(function (f) {
                if (my !== seq) { return; }
                if (!f || f.error || !f.t) {
                    status.textContent = f && f.error ? "Błąd symulacji: " + f.error : "";
                    return;
                }
                status.textContent = "";
                render(f, draft);
            })
            .catch(function () {
                if (my === seq) { status.textContent = "Błąd przeliczania"; }
            });
    }

    function recalc() {
        load(window.roomScheduleDraft ? window.roomScheduleDraft() : null);
    }

    // przelacznik "Caly dom" - wykres i koszty domu albo pomieszczenia (jeden naraz)
    house.addEventListener("change", recalc);

    // przeliczenie sekunde po ostatniej zmianie harmonogramu (dni, godziny, temperatury, obecnosc,
    // dodanie/usuniecie zakresu)
    var timer = null;
    function schedule() {
        clearTimeout(timer);
        status.textContent = "Zmiana – przeliczenie za chwilę…";
        timer = setTimeout(recalc, 1000);
    }

    var form = document.getElementById("schedule-list");
    var defaultTemp = document.getElementById("room-default-temp");
    [form, defaultTemp].forEach(function (node) {
        if (node) {
            node.addEventListener("input", schedule);
            node.addEventListener("change", schedule);
        }
    });
    if (form) {
        form.addEventListener("click", function (e) {
            if (e.target && e.target.closest && e.target.closest("[data-remove]")) { schedule(); }
        });
    }
    var addBtn = document.getElementById("add-range-button");
    if (addBtn) { addBtn.addEventListener("click", schedule); }

    document.getElementById("room-forecast-recalc").addEventListener("click", function () {
        clearTimeout(timer);
        recalc();
    });

    load(null);
})();
