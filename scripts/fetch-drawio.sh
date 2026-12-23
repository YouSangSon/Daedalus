#!/bin/sh
# 공식 draw.io 편집기(webapp)를 public/drawio에 받는다(DESIGN 10.1). 버전과 해시를 고정하고, 같은 버전이 있으면 건너뛴다.
set -eu
cd "$(dirname "$0")/.." # DEST를 지우고 다시 풀므로, 어디서 실행해도 이 저장소의 public/drawio만 다룬다
VERSION=32.8.3
SHA256=2aaaa5f736f2db4ab25c24ded49869d00a631856bc7f54bb23a22478fbf65470
DEST=public/drawio

[ "$(cat "$DEST/VERSION" 2>/dev/null)" = "$VERSION" ] && exit 0
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/draw.war" "https://github.com/jgraph/drawio/releases/download/v$VERSION/draw.war"
if command -v sha256sum >/dev/null; then SUM=sha256sum; else SUM="shasum -a 256"; fi # Git Bash에는 앞의 것만 있을 수 있다
# zip을 푸는 tar. Git Bash에는 unzip이 없고 거기 tar는 zip을 못 풀어, Windows에서는 시스템의 것을 쓴다
TAR=${SYSTEMROOT:+$(cygpath "$SYSTEMROOT")/System32/}tar
echo "$SHA256  $TMP/draw.war" | $SUM -c - >/dev/null

rm -rf "$DEST"
# 오프라인 embed 모드에서 쓰지 않는 것은 뺀다: 서버 설정, 템플릿, 수식, 플러그인, 개발용 소스, 뷰어,
# Mermaid·PlantUML, 클라우드 저장소, 협업, 다른 언어, 다른 페이지, 서비스 워커.
mkdir -p "$DEST"
"$TAR" -xf "$TMP/draw.war" -C "$DEST" \
  --exclude '^WEB-INF/*' --exclude '^META-INF/*' --exclude '^templates/*' --exclude '^math4/*' --exclude '^plugins/*' \
  --exclude '^connect/*' --exclude '^js/diagramly/*' --exclude '^js/grapheditor/*' --exclude '^mxgraph/src/*' \
  --exclude '^js/integrate.min.js' --exclude '^js/viewer.min.js' --exclude '^js/viewer-static.min.js' \
  --exclude '^js/plantuml/*' --exclude '^js/mermaid/*' --exclude '^js/onedrive/*' --exclude '^js/simplepeer/*' \
  --exclude '^js/embed.dev.js' --exclude '*.map' --exclude '^service-worker.js' --exclude '^workbox-*' \
  --exclude '*.html' --exclude '^monday-app-association.json' --exclude '^resources/dia_*'
"$TAR" -xf "$TMP/draw.war" -C "$DEST" index.html resources/dia_ko.txt

# Tauri는 HTML 안의 <style>에 nonce를 달고 그 nonce를 CSP에 넣는다. 그러면 'unsafe-inline'이 꺼져
# draw.io가 만드는 style 속성이 막히므로, 하나뿐인 인라인 <style>을 파일로 뺀다.
awk -v css="$DEST/styles/daedalus-splash.css" '
  /<style/ { print "\t<link rel=\"stylesheet\" type=\"text/css\" href=\"styles/daedalus-splash.css\">"; skip = 1; next }
  /<\/style>/ { skip = 0; next }
  skip { print > css; next }
  { print }' "$DEST/index.html" > "$TMP/index.html"
mv "$TMP/index.html" "$DEST/index.html"
# 인라인 스크립트는 CSP가 막는다. </html>이 없으면 <style>을 옮기다 나머지까지 CSS로 빠진 것이다.
if grep -q '<style' "$DEST/index.html" || grep '<script' "$DEST/index.html" | grep -qv 'src=' || ! grep -q '</html>' "$DEST/index.html"; then
  echo "fetch-drawio: index.html에 인라인 <style>·<script>가 남았거나 내용이 잘렸습니다" >&2
  exit 1
fi
echo "$VERSION" > "$DEST/VERSION"
