const http = require('http');
const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const PORT = Number(process.env.PORT) || 3000;

// Testi 1 (nendirektori e paster -> bind-mount direkt te /app/data):
const DB_PATH = path.join(__dirname, 'data', 'hardcoded.db');

// Testi 2 (ne rrenje /app -> symlink drejt /data/auto/root/hardcoded.db):
// Zevendeso rreshtin me siper me kete nese do te testosh rastin me symlink:
// const DB_PATH = path.join(__dirname, 'hardcoded.db');

const dbDir = path.dirname(DB_PATH);
try {
    fs.mkdirSync(dbDir, { recursive: true });
} catch (err) {
    console.error(`[DB] GABIM: Nuk u krijua dot dosja "${dbDir}": ${err.message}`);
    process.exit(1);
}

const existedBefore = fs.existsSync(DB_PATH);
let isSymlink = false;
try {
    isSymlink = fs.lstatSync(DB_PATH).isSymbolicLink();
} catch (_) {}

console.log(`[DB] Po hapet databaza hardcoded ne: ${DB_PATH} (symlink=${isSymlink})`);

const db = new sqlite3.Database(DB_PATH, (openErr) => {
    if (openErr) {
        console.error(`[DB] GABIM: Nuk u krijua/lidh dot databaza SQLite: ${openErr.message}`);
        process.exit(1);
    }

    if (existedBefore) {
        console.log(`[DB] U gjet databaza ekzistuese (te dhenat mbijetuan) dhe u lidh me sukses.`);
    } else {
        console.log(`[DB] U krijua me sukses databaza e re dhe u lidh me sukses.`);
    }

    db.serialize(() => {
        db.run('PRAGMA journal_mode = WAL;', (walErr) => {
            if (walErr) {
                console.error(`[DB] GABIM ne WAL mode: ${walErr.message}`);
            } else {
                console.log('[DB] WAL mode u aktivizua me sukses.');
            }
        });

        db.run(
            `CREATE TABLE IF NOT EXISTS boot_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                note TEXT NOT NULL,
                created_at TEXT NOT NULL
            )`,
            (tableErr) => {
                if (tableErr) {
                    console.error(`[DB] GABIM: Nuk u krijua dot tabela: ${tableErr.message}`);
                    process.exit(1);
                }

                const now = new Date().toISOString();
                db.run(
                    'INSERT INTO boot_logs (note, created_at) VALUES (?, ?)',
                    ['Server startup / deploy', now],
                    (insertErr) => {
                        if (insertErr) {
                            console.error(`[DB] GABIM: Deshtoi shkrimi ne databaze: ${insertErr.message}`);
                            process.exit(1);
                        }

                        db.get('SELECT COUNT(*) AS total FROM boot_logs', (countErr, row) => {
                            if (countErr) {
                                console.error(`[DB] GABIM: Deshtoi leximi nga databaza: ${countErr.message}`);
                                process.exit(1);
                            }
                            console.log(`[DB] Shkrimi dhe leximi u kryen me sukses. Rekorde totale ne DB: ${row.total}`);
                            startHttpServer();
                        });
                    }
                );
            }
        );
    });
});

function startHttpServer() {
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

        if (url.pathname === '/health') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ ok: true }));
        }

        if (url.pathname === '/add') {
            const note = url.searchParams.get('note') || 'Manual test entry';
            const now = new Date().toISOString();
            return db.run(
                'INSERT INTO boot_logs (note, created_at) VALUES (?, ?)',
                [note, now],
                function (err) {
                    if (err) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ ok: false, error: err.message }));
                    }
                    res.writeHead(201, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: true, id: this.lastID, note, created_at: now }));
                }
            );
        }

        db.all('SELECT id, note, created_at FROM boot_logs ORDER BY id DESC LIMIT 20', (err, rows) => {
            if (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ ok: false, error: err.message }));
            }

            let realPath = DB_PATH;
            try {
                realPath = fs.realpathSync(DB_PATH);
            } catch (_) {}

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
                JSON.stringify(
                    {
                        ok: true,
                        dbPath: DB_PATH,
                        realPath,
                        isSymlink,
                        totalReturned: rows.length,
                        rows
                    },
                    null,
                    2
                )
            );
        });
    });

    server.listen(PORT, '0.0.0.0', () => {
        console.log(`[SERVER] Aplikacioni u nis me sukses ne porten ${PORT}.`);
    });
}
