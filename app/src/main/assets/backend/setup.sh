#!/data/data/com.termux/files/usr/bin/bash
set -e

BACKEND_DIR="$HOME/clim-backend"
PID_FILE="$BACKEND_DIR/clim.pid"
MARKER="$HOME/.clim_setup_done"

mkdir -p "$BACKEND_DIR"

# Eyni anda iki prosesin işə düşməsinin qarşısını al (pgrep tələb etmir)
if [ -f "$PID_FILE" ]; then
    OLD_PID=$(cat "$PID_FILE" 2>/dev/null || true)
    if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
        exit 0
    fi
fi
echo $$ > "$PID_FILE"

export DEBIAN_FRONTEND=noninteractive

if [ ! -f "$MARKER" ] || ! command -v node >/dev/null 2>&1 || ! command -v gemini >/dev/null 2>&1; then
    echo "[Gemini CLIM] İlk quraşdırma başlayır..."

    pkg update -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold"
    pkg install -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" nodejs-lts

    if ! command -v gemini >/dev/null 2>&1; then
        npm install -g @google/gemini-cli
    fi

    apt clean || true
    npm cache clean --force || true

    touch "$MARKER"
    echo "[Gemini CLIM] Quraşdırma tamamlandı!"
fi

echo "[Gemini CLIM] Bridge server işə düşür..."
exec node "$BACKEND_DIR/bridge.js"
