// Dane w pamieci podrecznej (www/cache_admin.py): GET /config/cache/data - lista
// (services/cache_admin.py), POST {"key"} - oznaczenie jako nieaktualne.
(function () {

    function el(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c];
        });
    }

    function dur(s) {
        if (s == null) { return "–"; }
        if (s < 60) { return s + " s"; }
        if (s < 3600) { return Math.round(s / 60) + " min"; }
        if (s < 86400) { return (s / 3600).toFixed(1).replace(".", ",") + " h"; }
        return (s / 86400).toFixed(1).replace(".", ",") + " d";
    }

    function message(text, error) {
        var m = el("ca-message");
        m.textContent = text || "";
        m.style.color = error ? "var(--danger)" : "";
    }

    function render(d) {
        el("ca-list").innerHTML = "<table class=\"history-table\" style=\"width:100%\"><thead><tr><th>Dane</th><th>Wiek</th>" +
            "<th>Ważność</th><th>Stan</th><th></th></tr></thead><tbody>" +
            (d.items || []).map(function (c) {
                var state = c.error ? "błąd: " + esc(c.error) : c.stale ? "nieaktualne - odświeżenie przy pierwszym użyciu" : "";
                return "<tr><td>" + esc(c.name) + (c.note ? "<div class=\"settings-hint\">" + esc(c.note) + "</div>" : "") +
                    "</td><td>" + dur(c.age_s) + "</td><td>" + (c.ttl_s ? dur(c.ttl_s) : "do odświeżenia") + "</td><td>" + state +
                    "</td><td><button type=\"button\" class=\"maintenance-button maintenance-button-dark\" data-key=\"" + esc(c.key) +
                    "\">Oznacz jako nieaktualne</button></td></tr>";
            }).join("") + "</tbody></table>";
    }

    function load(body) {
        var opts = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
        return fetch("/config/cache/data", opts).then(function (r) { return r.json(); }).then(function (d) {
            if (!d || d.error) { message("Błąd: " + (d && d.error), true); return; }
            render(d);
            if (body) { message("Oznaczono jako nieaktualne - odświeżenie przy pierwszym użyciu."); }
        }).catch(function () { message("Brak odpowiedzi kontrolera.", true); });
    }

    el("ca-list").addEventListener("click", function (e) {
        var key = e.target && e.target.getAttribute("data-key");
        if (key) { message("…"); load({ key: key }); }
    });

    load();
})();
