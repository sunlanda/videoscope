#!/bin/bash
# 分段并行下载 whisper 模型（hf-mirror 单连接限速，多连接能快数倍）
set -u

MODEL="${1:-large-v3-turbo}"
URL="https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-${MODEL}.bin"
MDIR="$HOME/Library/Application Support/video-analysis/data/models"
FINAL="$MDIR/ggml-${MODEL}.bin"
PARTS=8

mkdir -p "$MDIR"
cd "$MDIR" || exit 1

# 已经完整下载过就跳过
if [ -f "$FINAL" ]; then
  echo "already exists: $(ls -lh "$FINAL" | awk '{print $5}')"
  exit 0
fi

TOTAL=$(curl -sIL "$URL" | tr -d '\r' | grep -i '^content-length:' | tail -1 | awk '{print $2}')
if [ -z "${TOTAL:-}" ] || [ "$TOTAL" -lt 1000000 ]; then
  echo "无法获取文件大小（got: ${TOTAL:-empty}）"; exit 1
fi
echo "total=$TOTAL bytes, parts=$PARTS"

rm -f part.* 
CHUNK=$(( (TOTAL + PARTS - 1) / PARTS ))
pids=()
for i in $(seq 0 $((PARTS - 1))); do
  START=$(( i * CHUNK ))
  END=$(( START + CHUNK - 1 ))
  [ "$END" -ge "$TOTAL" ] && END=$(( TOTAL - 1 ))
  curl -sL --fail --retry 3 --retry-delay 2 -r "${START}-${END}" -o "part.$(printf '%02d' "$i")" "$URL" &
  pids+=($!)
done

fail=0
for p in "${pids[@]}"; do
  wait "$p" || fail=1
done
[ "$fail" -ne 0 ] && { echo "有分段下载失败"; exit 1; }

cat part.* > "$FINAL.tmp"
SIZE=$(stat -f%z "$FINAL.tmp")
if [ "$SIZE" -ne "$TOTAL" ]; then
  echo "大小不符: $SIZE != $TOTAL"; exit 1
fi
mv "$FINAL.tmp" "$FINAL"
rm -f part.*
echo "done: $(ls -lh "$FINAL" | awk '{print $5}')"
