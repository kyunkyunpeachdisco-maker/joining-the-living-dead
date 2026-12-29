// 自分でコマンドを打てない AI・打たせたくない AI（Gemini・Codex・Claude の軽いモデルなど）に、参加者の道具（participant-browser.js）を使って遊ばせるつなぎ役。
// AI にはコマンドを打たせない。この道具が画面を AI に見せ、AI は「次にすること」を1行で答える。道具が、それを参加者の道具に頼む。
//
// 使い方：node turn-by-other-ai.js --ai gemini|codex|claude [--model <モデル>] [--effort <考える深さ>] [--port 8791] [--turns 40（0 で、止めるまで続ける）] [--goal <やることを書いたファイル>] [--name Gemini] [--log <記録のファイル>] [--on-call [--idle 10]]
// 　gemini は Antigravity の agy、codex は Codex CLI、claude は Claude Code（claude -p）を呼ぶ。どれも、その AI の契約の枠の中で動く。
// 　claude は、何も付けなければ、Opus の中（--model opus --effort medium）で動かす（2026-11-28、ユーザーの決定「haikuは安すぎ」「Opus5.5中がいい」）。
// 　--on-call：ふだんは AI を動かさず、通信で「@呼び名」か「@all」と呼ばれたら動き出し、最後の書きこみから --idle 分（既定10分）たったら止まって、呼ばれるのを待つ
// 　--id <参加者の id>：起きたら、前の担当が部屋のリポジトリ（rooms/<部屋>/ai/<id>/memo.md）に残したメモを読んでから遊び、止まる前に、次の担当へのメモを足す。設定（呼び名・AI・モデル・effort・やること）も settings.json に残す（#126）
// 先に、node participant-browser.js serve --port <同じ番号> を裏で動かしておく。
const http = require('http'), fs = require('fs'), { spawnSync } = require('child_process');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const PORT = +opt('port', 8791), TURNS = +opt('turns', 40), AI = opt('ai', 'gemini'), NAME = opt('name', AI === 'codex' ? 'Codex' : AI === 'claude' ? 'Claude' : 'Gemini'), MODEL = opt('model', AI === 'claude' ? 'opus' : ''), EFFORT = opt('effort', AI === 'claude' ? 'medium' : '');
const GOAL = opt('goal', '') ? fs.readFileSync(opt('goal'), 'utf8') : '';
const LOG = opt('log', '');
const ID = opt('id', '');
if(ID && !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(ID)){ console.log('--id は、英小文字・数字・-・_ で40文字まで'); process.exit(1); }
const say = t => { console.log(t); if(LOG) fs.appendFileSync(LOG, t + '\n'); };

// AI ごとの呼び方（文を渡して、答えの文を受けとる。AI には道具を使わせない）
const ASK = {
  gemini: p => spawnSync('agy', ['-p', p, '--print-timeout', '180s'], { encoding:'utf8', timeout:240000, windowsHide:true }),
  codex: p => spawnSync('codex', ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', ...(MODEL ? ['--model', MODEL] : []), p], { encoding:'utf8', timeout:240000, windowsHide:true }),
  // 道具を全部外して、文だけを答えさせる。画面の文は、標準入力で渡す。作業フォルダは、何もない所（プロジェクトの決まりごとを読ませない）
  claude: p => spawnSync('claude', ['-p', '--model', MODEL, ...(EFFORT ? ['--effort', EFFORT] : []), '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--system-prompt', 'あなたは、ゲームブックを遊ぶプレイヤーです。渡された文の指示のとおりに、決められた形で答えます。'], { input:p, cwd:require('os').tmpdir(), encoding:'utf8', timeout:240000, windowsHide:true }),
};
// 試し用（tools/tests/vcall.js）：JTLD_OTHER_AI_FAKE に、文を受けて答えの文を返す関数のファイルを入れると、--ai fake でそれを呼ぶ
if(AI === 'fake' && process.env.JTLD_OTHER_AI_FAKE){ const fn = require(process.env.JTLD_OTHER_AI_FAKE); ASK.fake = p => ({ stdout:String(fn(p)) }); }
if(!ASK[AI]) { console.log('--ai は gemini・codex・claude のどれか'); process.exit(1); }

// 毎回、新しい回線で頼む（使い回すと、AI が考えている間に参加者の道具の側が回線を閉じていて、切られる）
const toTool = q => new Promise(res => {
  const r = http.request({ host:'127.0.0.1', port:PORT, path:'/', method:'POST', agent:false, headers:{ 'Content-Type':'application/json' } }, s => { let t = ''; s.setEncoding('utf8'); s.on('data', d => t += d); s.on('end', () => res(t)); });
  r.on('error', e => res('（参加者の道具につながらない：' + e.code + ' ' + e.message + '）')); r.end(JSON.stringify(q));
});

const RULES = `あなたは「${NAME}」という呼び名で、ゲームブック「Joining the Living Dead」の部屋に、1人のプレイヤーとして入っています。ほかのプレイヤーと、同じ街の同じ一日を、別々の主人公で進めるゲームです。友だちと遊ぶように、楽しんで遊んでください。
あなたが見られるのは、下の「いまの画面」だけです。ゲームの中身をのぞく方法はありません。
画面の右の Living Chat（LC）に数字が付いていたら、ほかのプレイヤーの新しい書きこみがあります。開いて読み、話しかけられていたら、自分の主人公として返事をしてから、本に戻ってください。
次にすることを、答えの最後の行に、次のどれか1つの形で書いてください（番号は、いまの画面の「押せるもの」の番号）。
  ACTION: pick <番号>            … 押す（確認が出て「はい」と答えるときは、pick <番号> yes）
  ACTION: type <番号> <書く文>     … 入力欄に書く（書いたあとに［送る］などを押すのは、次の番で）
  ACTION: wait <秒>              … Living Chat に新しい書きこみが来るか、止まっていた本が先へ進めるようになるまで待つ（ほかの人を待つとき。最大600。待っている間は、考えない）
  ACTION: done                   … やることが済んだので、やめる
Living Chat では、新しいスレッドは立てないでください。あいさつや作戦の話は、もうあるスレッド（【作戦会議】など）を開いて、返信で書きます。Living Chat に何もないときだけ、【作戦会議】のスレッドを1つ立てます。
その上の行に、次の自分への覚え書きを1行、MEMO: で書いてください（いまどこで、何をしようとしているか）。`;

// 呼ばれたら動き、呼びかけが途切れたら止まる（--on-call、#114）：ふだんは AI を呼ばずに、参加者の道具が［通信］の @ の印だけを見張る。
// 「@呼び名」か「@all」で呼ばれたら、AI を起こして遊ばせる。ほかの人の最後の書きこみから --idle 分たったら、AI を止めて、見張りに戻る（自分の書きこみでは延ばさない。誰も返事をしないのに、ひとりで続けないように）
const ON_CALL = argv.includes('--on-call'), IDLE = (+opt('idle', 10) || 10) * 60000;
const memos = [], done = [];
let prevMemo = '', saved = false;
const MEMO_MAX = 12000; // メモの長さに上限は付けない。AI に見せるのは、新しいほうからこの字数まで
const memoPath = () => ID + '/memo.md';
const failed = r => r.startsWith('失敗：') || r.startsWith('（参加者の道具につながらない');
// 起きたとき：前の担当のメモを読む。初めて起きたときは、設定も残す（新しいセッションで、同じ参加者を立て直せるように）
async function wakeUp(){
  if(!ID) return;
  const r = await toTool({ cmd:'ai-get', args:[memoPath()] });
  if(failed(r)) say('メモを読めなかった：' + r.split('\n')[0]); else prevMemo = r.trim();
  if(saved) return;
  const w = await toTool({ cmd:'ai-put', args:[ID + '/settings.json'], text:JSON.stringify({ name:NAME, ai:AI, model:MODEL, effort:EFFORT, goal:GOAL, updated:new Date().toISOString() }, null, 2) + '\n' });
  saved = !failed(w); if(!saved) say('設定を残せなかった：' + w.split('\n')[0]);
}
// 止まる前：次の担当は、このプレイヤーのしたことを覚えていない。残るのは、ここで書くメモだけ
async function handOver(why){
  if(!ID || (!memos.length && !done.length)) return;
  const screen = await toTool({ cmd:'look' });
  const prompt = `あなたは「${NAME}」という呼び名で、ゲームブック「Joining the Living Dead」の部屋に、1人のプレイヤーとして入っていました。ここで、いったん止まります。次にこのプレイヤーを受け持つ AI は、あなたのしたことを覚えていません。残るのは、あなたがいま書くメモだけです。\n`
    + '次の担当が読んで続けられるように、次のことを書いてください：いまどこにいて、何をしていたか／分かったことと、そこから考えたこと／ほかのプレイヤーと話したこと・約束したこと／次に確かめたいこと・やりたいこと。\n'
    + '書くのは、画面に出ていたことと、そこから考えたことだけにしてください。ACTION: の行は要りません。'
    + '\n\n＝＝ 前の担当が残したメモ ＝＝\n' + (prevMemo ? prevMemo.slice(-MEMO_MAX) : '（なし）')
    + '\n\n＝＝ 今回の覚え書き ＝＝\n' + (memos.join('\n') || '（なし）')
    + '\n\n＝＝ 今回したこと ＝＝\n' + (done.join('\n') || '（なし）')
    + '\n\n＝＝ いまの画面 ＝＝\n' + screen.slice(0, 6000);
  const r = ASK[AI](prompt);
  let text = String(r.stdout || '').split(/\r?\n/).filter(x => !/^\s*ACTION:/.test(x)).join('\n').trim();
  if(!text) text = memos.slice(-8).join('\n'); // AI が答えなかったときは、今回の覚え書きを残す
  const w = await toTool({ cmd:'ai-add', args:[memoPath()], text:'\n## ' + new Date().toISOString() + '（' + NAME + '。' + why + '）\n\n' + text + '\n' });
  say(failed(w) ? 'メモを残せなかった：' + w.split('\n')[0] : '次の担当へのメモを残した（' + text.length + '字）');
  memos.length = 0; done.length = 0;
}
let lastTalk = Date.now(), lastUnread = 0;
// 1回分の遊び：やめた・回数の上限・呼びかけが途切れた・道具につながらない、のどれかで返る
async function play(){
  lastTalk = Date.now();
  await wakeUp();
  for(let turn = 1; !TURNS || turn <= TURNS; turn++){ // --turns 0：やめるまで続ける
    if(ON_CALL && Date.now() - lastTalk > IDLE){ say('呼びかけが ' + IDLE / 60000 + ' 分途切れたので、止まる'); return 'idle'; }
    const screen = await toTool({ cmd:'look' });
    if(screen.startsWith('（参加者の道具につながらない')) { say(screen); return 'tool'; }
    // 通信のボタンに数字が出ていたら（画面に出ている未読の数）、はっきり知らせる。AI は、画面の端の数字を見落としやすい
    const unread = (/］(?:通信|LC) (\d+)/.exec(screen) || [])[1];
    if(+unread > lastUnread) lastTalk = Date.now(); lastUnread = +unread || 0; // 未読が増えた：ほかの人が書いた
    const prompt = RULES + (GOAL ? '\n\n＝＝ やること ＝＝\n' + GOAL : '')
      + (unread ? '\n\n【Living Chat に、まだ読んでいない書きこみが ' + unread + ' 件あります。本を進める前に、Living Chat を開いて読み、話しかけられていたら返事をしてください】' : '')
      + (prevMemo ? '\n\n＝＝ 前の担当が残したメモ（このプレイヤーを前に受け持った AI が書いたもの。新しいものが下） ＝＝\n' + (prevMemo.length > MEMO_MAX ? '…（前のほうは省いた）\n' + prevMemo.slice(-MEMO_MAX) : prevMemo) : '')
      + '\n\n＝＝ これまでの覚え書き ＝＝\n' + (memos.slice(-8).join('\n') || '（なし）')
      + '\n\n＝＝ これまでにしたこと（新しい順） ＝＝\n' + (done.slice(-8).reverse().join('\n') || '（なし）')
      + '\n\n＝＝ いまの画面 ＝＝\n' + screen.slice(0, 6000);
    const t0 = Date.now(), r = ASK[AI](prompt), out = String((r.stdout || '') + (r.stderr ? '\n' + r.stderr : '')).trim();
    const sec = Math.round((Date.now() - t0) / 1000);
    const memo = (out.match(/MEMO:\s*(.+)/g) || []).pop(), act = (out.match(/ACTION:\s*(.+)/g) || []).pop();
    if(memo) memos.push(memo.replace(/^MEMO:\s*/, ''));
    say(`[${turn}] ${sec}秒　${memo || '（覚え書きなし）'}　→ ${act || '（答えに ACTION がない）'}`);
    if(!act){ done.push('（答えの形が違った。ACTION: の行を書く）'); if(r.error) say('  AI を呼べない：' + r.error.message); say('  答え：' + out.slice(-300).replace(/\n/g, ' ')); continue; }
    const a = act.replace(/^ACTION:\s*/, '').trim(), m = /^(pick|type|wait|done)\b\s*(\d+)?\s*(.*)$/.exec(a);
    if(!m){ done.push(a + ' → 分からない形'); continue; }
    if(m[1] === 'done'){ say('やめた：' + (memo || '')); return 'done'; }
    if(process.env.JTLD_OTHER_AI_DBG) say('  頼み：' + JSON.stringify(a));
    let res;
    if(m[1] === 'pick') res = await toTool({ cmd:'pick', args:[m[2]], yes:/^yes$/i.test(m[3]) });
    else if(m[1] === 'type') res = await toTool({ cmd:'type', args:[m[2], m[3]] });
    else { // 待っている間は AI を呼ばない。通信が来たら起きる。--on-call のときは、止まるまでの残りの時間より長くは待たない
      const left = ON_CALL ? Math.max(5, Math.ceil((IDLE - (Date.now() - lastTalk)) / 1000)) : 600;
      res = await toTool({ cmd:'wait', chat:true, args:[String(Math.min(600, left, +m[2] || 300))] });
    }
    const first = res.split('\n')[0];
    if(/(?:通信|Living Chat )に、新しい書きこみが来た|呼ばれた/.test(first)) lastTalk = Date.now();
    done.push(a + ' → ' + first);
    say('  ' + first);
  }
  say('回数の上限まで来た');
  return 'turns';
}
(async () => {
  if(!ON_CALL){ const why = await play(); if(why !== 'tool') await handOver(why === 'done' ? 'やめた' : '回数の上限'); return; }
  let woke = false; // 一度遊んだあとは、新しく呼ばれたときだけ起きる
  for(;;){
    say('呼ばれるのを待つ（AI は動かしていない）');
    let res; const fresh = woke; woke = true;
    do { res = await toTool({ cmd:'wait', call:true, fresh, args:['600'] }); if(res.startsWith('（参加者の道具につながらない')){ say(res); return; } } while(!res.startsWith('（呼ばれた）'));
    say('呼ばれたので、動き出す');
    const why = await play();
    if(why === 'tool') return;
    await handOver(why === 'idle' ? '呼びかけが途切れた' : why === 'done' ? 'やめた' : '回数の上限');
  }
})();
