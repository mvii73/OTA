// Straty pomieszczen (www/room_losses.py): GET /heating/losses?days=N (ems/room_losses.py) -
// straty teraz, doby (model wobec ciepla dostarczonego) i pomieszczenia. Tylko podglad.
(function () {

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

    function dayLabel(day) { return String(day.date || "").slice(5).split("-").reverse().join("."); }

    function card(label, value, note) {
        return "<div style=\"flex:1 1 150px; border:1px solid var(--border); border-radius:10px; padding:8px 10px\">" +
            "<div class=\"settings-hint\">" + esc(label) + "</div><div style=\"font-size:18px; font-weight:600\">" + value + "</div>" +
            (note ? "<div class=\"settings-hint\">" + note + "</div>" : "") + "</div>";
    }

    function renderNow(n) {
        el("rl-now").innerHTML = "<div style=\"display:flex; flex-wrap:wrap; gap:8px; margin-bottom:8px\">" +
            card("Straty wszystkich pomieszczeń", fmt(n.loss_kw, 2, " kW"), "na zewnątrz " + fmt(n.outdoor_c, 1, " °C")) +
            card("Z tego w zapotrzebowaniu", fmt(n.counted_kw, 2, " kW"), "pomieszczenia grzejące i grzejniki bez sterowania") +
            card("Zapotrzebowanie", fmt(n.demand_kw, 2, " kW"), "decyzja sterowania") +
            "</div>Straty obliczeniowe " + fmt(n.design_load_kw, 1, " kW") + ", H = " + fmt(n.h_kw_k * 1000, 0, " W/K") + ".";
    }

    function renderDays(days) {
        el("rl-days-table").innerHTML = "<table class=\"history-table\" style=\"width:100%; white-space:nowrap\"><thead><tr>" +
            "<th>Doba</th><th>Godzin</th><th>Na zewn. śr.</th><th>Straty (model)</th><th>Dostarczone</th><th>w tym gaz</th>" +
            "<th>w tym dogrzewacz</th><th>Dostarczone / model</th></tr></thead><tbody>" +
            days.map(function (day) {
                if (day.error) { return "<tr><td>" + esc(dayLabel(day)) + "</td><td colspan=\"7\">brak archiwum</td></tr>"; }
                return "<tr><td>" + esc(dayLabel(day)) + (day.today ? " (do teraz)" : "") + "</td><td>" + fmt(day.hours, 1) + "</td><td>" +
                    fmt(day.outdoor_avg_c, 1, " °C") + "</td><td>" + fmt(day.loss_kwh, 1, " kWh") + "</td><td>" + fmt(day.delivered_kwh, 1, " kWh") +
                    "</td><td>" + fmt(day.gas_heat_kwh, 1, " kWh") + "</td><td>" + fmt(day.heater_kwh, 1, " kWh") + "</td><td>" +
                    (day.ratio != null ? fmt(day.ratio * 100, 0, " %") : "–") + "</td></tr>";
            }).join("") + "</tbody></table>";
    }

    function renderRooms(n, days) {
        el("rl-rooms").innerHTML = "<table class=\"history-table\" style=\"width:100%; white-space:nowrap\"><thead><tr>" +
            "<th>Pomieszczenie</th><th>Kubatura</th><th>Straty H</th><th>Temperatura</th><th>Straty teraz</th><th>W zapotrzebowaniu</th>" +
            days.map(function (day) { return "<th>" + esc(dayLabel(day)) + " (śr. temp.)</th>"; }).join("") + "</tr></thead><tbody>" +
            (n.rooms || []).map(function (r) {
                return "<tr><td>" + esc(r.name) + (r.heating ? " <span class=\"settings-hint\">grzeje</span>" : "") + "</td><td>" +
                    fmt(r.volume_m3, 0, " m³") + "</td><td>" + fmt(r.h_w_k, 0, " W/K") + "</td><td>" +
                    (r.temp != null ? fmt(r.temp, 1, " °C") : "brak odczytu") +
                    (r.temp_source && r.temp_source !== "odczyt" ? " <span class=\"settings-hint\">(" + esc(r.temp_source) + ")</span>" : "") +
                    "</td><td>" + fmt(r.loss_kw, 2, " kW") + "</td><td>" + fmt(r.demand_kw, 2, " kW") + "</td>" +
                    days.map(function (day) {
                        var x = (day.rooms || []).filter(function (q) { return q.id === r.id; })[0];
                        return "<td>" + (x && x.kwh != null ? fmt(x.kwh, 1, " kWh") + " (" + fmt(x.temp_avg, 1, " °C") + ")" : "–") + "</td>";
                    }).join("") + "</tr>";
            }).join("") + "</tbody></table>";
    }

    function load() {
        el("rl-now").textContent = "Wczytywanie…";
        fetch("/heating/losses?days=" + el("rl-days").value).then(function (r) { return r.json(); }).then(function (d) {
            if (!d || d.error) { el("rl-now").textContent = "Błąd: " + (d && d.error); return; }
            renderNow(d.now || {});
            renderDays(d.days || []);
            renderRooms(d.now || {}, d.days || []);
        }).catch(function () { el("rl-now").textContent = "Brak odpowiedzi kontrolera."; });
    }

    el("rl-days").addEventListener("change", load);
    load();
})();
