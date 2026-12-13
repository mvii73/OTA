// Kopia ustawien (www/backup.py, core/backup.py).
// Eksport: GET /config/backup/list, potem kazdy plik GET /config/backup/file?path= - paczke (JSON z plikami
// w base64) sklada przegladarka. Import: POST /config/backup/upload {start} / {path, offset, data} kawalkami,
// POST /config/backup/commit {files: [{path, size}]} - restart, podmiana w boot.py.
(function () {

    var FORMAT = "ems-backup-1";
    var CHUNK = 4096;
    var DEFAULT_EXPORT = { settings: true, data: true, wifi: true, history: false, other: true };
    var DEFAULT_IMPORT = { settings: true, data: true, wifi: false, history: true, other: true };

    var info = null;      // odpowiedz /config/backup/list
    var bundle = null;    // wczytana paczka importu

    function el(id) { return document.getElementById(id); }

    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c];
        });
    }

    function size(b) {
        if (b == null) { return "–"; }
        if (b < 1024) { return b + " B"; }
        if (b < 1048576) { return (b / 1024).toFixed(1).replace(".", ",") + " KB"; }
        return (b / 1048576).toFixed(2).replace(".", ",") + " MB";
    }

    function msg(id, text, error) {
        var m = el(id);
        m.textContent = text || "";
        m.style.color = error ? "var(--danger)" : "";
    }

    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

    // zapytanie z ponowieniem (sterownik zajety - 503 "busy" w trakcie blokujacych operacji)
    function req(url, opts, tries) {
        tries = tries == null ? 6 : tries;
        return fetch(url, opts).then(function (r) {
            if (r.status === 503 && tries > 0) { return wait(1500).then(function () { return req(url, opts, tries - 1); }); }
            if (!r.ok) { throw new Error("HTTP " + r.status + " " + url); }
            return r;
        }, function (e) {
            if (tries > 0) { return wait(1500).then(function () { return req(url, opts, tries - 1); }); }
            throw e;
        });
    }

    function post(url, body) {
        return req(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                if (!d || d.error) { throw new Error((d && d.error || "błąd") + (d && d.path ? " (" + d.path + ")" : "")); }
                return d;
            });
    }

    function toB64(bytes) {
        var s = "";
        for (var i = 0; i < bytes.length; i += 8192) {
            s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        }
        return btoa(s);
    }

    function catRows(prefix, files, defaults) {
        var by = {};
        files.forEach(function (f) {
            var c = by[f.cat] || (by[f.cat] = { n: 0, size: 0 });
            c.n += 1;
            c.size += f.size;
        });
        return "<table class=\"history-table\" style=\"width:100%\"><tbody>" + info.categories.filter(function (c) {
            return by[c.key];
        }).map(function (c) {
            var s = by[c.key];
            return "<tr><td style=\"width:28px\"><input type=\"checkbox\" id=\"" + prefix + c.key + "\"" +
                (defaults[c.key] ? " checked" : "") + "></td><td><label for=\"" + prefix + c.key + "\"><b>" + esc(c.label) +
                "</b></label><div class=\"settings-hint\">" + esc(c.hint) + "</div></td><td style=\"white-space:nowrap\">" +
                s.n + " pl., " + size(s.size) + "</td></tr>";
        }).join("") + "</tbody></table>";
    }

    function chosen(prefix, files) {
        return files.filter(function (f) {
            var box = el(prefix + f.cat);
            return box && box.checked;
        });
    }

    // ---------------- eksport ----------------

    function loadList() {
        return req("/config/backup/list").then(function (r) { return r.json(); }).then(function (d) {
            info = d;
            el("bk-export").innerHTML = catRows("bk-e-", d.files, DEFAULT_EXPORT);
            el("bk-download").disabled = false;
            msg("bk-export-msg", "Wersja oprogramowania: " + (d.version || "?") + ", wolne miejsce: " + size(d.free));
        }).catch(function (e) { msg("bk-export-msg", "Brak odpowiedzi kontrolera: " + e.message, true); });
    }

    function download() {
        var files = chosen("bk-e-", info.files);
        if (!files.length) { msg("bk-export-msg", "Nic nie wybrano.", true); return; }
        el("bk-download").disabled = true;
        var out = [];
        var i = 0;

        function next() {
            if (i >= files.length) { return Promise.resolve(); }
            var f = files[i++];
            msg("bk-export-msg", "Pobieranie " + i + " / " + files.length + ": " + f.path);
            return req("/config/backup/file?path=" + f.path).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
                var bytes = new Uint8Array(buf);
                out.push({ path: f.path, cat: f.cat, size: bytes.length, b64: toB64(bytes) });
                return next();
            });
        }

        next().then(function () {
            var now = new Date();
            var pack = { format: FORMAT, version: info.version, created: now.toISOString(), host: location.host, files: out };
            var blob = new Blob([JSON.stringify(pack)], { type: "application/json" });
            var a = document.createElement("a");
            var d = now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2) + "-" + ("0" + now.getDate()).slice(-2);
            a.href = URL.createObjectURL(blob);
            a.download = "ems-kopia-" + d + ".json";
            document.body.appendChild(a);
            a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
            msg("bk-export-msg", "Zapisano " + out.length + " plików (" + size(blob.size) + ").");
        }).catch(function (e) {
            msg("bk-export-msg", "Błąd: " + e.message, true);
        }).then(function () { el("bk-download").disabled = false; });
    }

    // ---------------- import ----------------

    function readFile(file) {
        var reader = new FileReader();
        reader.onload = function () {
            try {
                var p = JSON.parse(reader.result);
                if (!p || p.format !== FORMAT || !Array.isArray(p.files)) { throw new Error("to nie jest kopia ustawień EMS"); }
                bundle = p;
            } catch (e) {
                bundle = null;
                el("bk-import").innerHTML = "";
                el("bk-upload").disabled = true;
                msg("bk-import-msg", "Nieprawidłowy plik: " + e.message, true);
                return;
            }
            var files = bundle.files.map(function (f) { return { path: f.path, cat: f.cat || "other", size: f.size }; });
            el("bk-import").innerHTML = "<div class=\"settings-hint\" style=\"padding-bottom:6px\">Kopia z " +
                esc((bundle.created || "").slice(0, 16).replace("T", " ")) + ", wersja " + esc(bundle.version || "?") +
                ", " + esc(bundle.host || "") + "</div>" + catRows("bk-i-", files, DEFAULT_IMPORT);
            el("bk-upload").disabled = false;
            msg("bk-import-msg", "");
        };
        reader.readAsText(file);
    }

    function upload() {
        var files = bundle.files.filter(function (f) {
            var box = el("bk-i-" + (f.cat || "other"));
            return box && box.checked;
        });
        if (!files.length) { msg("bk-import-msg", "Nic nie wybrano.", true); return; }
        var total = files.reduce(function (s, f) { return s + f.size; }, 0);
        if (info && info.free != null && total > info.free * 0.9) {
            msg("bk-import-msg", "Za mało miejsca: " + size(total) + " przy wolnych " + size(info.free) +
                " - pomiń historię.", true);
            return;
        }
        if (!confirm("Wgrać " + files.length + " plików (" + size(total) + ") i uruchomić sterownik ponownie? " +
                     "Obecne pliki zostaną zastąpione.")) { return; }
        el("bk-upload").disabled = true;
        var sent = 0;

        function sendFile(f) {
            var bin = atob(f.b64);
            var offset = 0;

            function part() {
                var piece = bin.substring(offset, offset + CHUNK);
                return post("/config/backup/upload", { path: f.path, offset: offset, data: btoa(piece) }).then(function () {
                    offset += CHUNK;
                    sent += piece.length;
                    msg("bk-import-msg", "Wgrywanie " + Math.round(sent * 100 / Math.max(1, total)) + " %: " + f.path);
                    return offset < bin.length ? part() : null;
                });
            }

            return part();
        }

        var i = 0;

        function next() {
            if (i >= files.length) { return Promise.resolve(); }
            return sendFile(files[i++]).then(next);
        }

        post("/config/backup/upload", { start: true }).then(next).then(function () {
            return post("/config/backup/commit", { files: files.map(function (f) { return { path: f.path, size: f.size }; }) });
        }).then(function () {
            msg("bk-import-msg", "Wgrano - sterownik uruchamia się ponownie…");
            return wait(8000).then(function poll() {
                return fetch("/config/backup/list").then(function (r) {
                    if (!r.ok) { throw new Error(); }
                    location.reload();
                }).catch(function () { return wait(3000).then(poll); });
            });
        }).catch(function (e) {
            msg("bk-import-msg", "Błąd: " + e.message + " - nic nie zostało podmienione.", true);
            post("/config/backup/cancel", {}).catch(function () {});
            el("bk-upload").disabled = false;
        });
    }

    el("bk-download").addEventListener("click", download);
    el("bk-file").addEventListener("change", function () {
        if (this.files && this.files[0]) { readFile(this.files[0]); }
    });
    el("bk-upload").addEventListener("click", function () { if (bundle) { upload(); } });

    loadList();
})();
