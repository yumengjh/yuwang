#!/bin/bash
# The half of deploy.sh that runs on the server, as root. deploy.sh sends it
# there each time; it is not meant to be run by hand. See docs/server.md.
#   state | begin <id> | put <id> <name> <sha256> | web <id> <commit> | server <id> <commit>
#   undo-web | back web|server | end <id>
set -euo pipefail
umask 077
# Never without a word.
trap 'echo "  ✗ 意外停在 deploy-remote.sh 第 $LINENO 行" >&2' ERR
set -E
: "${WEB_DIR:?}" "${BIN:?}" "${SERVICE:?}" "${DB:?}" "${LISTEN:?}" "${STATE:?}"
KEEP=5 # copies of the database made before a new server
in=$STATE/incoming

say() { echo "  $*"; }
die() { echo "  ✗ $*" >&2; exit 1; }
sha() { sha256sum "$1" | cut -d' ' -f1; }
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
# What is there: "<commit> <sha256> <when>". Only true while the file still is that one.
known() {
	local record=$STATE/$1 file=$2
	if [ -f "$record" ] && [ -f "$file" ] && [ "$(cut -d' ' -f2 "$record")" = "$(sha "$file")" ]; then cat "$record"
	else echo "unknown $([ -f "$file" ] && sha "$file" || echo -) -"; fi
}
code() { curl -s -o /dev/null -m 5 -w '%{http_code}' "$@" || true; }
# It answers, and refuses who has no key.
answers() {
	local tries=0
	until [ "$(code "http://$1/api/sync/docs/test/info")" = 401 ]; do
		tries=$((tries + 1)); [ $tries -lt "${2:-40}" ] || return 1; sleep 0.5
	done
}

state() {
	echo "web $(known web "$WEB_DIR/index.html")"
	echo "server $(known server "$BIN")"
	echo "service $(systemctl is-active "$SERVICE" || true)"
	echo "api $(code "http://$LISTEN/api/sync/docs/test/info")"
	echo "free $(($(df -Pk "$(dirname "$DB")" | awk 'NR==2 {print $4}') / 1024))"
	echo "database $(($(stat -c %s "$DB" 2>/dev/null || echo 0) / 1024))"
	for what in web server; do [ -f "$STATE/$what.before" ] && echo "before-$what $(cat "$STATE/$what.before")"; done
	return 0
}

# One deployment at a time, from the first file to the last look. One that died is over after an hour.
begin() {
	local other=$STATE/deploying
	if [ -f "$other" ] && [ "$(cat "$other")" != "$1" ] && [ -z "$(find "$other" -mmin +60)" ]; then
		die "另一次部署正在进行（$(cat "$other")）。确定没有的话，过一小时再来，或在服务器上删掉 $other"
	fi
	rm -rf "$in"; mkdir -p "$in"; echo "$1" > "$other"
}
mine() { [ "$(cat "$STATE/deploying" 2>/dev/null)" = "$1" ] || die "这次部署已经被另一次代替"; }
end() { mine "$1"; rm -rf "$in" "$STATE/deploying"; }

put() {
	mine "$1"; cat > "$in/$2.part"
	[ "$(sha "$in/$2.part")" = "$3" ] || die "$2 没有传完整"
	mv "$in/$2.part" "$in/$2"
}

# Another file in one step: whoever asks gets the old one or the new one.
# Called where bash does not stop at an error by itself, so it says how it went.
place() { install -m "$3" -o root -g root "$1" "$2.deploying" && mv -f "$2.deploying" "$2" && cmp -s "$1" "$2"; }

web() {
	local new=$in/web old=$STATE/web.new-before file before
	mine "$1"; [ -d "$WEB_DIR" ] || die "没有这个目录：$WEB_DIR"
	rm -rf "$new" "$old" "$STATE/web.fresh"; mkdir -p "$new" "$old"; tar -xzf "$in/web.tgz" -C "$new" --no-same-owner
	[ -s "$new/index.html" ] && [ -d "$new/assets" ] || die "网页的包不对"
	before=$(known web "$WEB_DIR/index.html")
	# First keep all that will be another one, then put it there: what the page asks for, and last the page.
	# Old assets stay: old pages may be open.
	(cd "$new" && find . -type f ! -path ./index.html -print; echo ./index.html) > "$in/files"
	while IFS= read -r file; do
		[ -f "$WEB_DIR/$file" ] && ! cmp -s "$new/$file" "$WEB_DIR/$file" || continue
		mkdir -p "$(dirname "$old/$file")"; cp "$WEB_DIR/$file" "$old/$file"
	done < "$in/files"
	# The same once more: what was before stays what it was.
	if [ -n "$(ls -A "$old")" ]; then
		rm -rf "$STATE/web.file"; mv "$old" "$STATE/web.file"; echo "$before" > "$STATE/web.before"; touch "$STATE/web.fresh"
	else rm -rf "$old"; fi
	while IFS= read -r file; do
		cmp -s "$new/$file" "$WEB_DIR/$file" && continue
		install -d -m 755 "$(dirname "$WEB_DIR/$file")"
		place "$new/$file" "$WEB_DIR/$file" 644 || { undo_web; die "放不进去：$file"; }
	done < "$in/files"
	echo "$2 $(sha "$WEB_DIR/index.html") $(now)" > "$STATE/web"
	say "网页已换成 $2"
}

# What was just put there did not turn out well.
undo_web() {
	if [ -f "$STATE/web.fresh" ]; then rm "$STATE/web.fresh"; back web
	else say "网页和之前一样，没有要换回的"; fi
}

# A copy that is whole while the server writes: never cp, the newest is in the -wal.
copy_database() {
	python3 - "$DB" "$1" <<'PY'
import sqlite3, sys
from contextlib import closing
with closing(sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)) as old, closing(sqlite3.connect(sys.argv[2])) as new:
    old.backup(new)
    if new.execute("PRAGMA quick_check").fetchone()[0] != "ok":
        sys.exit("the copy is damaged")
PY
}

# <program> <dir with t.db> <key>: does it start on this data, refuse without a key and answer with one?
# On a copy and on its own port, with none of the settings of the real one: no S3, nothing outside.
tries() {
	local at=127.0.0.1:18787 pid ok=1 said
	[ "$(code "http://$at/")" = 000 ] || die "端口 $at 有别的程序在用"
	$as "$1" > "$2/log" 2>&1 & pid=$!
	if answers $at 30; then
		# With -f, or what it says to a wrong key would do as well.
		said=$(printf 'header = "Authorization: Bearer %s"\n' "$3" | curl -fsS -m 5 -K - "http://$at/api/sync/docs/index/info" 2>> "$2/log") || true
		case $said in *'"protocol"'*) ok=0 ;; esac
	fi
	[ $ok = 0 ] || tail -5 "$2/log" >&2
	pkill -TERM -P $pid 2>/dev/null || true; kill $pid 2>/dev/null || true; wait $pid 2>/dev/null || true
	return $ok
}

# <file>: put it in place, start it, see that it is that one and answers.
start() {
	place "$1" "$BIN" 755 || return 1
	systemctl restart "$SERVICE" || return 1
	answers "$LISTEN" 40 && [ "$(systemctl is-active "$SERVICE")" = active ]
}

# <dir> <KB>: is there room?
room() { [ "$(df -Pk "$1" | awk 'NR==2 {print $4}')" -gt "$2" ] || die "磁盘不够：$1 要有 $(($2 / 1024)) MB"; }

bucket_fails() { journalctl -u "$SERVICE" --since "@$1" --no-pager -o cat | grep -q "bucket cannot be used"; }

server() {
	local new=$in/yuwang-server before since dir size user as key waited=0
	mine "$1"
	[ -x "$BIN" ] || die "没有这个程序：${BIN}。第一次安装照 docs/server.md 做"
	[ -f "$DB" ] || die "没有这个数据文件：$DB"
	chmod 755 "$new"
	# The newest may still be in the -wal, and the copies get one of their own.
	size=$(du -kc "$DB" $([ -f "$DB-wal" ] && echo "$DB-wal") | awk 'END {print $1}'); size=$((size * 3 + 204800))
	room "$STATE" $size; room /var/tmp $size

	mkdir -p "$STATE/database"
	before=$(known server "$BIN")
	local copy="$STATE/database/$(date -u +%Y%m%d-%H%M%S)-${before%% *}.db"
	copy_database "$copy" || die "数据库没有备份成功，什么也没有换"
	say "数据库已备份：$copy"

	# First on a copy, where nothing can go wrong: a key that the old one made has to do with the new one.
	# Then the old one on what the new one left there: is there a way back?
	dir=$(mktemp -d /var/tmp/yuwang-try.XXXXXX); trap 'rm -rf "'"$dir"'"' EXIT
	user=$(systemctl show -p User --value "$SERVICE"); user=${user:-root}
	as="runuser -u $user -- env -i YUWANG_DATA=$dir/t.db YUWANG_FILES=$dir/files YUWANG_LISTEN=127.0.0.1:18787"
	cp "$copy" "$dir/t.db"; install -m 755 "$new" "$dir/new"; install -m 755 "$BIN" "$dir/old"; chown -R "$user" "$dir"
	key=$($as "$dir/old" key add deploy-check 2>/dev/null) || die "现在的程序在副本上生成不了密钥，什么也没有换"
	tries "$dir/new" "$dir" "$key" || die "新程序在数据库的副本上跑不起来，什么也没有换"
	say "新程序在副本上试过了，能用"
	if tries "$dir/old" "$dir" "$key"; then say "旧程序也能打开新程序用过的数据，换得回来"
	elif [ "${ONE_WAY:-}" = 1 ]; then say "旧程序打不开新程序用过的数据：这次换不回来"
	else die "旧程序打不开新程序用过的数据，换上去就换不回来。什么也没有换。确定要换，加 --one-way"; fi

	cp "$BIN" "$STATE/server.old"
	since=$(date +%s)
	if ! start "$new"; then
		journalctl -u "$SERVICE" --since "@$since" -n 8 --no-pager -o cat >&2 || true
		if start "$STATE/server.old"; then die "新程序没有起来，已经换回旧的，旧的在正常运行。数据库没有动"
		else die "新程序没有起来，换回的旧程序也没有起来，要人来看：journalctl -u $SERVICE"; fi
	fi
	if ! cmp -s "$new" "$STATE/server.old"; then mv "$STATE/server.old" "$STATE/server.file"; echo "$before" > "$STATE/server.before"; fi
	rm -f "$STATE/server.old"
	echo "$2 $(sha "$BIN") $(now)" > "$STATE/server"
	say "服务器已换成 $2"
	# It looks for its bucket when it starts, and gives up after 20 seconds.
	if (systemctl cat "$SERVICE"; cat $(systemctl show -p EnvironmentFiles --value "$SERVICE" | sed 's/ (.*//')) 2>/dev/null | grep -q '^\(Environment=\)\?"\?YUWANG_S3_'; then
		until [ $waited -ge 22 ] || bucket_fails "$since"; do sleep 2; waited=$((waited + 2)); done
		if bucket_fails "$since"; then say "⚠ 连不上存图片的 S3：文字能同步，图片和附件不行。看 journalctl -u $SERVICE"; else say "存图片的 S3 没有报错"; fi
	fi
	ls -1t "$STATE"/database/*.db | tail -n +$((KEEP + 1)) | while IFS= read -r old; do rm -f "$old"; done
}

# What was before comes back, and what is there now becomes what was before.
back() {
	local file=$BIN now_is old=$STATE/$1.old
	[ "$1" = web ] && file=$WEB_DIR/index.html
	[ -e "$STATE/$1.file" ] && [ -f "$STATE/$1.before" ] || die "没有可以换回的"
	now_is=$(known "$1" "$file"); rm -rf "$old"
	if [ "$1" = web ]; then
		mkdir "$old"; (cd "$STATE/web.file" && find . -type f ! -path ./index.html -print; echo ./index.html) > "$STATE/files"
		while IFS= read -r file; do
			[ -f "$STATE/web.file/$file" ] || continue
			mkdir -p "$(dirname "$old/$file")"; cp "$WEB_DIR/$file" "$old/$file"
			place "$STATE/web.file/$file" "$WEB_DIR/$file" 644 || die "放不进去：${file}，要人来看"
		done < "$STATE/files"
		rm -rf "$STATE/web.file" "$STATE/web.fresh" "$STATE/files"
	else
		cp "$file" "$old"
		if ! start "$STATE/server.file"; then
			start "$old" && die "旧程序没有起来，已经换回现在这个"
			die "两个都没有起来，要人来看：journalctl -u $SERVICE"
		fi
	fi
	mv "$STATE/$1.before" "$STATE/$1"; echo "$now_is" > "$STATE/$1.before"; mv -f "$old" "$STATE/$1.file"
	say "已换回 $(cut -d' ' -f1 "$STATE/$1")"
}

case $1 in state) state; exit ;; begin|put|web|server|undo-web|back|end) ;; *) die "不认识：$1" ;; esac
mkdir -p "$STATE"; chmod 700 "$STATE"
exec 9> "$STATE/lock"; flock -n 9 || die "另一次部署正在进行"
do=$1; shift; "${do//-/_}" "$@" 9>&-
