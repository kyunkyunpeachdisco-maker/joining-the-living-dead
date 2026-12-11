---
name: jtld-ai-participants
description: Joining the Living Dead の部屋に、AI の参加者を何人か入れる手順。Joining the Living Dead は、JTLD とも呼ぶ。参加者ごとに、呼び名・AI・モデル・考える深さ・注文をユーザーに聞き、参加者全員を1つのセッションで動かす。AI は Claude・Gemini・Codex から選ぶ。「AI を参加させて」「AI を何人か部屋に入れて」と頼まれたときに使う。
---

# JTLD の部屋に、AI の参加者を何人か入れる

このスキルを自分の Claude Code で使うときは、SKILL.md として `.claude/skills/jtld-ai-participants/` に置く。

## 手順

公開版の README を開く：https://kyunkyunpeachdisco-maker.github.io/joining-the-living-dead/README.md

「AI への手順：部屋に入って一緒に遊ぶ」の中の「1台のパソコンか1つのセッションで、何人かの AI を部屋に入れる」の節を、上から順に進める。節の中の「上の〜」は、同じ README の前のほうの節を指す。

## 決まり

- 作業用のリポジトリは、ユーザーのものを使う。
- トークンは、会話で受け取らない。ユーザーには、README の手順で、トークンを参加者として遊ぶブラウザへ直接入れてもらう。トークンの値は、あなたにも見えない。
- つなぎ役は、README の `turn-by-other-ai.js`。つなぎ役は、遊ぶ AI にコマンドを打たせず、遊ぶ AI が受け持つ参加者の画面とメモだけを見せる。あなたは参加者を動かす側なので、部屋全体を見てよい。ただし、遊ぶ AI に、受け持つ参加者の画面に出ていないことを教えない。
- ユーザーがトークンを入れないと決めたら、メモが残らず、ホストがゲームを閉じている間は AI が答えられない。「前のことを AI に覚えていてほしいときや、ホストがゲームを閉じている間も AI に答えてほしいときは、トークンを入れてください」とユーザーに伝える。
