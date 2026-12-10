// Symulacja ogrzewania (www/away_plan.py): GET /heating/away-plan - wartosci domyslne, POST {"start",
// "end", "away"} - tryb Away albo harmonogram planowany od konca, os czasu godzina po godzinie (ems/away_plan.py), POST {"action": "learn"} -
// stygniecie pomieszczen z archiwum wykresow. Wykres temperatur (najnizsza wymagana, przebieg, bez
// trybu Away, na zewnatrz; tlo - tania strefa), wykres ciepla (slupki: gaz, prad droga, prad tania
// strefa; linia - najwiecej ciepla z grzejnikow wg modelu), wykres zadanej zasilania, tabela godzinowa.
(function () {

    var W = 760, H = 240, PAD_L = 36, PAD_R = 10, PAD_T = 10, PAD_B = 24;
    var C = { temp: "#ea580c", req: "#2563eb", base: "#64748b", out: "#0891b2", act: "#7c3aed",
              gas: "#ea580c", high: "#2563eb", low: "#16a34a", cheapBg: "#16a34a" };

    var data = null;

    function el(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c];
        });
    }

    function fmt(v, d) { return v == null ? "--" : Number(v).toFixed(d).replace(".", ","); }

    function message(text, error) {
        var m = el("ap-message");
        m.textContent = text || "";
        m.style.color = error ? "var(--danger)" : "";
    }

    function api(body) {
        var opts = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
        return fetch("/heating/away-plan", opts).then(function (r) { return r.json(); });
    }

    function setDT(prefix, text) {
        text = String(text || "");
        el(prefix + "-date").value = text.slice(0, 10);
        el(prefix + "-time").value = text.slice(11, 16);
    }

    function getDT(prefix) { return el(prefix + "-date").value + " " + el(prefix + "-time").value; }

    var ERRORS = {
        invalid_dates: "Podaj daty i godziny początku i końca.",
        too_short: "Koniec musi być co najmniej godzinę po początku.",
        too_long: "Najwyżej 14 dni.",
        invalid_temp: "Nieprawidłowa najniższa temperatura.",
        no_rooms: "Brak pomieszczeń z głowicą."
    };

    // ---------- wykresy ----------

    function svgOpen() {
        return "<svg viewBox=\"0 0 " + W + " " + H + "\" width=\"100%\" style=\"display:block; color:var(--text)\" " +
            "font-size=\"10\" font-family=\"var(--font-sans)\">";
    }

    function axisX(rows, x) {
        var s = "", step = rows.length > 96 ? 12 : rows.length > 48 ? 6 : 3;
        rows.forEach(function (r, i) {
            var hour = parseInt(r.t.slice(6, 8), 10);
            if (hour % step === 0) {
                s += "<line x1=\"" + x(i) + "\" x2=\"" + x(i) + "\" y1=\"" + PAD_T + "\" y2=\"" + (H - PAD_B) +
                    "\" stroke=\"currentColor\" stroke-opacity=\"0.08\"/>";
                s += "<text x=\"" + x(i) + "\" y=\"" + (H - 8) + "\" text-anchor=\"middle\" fill=\"currentColor\" fill-opacity=\"0.7\">" +
                    (hour === 0 ? r.t.slice(0, 5) : r.t.slice(6)) + "</text>";
            }
        });
        return s;
    }

    function gridY(min, max, y, d) {
        var s = "";
        for (var k = 0; k <= 4; k++) {
            var v = min + (max - min) * k / 4, yy = y(v);
            s += "<line x1=\"" + PAD_L + "\" x2=\"" + (W - PAD_R) + "\" y1=\"" + yy + "\" y2=\"" + yy +
                "\" stroke=\"currentColor\" stroke-opacity=\"0.12\"/>";
            s += "<text x=\"" + (PAD_L - 4) + "\" y=\"" + (yy + 3) + "\" text-anchor=\"end\" fill=\"currentColor\" fill-opacity=\"0.7\">" + fmt(v, d) + "</text>";
        }
        return s;
    }

    function roomIndex() { var v = el("ap-room").value; return v === "" ? -1 : Number(v); }

    function temps(r) {
        var i = roomIndex();
        return i < 0 ? { req: r.req, temp: r.temp, act: r.act_temp } : { req: r.rooms[i][0], temp: r.rooms[i][1], act: r.rooms[i][2] };
    }

    function legendItem(color, text, dash, box) {
        var mark = box
            ? "<span style=\"display:inline-block; width:10px; height:10px; background:" + color + "; margin-right:4px; border-radius:2px\"></span>"
            : "<span style=\"display:inline-block; width:16px; border-top:2px " + (dash || "solid") + " " + color + "; margin-right:4px; vertical-align:middle\"></span>";
        return "<span style=\"white-space:nowrap; margin-right:14px\">" + mark + esc(text) + "</span>";
    }

    // porownanie: tryb Away -> harmonogram (planowany od konca), harmonogram -> obecne sterowanie
    function baseLabel() { return data.away ? "harmonogram (bez trybu Away)" : "obecne sterowanie (zadana skokiem)"; }

    function renderTempChart() {
        var rows = data.rows, n = rows.length, all = data.room_view < 0;
        var pw = W - PAD_L - PAD_R, ph = H - PAD_T - PAD_B;
        var vals = [];
        rows.forEach(function (r) { var t = temps(r); vals.push(t.req, t.temp, r.out, t.act); if (all) { vals.push(r.base_temp); } });
        vals = vals.filter(function (v) { return v != null; });
        var min = Math.floor(Math.min.apply(null, vals) - 1), max = Math.ceil(Math.max.apply(null, vals) + 1);
        // 4 przedzialy po pelnych stopniach
        max = min + Math.ceil((max - min) / 4) * 4;

        function x(i) { return PAD_L + pw * i / n; }
        function y(v) { return PAD_T + ph * (1 - (v - min) / (max - min)); }

        var svg = svgOpen();
        // tlo: tania strefa
        rows.forEach(function (r, i) {
            if (r.cheap) {
                svg += "<rect x=\"" + x(i) + "\" y=\"" + PAD_T + "\" width=\"" + (pw / n) + "\" height=\"" + ph +
                    "\" fill=\"" + C.cheapBg + "\" fill-opacity=\"0.08\"/>";
            }
        });
        svg += gridY(min, max, y, 0) + axisX(rows, x);

        function line(get, color, dash, width) {
            var pts = [];
            rows.forEach(function (r, i) { var v = get(r); if (v != null) { pts.push(x(i + 1) + "," + y(v)); } });
            var first = get(rows[0]);
            return "<polyline points=\"" + (first != null ? x(0) + "," + y(first) + " " : "") + pts.join(" ") +
                "\" fill=\"none\" stroke=\"" + color + "\" stroke-width=\"" + (width || 2) + "\"" +
                (dash ? " stroke-dasharray=\"" + dash + "\"" : "") + " stroke-linejoin=\"round\"/>";
        }

        svg += line(function (r) { return r.out; }, C.out, null, 1.5);
        if (all) { svg += line(function (r) { return r.base_temp; }, C.base, "2 3", 1.5); }
        svg += line(function (r) { return temps(r).req; }, C.req, "6 4");
        svg += line(function (r) { return temps(r).temp; }, C.temp);
        var hasAct = rows.some(function (r) { return temps(r).act != null; });
        if (hasAct) { svg += line(function (r) { return temps(r).act; }, C.act, null, 2); }

        // podpowiedz - pas na kazda godzine
        rows.forEach(function (r, i) {
            var t = temps(r);
            svg += "<rect x=\"" + x(i) + "\" y=\"" + PAD_T + "\" width=\"" + (pw / n) + "\" height=\"" + ph + "\" fill=\"transparent\"><title>" +
                esc(r.t) + "\ntemperatura " + fmt(t.temp, 1) + " °C\nnajniższa wymagana " + fmt(t.req, 1) + " °C" +
                (all ? "\n" + baseLabel() + " " + fmt(r.base_temp, 1) + " °C" : "") +
                (t.act != null ? "\nrzeczywista " + fmt(t.act, 1) + " °C" : "") + "\nna zewnątrz " + fmt(r.out, 1) + " °C" +
                (r.cheap ? "\ntania strefa" : "") + "</title></rect>";
        });

        el("ap-temp-chart").innerHTML = svg + "</svg>";
        el("ap-temp-legend").innerHTML = legendItem(C.temp, "temperatura (przebieg)") +
            legendItem(C.req, "najniższa wymagana", "dashed") +
            (all ? legendItem(C.base, baseLabel(), "dotted") : "") +
            (hasAct ? legendItem(C.act, "rzeczywista (archiwum)") : "") +
            legendItem(C.out, "na zewnątrz") + legendItem(C.cheapBg, "tania strefa (tło)", null, true);
    }

    function renderEnergyChart() {
        var rows = data.rows, n = rows.length;
        var pw = W - PAD_L - PAD_R, ph = H - PAD_T - PAD_B;
        var max = Math.max.apply(null, rows.map(function (r) { return Math.max((r.gas || 0) + (r.el_high || 0) + (r.el_low || 0), r.cap || 0); }).concat([0.5]));
        max = Math.ceil(max * 1.1 * 2) / 2;

        function x(i) { return PAD_L + pw * i / n; }
        function y(v) { return PAD_T + ph * (1 - v / max); }

        var svg = svgOpen() + gridY(0, max, y, 1) + axisX(rows, x);
        var bw = Math.max(1, pw / n - (n > 120 ? 0.5 : 2));

        rows.forEach(function (r, i) {
            var base = 0, parts = [["gas", C.gas], ["el_high", C.high], ["el_low", C.low]];
            parts.forEach(function (p) {
                var v = r[p[0]] || 0;
                if (v <= 0) { return; }
                var y0 = y(base), y1 = y(base + v);
                // 1 px przerwy miedzy segmentami
                var hgt = Math.max(0.5, y0 - y1 - (base > 0 ? 1 : 0));
                svg += "<rect x=\"" + (x(i) + (pw / n - bw) / 2) + "\" y=\"" + y1 + "\" width=\"" + bw + "\" height=\"" + hgt +
                    "\" fill=\"" + p[1] + "\"/>";
                base += v;
            });
        });

        // najwiecej ciepla z grzejnikow w godzinie (model: przyrost a) - schodki
        var cap = "";
        rows.forEach(function (r, i) {
            if (r.cap == null) { return; }
            cap += (cap ? " L" : "M") + x(i) + "," + y(r.cap) + " L" + x(i + 1) + "," + y(r.cap);
        });
        if (cap) {
            svg += "<path d=\"" + cap + "\" fill=\"none\" stroke=\"currentColor\" stroke-opacity=\"0.55\" stroke-width=\"1.5\" stroke-dasharray=\"5 3\"/>";
        }

        rows.forEach(function (r, i) {
            svg += "<rect x=\"" + x(i) + "\" y=\"" + PAD_T + "\" width=\"" + (pw / n) + "\" height=\"" + ph + "\" fill=\"transparent\"><title>" +
                esc(r.t) + " (" + esc(r.zone) + ")\ngaz " + fmt(r.gas, 2) + " kWh\nprąd strefa droga " + fmt(r.el_high, 2) +
                " kWh\nprąd strefa tania " + fmt(r.el_low, 2) + " kWh" + (r.cheap_kwh ? " (ponad minimum " + fmt(r.cheap_kwh, 2) + ")" : "") +
                "\nnajwięcej z grzejników " + fmt(r.cap, 2) + " kWh" +
                "\nkoszt " + fmt(r.cost, 2) + " zł</title></rect>";
        });

        el("ap-energy-chart").innerHTML = svg + "</svg>";
        el("ap-energy-legend").innerHTML = legendItem(C.gas, "gaz (ciepło)", null, true) +
            legendItem(C.high, "prąd - strefa droga", null, true) + legendItem(C.low, "prąd - strefa tania", null, true) +
            legendItem("currentColor", "najwięcej z grzejników (model)", "dashed");
    }

    function sourceColor(r) {
        return r.source === "boiler" ? C.gas : r.low ? C.low : C.high;
    }

    function renderSupplyChart() {
        var rows = data.rows, n = rows.length;
        var pw = W - PAD_L - PAD_R, ph = H - PAD_T - PAD_B;
        var vals = rows.map(function (r) { return r.supply; }).filter(function (v) { return v != null; });
        var min = vals.length ? Math.floor(Math.min.apply(null, vals) / 5) * 5 - 5 : 20;
        var max = vals.length ? Math.ceil(Math.max.apply(null, vals) / 5) * 5 + 5 : 60;
        max = min + Math.ceil((max - min) / 4) * 4;

        function x(i) { return PAD_L + pw * i / n; }
        function y(v) { return PAD_T + ph * (1 - (v - min) / (max - min)); }

        var svg = svgOpen() + gridY(min, max, y, 0) + axisX(rows, x);
        // odcinek na kazda godzine grzania, kolor - zrodlo (jak slupki ciepla)
        rows.forEach(function (r, i) {
            if (r.supply == null) { return; }
            svg += "<line x1=\"" + x(i) + "\" x2=\"" + x(i + 1) + "\" y1=\"" + y(r.supply) + "\" y2=\"" + y(r.supply) +
                "\" stroke=\"" + sourceColor(r) + "\" stroke-width=\"3\" stroke-linecap=\"round\"/>";
        });
        rows.forEach(function (r, i) {
            svg += "<rect x=\"" + x(i) + "\" y=\"" + PAD_T + "\" width=\"" + (pw / n) + "\" height=\"" + ph + "\" fill=\"transparent\"><title>" +
                esc(r.t) + "\n" + (r.supply == null ? "bez grzania" : "zasilanie " + fmt(r.supply, 1) + " °C (" +
                (r.source === "boiler" ? "kocioł" : "dogrzewacz") + ")") + "\nna zewnątrz " + fmt(r.out, 1) + " °C</title></rect>";
        });

        el("ap-supply-chart").innerHTML = svg + "</svg>";
        el("ap-supply-legend").innerHTML = legendItem(C.gas, "kocioł") + legendItem(C.high, "dogrzewacz - strefa droga") +
            legendItem(C.low, "dogrzewacz - strefa tania");
    }

    // ---------- podsumowanie, pomieszczenia, tabela ----------

    function card(label, value, note) {
        return "<div style=\"flex:1 1 150px; border:1px solid var(--border); border-radius:10px; padding:8px 10px\">" +
            "<div class=\"settings-hint\">" + esc(label) + "</div><div style=\"font-size:18px; font-weight:600\">" + value + "</div>" +
            (note ? "<div class=\"settings-hint\">" + note + "</div>" : "") + "</div>";
    }

    function renderTotals() {
        var t = data.totals;
        el("ap-totals").innerHTML = "<div style=\"display:flex; flex-wrap:wrap; gap:8px; margin-bottom:12px\">" +
            card(data.away ? "Koszt w trybie Away" : "Koszt - harmonogram planowany od końca", fmt(data.total_cost, 2) + " zł", fmt(t.heat, 1) + " kWh ciepła") +
            card(data.away ? "Harmonogram (bez trybu Away)" : "Obecne sterowanie", fmt(t.base_cost, 2) + " zł", fmt(t.base_heat, 1) + " kWh ciepła") +
            card("Oszczędność", fmt(data.saving, 2) + " zł", t.base_cost > 0 ? fmt(data.saving / t.base_cost * 100, 0) + "%" : "") +
            card("Gaz", fmt(t.cost_gas, 2) + " zł", fmt(t.gas, 1) + " kWh ciepła, " + fmt(t.gas / data.efficiency, 1) + " kWh gazu") +
            card("Prąd - strefa tania", fmt(t.cost_el_low, 2) + " zł", fmt(t.el_low, 1) + " kWh, w tym ponad minimum " + fmt(t.cheap, 1)) +
            card("Prąd - strefa droga", fmt(t.cost_el_high, 2) + " zł", fmt(t.el_high, 1) + " kWh") +
            "</div><div class=\"settings-hint\">Ciepło z gazu " + fmt(data.gas_heat_price, 2) + " zł/kWh (gaz " + fmt(data.gas_price, 2) +
            " zł/kWh, sprawność " + fmt(data.efficiency * 100, 0) + "%), dogrzewacz " + fmt(data.heater_power_kw, 1) +
            " kW" + (data.away ? ", najniżej " + fmt(data.floor, 1) + " °C (parametr trybu Away)" : "") + ", " + (data.away ? "nagrzane " + fmt(data.extra_h, 1) + " h przed końcem"
                : "nagrzane na początek zakresu harmonogramu (start grzania wg różnicy temperatur i tempa nagrzewania)") + ".</div>";
    }

    // ---------- nauka modelu: kafel ----------

    function renderLearn(st) {
        var host = el("ap-learn-tile");
        if (!st) { host.innerHTML = ""; return; }
        var reasons = st.reasons || [], rooms = st.rooms || [];
        var on = rooms.filter(function (r) { return r.tau_on || r.k_on; }).length;
        var when = st.at ? "Ostatnie przeliczenie " + esc(st.at) + ", archiwum " + (st.days || 0) + " dni (z danymi o wołaniu o grzanie: " +
            (st.call_days || 0) + ")." : "";
        // rozbieg dogrzewacza (ems/room_learn.py::heater_ramp()) - nagrzewanie planowane startuje o ten czas wczesniej
        var ramp = st.heater_ramp;
        if (st.at) {
            when += ramp ? " Rozbieg dogrzewacza: " + fmt(ramp.min_per_c, 1) + " min na 1 °C zasilania, po 30 min ok. " +
                fmt(ramp.reach_c, 1) + " °C (" + ramp.n + " startów) – nagrzewanie planowane startuje wcześniej o czas podgrzania wody w obiegu."
                : " Rozbieg dogrzewacza: za mało startów przy zimnej wodzie w archiwum – bez wcześniejszego startu.";
        }
        if (st.took_s != null) { when += " Czas nauki " + fmt(st.took_s, 1) + " s."; }
        if (!reasons.length) {
            host.innerHTML = "<section class=\"info-banner info-banner-success\"><div class=\"info-banner-icon\">✓</div><div>" +
                "<strong>Nauka modelu pomieszczeń działa</strong><p>Stygnięcie i nagrzewanie wszystkich pomieszczeń z archiwum. " + when + "</p></div></section>" +
                learnTable(rooms);
            return;
        }
        var title = !st.ts ? "Nauka modelu pomieszczeń jeszcze nie działa" : on ? "Nauka modelu pomieszczeń działa częściowo" :
            "Nauka modelu pomieszczeń nie działa";
        host.innerHTML = "<section class=\"sensor-offline\" role=\"alert\"><div class=\"sensor-offline-icon\">!</div>" +
            "<div class=\"notification-body\"><strong>" + title + "</strong><p>" + reasons.map(esc).join("<br>") +
            (when ? "<br>" + when : "") + " Do tego czasu model używa dotychczasowych wartości.</p></div></section>" + learnTable(rooms);
    }

    // szczegoly nauki - osobny ekran (www/room_learn.py)
    function learnTable() {
        return "<div class=\"settings-hint\" style=\"margin-top:6px\"><a href=\"/report/room-learn\">Nauka modelu – " +
            "nauczone wartości, bloki 6 h i okresy z archiwum →</a></div>";
    }

    // ---------- plan a realizacja ----------

    function renderReal() {
        var real = data.realized || {}, rooms = real.rooms || [], days = real.days || [];
        el("ap-real-panel").hidden = !rooms.length && !days.length;
        if (!rooms.length && !days.length) { return; }
        var html = "<div class=\"settings-hint\" style=\"margin-bottom:8px\">Minione godziny okresu: archiwum wobec modelu - " +
            esc(real.model) + ".</div>";
        if (rooms.length) {
            html += "<table class=\"history-table\" style=\"width:100%; white-space:nowrap\"><thead><tr><th>Pomieszczenie</th><th>Godzin</th>" +
                "<th>Rzeczywista śr.</th><th>Model śr.</th><th>Przesunięcie</th><th>Średni błąd</th><th>Poniżej zadanej</th></tr></thead><tbody>" +
                rooms.map(function (r) {
                    return "<tr><td>" + esc(r.name) + "</td><td>" + r.hours + "</td><td>" + fmt(r.act, 1) + " °C</td><td>" + fmt(r.model, 1) +
                        " °C</td><td>" + (r.bias > 0 ? "+" : "") + fmt(r.bias, 1) + " °C</td><td>" + fmt(r.mae, 1) + " °C</td><td>" +
                        r.below_h + " h</td></tr>";
                }).join("") + "</tbody></table>";
        }
        if (days.length) {
            html += "<table class=\"history-table\" style=\"width:100%; white-space:nowrap; margin-top:12px\"><thead><tr><th>Doba</th>" +
                "<th>Dostarczone</th><th>w tym gaz</th><th>w tym dogrzewacz</th><th>Model (" + esc(real.model) + ")</th>" +
                "<th>Dostarczone / model</th>" + (data.away ? "" : "<th>Plan od końca</th>") + "</tr></thead><tbody>" +
                days.map(function (d) {
                    var label = d.date.slice(5).split("-").reverse().join(".");
                    return "<tr><td>" + esc(label) + "</td><td>" + fmt(d.act_kwh, 1) + " kWh</td><td>" + fmt(d.act_gas, 1) + "</td><td>" +
                        fmt(d.act_heater, 1) + "</td><td>" + fmt(d.model_kwh, 1) + " kWh</td><td>" +
                        (d.act_kwh != null && d.model_kwh > 0 ? fmt(d.act_kwh / d.model_kwh * 100, 0) + " %" : "--") + "</td>" +
                        (data.away ? "" : "<td>" + fmt(d.plan_kwh, 1) + " kWh</td>") + "</tr>";
                }).join("") + "</tbody></table>";
        }
        el("ap-real").innerHTML = html;
    }

    function renderRooms() {
        el("ap-rooms").innerHTML = "<table class=\"history-table\" style=\"width:100%\"><thead><tr><th>Pomieszczenie</th>" +
            "<th>Stygnięcie τ</th><th>Grzejniki a</th><th>Straty H</th><th>Pojemność C</th><th>Na start</th><th>Na koniec</th></tr></thead><tbody>" +
            data.rooms.map(function (r) {
                return "<tr><td>" + esc(r.name) + "</td><td>" + fmt(r.tau_h, 0) + " h" + (r.tau_learned ? " (dom)" : " (domyślne)") + "</td><td>" +
                    fmt(r.a, 2) + " °C/h" + " (" + (r.a_src === "grzejniki" ? "z mocy grzejników" : r.a_src === "nauka" ? "z nauki - brak mocy grzejników" : "domyślne") + ")" +
                    "</td><td>" + fmt(r.weight_kw_k * 1000, 0) + " W/K</td><td>" +
                    fmt(r.c_kwh_k, 1) + " kWh/K</td><td>" + fmt(r.start_temp, 1) + " °C</td><td>" + fmt(r.end_target, 1) + " °C</td></tr>";
            }).join("") + "</tbody></table>";
    }

    function renderTable() {
        var src = { boiler: "kocioł", heater: "dogrzewacz" };
        el("ap-table").innerHTML = "<table class=\"history-table\" style=\"width:100%; white-space:nowrap\"><thead><tr>" +
            "<th>Godzina</th><th>Na zewn.</th><th>Strefa</th><th>Najniższa wymagana</th><th>Temperatura</th><th>Ciepło kWh</th>" +
            "<th>Najwięcej kWh</th><th>Zasilanie °C</th>" +
            "<th>Źródło</th><th>Gaz kWh</th><th>Prąd tania kWh</th><th>Prąd droga kWh</th><th>Ponad minimum kWh</th>" +
            "<th>Koszt zł</th><th>Bez Away kWh</th><th>Bez Away zł</th></tr></thead><tbody>" +
            data.rows.map(function (r) {
                var t = temps(r);
                return "<tr" + (r.cheap ? " style=\"background:rgba(22,163,74,0.07)\"" : "") + "><td>" + esc(r.t) + "</td><td title=\"" + esc(r.out_src) + "\">" +
                    fmt(r.out, 1) + "</td><td>" + esc(r.zone) + "</td><td>" + fmt(t.req, 1) + "</td><td>" + fmt(t.temp, 1) + "</td><td>" +
                    fmt(r.heat, 2) + "</td><td>" + fmt(r.cap, 2) + "</td><td>" + fmt(r.supply, 1) + "</td><td>" + (src[r.source] || "-") + "</td><td>" + fmt(r.gas, 2) + "</td><td>" + fmt(r.el_low, 2) + "</td><td>" +
                    fmt(r.el_high, 2) + "</td><td>" + fmt(r.cheap_kwh, 2) + "</td><td>" + fmt(r.cost, 2) + "</td><td>" + fmt(r.base_heat, 2) +
                    "</td><td>" + fmt(r.base_cost, 2) + "</td></tr>";
            }).join("") + "</tbody></table>";
    }

    function renderView() {
        data.room_view = roomIndex();
        renderTempChart();
        renderTable();
    }

    // kolumny odpowiedzi (ems/away_plan.py) -> wiersze
    function toRows(d) {
        var c = d.cols, rows = [];
        for (var i = 0; i < c.t.length; i++) {
            var r = {};
            Object.keys(c).forEach(function (k) { r[k] = c[k][i]; });
            r.rooms = d.rooms.map(function (_room, k) { return [d.room_req[k][i], d.room_temp[k][i], (d.room_act || [])[k] ? d.room_act[k][i] : null]; });
            rows.push(r);
        }
        return rows;
    }

    function render(d) {
        d.rows = toRows(d);
        data = d;
        var sel = el("ap-room"), keep = sel.value;
        sel.innerHTML = "<option value=\"\">Cały dom (średnio wg strat)</option>" + d.rooms.map(function (r, i) {
            return "<option value=\"" + i + "\">" + esc(r.name) + "</option>";
        }).join("");
        if (keep !== "" && Number(keep) < d.rooms.length) { sel.value = keep; }
        ["ap-result", "ap-rooms-panel", "ap-table-panel"].forEach(function (id) { el(id).hidden = false; });
        renderLearn(d.learn);
        renderReal();
        renderTotals();
        renderRooms();
        renderEnergyChart();
        renderSupplyChart();
        renderView();
    }

    function run() {
        message("Liczenie…");
        api({ start: getDT("ap-start"), end: getDT("ap-end"), away: el("ap-away").checked })
            .then(function (d) {
                if (!d || d.error) { message(ERRORS[d && d.error] || "Błąd: " + (d && d.error), true); return; }
                message("");
                render(d);
            })
            .catch(function () { message("Brak odpowiedzi kontrolera.", true); });
    }

    function learn() {
        message("Nauka z archiwum wykresów…");
        api({ action: "learn" })
            .then(function (d) {
                if (!d || d.error) { message("Błąd: " + (d && d.error), true); return; }
                message("");
                renderLearn(d);
                if (data) { run(); }
            })
            .catch(function () { message("Brak odpowiedzi kontrolera.", true); });
    }

    api().then(function (d) {
        setDT("ap-start", d.start);
        setDT("ap-end", d.end);
        el("ap-away").checked = !!d.away;
        renderLearn(d.learn);
    }).catch(function () { message("Brak odpowiedzi kontrolera.", true); });

    el("ap-run").addEventListener("click", run);
    el("ap-learn").addEventListener("click", learn);
    el("ap-room").addEventListener("change", function () { if (data) { renderView(); } });
})();
