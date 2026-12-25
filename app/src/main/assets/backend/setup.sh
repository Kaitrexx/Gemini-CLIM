#!/data/data/com.termux/files/usr/bin/bash
set -eo pipefail

export PREFIX="${PREFIX:-/data/data/com.termux/files/usr}"
export PATH="$PREFIX/bin:$HOME/.npm-global/bin:$PATH"
export LD_LIBRARY_PATH="$PREFIX/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export TMPDIR="${TMPDIR:-$PREFIX/tmp}"
export LANG="${LANG:-en_US.UTF-8}"
export DEBIAN_FRONTEND=noninteractive
export GYP_DEFINES="android_ndk_path=''"

if [ -f "$PREFIX/etc/tls/cert.pem" ]; then
    export SSL_CERT_FILE="$PREFIX/etc/tls/cert.pem"
    export CURL_CA_BUNDLE="$PREFIX/etc/tls/cert.pem"
fi

BACKEND_DIR="$HOME/clim-backend"
PID_FILE="$BACKEND_DIR/clim.pid"
STATUS_FILE="$BACKEND_DIR/setup_status.json"
LOG_FILE="$BACKEND_DIR/clim.log"
MARKER="$HOME/.clim_setup_done"

mkdir -p "$BACKEND_DIR" "$TMPDIR"

json_escape() {
    local s="$1"
    s="${s//\\/\\\\}"
    s="${s//\"/\\\"}"
    s="${s//$'\n'/ }"
    s="${s//$'\r'/ }"
    printf '%s' "$s"
}

write_status() {
    local stage="$1"
    local percent="$2"
    local message="$3"
    local error_msg="${4:-}"
    local tmp_file="$STATUS_FILE.tmp.$$"
    printf '{"stage":"%s","percent":%s,"message":"%s","error":"%s"}\n' \
        "$(json_escape "$stage")" \
        "$percent" \
        "$(json_escape "$message")" \
        "$(json_escape "$error_msg")" > "$tmp_file"
    mv -f "$tmp_file" "$STATUS_FILE"
}

CURRENT_STEP="init"
on_error() {
    local exit_code=$?
    rm -f "$PID_FILE"
    local last_err=""
    if [ -f "$LOG_FILE" ]; then
        last_err=$(tail -n 6 "$LOG_FILE" 2>/dev/null | tr '\n' ' ' | cut -c1-420 || true)
    fi
    if [ -z "$last_err" ]; then
        last_err="Exit code: $exit_code"
    fi
    write_status "error" 0 "Quraşdırma zamanı xəta baş verdi ($CURRENT_STEP)." "$last_err"
    exit "$exit_code"
}
trap on_error ERR

# Atomik kilid: eyni anda iki setup.sh prosesinin yarışmasının qarşısını al
LOCK_DIR="$BACKEND_DIR/setup.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
    LOCK_PID=$(cat "$LOCK_DIR/pid" 2>/dev/null || true)
    if [ -n "$LOCK_PID" ] && kill -0 "$LOCK_PID" 2>/dev/null; then
        exit 0
    fi
    rm -rf "$LOCK_DIR"
    mkdir "$LOCK_DIR" 2>/dev/null || exit 0
fi
echo $$ > "$LOCK_DIR/pid"
cleanup_lock() { rm -rf "$LOCK_DIR"; }
trap cleanup_lock EXIT

# Əgər əvvəlki quraşdırma/köhnə APK-dan bridge.js qalıbsa, port 3000 toqquşmasın
if [ -f "$PID_FILE" ]; then
    OLD_PID=$(cat "$PID_FILE" 2>/dev/null || true)
    if [ -n "$OLD_PID" ] && [ "$OLD_PID" != "$$" ] && kill -0 "$OLD_PID" 2>/dev/null; then
        # Köhnə bridge.js hələ işləyirsə və setup bitibsə, yenidən başlatmağa ehtiyac yoxdur
        if [ -f "$MARKER" ] && [ -f "$BACKEND_DIR/bridge.js" ] && [ "$BACKEND_DIR/bridge.js" -ot "$PID_FILE" ]; then
            exit 0
        fi
        kill "$OLD_PID" 2>/dev/null || true
        sleep 0.4
    fi
fi
echo $$ > "$PID_FILE"

if [ ! -f "$MARKER" ] || ! node -v >/dev/null 2>&1 || ! command -v gemini >/dev/null 2>&1; then
    # Rəsmi sürətli Cloudflare CDN reposunu sabitlə (pkg-nin mirror testi bəzən "bad" xətası verir)
    mkdir -p "$PREFIX/etc/apt"
    printf 'deb https://packages-cf.termux.dev/apt/termux-main stable main\n' > "$PREFIX/etc/apt/sources.list"

    CURRENT_STEP="apt_update"
    write_status "apt_update" 15 "Paket mənbələri yenilənir..." ""
    echo "[Gemini CLIM] apt-get update..."
    apt-get update -y

    CURRENT_STEP="apt_upgrade"
    write_status "apt_update" 32 "Sistem kitabxanaları yenilənir..." ""
    echo "[Gemini CLIM] apt-get upgrade..."
    apt-get dist-upgrade -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold"

    if ! node -v >/dev/null 2>&1; then
        CURRENT_STEP="install_node"
        write_status "install_node" 55 "Node.js LTS və alətlər quraşdırılır..." ""
        echo "[Gemini CLIM] Node.js LTS quraşdırılır..."
        apt-get install -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" openssl nodejs-lts
        node -v
        apt-get install -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" ripgrep || true
    fi

    if ! command -v gemini >/dev/null 2>&1; then
        CURRENT_STEP="install_cli"
        write_status "install_cli" 75 "Google Gemini CLI quraşdırılır..." ""
        echo "[Gemini CLIM] @google/gemini-cli quraşdırılır (--ignore-scripts)..."

        # Android/Termux-da node-gyp android_ndk_path xətasının qarşısını al
        mkdir -p "$HOME/.gyp"
        printf "{ 'variables': { 'android_ndk_path': '' } }\n" > "$HOME/.gyp/include.gypi"

        # Termux-da node-pty / tree-sitter-bash / ripgrep postinstall xətalarını aşmaq üçün --ignore-scripts
        npm install -g @google/gemini-cli --ignore-scripts --no-audit --no-fund
    fi

    apt-get clean || true
    npm cache clean --force || true
    touch "$MARKER"
    echo "[Gemini CLIM] Quraşdırma tamamlandı!"
fi

CURRENT_STEP="starting_bridge"
write_status "starting_bridge" 92 "Arxa plan körpüsü işə salınır..." ""
echo "[Gemini CLIM] Bridge server işə düşür..."

# Köhnə bridge.js prosesləri varsa təmizlə (EADDRINUSE qarşısını al)
if command -v pkill >/dev/null 2>&1; then
    pkill -f "clim-backend/bridge.js" 2>/dev/null || true
    sleep 0.3
fi

rm -rf "$LOCK_DIR"
trap - ERR EXIT
echo $$ > "$PID_FILE"
exec node "$BACKEND_DIR/bridge.js"
