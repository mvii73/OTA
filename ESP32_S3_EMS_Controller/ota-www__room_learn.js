// Nauka modelu pomieszczen (www/room_learn.py): GET /heating/learn-data (ems/room_learn.py::learn_data()) -
// aktualne wartosci (mediana ze wszystkich okresow), mediany w blokach 6 h (z okresow wg godziny startu) i
// okresy archiwum; przycisk "Ucz z archiwum" - POST /heating/away-plan {"action": "learn"}.
(function () {

    var BLOCK_H = 6;
    var data = null;

    function el(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c];
        });
    }

    function fmt(v, d, unit) {
        if (v == null || isNaN(v)) { return "–"; }
        return Number(v).toFixed(d).replace(".", ",") + (unit || "");
    }

    function median(v) {
        if (!v.length) { return null; }
        v = v.slice().sort(function (a, b) { return a - b; });
        return v[Math.floor(v.length / 2)];
    }

    // "MM-DD HH:MM" -> klucz bloku "MM-DD|n" (n = 0..3) i etykieta "DD.MM 06–12"
    function blockKey(label) {
        var h = Number(String(label).slice(6, 8));
        return String(label).slice(0, 5) + "|" + Math.floor(h / BLOCK_H);
    }

    function blockLabel(key) {
        var p = key.split("|"), md = p[0].split("-"), n = Number(p[1]);
        function hh(x) { return (x < 10 ? "0" : "") + x; }
        return md[1] + "." + md[0] + "<br>" + hh(n * BLOCK_H) + "–" + hh((n + 1) * BLOCK_H);
    }

    function table(head, rows) {
        return "<table class=\"history-table\" style=\"width:100%; white-space:nowrap\"><thead><tr>" +
            head.map(function (h) { return "<th>" + h + "</th>"; }).join("") + "</tr></thead><tbody>" +
            rows.map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + c + "</td>"; }).join("") + "</tr>"; }).join("") +
            "</tbody></table>";
    }

    function renderStatus(st) {
        var txt = st.at ? "Ostatnie przeliczenie " + esc(st.at) + (st.took_s != null ? " (" + fmt(st.took_s, 1) + " s)" : "") +
            ", archiwum " + (st.days || 0) + " dni." : "Nauka jeszcze się nie uruchomiła.";
        var ramp = st.heater_ramp;
        if (st.at) {
            txt += ramp ? " Rozbieg dogrzewacza: " + fmt(ramp.min_per_c, 1) + " min na 1 °C zasilania, po 30 min ok. " +
                fmt(ramp.reach_c, 1, " °C") + " (" + ramp.n + " startów)." : " Rozbieg dogrzewacza: za mało startów przy zimnej wodzie.";
            txt += "<br><b>Planowanie</b>: nagrzewanie z mocy grzejników (kalibracja, a bez niej moc albo wymiary z konfiguracji) " +
                "i jednego współczynnika domu " + (st.heat_factor_used != null ? fmt(st.heat_factor_used, 2) : "0,70 (domyślny)") +
                (st.heat_factor_n ? " (pojemność do nagrzewania / ze stygnięcia, mediana " + st.heat_factor_n + " okresów pełnego otwarcia)" : "") +
                "; pomieszczenia bez mocy grzejników - k z nauki. Stygnięcie z jednego τ domu: " +
                (st.house_tau_used != null ? fmt(st.house_tau_used, 0, " h") : "domyślne 80 h") +
                (st.house_tau_n ? " (mediana " + st.house_tau_n + " nocnych okresów stygnięcia pomieszczeń z czujnikiem)" : "") +
                ". Wartości k, τ i opóźnienia pomieszczeń poniżej - podgląd.";
        }
        if ((st.reasons || []).length) { txt += "<br>" + st.reasons.map(esc).join("<br>"); }
        el("rn-status").innerHTML = txt;

        el("rn-current").innerHTML = table(["Pomieszczenie", "Nagrzewanie k (‰/K)", "Grzejniki stałe / EMS (‰/K)", "Opóźnienie grzejnika", "Stygnięcie τ (h)", "Tempo teraz"],
            (st.rooms || []).map(function (r) {
                var k = r.k_med != null ? "<b>" + fmt(r.k_med * 1000, 1) + "</b> (" + fmt(r.k_range[0] * 1000, 1) + "–" +
                    fmt(r.k_range[1] * 1000, 1) + ")" : "–";
                k += ", " + r.k_n + " z " + (r.heat_periods != null ? r.heat_periods : r.k_n) + " okresów" +
                    (r.rads ? " – planowanie: moc grzejników" + (r.c_ratio != null ? " (to pomieszczenie: współczynnik " + fmt(r.c_ratio, 2) + ", " + r.c_ratio_n + " okr.)" : "")
                        : r.k_on ? " – planowanie (brak mocy grzejników)" : " – za mało, planowanie: domyślne");
                var tau = r.tau_med != null ? "<b>" + fmt(r.tau_med, 0) + "</b> (" + fmt(r.tau_range[0], 0) + "–" +
                    fmt(r.tau_range[1], 0) + ")" : "–";
                tau += ", " + r.tau_n + " z " + (r.cool_periods != null ? r.cool_periods : r.tau_n) + " okresów" +
                    (r.tau_on ? "" : " – za mało");
                var lag = r.lag_min != null ? "<b>" + r.lag_min + " min</b> (" + r.lag_n + " okresów)" :
                    (r.lag_n ? r.lag_n + " okresów – za mało" : "–");
                var split = r.k_fixed != null ? fmt(r.k_fixed * 1000, 1) + " / " + (r.k_trv != null ? fmt(r.k_trv * 1000, 1) : "–") +
                    " (" + r.fixed_n + " okresów)" : (r.fixed_periods ? r.fixed_n + " z " + r.fixed_periods + " okresów – za mało" : "–");
                return [esc(r.name), k, split, lag, tau, r.a_now != null ? fmt(r.a_now, 2, " °C/h") : "–"];
            })) + "<div class=\"settings-hint\">Pogrubione – mediana, w nawiasie rozrzut użytych okresów. k tylko z okresów pełnego otwarcia " +
            "(wzrost co najmniej 0,3 °C) i używane w planowaniu tylko bez mocy grzejników; τ i opóźnienie pomieszczeń – tylko podgląd " +
            "(planowanie: τ domu, opóźnienie wg typu grzejnika). " +
            "„Grzejniki stałe / EMS” – w pomieszczeniu z grzejnikiem z głowicą ręczną albo bez głowicy: k części stałej (CO pracuje, " +
            "głowica EMS zamknięta) i reszta k dla grzejników z głowicą EMS; podział między kilka grzejników z głowicą EMS - wg kalibracji. " +
            "„Opóźnienie grzejnika” – minuty od otwarcia zaworu (przy ciepłej wodzie) do pierwszego wzrostu temperatury; " +
            "nagrzewanie planowane startuje o nie wcześniej, a k liczone jest z części okresu po nim. " +
            "„Tempo teraz” – nagrzewanie przy obecnym zasilaniu z krzywej.</div>";
    }

    // kind "heat": k = p[6], odrzucony gdy p[7]; "cool": tau = p[5], odrzucony gdy p[6]
    function renderBlocks(kind, host) {
        var st = data.status || {}, rooms = data.rooms || {};
        var keys = {};
        Object.keys(rooms).forEach(function (id) {
            (rooms[id][kind] || []).forEach(function (p) { keys[blockKey(p[0])] = true; });
        });
        // najnowsze z lewej
        var cols = Object.keys(keys).sort().reverse();
        if (!cols.length) { el(host).innerHTML = "<div class=\"settings-hint\">Brak okresów w archiwum.</div>"; return; }
        var rows = (st.rooms || []).map(function (r) {
            var periods = (rooms[r.id] || {})[kind] || [];
            var cur = kind === "heat" ? (r.k_med != null ? fmt(r.k_med * 1000, 1) : "–") : (r.tau_med != null ? fmt(r.tau_med, 0) : "–");
            return ["<b>" + esc(r.name) + "</b>", "<b>" + cur + "</b>"].concat(cols.map(function (key) {
                var vals = periods.filter(function (p) {
                    return blockKey(p[0]) === key && !(kind === "heat" ? p[7] : p[6]);
                }).map(function (p) { return kind === "heat" ? p[6] * 1000 : p[5]; });
                return vals.length ? fmt(median(vals), kind === "heat" ? 1 : 0) + " <span class=\"settings-hint\">(" + vals.length + ")</span>" : "";
            }));
        });
        el(host).innerHTML = table(["Pomieszczenie", "Aktualnie"].concat(cols.map(blockLabel)), rows);
    }

    function renderPeriods() {
        var id = el("rn-room").value, r = (data.rooms || {})[id] || {};
        function rej(reason) { return reason ? "<span class=\"settings-hint\">" + esc(reason) + "</span>" : "użyty"; }
        var heat = (r.heat || []).slice().reverse(), cool = (r.cool || []).slice().reverse();
        var html = "<b>Nagrzewanie</b>" + (heat.length ? table(["Start", "Czas", "Opóźnienie", "Pokój (po opóźnieniu)", "Zasilanie", "Zewn.", "k (‰/K)", ""],
            heat.map(function (p) {
                return [esc(p[0]), p[1] + " min", p[8] == null ? "–" : p[8] + " min", fmt(p[2], 1) + " → " + fmt(p[3], 1, " °C"),
                    fmt(p[4], 1, " °C"), fmt(p[5], 1, " °C"), p[6] == null ? "–" : fmt(p[6] * 1000, 1), rej(p[7])];
            })) : "<div class=\"settings-hint\">brak okresów</div>");
        var fixed = (r.fixed || []).slice().reverse();
        if (fixed.length) {
            html += "<div style=\"height:12px\"></div><b>Grzejniki stałe</b> (CO pracuje, głowica EMS zamknięta)" + table(["Start", "Czas", "Pokój", "Zasilanie", "Zewn.", "k (‰/K)", ""],
                fixed.map(function (p) {
                    return [esc(p[0]), p[1] + " min", fmt(p[2], 1) + " → " + fmt(p[3], 1, " °C"), fmt(p[4], 1, " °C"), fmt(p[5], 1, " °C"),
                        p[6] == null ? "–" : fmt(p[6] * 1000, 1), rej(p[7])];
                }));
        }
        html += "<div style=\"height:12px\"></div><b>Stygnięcie</b>" + (cool.length ? table(["Start", "Czas", "Pokój", "Zewn.", "τ (h)", ""],
            cool.map(function (p) {
                return [esc(p[0]), p[1] + " min", fmt(p[2], 1) + " → " + fmt(p[3], 1, " °C"), fmt(p[4], 1, " °C"),
                    p[5] == null ? "–" : fmt(p[5], 0), rej(p[6])];
            })) : "<div class=\"settings-hint\">brak okresów</div>");
        el("rn-periods").innerHTML = html;
    }

    function render() {
        var st = data.status || {};
        renderStatus(st);
        renderBlocks("heat", "rn-heat-blocks");
        renderBlocks("cool", "rn-cool-blocks");
        var sel = el("rn-room"), keep = sel.value;
        sel.innerHTML = (st.rooms || []).map(function (r) { return "<option value=\"" + esc(r.id) + "\">" + esc(r.name) + "</option>"; }).join("");
        if (keep) { sel.value = keep; }
        renderPeriods();
    }

    function load() {
        fetch("/heating/learn-data").then(function (r) { return r.json(); })
            .then(function (d) { data = d; render(); })
            .catch(function () { el("rn-status").innerHTML = "Nie udało się pobrać danych nauki."; });
    }

    el("rn-room").addEventListener("change", renderPeriods);
    el("rn-learn").addEventListener("click", function () {
        var btn = el("rn-learn");
        btn.disabled = true;
        el("rn-status").innerHTML = "Nauka z archiwum…";
        fetch("/heating/away-plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "learn" }) })
            .then(function (r) { return r.json(); })
            .then(function () { btn.disabled = false; load(); })
            .catch(function () { btn.disabled = false; el("rn-status").innerHTML = "Nauka nie powiodła się."; });
    });

    // ---------- pomiar grzejnikow niesterowanych (GET/POST /heating/radiator-test, ems/radiator_test.py) ----------

    var PHASES = { close: "zamykanie głowic EMS", heat: "grzanie dogrzewaczem", cool: "stygnięcie (pompa pracuje)" };
    var rtTimer = null;

    function resultTables(res) {
        var html = table(["Wynik", "Wartość"], [
            ["Grzejniki niesterowane z rurami", "<b>" + res.ua_w_k + " W/K</b> (na 1 °C różnicy woda − pomieszczenia)"],
            ["Pojemność cieplna obiegu", fmt(res.capacity_kwmin_k, 1) + " kW·min/K (ok. " + res.water_kg + " kg wody)"],
            ["Pomieszczenia średnio", fmt(res.room_c, 1, " °C")],
            ["Woda w czasie pomiaru", res.water_range ? fmt(res.water_range[0], 1) + "–" + fmt(res.water_range[1], 1, " °C") : "–"],
            ["Próbek / błąd dopasowania", res.samples + " / " + fmt(res.rms_k_min, 3) + " K/min"]
        ]);
        html += table(["Średnia temperatura wody w obiegu", "Moc grzejników niesterowanych z rurami"], (res.at || []).map(function (a) {
            return [fmt(a.water_c, 0, " °C") + " (zasilanie ok. " + fmt(a.water_c + 2, 0, " °C") + ")", fmt(a.kw, 2, " kW")];
        }));
        return html;
    }

    // kalibracje grzejnikow z glowica EMS (pomiar z otwarta tylko jego glowica minus pomiar bazowy)
    function calibratedTable(d) {
        var keys = Object.keys(d.calibrated || {});
        if (!keys.length) { return ""; }
        return "<div style=\"height:10px\"></div><b>Skalibrowane grzejniki</b>" + table(["Grzejnik", "Pomiar", "UA", "Moc 75/65/20 z pomiaru", "Moc nominalna", "Woda", ""],
            keys.map(function (k) {
                var r = d.calibrated[k];
                if (r.error) { return [esc(r.name || k), esc(r.started), "–", "–", "–", "–", esc(r.error)]; }
                return [esc(r.name || k), esc(r.started), r.rad_ua_w_k != null ? r.rad_ua_w_k + " W/K" : "–",
                    r.rad_power_75_w != null ? "<b>" + r.rad_power_75_w + " W</b>" : "–",
                    r.power_nominal_w ? r.power_nominal_w + " W" : "–",
                    r.rad_water_kg != null ? r.rad_water_kg + " kg" : "–",
                    esc([r.note, r.warning].filter(Boolean).join("; "))];
            })) + "<div class=\"settings-hint\">Moc z pomiaru przeliczona na 75/65/20 (wykładnik 1,3) do porównania z nominalną lub z wymiarów. " +
            "Woda - pojemność grzejnika (różnica pojemności obiegu), szacunek z dużym rozrzutem.</div>";
    }

    function renderTest(d) {
        var run = d.running, res = d.result;
        el("rt-start").hidden = !!run;
        el("rt-target").hidden = !!run;
        el("rt-stop").hidden = !run;
        var sel = el("rt-target"), keep = sel.value;
        sel.innerHTML = "<option value=\"\">Pomiar bazowy - wszystkie głowice EMS zamknięte</option>" + (d.radiators || []).map(function (r) {
            return "<option value=\"" + esc(r.key) + "\">Kalibracja: " + esc(r.name) + "</option>";
        }).join("");
        sel.value = keep;
        if (run) {
            var l = run.last || {};
            var open = Object.keys(run.valves || {}).filter(function (k) { return run.valves[k] > 0; })
                .map(function (k) { return esc(k) + " " + run.valves[k] + " %"; });
            el("rt-status").innerHTML = "<b>Trwa " + (run.target ? "kalibracja: " + esc(run.target) : "pomiar bazowy") + "</b> (od " + esc(run.started) + "): " +
                (run.target ? (run.sel_open ? "głowica kalibrowana otwarta, " : "<span style=\"color:#b45309\">głowica kalibrowana nie zgłasza otwarcia</span>, ") : "") +
                PHASES[run.phase] + ", " +
                run.phase_min + " z " + run.phase_max_min + " min. Dogrzewacz " + fmt(l.supply_c, 1) + " / " + fmt(l.return_c, 1) +
                " °C, moc " + fmt(l.power_kw, 2, " kW") + ", pomieszczenia średnio " + fmt(l.room_c, 1, " °C") + ". " +
                (open.length ? "<span style=\"color:#b45309\">Otwarte zawory: " + open.join(", ") + "</span>" : "Zawory głowic EMS zamknięte.") +
                (run.note ? " <span style=\"color:#b45309\">" + esc(run.note) + "</span>" : "");
        } else {
            var base = d.base;
            el("rt-status").innerHTML = base ? "Pomiar bazowy " + esc(base.started) + "–" + esc(base.ended) +
                (base.aborted ? " (przerwany)" : "") + "." : "Pomiaru bazowego jeszcze nie było - zrób go przed kalibracją grzejników.";
        }
        var base = d.base, html = "";
        if (base && base.error) { html += "<div class=\"settings-hint\">Pomiar bazowy bez wyniku: " + esc(base.error) + ".</div>"; }
        else if (base) {
            html += "<b>Pomiar bazowy</b> (wszystkie głowice EMS zamknięte)" + resultTables(base);
            if (base.warning || base.note) {
                html += "<div class=\"settings-hint\" style=\"color:#b45309\">" + esc([base.note, base.warning].filter(Boolean).join("; ")) + "</div>";
            }
        }
        html += calibratedTable(d);
        el("rt-result").innerHTML = html;
    }

    function loadTest() {
        fetch("/heating/radiator-test").then(function (r) { return r.json(); }).then(function (d) {
            renderTest(d);
            clearTimeout(rtTimer);
            if (d.running) { rtTimer = setTimeout(loadTest, 15000); }
        }).catch(function () { el("rt-status").innerHTML = "Nie udało się pobrać stanu pomiaru."; });
    }

    function sendTest(action) {
        var body = { action: action };
        if (action === "start" && el("rt-target").value) { body.radiator = el("rt-target").value; }
        fetch("/heating/radiator-test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
            .then(function (r) { return r.json(); })
            .then(function (res) { if (res && res.ok === false) { window.alert(res.message || res.error); } loadTest(); })
            .catch(function () { window.alert("Brak odpowiedzi kontrolera."); });
    }

    el("rt-start").addEventListener("click", function () {
        var cal = el("rt-target").value;
        if (window.confirm((cal ? "Kalibracja grzejnika trwa ok. 1 h: otwarta tylko jego głowica, pozostałe zamknięte" :
            "Pomiar trwa ok. 1 h: głowice EMS zamknięte") + ", kocioł i zasobnik zablokowane. Rozpocząć?")) { sendTest("start"); }
    });
    el("rt-stop").addEventListener("click", function () {
        if (window.confirm("Przerwać pomiar? Wynik policzy się z dotychczasowych próbek, o ile wystarczą.")) { sendTest("stop"); }
    });

    load();
    loadTest();
})();
