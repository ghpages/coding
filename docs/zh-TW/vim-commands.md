# Vim Ex 指令與全域快捷鍵

[English](../vim-commands.md) | **繁體中文**

`coding-pages` 預設採用標準編輯鍵位（`STANDARD`），隨時可點擊上方工具列的 **Vim** 按鈕啟用 `@replit/codemirror-vim` 模式（設定會記憶於 `localStorage`）。

## 全域快捷鍵

不論是否開啟 Vim 模式、焦點是否在編輯器內或是否為唯讀訪客，全域快捷鍵皆可使用：

| 快捷鍵 | 功能 |
| --- | --- |
| `Ctrl + Enter` / `⌘ + Enter` | 執行目前程式碼 |
| `Ctrl + K` / `⌘ + K` | 清除 Console 輸出 |
| `Ctrl + Z` / `⌘ + Z` | 復原編輯（Undo，`Y.UndoManager`） |
| `Ctrl + Shift + Z` / `⌘ + Shift + Z` / `Ctrl + Y` | 重做編輯（Redo，`Y.UndoManager`） |
| `u` / `Ctrl + R`（Vim Normal 模式） | 透過 `Y.UndoManager` 復原 / 重做（支援次數前綴如 `3u`、`2<C-r>` 與 `:u` / `:undo` / `:red` / `:redo`） |

## 內建 Vim Ex 指令

在 Vim `NORMAL` 模式下按 `:` 開啟底部指令列：

| 指令 | 簡寫 | 功能 |
| --- | --- | --- |
| `:write` | `:w` | 執行目前程式碼 |
| `:run` | `:run` | 執行目前程式碼 |
| `:clear` | `:cl` | 清除 Console 輸出 |
| `:lang <name>` | `:lang` | 切換程式語言（`js`、`ts`、`py`、`kt`、`dart`），同步給房間成員 |
| `:share` | `:share` | 複製離線壓縮快照連結（`#s=...`） |
| `:help` | `:h` | 開啟右側 **Room & Access** 分頁 |

## 支援的 `:set` 選項

| 選項 | 效果 |
| --- | --- |
| `:set nu` / `:set nonu` / `:set nu!` | 顯示、隱藏或切換行號（`nonu` 會同步關閉 `rnu`） |
| `:set rnu` / `:set nornu` / `:set rnu!` | 開啟、關閉或切換相對行號 |
| `:set wrap` / `:set nowrap` / `:set wrap!` | 開啟、關閉或切換自動換行 |
| `:set ts=4`（或 `tabstop`、`sw`） | 設定縮排寬度（`1`–`8` 格空白） |
| `:set vim` / `:set novim` / `:set vim!` | 開啟、關閉或切換 Vim 鍵位 |
| `:set bg=dark` / `:set bg=light`（或 `theme=`） | 切換 GitHub Primer Dark / Light 主題 |
| `:set ft=kt`（或 `lang=`、`filetype=`） | 切換程式語言 |
| `:set`（不加參數） | 於狀態列顯示目前所有設定值 |
