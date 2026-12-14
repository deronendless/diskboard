# Security / 安全

diskboard moves files to the Trash, so safety bugs matter. Examples:
diskboard 会移动文件，所以安全问题很重要，例如：

- a path that should be refused can be trashed / 本该拒绝的路径能被移到废纸篓
- another website or local process can call the API without the token / 其他网站或本机进程不带令牌就能调用接口
- a rule rated `safe` deletes something that can't be recovered / 标为 `safe` 的规则会删掉无法恢复的东西

Please **don't** open a public issue for these. Report them privately through
[GitHub Security Advisories](https://github.com/deronendless/diskboard/security/advisories/new).
I'll reply within a week.

这类问题请**不要**开公开 Issue，请通过
[GitHub Security Advisories](https://github.com/deronendless/diskboard/security/advisories/new) 私下报告，一周内会回复。

Only the latest release is supported. / 只维护最新版本。
