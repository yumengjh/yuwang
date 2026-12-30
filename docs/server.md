# 服务器（可选）

`yuwang-server` 让几台设备上的笔记保持一样。**不用它，app 的功能一样不少**，笔记只存在自己的设备上。

它只做同步：保存加密过的笔记、贴纸、版本历史和 AI 助手的标记、对话、记忆，告诉每台设备别处改了什么。不提供网页，没有注册和登录，用密钥认人。一个程序、一个 SQLite 文件，再加一个存图片和附件的目录（也可以放到 S3），适合内存很小的服务器。代码在 `crates/server`，同步的规则在 `vendor/yueditor-server`，来自编辑器仓库。

在 app 里打开：设置 → 同步，默认关闭。先填服务器的地址和**密钥**，再设置或者输入**密码**。这是两样东西：

- **密钥**由服务器生成，每台设备一把，用来证明是谁，见「密钥」一节。
- **密码**在第一台设备上设置，所有设备用同一个，用来加密。服务器不知道它。

## 服务器能看到什么

**笔记在设备上加密以后才上传**，服务器上的数据和备份里都没有能读的内容。文字、图片、附件、标题、本子的名字、贴纸、版本的名字和备注，助手的标记、对话和记忆，管服务器的人也看不到。助手用的模型密钥默认不上传；在 app 里打开「密钥」以后，也是加密后才上传。

建了 [AI 工具](#ai-工具)以后有一个例外：它们在用的时候，服务器会在内存里临时打开笔记，和助手的说明、记忆；打开了「模型的密钥」同步的话，也有办法打开密钥。一个也没有建时，服务器从头到尾打不开。

他仍然能看到：

- 有哪些用户，各有多少篇笔记，每篇有多少段、多少个历史版本；
- 每一段和每个文件大约多大、什么时候改的，各段的先后顺序；
- 哪些地方用到同一个文件；
- 有哪些 AI 工具，叫什么、能看哪几个本子（只有编号，没有本子的名字）、能做什么，什么时候用了什么、哪一篇（也是编号）；它们提了几份请求，看不到内容；
- [公开的笔记](#公开的笔记)：那一份不加密，标题、文字和图片都看得到，也看得到是哪一篇的编号；
- 哪一篇正在[别的电脑上写](features.md#在别的电脑上写)，到什么时候。看不到配对码。

文件放在 S3 时，存储的服务商能看到用户名，以及每个文件的大小和时间。

**忘了密码，服务器上的那份就打不开了，管服务器的人也找不回来。** 设备上的笔记不加密，不受影响：给一个新的用户名生成密钥，重新连接，就能从设备再传一份。

拿到数据文件的人可以不停地猜密码，所以密码要够长，用 app 生成的那个最省心。服务器也可能弄丢内容、给出旧的内容，所以备份还是要做。加密的细节见[编辑器仓库里的设计](https://github.com/yumengjh/editor-start/blob/main/docs/design/2026-12-24-encrypted-sync.md)。

## 构建

需要 Rust 1.88 以上和 C 编译器（SQLite、连接 S3 用的加密库、给 AI 工具转换正文的 QuickJS 一起编译）。

```sh
cargo build --release -p yuwang-server     # 得到 target/release/yuwang-server
```

放到 Linux 服务器上，有两种办法。第二种用过（2026-12，zig 0.15.2，目标 x86_64 musl），第一种还没有试过。已经装好、以后只是更新，用[脚本](#用脚本更新)：

- **在服务器上构建**：装好 Rust 和 `build-essential`，运行上面的命令。编译比运行费内存得多：在 Mac 上测，单个编译进程最多用到约 570 MB。内存不够就用下一种。
- **在 Mac 上构建**：装好 zig 和 [cargo-zigbuild](https://github.com/rust-cross/cargo-zigbuild)，得到的程序不依赖系统里的库，复制过去就能用。

```sh
rustup target add x86_64-unknown-linux-musl aarch64-unknown-linux-musl
cargo zigbuild --release -p yuwang-server --target x86_64-unknown-linux-musl     # Intel、AMD
cargo zigbuild --release -p yuwang-server --target aarch64-unknown-linux-musl    # ARM
```

程序在 `target/<目标>/release/yuwang-server`。

## 运行

不带参数就是启动。用环境变量设置：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `YUWANG_LISTEN` | `127.0.0.1:8787` | 监听的地址。默认只有本机能连，外面的请求由反向代理转进来 |
| `YUWANG_DATA` | `yuwang.db` | 数据文件，没有就新建。旁边的 `-wal` 和 `-shm` 是 SQLite 运行时用的，不要删 |
| `YUWANG_FILES` | 数据文件旁边，扩展名换成 `.files`，例如 `yuwang.files` | 存图片和附件的目录，没有就新建，见「图片和附件」 |
| `YUWANG_S3_…` | 没有 | 把图片和附件放到 S3，见「放到 S3」 |
| `YUWANG_MCP` | `0` | 设成 `1`，允许 AI 工具连接，见「AI 工具」 |
| `YUWANG_PAGES` | `0` | 设成 `1`，允许把笔记公开成网页，见「公开的笔记」 |
| `YUWANG_PUBLIC_URL` | 没有 | 对外的地址，例如 `https://notes.example.com`。设了才能让 claude.ai 这类平台登录，见「在平台上登录」 |
| `YUWANG_OAUTH_REGISTER` | `0` | 设成 `1`，也让没有自己网址的程序登录 |
| `YUWANG_PROXIES` | `0` | 前面有几层反向代理，只有允许 AI 工具时有用。按上面的配置是 `1`。写少了，看到的是代理的地址；写多了，别人可以伪造地址 |

用 systemd 长期运行。先把程序放到 `/usr/local/bin/`，建一个专用的用户：

```sh
sudo useradd --system --shell /usr/sbin/nologin yuwang
```

`/etc/systemd/system/yuwang-server.service`：

```ini
[Unit]
Description=yuwang-server
After=network.target

[Service]
User=yuwang
Environment=YUWANG_DATA=/var/lib/yuwang/yuwang.db
# 让系统的 glibc 把用过的内存还回来，见「占多少内存」
Environment=MALLOC_MMAP_THRESHOLD_=131072
ExecStart=/usr/local/bin/yuwang-server
Restart=always
# 数据只有这个用户能读
StateDirectory=yuwang
StateDirectoryMode=0700
UMask=0077
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now yuwang-server
journalctl -u yuwang-server      # 启动时一行，之后只有错误；不记录请求、密钥和笔记内容
```

停止时会等正在进行的请求，最多 10 秒。

这份配置只让程序写 `/var/lib/yuwang`。`YUWANG_FILES` 要放到别处时，先建好目录，交给用户 `yuwang`，再加一行 `ReadWritePaths=那个目录`。

## 用脚本更新

第一次照上面装好以后，更新网页和服务器用 `scripts/deploy.sh`，在自己的电脑上运行（在 Mac 上用的，要有 Node、cargo-zigbuild 和 zig）：

```sh
cp scripts/deploy.env.example scripts/deploy.env     # 只有第一次：填服务器的地址、端口、账号、密钥或密码
scripts/deploy.sh check          # 线上是哪个提交、比本地旧多少，服务器上什么也不改
scripts/deploy.sh all            # 网页和服务器一起；服务器的代码没有变，就只换网页，不重启
scripts/deploy.sh web            # 只换网页
scripts/deploy.sh server         # 只换服务器，会断开几秒
scripts/deploy.sh back server    # 换回上一个；back web 同理。再运行一次又换回来
```

动手之前会问一次，`-y` 不问。

**配置**在 `scripts/deploy.env`，不提交，脚本会把它改成只有你能读。这个仓库是公开的，所以脚本和例子里都没有真的地址。每一项的意思写在 `deploy.env.example` 里：

- 登录填私钥 `DEPLOY_KEY` 或密码 `DEPLOY_PASSWORD`，两样都填时用私钥。密码要装 `sshpass`，不会出现在命令行里。建议用私钥。
- 账号不是 root 时，要能不输密码用 `sudo`。
- 没有连过的服务器，或者指纹变了的，会拒绝连接。第一次先自己用 `ssh` 连一次，核对指纹。
- 换一份配置用 `DEPLOY_ENV=文件 scripts/deploy.sh …`。放在仓库里又没有被忽略的，会拒绝，免得提交了密码。

**它怎么做：**

1. 只部署**已经提交**的代码：从 git 里取出来，放到 `~/.cache/yuwang-deploy` 单独构建。有没提交的文件就停下，免得以为带上去了。
2. 每次都重新装 `vendor/` 里的包，再逐个文件比对：这些包换了内容，版本号却不变，npm 会一直用旧的。
3. **先换服务器，后换网页**：新网页可能要用新服务器，旧网页不需要。
4. 网页先放资源，最后才换首页。**旧的资源不删**：开着旧页面的人还要用，占的地方不多，要清理自己来。被换掉的文件（首页、图标）先留一份，从外面看不对就自动换回。
5. 服务器先备份数据库，用 SQLite 的备份接口；直接复制文件会漏掉还在 `-wal` 里的。
6. **先在备份的副本上试跑新程序**，用另一个端口，不连 S3：能启动、没有密钥时拒绝、认得旧程序生成的密钥，才换。再让旧程序打开同一份副本，确认**以后换得回来**；不行就停下，确定要换加 `--one-way`。
7. 换上以后 20 秒内没有正常回答，就自动换回旧程序。**数据库不会自动恢复**：新程序运行过，里面可能已经有新写的笔记。
8. 最后从外面看一遍：首页、脚本、样式和本地的逐字节一样，同步接口回答 401。用 S3 的，等 22 秒看它有没有报错；报错只提醒，不换回：文字还能同步。
9. 从上传到核对，同一时间只能有一次部署。中途断掉的，一小时后自动作废。

服务器上的 `/var/lib/yuwang-deploy` 只有 root 能读，记着现在和上一个是哪个提交、各自的 sha256、什么时候换的，还有换服务器之前的数据库备份，最近 5 份。文件不是这个脚本放上去的，就写“不知道是哪个提交”，不猜。

**它不做的：**

- 不碰证书、反向代理和 systemd 的配置。打开 [AI 工具](#ai-工具)要改这些，自己改一次。
- 不备份 S3 里的图片和附件，也不把数据库备份传到别处：每天的备份见「备份」，还要自己复制到另一台机器。
- 重启时，还没用掉的配对码作废，正在传的会断开，app 自己会再连。
- **2026-12-28 写好，还没有真的部署过**：对真的服务器只跑过 `check`；网页的整个过程和服务器的各种失败，是在假的服务器上试的。写之前和之后都请部署过这台服务器的 OMP 看过，它指出的问题改掉了。
- 没有锁文件，隔一段时间构建，用到的工具可能是新一点的版本。

## 密钥

每台设备一把，丢了哪台就删哪把。同一个用户的几把密钥看到同样的笔记，不同用户互相看不到。

```sh
yuwang-server key add me              # 给用户 me 生成一把，只显示这一次
yuwang-server key list                # 用户、密钥的开头、生成时间
yuwang-server key remove yw_ab12cd    # 按开头或整把删一把；写用户名就删掉他的全部密钥
```

- 用户名是 1 到 32 个小写字母、数字、`_`、`-`，不能以 `yw_` 开头。第一把密钥生成时，用户就有了。
- 不用重启服务器，加了、删了都立刻生效。
- 服务器只存密钥的 SHA-256，忘了就重新生成一把。
- 用这把密钥开的「在别的电脑上写」也立刻断开。它们各有自己的 `ys_` 开头的临时密钥，到期作废，不在 `key list` 里。
- 删掉密钥不会删掉笔记，以后给同一个用户再生成一把，用原来的密码还能打开。目前没有删除某个用户全部笔记的命令。

这些命令要和服务器用**同一个数据文件**、同一个系统用户。按上面的 systemd 配置：

```sh
sudo -u yuwang env YUWANG_DATA=/var/lib/yuwang/yuwang.db yuwang-server key add me
```

## AI 工具

让 Claude 这类 AI 工具通过 [MCP](https://modelcontextprotocol.io) 读笔记，在允许时改笔记。**默认不打开**，没有打开时服务器和以前完全一样。为什么这样设计见 [mcp.md](mcp.md)。

1. 启动时设 `YUWANG_MCP=1`；前面有反向代理的话，再设 `YUWANG_PROXIES=1`。
2. 反向代理多转一个路径 `/mcp`，见下面的配置。
3. 在 app 里建：设置 → 同步 → AI 工具。要输一次同步的密码，密钥只显示一次。
4. 把地址 `https://notes.example.com/mcp` 和密钥填到 AI 工具里。Claude Code：

```sh
claude mcp add --transport http yuwang https://notes.example.com/mcp --header "Authorization: Bearer ym_…"
```

服务器的命令行只能看和删，不能新建：它没有密码，包不了打开笔记的钥匙。

```sh
yuwang-server agent list                 # 编号、用户、密钥的开头、名称
yuwang-server agent remove 工作助手       # 名称、开头或编号；重名时要用编号
yuwang-server agent log 工作助手          # 最近 200 次：时间、工具、结果、笔记的编号
```

- **能控制这台服务器的人，在 AI 工具用着的时候有办法看到全部笔记**，不只是它能看的那几个本子：打开笔记的钥匙只有一套，看得到哪些是程序管的。10 分钟没有请求就从内存里抹掉。
- 只拿到数据库或备份的人，仍然什么也看不到：钥匙的另一半在 AI 工具的密钥里，这里只有它的 SHA-256。但**密钥和备份都泄露，就等于全部笔记泄露**，丢了要马上删。
- 删掉、到期、改范围，都从下一次请求起生效。某个用户的 `yw_` 密钥全删光了，他的 AI 工具也不能用；重新生成一把又能用；到每天的清理时还没有，就一起删掉。
- 改同步的密码，不影响已经建好的。
- 每把每分钟最多 60 次请求，每个用户最多 50 把。记录留 90 天，不记标题、内容和搜索的词；花了多久、是哪一种错也记，用来改进工具，在 app 的 AI 助手设置里看。

### claude.ai、ChatGPT：在平台上登录

这些平台不让人填密钥，要走 OAuth。再设一个变量，写服务器对外的地址，后面什么都不带：

```sh
YUWANG_PUBLIC_URL=https://notes.example.com
```

1. 反向代理再多转两样：`/oauth/`，和 `/.well-known/` 里 `oauth-` 开头的，见下面的配置。
2. 在平台上添加自定义连接器，地址填 `https://notes.example.com/mcp`。它会打开一个网页，上面有 8 位的连接码。
3. 在 app 里：设置 → 同步 → AI 工具 → 输入连接码。看清楚会交给哪个域名，选本子和权限，输同步的密码，点“允许”。网页自己跳回去。

- 网页上不输密码，也不会问。连接码 5 分钟内有效，只能用一次。**别人发给你的连接码不要输**：输了就是把你的笔记给他用的 AI。
- 平台拿到的令牌 1 小时换一次，30 天没用过就要重新登录。服务器只存令牌的 SHA-256；打开笔记的钥匙跟着令牌重新包，和密钥一样，服务器自己打不开。
- 用过的旧令牌过 1 分钟再出现，就当成被人复制了，整个登录作废，要重新连接。
- 平台要连得到你的服务器：只在家里、公司里能访问的不行。
- 服务器会去平台的网站（claude.ai、chatgpt.com）取它的资料，确认能跳回哪里。取不到时用程序里带的一份，所以在打不开这些网站的地方也能用；别的平台取不到就连不了。
- 命令行工具（Claude Code、Codex 这类）直接用密钥更简单。只会动态登记的旧程序，设 `YUWANG_OAUTH_REGISTER=1` 才能登录；谁都能自称任何名字，所以默认不开。
- 改了 `YUWANG_PUBLIC_URL`，以前的登录全部要重来。

## 公开的笔记

用户可以把一篇笔记[变成网页](features.md#公开一篇笔记)，地址是 `https://notes.example.com/p/…/`，谁有地址谁能看。**默认不打开**：它让没有密钥的人也能从这台服务器读到东西，内容由用户决定。

1. 启动时设 `YUWANG_PAGES=1`。
2. 反向代理多转一个路径 `/p/`，见下面的配置。

- 公开的那一份**不加密**，管服务器的人看得到。网页在数据文件的 `yuwang_pages` 表里，图片和附件在数据文件旁边、扩展名换成 `.pages` 的目录里，例如 `yuwang.pages`。放在 S3 的只有加密的那些，公开的总在硬盘上。
- 网页由服务器做：编辑器的渲染代码在程序里面，不用另外装什么。做的时候最多用 192 MB 内存，普通的笔记远远用不到，做完就还。
- 上限：内容 8 MB，一个文件 100 MB（反向代理的 `client_max_body_size` 也要够大），一篇 1000 个文件，每个用户 500 篇。
- 网页不能运行脚本，也读不到同一个域名上 app 的数据，见 [public-notes.md](public-notes.md#安全)。**反向代理不要去掉或改写 `Content-Security-Policy`**。
- 删掉用户的全部密钥，他公开的马上看不到，一天内真正删除。
- 又关掉（去掉 `YUWANG_PAGES`）时全部看不到，数据留着，再打开又有。
- 备份时把 `yuwang.pages` 和 `yuwang.files` 一样带上。

## 域名和 HTTPS

**必须用 https**，程序自己不处理证书，交给反向代理：

- iOS 和 Android 的 app 不允许连接 http 地址。
- 网页版在 http 下，浏览器不提供加密的接口（`crypto.subtle`），历史版本和同步都用不了。只有本机的 `http://localhost` 例外。

在 app 里填服务器的根地址，例如 `https://notes.example.com`，后面的 `/api/sync` 由 app 自己加。

Caddy 会自动申请证书：

```
notes.example.com {
	reverse_proxy 127.0.0.1:8787
}
```

Nginx 要自己配好证书：

```nginx
server {
	listen 443 ssl;
	server_name notes.example.com;
	ssl_certificate     /path/to/fullchain.pem;
	ssl_certificate_key /path/to/privkey.pem;

	location /api/ {
		proxy_pass http://127.0.0.1:8787;    # 后面不要加斜杠，否则地址会被改写
		client_max_body_size 64m;            # 默认只有 1m，大的图片和附件会传不上来
	}
	location /p/ {                       # 只有允许公开笔记时才要
		proxy_pass http://127.0.0.1:8787;
	}
	location ~ ^/(mcp$|oauth/|\.well-known/oauth-) {   # 只有允许 AI 工具时才要
		proxy_pass http://127.0.0.1:8787;
		proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
	}
}
```

### 网页版放在同一个域名

网页版是纯静态文件，不需要 Node，也没有服务端渲染。`npm run build` 之后把 `dist/` 里的内容放到服务器上，例如 `/srv/yuwang`，由反向代理直接发。和同步服务放在同一个域名最省事：一条 DNS 记录、一张证书，没有跨域。Caddy：

```
notes.example.com {
	encode gzip
	handle /api/* {
		reverse_proxy 127.0.0.1:8787
	}
	handle /p/* {
		reverse_proxy 127.0.0.1:8787
	}
	@ai path /mcp /oauth/* /.well-known/oauth-*
	handle @ai {
		reverse_proxy 127.0.0.1:8787
	}
	handle {
		root * /srv/yuwang
		@assets path /assets/*
		header @assets Cache-Control "public, max-age=31536000, immutable"
		@page path / /index.html
		header @page Cache-Control "no-cache"
		file_server
	}
}
```

Nginx 在上面的 `server` 里加：

```nginx
	root /srv/yuwang;
	location = /index.html { add_header Cache-Control "no-cache"; }
	location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }
```

- [在别的电脑上写](features.md#在别的电脑上写)要求网页版和同步服务在同一个域名：那台电脑打开的网址就是同步的地址。它用 `/api/share`，上面的 `/api/` 已经包括了。
- 更新时先放新的 `assets/`，再换 `index.html`，旧的 `assets/` 留几天：开着旧页面的人还会用到。
- 网页版的笔记存在浏览器里，按域名分开。**域名定了就不要换**，换了等于一台新设备，没同步的笔记留在旧域名下。
- 放在别的域名也可以，在同步设置里填后端的地址。

检查是否通了，不带密钥应当得到 401：

```sh
curl -i https://notes.example.com/api/sync/docs/test/info
```

跨域的回答由程序自己加，代理里不要再加一遍。

## 图片和附件

笔记里大的内容（图片、附件，超过 32 KB 就算）加密后单独存成文件，不放在数据库里。每个用户一个文件夹，文件名是 64 个字符的编号。同一个用户的同一张图片只存一份，笔记、历史版本和贴纸共用。

- 一个文件最多 64 MB。
- **不要自己改名或者删除**里面的文件。丢了的话，服务器会发现，还留着这个文件的设备下次上传用到它的内容时，会重新传。
- 每天自动清理一次，启动时也清理一次：没有任何一段再用到、而且 7 天里没有上传或确认过的文件会删掉。所以删掉一张大图以后，空间不一定马上空出来；历史版本还在用的也不会删。
- 目录里的 `.parts` 是正在上传的，启动时会清空。同一个目录只能给一个服务器用。

### 放到 S3

服务器的硬盘小，可以把文件放到 S3 或者兼容 S3 的存储。设备直接向它上传和下载，不经过服务器，省内存，也省流量。数据库仍然在服务器上。

| 变量 | 必须 | 说明 |
| --- | --- | --- |
| `YUWANG_S3_ENDPOINT` | 是 | 存储的地址，以 `https://` 开头，不带桶名和路径 |
| `YUWANG_S3_BUCKET` | 是 | 桶的名字，要先建好，不要公开 |
| `YUWANG_S3_REGION` | 是 | 区域。填错了签名会不对，按服务商的说明填 |
| `YUWANG_S3_KEY` | 是 | 访问密钥的编号（Access Key ID） |
| `YUWANG_S3_SECRET` | 是 | 访问密钥（Secret Access Key）。不会写进日志 |
| `YUWANG_S3_PREFIX` | 否 | 放在桶里的哪个文件夹下，例如 `yuwang`。默认直接放在桶里 |
| `YUWANG_S3_PATH_STYLE` | 否 | `true`：地址写成 `存储的地址/桶名/…`，自己架设的存储多半要这样。默认 `false`：`桶名.存储的地址/…` |

只要填了一个，必须的五个就都要有，少了哪个、写错了哪个，启动时会说出来，并且不启动。密钥不对或者连不上时照样启动，日志里有一行 `the bucket cannot be used`：文字还能同步，图片和附件不行。

用 systemd 时，这些不要写在 `Environment=` 里，那样本机的用户都能看到。放进一个只有 root 能读的文件：

```sh
sudo install -m 600 /dev/null /etc/yuwang-server.env
sudoedit /etc/yuwang-server.env
```

```
YUWANG_S3_ENDPOINT=https://s3.example.com
YUWANG_S3_BUCKET=my-notes
YUWANG_S3_REGION=us-east-1
YUWANG_S3_KEY=访问密钥的编号
YUWANG_S3_SECRET=访问密钥
```

在上面的配置的 `[Service]` 里加一行，再 `sudo systemctl daemon-reload` 和 `sudo systemctl restart yuwang-server`：

```ini
EnvironmentFile=/etc/yuwang-server.env
```

**桶要允许跨域（CORS）**，不然 app 和网页都传不上去，也取不下来。在桶的设置里填：

```json
[
	{
		"AllowedOrigins": ["*"],
		"AllowedMethods": ["GET", "PUT"],
		"AllowedHeaders": ["*"],
		"MaxAgeSeconds": 3600
	}
]
```

来源写 `*` 不等于公开：没有服务器签名的地址什么也取不到，一个签名只能对一个文件做一件事，一小时后失效。想写明来源的话，要有这些：`capacitor://localhost`（iOS）、`https://localhost`（Android）、`tauri://localhost`（Mac）、`https://tauri.localhost`（Windows）和网页版的网址。有的存储可能不接受 `capacitor://`、`tauri://` 开头的来源，那就只能用 `*`。

**访问密钥只给需要的权限**：对桶里的文件读、写、删除，再加列出桶的内容。最后一个不能省：没有它，文件不存在时 S3 回答的是「不许看」，服务器分不清。AWS 的写法：

```json
{
	"Version": "2012-10-17",
	"Statement": [
		{
			"Effect": "Allow",
			"Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
			"Resource": "arn:aws:s3:::my-notes/*"
		},
		{
			"Effect": "Allow",
			"Action": "s3:ListBucket",
			"Resource": "arn:aws:s3:::my-notes"
		}
	]
}
```

其他要注意的：

- 存储的地址要让**手机也连得上**，并且是 https。只在服务器本机能访问的地址不行。
- 服务器的时间要准，差得多了签名会被拒绝。
- **已经在硬盘上的文件留在原处**，仍然由服务器发给设备，新文件才放到 S3。所以 `YUWANG_FILES` 不要改，目录不要删。没有搬过去的命令。
- 以后去掉这些设置，或者换成别的桶、别的前缀，原来 S3 里的文件就当作没有了，启动时日志里会提醒。桶和前缀不变、只换服务商，把文件原样搬过去就能接着用。
- 清理时删不掉的，第二天再试。

## 备份

要备份**数据库和文件**两样，**先数据库，后文件**：数据库里提到的文件一定早就传好了，反过来就可能缺。服务器运行时也可以备份，但不要直接复制 `.db`：刚写的内容可能还在 `-wal` 里。

```sh
sudo -u yuwang mkdir -p /var/lib/yuwang/backup
sudo -u yuwang sqlite3 /var/lib/yuwang/yuwang.db ".backup '/var/lib/yuwang/backup/yuwang.db'"
sudo -u yuwang rsync -a --exclude .parts /var/lib/yuwang/yuwang.files/ /var/lib/yuwang/backup/yuwang.files/
```

- 需要装 `sqlite3` 和 `rsync`。文件传好以后不再改变，所以第二次开始只复制新的。
- 允许公开笔记的话，`yuwang.pages` 也同样 `rsync` 一次。
- 不要加 `--delete`：较早的数据库备份可能还用到后来清理掉的文件。
- 备份完要复制到另一台机器上，和服务器放在一起，硬盘坏了就都没了。
- 笔记在备份里也是加密的，但里面有密钥的摘要，也要收好。
- 文件在 S3 的，这里只备份数据库；桶里的文件用服务商的办法备份。

### 恢复

```sh
sudo systemctl stop yuwang-server
sudo -u yuwang rm -f /var/lib/yuwang/yuwang.db-wal /var/lib/yuwang/yuwang.db-shm
sudo -u yuwang cp /var/lib/yuwang/backup/yuwang.db /var/lib/yuwang/yuwang.db
sudo -u yuwang rsync -a /var/lib/yuwang/backup/yuwang.files/ /var/lib/yuwang/yuwang.files/
sudo systemctl start yuwang-server
```

恢复的是旧备份时，还要做这些：

- **密钥也回到了那时候**：后来生成的要重新生成，后来删掉的又能用了，要再删一次。用 `key list` 对一遍。
- **每台设备都要重新连接**：设置 → 同步 → 停止同步，再连接一次，密码用**备份那时候的**。这样设备会忘掉以前同步到哪里，重新把两边的内容合在一起。设备上的内容不会丢，改过的段落可能会出现两次，后来删掉的笔记可能会回来。
- **文件要一起恢复**。只恢复数据库的话，后来清理掉的文件就缺了，新连接的设备取不到，会提示服务器上少了一个文件。重新连接**不会**自动补传：设备看到两边内容一样，就不再上传，要等用到它的那一段下次改动。文件在 S3 时，从桶的备份里找回来。
- 实在找不回来，就换一个新的用户名生成密钥，先用内容最全的那台设备连接。新用户那里什么都没有，它会把自己有的全部重新上传。

## 限制

- 一个图片或附件最多 64 MB，加密后的大小和原文件差不多。
- 其余的内容，加密之后一段最多 32 MB，一次上传最多 64 MB，平常远远到不了。
- 在别的电脑上写：一次最多 7 天。服务器重启后，还没用掉的配对码作废，已经打开的不受影响。到期满 7 天后，每天的清理删掉它在服务器上的那一份。
- 删掉的内容记 30 天。一台设备离开更久，回来时重新下载整篇。每天自动清理一次。

## 占多少内存

在 Mac（arm64）上测的，正式构建，程序 8.4 MB（没有 AI 工具以前是 4.2 MB）。每一项都重新启动后再测，各测三次，数字是进程占用的物理内存，单位 MB：

| 做什么 | 最高 |
| --- | ---: |
| 刚启动，空闲 | 3–4 |
| 上传 200 篇各 200 段的加密笔记，再下载 2000 次，8 个同时进行 | 11–12 |
| 上传一个 60 MB 的文件 | 6 |
| 下载这个文件 | 5 |
| 4 台设备同时各上传一个 60 MB 的文件 | 10–11 |
| 4 台设备同时各下载一个 | 5–8 |

- **允许 AI 工具（`YUWANG_MCP=1`）**：空闲 9–12。200 篇各 200 段的加密笔记，第一次搜索全部要打开，约 0.3 秒，升到 27–28；之后再搜约 15 毫秒。记住的文字每把密钥最多 32 MB，同时最多打开 8 把，10 分钟不用就抹掉。测了三次。不允许时是 4–5。
- **文件多大都不要紧**：边收边写，边读边发，不会整个放进内存。放在 S3 的根本不经过服务器。
- 文字分批下载，一批最多 4 MB。上传时一次的内容整个放在内存里，上限 64 MB，但文字平常远没有这么多。
- Linux 上常见的 glibc 会一直占着用过的大块内存，所以上面的 systemd 配置里有 `MALLOC_MMAP_THRESHOLD_`。用一个同样申请和释放内存的小程序试过：不设时最后占着 120 MB，设了以后回到 1 MB。用 musl 构建的程序应当不需要它，没有试过。
- **没有测过的**：服务器在 Linux 上的内存、长期运行、真的手机和慢的网络。S3 只用测试里的假存储和 AWS 公布的签名例子对过，**没有连过真的**。systemd、Caddy、Nginx、跨域和权限的配置是按各自的文档写的，也没有实际跑过。
