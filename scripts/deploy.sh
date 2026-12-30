#!/bin/bash
# Put the web version and the sync server on your own machine.
#   scripts/deploy.sh check             what is there and what is here; changes nothing there
#   scripts/deploy.sh web|server|all    build what is committed, put it there, look whether it works
#   scripts/deploy.sh back web|server   what was there before, again
# -y does not ask first. --one-way: see docs/server.md, which has all of this.
# Where to: scripts/deploy.env, made from scripts/deploy.env.example, never committed.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
die() { echo "✗ $*" >&2; exit 1; }
step() { echo; echo "── $*"; }

usage() { sed -n '3,5p' "$root/scripts/deploy.sh" | sed 's/^# *//'; exit 2; }
what=; part=; yes=; one_way=
for arg in "$@"; do
	case $arg in
		-y) yes=1 ;;
		--one-way) one_way=1 ;;
		check|web|server|all|back) if [ -z "$what" ]; then what=$arg; elif [ "$what" = back ] && [ -z "$part" ]; then part=$arg; else usage; fi ;;
		*) usage ;;
	esac
done
[ -n "$what" ] || usage
if [ "$what" = back ]; then [ "$part" = web ] || [ "$part" = server ] || usage; fi

env=${DEPLOY_ENV:-$root/scripts/deploy.env}
[ -f "$env" ] || die "没有 ${env#"$root"/}。照 scripts/deploy.env.example 写一份"
# It has a password in it, perhaps, and the repository is public.
if git ls-files --error-unmatch "$env" > /dev/null 2>&1; then die "$env 被 git 记着，会把密码传出去：先 git rm --cached"; fi
case $(cd "$(dirname "$env")" && pwd)/ in "$root"/*) git check-ignore -q "$env" || die "$env 在仓库里，又没有被忽略：换到仓库外面" ;; esac
case $(ls -l "$env") in -rw-------*) ;; *) chmod 600 "$env"; echo "已把 ${env##*/} 改成只有你能读" ;; esac
. "$env"
for name in HOST USER URL WEB_DIR BIN SERVICE DB LISTEN STATE TARGET; do
	eval "value=\${DEPLOY_$name:-}"; [ -n "$value" ] || die "deploy.env 里没有填 DEPLOY_$name"
done
url=${DEPLOY_URL%/}
work=${DEPLOY_WORK:-$HOME/.cache/yuwang-deploy}
mkdir -p "$work"; chmod 700 "$work"

# ── the machine ──
# A machine that is not known, or not the one it was, is refused: connect once by hand and compare its fingerprint.
login=(ssh -p "${DEPLOY_PORT:-22}" -o StrictHostKeyChecking=yes -o ConnectTimeout=10 -o ServerAliveInterval=15
	-o ControlMaster=auto -o ControlPersist=60 -o "ControlPath=$work/%C")
if [ -n "${DEPLOY_KEY:-}" ]; then
	[ -f "$DEPLOY_KEY" ] || die "没有这个私钥：$DEPLOY_KEY"
	login+=(-i "$DEPLOY_KEY" -o IdentitiesOnly=yes -o BatchMode=yes)
elif [ -n "${DEPLOY_PASSWORD:-}" ]; then
	command -v sshpass > /dev/null || die "用密码登录要装 sshpass：brew install sshpass"
	login=(sshpass -e "${login[@]}" -o PubkeyAuthentication=no)
else die "deploy.env 里要填 DEPLOY_KEY 或 DEPLOY_PASSWORD"; fi
login+=("$DEPLOY_USER@$DEPLOY_HOST")
# The password only for ssh itself: not in the command, where others see it, nor for npm and what it runs.
ssh_() { SSHPASS=${DEPLOY_PASSWORD:-} "${login[@]}" "$@"; }
sudo=; [ "$DEPLOY_USER" = root ] || sudo="sudo -n "
settings=$(printf 'env WEB_DIR=%q BIN=%q SERVICE=%q DB=%q LISTEN=%q STATE=%q ONE_WAY=%q' "$DEPLOY_WEB_DIR" "$DEPLOY_BIN" \
	"$DEPLOY_SERVICE" "$DEPLOY_DB" "$DEPLOY_LISTEN" "$DEPLOY_STATE" "$one_way")
there() { ssh_ "$sudo$settings bash $(printf %q "$DEPLOY_STATE/remote.sh") $*"; }
ready() {
	local dir; dir=$(printf %q "$DEPLOY_STATE")
	ssh_ "${sudo}sh -c 'umask 077; mkdir -p \"\$1\" && cat > \"\$1/remote.sh\"' - $dir" < scripts/deploy-remote.sh
}
sum() { shasum -a 256 "$1" | cut -d' ' -f1; }
id=$(date +%Y%m%d-%H%M%S)-$$
send() { there "put $id $2 $(sum "$1")" < "$1"; }

# ── what is where ──
# Once: someone may commit while this builds.
full=$(git rev-parse HEAD); commit=$(git rev-parse --short=9 "$full")
state=$(ssh_ "$sudo$settings bash -s state" < scripts/deploy-remote.sh) || die "连不上服务器，或者不能用 sudo"
is() { echo "$state" | awk -v name="$1" -v at="${2:-2}" '$1 == name {print $at}'; }
SERVER_IS="crates vendor/yueditor-server vendor/yueditor-mcp vendor/yueditor-script vendor/yueditor-render Cargo.toml Cargo.lock"
has() { git cat-file -e "$1^{commit}" 2> /dev/null; }
# The server from that commit is the same as the one from here.
same_server() { has "$1" && git diff --quiet "$1" "$full" -- $SERVER_IS; }
line() { # <web|server> <name>
	local at; at=$(is "$1")
	if [ "$at" = unknown ]; then echo "$2  不知道是哪个提交（不是用这个脚本放上去的）"
	elif [ "$at" = "$commit" ]; then echo "$2  ${at}，和本地一样（$(is "$1" 4)）"
	elif [ "$1" = server ] && same_server "$at"; then echo "$2  ${at}，到本地为止服务器的代码没有变（$(is "$1" 4)）"
	elif has "$at"; then echo "$2  ${at}，本地多 $(git rev-list --count "$at..$full") 个提交（$(is "$1" 4)）"
	else echo "$2  ${at}，本地没有这个提交（$(is "$1" 4)）"; fi
}
echo "本地    $commit $(git log -1 --format=%s "$full")"
dirty=$(git status --porcelain | wc -l | tr -d ' ')
[ "$dirty" = 0 ] || echo "        有 $dirty 个文件没有提交"
line web "网页  "
line server "服务器"
echo "        运行 $(is service)，接口 $(is api)，磁盘剩 $(is free) MB，数据库 $(is database) KB"
for one in web server; do [ -z "$(is before-$one)" ] || echo "        back $one 会换回 $(is before-$one)"; done

# ── from outside, as people see it ──
get() { curl -fsS --retry 2 -m 60 "$@"; }
outside() {
	local kind
	kind=$(curl -sS -m 20 -o /dev/null -w '%{http_code}' "$url/api/sync/docs/test/info") || { echo "✗ 打不开 $url" >&2; return 1; }
	[ "$kind" = 401 ] || { echo "✗ $url/api/sync/ 应当是 401，现在是 ${kind}：看看反向代理" >&2; return 1; }
	echo "  同步接口正常"
	# The page stands in for addresses that are not there: a 200 alone says nothing.
	if [ "$(curl -sS -m 20 -o /dev/null -w '%{http_code}' "$url/assets/not-there.js")" = 200 ]; then
		echo "  ⚠ 没有的 /assets/ 地址也回答 200，应当是 404：看看反向代理"
	fi
}
same() { get -H 'Cache-Control: no-cache' "$url/$1" -o "$work/seen" && cmp -s "$work/seen" "$2" || { echo "✗ $url/$1 和本地的不一样" >&2; return 1; }; }
outside_web() { # <dist>
	local file
	same "" "$1/index.html" || return 1
	for file in $(grep -oE 'assets/[A-Za-z0-9_.-]+\.(js|css)' "$1/index.html" | sort -u); do same "$file" "$1/$file" || return 1; done
	rm -f "$work/seen"; echo "  首页、脚本和样式和本地的一样"
}

if [ "$what" = check ]; then outside; exit; fi
ask() {
	[ -z "$yes" ] || return 0
	echo; printf '%s [y/N] ' "$1"; read -r answer; [ "$answer" = y ] || [ "$answer" = Y ] || die "没有动"
}
if [ "$what" = back ]; then
	[ -n "$(is before-$part)" ] || die "服务器上没有可以换回的"
	ask "把${part}换回 $(is before-$part)？$([ "$part" = server ] && echo '数据库不会变。')"
	ready; there "back $part"; outside; exit
fi

[ "$dirty" = 0 ] || die "先提交，或者把这些文件收起来：只部署提交过的，免得以为带上去了"
do_web=; do_server=
[ "$what" = server ] || do_web=1
[ "$what" = web ] || do_server=1
if [ "$what" = all ] && same_server "$(is server)"; then do_server=; echo; echo "服务器的代码没有变，只换网页"; fi
ask "部署 $commit 到 ${url}：${do_server:+服务器 }${do_web:+网页}？${do_server:+服务器会重启，断开几秒。}"

# ── build: exactly what is committed, in a folder of its own ──
mkdir "$work/busy" 2> /dev/null || die "这台电脑上另一次部署正在进行。确定没有的话，删掉 $work/busy"
begun=
over() { rm -rf "$work/busy" "$work/pack" "$work/web.tgz" "$work/seen"; [ -z "$begun" ] || there "end $id" || true; }
trap over EXIT; trap 'exit 130' INT TERM
src=$work/src
mkdir -p "$src"
find "$src" -mindepth 1 -maxdepth 1 ! -name node_modules ! -name target -exec rm -rf {} +
# -m: as new. With the time of the commit cargo would take changed files for old ones.
git archive "$full" | tar -xmf - -C "$src"
[ -z "${DEPLOY_TOOLS:-}" ] || PATH=$DEPLOY_TOOLS:$PATH
export PATH

if [ -n "$do_server" ]; then
	step "构建服务器（${DEPLOY_TARGET}）"
	for tool in cargo cargo-zigbuild zig; do command -v $tool > /dev/null || die "没有 ${tool}，见 docs/server.md 的「构建」"; done
	(cd "$src" && { cargo fetch --locked --offline --target "$DEPLOY_TARGET" > /dev/null 2>&1 || cargo fetch --locked --target "$DEPLOY_TARGET"; } &&
		nice cargo zigbuild --locked --offline --release -j 4 -p yuwang-server --target "$DEPLOY_TARGET") || die "没有构建成功，服务器上什么也没有动"
fi
if [ -n "$do_web" ]; then
	step "构建网页"
	command -v npm > /dev/null || die "没有 npm"
	# The packages in vendor/ change without a new version: npm would keep the old ones.
	(cd "$src" && rm -rf node_modules/@yumg node_modules/.package-lock.json &&
		npm install --no-package-lock --no-audit --no-fund --loglevel=error && nice npm run build) || die "没有构建成功，服务器上什么也没有动"
	for tgz in "$src"/vendor/yumg-*.tgz; do
		name=$(basename "$tgz" .tgz); rm -rf "$work/pack"; mkdir "$work/pack"; tar -xzf "$tgz" -C "$work/pack"
		other=$(diff -rq "$work/pack/package" "$src/node_modules/@yumg/${name#yumg-}" 2>&1 | grep -v ': node_modules$' || true)
		[ -z "$other" ] || die "装上的 $name 和 vendor/ 里的不一样：$other"
	done
	rm -rf "$work/pack"
fi

# ── the server first: a new page may need it, an old page does without ──
ready; there "begin $id"; begun=1
if [ -n "$do_server" ]; then
	step "换服务器"
	send "$src/target/$DEPLOY_TARGET/release/yuwang-server" yuwang-server
	there "server $id $commit"
	outside || die "服务器在运行，但从外面不对。要换回：scripts/deploy.sh back server"
fi
if [ -n "$do_web" ]; then
	step "换网页"
	COPYFILE_DISABLE=1 tar -czf "$work/web.tgz" -C "$src/dist" .
	send "$work/web.tgz" web.tgz
	there "web $id $commit"
	outside_web "$src/dist" || { there undo-web; die "从外面看不对，网页已经换回之前的"; }
	[ -n "$do_server" ] || outside
fi
echo; echo "完成：$url"
