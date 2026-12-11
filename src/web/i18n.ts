/** 界面文案集中在这里，以后加英文只需再写一份同结构的对象 */
export const zh = {
  appName: "diskboard",
  scan: {
    start: "开始扫描",
    rescan: "重新扫描",
    cancel: "取消扫描",
    running: "正在扫描",
    files: "文件",
    dirs: "目录",
    scanned: "已扫到",
    elapsed: "用时",
    lastScan: "上次扫描",
    duration: "耗时",
  },
  empty: {
    title: "还没有扫描结果",
    body: "点「开始扫描」统计整个数据卷的占用，大约需要几分钟。",
    fdaTitle: "建议先开启「完全磁盘访问权限」",
    fdaBody:
      "打开「系统设置 → 隐私与安全性 → 完全磁盘访问权限」，把运行 diskboard 的终端（或应用）加进去并重启它。否则邮件、Safari、其他应用容器等目录会显示为「无权限」。",
  },
  overview: {
    title: "磁盘总览",
    total: "容器总容量",
    scanned: "扫描到",
    unaccounted: "未计入",
    otherVolumes: "系统卷与其他 APFS 卷",
    free: "可用",
    filesCount: (n: string) => `${n} 个文件`,
    dirsCount: (n: string) => `${n} 个目录`,
    unaccountedHint: "数据卷已用空间里，扫描没能统计到的部分。可能原因：",
    deniedDirs: (n: number) => `${n.toLocaleString()} 个目录无权限读取`,
    localSnapshots: (n: number) => `${n} 个 APFS 本地快照`,
    noLocalSnapshots: "没有 APFS 本地快照",
    showDenied: (n: number) => `查看无权限目录（${n.toLocaleString()} 个）`,
    deniedFix:
      "这些目录的大小没有计入。在「系统设置 → 隐私与安全性 → 完全磁盘访问权限」里加入运行 diskboard 的终端，重启终端后重新扫描即可读取大部分目录。",
    systemProtected:"系统保护目录、可清除空间和 APFS 元数据",
    cloneNote: "APFS 克隆文件会被重复计算，扫描到的数字可能略大于实际。",
  },
  table: {
    name: "名称",
    size: "实际占用",
    share: "占比",
    files: "文件数",
    mtime: "最后修改",
    apparent: "显示大小",
    denied: "无权限",
    unknownSize: "大小未知",
    apparentTip: (s: string) => `显示大小 ${s}`,
    loose: "（本目录下的文件）",
    largestFiles: "本目录最大的文件",
    noFiles: "本目录没有记录到 ≥1MB 的文件",
    back: "返回上级",
  },
  treemap: {
    title: "占用分布",
    hint: "面积表示实际占用，点击方块进入该目录",
    loose: "文件",
    rest: "其余文件和目录",
  },
  error: {
    token: "访问令牌无效。请用终端里打印的网址重新打开 diskboard。",
    generic: "出错了：",
  },
};

export const t = zh;
