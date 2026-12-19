# 使用说明

全局记忆默认保存在 `$CODEX_HOME/memory/codex_memory/memory.sqlite3`，未设置 `CODEX_HOME` 时从 `~/.codex` 开始。桌面界面、钩子和命令使用同一数据库。`CODEX_MEMORY_HOME` 可指定存储目录，命令的 `--store` 可指定具体文件。

## 什么时候自动写入

模型收到消息后会先识别稳定、可跨会话复用的信息。用户说“记住”“以后默认”“我偏好”或确认长期协作方式时，插件会直接保存全局记忆，不再追加一次确认。用户纠正输出方式且明显是长期偏好时，也会直接更新或新建全局记忆。

如果用户明确要求“写入项目/目录的 `AGENTS.md`”，这条请求跳过记忆写入，只执行 `AGENTS.md` 修改。除非用户明确提出全局记忆，否则一次性任务、临时状态、未确认推测和只对单个目录有效的规则不自动保存。不要保存密码、token、验证码、私钥、完整短信、完整聊天或其他凭据。

## 命令

以下示例在技能目录中运行。Windows 优先用 `py -3`，也可用已验证的 `python`。macOS 和 Linux 将 `py -3` 换成 `python3`。

```powershell
py -3 scripts/memory.py status
py -3 scripts/memory.py list --pinned
py -3 scripts/memory.py search --query '回复语言'
py -3 scripts/memory.py remember --key reply.language --title '回复语言' --content '优先使用中文回复' --category preference --tag language --pin
py -3 scripts/memory.py get <memory-id>
py -3 scripts/memory.py update <memory-id> --expected-revision 1 --content '默认中文，技术词保留英文'
py -3 scripts/memory.py forget <memory-id> --expected-revision 2
```

更新和删除使用 `get` 取得的版本号。删除前核对完整正文，若只需删除部分内容，用 `update` 保存其余文字。若是桌面端，优先使用侧栏「记忆」入口；它会调用同一组全局工具。

## 重要记忆和普通记忆

对话开始时优先完整加载重要记忆。后续消息仅在记忆或携带量变化时重新加载。普通记忆默认自动携带前 15,000 字，超出部分按需读取。`carry` 仅控制普通记忆，设为 0 时普通记忆全部按需读取。旧版 `--must-respond` 和 `--no-must-respond` 仍可使用。

```powershell
py -3 scripts/memory.py remember --key agent.style --title '回答风格' --content '先给结论，再简述原因' --category preference --important
py -3 scripts/memory.py list --important
py -3 scripts/memory.py update <memory-id> --expected-revision 1 --no-important
py -3 scripts/memory.py update <memory-id> --expected-revision 2 --important
py -3 scripts/memory.py carry
py -3 scripts/memory.py carry 15000
py -3 scripts/memory.py read normal --offset 15000 --limit 4000
py -3 scripts/memory.py read normal --query '开发环境'
```

偏移量从 0 开始，两个分组分别计数。使用返回的 `next_offset` 继续读取同一组，值为 `null` 表示没有后续内容。使用 `--version` 可在读取途中发现其他会话的修改。

## 迁移

```powershell
py -3 scripts/memory.py export --out ./memory-export.json
py -3 scripts/memory.py import ./memory-export.json --dry-run
py -3 scripts/memory.py import ./memory-export.json
```

导出文件包含记忆原文，按敏感文件处理，完成迁移后自行删除。项目和目录规则由 Codex 根据适用的 `AGENTS.md` 读取，不写入本数据库。
