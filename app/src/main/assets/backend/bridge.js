const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 3000;
const HOME_DIR = process.env.HOME || '/data/data/com.termux/files/home';
const PREFIX_DIR = process.env.PREFIX || '/data/data/com.termux/files/usr';
const BACKEND_DIR = path.join(HOME_DIR, 'clim-backend');
const GEMINI_DIR = path.join(HOME_DIR, '.gemini');
const AUTH_FILE = path.join(BACKEND_DIR, 'auth.json');
const STATUS_FILE = path.join(BACKEND_DIR, 'setup_status.json');
const ENV_FILE = path.join(GEMINI_DIR, '.env');
const SETTINGS_FILE = path.join(GEMINI_DIR, 'settings.json');

let currentModel = 'gemini-2.5-pro';
let messageCount = 0;

// Active Google OAuth child process state
let activeAuthProc = null;
let activeAuthUrl = null;
let activeAuthNeedsCode = false;
let activeAuthLog = '';

const AVAILABLE_MODELS = [
    'gemini-2.5-pro',
    'gemini-2.5-flash',
    'gemini-2.0-flash'
];

function stripAnsi(str) {
    return String(str || '').replace(
        // eslint-disable-next-line no-control-regex
        /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g,
        ''
    );
}

function buildCliEnv(extraEnv = {}) {
    const basePath = `${PREFIX_DIR}/bin:${HOME_DIR}/.npm-global/bin:${process.env.PATH || ''}`;
    const certPath = path.join(PREFIX_DIR, 'etc', 'tls', 'cert.pem');
    const existingNodeOpts = process.env.NODE_OPTIONS || '';
    const nodeOpts = existingNodeOpts.includes('dns-result-order')
        ? existingNodeOpts
        : `${existingNodeOpts} --dns-result-order=ipv4first`.trim();
    const env = {
        ...process.env,
        HOME: HOME_DIR,
        PREFIX: PREFIX_DIR,
        PATH: basePath,
        LD_LIBRARY_PATH: `${PREFIX_DIR}/lib${process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : ''}`,
        NODE_OPTIONS: nodeOpts,
        NO_COLOR: '1',
        FORCE_COLOR: '0',
        ...extraEnv
    };
    if (fs.existsSync(certPath)) {
        env.SSL_CERT_FILE = certPath;
        env.CURL_CA_BUNDLE = certPath;
        env.NODE_EXTRA_CA_CERTS = certPath;
    }

    const savedKey = getSavedApiKey();
    if (savedKey && !extraEnv.GEMINI_API_KEY) {
        env.GEMINI_API_KEY = savedKey;
    }
    return env;
}

function ensureDir(dir) {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

function readJsonSafe(filePath) {
    try {
        if (!fs.existsSync(filePath)) return null;
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
        return null;
    }
}

function writeJsonSafe(filePath, obj, mode = 0o644) {
    ensureDir(path.dirname(filePath));
    const tmp = `${filePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', { mode });
    fs.renameSync(tmp, filePath);
}

function writeReadyStatus() {
    try {
        writeJsonSafe(STATUS_FILE, {
            stage: 'ready',
            percent: 100,
            message: 'Gemini CLIM hazırdır!',
            error: ''
        });
    } catch {
        // ignore status write error
    }
}

function getSavedApiKey() {
    const authData = readJsonSafe(AUTH_FILE);
    if (authData && typeof authData.apiKey === 'string' && authData.apiKey.trim()) {
        return authData.apiKey.trim();
    }
    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
        return process.env.GEMINI_API_KEY.trim();
    }
    try {
        if (fs.existsSync(ENV_FILE)) {
            const envText = fs.readFileSync(ENV_FILE, 'utf8');
            const m = envText.match(/^GEMINI_API_KEY\s*=\s*(.+)$/m);
            if (m && m[1]) {
                return m[1].trim().replace(/^["']|["']$/g, '');
            }
        }
    } catch {
        // ignore
    }
    return null;
}

function getOAuthInfo() {
    const oauthCreds = path.join(GEMINI_DIR, 'oauth_creds.json');
    const googleAccounts = path.join(GEMINI_DIR, 'google_accounts.json');
    const legacyCreds = path.join(GEMINI_DIR, 'credentials.json');

    let hasCreds = false;
    let account = null;

    const credsObj = readJsonSafe(oauthCreds) || readJsonSafe(legacyCreds);
    if (credsObj && (credsObj.access_token || credsObj.refresh_token || credsObj.id_token)) {
        hasCreds = true;
    }

    const accountsObj = readJsonSafe(googleAccounts);
    if (accountsObj) {
        if (typeof accountsObj.active === 'string' && accountsObj.active.trim()) {
            account = accountsObj.active.trim();
            hasCreds = true;
        } else if (Array.isArray(accountsObj.accounts) && accountsObj.accounts.length > 0) {
            account = String(accountsObj.accounts[0].email || accountsObj.accounts[0]);
            hasCreds = true;
        }
    }

    return { hasCreds, account };
}

function getAuthStatus() {
    const oauth = getOAuthInfo();
    if (oauth.hasCreds) {
        return {
            authenticated: true,
            method: 'google',
            account: oauth.account || 'Google Account',
            oauthPending: false,
            authUrl: null,
            needsCode: false
        };
    }

    const apiKey = getSavedApiKey();
    if (apiKey) {
        const masked = apiKey.length > 8
            ? `${apiKey.slice(0, 4)}••••${apiKey.slice(-4)}`
            : 'API Key';
        return {
            authenticated: true,
            method: 'apikey',
            account: masked,
            oauthPending: false,
            authUrl: null,
            needsCode: false
        };
    }

    return {
        authenticated: false,
        method: null,
        account: null,
        oauthPending: Boolean(activeAuthProc && !activeAuthProc.killed),
        authUrl: activeAuthUrl,
        needsCode: activeAuthNeedsCode
    };
}

function updateGeminiSettingsAuthType(authType) {
    try {
        ensureDir(GEMINI_DIR);
        const settings = readJsonSafe(SETTINGS_FILE) || {};
        settings.selectedAuthType = authType;
        if (!settings.security || typeof settings.security !== 'object') {
            settings.security = {};
        }
        if (!settings.security.auth || typeof settings.security.auth !== 'object') {
            settings.security.auth = {};
        }
        settings.security.auth.selectedType = authType;
        writeJsonSafe(SETTINGS_FILE, settings);
    } catch {
        // ignore settings write error
    }
}

function stopActiveAuthProc() {
    if (activeAuthProc) {
        try {
            activeAuthProc.kill('SIGTERM');
        } catch {
            // ignore
        }
        activeAuthProc = null;
    }
    activeAuthUrl = null;
    activeAuthNeedsCode = false;
    activeAuthLog = '';
}

function extractGoogleAuthUrl(text) {
    const clean = stripAnsi(text).replace(/\r/g, '');
    // Capture full URL even if terminal wrapped it across lines
    const idx = clean.indexOf('https://accounts.google.com/');
    if (idx === -1) return null;

    const slice = clean.slice(idx);
    const lines = slice.split('\n');
    let url = lines[0].trim();
    // If wrapped mid-URL (continuation lines look like query params/tokens with no spaces)
    for (let i = 1; i < lines.length && i < 8; i++) {
        const nextLine = lines[i].trim();
        if (!nextLine) break;
        if (/\s/.test(nextLine)) break;
        if (/^(Enter|Waiting|Please|Paste|Press|Code)/i.test(nextLine)) break;
        if (/^[A-Za-z0-9%_=&./:+~-]+$/.test(nextLine)) {
            url += nextLine;
        } else {
            break;
        }
    }
    const match = url.match(/https:\/\/accounts\.google\.com\/[^\s"'<>]+/);
    if (!match) return null;
    const candidate = match[0].replace(/[.,;)\]]+$/, '');
    // Make sure essential OAuth params have arrived before returning
    if (!candidate.includes('client_id=') && candidate.length < 80) return null;
    return candidate;
}

function startGoogleOAuth() {
    return new Promise((resolve) => {
        const current = getAuthStatus();
        if (current.authenticated && current.method === 'google') {
            return resolve({
                ok: true,
                authenticated: true,
                method: 'google',
                account: current.account
            });
        }

        stopActiveAuthProc();
        updateGeminiSettingsAuthType('oauth-personal');

        const env = buildCliEnv({
            NO_BROWSER: 'true',
            COLUMNS: '400',
            LINES: '40',
            TERM: 'xterm-256color'
        });
        delete env.GEMINI_API_KEY;
        delete env.CI;

        // Gemini CLI requires an interactive TTY (PTY) for manual/OAuth login on Android
        const scriptBin = path.join(PREFIX_DIR, 'bin', 'script');
        const hasScript = fs.existsSync(scriptBin);

        console.log('[Gemini CLIM] Google OAuth (interactive PTY) başladılır, script:', hasScript);
        const child = hasScript
            ? spawn(scriptBin, ['-qefc', 'stty cols 400 rows 40 2>/dev/null; exec gemini --debug', '/dev/null'], {
                cwd: HOME_DIR,
                env,
                stdio: ['pipe', 'pipe', 'pipe']
            })
            : spawn('gemini', ['--debug'], {
                cwd: HOME_DIR,
                env,
                stdio: ['pipe', 'pipe', 'pipe']
            });

        activeAuthProc = child;
        activeAuthUrl = null;
        activeAuthNeedsCode = true;
        activeAuthLog = '';

        let settled = false;
        let urlFlushTimer = null;
        let autoSelectedMenu = false;

        const finish = (payload) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (urlFlushTimer) {
                clearTimeout(urlFlushTimer);
                urlFlushTimer = null;
            }
            resolve(payload);
        };

        const tryEmitCapturedUrl = () => {
            const foundUrl = extractGoogleAuthUrl(activeAuthLog);
            if (foundUrl && !activeAuthUrl) {
                activeAuthUrl = foundUrl;
                console.log('[Gemini CLIM] Google OAuth linki tutuldu (uzunluq:', activeAuthUrl.length, ')');
                finish({
                    ok: true,
                    authenticated: false,
                    authUrl: activeAuthUrl,
                    needsCode: activeAuthNeedsCode,
                    status: 'pending'
                });
            }
        };

        const handleChunk = (chunk) => {
            const text = stripAnsi(chunk.toString());
            activeAuthLog += text;
            if (activeAuthLog.length > 24000) {
                activeAuthLog = activeAuthLog.slice(-24000);
            }

            if (/enter\s+(the\s+)?authorization\s+code|paste\s+(the\s+)?code/i.test(text)) {
                activeAuthNeedsCode = true;
            }

            // Only auto-press Enter if Gemini CLI is actually showing the interactive auth picker menu
            if (!autoSelectedMenu && !activeAuthUrl && /use\s+enter\s+to\s+select/i.test(activeAuthLog) && !/authorization\s+code/i.test(activeAuthLog) && !activeAuthLog.includes('https://accounts.google.com/')) {
                autoSelectedMenu = true;
                setTimeout(() => {
                    try {
                        if (activeAuthProc === child && !activeAuthUrl && !/authorization\s+code/i.test(activeAuthLog) && child.stdin && !child.stdin.destroyed) {
                            child.stdin.write('\r');
                        }
                    } catch {
                        // ignore
                    }
                }, 600);
            }

            if (activeAuthLog.includes('https://accounts.google.com/') && !activeAuthUrl) {
                // Wait 450ms so any remaining URL chunks finish arriving
                if (urlFlushTimer) clearTimeout(urlFlushTimer);
                urlFlushTimer = setTimeout(tryEmitCapturedUrl, 450);
            }
        };

        child.stdout.on('data', handleChunk);
        child.stderr.on('data', handleChunk);

        child.on('error', (err) => {
            console.error('[Gemini CLIM] OAuth spawn xətası:', err.message);
            stopActiveAuthProc();
            finish({
                ok: false,
                error: 'Gemini CLI giriş prosesi başladıla bilmədi: ' + err.message
            });
        });

        child.on('close', (code) => {
            const st = getAuthStatus();
            if (activeAuthProc === child) {
                activeAuthProc = null;
            }
            if (st.authenticated) {
                activeAuthUrl = null;
                activeAuthNeedsCode = false;
                finish({
                    ok: true,
                    authenticated: true,
                    method: st.method,
                    account: st.account
                });
            } else if (!settled) {
                const detail = activeAuthLog.trim().slice(-400);
                console.error('[Gemini CLIM] OAuth prosesi bağlandı, kod:', code, detail);
                finish({
                    ok: false,
                    error: detail || `Google giriş linki alına bilmədi (kod: ${code}).`
                });
            }
        });

        const timer = setTimeout(() => {
            tryEmitCapturedUrl();
            if (settled) return;
            const st = getAuthStatus();
            if (st.authenticated) {
                return finish({
                    ok: true,
                    authenticated: true,
                    method: st.method,
                    account: st.account
                });
            }
            const detail = activeAuthLog.trim().slice(-320);
            console.error('[Gemini CLIM] OAuth timeout (40s). Log:', detail);
            finish({
                ok: false,
                error: detail
                    ? `Google giriş linki alınmadı: ${detail}`
                    : 'Google giriş linki vaxtında alınmadı (40s). Yenidən cəhd edin və ya API açarı istifadə edin.',
                detail
            });
        }, 40000);
    });
}

function submitGoogleAuthCode(code) {
    return new Promise((resolve) => {
        if (!activeAuthProc || activeAuthProc.killed || !activeAuthProc.stdin || activeAuthProc.stdin.destroyed) {
            return resolve({
                ok: false,
                error: 'Aktiv giriş sessiyası tapılmadı. "Google ilə daxil ol" düyməsinə yenidən toxunun.'
            });
        }

        const cleanCode = String(code).trim();
        console.log('[Gemini CLIM] OAuth kodu PTY-yə ötürülür (uzunluq:', cleanCode.length, ')');
        try {
            // Send code + newline (works for readline & cooked PTY)
            activeAuthProc.stdin.write(cleanCode + '\n');
        } catch (err) {
            return resolve({
                ok: false,
                error: 'Kodu ötürmək alınmadı: ' + err.message
            });
        }

        let checks = 0;
        const poll = setInterval(() => {
            checks++;
            const st = getAuthStatus();
            if (st.authenticated) {
                clearInterval(poll);
                console.log('[Gemini CLIM] Google OAuth uğurla təsdiqləndi:', st.account);
                stopActiveAuthProc();
                return resolve({
                    ok: true,
                    authenticated: true,
                    method: st.method,
                    account: st.account
                });
            }
            // If the auth process already exited without authenticating, fail immediately with full reason
            if (!activeAuthProc || activeAuthProc.killed || activeAuthProc.exitCode !== null) {
                clearInterval(poll);
                const fullLog = activeAuthLog.trim();
                console.error('[Gemini CLIM] OAuth prosesi xəta ilə dayandı. Tam log:\n' + fullLog);
                const errLineMatch = fullLog.match(/Failed to authenticate with authorization code:[^\n]+|invalid_grant[^\n]*|EAI_AGAIN[^\n]*|ENOTFOUND[^\n]*|UNABLE_TO_VERIFY[^\n]*|Error:[^\n]+/i);
                const summary = errLineMatch ? errLineMatch[0] : fullLog.slice(-700);
                return resolve({
                    ok: false,
                    authenticated: false,
                    error: summary || 'Kod təsdiqlənmədi. Logu endirib yoxlayın.'
                });
            }
            if (checks >= 50) {
                clearInterval(poll);
                const fullLog = activeAuthLog.trim();
                console.error('[Gemini CLIM] Kod təsdiqlənmədi (25s). Tam log:\n' + fullLog);
                return resolve({
                    ok: false,
                    authenticated: false,
                    error: fullLog.slice(-700) || 'Kod təsdiqlənmədi. Kodu düzgün kopyaladığınızdan əmin olun.'
                });
            }
        }, 500);
    });
}

function saveApiKey(apiKey) {
    const trimmed = String(apiKey || '').trim();
    if (!trimmed) {
        throw new Error('API açarı boş ola bilməz');
    }

    stopActiveAuthProc();
    writeJsonSafe(AUTH_FILE, {
        method: 'apikey',
        apiKey: trimmed,
        updatedAt: new Date().toISOString()
    }, 0o600);

    ensureDir(GEMINI_DIR);
    let envLines = [];
    if (fs.existsSync(ENV_FILE)) {
        envLines = fs.readFileSync(ENV_FILE, 'utf8')
            .split(/\r?\n/)
            .filter(line => !/^GEMINI_API_KEY\s*=/.test(line));
    }
    envLines.push(`GEMINI_API_KEY=${trimmed}`);
    fs.writeFileSync(ENV_FILE, envLines.filter(Boolean).join('\n') + '\n', { mode: 0o600 });

    updateGeminiSettingsAuthType('gemini-api-key');
    return getAuthStatus();
}

function performLogout() {
    stopActiveAuthProc();

    const filesToRemove = [
        AUTH_FILE,
        path.join(GEMINI_DIR, 'oauth_creds.json'),
        path.join(GEMINI_DIR, 'google_accounts.json'),
        path.join(GEMINI_DIR, 'credentials.json')
    ];

    for (const f of filesToRemove) {
        try {
            if (fs.existsSync(f)) fs.unlinkSync(f);
        } catch {
            // ignore
        }
    }

    try {
        if (fs.existsSync(ENV_FILE)) {
            const filtered = fs.readFileSync(ENV_FILE, 'utf8')
                .split(/\r?\n/)
                .filter(line => !/^GEMINI_API_KEY\s*=/.test(line))
                .join('\n')
                .trim();
            if (filtered) {
                fs.writeFileSync(ENV_FILE, filtered + '\n', { mode: 0o600 });
            } else {
                fs.unlinkSync(ENV_FILE);
            }
        }
    } catch {
        // ignore
    }

    delete process.env.GEMINI_API_KEY;
    return getAuthStatus();
}

function sendJSON(res, status, data) {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end(JSON.stringify(data));
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
            if (body.length > 2 * 1024 * 1024) {
                reject(new Error('Sorğu ölçüsü çox böyükdür'));
            }
        });
        req.on('end', () => {
            try {
                resolve(body ? JSON.parse(body) : {});
            } catch (e) {
                reject(e);
            }
        });
    });
}

const server = http.createServer(async (req, res) => {
    // WebView üçün CORS preflight
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type'
        });
        return res.end();
    }

    const urlObj = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const pathname = urlObj.pathname;

    try {
        // --- Auth Endpoints ---
        if (req.method === 'GET' && pathname === '/api/auth/status') {
            return sendJSON(res, 200, getAuthStatus());
        }

        if (req.method === 'POST' && pathname === '/api/auth/google/start') {
            const result = await startGoogleOAuth();
            return sendJSON(res, result.ok ? 200 : 500, result);
        }

        if (req.method === 'POST' && pathname === '/api/auth/google/code') {
            const body = await readBody(req);
            if (!body.code || !String(body.code).trim()) {
                return sendJSON(res, 400, { ok: false, error: 'Təsdiqləmə kodu boş ola bilməz' });
            }
            const result = await submitGoogleAuthCode(body.code);
            return sendJSON(res, result.ok ? 200 : 400, result);
        }

        if (req.method === 'POST' && pathname === '/api/auth/apikey') {
            const body = await readBody(req);
            const st = saveApiKey(body.apiKey);
            return sendJSON(res, 200, { ok: true, ...st });
        }

        if (req.method === 'POST' && pathname === '/api/auth/logout') {
            const st = performLogout();
            return sendJSON(res, 200, { ok: true, ...st });
        }

        // --- Core Endpoints ---
        if (req.method === 'GET' && pathname === '/api/models') {
            return sendJSON(res, 200, {
                current: currentModel,
                models: AVAILABLE_MODELS
            });
        }

        if (req.method === 'POST' && pathname === '/api/model') {
            const body = await readBody(req);
            if (body.model) currentModel = body.model;
            return sendJSON(res, 200, { ok: true, current: currentModel });
        }

        if (req.method === 'GET' && pathname === '/api/files') {
            const targetPath = urlObj.searchParams.get('path') || '/sdcard';
            if (!fs.existsSync(targetPath)) {
                return sendJSON(res, 404, { error: 'Qovluq tapılmadı' });
            }
            let dirents;
            try {
                dirents = fs.readdirSync(targetPath, { withFileTypes: true });
            } catch (err) {
                return sendJSON(res, 403, {
                    error: 'Yaddaşa giriş icazəsi yoxdur. Tətbiq icazəsini verin.',
                    code: err.code
                });
            }
            const items = dirents.map(dirent => ({
                name: dirent.name,
                isDir: dirent.isDirectory(),
                path: path.join(targetPath, dirent.name)
            }));
            items.sort((a, b) => (b.isDir - a.isDir) || a.name.localeCompare(b.name));
            return sendJSON(res, 200, { path: targetPath, items });
        }

        if (req.method === 'GET' && pathname === '/api/stats') {
            const auth = getAuthStatus();
            return sendJSON(res, 200, {
                model: currentModel,
                messagesSent: messageCount,
                status: 'online',
                authenticated: auth.authenticated,
                authMethod: auth.method
            });
        }

        if (req.method === 'POST' && pathname === '/api/chat') {
            const body = await readBody(req);
            const message = body.message || '';
            const autoApprove = Boolean(body.autoApprove);
            const cwd = (body.cwd && fs.existsSync(body.cwd)) ? body.cwd : HOME_DIR;

            if (!message.trim()) {
                return sendJSON(res, 400, { error: 'Boş mesaj göndərilə bilməz' });
            }

            const auth = getAuthStatus();
            if (!auth.authenticated) {
                return sendJSON(res, 401, { error: 'Əvvəlcə Google hesabı və ya API açarı ilə daxil olun.' });
            }

            messageCount++;

            const args = ['-m', currentModel];
            if (autoApprove) {
                args.push('--yolo');
            }
            args.push('-p', message);

            const child = spawn('gemini', args, {
                cwd,
                env: buildCliEnv({ TERM: 'dumb' }),
                stdio: ['pipe', 'pipe', 'pipe']
            });

            // Close stdin immediately so headless CLI never hangs waiting for input
            try {
                child.stdin.end();
            } catch {
                // ignore
            }

            let stdout = '';
            let stderr = '';
            let finished = false;

            const timeout = setTimeout(() => {
                if (finished) return;
                finished = true;
                try {
                    child.kill('SIGTERM');
                } catch {
                    // ignore
                }
                sendJSON(res, 504, {
                    error: 'Gemini CLI cavab müddəti bitdi (180s). Zəhmət olmasa yenidən cəhd edin.'
                });
            }, 180000);

            child.stdout.on('data', d => { stdout += d.toString(); });
            child.stderr.on('data', d => { stderr += d.toString(); });

            child.on('close', code => {
                if (finished) return;
                finished = true;
                clearTimeout(timeout);

                const cleanOut = stripAnsi(stdout).trim();
                const cleanErr = stripAnsi(stderr).trim();

                if (code !== 0 && !cleanOut) {
                    return sendJSON(res, 500, {
                        error: cleanErr || `Gemini CLI xəta ilə dayandı (kod: ${code})`,
                        exitCode: code
                    });
                }

                sendJSON(res, 200, {
                    reply: cleanOut || cleanErr || 'Cavab alınmadı.',
                    exitCode: code
                });
            });

            child.on('error', err => {
                if (finished) return;
                finished = true;
                clearTimeout(timeout);
                sendJSON(res, 500, { error: 'Gemini CLI işə düşmədi: ' + err.message });
            });
            return;
        }

        sendJSON(res, 404, { error: 'Endpoint tapılmadı' });
    } catch (err) {
        sendJSON(res, 500, { error: err.message });
    }
});

server.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
        writeReadyStatus();
        console.log(`[Gemini CLIM] Port ${PORT} artıq aktivdir, mövcud körpü istifadə olunur.`);
        process.exit(0);
    }
    console.error('[Gemini CLIM] Bridge server xətası:', err);
    process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
    writeReadyStatus();
    console.log(`[Gemini CLIM] Bridge server http://127.0.0.1:${PORT} ünvanında hazırdır.`);
});
